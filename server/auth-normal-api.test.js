import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {seedData} from './seed.js'
import {hashPassword} from './trial-auth.js'

test('non-trial rejects plaintext, bypass and expired sessions while issuing bounded hashed-account sessions',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'auth-normal-')),file=path.join(dir,'store.json'),db=seedData()
 db.users.push({id:'plain',account:'plain',role:'student',password:'testing-pass-123'},{id:'hashed',account:'hashed',role:'student',school:'中南大学',college:'计算机学院',grade:'2023',passwordHash:hashPassword('testing-pass-123')})
 db.sessions.push({token:'expired',userId:'hashed',expiresAt:'2020-01-01'},{token:'unbounded',userId:'hashed'})
 await writeFile(file,JSON.stringify(db)); const {createServer}=await import('node:net');const probe=createServer().listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r))
 const api=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:String(port),TRIAL_MODE:'false',ZHIHUI_DATA_FILE:file,DEEPSEEK_API_KEY:'',EMBEDDING_API_KEY:''},stdio:'ignore',windowsHide:true});const base=`http://127.0.0.1:${port}`
 const request=(url,body,token)=>fetch(base+url,{method:body?'POST':'GET',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:body?JSON.stringify(body):undefined})
 try{const deadline=Date.now()+10000;while(true){try{if((await request('/api/health')).ok)break}catch{}if(Date.now()>deadline)throw Error('startup timeout');await new Promise(r=>setTimeout(r,50))}
 assert.equal((await request('/api/auth/demo',{role:'student'})).status,404)
 assert.equal((await request('/api/auth/login',{account:'plain',password:'testing-pass-123'})).status,401)
 assert.equal((await request('/api/me',null,'expired')).status,401);assert.equal((await request('/api/me',null,'unbounded')).status,401)
 const login=await request('/api/auth/login',{account:'hashed',password:'testing-pass-123'});assert.equal(login.status,200);const session=await login.json();assert.equal(session.user.passwordHash,undefined);assert.equal((await request('/api/me',null,session.token)).status,200)
 const files=await request('/api/knowledge-files',null,session.token);assert.equal(files.status,200);const items=(await files.json()).items;assert.equal(items.length,3)
 const delivered=await request('/api/ai/consult',{text:'请给我综测加分申请表'},session.token);assert.equal(delivered.status,200);const reply=await delivered.json();assert.equal(reply.engine,'registered-file-catalog');assert.equal(reply.downloadableFiles.length,1)
 const download=await request(reply.downloadableFiles[0].downloadUrl,null,session.token);assert.equal(download.status,200);assert.equal((await download.arrayBuffer()).byteLength,reply.downloadableFiles[0].bytes)

 }finally{const exit=once(api,'exit');api.kill();await exit;await rm(dir,{recursive:true,force:true})}
})
