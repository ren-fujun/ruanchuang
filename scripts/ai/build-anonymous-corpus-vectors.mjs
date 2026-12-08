import fs from 'node:fs'
import crypto from 'node:crypto'
import {embed,ragConfig} from '../../server/ai/rag/index.js'
try{process.loadEnvFile('.env')}catch{}
const file='server/data/rag-anonymous-v1/index.json',snapshot=JSON.parse(fs.readFileSync(file,'utf8')),cfg=ragConfig(),audit='D:/知行桥/运行/知识库去标识-20261205'
if(cfg.embeddingBase!=='https://dashscope.aliyuncs.com/compatible-mode/v1'||cfg.qdrant!=='http://127.0.0.1:6333')throw Error('Destination differs from user-approved endpoints')
if(snapshot.anonymized!==true||snapshot.chunks.length!==533||new Set(snapshot.chunks.map(c=>c.documentId)).size!==38)throw Error('Candidate differs from reviewed scope')
if(/中南|Central South University|csu\.edu|中大学字|中大教字/i.test(JSON.stringify(snapshot.chunks)))throw Error('Known identifier remains')
const headers={'Content-Type':'application/json',...(process.env.QDRANT_API_KEY?{'api-key':process.env.QDRANT_API_KEY}:{})}
async function request(route,body,method='GET'){const r=await fetch(cfg.qdrant+route,{method,headers,signal:AbortSignal.timeout(20000),...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error('Vector service HTTP '+r.status);return r.json()}
await request('/collections')
const collection='anonymous_minimal_'+Date.now()+'_'+crypto.randomBytes(3).toString('hex'),usage=[],cacheFile=audit+'/anonymous-embedding-cache.json';let cache={};try{cache=JSON.parse(fs.readFileSync(cacheFile,'utf8'))}catch{}
const key=c=>crypto.createHash('sha256').update(cfg.embeddingBase+cfg.model+cfg.dimensions+c.title+c.excerpt).digest('hex')
let embedded=0,reused=0
await request('/collections/'+collection,{vectors:{size:cfg.dimensions,distance:'Cosine'}},'PUT')
try{
 for(let i=0;i<snapshot.chunks.length;i+=10){const rows=snapshot.chunks.slice(i,i+10),missing=rows.filter(c=>!Array.isArray(cache[key(c)])||cache[key(c)].length!==cfg.dimensions)
  if(missing.length){const generated=await embed(missing.map(c=>c.title+'\n'+c.excerpt));usage.push(generated.usage);missing.forEach((c,n)=>cache[key(c)]=generated.vectors[n]);fs.writeFileSync(cacheFile,JSON.stringify(cache));embedded+=missing.length}reused+=rows.length-missing.length
  await request('/collections/'+collection+'/points?wait=true',{points:rows.map(c=>({id:c.id,vector:cache[key(c)],payload:{chunkId:c.id}}))},'PUT')
  if(i%100===0)console.log('processed',Math.min(i+10,snapshot.chunks.length),'/',snapshot.chunks.length)
 }
 const info=await request('/collections/'+collection);if(info.result.points_count!==snapshot.chunks.length)throw Error('Point count mismatch')
 const ready={...snapshot,collection,model:cfg.model,dimensions:cfg.dimensions,embeddingBase:cfg.embeddingBase,usage,vectorReady:true,importedAt:new Date().toISOString()};fs.writeFileSync(file+'.tmp',JSON.stringify(ready));fs.renameSync(file+'.tmp',file)
 const report={collection,chunks:snapshot.chunks.length,points:info.result.points_count,embedded,reused,usage,authorized:'user explicitly agreed to external processing in this chat on 2026-12-05'};fs.writeFileSync(audit+'/vector-build.json',JSON.stringify(report,null,2));console.log(JSON.stringify({collection,points:info.result.points_count,embedded,reused}))
}catch(e){await request('/collections/'+collection,null,'DELETE').catch(()=>{});throw e}
