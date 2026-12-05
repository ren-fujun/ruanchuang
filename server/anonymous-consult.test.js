import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {createConsultService} from './ai/consult.js'
import {retrieve} from './ai/rag/index.js'
import {anonymousValue} from './competition-corpus.js'
const old={...process.env}
test('anonymous consultation uses internal citations and rejects pre-switch sessions without external calls',async()=>{process.env.ANONYMOUS_CORPUS='true';delete process.env.ANONYMOUS_RULES_FILE;process.env.RAG_DATA_DIR=path.resolve('server/anonymous-corpus');const user={id:'s',role:'student',school:'本校',college:'学院甲',grade:'2025'},db={users:[user],aiConsultations:[{id:'old',userId:'s',scope:{school:'old'},turns:[]}]},service=createConsultService({db,save:()=>{},retrieve:(q,o)=>retrieve(q,{...o,mode:'lexical'}),generate:async()=>({ok:false,reason:'external-calls-disabled'})});await assert.rejects(()=>service.consult(user,{text:'综测',sessionId:'old'}),e=>e.status===404);const result=await service.consult(user,{text:'综测计分构成是什么？'});assert.ok(result.citations.length);assert.ok(result.citations.every(c=>c.source.startsWith('anon:doc-')));assert.deepEqual(result.downloadableFiles,[]);assert.doesNotMatch(JSON.stringify(anonymousValue(result)),/中南|csu\.edu|中大学字/);assert.equal(service.owned(user,result.sessionId).corpusVersion,'minimal-v1-20261205')})
test.after(()=>{for(const k of ['ANONYMOUS_CORPUS','ANONYMOUS_RULES_FILE','RAG_DATA_DIR'])old[k]===undefined?delete process.env[k]:process.env[k]=old[k]})
