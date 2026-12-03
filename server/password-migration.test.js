import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {verifyPassword,hashPassword} from './trial-auth.js'
test('explicit credential migration backs up, preserves existing hash and clears sessions without retaining plaintext',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'password-migration-')),file=path.join(dir,'store.json'),hash=hashPassword('current-password-123')
 const original={tickets:[],users:[{id:'long',password:'fixture-password-123'},{id:'short',password:'test'},{id:'existing',password:'obsolete-password-123',passwordHash:hash}],sessions:[{token:'fixture-token'}]};fs.writeFileSync(file,JSON.stringify(original))
 try{const r=spawnSync(process.execPath,['scripts/ops/migrate-passwords.mjs',file],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);const result=JSON.parse(r.stdout),data=JSON.parse(fs.readFileSync(file));assert.deepEqual(JSON.parse(fs.readFileSync(result.backup)),original);assert.equal(verifyPassword('fixture-password-123',data.users[0].passwordHash),true);assert.equal(data.users[1].mustChangePassword,true);assert.equal(data.users[2].passwordHash,hash);assert.deepEqual(data.sessions,[]);assert.ok(data.users.every(u=>!Object.hasOwn(u,'password')))}finally{fs.rmSync(dir,{recursive:true,force:true})}
})
