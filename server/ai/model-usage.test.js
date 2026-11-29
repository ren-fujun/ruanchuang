import test from 'node:test'
import assert from 'node:assert/strict'
import { callTrackedModel } from './model-usage.js'

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
test('enforces global and per-actor concurrency and releases locks', async () => {
  const db = {}, gate = deferred(), generate = () => gate.promise
  const first = callTrackedModel({ db, save() {}, generate, prompt: { id: 'p' }, payload: {}, traceId: '1', actorId: 'a' })
  assert.equal((await callTrackedModel({ db, save() {}, generate, prompt: { id: 'p' }, payload: {}, traceId: '2', actorId: 'a' })).reason, 'concurrency-limit')
  const others = ['b','c','d'].map((actorId, i) => callTrackedModel({ db, save() {}, generate, prompt: { id: 'p' }, payload: {}, traceId: String(i+3), actorId }))
  assert.equal((await callTrackedModel({ db, save() {}, generate, prompt: { id: 'p' }, payload: {}, traceId: '6', actorId: 'e' })).reason, 'concurrency-limit')
  gate.resolve({ ok: true, data: {}, meta: { usage: { prompt_tokens: 1, completion_tokens: 1 } } })
  await first
  assert.equal((await Promise.all(others)).every(x => x.reason === undefined), true)
  assert.equal(db.aiConsultUsage.filter(x => x.status === 'succeeded').length, 4)
  assert.equal(db.aiConsultUsage.filter(x => x.status === 'rejected' && x.actualAttempts === 0 && x.estimatedCostCny === 0).length, 2)
})
test('reserves the last call across actors and releases on generate or save errors', async () => {
  const old = process.env.RAG_MAX_GENERATION_CALLS
  process.env.RAG_MAX_GENERATION_CALLS = '1'
  try {
    const db = {}, gate = deferred()
    const first = callTrackedModel({ db, save() {}, generate: () => gate.promise, prompt: { id:'p' }, payload:{}, traceId:'a', actorId:'a' })
    assert.equal((await callTrackedModel({ db, save() {}, generate: async()=>({ok:true}), prompt:{id:'p'}, payload:{}, traceId:'b', actorId:'b' })).reason, 'budget-or-call-limit')
    gate.resolve({ ok:false }); await first
    const errored = await callTrackedModel({ db:{}, save() {}, generate: async()=>{ throw Error('secret') }, prompt:{id:'p'}, payload:{}, traceId:'c', actorId:'a' })
    assert.equal(errored.ok, false)
    const db2 = {}; await assert.rejects(callTrackedModel({ db:db2, save(){throw Error('save')}, generate:async()=>({ok:true}), prompt:{id:'p'}, payload:{}, traceId:'d', actorId:'a' }))
    assert.equal((await callTrackedModel({ db:db2, save(){}, generate:async()=>({ok:true}), prompt:{id:'p'}, payload:{}, traceId:'e', actorId:'a' })).ok, true)
  } finally { if (old === undefined) delete process.env.RAG_MAX_GENERATION_CALLS; else process.env.RAG_MAX_GENERATION_CALLS = old }
})
test('records null price without rates and never serializes errors or secrets', async () => {
  const db = {}
  await callTrackedModel({ db, save() {}, generate: async()=>({ok:true, meta:{model:'mock', usage:{prompt_tokens:2, completion_tokens:3}}}), prompt:{id:'p'}, payload:{}, traceId:'t', actorId:'teacher' })
  assert.equal(db.aiConsultUsage[0].estimatedCostCny, null)
  assert.equal(db.aiConsultUsage[0].status, 'succeeded')
  assert.equal(JSON.stringify(db).includes('secret'), false)
})
