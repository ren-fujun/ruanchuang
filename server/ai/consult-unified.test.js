import test from 'node:test'
import assert from 'node:assert/strict'
import {createConsultService} from './consult.js'
const user={id:'s',role:'student',educationLevel:'undergraduate',college:'计算机学院',grade:'2023'}
const offline=()=>{throw Error('workflow must not depend on model or vector service')}
test('unified consultation handles life workflows and followups offline',async()=>{
 const service=createConsultService({db:{},save(){},retrieve:offline,generate:offline})
 const first=await service.consult(user,{text:'怎么预约辅导员？'})
 assert.equal(first.next.path,'/student/appointments');assert.equal(first.engine,'verified-workflow')
 const leave=await service.consult(user,{sessionId:first.sessionId,text:'本科生请假找谁？'})
 assert.equal(leave.next.path,'/student/leaves');assert.match(leave.answer,/辅导员/)
 const repair=await service.consult(user,{text:'宿舍空调不制冷怎么报修？'})
 assert.equal(repair.next.path,'/student/repairs/new');assert.match(repair.answer,/1\./)
 const progress=await service.consult(user,{sessionId:repair.sessionId,text:'已经报修了没人接单'})
 assert.equal(progress.next.path,'/student/repairs')
})
test('generation failure with retrieved sources never pretends knowledge is missing',async()=>{
 const source={id:'p',title:'合成综测条款',excerpt:'这是合成的完整原文片段，不代表学校真实政策。',source:'https://example.org/p'}
 const service=createConsultService({db:{},save(){},retrieve:async()=>({engine:'hybrid',citations:[source]}),generate:async()=>({ok:false,reason:'bad-json'})})
 const r=await service.consult(user,{text:'综测计分构成'})
 assert.equal(r.engine,'source-excerpts');assert.equal(r.generationUnavailable,true)
 assert.match(r.answer,/未能完成整理/);assert.ok(r.answer.includes(source.excerpt));assert.doesNotMatch(r.answer,/没有足够/)
 assert.equal(r.citations[0].id,'p')
})

test('model rewriting cannot erase original document title from retrieval',async()=>{
 let seen=''
 const service=createConsultService({db:{},save(){},retrieve:async query=>{seen=query;return {citations:[]}},generate:async()=>({ok:true,data:{query:'综合测评计算方法'}})})
 await service.consult(user,{text:'综测计分构成'})
 assert.match(seen,/综测计分构成/);assert.match(seen,/综合测评计算方法/)
})

test('short follow-up retains previous active question; explicit topic switch does not',async()=>{
 const queries=[]
 const service=createConsultService({db:{},save(){},retrieve:async query=>{queries.push(query);return {engine:'unavailable',citations:[]}},generate:async()=>({ok:false,reason:'offline'})})
 const first=await service.consult(user,{text:'本科生转专业有什么基本要求？'})
 await service.consult(user,{sessionId:first.sessionId,text:'那需要什么时候申请？'})
 assert.match(queries[1],/转专业/)
 await service.consult(user,{sessionId:first.sessionId,text:'换个问题，对处分不服可以怎么申诉？'})
 assert.doesNotMatch(queries[2],/转专业/)
})
test('unanswered follow-up presents retrieved excerpts without claiming an answer',async()=>{
 const source={id:'source',documentId:'d',title:'合成规定',excerpt:'申请时间由学院另行通知。',source:'https://example.org/p'}
 const service=createConsultService({db:{},save(){},retrieve:async()=>({engine:'hybrid',citations:[source]}),generate:async()=>({ok:true,data:{claims:[],insufficient:true}})})
 const first=await service.consult(user,{text:'转专业有什么要求？'})
 const next=await service.consult(user,{sessionId:first.sessionId,text:'那需要什么时候申请？'})
 assert.equal(next.engine,'source-excerpts');assert.equal(next.evidenceStatus,'partial');assert.match(next.answer,/尚不能依据/);assert.match(next.answer,/申请时间由学院另行通知/);assert.equal(next.citations[0].id,'source')
})
test('unified consultation gives a relevant follow-up when knowledge is unavailable',async()=>{
 const service=createConsultService({db:{},save(){},retrieve:async()=>({citations:[]}),generate:async()=>({ok:false})})
 const academic=await service.consult(user,{text:'挂科两门，担心延毕'})
 assert.match(academic.answer,/重修安排|毕业条件/);assert.doesNotMatch(academic.answer,/补充发生地点/)
 const aid=await service.consult(user,{text:'我能不能保证拿到助学金？'})
 assert.match(aid.answer,/无法保证/)
})