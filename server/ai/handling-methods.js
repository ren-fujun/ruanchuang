import crypto from 'node:crypto'
import {safeMemoryActions} from './consult-memory.js'
import {memoryValidity} from './memory-validity.js'
import {redactMemory} from './memory-select.js'
import {ticketChatState} from '../ticket-chat.js'
const fields=['提交时间','提交方式','材料名称','收件记录','回执','凭证','缺项','补交范围','补交时间','通知版本','评定年度','纸质版','接收人员']
const relevant={receipt:/材料|提交记录|留存|回访|后续途径/, 'receipt-and-paper':/材料|提交记录|留存|回访|当期规定|后续途径/, 'paper-copy':/材料|当期规定|留存|后续途径/, 'approval-status':/材料|提交记录|回访|后续途径/, 'eligibility-unknown':/身份范围|材料|当期规定|后续途径/, 'deadline-unknown':/当期规定|办理时限|身份范围|后续途径/, 'policy-date':/当期规定|身份范围|后续途径/}
const normalize=s=>String(s||'').replace(/\s/g,'')
function verifiedReply(db,t,actor,record,reply){
 const ref=reply.ref;if(!ref||['draft','ai-suggestion','unsent'].includes(reply.kind))return null
 if(ref.kind==='message'){const m=(db.ticketMessages||[]).find(m=>m.id===ref.id&&m.ticketId===t.id&&m.senderId===actor.id&&!m.draft&&m.status!=='draft'&&m.deliveryStatus!=='failed');return m?{text:m.text,ref,order:m.seq||0}:null}
 if(ref.kind==='timeline'){const e=(t.timeline||[]).find(e=>e.id===ref.id&&e.id===record.eventId&&e.type==='awaiting_confirm');return e?{text:e.desc||'',ref,order:1000000}:null}return null
}
export function processingMethods(db,actor,items,{intent='policy-or-process',hasReceipt=false,submitted=false,limit=2,now=Date.now()}={}){
 if(['cross-scope','policy-date','conflict','unverified-history'].includes(intent))return [];const account=db.consultMemory?.byCounselor?.[actor.id];if(actor.role!=='counselor'||account?.enabled===false)return []
 const identities=(db.users||[]).map(u=>u.name).filter(Boolean),methods=[]
 for(const item of items){const t=item.ticket||db.tickets.find(t=>t.id===item.ticketId),record=t&&account?.records?.[t.id];if(!t||!record||account.hidden?.includes(t.id)||!ticketChatState(db,t,actor).canRead||t.resolutionMode!=='counselor-direct'||!['awaiting_confirm','completed'].includes(t.status)||!memoryValidity(record,{source:t,now,policies:db.memoryPolicyVersions||{}}).automatic)continue
 const verified=(record.replies||[]).map(reply=>{if(typeof reply.text!=='string'||reply.text.trim().length<4)return null;const source=verifiedReply(db,t,actor,record,reply);return source&&normalize(redactMemory(source.text,identities)).includes(normalize(reply.text))?{...source,text:reply.text}:null}).filter(Boolean).sort((a,b)=>a.order-b.order)
 const steps=[],seen=new Set()
 for(const source of verified)for(const sentence of source.text.split(/[。；\n]/))for(const action of safeMemoryActions(sentence)){
  if(relevant[intent]&&!relevant[intent].test(action))continue
  const detail=fields.filter(f=>sentence.includes(f));if(!hasReceipt&&detail.length&&detail.every(f=>['回执','凭证'].includes(f)))continue
  if(!submitted&&/提交记录/.test(action)&&intent==='before-submission')continue
  let text=action;if(action==='确认相关材料或提交记录。'&&detail.length)text='核对'+detail.join('、')+'。'
  if(seen.has(text))continue;seen.add(text);steps.push({text,action,details:detail,sourceRef:{ticketId:t.id,kind:source.ref.kind,id:source.ref.id},evidenceType:'counselor-recorded-description'})
 }
 if(!steps.length)continue
 const chosen=steps.slice(0,4);methods.push({id:'handling-'+crypto.createHash('sha256').update(t.id+':'+record.eventId).digest('hex').slice(0,16),facet:record.facet,sourceCaseIds:[t.id],sourceCount:1,sourceRefs:chosen.map(s=>s.sourceRef),steps:chosen,sequenceMeaning:'historical description order, not independently verified execution',policyBoundary:'not a policy source or current result',at:record.at,advice:'可以参考的处理顺序：'+chosen.map((s,i)=>(i+1)+'）'+s.text).join('')})
 }
 const groups=new Map();for(const m of methods){const key=m.facet+'|'+m.steps.map(s=>s.text).join('|'),old=groups.get(key);if(old){old.sourceCaseIds=[...new Set([...old.sourceCaseIds,...m.sourceCaseIds])];old.sourceCount=old.sourceCaseIds.length;old.sourceRefs.push(...m.sourceRefs)}else groups.set(key,m)}
 return [...groups.values()].sort((a,b)=>b.steps.filter(s=>s.details.length).length-a.steps.filter(s=>s.details.length).length||b.sourceCount-a.sourceCount||String(b.at).localeCompare(String(a.at))).slice(0,limit)
}
export function methodContribution(method,baseText){if(!method)return {used:false,reason:'no-source-backed-applicable-method',sourceCaseIds:[]};const details=method.steps.filter(s=>{if(baseText.includes(s.text))return false;if(s.details?.length&&s.details.every(field=>baseText.includes(field)))return false;if(s.action==='确认相关材料或提交记录。'&&/核对|确认/.test(baseText)&&/材料|收件记录|提交记录/.test(baseText))return false;return true});return details.length?{used:true,methodId:method.id,sourceCaseIds:method.sourceCaseIds,sourceCount:method.sourceCount,sourceRefs:method.sourceRefs,addedSteps:details.map(s=>s.text),text:'可补充的处理步骤：'+details.map((s,i)=>(i+1)+'）'+s.text).join(''),meaning:'source-backed method projection; not proven teacher preference or efficacy'}:{used:false,reason:'method-adds-no-distinct-step',sourceCaseIds:method.sourceCaseIds}}

export function appliedMethodContribution(planned,text){if(!planned?.used)return {...planned,used:false};const addedSteps=(planned.addedSteps||[]).filter(step=>String(text||'').includes(step));return {...planned,planned:true,used:addedSteps.length>0,addedSteps,...(!addedSteps.length?{reason:'planned-method-not-present-in-final-text'}:{})}}

export function bestMethodContribution(methods,baseText){return (methods||[]).map(m=>methodContribution(m,baseText)).find(c=>c.used)||{used:false,reason:'no-distinct-source-backed-step',sourceCaseIds:[]}}

export const historyReferenceUncertain=text=>/(?:上次|历史|处理方法|办理方法)[^。；\n]{0,80}(?:已经重开|已重开|已失效|已经失效|已撤销|待核实|已经撤销)/.test(String(text||''));
