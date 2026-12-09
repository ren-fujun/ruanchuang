import { buildPolicyState } from '../policy-state.js'
import { competitionMode, anonymousScope, anonymousText, policyQuery } from '../../competition-corpus.js'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { tokenize } from '../knowledge.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const hash = value => crypto.createHash('sha256').update(value).digest('hex')
const queryVectorCache = new Map(), CACHE_TTL = 60 * 60 * 1000
const implementationIds = new WeakMap(); let nextImplementationId = 1
function implementationId(fn) { if (!implementationIds.has(fn)) implementationIds.set(fn, nextImplementationId++); return implementationIds.get(fn) }
const dataDir = () => path.resolve(process.env.RAG_DATA_DIR || path.join(root, 'server/data/rag'))
const snapshotPath = () => path.join(dataDir(), 'index.json')
const readDir = () => !process.env.RAG_DATA_DIR && competitionMode()
  ? path.join(root, 'server/anonymous-corpus') : dataDir()
const atomicJson = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify(data)); fs.renameSync(`${file}.tmp`, file) }
export function ragConfig() {
  return { qdrant: (process.env.QDRANT_URL || 'http://127.0.0.1:6333').replace(/\/$/, ''),
    embeddingBase: (process.env.EMBEDDING_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1').replace(/\/$/, ''),
    model: process.env.EMBEDDING_MODEL || 'text-embedding-v4', dimensions: 1024 }
}
async function jsonFetch(url, init, fetchImpl = fetch) {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw new Error(`Service HTTP ${response.status}`)
  return response.json()
}
export async function embed(texts, { fetchImpl = fetch } = {}) {
  if (!process.env.EMBEDDING_API_KEY) throw new Error('EMBEDDING_API_KEY not configured')
  const cfg = ragConfig()
  const body = await jsonFetch(`${cfg.embeddingBase}/embeddings`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.EMBEDDING_API_KEY}` },
    body: JSON.stringify({ model: cfg.model, input: texts, dimensions: cfg.dimensions, encoding_format: 'float' }) }, fetchImpl)
  const vectors = [...(body.data || [])].sort((a, b) => a.index - b.index).map(item => item.embedding)
  if (vectors.length !== texts.length || vectors.some(v => !Array.isArray(v) || v.length !== cfg.dimensions || v.some(n => !Number.isFinite(n)))) throw new Error('Invalid embedding shape')
  return { vectors, usage: body.usage || null, model: body.model || cfg.model }
}
async function qdrant(route, body, method = 'POST', fetchImpl = fetch) {
  const headers = { 'Content-Type': 'application/json' }
  if (process.env.QDRANT_API_KEY) headers['api-key'] = process.env.QDRANT_API_KEY
  return jsonFetch(`${ragConfig().qdrant}${route}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, fetchImpl)
}
export function chunkText(text, size = 650, overlap = 80) {
  const clean = text.replace(/\r/g, '').replace(/\n-\s*\d+\s*-\n/g, '\n').replace(/\n(?=(?:\d+[.、．]|[（(]\d+[）)]))/g, '\n\n').trim()
  const chunks = []; let current = '', hasClause = false
  for (const para of clean.split(/\n\s*\n/).filter(Boolean)) {
    const clause = /^(?:\d+[.、．]|[（(]\d+[）)])/.test(para.trim())
    if (clause && hasClause && current) { chunks.push(current); current = current.slice(-overlap) }
    if (clause) hasClause = true
    if (current && current.length + para.length > size) { chunks.push(current); current = current.slice(-overlap) }
    for (let offset = 0; offset < para.length; offset += size - overlap) {
      const part = para.slice(offset, offset + size - overlap)
      if (current.length + part.length > size) { chunks.push(current); current = current.slice(-overlap) }
      current += `${current ? '\n' : ''}${part}`
    }
  }
  if (current.trim()) chunks.push(current)
  return chunks
}
export function loadCorpus(manifest, sourceDir) {
  if (!Array.isArray(manifest)) throw new Error('Manifest must be an array')
  const chunks = [], seen = new Set(), ids = new Set()
  for (const doc of manifest) {
    if (doc.reviewed !== true) continue
    if (!doc.id || ids.has(doc.id)) throw new Error('Duplicate or missing document id')
    ids.add(doc.id)
    if (!doc.reviewedAt || !Number.isFinite(Date.parse(doc.reviewedAt)) || !doc.title || !/^https:\/\//.test(doc.source || '') || !doc.scope?.school || !['policy', 'reference'].includes(doc.kind)) throw new Error(`Incomplete reviewed metadata: ${doc.id}`)
    for (const field of ['effectiveFrom', 'effectiveUntil']) if (doc[field] && !Number.isFinite(Date.parse(doc[field]))) throw new Error(`Invalid validity date: ${doc.id}`)
    const file = path.resolve(sourceDir, doc.file || '')
    if (!file.startsWith(`${path.resolve(sourceDir)}${path.sep}`) || !/\.(md|txt)$/.test(file)) throw new Error('Invalid source file')
    const text = fs.readFileSync(file, 'utf8').trim()
    if (text.length < 100 || /链接汇总只提供入口|链接入口，不代替/.test(text)) throw new Error(`Not substantive source: ${doc.id}`)
  for (const [position, excerpt] of chunkText(text).entries()) {
      const digest = hash(`${JSON.stringify(doc.scope)}:${doc.kind}:${excerpt.replace(/\s+/g, '')}`)
      if (seen.has(digest)) continue
      seen.add(digest)
      chunks.push({ id: hash(`${doc.id}:${position}:${digest}`).slice(0, 32), title: doc.title, excerpt, source: doc.source, scope: doc.scope,
        kind: doc.kind, reviewedAt: doc.reviewedAt, effectiveFrom: doc.effectiveFrom || null, effectiveUntil: doc.effectiveUntil || null,
        policyVersion: doc.policyVersion || '未标明版本', documentId: doc.id, position, clauseId: `${doc.id}:${position}`, digest })
    }
  }
  return chunks
}
export function permitted(c, scope, now = Date.now()) {
  if(c.supersededBy||c.retired===true||['effectiveFrom','effectiveUntil'].some(k=>c[k]&&!Number.isFinite(Date.parse(c[k]))))return false
  if (c.effectiveFrom && Date.parse(c.effectiveFrom) > now || c.effectiveUntil && Date.parse(c.effectiveUntil) <= now) return false
  if (c.scope.school !== scope.school || c.scope.college && c.scope.college !== scope.college) return false
  if (Array.isArray(c.scope.grades) && c.scope.grades.length && !c.scope.grades.some(g => String(g).replace(/\D/g, '') === String(scope.grade || '').replace(/\D/g, ''))) return false
  return true
}
export function lexicalSearch(query, chunks, limit = 20) {
  const terms = [...new Set(tokenize(query))], tokenized = chunks.map(c => tokenize(`${c.title} ${c.excerpt}`))
  const average = tokenized.reduce((n, t) => n + t.length, 0) / (chunks.length || 1)
  return chunks.map((chunk, i) => {
    const tokens = tokenized[i]; let score = 0
    for (const term of terms) {
      const tf = tokens.filter(t => t === term).length
      const df = tokenized.filter(t => t.includes(term)).length
      if (tf) score += Math.log(1 + (chunks.length - df + .5) / (df + .5)) * tf * 2.4 / (tf + 1.4 * (.25 + .75 * tokens.length / (average || 1)))
    }
    return { id: chunk.id, score }
  }).filter(c => c.score > 0).sort((a, b) => b.score - a.score).slice(0, limit)
}
export function fuse(lexical, dense, limit = 6) {
  const scores = new Map()
  for (const ranking of [lexical, dense]) ranking.forEach((row, i) => scores.set(String(row.id), (scores.get(String(row.id)) || 0) + 1 / (60 + i + 1)))
  return [...scores].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([id]) => id)
}
// Exact document-title requests receive a bounded priority after scope filtering.
export function prioritizeTitles(query, candidates, ranked, limit=6) {
  const normalize = value => String(value).replace(/（[^）]*）|\([^)]*\)/g,'').replace(/[\s，。？?、]/g,'')
  const q=normalize(query)
  // Broad overview requests need complementary sections, rather than six adjacent chunks.
  if(/(?:综测|综合测评)(?:的)?(?:细则|规则)(?:是什么|有哪些|介绍|[？?。])?$/.test(String(query).split('\n')[0].trim())) {
    const picks=[
      candidates.find(c=>/计分构成/.test(c.title)&&/25%|70%/.test(c.excerpt)),
      candidates.find(c=>/组织.*公示/.test(c.title)&&/初步测评/.test(c.excerpt)),
      candidates.find(c=>/组织.*公示/.test(c.title)&&/公示期/.test(c.excerpt)),
      candidates.find(c=>/证明材料.*重复/.test(c.title)),
      candidates.find(c=>/适用范围/.test(c.title)&&/2023/.test(c.excerpt)),
      candidates.find(c=>/德美劳/.test(c.title))
    ].filter(Boolean)
    return [...new Set([...picks.map(c=>c.id),...ranked])].slice(0,limit)
  }
  const direct=candidates.filter(c=>{const title=normalize(c.title);return title.length>=4 && q.includes(title)})
  // An eligibility question needs the eligibility clause, not organizational descriptions.
  // Match both the question's subject and a scoped candidate's own title and clause heading.
  const asksRecommendation = /推免|保研|免试攻读/.test(q)
  const asksEligibility = /条件|资格|要求|门槛|能否|可以申请|符合/.test(q)
  const eligibility = asksRecommendation && asksEligibility
    ? candidates.filter(c => /免试攻读|推免/.test(c.title || '') && /^申请.{0,16}(?:推免|免试).{0,12}(?:条件|资格)/.test((c.excerpt || '').trim()))
    : []
  // Include eligibility exceptions and restrictions together with the general rule.
  const asksConditions = /条件|资格|要求|门槛|能否|可以申请|符合/.test(q)
  const transferClauses = /转专业/.test(q) && asksConditions ? candidates.filter(c =>
    /本科生转专业工作管理办法/.test(c.title || '') && /^(?:学生第一学年初修课程|符合下列情形之一的学生，转专业|申请转专业学生的高考选考科目|有下列情形之一的，不得申请转专业)/.test((c.excerpt || '').trim())) : []
  const scholarshipClauses = /国家奖学金/.test(q) && asksConditions ? candidates.filter(c =>
    /本科生国家奖学金评审办法/.test(c.title || '') && /^(?:国家奖学金的基本申请条件如下|对于加权平均成绩和综合测评成绩没有进入前10%)/.test((c.excerpt || '').trim())) : []
  return [...new Set([...transferClauses.map(c=>c.id),...scholarshipClauses.map(c=>c.id),...direct.map(c=>c.id),...eligibility.map(c=>c.id),...ranked])].slice(0,limit)
}
export async function importCorpus({ manifest, sourceDir, fetchImpl = fetch, embedImpl = embed } = {}) {
  const chunks = loadCorpus(manifest, sourceDir)
  if (!chunks.length) throw new Error('No reviewed full-text documents. Review rag-catalog.json first.')
  if (chunks.length > Number(process.env.RAG_IMPORT_MAX_CHUNKS || 500)) throw new Error('Import chunk limit exceeded')
  const cfg = ragConfig(), cacheFile = path.join(dataDir(), 'embedding-cache.json')
  let cache = {}
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) } catch {}
  const vectors = [], usage = [], keyFor = c => hash(`${cfg.embeddingBase}:${cfg.model}:${cfg.dimensions}:${c.title}:${c.digest}`)
  const missing = chunks.filter(c => !cache[keyFor(c)])
  for (let start = 0; start < missing.length; start += 10) {
    const batch = missing.slice(start, start + 10), generated = await embedImpl(batch.map(c => `${c.title}\n${c.excerpt}`), { fetchImpl })
    batch.forEach((c, i) => cache[keyFor(c)] = generated.vectors[i]); usage.push(generated.usage)
    atomicJson(cacheFile, cache)
  }
  chunks.forEach(c => vectors.push(cache[keyFor(c)]))
  const collection = `zhixing_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`
  try {
    await qdrant(`/collections/${collection}`, { vectors: { size: cfg.dimensions, distance: 'Cosine' } }, 'PUT', fetchImpl)
    for (let start = 0; start < chunks.length; start += 64) {
      await qdrant(`/collections/${collection}/points?wait=true`, { points: chunks.slice(start, start + 64).map((c, i) => ({ id: c.id, vector: vectors[start + i], payload: { chunkId: c.id } })) }, 'PUT', fetchImpl)
    }
    const snapshot = { schema: 1, collection, model: cfg.model, embeddingBase: cfg.embeddingBase, dimensions: cfg.dimensions, chunks, importedAt: new Date().toISOString(), usage }
    atomicJson(snapshotPath(), snapshot)
    return { collection, chunks: chunks.length, embedded: missing.length, reused: chunks.length - missing.length, usage, pricingStatus: 'not-calculated' }
  } catch (error) {
    await qdrant(`/collections/${collection}`, undefined, 'DELETE', fetchImpl).catch(() => {})
    throw error
  }
}
export function corpusStatus() {
  try {
    const snapshot = JSON.parse(fs.readFileSync(path.join(readDir(), 'index.json'), 'utf8'))
    const enabled = !snapshot.testOnly || (process.env.RAG_TEST_MODE === 'true' && process.env.NODE_ENV !== 'production')
    const docs = new Map(snapshot.chunks.map(c => [c.documentId, c.reviewed !== false && !c.referenceOnly]))
    return { available: enabled, testOnly: Boolean(snapshot.testOnly), documents: docs.size, chunks: snapshot.chunks.length, pendingDocuments: [...docs.values()].filter(v => v === false).length }
  } catch { return { available: false, testOnly: false, documents: 0, chunks: 0, pendingDocuments: 0 } }
}
export function retrievalDiagnostics(snapshot,{scope={},policyCatalog=[],includeReferences=false,isolatedTest=false}={}){
 const policies=buildPolicyState(snapshot,policyCatalog).policies;let rows=snapshot.chunks;const counts={indexTotal:rows.length},excluded={};
 const stage=(name,predicate)=>{const before=rows.length;rows=rows.filter(predicate);counts[name]=rows.length;excluded[name]=before-rows.length};
 stage('reviewEligible',c=>isolatedTest||((c.reviewed!==false||includeReferences&&c.referenceOnly===true)&&(!c.referenceOnly||includeReferences)));
 stage('testEligible',c=>!c.testOnly||isolatedTest);
 stage('policyActive',c=>!policies[c.documentId]?.retired&&!policies[c.documentId]?.clauses[c.clauseId]?.retired);
 stage('schoolEligible',c=>c.scope.school===scope.school);
 stage('collegeEligible',c=>!c.scope.college||c.scope.college===scope.college);
 stage('gradeEligible',c=>!Array.isArray(c.scope.grades)||!c.scope.grades.length||c.scope.grades.some(g=>String(g).replace(/\D/g,'')===String(scope.grade||'').replace(/\D/g,'')));
 stage('finalCandidates',c=>permitted(c,scope));
 return {scope,counts,excluded};
}
export async function retrieve(query, { scope = {}, fetchImpl = fetch, embedImpl = embed, mode = 'hybrid', includeReferences = false } = {}) {
  let snapshot
  try { snapshot = JSON.parse(fs.readFileSync(path.join(readDir(), 'index.json'), 'utf8')) } catch { return { citations: [], engine: 'unavailable', reason: 'index-not-imported' } }
  if(competitionMode()&&snapshot.anonymized!==true)return {citations:[],engine:'unavailable',reason:'anonymous-corpus-required'}
  scope=anonymousScope(scope);query=anonymousText(query)
  if (snapshot.testOnly && (process.env.RAG_TEST_MODE !== 'true' || process.env.NODE_ENV === 'production')) return { citations: [], engine: 'unavailable', reason: 'test-corpus-disabled' }
  const isolatedTest = snapshot.testOnly === true && process.env.RAG_TEST_MODE === 'true' && process.env.NODE_ENV !== 'production'
  let policyCatalog=[];try{policyCatalog=JSON.parse(fs.readFileSync(path.join(readDir(),'catalog.json'),'utf8'))}catch{}
  const policyState=buildPolicyState(snapshot,policyCatalog).policies
  const diagnostics=retrievalDiagnostics(snapshot,{scope,policyCatalog,includeReferences,isolatedTest});
  const candidates = snapshot.chunks.filter(c => !policyState[c.documentId]?.retired && !policyState[c.documentId]?.clauses[c.clauseId]?.retired && (!c.testOnly || isolatedTest) && (isolatedTest || (c.reviewed !== false || includeReferences && c.referenceOnly === true) && (!c.referenceOnly || includeReferences)) && permitted(c, scope))
  const byCandidateId = new Set(candidates.map(c => c.id))
  if (!candidates.length) return { citations: [], engine: 'unavailable', reason: 'no-applicable-reviewed-documents',diagnostics }
  const lexical = lexicalSearch(query, candidates), started = Date.now()
  if (mode === 'lexical') {
    const byId = new Map(candidates.map(c => [c.id, c]))
    const citations = prioritizeTitles(query,candidates,lexical.map(row=>row.id)).map(id => { const c = byId.get(id); return { ...c, clauseId: c.clauseId || `${c.documentId}:${c.position}` } })
    return { diagnostics,citations, engine: 'bm25-baseline', usage: null, cacheHit: false, rankedCandidates: citations.map((c,i) => ({id:c.id, clauseId:c.clauseId, rank:i+1})), stages: {embeddingMs:0,searchMs:0} }
  }
  let dense = [], engine = 'hybrid', reason = null, usage = null
  try {
    const cfg = ragConfig()
    if (cfg.model !== snapshot.model || cfg.embeddingBase !== snapshot.embeddingBase || cfg.dimensions !== snapshot.dimensions) throw new Error('Embedding configuration changed; rebuild index')
    const cacheKey = hash(JSON.stringify([snapshot.collection, snapshot.model, snapshot.embeddingBase, snapshot.dimensions, query, implementationId(fetchImpl), implementationId(embedImpl)]))
    let entry = queryVectorCache.get(cacheKey)
    if (entry && entry.expires <= Date.now()) { queryVectorCache.delete(cacheKey); entry = null }
    let cacheHit = !!entry, embeddingStart = Date.now(), embedding
    if (entry) embedding = entry.value || await entry.promise
    else {
      const pending = { promise: null, expires: Date.now() + CACHE_TTL }; queryVectorCache.set(cacheKey, pending)
      while (queryVectorCache.size > 256) queryVectorCache.delete(queryVectorCache.keys().next().value)
      try { pending.promise = embedImpl([competitionMode()&&process.env.ANONYMOUS_POLICY_ONLY==='true'?policyQuery(query):query], { fetchImpl }) }
      catch (error) { if (queryVectorCache.get(cacheKey) === pending) queryVectorCache.delete(cacheKey); throw error }
      entry = pending
      try { embedding = await pending.promise; pending.value = embedding }
      catch (error) { if (queryVectorCache.get(cacheKey) === pending) queryVectorCache.delete(cacheKey); throw error }
    }
    if (entry.value) { embedding = entry.value; if (cacheHit) usage = null; else usage = embedding.usage }
    if (cacheHit) usage = null
    const embeddingMs = Date.now() - embeddingStart
    while (queryVectorCache.size > 256) queryVectorCache.delete(queryVectorCache.keys().next().value)
    const searchStart = Date.now()
    const response = await qdrant(`/collections/${snapshot.collection}/points/query`, { query: embedding.vectors[0], limit: 20,
      filter: { must: [{ key: 'chunkId', match: { any: candidates.map(c => c.id) } }] } }, 'POST', fetchImpl)
    // Qdrant canonicalizes 32-hex point IDs to hyphenated UUIDs.
    dense = (response.result?.points || []).map(point => ({ ...point, id: String(point.id).replace(/-/g, '') })); var searchMs = Date.now() - searchStart
    var telemetry = { cacheHit, embeddingMs, searchMs, denseCandidateCount: dense.filter(c => byCandidateId.has(String(c.id))).length, latencyMs: Date.now() - started }
  } catch { engine = 'bm25-degraded'; reason = 'vector-service-unavailable-or-config-changed' }
  const byId = new Map(candidates.map(c => [c.id, c]))
  const ranked = prioritizeTitles(query,candidates,fuse(lexical, dense.filter(c => byId.has(String(c.id))))), citations = ranked.map(id => byId.get(id))
  const rankedCandidates = citations.map((c, i) => ({ rank: i + 1, id: c.id, clauseId: c.clauseId || `${c.documentId}:${c.position}` }))
  const stages = { embeddingMs: telemetry?.embeddingMs || 0, searchMs: telemetry?.searchMs || 0 }
  return { diagnostics,citations: citations.map(c => c.clauseId ? c : { ...c, clauseId: `${c.documentId}:${c.position}` }), engine, reason, usage, cacheHit: telemetry?.cacheHit || false, stages, rankedCandidates,
    telemetry: { ...(telemetry || { cacheHit: false, embeddingMs: 0, searchMs: 0 }), latencyMs: Date.now() - started, rankedCandidates } }
}


