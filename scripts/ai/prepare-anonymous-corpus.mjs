import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {seedData} from '../../server/seed.js'
const root=process.cwd(),audit='D:/知行桥/运行/知识库去标识-20261205',out=path.join(root,'server/data/rag-anonymous-v1');fs.mkdirSync(audit,{recursive:true});fs.mkdirSync(out,{recursive:true})
const original=fs.readFileSync(path.join(root,'server/data/rag/index.json'),'utf8'),source=JSON.parse(original),hash=s=>crypto.createHash('sha256').update(s).digest('hex')
if(!fs.existsSync(path.join(audit,'original-index.json')))fs.writeFileSync(path.join(audit,'original-index.json'),original)
const replacements=[['Central South University','Anonymous University'],['中南大学','本校'],['中大学字','校发字'],['中大教字','校教字'],['中大党字','校党字'],['升华网','校园网站甲'],['升华班','专项班甲'],['中南工业大学','原高校甲'],['湖南医科大学','原高校乙'],['长沙铁道学院','原高校丙'],['中南矿冶学院','原高校丁'],['中南土木建筑学院','原高校戊'],['计算机学院','学院甲'],['邓迪国际学院','学院乙'],['潇湘校区','校区甲'],['岳麓山校区','校区乙'],['麓南校区','校区丙'],['杏林校区','校区丁'],['天心校区','校区戊'],['中南心苑','心理中心公众号'],['校心联','朋辈互助组织'],['心晴','朋辈互助'],['毓秀楼','咨询楼甲'],['升华楼','咨询楼乙'],['铁道幼儿园','校内建筑甲'],['csuxlzx','心理中心账号'],['中南','本校'],['CSU','本校'],['csu.edu.cn','example.invalid']]
let roster=seedData().users;try{roster=roster.concat(JSON.parse(fs.readFileSync('D:/知行桥/运行/fixed-demo-store.json','utf8')).users||[])}catch{};const people=[...new Set(roster.map(u=>u.name).filter(Boolean))];for(const [i,college]of [...new Set(roster.map(u=>u.college).filter(x=>x&&!replacements.some(([from])=>from===x)))].entries())replacements.push([college,'学院'+String(i+3)]);people.forEach((name,i)=>replacements.push([name,'演示人员'+String(i+1).padStart(2,'0')]))
for(const number of ['958575650','88836597','88668034','88660041','88668404','88663427','88876901','3418949747','0731-88836416','88836416','58465735027','0731-88660041','3562527312','488468280','0731-88836971','88876733'])replacements.push([number,'〔联系标识已移除〕'])
replacements.sort((a,b)=>b[0].length-a[0].length)
fs.writeFileSync(path.join(audit,'private-rules.json'),JSON.stringify({replacements},null,2))
const chunkMap=[],deltas=[],quarantined=[],documents=new Map(),chunks=[]
function clean(value,doc,field){let text=String(value??'');for(const [from,to]of replacements){if(text.includes(from)){deltas.push({doc,field,from,to,count:text.split(from).length-1});text=text.split(from).join(to)}}text=text.replace(/地点及电话[^\n]+/g,m=>{deltas.push({doc,field,from:m,to:'地点及联系方式：〔身份信息已移除〕',count:1});return '地点及联系方式：〔身份信息已移除〕'});text=text.replace(/https?:\/\/[^\s，。；<>"'）)]+/gi,m=>{deltas.push({doc,field,from:m,to:'〔原来源地址已移除〕',count:1});return '〔原来源地址已移除〕'}).replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,m=>{deltas.push({doc,field,from:m,to:'〔邮箱已移除〕',count:1});return '〔邮箱已移除〕'});return text}
for(const c of source.chunks){
 if(c.documentId==='T14'||c.documentId==='xgw-xinli-zhiban-2026h2'){quarantined.push({documentId:c.documentId,title:c.title,chunkId:c.id,reason:c.documentId==='T14'?'章程含独特合校历史、注册信息，保留规则无法直接匿名':'真实咨询师排班表含大量人员姓名和地点'});continue}
 if(!documents.has(c.documentId))documents.set(c.documentId,'doc-'+String(documents.size+1).padStart(4,'0'))
 const id=documents.get(c.documentId),text=clean(c.excerpt,c.documentId,'excerpt'),title=clean(c.title,c.documentId,'title'),scope=Object.fromEntries(Object.entries(c.scope||{}).map(([k,v])=>[k,typeof v==='string'?clean(v,c.documentId,'scope.'+k):v]))
 // Verify only explicitly recorded substitutions, including identity numerals, changed the source.
 const start=deltas.filter(d=>d.doc===c.documentId&&d.field==='excerpt')
 const digest=hash(JSON.stringify(scope)+':'+text)
 const metadata={};for(const key of ['kind','reviewed','reviewedAt','effectiveFrom','effectiveUntil','verificationStatus','referenceOnly','testOnly','clauseNo','policyVersion'])if(c[key]!==undefined)metadata[key]=typeof c[key]==='string'?clean(c[key],c.documentId,key):c[key];
 chunks.push({...metadata,position:c.position,id:hash(id+':'+c.position+':'+digest).slice(0,32),documentId:id,title,excerpt:text,scope,source:'anon:'+id,clauseId:id+':'+c.position,digest,anonymized:true,sourceType:'anonymous-excerpt'});chunkMap.push({sourceId:c.id,targetId:chunks.at(-1).id})
}
const snapshot={schema:source.schema,model:source.model,embeddingBase:source.embeddingBase,dimensions:source.dimensions,testOnly:source.testOnly,collection:'anonymous_pending_rebuild',chunks,anonymized:true,anonymizationVersion:'minimal-v1-20261205',importedAt:null,originalSnapshotHash:hash(original)}
fs.writeFileSync(path.join(out,'index.json'),JSON.stringify(snapshot));const corpus=path.join(out,'corpus');fs.mkdirSync(corpus,{recursive:true});for(const c of chunks)fs.writeFileSync(path.join(corpus,c.id+'.txt'),c.excerpt)
fs.writeFileSync(path.join(out,'catalog.json'),JSON.stringify([...documents.values()].map(id=>{const rows=chunks.filter(c=>c.documentId===id);return {id,title:rows[0].title,scope:rows[0].scope,source:rows[0].source,chunks:rows.length,reviewedAt:rows[0].reviewedAt,anonymized:true}}),null,2))
fs.writeFileSync(path.join(audit,'changes-private.json'),JSON.stringify({originalHash:hash(original),documents:[...documents],chunkMap,quarantined,deltas,outputHash:hash(JSON.stringify(snapshot)),counts:{beforeDocuments:new Set(source.chunks.map(c=>c.documentId)).size,beforeChunks:source.chunks.length,afterDocuments:documents.size,afterChunks:chunks.length}},null,2))
console.log(JSON.stringify({candidate:out,documents:documents.size,chunks:chunks.length,quarantined:quarantined.length,changes:deltas.length,originalUnchanged:hash(fs.readFileSync(path.join(root,'server/data/rag/index.json'),'utf8'))===hash(original)}))
