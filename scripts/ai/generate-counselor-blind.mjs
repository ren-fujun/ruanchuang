import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import {createMemoryDemo} from '../../server/ai/consult-memory-demo.js'
import {safeMemoryActions,eligibleMemories} from '../../server/ai/consult-memory.js'
import {generateAssist} from '../../server/ai/counselor-assist.js'
try{process.loadEnvFile('.env')}catch{}
if(!process.env.DEEPSEEK_API_KEY)throw Error('项目模型未配置')
const input='D:/知行桥/运行/赛前评测材料-v1-20261204/04辅导员评审包/统筹专用'
const version=process.argv.includes('--v2')?'v2':'v1'
const output='D:/知行桥/运行/辅导员P0执行证据/'+(version==='v2'?'盲评统筹专用-v2':'盲评统筹专用')
await fs.mkdir(output,{recursive:true})
const pairs=JSON.parse(await fs.readFile(path.join(input,'生成输入.json'),'utf8')).pairs
const keys=JSON.parse(await fs.readFile(path.join(input,'随机分配密钥.json'),'utf8')).assignments
const resultFile=path.join(output,'real-AB-results.json')
let report
try{report=JSON.parse(await fs.readFile(resultFile,'utf8'))}catch{report={createdAt:new Date().toISOString(),origin:'synthetic',humanReview:'pending',rows:[]}}
report.version=version
const currentHashes={}
for(const file of ['server/ai/counselor-assist.js','server/ai/consult-memory.js','server/ai/reply-plan.js'])currentHashes[file]=crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex')
if(report.sourceHashes&&JSON.stringify(report.sourceHashes)!==JSON.stringify(currentHashes))throw Error('代码已变化，停止续跑，避免混用评审版本')
report.sourceHashes=currentHashes
for(const pair of pairs)for(const variant of ['无记忆','有记忆']){
 if(report.rows.some(r=>r.id===pair.id&&r.variant===variant))continue
 const f=createMemoryDemo();f.student.college='演示学院'
 f.target.description=pair.question;f.target.title=pair.question;f.target.ai={summary:pair.question,tags:[]}
 const account=f.db.consultMemory.byCounselor[f.teacher.id]
 account.enabled=variant==='有记忆';account.hidden=[];account.records={}
 const source={...f.target,id:'BLIND-SOURCE-'+pair.id,status:'awaiting_confirm',resolutionMode:'counselor-direct',timeline:[{id:'source-resolution',type:'awaiting_confirm'}]}
 f.db.tickets=[source,f.target];account.records[source.id]={eventId:'source-resolution',at:'2026-12-05T00:00:00Z',actions:safeMemoryActions(pair.syntheticHistoricalMethods)}
 if(variant==='有记忆'&&eligibleMemories(f.db,f.target,f.teacher).length!==1)throw Error(pair.id+' 来源没有适用处理动作，停止而非生成无效A/B')
 const start=Date.now()
 const item=await generateAssist({db:f.db,save:()=>{},ticket:f.target,actor:f.teacher,kind:'reply',retrieve:async()=>({citations:[]})})
 report.rows.push({id:pair.id,variant,question:pair.question,knownScope:'本科生；演示学院；仅以问题中明确的信息为已知信息。',item,durationMs:Date.now()-start,usage:f.db.aiConsultUsage,reviewReady:item.engine==='model-source-selection',humanReview:null})
 await fs.writeFile(resultFile,JSON.stringify(report,null,2))
 console.log(pair.id,variant,item.engine)
}
report.completedAt=new Date().toISOString();report.randomization=keys
await fs.writeFile(resultFile,JSON.stringify(report,null,2))
console.log('A/B准备完成；人工结论仍为空。')
