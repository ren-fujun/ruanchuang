import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const hash=value=>crypto.createHash('sha256').update(value).digest('hex')
const within=(item,now)=>{for(const k of ['effectiveFrom','effectiveUntil'])if(item[k]&&!Number.isFinite(Date.parse(item[k])))return false;return (!item.effectiveFrom||Date.parse(item.effectiveFrom)<=now)&&(!item.effectiveUntil||Date.parse(item.effectiveUntil)>now)}
export const clauseRef=c=>c.documentId+'#'+c.clauseId
export function buildPolicyState(snapshot,catalog=[],{now=Date.now()}={}){
 const docs=Array.isArray(catalog)?catalog:catalog.documents||[],metadata=new Map(docs.map(d=>[d.id,d])),policies={},byId={}
 for(const c of snapshot.chunks||[]){if(!c.documentId||!c.clauseId||!c.id)continue;const d=metadata.get(c.documentId)||{},p=policies[c.documentId] ||= {version:'',clauses:{},scope:d.scope||c.scope,retired:!within(d,now)||!!d.supersededBy,supersededBy:d.supersededBy||null};const retired=p.retired||!within(c,now)||!!c.supersededBy;const reviewed=c.reviewed!==false&&d.reviewed!==false&&!!(c.reviewedAt||d.reviewedAt);p.clauses[c.clauseId]={version:hash(c.excerpt||''),retired,active:!retired&&reviewed&&!c.referenceOnly&&c.kind!=='reference'&&!c.testOnly};byId[c.id]=c}
 for(const d of docs)for(const old of (Array.isArray(d.supersedes)?d.supersedes:typeof d.supersedes==='string'?[d.supersedes]:[]))if(policies[old]){policies[old].retired=true;policies[old].supersededBy=d.id}
 for(const [id,p]of Object.entries(policies)){p.active=!p.retired&&Object.values(p.clauses).some(c=>c.active);p.version=hash(JSON.stringify(Object.entries(p.clauses).sort(([a],[b])=>a.localeCompare(b)).map(([id,c])=>[id,c.version])));if(p.retired)for(const c of Object.values(p.clauses)){c.active=false;c.retired=true}}
 return {snapshot,policies,byId}
}
const stamp=file=>{try{const s=fs.statSync(file);return [s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':')}catch{return 'missing'}}
export function createPolicyRegistry({directory=()=>path.resolve(process.env.RAG_DATA_DIR||path.join(root,process.env.ANONYMOUS_CORPUS==='true'?'server/anonymous-corpus':'server/data/rag')),now=Date.now}={}){
 let cached,key,compiled,compiledAt,nextBoundary=Infinity
 return {current(){const dir=directory(),index=path.join(dir,'index.json'),catalog=path.join(dir,'catalog.json'),next=dir+':'+stamp(index)+':'+stamp(catalog),clock=now();try{
  if(next!==key){const snapshot=JSON.parse(fs.readFileSync(index,'utf8').replace(/^\uFEFF/,''));if(process.env.ANONYMOUS_CORPUS==='true'&&(snapshot.anonymized!==true||(snapshot.chunks||[]).some(c=>c.anonymized!==true)))throw Error('non-anonymous-policy');let docs=[];if(fs.existsSync(catalog))docs=JSON.parse(fs.readFileSync(catalog,'utf8').replace(/^\uFEFF/,''));cached={snapshot,catalog:docs};key=next;compiled=null}
  if(!compiled||clock<compiledAt||clock>=nextBoundary){compiled={...buildPolicyState(cached.snapshot,cached.catalog,{now:clock}),fingerprint:key};compiledAt=clock;const docs=Array.isArray(cached.catalog)?cached.catalog:cached.catalog.documents||[];nextBoundary=Math.min(Infinity,...[...cached.snapshot.chunks,...docs].flatMap(x=>[x.effectiveFrom,x.effectiveUntil]).filter(Boolean).map(x=>Date.parse(x)).filter(x=>Number.isFinite(x)&&x>clock))}
  return compiled
 }catch{return {snapshot:null,policies:{},byId:{},reason:'policy-state-unavailable'}}}}
}

const assertion=/符合.{0,8}资格|(?:可以|不得|不可|无需|必须|应当).{0,12}(?:申请|提交|重交|批准)|(?:截止|有效期|时限)(?:为|是|到|：)|\d+(?:[.,]\d+)?元|20\d{2}年\d{1,2}月|\d{1,2}月\d{1,2}日/
export function linkPolicyReferences(card,references,state){
 const policyClaims=[],policyVersions={},policyClauseVersions={};let unmapped=false
 for(const reply of card.replies||[]){if(['draft','ai-suggestion','unsent','failed'].includes(reply.kind))continue;const match=(references||[]).map(r=>({r,c:state?.byId?.[r.id]})).find(({r,c})=>c&&r.documentId===c.documentId&&r.clauseId===c.clauseId&&reply.text.trim()===c.excerpt.trim());if(!match){if(assertion.test(reply.text)&&(/规定|办法|细则|条款|资格|材料|截止|期限|有效期|时限/.test(reply.text)||/(?:可以|不得|不可|无需|必须|应当).{0,12}(?:申请|提交|重交|批准)/.test(reply.text)))unmapped=true;continue}const {c}=match,p=state.policies[c.documentId],ref=clauseRef(c);if(!p?.clauses[c.clauseId]?.active){unmapped=true;continue}policyVersions[c.documentId]=p.version;policyClauseVersions[ref]=p.clauses[c.clauseId].version;policyClaims.push({id:'claim-'+policyClaims.length,text:reply.text,policyRefs:[ref],sourceRefs:[reply.ref],citationId:c.id})}
 return {...card,policyRefs:[...new Set(policyClaims.flatMap(c=>c.policyRefs))],policyClaims,policyVersions,policyClauseVersions,policyMappingStatus:unmapped?'unverified':policyClaims.length?'verified':'methods-only',...(unmapped?{policyMappingReason:'policy-statement-without-exact-current-source'}:{})}
}
