import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { cases } from './rag-cases.mjs'
import { loadCorpus, lexicalSearch, permitted } from '../../server/ai/rag/index.js'
const digest = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')
const sourceDir = path.resolve('server/knowledge-source')
const chunks = loadCorpus(JSON.parse(fs.readFileSync(path.join(sourceDir, 'rag-catalog.json'), 'utf8')), sourceDir)
const bundle = { datasetDigest: digest(cases), corpusDigest: digest(chunks), reviewer: '', reviewedAt: null,
  instruction: '先审核标准答案再运行测试。候选片段只是检索建议，不能照抄为标准依据；核对适用学院、年级和原文。每题approved=true、填写必要的relevantClauseIds及expectedEvidence，最后填写审核者和日期。原预期变更须在notes说明。',
  cases: cases.map(c => { const allowed = chunks.filter(chunk => permitted(chunk, c.scope)), byId = new Map(allowed.map(x => [x.id, x])); return { ...c, approved: false, relevantClauseIds: [], expectedEvidence: '', notes: '',
    candidateEvidence: lexicalSearch(c.turns.join('；'), allowed, 5).map(r => { const chunk = byId.get(r.id); return { clauseId: chunk.clauseId || `${chunk.documentId}:${chunk.position}`, excerpt: chunk.excerpt, source: chunk.source, policyVersion: chunk.policyVersion } }) } }) }
const file = process.argv[2] || `.tmp/rag-review/dataset-${bundle.datasetDigest.slice(0, 12)}.json`
fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(bundle, null, 2), { flag: 'wx' })
console.log(`待人工审核：${file}（60题，候选片段不等于标准答案）`)
