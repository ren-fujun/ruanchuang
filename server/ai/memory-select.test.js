import test from 'node:test'
import assert from 'node:assert/strict'
import {selectMemory,buildCandidates} from './memory-select.js'
const input={ticket:{id:'t',studentId:'s',title:'综测材料是否重交'},messages:[],counselorId:'c',eventId:'e',result:'无需重新提交，请保留回执。'}
const offline=async()=>({ok:false,reason:'offline'})
test('result-only preserves negative and real source',async()=>{const c=await selectMemory(input,{generate:offline});assert.equal(c.status,'ready');assert.match(c.replies[0].text,/无需重新提交/);assert.deepEqual(c.replies[0].ref,{kind:'timeline',id:'e'})})
test('invalid ID falls back',async()=>{const c=await selectMemory(input,{generate:async()=>({ok:true,data:{finalQuestionIds:['fake'],supplementIds:[],replyIds:[]}})});assert.equal(c.method,'rules');assert.equal(c.fallbackReason,'invalid_id')})
test('student cannot be answer',async()=>{const {candidates}=buildCandidates(input);const c=await selectMemory(input,{generate:async()=>({ok:true,data:{finalQuestionIds:[candidates[0].id],supplementIds:[],replyIds:[candidates[0].id]}})});assert.equal(c.fallbackReason,'role_mismatch')})
test('latest correction replaces original',async()=>{const c=await selectMemory({...input,messages:[{id:'m',ticketId:'t',senderId:'s',seq:1,text:'更正：我问的是奖学金材料，不是综测。'}]},{generate:offline});assert.match(c.finalQuestion.text,/奖学金/);assert.equal(c.facet,'奖学金')})
test('redacts before model',async()=>{let payload;await selectMemory({...input,identities:['张小明'],result:'张小明的号码13812345678，无需重交。'},{generate:async args=>{payload=args.payload;return {ok:false}}});assert.doesNotMatch(JSON.stringify(payload),/张小明|13812345678/)})
test('empty reply insufficient',async()=>{const c=await selectMemory({...input,result:''},{generate:offline});assert.equal(c.status,'insufficient')})
test('valid selection uses originals',async()=>{const {candidates}=buildCandidates(input);const c=await selectMemory(input,{generate:async()=>({ok:true,data:{finalQuestionIds:[candidates[0].id],supplementIds:[],replyIds:[candidates[1].id]}})});assert.equal(c.method,'model');assert.equal(c.replies[0].text,input.result)})
test('timeout falls back',async()=>{const c=await selectMemory(input,{generate:()=>new Promise(()=>{}),timeoutMs:5});assert.equal(c.fallbackReason,'timeout')})


test('unsent drafts and failed messages are excluded from remembered replies',async()=>{const c=await selectMemory({...input,result:'',messages:[{id:'draft',ticketId:'t',senderId:'c',text:'已批准，保证通过。',status:'draft'},{id:'failed',ticketId:'t',senderId:'c',text:'已批准。',deliveryStatus:'failed'}]},{generate:offline});assert.equal(c.status,'insufficient');assert.equal(c.replies.length,0)})
test('result and actually persisted sent reply have different provenance',async()=>{const c=await selectMemory({...input,messages:[{id:'sent',ticketId:'t',senderId:'c',seq:1,text:'建议先核对收件记录。',status:'sent'}]},{generate:offline});assert.ok(c.replies.some(x=>x.kind==='sent-reply'));assert.ok(c.replies.some(x=>x.kind==='resolution-result'))})
