import { tmpdir } from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import http from 'node:http'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createMemoryDemo} from './consult-memory-demo.js'
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function until(fn){for(let n=0;n<150;n++){if(await fn())return;await sleep(30)}throw Error('timed out')}
test('delayed provider with real HTTP changes cannot restore invalidated memory',{timeout:25000},async t=>{
 const directory=await fs.mkdtemp(path.join(tmpdir(), 'memory-race-http-')),file=path.join(directory,'store.json'),{db,target}=createMemoryDemo()
 for(let n=0;n<4;n++)db.tickets.push({...structuredClone(target),id:'RACE-'+n})
 await fs.writeFile(file,JSON.stringify(db))
 const waiting=[]
 const provider=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;const data=JSON.parse(raw),c=JSON.parse(data.messages.find(x=>x.role==='user').content).candidates;waiting.push(()=>{if(res.writableEnded||res.destroyed)return;const q=c.filter(x=>x.role==='student'),r=c.filter(x=>x.role!=='student');res.setHeader('content-type','application/json');res.end(JSON.stringify({model:'isolated-race',usage:{prompt_tokens:1,completion_tokens:1},choices:[{message:{content:JSON.stringify({finalQuestionIds:[...new Set([q[0].id,q.at(-1).id])],supplementIds:[],replyIds:[r.at(-1).id]})}}]}))})})
 provider.listen(0,'127.0.0.1');await once(provider,'listening')
 const temp=http.createServer();temp.listen(0,'127.0.0.1');await once(temp,'listening');const port=temp.address().port;await new Promise(r=>temp.close(r))
 const child=spawn(process.execPath,['server/index.js'],{windowsHide:true,stdio:'ignore',env:{...process.env,ZHIHUI_DATA_FILE:file,PORT:String(port),TRIAL_MODE:'false',B_DEMO:'false',DEEPSEEK_API_KEY:'isolated-provider-test-only',DEEPSEEK_BASE_URL:'http://127.0.0.1:'+provider.address().port,LLM_MAX_RETRIES:'0',LLM_TIMEOUT_MS:'4000'}})
 t.after(async()=>{for(const release of waiting)release();if(child.exitCode===null){const exited=once(child,'exit');child.kill();await exited}provider.closeAllConnections();await new Promise(r=>provider.close(r));await fs.rm(directory,{recursive:true,force:true})})
 try {
 const base='http://127.0.0.1:'+port+'/api'
 await until(()=>fetch(base+'/health').then(r=>r.ok).catch(()=>false))
 async function call(url,token,body,method='POST',status=200){const response=await fetch(base+url,{method:body===undefined?'GET':method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});const result=await response.json();assert.equal(response.status,status,url+JSON.stringify(result));return result}
 const teacher=(await call('/auth/login',null,{account:'memory-demo',password:'Memory-demo-2026!'})).token,student=(await call('/auth/login',null,{account:'memory-demo-student',password:'Memory-demo-2026!'})).token
 for(let n=0;n<4;n++){
  const id='RACE-'+n,url='/tickets/'+id,before=(await call(url,teacher)).ticket
  const result=await call(url+'/progress',teacher,{action:'resolve',result:'建议核对当期通知和材料提交记录。',expectedUpdatedAt:before.updatedAt},'PATCH');assert.equal(result.memoryStatus,'pending');await until(()=>waiting.length>n)
  if(n===0){await call(url+'/consult-memory/hide',teacher,{sourceId:id});await call(url+'/consult-memory/restore',teacher,{sourceId:id})}
  if(n===1){await call('/counselor/assistant/memory',teacher,{enabled:false},'PATCH');await call('/counselor/assistant/memory',teacher,{enabled:true},'PATCH')}
  if(n===2){const current=(await call(url,student)).ticket;await call(url+'/reopen',student,{text:'补充更正，仍有问题需要处理。',expectedUpdatedAt:current.updatedAt,requestId:'race-reopen'})}
  if(n===3)await call(url+'/messages',teacher,{text:'补充：收件情况仍需核实。',clientMessageId:'race-message'},'POST',201)
  waiting[n]();await until(async()=>{const state=JSON.parse(await fs.readFile(file,'utf8'));return state.consultMemory.byCounselor['memory-demo-c'].records[id]?.status==='stale'})
  const memory=await call('/tickets/DEMO-MEMORY-002/consult-memory',teacher); // No matching invalid card is allowed in returned references.
  assert.ok(!memory.items.some(x=>x.ticketId===id))
 }
 }catch(e){console.error('RACE FAILURE',e);throw e}
})



