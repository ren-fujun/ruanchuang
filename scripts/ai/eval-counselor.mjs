import fs from 'node:fs'
import path from 'node:path'
import {generateAssist} from '../../server/ai/counselor-assist.js'
import {retrieve} from '../../server/ai/rag/index.js'
const live=process.argv.includes('--live')
if(live){try{process.loadEnvFile('.env')}catch{};if(!process.env.DEEPSEEK_API_KEY)throw Error('Local model configuration missing')}
const inputs=[
 {id:'policy',description:'综测公示期间我对加分有异议，想知道如何申请复核。',messages:['我已经整理好了竞赛获奖证明，希望老师核对申诉材料。']},
 {id:'conflict',description:'我还没有提交申请，希望预约老师确认材料。',messages:['补充一下：昨天已经向班级提交了申请，但还没收到反馈。','我想确认是否需要重新提交，不是再申请一次。']},
 {id:'urgent',description:'宿舍插座起火，有浓烟，现在应该怎么处理？',messages:['我已经离开房间，现在需要联系老师。']}
]
const report={mode:live?'real-model-small-sample':'offline-model-substitute',synthetic:true,humanReview:'pending',accuracy:null,actualBill:null,coupon:'unverified',cases:[],usage:[]}
for(const input of inputs){const actor={id:'c',role:'counselor',studentIds:['s']},ticket={id:'t',studentId:'s',description:input.description,status:'pending_review',timeline:[]},db={users:[actor,{id:'s',role:'student',school:'中南大学',college:'计算机学院',grade:'2023',counselorIds:['c']}],tickets:[ticket],ticketMessages:input.messages.map((text,i)=>({ticketId:'t',seq:i+1,senderId:'s',text}))};
 for(const kind of ['summary','reply']){const start=performance.now();const item=await generateAssist({db,save:()=>{},ticket,actor,kind,retrieve:live?retrieve:async()=>({citations:[]}),...(live?{}:{generate:async()=>({ok:true,data:{summary:[{sourceId:'ticket',quote:input.description,section:'request'}],questions:['verify_policy']}})})});report.cases.push({id:input.id,kind,latencyMs:Math.round(performance.now()-start),item,checks:{sourceTraceable:item.summary.every(s=>item.sources.some(x=>x.id===s.sourceId&&x.text.includes(s.text))),urgentExpected:input.id!=='urgent'||item.urgent,businessUnchanged:ticket.status==='pending_review'}})}
 report.usage.push(...db.aiConsultUsage.map(({purpose,status,actualAttempts,usage,usageComplete,estimatedCostCny,reason})=>({purpose,status,actualAttempts,usage,usageComplete,estimatedCostCny,reason})))
}
report.status=report.cases.every(c=>Object.values(c.checks).every(Boolean))?'passed-structural-checks':'failed'
const output=path.resolve(`reports/2026-11-29/counselor-smoke-${live?'live':'offline'}.json`);fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,cases:report.cases.length,engines:report.cases.map(c=>c.item.engine),output}));if(report.status==='failed')process.exitCode=1
