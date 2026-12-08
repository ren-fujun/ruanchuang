import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const split=process.argv[2]
if (!['hundred','blind-v2'].includes(split)) throw Error('Unknown split')
const read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''))
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const caseFile = path.join(root, 'baseline/cases', 'freeze-' + split + '.json')
const caseText = fs.readFileSync(caseFile, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
const caseHash = sha(caseText)
const seals = read(path.join(root, 'baseline/cases/route-v2-seals.json'))
if (caseHash !== seals[split]) throw Error('Case seal mismatch: ' + split)
const cases = JSON.parse(caseText)
if (process.argv.includes('--verify-only')) {
  console.log(JSON.stringify({ split, n: cases.length, caseHash }))
  process.exit(0)
}
const m=read(process.env.COUNSELOR_LOCAL_MODEL_MANIFEST)
const url=new URL(m.baseUrl)
if(url.hostname!=='127.0.0.1') throw Error('Expected loopback model')
Object.assign(process.env,{COUNSELOR_LOCAL_MODEL_URL:m.baseUrl,COUNSELOR_LOCAL_MODEL:m.alias,
 COUNSELOR_LOCAL_MODEL_VERIFIED:'true',COUNSELOR_LOCAL_MODEL_API_KEY:fs.readFileSync(m.keyFile,'utf8').trim(),
 COUNSELOR_WORKSPACE_GENERATION_ENABLED:'natural',ANONYMOUS_CORPUS:'true',ANONYMOUS_POLICY_ONLY:'true',
 RAG_DATA_DIR:path.join(root,'server/anonymous-corpus'),RAG_TEST_MODE:'false',DEEPSEEK_API_KEY:'',DASHSCOPE_API_KEY:'',OPENAI_API_KEY:''})
const probe=await fetch(m.baseUrl+'/models',{headers:{Authorization:'Bearer '+process.env.COUNSELOR_LOCAL_MODEL_API_KEY}})
if(!probe.ok || !(await probe.json()).data.some(x=>x.id===m.alias)) throw Error('Local model unavailable')
const {mountWorkspaceAssistant}=await import('../server/ai/workspace-assistant.js')
const {createMemoryDemo}=await import('../server/ai/consult-memory-demo.js')
const {retrieve}=await import('../server/ai/rag/index.js')
const dir=process.env.COUNSELOR_EVAL_OUTPUT || path.join(root,'baseline/candidate-data/route-v2')
fs.mkdirSync(dir,{recursive:true})
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim()
const file=path.join(dir,split+'.jsonl')
const fd=fs.openSync(file,'wx')
try{
 for(const c of cases){
  const {db,teacher,student}=createMemoryDemo()
  Object.assign(teacher,{school:'本校',college:'学院甲'})
  Object.assign(student,{school:'本校',college:'学院甲'})
  db.users=[teacher,student];db.tickets=[];db.consultMemory={};db.aiConsultUsage=[]
  const token=crypto.randomUUID()
  db.sessions=[{token,userId:teacher.id,expiresAt:new Date(Date.now()+600000).toISOString()}]
  const app=express();app.use(express.json())
  const evidence=[]
  mountWorkspaceAssistant(app,{db,requireAuth:(req,res,next)=>{if(req.headers.authorization!=='Bearer '+token)return res.sendStatus(403);req.user=teacher;next()},retrieve:async(q,o)=>{const r=await retrieve(q,{...o,mode:'lexical'});evidence.push({engine:r.engine,ids:r.citations.map(c=>c.id)});return r}})
  const server=app.listen(0,'127.0.0.1');await once(server,'listening')
  const started=performance.now();const turns=[]
  try{
   for(const text of c.turns){
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/counselor/assistant',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({text,mode:'reply',sessionId:turns.at(-1)?.answer.sessionId}),signal:AbortSignal.timeout(15000)})
    turns.push({status:response.status,text,answer:await response.json()})
   }
  }catch(e){turns.push({error:e.name})}
  finally{const latencyMs=Math.round(performance.now()-started);server.closeAllConnections();await new Promise(resolve=>server.close(resolve))
   fs.writeSync(fd,JSON.stringify({id:c.id,checks:c.checks,turns,latencyMs,evidence,modelAttempts:db.aiConsultUsage.reduce((n,x)=>n+(x.actualAttempts||0),0)})+'\n');fs.fsyncSync(fd)}
 }
}finally{fs.closeSync(fd)}
const rows=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse)
const times=rows.map(r=>r.latencyMs).sort((a,b)=>a-b)
const summary={split,n:rows.length,code:git('rev-parse','HEAD'),model:m.alias,caseHash,rawHash:sha(fs.readFileSync(file)),indexHash:sha(fs.readFileSync(path.join(root,'server/anonymous-corpus/index.json'))),modelOutputs:rows.filter(r=>r.turns.at(-1)?.answer?.engine==='model').length,p50Ms:times[Math.ceil(.5*times.length)-1],p95Ms:times[Math.ceil(.95*times.length)-1]}
fs.writeFileSync(path.join(dir,split+'.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'})
console.log(summary)

