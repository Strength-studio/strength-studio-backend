#!/usr/bin/env python3
"""Disposable local backup/restore rehearsal. Never a production backup agent."""
import argparse,datetime,hashlib,hmac,json,os,re,secrets,stat,subprocess,tempfile
from pathlib import Path
from urllib.parse import urlsplit,unquote
from cryptography.hazmat.primitives.ciphers import Cipher,algorithms,modes
MAGIC=b'STUDIOBK1'
def source_env(database=None):
    u=urlsplit(os.environ.get('STUDIO_BACKUP_DATABASE_URL',''))
    name=unquote(u.path.lstrip('/'))
    if u.scheme not in ('postgres','postgresql') or u.hostname not in ('localhost','127.0.0.1') or not re.fullmatch(r'studio_[a-z0-9_]*test_[a-z0-9]+',name):
        raise ValueError('Only an explicitly configured disposable loopback studio test database is allowed')
    env={**os.environ,'PGHOST':u.hostname,'PGPORT':str(u.port or 5432),'PGUSER':unquote(u.username or ''),'PGPASSWORD':unquote(u.password or ''),'PGDATABASE':database or name,'PGAPPNAME':'studio-backup-rehearsal'}
    if os.environ.get('STUDIO_BACKUP_PG_LIBRARY_PATH'):env['LD_LIBRARY_PATH']=os.environ['STUDIO_BACKUP_PG_LIBRARY_PATH']+':'+env.get('LD_LIBRARY_PATH','')
    return env,name

def key():
    p=Path(os.environ.get('STUDIO_BACKUP_KEY_FILE',''))
    if not p.is_file() or stat.S_IMODE(p.stat().st_mode)&0o077:raise ValueError('A private external 32-byte key file is required')
    data=p.read_bytes()
    if len(data)!=32:raise ValueError('Backup key must have exactly 32 bytes')
    return data

def run(args,env,**kwargs):
    result=subprocess.run(args,env=env,stderr=subprocess.PIPE,**kwargs)
    if result.returncode:raise RuntimeError('PostgreSQL rehearsal command failed; credentials and raw tool output are withheld')
    return result

def counts(env):
    sql="SELECT jsonb_object_agg(name,total) FROM (SELECT 'users' name,count(*) total FROM app_user UNION ALL SELECT 'purchases' name,count(*) total FROM purchase UNION ALL SELECT 'payments' name,count(*) total FROM payment UNION ALL SELECT 'authorizations' name,count(*) total FROM payment_authorization UNION ALL SELECT 'allocations' name,count(*) total FROM payment_allocation UNION ALL SELECT 'memberships' name,count(*) total FROM membership UNION ALL SELECT 'bookings' name,count(*) total FROM booking UNION ALL SELECT 'attendance_verifications' name,count(*) total FROM attendance_verification UNION ALL SELECT 'entitlement_entries' name,count(*) total FROM entitlement_entry UNION ALL SELECT 'finance_entries' name,count(*) total FROM finance_entry UNION ALL SELECT 'credit_lots' name,count(*) total FROM credit_lot UNION ALL SELECT 'refund_cases' name,count(*) total FROM refund_case UNION ALL SELECT 'operational_exports' name,count(*) total FROM operational_export UNION ALL SELECT 'notification_outbox' name,count(*) total FROM notification_outbox UNION ALL SELECT 'notification_inbox' name,count(*) total FROM notification_inbox UNION ALL SELECT 'audit' name,count(*) total FROM audit_log UNION ALL SELECT 'migrations' name,count(*) total FROM _prisma_migrations)x"
    return json.loads(run(['psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-c',sql],env,stdout=subprocess.PIPE).stdout)

def totals(env):
    sql="SELECT jsonb_build_object('ledgerUnits',(SELECT COALESCE(sum(units),0)::text FROM entitlement_entry),'netSettlement',(SELECT COALESCE(sum(settlement_delta),0)::text FROM financial_posting),'receivable',(SELECT COALESCE(sum(outstanding_amount),0)::text FROM purchase_position),'credit',(SELECT COALESCE(sum(balance_amount),0)::text FROM credit_position))"
    return json.loads(run(['psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-c',sql],env,stdout=subprocess.PIPE).stdout)
def manifest_mac(secret,manifest):
    subkey=hmac.new(secret,b'studio-backup-manifest-key-v1',hashlib.sha256).digest()
    return hmac.new(subkey,json.dumps({k:v for k,v in manifest.items()if k!='manifestMac'},sort_keys=True,separators=(',',':')).encode(),hashlib.sha256).hexdigest()

