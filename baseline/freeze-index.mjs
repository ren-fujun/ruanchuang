import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {fileURLToPath} from 'node:url'

const base=path.dirname(fileURLToPath(import.meta.url))
const source=path.join(base,'../server/anonymous-corpus/index.json')
const bytes=fs.readFileSync(source)
const {chunks}=JSON.parse(bytes)
const out=path.join(base,'candidate-data')
fs.mkdirSync(out,{recursive:true})
const rows=chunks.map(c=>({
 id:c.id, documentId:c.documentId, title:c.title, clauseId:c.clauseId,
 articleNo:c.excerpt.match(/第[一二三四五六七八九十百千零〇\d]+条/)?.[0]||null,
 quote:c.excerpt, scope:c.scope, effectiveFrom:c.effectiveFrom, effectiveUntil:c.effectiveUntil,
 status:c.referenceOnly||c.reviewed===false?'reference-only':'policy-candidate',
}))
const csv=value=>'"'+String(value??'').replaceAll('"','""')+'"'
const queue=rows.filter(c=>c.status==='reference-only')
fs.writeFileSync(path.join(out,'review-queue.csv'),'\uFEFF'+[['id','标题','条款','状态','审核人','日期'],...queue.map(c=>[c.id,c.title,c.clauseId,'须核验现行性','',''])].map(row=>row.map(csv).join(',')).join('\r\n')+'\r\n')
fs.writeFileSync(path.join(out,'chunks.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n')
fs.writeFileSync(path.join(out,'index-manifest.json'),JSON.stringify({sha256:crypto.createHash('sha256').update(bytes).digest('hex'),raw:rows.length,policyCandidates:rows.length-queue.length,referenceOnly:queue.length},null,2))
