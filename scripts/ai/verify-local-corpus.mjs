import fs from 'node:fs'
import assert from 'node:assert/strict'
import {retrieve} from '../../server/ai/rag/index.js'
import {createConsultService} from '../../server/ai/consult.js'
if(!process.argv.includes('--live'))throw Error('Use --live for bounded real embedding/consultation smoke; offline coverage is local-corpus.test.js')
try{process.loadEnvFile()}catch{}
process.env.LLM_MAX_RETRIES='0'
const scope={school:'中南大学',college:'计算机学院',grade:'2023'}
const cases=[{question:'综测加分申请需要什么证明材料，同一项目能累计吗？',documentId:'csu-cse-evaluation-bonus-general-2024'},{question:'英语四六级和志愿服务能直接加分吗？',documentId:'csu-cse-evaluation-no-bonus-2024'}]
const report={mode:'bounded-real-retrieval-and-consultation-synthetic-user',humanReview:'engineering-only',accuracy:null,retrieval:[],consultation:null,billing:'not-verified'}
for(const c of cases){const r=await retrieve(c.question,{scope});report.retrieval.push({question:c.question,expectedDocumentId:c.documentId,engine:r.engine,denseCandidateCount:r.telemetry?.denseCandidateCount||0,documentIds:r.citations.map(x=>x.documentId),usage:r.usage});assert.equal(r.engine,'hybrid');assert.ok(r.telemetry?.denseCandidateCount>0);assert.ok(r.citations.slice(0,5).some(x=>x.documentId===c.documentId))}
const db={users:[],tickets:[],aiConsultations:[],aiConsultUsage:[]}
const service=createConsultService({db,save:()=>{},retrieve})
const question=cases[0].question
const result=await service.consult({id:'synthetic-corpus-review',role:'student',...scope},{text:question})
report.consultation={question,result,usage:db.aiConsultUsage.map(({purpose,status,usage,actualAttempts,estimatedCostCny})=>({purpose,status,usage,actualAttempts,estimatedCostCny}))}
const out=`reports/2026-12-02/local-corpus-live-${Date.now()}.json`;fs.writeFileSync(out,JSON.stringify(report,null,2));
console.log(JSON.stringify({output:out,retrieval:report.retrieval.map(({usage,...r})=>r),consultation:{action:result.action,engine:result.engine,answer:result.answer,citations:result.citations.map(c=>c.documentId)}}))
assert.equal(result.action,'guidance');assert.ok(result.citations.some(c=>c.documentId===cases[0].documentId));assert.match(result.answer,/证明|证书/)
