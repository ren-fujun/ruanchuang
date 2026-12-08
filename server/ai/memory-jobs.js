import { linkPolicyReferences } from './policy-state.js'
import crypto from 'node:crypto'
import { chatJson } from './llmClient.js'
import { callTrackedModel } from './model-usage.js'
import { selectMemory } from './memory-select.js'

// A job retains an immutable input snapshot. Any relevant edit invalidates its write-back.
export function createMemoryJobs({db,save,canAccess,isActive,select=selectMemory,schedule=setImmediate,policyRegistry}) {
 const tasks=new Set()
 let recovered=false
 for(const account of Object.values(db.consultMemory?.byCounselor||{}))for(const [id,card] of Object.entries(account.records||{}))if(card.status==='pending'){account.records[id]={...card,status:'stale',reason:'service-restarted'};recovered=true}
 if(recovered)save()
 const settingsVersion=a=>JSON.stringify({enabled:a?.enabled!==false,hidden:a?.hidden||[],audit:a?.audit||[]})
 const messagesFor=id=>(db.ticketMessages||[]).filter(m=>m.ticketId===id)
 function queueMemory(ticket,actor,event,result) {
  const account=db.consultMemory.byCounselor[actor.id]
  account.records ||= {}
  const pending={schema:3,status:'pending',eventId:event.id,at:new Date().toISOString(),actions:[]}
  account.records[ticket.id]=pending
  const settings=settingsVersion(account),messageVersion=JSON.stringify(messagesFor(ticket.id))
  const references=structuredClone((db.ticketConsultations||[]).find(s=>s.ticketId===ticket.id)?.policyReferences||[]),policyState=policyRegistry?.current()
  const input={ticket:structuredClone(ticket),messages:structuredClone(messagesFor(ticket.id)),counselorId:actor.id,eventId:event.id,resolvedAt:event.at||null,result,identities:(db.users||[]).filter(u=>u.id===ticket.studentId||u.id===actor.id).map(u=>u.name)}
  let complete
  const completion=new Promise(resolve=>{complete=resolve});tasks.add(completion)
  schedule(async()=>{
   try {
    let card
    try {const deadline=Date.now()+8000;card=await select(input,{generate:args=>callTrackedModel({db,save,actorId:actor.id,traceId:crypto.randomUUID(),prompt:args.prompt,payload:args.payload,generate:chatJson,callOptions:{deadline,enforceInputBudget:true}})})}catch{card={schema:3,status:'failed',eventId:event.id,at:new Date().toISOString(),actions:[]}}
    const current=db.tickets.find(t=>t.id===ticket.id),user=db.users.find(u=>u.id===actor.id),a=db.consultMemory?.byCounselor?.[actor.id]
    if(a?.records?.[ticket.id]!==pending)return
    const valid=current&&user&&isActive(user)&&canAccess(user,current)&&a.enabled!==false&&!a.hidden?.includes(ticket.id)&&settingsVersion(a)===settings&&current.resolutionMode==='counselor-direct'&&['awaiting_confirm','completed'].includes(current.status)&&current.timeline?.filter(e=>e.type==='awaiting_confirm').at(-1)?.id===event.id&&JSON.stringify(messagesFor(ticket.id))===messageVersion
    if(!valid){a.records[ticket.id]={...pending,status:'stale',reason:'source-or-access-changed'};save();return}
    a.records[ticket.id]=policyRegistry?linkPolicyReferences(card,references,policyState):card;save()
   }catch{ // Never let an asynchronous storage failure crash the manual workflow.
    const a=db.consultMemory?.byCounselor?.[actor.id]
    if(a?.records?.[ticket.id]===pending)a.records[ticket.id]={...pending,status:'failed',reason:'storage-failed'}
   }finally{tasks.delete(completion);complete()}
  })
  return pending
 }
 return {queueMemory,settled:async()=>{await Promise.all([...tasks])}}
}

