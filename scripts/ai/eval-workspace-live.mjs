import fs from 'node:fs/promises'
import path from 'node:path'
import {generateWorkspace} from '../../server/ai/workspace-assistant.js'
import {createMemoryDemo} from '../../server/ai/consult-memory-demo.js'
import {retrieve} from '../../server/ai/rag/index.js'
try{process.loadEnvFile()}catch{}
process.env.LLM_MAX_RETRIES='0';process.env.LLM_TIMEOUT_MS='20000'
const cases=JSON.parse(await fs.readFile('scripts/ai/workspace-cases.json','utf8')).filter(x=>x.split==='development').slice(0,5),{db,teacher}=createMemoryDemo();teacher.school='中南大学';teacher.college='计算机学院'
const dir=await fs.mkdtemp('D:/知行桥/运行/辅导员工作台真实模型-'),results=[]
for(const item of cases){const start=Date.now(),result=await generateWorkspace({db,actor:teacher,text:item.text,mode:item.mode,retrieve});results.push({...item,result,latencyMs:Date.now()-start,humanReview:'pending'});console.log(JSON.stringify({id:item.id,engine:result.engine,latencyMs:Date.now()-start,text:result.text,reason:result.reason,memory:result.memory.count||0}))}
await fs.writeFile(path.join(dir,'results.json'),JSON.stringify({evidence:'5 development cases only, not acceptance accuracy',results,usage:db.aiConsultUsage},null,2));console.log(JSON.stringify({dir,cases:results.length,modelResults:results.filter(x=>x.result.engine==='model').length,humanReview:'pending'}))
