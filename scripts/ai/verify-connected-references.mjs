import {fileURLToPath} from 'node:url'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {retrieve} from '../../server/ai/rag/index.js'
import {createConsultService} from '../../server/ai/consult.js'
if(!process.argv.includes('--live'))throw Error('--live required for bounded embedding and one model consultation')
try{process.loadEnvFile()}catch{}
process.env.RAG_DATA_DIR=fileURLToPath(new URL('../../server/data/rag/',import.meta.url));process.env.RAG_TEST_MODE='false';process.env.LLM_MAX_RETRIES='0';process.env.LLM_TIMEOUT_MS='15000'
const scope={school:'中南大学',college:'计算机学院',grade:'2023'},results=[]
for(const [query,id] of [['学生证丢了怎么补办','bksy-xueshengzheng-5414'],['在读证明和成绩单怎么办理','bksy-chengjidan-4362'],['综测计分构成','csu-cse-evaluation-grading-2024']]){
 const r=await retrieve(query,{scope,includeReferences:true});assert.equal(r.engine,'hybrid');assert.ok(r.citations.some(c=>c.documentId===id));results.push({query,expected:id,engine:r.engine,documents:r.citations.map(c=>c.documentId),denseCandidateCount:r.telemetry?.denseCandidateCount,usage:r.usage})
}
const db={},service=createConsultService({db,save(){},retrieve});const answer=await service.consult({id:'synthetic-reference-review',role:'student',...scope},{text:'学生证丢了怎么补办？'})
assert.ok(answer.referenceWarning);assert.ok(answer.citations.some(c=>c.documentId==='bksy-xueshengzheng-5414'));assert.equal(answer.evidenceStatus,'partial')
const report={mode:'bounded-live-reference-connection',accuracy:null,results,consultation:answer,usage:db.aiConsultUsage,review:'reference-only-not-policy-validity-review'};const out='reports/2026-12-03/connected-references-live-'+Date.now()+'.json';fs.writeFileSync(out,JSON.stringify(report,null,2));console.log(JSON.stringify({output:out,results,answer:answer.answer}))
