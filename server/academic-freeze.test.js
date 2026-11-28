import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { once } from 'node:events'
import { mountB } from './b/routes.js'

async function fixture(t) {
  const users = [
    { id:'s', role:'student', name:'学生', college:'测试学院', counselorIds:['c'] },
    { id:'m', role:'mentor', college:'测试学院' },
    { id:'other', role:'mentor', college:'测试学院' },
    { id:'c', role:'counselor', studentIds:['s'] },
    { id:'a', role:'academic', college:'测试学院', academicStudentIds:['s'] },
  ]
  const item = { id:'case', studentId:'s', studentName:'学生', college:'测试学院', mentorId:'m', counselorId:'c', course:'数学', status:'pending_contact', version:1, result:null, records:[], createdAt:'2026-11-29T00:00:00Z' }
  const db = { users, notifications:[], b:{cases:[item], knowledge:[], conversations:[], audit:[]} }
  const app = express(); app.use(express.json())
  mountB(app, {db, save(){}, requireAuth(req,res,next) { req.user=users.find(user=>user.id===req.header('x-test-user')); if(!req.user)return res.status(401).json({message:'auth'}); next() }})
  const server = app.listen(0,'127.0.0.1'); await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  async function request(url,user='m',body,method='POST') {
    const response=await fetch(`http://127.0.0.1:${server.address().port}/api/b${url}`,{method:body===undefined?'GET':method,headers:{'content-type':'application/json','x-test-user':user},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(3000)})
    return {status:response.status,body:await response.json()}
  }
  const event=(user='m')=>request('/cases/case/events',user,{type:'contact',text:'联系记录',version:item.version,requestId:crypto.randomUUID()})
  const propose=(assigneeId='m')=>request('/cases/case/collaboration','c',{action:'propose',assigneeId,plan:'安排',version:item.version,requestId:crypto.randomUUID()})
  const result=(value,source='正式记录',extra={})=>request('/cases/case/result','a',{version:item.version,result:value,source,...extra},'PATCH')
  return {users,db,item,request,event,propose,result}
}

test('task access uses current role, assignment and mutual counselor relation',async t=>{
  const f=await fixture(t)
  assert.equal((await f.request('/cases','other')).body.items.length,0)
  assert.equal((await f.event('other')).status,403)
  assert.equal((await f.request('/cases/case/collaboration','other',{action:'propose',version:1,requestId:crypto.randomUUID()})).status,403)
  const counselor=f.users.find(u=>u.id==='c'), student=f.users.find(u=>u.id==='s')
  for(const remove of [()=>{counselor.studentIds=[]},()=>{counselor.studentIds=['s'];student.counselorIds=[]}]) {
    remove()
    assert.equal((await f.request('/cases','c')).body.items.length,0)
    assert.equal((await f.event('c')).status,403)
    assert.equal((await f.propose()).status,403)
  }
  const mentor=f.users.find(u=>u.id==='m');mentor.expiresAt='2000-01-01'
  assert.equal((await f.request('/cases','m')).body.items.length,0)
  assert.equal((await f.event()).status,403)
})

test('inactive students remain in history but cannot receive new followup or collaboration',async t=>{
  const f=await fixture(t),student=f.users.find(u=>u.id==='s')
  for(const change of [{disabled:true},{disabled:false,expiresAt:'2000-01-01'},{expiresAt:'invalid'}]) {
    Object.assign(student,change)
    assert.equal((await f.request('/cases','m')).body.items.length,1)
    assert.equal((await f.event()).status,409)
    assert.equal((await f.propose()).status,409)
  }
  assert.equal(f.item.records.length,0)
})

test('collaboration validates recipient role, expiry and live relationship',async t=>{
  const f=await fixture(t), mentor=f.users.find(u=>u.id==='m')
  for(const change of [{expiresAt:'2000-01-01'},{expiresAt:undefined,role:'student'},{role:'mentor',college:'其他学院'}]) {
    Object.assign(mentor,change)
    assert.equal((await f.propose()).status,400)
  }
  Object.assign(mentor,{role:'mentor',college:'测试学院',expiresAt:undefined})
  assert.equal((await f.propose()).status,200)
  mentor.expiresAt='2000-01-01'
  assert.equal((await f.request('/cases/case/collaboration','m',{action:'accept',version:f.item.version,requestId:crypto.randomUUID()})).status,403)
  // An agreement also stops authorizing new work when its assignee is no longer valid.
  f.item.collaboration.status='agreed'
  assert.equal((await f.event('c')).status,409)
})