def backup(directory):
    env,name=source_env();secret=key();directory=Path(directory);directory.mkdir(parents=True,exist_ok=True,mode=0o700)
    if stat.S_IMODE(directory.stat().st_mode)&0o077:raise ValueError('Backup directory must be private')
    stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ');archive=directory/f'studio-{stamp}-{secrets.token_hex(6)}.bak.gcm';nonce=secrets.token_bytes(12)
    encrypt=Cipher(algorithms.AES(secret),modes.GCM(nonce)).encryptor();encrypt.authenticate_additional_data(MAGIC)
    process=subprocess.Popen(['pg_dump','--format=custom','--no-owner'],env=env,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    with os.fdopen(os.open(archive,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'wb') as out:
        out.write(MAGIC+nonce)
        while True:
            chunk=process.stdout.read(65536)
            if not chunk:break
            out.write(encrypt.update(chunk))
        process.stdout.close()
        if process.wait()!=0:raise RuntimeError('pg_dump failed; the incomplete encrypted artifact must be retained for review')
        out.write(encrypt.finalize());out.write(encrypt.tag);out.flush();os.fsync(out.fileno())
    manifest={'version':1,'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'database':name,'archive':archive.name,'sha256':hashlib.sha256(archive.read_bytes()).hexdigest(),'encryption':'AES-256-GCM','countsAfterDump':counts(env),'integrityTotalsAfterDump':totals(env),'scope':'DISPOSABLE_TEST_ONLY'}
    manifest['manifestMac']=manifest_mac(secret,manifest)
    m=Path(str(archive)+'.json')
    with os.fdopen(os.open(m,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as f:json.dump(manifest,f,indent=2);f.write('\n')
    return {'archive':str(archive),'manifest':str(m),'scope':'DISPOSABLE_TEST_ONLY'}

def restore(archive):
    env,_=source_env();secret=key();archive=Path(archive);manifest=json.loads(Path(str(archive)+'.json').read_text());raw=archive.read_bytes()
    if not hmac.compare_digest(str(manifest.get('manifestMac','')),manifest_mac(secret,manifest)):raise ValueError('Manifest authentication failed')
    if manifest.get('scope')!='DISPOSABLE_TEST_ONLY' or manifest.get('version')!=1 or hashlib.sha256(raw).hexdigest()!=manifest.get('sha256') or not raw.startswith(MAGIC) or len(raw)<len(MAGIC)+28:raise ValueError('Archive manifest/integrity mismatch')
    created=False;target='studio_restore_test_'+secrets.token_hex(8);control={**env,'PGDATABASE':'postgres'}
    with tempfile.TemporaryDirectory(prefix='studio-restore-rehearsal-') as temp:
        plain=Path(temp)/'verified.dump';decrypt=Cipher(algorithms.AES(secret),modes.GCM(raw[len(MAGIC):len(MAGIC)+12],raw[-16:])).decryptor();decrypt.authenticate_additional_data(MAGIC)
        with os.fdopen(os.open(plain,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'wb')as out:
            out.write(decrypt.update(raw[len(MAGIC)+12:-16]));out.write(decrypt.finalize())
        # No restore or database creation occurs before authentication succeeds.
        run(['psql','-X','-v','ON_ERROR_STOP=1','-c',f'CREATE DATABASE "{target}"'],control,stdout=subprocess.DEVNULL);created=True
        restored={**env,'PGDATABASE':target}
        try:
            run(['pg_restore','--exit-on-error','--no-owner','--dbname',target,str(plain)],restored,stdout=subprocess.DEVNULL)
            actual=counts(restored)
            if actual!=manifest['countsAfterDump']:raise ValueError('Restored source counts differ; investigate concurrent fixture writes or corruption')
            actual_totals=totals(restored)
            if actual_totals!=manifest['integrityTotalsAfterDump']:raise ValueError('Restored ledger/financial totals differ')
            acl=run(['psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-c',"SELECT bool_and(NOT has_table_privilege('studio_api',name,'UPDATE')AND NOT has_table_privilege('studio_api',name,'DELETE'))FROM(VALUES('entitlement_entry'),('finance_entry'),('operational_export'),('audit_log'))x(name)"],restored,stdout=subprocess.PIPE).stdout.strip()
            if acl!=b't':raise ValueError('Restored runtime append-only privileges differ')
            return {'status':'VERIFIED_TEST_RESTORE','database':target,'counts':actual,'integrityTotals':actual_totals,'runtimeAppendOnlyVerified':True,'scope':'DISPOSABLE_TEST_ONLY'}
        finally:
            if created:run(['psql','-X','-v','ON_ERROR_STOP=1','-c',f'DROP DATABASE "{target}" WITH (FORCE)'],control,stdout=subprocess.DEVNULL)

def retention(directory):
    entries=[]
    for path in Path(directory).glob('studio-*.bak.gcm.json'):
        data=json.loads(path.read_text())
        if data.get('scope')=='DISPOSABLE_TEST_ONLY':entries.append((datetime.datetime.fromisoformat(data['createdAt']),data['archive']))
    entries.sort(reverse=True);keep=set()
    for budget,group in [(30,lambda d:d.date()),(12,lambda d:d.isocalendar()[:2]),(12,lambda d:(d.year,d.month))]:
        seen=set()
        for date,name in entries:
            k=group(date)
            if k not in seen and len(seen)<budget:seen.add(k);keep.add(name)
    return {'mode':'DRY_RUN_ONLY','retain':sorted(keep),'wouldDelete':sorted(name for _,name in entries if name not in keep),'policy':'30 daily / 12 weekly / 12 monthly','scope':'DISPOSABLE_TEST_ONLY'}

def main():
    p=argparse.ArgumentParser(description=__doc__);sub=p.add_subparsers(dest='command',required=True);sub.add_parser('backup').add_argument('--directory',required=True);sub.add_parser('restore').add_argument('--archive',required=True);sub.add_parser('retention').add_argument('--directory',required=True);a=p.parse_args()
    try:result=backup(a.directory)if a.command=='backup'else restore(a.archive)if a.command=='restore'else retention(a.directory);print(json.dumps(result))
    except Exception as exc:raise SystemExit('Rehearsal failed: '+type(exc).__name__+' (no credentials or provider text logged)')from None
if __name__=='__main__':main()
