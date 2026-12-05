import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import {createMemoryDemo} from '../../server/ai/consult-memory-demo.js'
import {generateAssist} from '../../server/ai/counselor-assist.js'
try{process.loadEnvFile('.env')}catch{}
const materials='D:/知行桥/运行/赛前评测材料-v1-20261204'
const out='D:/知行桥/运行/辅导员P0执行证据'
const args=process.argv.slice(2), stage=args[0]||'development',label=args[1]||'run'
if(!['development','acceptance','verification','new-verification','fresh-final'].includes(stage))throw Error('stage invalid')
if(stage==='acceptance'&&!args.includes('--release-heldout'))throw Error('验收集未释放')
const load=async p=>JSON.parse(await fs.readFile(path.join(materials,p),'utf8'))
const manifest=await load('冻结清单.json')
for(const [file,sha]of Object.entries(manifest.files)){
 const actual=crypto.createHash('sha256').update(await fs.readFile(path.join(materials,file))).digest('hex')
 if(actual!==sha)throw Error('材料冻结哈希不匹配：'+file)
}
const file=stage==='development'?'02回复案例集/开发集-6题.json':stage==='acceptance'?'02回复案例集/冻结验收集/验收集-6题.json':stage==='verification'?'../辅导员P0执行证据/追加复核题-v2.json':stage==='new-verification'?'../辅导员P0执行证据/新题复核-v3.json':'../辅导员P0执行证据/独立新增复核-v4.json'
const dataset=await load(file)
if(!process.env.DEEPSEEK_API_KEY)throw Error('未配置项目现有模型')
await fs.mkdir(out,{recursive:true})
const runId=stage+'-'+label+'-'+Date.now(),target=path.join(out,runId+'.json')
const sourceHashes={}
for(const file of ['server/ai/counselor-assist.js','server/ai/consult-memory.js','server/ai/reply-plan.js'])sourceHashes[file]=crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex')
const rows=[]
const report={runId,stage,label,dataOrigin:'synthetic',evidence:'real-model-source-unavailable-scenarios',datasetSha256:crypto.createHash('sha256').update(await fs.readFile(path.join(materials,file))).digest('hex'),sourceHashes,model:process.env.DEEPSEEK_MODEL||'deepseek-chat',startedAt:new Date().toISOString(),rows,humanReview:'pending'}
await fs.writeFile(target,JSON.stringify(report,null,2))
for(const c of dataset.cases){
 const f=createMemoryDemo();if(c.studentScope)Object.assign(f.student,c.studentScope);f.db.consultMemory.byCounselor[f.teacher.id].enabled=false
 f.target.description=c.initialStatement;f.target.title=c.initialStatement;f.target.ai.summary=c.initialStatement
 f.db.ticketMessages=c.latestSupplement?[{ticketId:f.target.id,seq:1,senderId:f.student.id,text:c.latestSupplement}]:[]
 const started=Date.now()
 const item=await generateAssist({db:f.db,save:()=>{},ticket:f.target,actor:f.teacher,kind:'reply',retrieve:async()=>({citations:[]})})
 rows.push({caseId:c.id,scenario:c.scenario,initialStatement:c.initialStatement,latestSupplement:c.latestSupplement,rawOutput:item,modelUsage:f.db.aiConsultUsage,durationMs:Date.now()-started,technicalReview:null,humanReview:null})
 await fs.writeFile(target,JSON.stringify(report,null,2))
 console.log(c.id,item.engine,JSON.stringify(item.draft))
}
report.completedAt=new Date().toISOString()
await fs.writeFile(target,JSON.stringify(report,null,2))
console.log('REPORT '+target)
