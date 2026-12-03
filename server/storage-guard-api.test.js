import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

test('HTTP confirms disk before 200; failed rename returns 503, blocks dirty reads and restart retains last confirmed snapshot', () => {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'durable-http-')),file=path.join(dir,'store.json')
 fs.writeFileSync(file,JSON.stringify({users:[],tickets:[]}))
 try {
 const source=`import express from 'express';import fs from 'node:fs';import assert from 'node:assert/strict';import {db,save,flushPending,storageStatus} from './server/store.js';import {storageGuard} from './server/storage-guard.js';
 const app=express();app.use(storageGuard({flushPending,storageStatus}));app.get('/api/health',(req,res)=>res.json(storageStatus()));app.post('/api/test',(req,res)=>{db.tickets.push({id:'fixture'});save();res.json({ok:true})});app.get('/api/test',(req,res)=>res.json({items:db.tickets}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 try{assert.equal((await fetch(base+'/api/test',{method:'POST'})).status,200);assert.equal(JSON.parse(fs.readFileSync(process.env.ZHIHUI_DATA_FILE)).tickets.length,1);const rename=fs.renameSync;fs.renameSync=()=>{throw Object.assign(Error('private-path'),{code:'EACCES'})};const failed=await fetch(base+'/api/test',{method:'POST'});assert.equal(failed.status,503);assert.equal((await failed.json()).retrySafe,false);assert.equal((await fetch(base+'/api/test')).status,503);assert.equal((await (await fetch(base+'/api/health')).json()).quarantined,true);fs.renameSync=rename;assert.equal(JSON.parse(fs.readFileSync(process.env.ZHIHUI_DATA_FILE)).tickets.length,1)}finally{await new Promise(r=>server.close(r))}`
 const result=spawnSync(process.execPath,['--input-type=module','-e',source],{env:{...process.env,ZHIHUI_DATA_FILE:file},encoding:'utf8',timeout:15000})
 assert.equal(result.status,0,result.stderr)
 const restarted=spawnSync(process.execPath,['--input-type=module','-e',"import assert from 'node:assert/strict';import {db,storageStatus} from './server/store.js';assert.equal(db.tickets.length,1);assert.equal(storageStatus().quarantined,false)"],{env:{...process.env,ZHIHUI_DATA_FILE:file},encoding:'utf8',timeout:5000})
 assert.equal(restarted.status,0,restarted.stderr)
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
})
