import fs from 'node:fs'
import {createConsultService} from '../../server/ai/consult.js'
import {retrieve} from '../../server/ai/rag/index.js'
if(!process.argv.includes('--live')) throw Error('Explicit --live required for bounded paid model smoke')
try{process.loadEnvFile()}catch{}
process.env.LLM_MAX_RETRIES='0'
process.env.LLM_TIMEOUT_MS='15000'
const db={users:[],aiConsultations:[],aiConsultUsage:[]}
const service=createConsultService({db,save(){},retrieve})
const user={id:'synthetic-clarification-review',role:'student',school:'中南大学',college:'计算机学院',grade:'2023'}
const report={mode:'bounded-real-model-synthetic-user',humanReview:'pending-engineering-review',accuracy:null,billing:'not-verified',turns:[]}
let sessionId
const questions=['我的综测加分没算进去','不知道具体是哪一类','综测加分申请需要什么证明材料，同一项目能累计吗？']
const qi=process.argv.indexOf('--question')
for(const text of (qi>=0?[process.argv[qi+1]]:process.argv.includes('--single')?questions.slice(-1):questions)){
 const result=await service.consult(user,{text,sessionId});sessionId=result.sessionId
 report.turns.push({text,result});console.log(JSON.stringify({text,engine:result.engine,decision:result.clarificationDecision,answer:result.answer,latencyMs:result.telemetry.latencyMs}))
}
report.usage=db.aiConsultUsage.map(({purpose,status,usage,actualAttempts,estimatedCostCny})=>({purpose,status,usage,actualAttempts,estimatedCostCny}))
fs.mkdirSync('reports/2026-12-03',{recursive:true});const out='reports/2026-12-03/student-clarification-live-'+Date.now()+'.json';fs.writeFileSync(out,JSON.stringify(report,null,2));console.log(JSON.stringify({output:out}))
