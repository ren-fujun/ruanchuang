import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { chunkText, permitted, loadCorpus, fuse, lexicalSearch, importCorpus, retrieve, embed } from './index.js'
const scope = { school: '测试大学', college: '测试学院', grade: '2023级' }
test('chunks retain text including last fragment with bounded size', () => {
  const text = '综测申请材料及复核流程。'.repeat(180)
  const chunks = chunkText(text)
  assert.ok(chunks.length > 1); assert.ok(chunks.every(c => c.length <= 651)); assert.ok(chunks.at(-1).endsWith('流程。'))
})
test('scope and validity are enforced before retrieval', () => {
  const c = { scope: { school: '测试大学', college: '测试学院', grades: ['2023'] } }
  assert.equal(permitted(c, scope), true)
  assert.equal(permitted(c, { ...scope, college: '其他学院' }), false)
  assert.equal(permitted(c, { ...scope, grade: '' }), false)
  assert.equal(permitted({ ...c, effectiveUntil: '2020-01-01' }, scope), false)
})
test('numbered clauses remain independently retrievable with surrounding context', () => {
  const chunks = chunkText('二、组织流程\n1.测评分以专业排名。\n2.成绩应由学工办复核。\n（3）公示至少三个工作日。')
  assert.ok(chunks.length >= 2)
  assert.ok(chunks.some(c => c.includes('（3）公示至少三个工作日。')))
  assert.ok(chunks.every(c => c.length <= 651))
})
test('rank fusion and lexical retrieval use actual matching candidates', () => {
  assert.deepEqual(fuse([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }]), ['b', 'a', 'c'])
  assert.equal(lexicalSearch('综测复核', [{ id: 'a', title: '综测', excerpt: '提交复核材料' }, { id: 'b', title: '就业', excerpt: '软件开发' }])[0].id, 'a')
})
test('review is required; duplicate text deduplicates; traversal rejected', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-unit-'))
  try {
    fs.writeFileSync(path.join(dir, 'policy.md'), '综测申请材料及复核流程。'.repeat(20))
    const doc = { id: 'a', title: '合成测试', file: 'policy.md', reviewed: true, reviewedAt: '2026-11-27', source: 'https://example.org', scope, kind: 'policy' }
    assert.equal(loadCorpus([{ ...doc, reviewed: false }], dir).length, 0)
    assert.equal(loadCorpus([doc, { ...doc, id: 'b' }], dir).length, 1)
    assert.throws(() => loadCorpus([{ ...doc, file: '../secret.md' }], dir), /Invalid source/)
  } finally { fs.rmSync(dir, { recursive: true }) }
})
test('import reuses embeddings, failure preserves index, queries filter IDs, unavailable vectors degrade', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rag-pipeline-')), previous = process.env.RAG_DATA_DIR
  process.env.RAG_DATA_DIR = dir
  try {
    fs.writeFileSync(path.join(dir, 'policy.md'), '综测申请材料及复核流程。'.repeat(20))
    const manifest = [{ id: 'a', title: '合成测试', file: 'policy.md', reviewed: true, reviewedAt: '2026-11-27', source: 'https://example.org', scope, kind: 'policy' }]
    let calls = 0, requestedFilter = null, fail = false
    const embedImpl = async texts => { calls++; return { vectors: texts.map(() => Array(1024).fill(.1)), usage: { total_tokens: 10 } } }
    const fetchImpl = async (url, init) => {
      if (fail && init.method === 'PUT') return { ok: false, status: 500 }
      if (url.includes('/points/query')) { requestedFilter = JSON.parse(init.body).filter; const snap = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'))); return { ok: true, json: async () => ({ result: { points: [{ id: snap.chunks[0].id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), score: .9 }, { id: 'forbidden', score: 1 }] } }) } }
      return { ok: true, json: async () => ({ result: true }) }
    }
    const first = await importCorpus({ manifest, sourceDir: dir, embedImpl, fetchImpl })
    assert.equal(first.embedded, 1)
    const second = await importCorpus({ manifest, sourceDir: dir, embedImpl, fetchImpl }); assert.equal(second.reused, 1); assert.equal(calls, 1)
    const old = fs.readFileSync(path.join(dir, 'index.json'), 'utf8'); fail = true
    await assert.rejects(importCorpus({ manifest, sourceDir: dir, embedImpl, fetchImpl }))
    assert.equal(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'), old); fail = false
    const found = await retrieve('综测', { scope, embedImpl, fetchImpl }); assert.equal(found.engine, 'hybrid'); assert.equal(found.citations.length, 1); assert.equal(found.telemetry.denseCandidateCount, 1)
    assert.equal(requestedFilter.must[0].match.any.length, 1)
    assert.equal(found.telemetry.cacheHit, false); assert.ok(found.telemetry.rankedCandidates[0].clauseId)
    assert.equal(calls, 2); assert.equal(found.usage.total_tokens, 10)
    const cached = await retrieve('综测', { scope, embedImpl, fetchImpl }); assert.equal(cached.telemetry.cacheHit, true); assert.equal(cached.usage, null); assert.equal(calls, 2)
    const baseline = await retrieve('综测', { scope, embedImpl, fetchImpl, mode: 'lexical' }); assert.equal(baseline.engine, 'bm25-baseline'); assert.equal(baseline.cacheHit, false); assert.equal(calls, 2)
    const isolated = await retrieve('综测', { scope, embedImpl: async texts => { calls++; return { vectors: texts.map(() => Array(1024).fill(.2)), usage: { total_tokens: 10 } } }, fetchImpl }); assert.equal(isolated.telemetry.cacheHit, false); assert.equal(calls, 3)
    const beforeCollection = JSON.parse(fs.readFileSync(path.join(dir, 'index.json')))
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ ...beforeCollection, collection: `${beforeCollection.collection}_new` }))
    const newCollection = await retrieve('综测', { scope, embedImpl, fetchImpl }); assert.equal(newCollection.telemetry.cacheHit, false); assert.equal(calls, 4)
    const realNow = Date.now
    try { Date.now = () => realNow() + 3600001; const expired = await retrieve('综测', { scope, embedImpl, fetchImpl }); assert.equal(expired.cacheHit, false); assert.equal(calls, 5) }
    finally { Date.now = realNow }
    let release, parallelCalls = 0
    const parallelEmbed = async () => { parallelCalls++; await new Promise(resolve => { release = resolve }); return { vectors: [Array(1024).fill(.3)], usage: { total_tokens: 1 } } }
    const pendingA = retrieve('并发向量', { scope, embedImpl: parallelEmbed, fetchImpl })
    const pendingB = retrieve('并发向量', { scope, embedImpl: parallelEmbed, fetchImpl })
    release(); const parallel = await Promise.all([pendingA, pendingB]); assert.equal(parallelCalls, 1); assert.equal(parallel[1].cacheHit, true)
    const unavailable = await retrieve('综测', { scope, embedImpl: async () => { throw new Error('offline') } }); assert.equal(unavailable.engine, 'bm25-degraded')
    let failures = 0
    const flaky = async texts => { failures++; if (failures === 1) throw new Error('temporary'); return { vectors: texts.map(() => Array(1024).fill(.3)), usage: { total_tokens: 1 } } }
    assert.equal((await retrieve('失败重试', { scope, embedImpl: flaky, fetchImpl })).engine, 'bm25-degraded')
    assert.equal((await retrieve('失败重试', { scope, embedImpl: flaky, fetchImpl })).engine, 'hybrid'); assert.equal(failures, 2)
    let synchronousCalls = 0
    const synchronous = texts => { synchronousCalls++; if (synchronousCalls === 1) throw new Error('sync failure'); return Promise.resolve({vectors:texts.map(()=>Array(1024).fill(.1))}) }
    assert.equal((await retrieve('同步失败', {scope, embedImpl:synchronous, fetchImpl})).engine, 'bm25-degraded')
    assert.equal((await retrieve('同步失败', {scope, embedImpl:synchronous, fetchImpl})).engine, 'hybrid'); assert.equal(synchronousCalls, 2)
    assert.equal((await retrieve('综测', { scope: { ...scope, college: '其他学院' }, embedImpl, fetchImpl })).citations.length, 0)
  } finally { if (previous === undefined) delete process.env.RAG_DATA_DIR; else process.env.RAG_DATA_DIR = previous; fs.rmSync(dir, { recursive: true }) }
})
test('real embedding adapter rejects missing credentials and invalid dimensions', async () => {
  const previous = process.env.EMBEDDING_API_KEY
  try {
    delete process.env.EMBEDDING_API_KEY
    await assert.rejects(embed(['test']), /not configured/)
    process.env.EMBEDDING_API_KEY = 'synthetic-test-only'
    await assert.rejects(embed(['test'], { fetchImpl: async () => ({ ok: true, json: async () => ({ data: [{ index: 0, embedding: [1] }] }) }) }), /shape/)
  } finally { if (previous === undefined) delete process.env.EMBEDDING_API_KEY; else process.env.EMBEDDING_API_KEY = previous }
})

