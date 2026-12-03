import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { ragConfig, retrieve, importCorpus } from '../../server/ai/rag/index.js'
const root = fileURLToPath(new URL('../../', import.meta.url))
try { process.loadEnvFile(path.join(root, '.env')) } catch {}
const sourceDir = path.join(root, 'server/knowledge-source')
const dir = process.env.RAG_DATA_DIR || path.join(root, 'server/data/rag')
const file = path.join(dir, 'index.json')
// Rebuild creates a new collection; preserve both the previous snapshot and collection.
if (process.argv.includes('--rebuild')) {
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.before-rebuild-${Date.now()}`)
  const manifest = JSON.parse(fs.readFileSync(process.env.RAG_CATALOG || path.join(sourceDir, 'rag-catalog.json'), 'utf8'))
  console.log(JSON.stringify({ rebuild: await importCorpus({ manifest, sourceDir }) }))
}
const snapshot = JSON.parse(fs.readFileSync(file, 'utf8'))
const cfg = ragConfig()
const response = await fetch(`${cfg.qdrant}/collections/${snapshot.collection}`, { headers: process.env.QDRANT_API_KEY ? { 'api-key': process.env.QDRANT_API_KEY } : {}, signal: AbortSignal.timeout(10000) })
assert.ok(response.ok, 'Referenced collection must exist')
const collection = (await response.json()).result
assert.equal(collection.config.params.vectors.size, snapshot.dimensions)
assert.equal(collection.points_count, snapshot.chunks.length)
const report = { collection: snapshot.collection, chunks: snapshot.chunks.length, dimensions: snapshot.dimensions, points: collection.points_count, model: snapshot.model, liveQuery: 'not-run', billing: 'not-verified' }
if (process.argv.includes('--live')) {
  // One embedding query only; does not call the generation model.
  const result = await retrieve('综测成绩由哪些部分构成？', { scope: { school: '中南大学', college: '计算机学院', grade: '2023' } })
  assert.equal(result.engine, 'hybrid')
  assert.ok(result.citations.some(c => /计分构成/.test(c.title)))
  assert.ok(result.telemetry?.denseCandidateCount > 0, 'Must observe actual scoped vector hits')
  report.liveQuery = { engine: result.engine, denseCandidateCount: result.telemetry.denseCandidateCount, usage: result.usage, stages: result.stages, citationIds: result.citations.map(c => c.id) }
}
const output = path.join(root, `reports/2026-12-02/rag-runtime-${process.argv.includes('--live') ? 'live' : 'rebuild'}.json`)
fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
