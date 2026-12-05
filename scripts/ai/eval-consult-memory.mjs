import fs from 'node:fs/promises'
import path from 'node:path'
import { createMemoryDemo } from '../../server/ai/consult-memory-demo.js'
import { generateAssist } from '../../server/ai/counselor-assist.js'
try {process.loadEnvFile('.env')} catch {}
const output='D:/知行桥/运行/咨询记忆对照评测'
await fs.mkdir(output,{recursive:true})
if(!process.env.DEEPSEEK_API_KEY)throw Error('未配置现有模型，未执行真实调用')
const f=createMemoryDemo(), account=f.db.consultMemory.byCounselor[f.teacher.id]
const rows=[]
for(const mode of ['general','memory','hidden']){
 account.enabled=mode!=='general';account.hidden=mode==='hidden'?['DEMO-MEMORY-001','DEMO-MEMORY-003','DEMO-MEMORY-004']:[]
 const started=Date.now()
 const result=await generateAssist({db:f.db,save:()=>{},ticket:f.target,actor:f.teacher,kind:'summary'})
 rows.push({mode,durationMs:Date.now()-started,engine:result.engine,memoryInfo:result.memoryInfo,summary:result.summary,handlingSuggestions:result.handlingSuggestions,manualReview:'pending'})
 console.log(mode,result.engine,'memory='+result.memoryInfo.count)
}
await fs.writeFile(path.join(output,'real-model.json'),JSON.stringify({createdAt:new Date().toISOString(),kind:'synthetic-development-cases',callCount:rows.length,rows,usage:f.db.aiConsultUsage,manualReview:'pending'},null,2))
