import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import crypto from 'node:crypto'
import express from 'express'
import {suggestedKnowledgeFiles,mountKnowledgeFiles} from './knowledge-files.js'
import {createConsultService} from './ai/consult.js'
const user={id:'s',role:'student',school:'中南大学',college:'计算机学院',grade:'2023'}

test('catalog matches registered topics, scope and followups without trusting model paths',()=>{
 assert.equal(suggestedKnowledgeFiles(user,'给我综测加减分申请表')[0].id,'cse-bonus-form-2025-2026')
 assert.equal(suggestedKnowledgeFiles(user,'综测申请表在哪里下载').length,3)
 assert.equal(suggestedKnowledgeFiles(user,'给我表格',['我想问综测加分']).length,1)
 for(const text of ['申请表','不要申请表','我想咨询就业申请表','其他学院的综测申请表','2026级的综测申请表','体育课请假申请表','换个问题，给我就业申请表'])assert.deepEqual(suggestedKnowledgeFiles(user,text),[],text)
 for(const person of [{...user,college:'其他学院'},{...user,grade:'2022'},{...user,disabled:true},{...user,educationLevel:'postgraduate'}])assert.deepEqual(suggestedKnowledgeFiles(person,'综测申请表'),[])
 assert.deepEqual(suggestedKnowledgeFiles(user,'给我申请表',['综测加分','现在改问就业']),[])
 assert.ok(suggestedKnowledgeFiles(user,'体育申请表')[0].notice.includes('尚待核验'))
})

test('file-only consultation works without model or vectors and never offers an automatic appointment',async()=>{
 const db={users:[user],tickets:[]};const service=createConsultService({db,save:()=>{},retrieve:()=>assert.fail('file lookup must not retrieve policy'),generate:()=>assert.fail('file lookup must not call model')})
 const result=await service.consult(user,{text:'请给我综测加分申请表'})
 assert.equal(result.engine,'registered-file-catalog');assert.equal(result.downloadableFiles.length,1);assert.equal(result.actionDraft,null);assert.deepEqual(result.citations,[])
 assert.equal(service.owned(user,result.sessionId).turns[0].result.downloadableFiles[0].reviewStatus,'pending-official-verification')
 const urgent=await service.consult(user,{text:'宿舍着火了，给我综测申请表'})
 assert.equal(urgent.action,'urgent_handoff');assert.deepEqual(urgent.downloadableFiles,[])
})

test('authenticated downloads return exact original bytes, safe metadata and deny wrong roles/scopes',async t=>{
 const app=express();const actors={student:user,teacher:{...user,id:'c',role:'counselor'},other:{...user,college:'其他学院'},mentor:{...user,role:'mentor'},expired:{...user,expiresAt:'2020-01-01'}}
 mountKnowledgeFiles(app,{requireAuth:(req,res,next)=>{req.user=actors[req.headers['x-test-user']];return req.user?next():res.status(401).json({message:'login required'})}})
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)))
 const get=(route,actor='student')=>fetch(`http://127.0.0.1:${server.address().port}${route}`,{headers:actor?{'x-test-user':actor}:{}})
 assert.equal((await get('/api/knowledge-files',null)).status,401)
 const list=await (await get('/api/knowledge-files')).json();assert.equal(list.items.length,3);assert.equal(list.items[0].storageFile,undefined)
 for(const item of list.items){const r=await get(item.downloadUrl);assert.equal(r.status,200);assert.match(r.headers.get('content-disposition'),/^attachment;/);assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('content-type'),'application/vnd.openxmlformats-officedocument.wordprocessingml.document');const bytes=Buffer.from(await r.arrayBuffer());assert.equal(bytes.length,item.bytes);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),item.sha256)}
 assert.equal((await get(list.items[0].downloadUrl,'teacher')).status,200)
 assert.equal((await get(list.items[0].downloadUrl,'other')).status,404)
 assert.equal((await get(list.items[0].downloadUrl,'mentor')).status,403)
 assert.equal((await get(list.items[0].downloadUrl,'expired')).status,403)
 assert.equal((await get('/api/knowledge-files/%2e%2e%2f.env/download')).status,404)
 assert.equal((await get('/api/knowledge-files/fake/download')).status,404)
 assert.equal((await get('/api/knowledge-files?q='+encodeURIComponent('x'.repeat(501)))).status,400)
 assert.equal((await (await get('/api/knowledge-files?q='+encodeURIComponent('综测加分申请表'))).json()).items.length,1)
})


test('missing registered file returns a safe 503 without exposing storage paths',async t=>{
 const original=fs.readFileSync
 fs.readFileSync=function(file,...args){if(String(file).endsWith('bonus-form.docx'))throw Object.assign(Error('private filesystem path'),{code:'ENOENT'});return original.call(this,file,...args)}
 t.after(()=>{fs.readFileSync=original})
 const app=express();mountKnowledgeFiles(app,{requireAuth:(req,res,next)=>{req.user=user;next()}})
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)))
 const result=await fetch('http://127.0.0.1:'+server.address().port+'/api/knowledge-files/cse-bonus-form-2025-2026/download');assert.equal(result.status,503);const body=await result.json();assert.equal(body.code,'KNOWLEDGE_FILE_UNAVAILABLE');assert.equal(JSON.stringify(body).includes('private'),false)
})
