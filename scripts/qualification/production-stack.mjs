#!/usr/bin/env node
// Only a new randomized Docker project/volume and synthetic credentials. Never a host deployment.
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,symlinkSync,chmodSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';import assert from 'node:assert/strict';
const root=resolve('.'),dir=mkdtempSync(join(tmpdir(),'studio-s18-compose-test-')),project='studio-s18-test-'+randomBytes(5).toString('hex');
const environment=join(dir,'test.env'),override=join(dir,'override.yml'),certRoot=join(dir,'certs'),passwordFile=join(dir,'first-admin-password');
const ownerPassword=randomBytes(24).toString('hex'),apiPassword=randomBytes(24).toString('hex'),password='Synthetic-launch-admin-'+randomBytes(16).toString('hex');
const authKey=randomBytes(32).toString('hex'),deliveryKey=randomBytes(32).toString('hex'),csrfKey=randomBytes(32).toString('hex');
const redactSecrets=[ownerPassword,apiPassword,password,authKey,deliveryKey,csrfKey].filter(s=>typeof s==='string'&&s.length>0).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
const redactPattern=redactSecrets.length?new RegExp(redactSecrets.join('|'),'g'):null;
function redact(text){return redactPattern?text.replace(redactPattern,'[REDACTED]'):text;}
function run(command,args,{allowFailure=false,input}={}){const r=spawnSync(command,args,{encoding:'utf8',input,timeout:300_000,maxBuffer:8*1024*1024});if(r.status!==0&&!allowFailure){const sub=args.filter(a=>!a.startsWith('-')&&!a.includes('/')&&!a.startsWith('studio-s18-test-')).slice(0,3).join(' ');const tail=redact(r.stderr||'').trim().split(/\r?\n/).slice(-15).join('\n');throw new Error(`Disposable production-stack check failed: ${command} ${sub} (status=${r.status}, signal=${r.signal})\n${tail}`);}return r.stdout?.trim()??'';}
const compose=['compose','--project-name',project,'--env-file',environment,'-f',join(root,'compose.production.yml'),'-f',override];
function dc(args,options){return run('docker',[...compose,...args],options);}
const reuseEnabled=process.env.STUDIO_REUSE_QUALIFIED_IMAGES==='true';
const reuseSha=reuseEnabled?(process.env.GITHUB_SHA||'').trim():'';
if(reuseEnabled&&!/^[0-9a-f]{40}$/.test(reuseSha))throw new Error('STUDIO_REUSE_QUALIFIED_IMAGES=true requires a valid 40-hex GITHUB_SHA');
try{
 const live=join(certRoot,'live/studio.example.com'),archive=join(certRoot,'archive/studio.example.com');mkdirSync(live,{recursive:true});mkdirSync(archive,{recursive:true});
 run('openssl',['req','-x509','-nodes','-newkey','rsa:2048','-days','1','-subj','/CN=studio.example.com','-keyout',join(archive,'privkey1.pem'),'-out',join(archive,'fullchain1.pem')]);
 for(const name of ['privkey','fullchain']){chmodSync(join(archive,name+'1.pem'),0o644);symlinkSync('../../archive/studio.example.com/'+name+'1.pem',join(live,name+'.pem'));}
 let env=readFileSync('.env.production.example','utf8');const values={STUDIO_RELEASE_ID:reuseSha||project,POSTGRES_PASSWORD:ownerPassword,STUDIO_API_PASSWORD:apiPassword,AUTH_SIGNING_KEY:authKey,ONBOARDING_DELIVERY_KEY:deliveryKey,DASHBOARD_CSRF_KEY:csrfKey,PROD_LETSENCRYPT_DIR:certRoot,PROD_ACME_WEBROOT:dir,EMAIL_TRANSPORT:'disabled'};
 for(const [k,v]of Object.entries(values))env=env.replace(new RegExp('^'+k+'=.*$','m'),k+'='+v);writeFileSync(environment,env,{mode:0o600});writeFileSync(passwordFile,password,{mode:0o600});
 writeFileSync(override,reuseSha?`services:\n  nginx:\n    ports: !override ["127.0.0.1::443"]\n`:`services:\n  backend:\n    image: strength-studio/backend:ci-check\n  dashboard:\n    image: strength-studio/dashboard:ci-check\n  nginx:\n    ports: !override ["127.0.0.1::443"]\n`);
 if(!reuseSha)dc(['build','migrate','postgres','nginx']);
 dc(['up','-d','--no-build','--wait','postgres']);dc(['run','--rm','migrate']);
 const adminEnv=['-e','APP_ENV=production','-e','PRODUCTION_BOOTSTRAP_CONFIRMED=true','-e','PRODUCTION_BOOTSTRAP_EXPECTED_DB=strength_studio','-e','PRODUCTION_BOOTSTRAP_ADMIN_EMAIL=owner@example.invalid','-e','PRODUCTION_BOOTSTRAP_PASSWORD_FILE=/run/secrets/bootstrap-password'];
 // Match the private host file owner; cap_drop ALL deliberately prevents root DAC bypass.
 const bootstrap=['run','--rm','--user',`${process.getuid()}:${process.getgid()}`,'-v',passwordFile+':/run/secrets/bootstrap-password:ro',...adminEnv,'migrate','node','apps/backend/dist/production-bootstrap.js'];
 assert.match(dc(bootstrap),/production_admin_bootstrapped/);const replay=spawnSync('docker',[...compose,...bootstrap],{encoding:'utf8',timeout:60_000});assert.notEqual(replay.status,0,'Repeated bootstrap must not reset Admin');
 dc(['up','-d','--wait','--wait-timeout','180']);
 let port=dc(['port','nginx','443']).split(':').at(-1);assert(/^\d+$/.test(port));
 assert.match(run('curl',['--noproxy','*','-ksS','--fail','--resolve',`studio.example.com:${port}:127.0.0.1`,`https://studio.example.com:${port}/api/v1/health/ready`]),/ready/);
 // Exercise production BFF internal HTTP allowlist and cookie flags through TLS edge.
 const headers=join(dir,'login-headers');writeFileSync(headers,'',{mode:0o600});
 const login=JSON.parse(run('curl',['--noproxy','*','-ksS','--fail','--resolve',`studio.example.com:${port}:127.0.0.1`,'-D',headers,'-H','Origin: https://studio.example.com','-H','Content-Type: application/json','--data-binary','@-',`https://studio.example.com:${port}/api/session/login`],{input:JSON.stringify({email:'owner@example.invalid',password})}));assert.equal(login.ok,true);
 const cookies=readFileSync(headers,'utf8').split(/\r?\n/).filter(line=>/^set-cookie:/i.test(line));assert.equal(cookies.length,2);for(const cookie of cookies){assert.match(cookie,/__Host-ss_(?:access|refresh)=/);assert.match(cookie,/; secure/i);assert.match(cookie,/; httponly/i);assert.doesNotMatch(cookie,/; domain=/i);}
 dc(['stop','backend']);dc(['up','-d','--wait','--wait-timeout','180','backend']);
 assert.match(dc(['exec','-T','backend','node','-e',"fetch('http://127.0.0.1:3000/api/v1/health/ready').then(async r=>{if(!r.ok)process.exit(1);console.log(await r.text())}).catch(()=>process.exit(1))"]),/ready/);
 console.log('PASS: disposable production install, migrations, one-time Admin, real certificate symlinks, HTTPS BFF sign-in, restart and schema health');
}finally{dc(['down','-v','--remove-orphans'],{allowFailure:true});rmSync(dir,{recursive:true,force:true});}
