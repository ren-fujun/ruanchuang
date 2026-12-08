import crypto from 'node:crypto'
// Original text stays in a bounded, process-local buffer, never in persisted events.
const originals=new WeakMap();const TTL=8*3600000;
function buffer(db,now){let b=originals.get(db);if(!b){b=new Map();originals.set(db,b)}for(const [k,v] of b)if(now-v.at>=TTL)b.delete(k);return b}
export function draftEditDistance(a,b){a=Array.from(a);b=Array.from(b);if(a.length>2000||b.length>2000)return null;let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=0;i<a.length;i++){const next=[i+1];for(let j=0;j<b.length;j++)next.push(Math.min(next[j]+1,row[j+1]+1,row[j]+(a[i]===b[j]?0:1)));row=next}return row[b.length]}
const hash=text=>crypto.createHash('sha256').update(String(text).trim()).digest('hex')
export function rememberDraft(db,{traceId,actorId,ticket,draft,inputVersion,engine='unknown',now=Date.now()}){
 const drafts=buffer(db,now);if(drafts.size>=500)drafts.delete(drafts.keys().next().value);drafts.set(traceId,{text:String(draft).trim(),at:now,actorId,ticketId:ticket.id});
 const rows=db.aiAssistantDrafts ||= []
 db.aiAssistantDrafts=rows.filter(r=>now-r.at<8*3600000)
 db.aiAssistantDrafts.push({traceId,actorId,ticketId:ticket.id,inputVersion,engine,hash:hash(draft),length:draft.trim().length,at:now,sourceUpdatedAt:ticket.updatedAt,sourceSeq:(db.ticketMessages||[]).filter(m=>m.ticketId===ticket.id).at(-1)?.seq||0})
}
export function observeDraftSend(db,{traceId,actor,ticket,message,priorSeq,now=Date.now()}){
 if(actor.role!=='counselor'||typeof traceId!=='string')return
 const source=(db.aiAssistantDrafts||[]).find(r=>r.traceId===traceId&&r.actorId===actor.id&&r.ticketId===ticket.id&&now-r.at>=0&&now-r.at<8*3600000)
 if(!source)return
 const rows=db.counselorAssistantEvents ||= []
 if(rows.some(r=>r.event==='assistant.sent'&&r.messageId===message.id))return
 const edited=hash(message.text)!==source.hash,sourceChanged=source.sourceUpdatedAt!==ticket.updatedAt||source.sourceSeq!==priorSeq
 const original=buffer(db,now).get(traceId),eligible=original&&original.actorId===actor.id&&original.ticketId===ticket.id;
 const editDistance=eligible?draftEditDistance(original.text,String(message.text).trim()):null;
 const measurement={generatedAt:new Date(source.at).toISOString(),interactionIntervalMs:now-source.at,editDistance,editRatio:editDistance===null?null:editDistance/Math.max(Array.from(original.text).length,Array.from(String(message.text).trim()).length,1),editMeasurementReason:editDistance!==null?'measured-transient-text':eligible?'text-size-limit':'original-not-in-process',timingMeaning:'generation-to-send interval; not active work time or savings',adoptionAssessment:null};
 const base={...measurement,actorId:actor.id,ticketId:ticket.id,traceId,messageId:message.id,engine:source.engine||'unknown',inputVersion:source.inputVersion,at:new Date(now).toISOString(),originalLength:source.length,sentLength:message.text.length,edited,sourceChanged}
 rows.push({...base,event:'assistant.sent'})
 if(!sourceChanged)rows.push({...base,event:edited?'assistant.edited':'assistant.accepted'})
}
