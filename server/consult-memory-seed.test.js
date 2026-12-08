import test from 'node:test'
import assert from 'node:assert/strict'
import {createMemoryDemo} from './ai/consult-memory-demo.js'
import {eligibleMemories,isConsultationTicket,safeMemoryActions,memoryProfile} from './ai/consult-memory.js'
import {assistContext,generateAssist,safeSummaryText} from './ai/counselor-assist.js'
test('demo has three genuinely related sources; other topics and repairs stay separate',()=>{
 const f=createMemoryDemo(),items=eligibleMemories(f.db,f.target,f.teacher)
 assert.equal(items.length,3)
 assert.ok(items.every(x=>x.ticket.id!=='DEMO-MEMORY-OTHER'))
 assert.equal(eligibleMemories(f.db,f.cold,f.teacher).length,0)
 assert.equal(isConsultationTicket(f.repair),false)
 assert.equal(isConsultationTicket({category:'心理支持',location:'线上咨询'}),false)
 assert.equal(eligibleMemories(f.db,f.target,{id:'other',role:'counselor'}).length,0)
 assert.ok(memoryProfile(items).some(x=>x.count>=2))
})
test('empty records remain stored but cannot inflate displayed count or model memory',()=>{
 const f=createMemoryDemo(),record=f.db.consultMemory.byCounselor[f.teacher.id].records['DEMO-MEMORY-001']
 record.actions=[]
 assert.equal(eligibleMemories(f.db,f.target,f.teacher).length,2)
 assert.ok(f.db.consultMemory.byCounselor[f.teacher.id].records['DEMO-MEMORY-001'])
})
test('additional actions preserve privacy, order, and legacy exact extraction',()=>{
 assert.deepEqual(safeMemoryActions('核对学院政策，手机号13800138000。确认材料提交记录。'),['核对适用的当期规定或通知。','确认相关材料或提交记录。'])
 const a=safeMemoryActions('已转介到学院资助中心，并在三天后回访学生。保存处理记录。')
 assert.deepEqual(a,['转介到负责部门或老师处理。','处理后再回访或跟进确认。','留存处理记录或材料凭证。'])
 assert.ok(!a.join('').includes('三天'))
})
test('generation rejects memory changed during model call and validates method suggestions',async()=>{
 const f=createMemoryDemo(),account=f.db.consultMemory.byCounselor[f.teacher.id],args={db:f.db,ticket:f.target,actor:f.teacher,save:()=>{},kind:'summary'}
 await assert.rejects(generateAssist({...args,generate:async()=>{account.hidden=['DEMO-MEMORY-001'];return {ok:false}}}),{code:'AI_CONTEXT_STALE'})
 account.hidden=[]
 const context=assistContext(f.db,f.target,f.teacher)
 const result=await generateAssist({...args,generate:async()=>({ok:true,data:{summary:[{sourceId:'ticket',quote:f.target.description,text:'学生已提交材料，只想核对是否需要重交。'}],handlingSuggestions:[{methodId:context.handlingMemory[0].id,sourceId:'ticket',quote:'学院通知版本我不确定'},{methodId:'fabricated',sourceId:'ticket',quote:f.target.description}]}})})
 assert.equal(result.memoryInfo.availableCount,3)
 assert.equal(result.memoryInfo.count,0) // summary supplied history, but no source-backed method was inserted
 assert.equal(result.handlingSuggestions.length,1)
 assert.equal(result.handlingSuggestions[0].text,context.handlingMemory[0].text)
 account.enabled=false
 assert.equal(assistContext(f.db,f.target,f.teacher).handlingMemory.length,0)
})

test('paraphrase cannot introduce unsupported amounts, dates or approval conclusions',()=>{
 const source='想了解申请材料如何提交。'
 assert.equal(safeSummaryText('申请已经批准，可以获得资助。',source),source)
 assert.equal(safeSummaryText('请在12月6日提交材料。',source),source)
 assert.equal(safeSummaryText('学生想了解材料的提交方式。',source),'学生想了解材料的提交方式。')
})
