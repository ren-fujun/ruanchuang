import test from 'node:test'
import assert from 'node:assert/strict'
import { chatJson, resetLlmRuntime } from './llmClient.js'
import { callTrackedModel, createTrackedCaller } from './model-usage.js'
import { runCognitionChain, knowledgeAgent } from './agents.js'

const prompt = { id: 'accounting-test', version: '1', build: () => ({ system: 'test', user: 'test' }) }
const response = (content, input=10, output=2) => new Response(JSON.stringify({model:'fixture-model',choices:[{message:{content}}],usage:{prompt_tokens:input,completion_tokens:output}}),{status:200})
async function isolated(run) {
  const originalEnv={...process.env}, fetch=globalThis.fetch
  Object.assign(process.env,{DEEPSEEK_API_KEY:'test-placeholder',LLM_MAX_RETRIES:'1',LLM_CACHE_TTL_MS:'10000',RAG_MAX_GENERATION_CALLS:'400',RAG_GENERATION_PRICE_MODEL:'fixture-model',RAG_GENERATION_PRICE_SOURCE:'synthetic-test-prices-not-billing',RAG_GENERATION_INPUT_CNY_PER_MILLION:'1',RAG_GENERATION_OUTPUT_CNY_PER_MILLION:'2'})
  resetLlmRuntime()
  try {await run()} finally {globalThis.fetch=fetch;for(const key of Object.keys(process.env))if(!(key in originalEnv))delete process.env[key];Object.assign(process.env,originalEnv);resetLlmRuntime()}
}
test('unknown first retry usage cannot be replaced by the last successful response',()=>isolated(async()=>{
  let calls=0;globalThis.fetch=async()=>++calls===1?new Response('',{status:500}):response('{}')
  const db={};const result=await callTrackedModel({db,save(){},generate:chatJson,prompt,payload:{},traceId:'retry',actorId:'s'})
  assert.equal(result.ok,true);assert.equal(calls,2)
  const row=db.aiConsultUsage[0];assert.equal(row.actualAttempts,2);assert.equal(row.usageComplete,false);assert.equal(row.usage,null);assert.equal(row.lastResponseUsage.prompt_tokens,10);assert.equal(row.estimatedCostCny,null)
}))
test('invalid JSON preserves returned usage for each attempt and known model-specific prices',()=>isolated(async()=>{
  let calls=0;globalThis.fetch=async()=>++calls===1?response('invalid',10,2):response('{}',20,3)
  const db={};await callTrackedModel({db,save(){},generate:chatJson,prompt,payload:{},traceId:'bad-json',actorId:'s'})
  const row=db.aiConsultUsage[0];assert.equal(row.actualAttempts,2);assert.equal(row.usage.prompt_tokens,30);assert.equal(row.usage.completion_tokens,5);assert.ok(Math.abs(row.estimatedCostCny-0.00004)<1e-10);assert.equal(row.priceSource,'synthetic-test-prices-not-billing')
}))
test('cache hits create one logical record but no second provider attempt or token charge',()=>isolated(async()=>{
  let calls=0;globalThis.fetch=async()=>{calls++;return response('{}')}
  const db={},call=createTrackedCaller({db,save(){},generate:chatJson,actorId:'s',traceId:'cache'})
  await call({prompt,payload:{}});await call({prompt,payload:{}})
  assert.equal(calls,1);assert.equal(db.aiConsultUsage.length,2);assert.equal(db.aiConsultUsage[1].cached,true);assert.equal(db.aiConsultUsage[1].actualAttempts,0);assert.equal(db.aiConsultUsage[1].estimatedCostCny,0)
  process.env.RAG_GENERATION_PRICE_MODEL='different-model'
  await call({prompt,payload:{different:true}});assert.equal(db.aiConsultUsage[2].estimatedCostCny,null)
}))
test('cognition injects the tracked caller into intent, risk and eligible knowledge without storing payloads',()=>isolated(async()=>{
  const db={},purposes=[]
  const modelCall=createTrackedCaller({db,save(){},actorId:'student',traceId:'cognition',generate:async options=>{purposes.push(options.prompt.id);return {ok:false,reason:'timeout',attempts:1,meta:{accounting:{attempts:[{number:1,dispatched:true,status:'failed',model:null,usage:null,reason:'timeout'}]}}}}})
  const result=await runCognitionChain({text:'奖学金申请需要哪些材料',modelCall})
  assert.ok(result.analysis);assert.ok(purposes.includes('intent.analysis'));assert.ok(purposes.includes('risk.scan'))
  await knowledgeAgent({ text: '校园卡一卡通饭卡丢失补办怎么办', modelCall })
  assert.ok(purposes.includes('answer.selfservice'))
  assert.equal(db.aiConsultUsage.every(row=>row.actorId==='student'&&row.traceId==='cognition'),true)
  assert.equal(JSON.stringify(db).includes('奖学金'),false)
}))
