import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
const [source, target] = process.argv.slice(2)
if (!source || !target) throw Error('Usage: node restore-anonymous-vectors.mjs SOURCE RUNTIME')
const snapshot = JSON.parse(fs.readFileSync(path.join(source, 'index.json')))
const vectors = JSON.parse(fs.readFileSync(path.join(source, 'vectors.json')))
if (!snapshot.anonymized || snapshot.chunks.length !== 533 || vectors.points.length !== 533) throw Error('Unexpected anonymous snapshot')
const ids = new Set(snapshot.chunks.map(c => c.id))
if (ids.size !== 533 || vectors.points.some(p => !ids.has(p.id) || p.vector.length !== vectors.dimensions)) throw Error('Invalid vector correspondence')
const base = process.env.QDRANT_URL || 'http://127.0.0.1:6333'
const headers = {'content-type':'application/json', ...(process.env.QDRANT_API_KEY ? {'api-key':process.env.QDRANT_API_KEY} : {})}
async function call(route, body, method='GET') {
 const response = await fetch(base+route, {method,headers,signal:AbortSignal.timeout(30000),...(body?{body:JSON.stringify(body)}:{})})
 if (!response.ok) throw Error('Vector restore HTTP '+response.status)
 return response.json()
}
const collection = 'anonymous_'+Date.now()+'_'+crypto.randomBytes(3).toString('hex')
await call('/collections/'+collection,{vectors:{size:vectors.dimensions,distance:'Cosine'}},'PUT')
try {
 for (let i=0;i<vectors.points.length;i+=40) await call('/collections/'+collection+'/points?wait=true',{points:vectors.points.slice(i,i+40)},'PUT')
 const info = await call('/collections/'+collection)
 if (info.result.points_count !== ids.size) throw Error('Restored count differs')
 fs.mkdirSync(target,{recursive:true})
 const result = {...snapshot,collection,vectorReady:true,restoredAt:new Date().toISOString()}
 fs.writeFileSync(path.join(target,'index.json.tmp'),JSON.stringify(result))
 fs.renameSync(path.join(target,'index.json.tmp'),path.join(target,'index.json'))
 fs.copyFileSync(path.join(source,'catalog.json'),path.join(target,'catalog.json'))
 console.log(JSON.stringify({collection,documents:new Set(snapshot.chunks.map(c=>c.documentId)).size,points:info.result.points_count}))
} catch(error) {
 await call('/collections/'+collection,null,'DELETE').catch(()=>{})
 throw error
}
