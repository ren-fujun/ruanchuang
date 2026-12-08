// Grounding only: never infer institutional departments or claim effectiveness from memory exposure.
export const splitSentences=text=>String(text||'').match(/[^。！？\n]+[。！？]?|\n/g)?.filter(x=>x.trim())||[];
const value=(facts,key)=>facts.ledger?.[key]?.status==='reported'?facts.ledger[key].value:null;
const channels=text=>[...new Set(String(text).match(/教务处(?:学籍科)?|学院教务办|学籍科|教务系统|学校官网|学生工作办公室|学工办|资助中心|辅导员办公室/g)||[])];
export function nextStep(facts,evidence=[]){
 const submitted=value(facts,'submitted'),received=value(facts,'received');const supplied=facts.text||'';
 let channel='',channelSource=null;const direct=channels(supplied)[0];
 if(direct){channel=direct;channelSource={kind:'input'}}else{const e=evidence.find(e=>channels(e.excerpt).length);if(e){channel=channels(e.excerpt)[0];channelSource={kind:'policy',id:e.id}}}
 if(!channel&&/接收方|收件方|办公室|老师|提交/.test(supplied)){channel=submitted===false?'原提交渠道':'已知接收方或原提交渠道';channelSource={kind:'input',qualification:'泛指输入对应的接收方，不推断具体部门'}}
 return {nextAction:submitted===false?'核对适用的正式要求与提交方式，准备后再提交':received===true?'保留收件确认，询问缺项、审核进度及结果查询方式':submitted===true?'核对已知接收方的接收记录与缺项':'先问清是否提交，再按实际环节处理',channel,channelSource,inquiry:submitted===false?'请问本次适用哪份正式要求，应通过什么方式提交？':received===true?'这份材料已取得签收确认，请问还缺什么、后续怎样查询审核结果？':'请问这份已提交材料是否收到、是否缺项？'};
}
export function validateMemory(data,facts){
 const claims=data.memoryClaims||[],items=facts.memoryItems||[];
 if(!Array.isArray(claims))return {ok:false,reason:'invalid-memory-claims'};
 for(const claim of claims){const item=items.find(m=>m.ticketId===claim.sourceId);if(!item||typeof claim.text!=='string'||!data.text.includes(claim.text)||!claim.text.includes('此前记录显示')||!claim.text.includes('仍需核对')||!item.steps.some(s=>s.length>=4&&claim.text.includes(s)))return {ok:false,reason:'unsupported-memory-claim',claim};}
 for(const sentence of splitSentences(data.text))if(/此前记录显示|以往记录|你曾|您曾|你过去|您的历史|你的历史/.test(sentence)&&!claims.some(c=>sentence.includes(c.text)))return{ok:false,reason:'unattributed-memory-claim',sentence};
 return {ok:true,claims};
}
export function groundingIssue(data,facts,evidence=[]){
 const supplied=[facts.text,...evidence.map(e=>e.excerpt||'')].join('\n');
 for(const sentence of splitSentences(data.text)){
  // Conditional future branches are allowed; they do not assert a current state.
  if(value(facts,'submitted')===false&&!/如果|若|待.{0,6}提交|提交后|提交之后|之后提交/.test(sentence)&&/(?:已|已经)提交|(?:请|建议|先|需要).{0,24}(?:核对|确认|询问).{0,8}是否.{0,4}(?:收到|收件)/.test(sentence))return{reason:'unsubmitted-current-receipt-action',sentence};
  const unknown=channels(sentence).find(c=>!supplied.includes(c));if(unknown)return{reason:'ungrounded-channel',sentence,channel:unknown};
 }
 const memory=validateMemory(data,facts);return memory.ok?null:{reason:memory.reason,sentence:memory.sentence||memory.claim?.text};
}
export function createSentenceRepair(data,facts,evidence,reason){
 const sentences=splitSentences(data.text),bad=groundingIssue(data,facts,evidence);let indices=bad?.sentence?[sentences.indexOf(bad.sentence)]:[];
 if(!indices.length||indices[0]<0)indices=[]; // Cannot locate one violating sentence: do not authorize a whole-answer rewrite.
 return {sentences,indices,reason,instruction:reason==='unsubmitted-current-receipt-action'?'材料明确未提交，删除当前收件核实动作，改为先确认正式要求和提交方式；提交之后才能核实收件。':reason==='ungrounded-channel'?'删除未提供的具体部门或系统名称，只指向输入中的接收方或原提交渠道。':/memory/.test(reason)?'删除无有效sourceId或与来源不一致的历史句，不新编历史。':'只改指定句中的违规事实，其余句保留。'};
}
export function applySentenceRepair(data,repair,response){
 if(!response||!Array.isArray(response.replacements)||response.replacements.length>repair.indices.length)return null;
 const seen=new Set(),sentences=[...repair.sentences];
 for(const item of response.replacements){if(!Number.isInteger(item.index)||!repair.indices.includes(item.index)||seen.has(item.index)||typeof item.text!=='string'||item.text.length>1500)return null;seen.add(item.index);sentences[item.index]=item.text;}
 if(!seen.size)return null;
 const text=sentences.join('');return {...data,text,memoryClaims:(data.memoryClaims||[]).filter(c=>text.includes(c.text)),policyClaims:(data.policyClaims||[]).filter(c=>text.includes(c.claim))};
}
export function removeInvalidMemory(data,facts){
 const memory=validateMemory(data,facts);if(memory.ok)return data;
 const claims=data.memoryClaims||[];const text=splitSentences(data.text).filter(s=>!(/此前记录显示|以往记录|你曾|您曾|你过去|您的历史|你的历史/.test(s)||claims.some(c=>s.includes(c.text)))).join('');return {...data,text,memoryClaims:[]};
}
