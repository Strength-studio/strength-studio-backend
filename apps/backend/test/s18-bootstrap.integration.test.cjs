const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, writeFileSync, chmodSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { PrismaClient } = require('@prisma/client');
const { bootstrapProductionAdmin } = require('../dist/production-bootstrap.js');
const { checkPassword } = require('../dist/identity/password.js');
let owner, db, env, dir, name;
before(async () => {
 const url = new URL(process.env.MIGRATION_DATABASE_URL), runtime = new URL(process.env.DATABASE_URL);
 for (const u of [url, runtime]) { assert.equal(u.hostname,'127.0.0.1'); assert.equal(u.pathname,'/strength_studio'); }
 name = 'studio_s18_bootstrap_test_' + randomBytes(6).toString('hex');
 const control = new URL(url); control.pathname='/postgres'; owner=new PrismaClient({datasourceUrl:control.href});
 await owner.$executeRawUnsafe(`CREATE DATABASE "${name}" TEMPLATE strength_studio`);
 url.pathname=runtime.pathname='/'+name; require('./migrate-clone.cjs')(runtime,url); db=new PrismaClient({datasourceUrl:url.href});
 dir=mkdtempSync(join(tmpdir(),'s18-bootstrap-')); const file=join(dir,'password');writeFileSync(file,'Synthetic-first-admin-passphrase-2026!\n',{mode:0o600});
 env={APP_ENV:'production',PRODUCTION_BOOTSTRAP_CONFIRMED:'true',MIGRATION_DATABASE_URL:url.href,PRODUCTION_BOOTSTRAP_EXPECTED_DB:name,PRODUCTION_BOOTSTRAP_ADMIN_EMAIL:'owner-'+randomUUID()+'@example.invalid',PRODUCTION_BOOTSTRAP_PASSWORD_FILE:file};
});
after(async()=>{await db?.$disconnect();if(owner)await owner.$executeRawUnsafe(`DROP DATABASE "${name}" WITH (FORCE)`);await owner?.$disconnect();if(dir)rmSync(dir,{recursive:true,force:true});});
test('S18 offline bootstrap requires explicit target and private inputs, creates one audited Admin and cannot reset it',async()=>{
 await assert.rejects(()=>bootstrapProductionAdmin({...env,PRODUCTION_BOOTSTRAP_CONFIRMED:'false'}));
 await assert.rejects(()=>bootstrapProductionAdmin({...env,PRODUCTION_BOOTSTRAP_EXPECTED_DB:'other'}));
 chmodSync(env.PRODUCTION_BOOTSTRAP_PASSWORD_FILE,0o644); await assert.rejects(()=>bootstrapProductionAdmin(env));chmodSync(env.PRODUCTION_BOOTSTRAP_PASSWORD_FILE,0o600);
 assert.equal(await db.user.count(),0);
 assert.deepEqual(await bootstrapProductionAdmin(env),{event:'production_admin_bootstrapped',adminCreated:true});
 const admin=await db.user.findUniqueOrThrow({where:{normalizedEmail:env.PRODUCTION_BOOTSTRAP_ADMIN_EMAIL}});assert.equal(admin.role,'ADMIN');assert.equal(admin.accountState,'ACTIVE');assert(admin.emailVerifiedAt);
 assert(await checkPassword(admin.passwordHash,'Synthetic-first-admin-passphrase-2026!'));
 const audit=await db.auditLog.findMany();assert.equal(audit.length,1);assert.equal(audit[0].actorId,admin.id);assert.equal(audit[0].redactedDetails.productionBootstrap,true);
 await assert.rejects(()=>bootstrapProductionAdmin(env),/already exists/);
 assert.deepEqual(await db.user.findUniqueOrThrow({where:{id:admin.id}}),admin);assert.equal(await db.auditLog.count(),1);
});