test('result corrections are versioned, no-op safe, audited and reset active agreement',async t=>{
  const f=await fixture(t)
  f.item.collaboration={status:'agreed',assigneeId:'m',plan:'旧计划',history:[{action:'accept',plan:'旧计划'}]}
  assert.equal((await f.result('passed')).status,200)
  assert.equal(f.item.status,'completed')
  assert.equal((await f.event()).status,409)
  assert.equal((await f.propose()).status,409)
  const version=f.item.version, records=f.item.records.length, audits=f.db.b.audit.length
  assert.equal((await f.result('passed')).status,200)
  assert.equal(f.item.version,version);assert.equal(f.item.records.length,records);assert.equal(f.db.b.audit.length,audits)
  assert.equal((await f.result('failed')).status,409)
  assert.equal((await f.result('failed','新来源',{correctionReason:'   '})).status,409)
  assert.equal((await f.result('failed','新来源',{correctionReason:'x'.repeat(1001)})).status,409)
  assert.equal((await f.result('failed','新来源',{correctionReason:'核对正式名单纠错',version:version-1})).status,409)
  assert.equal((await f.result('failed','新来源',{correctionReason:'核对正式名单纠错'})).status,200)
  assert.equal(f.item.status,'pending_contact');assert.equal(f.item.collaboration.status,'unassigned')
  assert.equal(f.item.collaboration.plan,undefined);assert.equal(f.item.collaboration.history[0].plan,'旧计划')
  const correction=f.item.resultHistory[1]
  assert.equal(correction.before.value,'passed');assert.equal(correction.after.value,'failed')
  assert.equal(correction.reason,'核对正式名单纠错');assert.equal(correction.actor,'a');assert.ok(correction.at)
  assert.equal((await f.event()).status,409)
  assert.equal((await f.propose()).status,200)
  assert.equal((await f.request('/cases/case/collaboration','m',{action:'accept',version:f.item.version,requestId:crypto.randomUUID()})).status,200)
  assert.equal((await f.event()).status,200)
  assert.equal((await f.result('passed','新正式结果',{correctionReason:'复核完成'})).status,200)
  assert.equal((await f.event()).status,409)
})

test('reopening a completed result cannot duplicate another active same-course task',async t=>{
  const f=await fixture(t)
  await f.result('passed')
  f.db.b.cases.push({...structuredClone(f.item),id:'another',status:'pending_contact',result:null})
  assert.equal((await f.result('failed','新来源',{correctionReason:'重开'})).status,409)
  assert.equal(f.item.result.value,'passed');assert.equal(f.item.resultHistory.length,1)
})

test('role projections never expose private records, plans or unknown internal fields to academic',async t=>{
  const f=await fixture(t)
  f.item.internalSecret='内部字段'
  f.item.collaboration={status:'agreed',assigneeId:'m',plan:'私密计划',history:[{plan:'协商正文'}]}
  f.item.records=[{id:'private',type:'interview',text:'作者正文',summary:'协同摘要',actor:'m',visibility:'private',at:'now'},{id:'shared',type:'contact',text:'共享正文',actor:'m',visibility:'shared',at:'now'}]
  const academic=(await f.request('/cases','a')).body.items[0]
  for(const secret of ['内部字段','私密计划','协商正文','作者正文','协同摘要','共享正文']) assert.equal(JSON.stringify(academic).includes(secret),false)
  const counselor=(await f.request('/cases','c')).body.items[0]
  assert.equal(counselor.records[0].text,undefined);assert.equal(counselor.records[0].summary,'协同摘要');assert.equal(counselor.records[1].text,'共享正文')
  const mentor=(await f.request('/cases','m')).body.items[0]
  assert.equal(mentor.records[0].text,'作者正文');assert.equal(mentor.internalSecret,undefined)
})
