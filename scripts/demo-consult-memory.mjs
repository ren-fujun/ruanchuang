import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'vite'
import { createMemoryDemo } from '../server/ai/consult-memory-demo.js'
try { process.loadEnvFile('.env') } catch {}
const dir='D:/知行桥/运行/辅导员咨询记忆演示-v2'
fs.mkdirSync(dir,{recursive:true})
const store=path.join(dir,'store.json')
if (!fs.existsSync(store)) fs.writeFileSync(store,JSON.stringify(createMemoryDemo().db,null,2))
// This directory contains synthetic demo data only. Align missing account scope
// with its consistent existing demo ticket scope, without touching production.
const demoData=JSON.parse(fs.readFileSync(store,'utf8'))
const demoStudent=demoData.users.find(u=>u.id==='memory-demo-s')
if(demoStudent&&!demoStudent.college){
 const colleges=[...new Set(demoData.tickets.filter(t=>t.studentId===demoStudent.id).map(t=>t.college).filter(Boolean))]
 if(colleges.length===1){
  const backup=path.join(dir,'store-before-scope-alignment.json')
  if(!fs.existsSync(backup))fs.copyFileSync(store,backup)
  demoStudent.college=colleges[0]
  fs.writeFileSync(store+'.scope-tmp',JSON.stringify(demoData,null,2))
  fs.renameSync(store+'.scope-tmp',store)
 }
}
process.env.PORT='19867'
process.env.ZHIHUI_DATA_FILE=store
process.env.TRIAL_MODE='false'
process.env.B_DEMO='false'
process.env.EMBEDDING_API_KEY=''
process.env.PORTAL_API_URL='http://127.0.0.1:19867'
await import('../server/index.js')
const web=await createServer({configFile:'apps/counselor/vite.config.mjs',server:{port:5398,strictPort:true}})
await web.listen()
console.log('演示数据；本机页面 http://127.0.0.1:5398/counselor/tickets/DEMO-MEMORY-002；模型配置：'+(process.env.DEEPSEEK_API_KEY?'已配置':'未配置，使用降级'))
