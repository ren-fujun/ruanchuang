import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import {retrieve} from './ai/rag/index.js'
import {anonymousScope,evidenceSource} from './competition-corpus.js'
const candidatePath = new URL('./anonymous-corpus/', import.meta.url)
const candidate = JSON.parse(fs.readFileSync(new URL('index.json', candidatePath), 'utf8'))
const audit = process.env.ANONYMOUS_AUDIT_DIR
const readAudit = filename => JSON.parse(fs.readFileSync(path.join(audit, filename), 'utf8'))
const saved = Object.fromEntries(['ANONYMOUS_CORPUS','ANONYMOUS_RULES_FILE','RAG_DATA_DIR'].map(k=>[k,process.env[k]]))
const auditOnly = { skip: !audit && 'Set ANONYMOUS_AUDIT_DIR to run comparisons against private original files' }
function configure(){
  process.env.ANONYMOUS_CORPUS = 'true'
  delete process.env.ANONYMOUS_RULES_FILE
  process.env.RAG_DATA_DIR = fileURLToPath(candidatePath)
}
function mask(text,rules,output=false){for(const [from,to]of rules)text=text.split(output?to:from).join('');return text.replace(/地点及电话[^\n]+/g,'').replace(/地点及联系方式：〔身份信息已移除〕/g,'').replace(/https?:\/\/[^\s，。；<>"'）)]+/gi,'').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'').replace(/〔[^〕]*〕/g,'')}
const numbers=text=>text.match(/\d+(?:[.．]\d+)?/g)||[]
test('original index unchanged and original review flags retained',auditOnly,()=>{const original=readAudit('original-index.json'),changes=readAudit('changes-private.json');assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(audit,'original-index.json'))).digest('hex'),changes.originalHash);for(const c of candidate.chunks){const sourceId=changes.documents.find(([,id])=>id===c.documentId)[0],source=original.chunks.find(x=>x.id===changes.chunkMap.find(m=>m.targetId===c.id).sourceId);assert.equal(c.reviewed,source.reviewed);assert.equal(c.referenceOnly,source.referenceOnly)}})
test('all non-identity numbers and restriction tokens retained',auditOnly,()=>{const original=readAudit('original-index.json'),changes=readAudit('changes-private.json'),rules=readAudit('private-rules.json').replacements;for(const c of candidate.chunks){const sourceId=changes.documents.find(([,id])=>id===c.documentId)[0],source=original.chunks.find(x=>x.id===changes.chunkMap.find(m=>m.targetId===c.id).sourceId),a=mask(source.excerpt,rules),b=mask(c.excerpt,rules,true);assert.deepEqual(numbers(b),numbers(a),sourceId+':'+c.position);assert.deepEqual(b.match(/不得|不能|不予|禁止|无需|不需要|除外/g)||[],a.match(/不得|不能|不予|禁止|无需|不需要|除外/g)||[],sourceId+':'+c.position)}})
test('known direct identifiers and original URLs absent in candidate',()=>{const raw=JSON.stringify(candidate);assert.doesNotMatch(raw,/中南|csu\.edu|Central South University|中大学字|中大教字|潇湘校区|邓迪国际学院/i);assert.equal(candidate.chunks.length,533);assert.equal(new Set(candidate.chunks.map(c=>c.documentId)).size,38);for(const c of candidate.chunks)assert.match(c.source,/^anon:doc-\d+$/)})
test('anonymous scope isolation and internal sources work offline without external calls',async()=>{configure();const scope=anonymousScope({school:candidate.chunks[0].scope.school,college:candidate.chunks[0].scope.college,grade:'2025'});const r=await retrieve('综测计分构成',{scope,mode:'lexical'});assert.ok(r.citations.length);assert.ok(r.citations.every(evidenceSource));const other=await retrieve('综测计分构成',{scope:{...scope,college:'学院乙'},mode:'lexical'});assert.ok(other.citations.every(c=>!c.scope.college||c.scope.college==='学院乙'))})
test('anonymous mode refuses an original snapshot instead of falling back',async t=>{configure();const directory=fs.mkdtempSync(path.join(tmpdir(),'non-anonymous-rag-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));fs.writeFileSync(path.join(directory,'index.json'),JSON.stringify({schema:1,chunks:[],anonymized:false}));process.env.RAG_DATA_DIR=directory;const r=await retrieve('综测',{scope:{school:'本校'},mode:'lexical'});assert.equal(r.reason,'anonymous-corpus-required');assert.deepEqual(r.citations,[])})
test.after(()=>{for(const [k,v]of Object.entries(saved))v===undefined?delete process.env[k]:process.env[k]=v})
