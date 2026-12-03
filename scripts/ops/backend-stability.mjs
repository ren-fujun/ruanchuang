import { hashPassword } from '../../server/trial-auth.js'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, writeFile, readFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { seedData } from '../../server/seed.js'

const root=fileURLToPath(new URL('../../',import.meta.url)), dir=await mkdtemp(path.join(os.tmpdir(),'backend-stability-'))
const output=path.resolve(root,process.argv[2]||`.tmp/stability/${Date.now()}.json`)
const dataFile=path.join(dir,'store.json'), diagnostics=path.join(dir,'writes.jsonl'), ragDir=path.join(dir,'rag')
let child, modelMode='normal', providerRequests=0, embeddingRequests=0
const report={schema:1,mode:'isolated-real-http-local-model-substitute',paidProviderCalls:0,hardware:{platform:os.platform(),node:process.version,cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length,memoryGiB:Math.round(os.totalmem()/1024**3)},groups:[],persistenceReproduction:[]}
const stub=createServer(async(req,res)=>{
 providerRequests++
 if(req.url.endsWith('/embeddings'))embeddingRequests++
 let text='';for await(const part of req)text+=part
 const body=JSON.parse(text||'{}')
 const finish=()=>{if(res.destroyed)return;res.setHeader('content-type','application/json');res.end(JSON.stringify(req.url.endsWith('/embeddings')?{model:'text-embedding-v4',data:[{embedding:Array.from({length:1024},(_,i)=>i===0?1:0)}],usage:{prompt_tokens:1,total_tokens:1}}:{model:'stability-fixture',choices:[{message:{content:'{}'}}],usage:{prompt_tokens:5,completion_tokens:2,total_tokens:7}}))}
 setTimeout(finish,modelMode==='timeout'?400:15)
})
const percentile=(values,p)=>values.length?[...values].sort((a,b)=>a-b)[Math.max(0,Math.ceil(values.length*p)-1)]:null
try{
 await new Promise(r=>stub.listen(0,'127.0.0.1',r));const modelBase=`http://127.0.0.1:${stub.address().port}/v1`
 const db=seedData(), initialTickets=db.tickets.length
 db.users.push({id:'stability-c',role:'counselor',name:'虚构老师',account:'stability-c',password:'fixture-password',studentIds:Array.from({length:11},(_,i)=>`stability-s${i}`)})
 for(let i=0;i<11;i++)db.users.push({id:`stability-s${i}`,role:'student',name:'虚构学生',account:`stability-s${i}`,password:'fixture-password',counselorIds:['stability-c'],school:'中南大学',college:'计算机学院',grade:'2023'})
 await writeFile(dataFile,JSON.stringify(db, (key, value) => key === "users" && Array.isArray(value) ? value.map(({password, ...user}) => password ? {...user, passwordHash: hashPassword(password.length < 10 ? "Zhixing-demo-2026!" : password)} : user) : value));await mkdir(ragDir)
 try{const snapshot=JSON.parse(await readFile(path.join(root,'server/data/rag/index.json'),'utf8'));snapshot.embeddingBase=modelBase;await writeFile(path.join(ragDir,'index.json'),JSON.stringify(snapshot));report.vectorFixture='existing-reviewed-corpus-copy'}catch{report.vectorFixture='not-available'}
 const reservation=createServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));const port=reservation.address().port;await new Promise(r=>reservation.close(r));const base=`http://127.0.0.1:${port}/api`
 child=spawn(process.execPath,['server/index.js'],{cwd:root,windowsHide:true,stdio:'ignore',env:{...process.env,PORT:String(port),TRIAL_MODE:'false',B_DEMO:'false',ZHIHUI_DATA_FILE:dataFile,ZHIHUI_STORE_DIAGNOSTICS:diagnostics,DEEPSEEK_API_KEY:'fixture-only',DEEPSEEK_BASE_URL:modelBase,DEEPSEEK_MODEL:'stability-fixture',EMBEDDING_API_KEY:'fixture-only',EMBEDDING_BASE_URL:modelBase,EMBEDDING_MODEL:'text-embedding-v4',QDRANT_URL:'http://127.0.0.1:9',RAG_DATA_DIR:ragDir,LLM_TIMEOUT_MS:'150',LLM_MAX_RETRIES:'0',LLM_CIRCUIT_FAILURES:'100',LLM_CACHE_TTL_MS:'0',RAG_MAX_GENERATION_CALLS:'400'}})
 const deadline=Date.now()+10000
 while(true){if(child.exitCode!==null)throw Error('backend exited');try{if((await fetch(base+'/health',{signal:AbortSignal.timeout(500)})).ok)break}catch{}if(Date.now()>deadline)throw Error('startup timeout');await new Promise(r=>setTimeout(r,50))}
 let apiRequests=0
 async function call(url,token,body,expected=[200],latencies){const start=performance.now();const response=await fetch(base+url,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...(token?{authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(5000)});const data=await response.json();apiRequests++;latencies?.push(performance.now()-start);assert.ok(expected.includes(response.status),`${url}: HTTP ${response.status}`);return data}
 const tokens=[];for(let i=0;i<11;i++)tokens.push((await call('/auth/login',null,{account:`stability-s${i}`,password:'fixture-password'})).token)
 const teacher=(await call('/auth/login',null,{account:'stability-c',password:'fixture-password'})).token
 const createdIds=[]
 for(const concurrency of [1,5,10]){
  const latencies=[],start=performance.now(),beforeApi=apiRequests
  const tickets=await Promise.all(Array.from({length:concurrency},async(_,i)=>{
   const body={description:'我想咨询综测复核的具体办理方式',clientRequestId:`stability-${concurrency}-${i}`}
   const [a,b]=await Promise.all([call('/tickets',tokens[i],body,[201],latencies),call('/tickets',tokens[i],body,[201],latencies)])
   assert.equal(a.ticket.id,b.ticket.id);const id=a.ticket.id;createdIds.push(id)
   const message={text:'虚构并发验收消息',clientMessageId:`message-${concurrency}-${i}`}
   await Promise.all([call(`/tickets/${id}/messages`,tokens[i],message,[200,201],latencies),call(`/tickets/${id}/messages`,tokens[i],message,[200,201],latencies)])
   assert.equal((await call(`/tickets/${id}/messages`,tokens[i])).items.length,1)
   await call(`/tickets/${id}/messages`,tokens[10],undefined,[403])
   return id
  }))
  const durationMs=performance.now()-start
  assert.equal(new Set(tickets).size,concurrency)
  report.groups.push({concurrency,newTickets:concurrency,apiRequests:apiRequests-beforeApi,durationMs:Math.round(durationMs),httpThroughputPerSecond:Number(((apiRequests-beforeApi)*1000/durationMs).toFixed(2)),measuredMutationRequests:latencies.length,p50Ms:Math.round(percentile(latencies,0.5)),p95Ms:Math.round(percentile(latencies,0.95)),unexpectedErrors:0,duplicateTickets:0,duplicateMessages:0,crossStudentAccess:'denied'})
 }
 modelMode='timeout'
 const fallback=(await call('/tickets',tokens[0],{description:'模型超时情况下仍希望由老师人工处理',clientRequestId:'timeout-fallback-case'},[201])).ticket
 await call(`/tickets/${fallback.id}/messages`,tokens[0],{text:'继续人工沟通',clientMessageId:'timeout-message'},[201]);modelMode='normal'
 const consultation=await call('/ai/consult',tokens[0],{text:'综测结果公示和异议复核应如何办理？'})
 if(report.vectorFixture==='existing-reviewed-corpus-copy')assert.equal(consultation.telemetry?.retrieval?.engine,'bm25-degraded')
 const starts=Math.ceil((Date.now()+3600000)/300000)*300000
 const slot=(await call('/appointments/slots',teacher,{startsAt:new Date(starts).toISOString(),endsAt:new Date(starts+3600000).toISOString()},[201])).item
 await call('/appointments',tokens[0],{slotIds:[slot.id],topic:'降级后人工核对',minutes:15,requestId:'fallback-appointment',ticketId:fallback.id},[201])
 report.degradation={modelTimeout:'manual-ticket-and-message-passed',vectorEngine:consultation.telemetry?.retrieval?.engine||null,vectorCheck:report.vectorFixture==='existing-reviewed-corpus-copy'?'passed':'not-run-no-corpus',appointment:'passed'}
 const until=Date.now()+3000;let saved
 while(true){saved=JSON.parse(await readFile(dataFile,'utf8'));if(saved.tickets.length===initialTickets+17&&saved.ticketMessages?.length===17)break;if(Date.now()>until)throw Error('snapshot counts not persisted');await new Promise(r=>setTimeout(r,30))}
 for(const id of createdIds){assert.equal(saved.tickets.filter(t=>t.id===id).length,1);assert.equal(saved.ticketMessages.filter(m=>m.ticketId===id).length,1)}
 const events=(await readFile(diagnostics,'utf8')).trim().split('\n').map(JSON.parse)
 report.persistence={ticketsVerified:17,messagesVerified:17,writeStarts:events.filter(e=>e.event==='write_start').length,writeSuccesses:events.filter(e=>e.event==='write_success').length,writeFailures:events.filter(e=>e.event==='write_failure').length,lastStatus:events.at(-1)}
 assert.ok(saved.aiConsultUsage.some(r=>r.reason==='timeout'),'timeout scenario must actually record a model timeout')
 report.trackedModels={logicalOperations:saved.aiConsultUsage?.length||0,rejected:saved.aiConsultUsage?.filter(r=>r.status==='rejected').length||0,timeoutOperations:saved.aiConsultUsage.filter(r=>r.reason==='timeout').length,actualAttempts:saved.aiConsultUsage?.reduce((n,r)=>n+(r.actualAttempts||0),0)||0,localGenerationRequests:providerRequests-embeddingRequests,localEmbeddingRequests:embeddingRequests}
 // Diagnose the historic failure with its original unchanged 3-second assertion.
 for(let i=0;i<3;i++){const result=spawnSync(process.execPath,['--test','server/academic-freeze-api.test.js'],{cwd:root,env:{...process.env,DEEPSEEK_API_KEY:'',ZHIHUI_STORE_DIAGNOSTICS:''},encoding:'utf8',timeout:30000,windowsHide:true});report.persistenceReproduction.push({run:i+1,exitCode:result.status,passed:result.status===0});if(result.status!==0)report.persistenceReproduction.at(-1).diagnosticOutput=result.stdout.slice(-4000)}
 report.historicFailure=report.persistenceReproduction.every(r=>r.passed)?'not-reproduced-root-cause-unknown':'reproduced-see-diagnostic-output'
 report.status=report.persistenceReproduction.every(r=>r.passed)?'passed':'failed'
 if(report.status!=='passed')process.exitCode=1
}catch(error){report.status='failed';report.failure=String(error.message).slice(0,300);process.exitCode=1}
finally{
 if(child&&child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}
 stub.closeAllConnections();await new Promise(r=>stub.close(r))
 await mkdir(path.dirname(output),{recursive:true});await writeFile(output,JSON.stringify(report,null,2)+'\n');await rm(dir,{recursive:true,force:true})
 console.log(JSON.stringify({status:report.status,output,historicFailure:report.historicFailure}))
}
