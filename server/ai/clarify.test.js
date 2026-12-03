import test from 'node:test'
import assert from 'node:assert/strict'
import {decideClarification as decide} from './clarify.js'
import {createConsultService} from './consult.js'
import {consultationContext} from './consult-context.js'
const cases=[
 ['T1','综测怎么算？',null], ['T2','我的加分没算进去','bonusType'],
 ['T3','这个表怎么填？','form'], ['T4','我想找辅导员签字','document'],
 ['T5','宿舍有问题','problem'], ['T6','申请什么时候截止？','matter']
]
for(const [id,text,key] of cases) test(id+' relevant missing condition',()=>{
 const d=decide({text}); assert.equal(d.key,key); assert.doesNotMatch(d.question||'',/地点|时间和/)
})
test('T7 repeated semantic question is stopped',()=>assert.equal(decide({text:'我的加分没计入',previousDecisions:[{key:'bonusType',question:'哪类？'}]}).kind,'clarification-limit'))
test('T8 unknown information is not requested again',()=>assert.equal(decide({text:'不知道',previousDecisions:[{key:'form',question:'哪份？'}]}).kind,'cannot-provide'))
test('T9 correction question does not retire facts',()=>{
 const context=consultationContext({turns:[{text:'银行卡信息'}],context:{facts:[{text:'银行卡信息',sourceTurn:1}]}},'这样不对吗？')
 assert.equal(context.corrected,false)
 const change=consultationContext({turns:[],context:{}},'把银行卡改成另一张')
 assert.equal(change.updateMode,'supplement')
})
test('T10 explicit switch starts a new topic',()=>assert.equal(consultationContext({turns:[{text:'综测'}]},'换个问题，如何预约').activeSinceTurn,2))
test('T11 missing knowledge is not disguised as clarification',()=>assert.equal(decide({text:'综测成绩由哪些部分构成？'}).kind,'knowledge-gap'))
test('T12 partial grounded answer survives model clarification',async()=>{
 let retrieved=0
 const service=createConsultService({db:{},save(){},retrieve:async()=>{retrieved++;return {citations:[{id:'p',source:'https://example.org/p',excerpt:'可以提交加分复核申请。'}]}},generate:async({prompt})=>({ok:true,data:prompt.id.endsWith('understand')?{clarification:'请提供时间地点？',questions:['时间','地点']}:{claims:[{text:'可以提交加分复核申请。',citationIds:['p'],support:[{citationId:'p',quote:'可以提交加分复核申请。'}]}]}})})
 const result=await service.consult({id:'synthetic'}, {text:'我的加分没算进去'})
 assert.equal(retrieved,1); assert.match(result.answer,/复核申请/);assert.match(result.clarification,/哪一类/);assert.doesNotMatch(result.answer,/时间地点/)
})

test('known bonus category and known document are not requested again',()=>{
 assert.equal(decide({text:'我的竞赛加分没算进去'}).question,null)
 assert.equal(decide({text:'我需要签字',previousTexts:['这是成绩单']}).question,null)
})
test('actual consultation sessions stop repeated questions and accept unknown',async()=>{
 const db={};let reads=0
 const service=createConsultService({db,save(){},retrieve:async()=>{reads++;return {citations:[]}},generate:async()=>({ok:true,data:{clarification:'时间和地点？'}})})
 const a=await service.consult({id:'s'},{text:'我的加分没算进去'})
 assert.match(a.clarification,/哪一类/)
 const b=await service.consult({id:'s'},{sessionId:a.sessionId,text:'不知道'})
 assert.equal(b.clarification,null);assert.equal(b.clarificationDecision.kind,'cannot-provide')
 const c=await service.consult({id:'s'},{sessionId:a.sessionId,text:'我的加分没算进去'})
 assert.equal(c.clarification,null);assert.equal(reads,3)
 assert.equal(db.aiConsultations[0].turns.length,3)
})
test('identified previous form is downloadable while requesting filling guidance',async()=>{
 const service=createConsultService({db:{},save(){},retrieve:async()=>({citations:[]}),generate:async()=>({ok:true,data:{}})})
 const user={id:'s',role:'student',college:'计算机学院',grade:'2023级'}
 const first=await service.consult(user,{text:'请给我综测加分申请表'})
 const next=await service.consult(user,{sessionId:first.sessionId,text:'这个表怎么填？'})
 assert.equal(next.downloadableFiles.length,1);assert.equal(next.clarification,null)
 assert.match(next.answer,/没有足够/)
})

test('explicit alternative topic expressions retire prior topic',()=>{
 for(const text of ['换问校园卡','我想换到请假']){
 const next=consultationContext({turns:[{text:'综测'}],context:{facts:[{text:'综测',sourceTurn:1}]}},text)
 assert.equal(next.activeSinceTurn,2);assert.ok(!next.facts.some(f=>f.text==='综测'))
 }
})
