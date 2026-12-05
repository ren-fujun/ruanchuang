import fs from 'node:fs/promises'
import path from 'node:path'
import {selectMemory} from '../../server/ai/memory-select.js'
try{process.loadEnvFile('.env')}catch{}
const dir='D:/知行桥/运行/记忆完整性-v23',cases=JSON.parse((await fs.readFile(new URL('../../server/ai/fixtures/memory-v23/development.json',import.meta.url),'utf8')).replace(/^\uFEFF/,''))
await fs.mkdir(dir,{recursive:true})
const report={date:'2026-12-05',scope:'fictional development cases only',status:process.env.DEEPSEEK_API_KEY?.trim()?'running':'not-run',reason:process.env.DEEPSEEK_API_KEY?.trim()?null:'no configured model credential detected',maxCalls:5,results:[],humanReview:'pending',acceptance:'not-run; frozen separately'}
if(report.status==='running'){
 for(const c of cases.slice(0,5)){
 const output=await selectMemory({ticket:{id:c.id,studentId:'fictional',description:c.question,timeline:[]},counselorId:'fictional-c',eventId:'fictional-e',result:c.result,messages:c.correction?[{id:'fictional-message',ticketId:c.id,senderId:'fictional',seq:1,text:c.correction}]:[]})
 report.results.push({caseId:c.id,output,humanReview:'pending'})
 }
 report.status='executed'
}
await fs.writeFile(path.join(dir,'real-model-development.json'),JSON.stringify(report,null,2))
console.log(JSON.stringify({status:report.status,cases:report.results.length,reason:report.reason,path:path.join(dir,'real-model-development.json')}))