test('direct title requests retain matching document despite fused rank',async()=>{
 const {prioritizeTitles}=await import('./index.js')
 const chunks=[{id:'a',title:'综测计分构成（2024版条款）'},{id:'b',title:'其他条款'}]
 assert.deepEqual(prioritizeTitles('请说明综测计分构成',chunks,['b']),['a','b'])
 assert.deepEqual(prioritizeTitles('其他问题',chunks,['b']),['b'])
})

test('overview retrieval includes complementary scoped sections',async()=>{const {prioritizeTitles}=await import('./index.js');const chunks=[{id:'formula',title:'综测计分构成',excerpt:'25%与70%'},{id:'process',title:'综测组织、公示',excerpt:'初步测评'},{id:'appeal',title:'综测组织、公示',excerpt:'公示期'},{id:'materials',title:'证明材料、重复',excerpt:'证明材料'}];assert.deepEqual(prioritizeTitles('综测的细则',chunks,['process']),['formula','process','appeal','materials'])})


test('eligibility questions prioritize the relevant scoped clause without affecting other questions', async () => {
 const {prioritizeTitles}=await import('./index.js')
 const chunks=[{id:'committee',title:'免试攻读硕士办法',excerpt:'成立推免工作小组，负责组织评选。'}, {id:'conditions',title:'免试攻读硕士办法',excerpt:'申请推免生资格的条件\n（一）必备条件'}, {id:'other',title:'助学金办法',excerpt:'申请推免生资格的条件'}, {id:'outside',title:'免试攻读硕士办法',excerpt:'申请推免生资格的条件',scope:{school:'其他大学'}}]
 const scoped=chunks.filter(c=>!c.scope || permitted(c,{school:'测试大学'}))
 assert.equal(prioritizeTitles('保研有哪些资格要求？',scoped,['committee','other'])[0],'conditions')
 assert.equal(prioritizeTitles('推免工作小组负责什么？',scoped,['committee'])[0],'committee')
 assert.equal(prioritizeTitles('奖学金申请条件有哪些？',scoped,['other'])[0],'other')
 assert.equal(prioritizeTitles('推免有哪些申请条件？',scoped.filter(c=>c.id!=='conditions'),['committee'])[0],'committee')
 assert.ok(!prioritizeTitles('推免有哪些申请条件？',scoped,['committee']).includes('outside'))
})


