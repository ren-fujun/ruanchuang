import { tmpdir } from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { seedData } from './seed.js'
import { hashPassword } from './trial-auth.js'
import { safeMemoryActions, rankMemories, memoryLevel } from './ai/consult-memory.js'

test('safe extraction, matching and levels', () => {
  assert.deepEqual(safeMemoryActions('没有核对学院政策和文件。'), [])
  assert.deepEqual(safeMemoryActions('核对学院政策，手机号13800138000。确认材料提交记录。'), ['核对适用的当期规定或通知。','确认相关材料或提交记录。'])
  const target = {id:'new',category:'学籍',title:'综测加分材料申请'}
  const rows = [{ticket:{id:'a',category:'学籍',title:'综测加分材料补交'},at:'2026'}, {ticket:{id:'b',category:'报修',title:'综测加分材料补交'},at:'2026'}]
  assert.deepEqual(rankMemories(target,rows).map(x=>x.ticket.id),['a'])
  assert.deepEqual([memoryLevel(0),memoryLevel(1),memoryLevel(2),memoryLevel(3)],['none','single','single','common'])
})

test('isolated API: ownership, reference, hide, disable, reopen and new resolution', {timeout:30000}, async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'consult-memory-test-')), file=path.join(dir,'store.json')
  let child
  t.after(async()=>{if(child && child.exitCode===null){const done=once(child,'exit');child.kill();await done}await rm(dir,{recursive:true,force:true})})
  const db=seedData()
  const users=[
    {id:'mem-s',role:'student',educationLevel:'undergraduate',counselorIds:['mem-c']},
    {id:'mem-c',role:'counselor',studentIds:['mem-s']},
    {id:'mem-c2',role:'counselor',studentIds:[]}
  ].map(u=>({...u,account:u.id,name:u.id,passwordHash:hashPassword('test-only-password')}))
  db.users.push(...users)
  const base=structuredClone(db.tickets[0])
  const make=(id)=>({...base,id,studentId:'mem-s',studentName:'mem-s',chatCounselorId:'mem-c',title:'综测加分材料咨询',description:'综测加分材料是否可以补交',category:'学籍教务',status:'pending_review',departmentIds:[],ai:{...base.ai,tags:['综测','材料'],summary:'咨询综测加分材料'},timeline:[],updatedAt:'2026-12-04T00:00:00.000Z'})
  db.tickets.push(make('mem-old'),make('mem-new'))
  await writeFile(file,JSON.stringify(db))
  const socket=createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(r=>socket.close(r))
  const baseUrl='http://127.0.0.1:'+port+'/api'
  child=spawn(process.execPath,['server/index.js'],{cwd:fileURLToPath(new URL('../',import.meta.url)),windowsHide:true,stdio:'ignore',env:{...process.env,PORT:String(port),ZHIHUI_DATA_FILE:file,TRIAL_MODE:'false',B_DEMO:'false',DEEPSEEK_API_KEY:'',EMBEDDING_API_KEY:''}})
  for(let i=0;i<100;i++){try{if((await fetch(baseUrl+'/health')).ok)break}catch{} await new Promise(r=>setTimeout(r,50))}
  async function call(url,token,body,method='POST',status=200){const res=await fetch(baseUrl+url,{method:body===undefined?'GET':method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const json=await res.json();assert.equal(res.status,status,url+' '+JSON.stringify(json));return json}
  const login=async account=>(await call('/auth/login',null,{account,password:'test-only-password'})).token
  const teacher=await login('mem-c'), other=await login('mem-c2'),student=await login('mem-s')
  const old='/tickets/mem-old', target='/tickets/mem-new'
  await call(target+'/consult-memory',student,undefined,'GET',403)
  await call(target+'/consult-memory',other,undefined,'GET',403)
  assert.equal((await call(target+'/consult-memory',teacher)).count,0)
  await call(old+'/messages',teacher,{text:'建议核对当期政策和材料提交记录。',clientMessageId:'memory-sent-1'},'POST',201)
  const beforeResolve=(await call(old,teacher)).ticket
  await call(old+'/progress',teacher,{action:'resolve',result:'请参照当期学院通知。',expectedUpdatedAt:beforeResolve.updatedAt,markResolved:true},'PATCH')
  const cards=await call('/counselor/consult-memory/cards',teacher);assert.equal(cards.items.find(x=>x.ticketId==='mem-old').status,'ready');assert.ok(cards.items.find(x=>x.ticketId==='mem-old').replies.length);assert.equal((await call('/counselor/consult-memory/cards',other)).items.length,0);await call('/counselor/consult-memory/cards',student,undefined,'GET',403)
  const response=await call(target+'/consult-memory',teacher)
  assert.equal(response.count,1);assert.equal(response.level,'single');assert.equal(response.items[0].ticketId,'mem-old')
  assert.equal(JSON.stringify(response).includes('13800138000'),false)
  assert.equal(JSON.stringify(await call(old,student)).includes('counselor_resolved'),false)
  assert.equal(JSON.stringify(await call(old,student)).includes('13800138000'),false)
  assert.equal(JSON.stringify(await call('/tickets',student)).includes('13800138000'),false)
  await call(target+'/consult-memory/settings',teacher,{enabled:false},'PATCH')
  assert.equal((await call(target+'/consult-memory',teacher)).enabled,false)
  await call(target+'/consult-memory/settings',teacher,{enabled:true},'PATCH')
  const oldTicket=(await call(old,student)).ticket
  await call(old+'/reopen',student,{text:'仍有问题需要进一步确认',expectedUpdatedAt:oldTicket.updatedAt,requestId:'mem-reopen'})
  assert.equal((await call(target+'/consult-memory',teacher)).count,0)
  const reopened=(await call(old,teacher)).ticket
  await call(old+'/progress',teacher,{action:'resolve',result:'已再答复，请确认结果。',expectedUpdatedAt:reopened.updatedAt},'PATCH')
  assert.ok((await call('/counselor/consult-memory/cards',teacher)).items.find(x=>x.ticketId==='mem-old').replies.length)
  const revised=(await call(old,student)).ticket
  await call(old+'/reopen',student,{text:'仍有材料问题需要再次核对',expectedUpdatedAt:revised.updatedAt,requestId:'mem-reopen-again'})
  const again=(await call(old,teacher)).ticket
  await call(old+'/progress',teacher,{action:'resolve',result:'已重新核对，请查看学院通知。',expectedUpdatedAt:again.updatedAt,markResolved:true,resolutionSummary:'核对当前学院政策，确认材料提交记录。'},'PATCH')
  assert.equal((await call(target+'/consult-memory',teacher)).count,1)
  await call(target+'/consult-memory/hide',teacher,{sourceId:'mem-old'})
  assert.equal((await call(target+'/consult-memory',teacher)).count,0)
  assert.equal((await call(old,teacher)).ticket.id,'mem-old')
  await call(target+'/consult-memory/manage',student,undefined,'GET',403)
  await call(target+'/consult-memory/restore',other,{sourceId:'mem-old'},'POST',403)
  const managed=await call(target+'/consult-memory/manage',teacher)
  assert.equal(managed.items.find(x=>x.ticketId==='mem-old').hidden,true)
  await call(target+'/consult-memory/restore',teacher,{sourceId:'mem-old'})
  assert.equal((await call(target+'/consult-memory',teacher)).count,1)
  assert.equal((await call(target+'/consult-memory/manage',teacher)).items.find(x=>x.ticketId==='mem-old').hidden,false)
  const detail=await call('/counselor/consult-memory/cards/mem-old',teacher)
  assert.ok(detail.sources.some(x=>x.ref.kind==='timeline'&&x.text.includes('已重新核对')))
  await call('/counselor/consult-memory/cards/mem-old',other,undefined,'GET',404)
  await call('/counselor/consult-memory/cards/mem-old',student,undefined,'GET',403)
  assert.equal((await call('/counselor/consult-memory/cards?topic=贷款',teacher)).total,0)
  assert.equal((await call('/counselor/consult-memory/cards?q=不存在的问题',teacher)).total,0)
  assert.equal((await call('/counselor/consult-memory/cards?limit=1',teacher)).items.length,1)
  for(let n=0;n<3;n++)await call(old+'/consult-memory/rebuild',teacher,{},'POST')
  await call(old+'/consult-memory/rebuild',teacher,{},'POST',429)
  await call(target+'/consult-memory/hide',teacher,{sourceId:'mem-old'})
  await call('/counselor/consult-memory/cards/mem-old',teacher,undefined,'GET',409)
  assert.equal((await call(target+'/consult-memory',teacher)).count,0)

})




