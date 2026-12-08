export const ASSISTANT_LIMITS=Object.freeze({timeoutMs:8000,retries:1,inputTokens:4096,outputTokens:1024,accountDaily:200,globalDaily:5000})
const dateKey=now=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now))
export function reserveAssistantCall(db,actor,save,{now=Date.now(),accountLimit=200,globalLimit=5000}={}){
 const key=dateKey(now),root=db.aiAssistantDaily ||= {},day=root[key] ||= {total:0,actors:{}}
 if(day.total>=globalLimit||(day.actors[actor]||0)>=accountLimit)return false
 day.total++;day.actors[actor]=(day.actors[actor]||0)+1
 try{save()}catch(e){day.total--;day.actors[actor]--;throw e}
 return true
}
// UTF-8 bytes are a conservative token upper bound for the supported byte-tokenized adapters.
// No lossy truncation of facts, corrections, negation or policy conditions.
export function assistantInputFits(prompt,payload){const built=prompt.build(payload);return Buffer.byteLength(String(built.system||''),'utf8')+Buffer.byteLength(String(built.user||''),'utf8')+64<=4096}
export async function beforeDeadline(generate,options,deadline){
 const remaining=deadline-Date.now();if(remaining<=0)return {ok:false,reason:'timeout'}
 const controller=new AbortController();let timer
 try{return await Promise.race([Promise.resolve().then(()=>generate({...options,signal:controller.signal,timeoutMs:remaining,maxRetries:0})),new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve({ok:false,reason:'timeout'})},remaining)})])}finally{clearTimeout(timer)}
}