test('eligibility retrieval keeps important exceptions and restrictions alongside the main rule', async () => {
 const {prioritizeTitles}=await import('./index.js')
 const c=[{id:'tr-main',title:'本科生转专业工作管理办法',excerpt:'学生第一学年初修课程无不及格记录，可申请转专业。'}, {id:'tr-exception',title:'本科生转专业工作管理办法',excerpt:'符合下列情形之一的学生，转专业不受接收名额限制。'}, {id:'tr-limit',title:'本科生转专业工作管理办法',excerpt:'有下列情形之一的，不得申请转专业：'}, {id:'award-main',title:'本科生国家奖学金评审办法',excerpt:'国家奖学金的基本申请条件如下：'}, {id:'award-exception',title:'本科生国家奖学金评审办法',excerpt:'对于加权平均成绩和综合测评成绩没有进入前10%，但达到前30%的学生，符合额外条件可申请。'}, {id:'unrelated',title:'其他办法',excerpt:'普通内容'}]
 assert.deepEqual(prioritizeTitles('转专业需要符合什么条件？',c,['unrelated']).slice(0,3),['tr-main','tr-exception','tr-limit'])
 assert.deepEqual(prioritizeTitles('国家奖学金资格要求是什么？',c,['unrelated']).slice(0,2),['award-main','award-exception'])
 assert.equal(prioritizeTitles('国家奖学金什么时候发放？',c,['unrelated'])[0],'unrelated')
 assert.equal(prioritizeTitles('转专业怎么办理？',c,['unrelated'])[0],'unrelated')
})


test('corpus status counts user-approved reference-only documents as pending substantive verification', async () => {
 const {corpusStatus}=await import('./index.js'), dir=fs.mkdtempSync(path.join(os.tmpdir(),'rag-status-')), previous=process.env.RAG_DATA_DIR
 process.env.RAG_DATA_DIR=dir
 try { fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify({chunks:[{documentId:'policy',reviewedAt:'2026-01-01'},{documentId:'reference',reviewed:true,referenceOnly:true},{documentId:'reference',reviewed:true,referenceOnly:true}]})); const status=corpusStatus(); assert.equal(status.documents,2); assert.equal(status.pendingDocuments,1) }
 finally { if(previous===undefined) delete process.env.RAG_DATA_DIR; else process.env.RAG_DATA_DIR=previous; fs.rmSync(dir,{recursive:true}) }
})
import {retrievalDiagnostics} from './index.js';
test('diagnostics preserve review and grade gates',()=>{const snap={chunks:[{id:'a',documentId:'a',clauseId:'a1',reviewed:true,scope},{id:'b',documentId:'b',clauseId:'b1',reviewed:false,referenceOnly:true,scope}]};const d=retrievalDiagnostics(snap,{scope:{...scope,grade:''}});assert.equal(d.counts.reviewEligible,1);assert.equal(d.counts.finalCandidates,1);const restricted=structuredClone(snap);restricted.chunks[0].scope.grades=['2023'];const missing=retrievalDiagnostics(restricted,{scope:{...scope,grade:''}});assert.equal(missing.counts.gradeEligible,0);assert.equal(missing.counts.finalCandidates,0)})
