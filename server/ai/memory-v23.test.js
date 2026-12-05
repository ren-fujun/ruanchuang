import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import http from 'node:http'
import {once} from 'node:events'
import {selectMemory,buildCandidates} from './memory-select.js'
import {createMemoryDemo} from './consult-memory-demo.js'
import {eligibleMemories} from './consult-memory.js'
import {workspaceMemory,generateWorkspace} from './workspace-assistant.js'
import {assistContext} from './counselor-assist.js'
const offline=async()=>({ok:false,reason:'offline'})
for(const split of ['development','acceptance']){
 const cases=JSON.parse((await fs.readFile(new URL('./fixtures/memory-v23/'+split+'.json',import.meta.url),'utf8')).replace(/^\uFEFF/,''))
 for(const c of cases)test(split+': '+c.id,async()=>{
  const input={ticket:{id:'t',studentId:'s',description:c.question,timeline:[]},counselorId:'c',eventId:'e',result:c.result,messages:c.correction?[{id:'m',ticketId:'t',senderId:'s',seq:1,text:c.correction}]:[]}
  const card=await selectMemory(input,{generate:offline}),all=JSON.stringify([card.finalQuestion,card.context,card.replies])
  assert.equal(card.facet,c.facet);for(const term of c.contains)assert.ok(all.includes(term),term);assert.equal(card.needsReconciliation,c.conflict===true)
  assert.equal(card.recordedActions.length,0,'unrecorded advice must not become completed operation')
  const candidates=buildCandidates(input).candidates
  for(const item of [...card.context,...card.replies])assert.ok(candidates.some(x=>x.text===item.text&&x.ref.id===item.ref.id))
  if(c.correction)assert.ok(!card.finalQuestion.text.includes(c.question),'superseded topic excluded')
 })
}
test('conflicted source wholly excluded in workbench and ticket assist, still retained',async()=>{
 const {db,teacher,target}=createMemoryDemo(),id='DEMO-MEMORY-001',account=db.consultMemory.byCounselor[teacher.id]
 account.records[id].needsReconciliation=true
 assert.ok(!eligibleMemories(db,target,teacher).some(x=>x.ticket.id===id))
 assert.ok(!workspaceMemory(db,teacher,'综测材料核对').items.some(x=>x.ticketId===id))
 const before=assistContext(db,target,teacher);assert.equal(before.memoryCount,2)
 assert.equal(account.records[id].needsReconciliation,true)
 let payload;await generateWorkspace({db,actor:teacher,text:'综测材料核对',generate:async args=>{payload=args.payload;return {ok:false}}});assert.ok(!JSON.stringify(payload.history).includes(id))
})
test('historical amounts and dates never enter method context',()=>{
 const {db,teacher}=createMemoryDemo(),record=db.consultMemory.byCounselor[teacher.id].records['DEMO-MEMORY-001']
 record.replies=[{text:'上学年3000元，10月1日截止',ref:{kind:'timeline',id:record.eventId}}]
 const memory=workspaceMemory(db,teacher,'综测材料核对');assert.doesNotMatch(JSON.stringify(memory),/3000|10月1日/)
})
test('actual chatJson request reaches isolated provider with proper prompt object',async t=>{
 const keys=['DEEPSEEK_API_KEY','DEEPSEEK_BASE_URL','LLM_MAX_RETRIES','LLM_TIMEOUT_MS'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));let seen=false
 const server=http.createServer(async(req,res)=>{let body='';for await(const part of req)body+=part;const data=JSON.parse(body);const payload=JSON.parse(data.messages.find(m=>m.role==='user').content);const s=payload.candidates.filter(c=>c.role==='student'),r=payload.candidates.filter(c=>c.role!=='student');seen=true;res.setHeader('content-type','application/json');res.end(JSON.stringify({model:'isolated-provider',usage:{prompt_tokens:10,completion_tokens:5},choices:[{message:{content:JSON.stringify({finalQuestionIds:[...new Set([s[0].id,s.at(-1).id])],supplementIds:[],replyIds:[r.at(-1).id]})}}]}))})
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{for(const k of keys)old[k]===undefined?delete process.env[k]:process.env[k]=old[k];await new Promise(r=>server.close(r))})
 process.env.DEEPSEEK_API_KEY='isolated-test-only';process.env.DEEPSEEK_BASE_URL='http://127.0.0.1:'+server.address().port;process.env.LLM_MAX_RETRIES='0';process.env.LLM_TIMEOUT_MS='1000'
 const card=await selectMemory({ticket:{id:'t',studentId:'s',title:'综测材料是否需要重交？'},counselorId:'c',messages:[],eventId:'e',result:'建议核对收件记录。'})
 assert.equal(seen,true);assert.equal(card.method,'model');assert.equal(card.model.id,'isolated-provider')
})
