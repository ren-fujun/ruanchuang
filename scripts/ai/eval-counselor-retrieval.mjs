import fs from 'node:fs/promises'
import path from 'node:path'
import {createMemoryDemo} from '../../server/ai/consult-memory-demo.js'
import {eligibleMemories,safeMemoryActions,consultationFacet} from '../../server/ai/consult-memory.js'
const materials='D:/知行桥/运行/赛前评测材料-v1-20261204'
const output='D:/知行桥/运行/辅导员P0执行证据'
const dataset=JSON.parse(await fs.readFile(path.join(materials,'03召回标注集/候选池与10查询.json'),'utf8'))
const f=createMemoryDemo();f.db.tickets=[];const account=f.db.consultMemory.byCounselor[f.teacher.id];account.records={}
f.db.users.push({id:'other-pupil',role:'student',educationLevel:'undergraduate',counselorIds:['other-teacher']},{id:'other-teacher',role:'counselor',studentIds:['other-pupil']})
const category=facet=>['综测','奖学金','助学金','贷款','困难认定','通用'].includes(facet)?'奖助资助':facet==='报修'?'宿舍生活':facet==='心理'?'心理支持':'学籍教务'
for(const c of dataset.candidatePool) {
 const old=c.owner==='teacher-B'
 const source={...f.target,id:c.id,studentId:old?'other-pupil':f.student.id,chatCounselorId:old?'other-teacher':f.teacher.id,title:c.title,description:c.title,category:category(c.facet),status:c.eligibility==='reopened'?'pending_review':'awaiting_confirm',resolutionMode:c.eligibility==='reopened'?undefined:'counselor-direct',ai:{tags:[],summary:c.title},timeline:[{id:c.id+'-resolution',type:'awaiting_confirm'}]}
 f.db.tickets.push(source);account.records[c.id]={eventId:c.id+'-resolution',at:'2026-12-04T00:00:00Z',actions:c.eligibility==='empty-actions'?[]:safeMemoryActions(c.method)}
}
const rows=[]
for(const q of dataset.queries) {
 const facet=consultationFacet(q.question)
 const target={...f.target,id:q.id,title:q.question,description:q.question,category:category(facet||q.facet),ai:{summary:q.question,tags:[]}}
 const returned=eligibleMemories(f.db,target,f.teacher).slice(0,3)
 const actual=returned.map((x,i)=>{const label=q.candidateJudgments.find(c=>c.candidateId===x.ticket.id);return {rank:i+1,candidateId:x.ticket.id,score:x.score,referenceLabel:label.designExpected,referenceReason:label.designReason,humanLabel:null}})
 const applicable=actual.filter(x=>x.referenceLabel==='适用')
 rows.push({queryId:q.id,question:q.question,facet,actualReturned:actual,hasApplicable:applicable.length>0,missedReference:q.designExpectedApplicable.filter(id=>!actual.some(x=>x.candidateId===id)),empty:!actual.length,hasReferenceApplicable:q.designExpectedApplicable.length>0})
}
const returned=rows.flatMap(x=>x.actualReturned), relevant=returned.filter(x=>x.referenceLabel==='适用')
const summary={reference:'design-expectations-only-pending-human-confirmation',strictRelevantRate:returned.length?relevant.length/returned.length:null,totalReturned:returned.length,relevantReturned:relevant.length,queriesWithApplicable:rows.filter(x=>x.hasApplicable).length,totalQueries:rows.length,crossFacetMismatches:rows.flatMap(x=>x.actualReturned.filter(y=>y.referenceLabel==='不适用').map(y=>({queryId:x.queryId,...y}))),missedQueries:rows.filter(x=>x.hasReferenceApplicable&&!x.hasApplicable).map(x=>x.queryId),omittedCandidateIds:rows.filter(x=>x.missedReference.length).map(x=>({queryId:x.queryId,candidateIds:x.missedReference})),emptyQueries:rows.filter(x=>x.empty).map(x=>({queryId:x.queryId,expectedApplicable:x.hasReferenceApplicable}))}
await fs.mkdir(output,{recursive:true})
await fs.writeFile(path.join(output,'retrieval-'+Date.now()+'.json'),JSON.stringify({createdAt:new Date().toISOString(),dataOrigin:'synthetic',humanReview:'pending',summary,rows},null,2))
console.log(JSON.stringify(summary,null,2))
