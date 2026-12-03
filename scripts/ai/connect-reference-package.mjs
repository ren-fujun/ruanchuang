import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import assert from 'node:assert/strict'
import {ragConfig} from '../../server/ai/rag/index.js'
try{process.loadEnvFile()}catch{}
const arg=name=>process.argv[process.argv.indexOf(name)+1]
assert.ok(process.argv.includes('--package')&&process.argv.includes('--snapshot'),'--package and --snapshot required')
const pack=path.resolve(arg('--package')),incoming=JSON.parse(fs.readFileSync(arg('--snapshot'),'utf8'))
const manifest=JSON.parse(fs.readFileSync(path.join(pack,'rag-catalog.json'),'utf8'))
const currentPath=path.resolve('server/data/rag/index.json'),before=fs.readFileSync(currentPath,'utf8'),current=JSON.parse(before)
const hash=value=>crypto.createHash('sha256').update(value).digest('hex')
const cfg=ragConfig()
for(const s of [current,incoming]){assert.equal(s.model,cfg.model);assert.equal(s.embeddingBase,cfg.embeddingBase);assert.equal(s.dimensions,cfg.dimensions)}
const docs=manifest.filter(d=>d.reviewed===false),ids=new Set(docs.map(d=>d.id))
assert.equal(docs.length,14)
const texts=new Map(docs.map(d=>{assert.match(d.id,/^[a-zA-Z0-9_-]+$/);const file=path.resolve(pack,d.file);assert.ok(file.startsWith(pack+path.sep));const text=fs.readFileSync(file,'utf8');assert.equal(hash(text.trim()),d.textSha256);assert.match(d.source,/^https:\/\//);return [d.id,text]}))
const rejected=[]
const refs=incoming.chunks.filter(c=>ids.has(c.documentId)).filter(c=>{
 const d=docs.find(d=>d.id===c.documentId)
 assert.equal(c.source,d.source);assert.equal(c.digest,hash(JSON.stringify(c.scope)+':'+c.kind+':'+c.excerpt.replace(/\s+/g,'')))
 if(!texts.get(c.documentId).replace(/\s/g,'').includes(c.excerpt.replace(/\s/g,''))){rejected.push(c.id);return false}return true
}).map(c=>({...c,testOnly:false,kind:'reference',sourceKind:c.kind,reviewed:false,reviewedAt:null,referenceOnly:true,verificationStatus:'pending-reference'}))
assert.equal(new Set(refs.map(c=>c.documentId)).size,14,'Every requested document must retain traceable original spans')
assert.ok(!current.chunks.some(c=>ids.has(c.documentId)),'Package already connected; do not duplicate it')
const report={mode:'reference-only-explicit-user-request',documents:docs.map(d=>({id:d.id,title:d.title,reviewed:false})),addedChunks:refs.length,rejectedUntraceableChunks:rejected,reusedVectors:refs.length+current.chunks.length,embeddingCalls:0,previousCollection:current.collection,published:false}
if(process.argv.includes('--publish')){
 const headers={'content-type':'application/json',...(process.env.QDRANT_API_KEY?{'api-key':process.env.QDRANT_API_KEY}:{})}
 const call=async(route,body,method='POST')=>{const r=await fetch(cfg.qdrant+route,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});assert.ok(r.ok,'Qdrant request failed: '+r.status);return r.json()}
 const points=[]
 for(const [snapshot,chunks] of [[current,current.chunks],[incoming,refs]])for(let i=0;i<chunks.length;i+=64){const batch=chunks.slice(i,i+64);const r=await call('/collections/'+snapshot.collection+'/points',{ids:batch.map(c=>c.id),with_vectors:true,with_payload:false});const map=new Map(r.result.map(p=>[String(p.id).replace(/-/g,''),p.vector]));for(const c of batch){const vector=map.get(c.id);assert.ok(Array.isArray(vector)&&vector.length===cfg.dimensions&&vector.every(Number.isFinite));points.push({id:c.id,vector,payload:{chunkId:c.id}})}}
 const collection='zhixing_reference_'+Date.now()+'_'+crypto.randomBytes(3).toString('hex')
 await call('/collections/'+collection,{vectors:{size:cfg.dimensions,distance:'Cosine'}},'PUT')
 for(let i=0;i<points.length;i+=64)await call('/collections/'+collection+'/points?wait=true',{points:points.slice(i,i+64)},'PUT')
 const check=await call('/collections/'+collection,undefined,'GET');assert.equal(check.result.points_count,points.length)
 assert.equal(fs.readFileSync(currentPath,'utf8'),before,'Current snapshot changed during preparation')
 const target=path.resolve('server/knowledge-reference/imported-20261203');fs.mkdirSync(target,{recursive:true})
 for(const d of docs){const f=path.join(target,d.id+'.txt');if(fs.existsSync(f))assert.equal(fs.readFileSync(f,'utf8'),texts.get(d.id));else fs.writeFileSync(f,texts.get(d.id))}
 fs.writeFileSync(path.join(target,'catalog.json'),JSON.stringify(docs.map(d=>({...d,referenceOnly:true,reviewed:false,reviewedAt:null,testOnly:false,file:d.id+'.txt'})),null,2))
 fs.copyFileSync(currentPath,currentPath+'.before-references-'+Date.now())
 const next={...current,collection,chunks:[...current.chunks,...refs],importedAt:new Date().toISOString(),referenceConnection:{documents:14,chunks:refs.length,status:'pending-reference',sourceSnapshotSha256:hash(fs.readFileSync(arg('--snapshot'))),embeddingCalls:0}}
 fs.writeFileSync(currentPath+'.tmp',JSON.stringify(next));fs.renameSync(currentPath+'.tmp',currentPath)
 report.published=true;report.collection=collection;report.totalChunks=next.chunks.length
}
fs.mkdirSync('reports/2026-12-03',{recursive:true});fs.writeFileSync('reports/2026-12-03/reference-package-'+Date.now()+'.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report))
