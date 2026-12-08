import {consultationPolicyTopic} from './policy-focus.js'
import {reportedStatuses} from './reported-facts.js'
import { consultationTask, consultationFocus } from './conversation-focus.js'
import crypto from 'node:crypto'
import { consultationFacet, isExplicitCorrection } from './consult-memory.js'
const MINUTE=60000
const fields=['facet','college','grade','period','submitted','receipt','received','reviewed','approved']
const normalized=value=>typeof value==='string'?value.normalize('NFKC').replace(/\s+/g,'').replace(/[—–]/g,'-'):value
export function mergeFacts(previous={},text,turn=1,{collegeAliases={},now=Date.now()}={}){
 const originalText=text;text=String(text).normalize('NFKC').replace(/[—–]/g,'-').replace(/,/g,'，').replace(/;/g,'；')
 const matches=[...text.matchAll(/更正[：:]?|说错了[，：:]?|改问[：:]?|换个问题[：:]?/g)]
 const current=(matches.length?text.slice(matches.at(-1).index):text).replace(/不是[^，。；\n]*?(?:而是|[，,]\s*(?:而是|是))/g,'是')
 const prefixFacet=matches.length&&!/改问|换个问题/.test(matches.at(-1)[0])?consultationFacet(text.slice(0,matches.at(-1).index)):null;
 const facet=consultationFacet(current)||prefixFacet,switching=facet&&previous.facet?.value&&facet!==previous.facet.value
 const facts=structuredClone(previous)
 if(switching||/换个问题|改问/.test(current))for(const key of ['facet','period','submitted','receipt','received','reviewed','approved'])delete facts[key]
 const values={}
 if(facet)values.facet=facet
 const college=current.match(/(?:我是|我在|我来自|我属于|学生为|学生是|该生为|该生是|学生来自|所在学院[是为：:]?|学院[是为：:])\s*([\u4e00-\u9fff]{1,12}学院(?:\([^()]{1,12}\))?|学院[甲乙丙丁])/)
 const direct=current.match(/(?:^|[，。；\s])([\u4e00-\u9fff]{2,12}?学院|学院[甲乙丙丁])(?=20\d{2}级|大[一二三四五]|[，。；、\s]|$)/)
 if(college)values.college=college[1]
 else if(direct&&!/^(?:其他|另一|别的|各|想|问|参照|根据|按照|看)/.test(direct[1]))values.college=direct[1]
 const grade=current.match(/20\d{2}级|大[一二三四五]/);if(grade)values.grade=grade[0]
 const period=current.match(/20\d{2}\s*-\s*20\d{2}学年|20\d{2}(?:年度|学年)|本学年|本年度|今年|本学期/)||current.match(/(?:申请|评定|办理)(?:年度|学年)[是为：:]?\s*(20\d{2})年?/)||(previous.period&&isExplicitCorrection(text)?current.match(/(20\d{2})年/):null);if(period)values.period=period[1]?period[1]+'年':period[0]
 const status=reportedStatuses(current);if(status.submitted!==undefined)values.submitted=status.submitted;if(status.receipt!==undefined)values.receipt=status.receipt;
 for(const [field,positive,negative]of [['reviewed',/(?:已经|已|正在)审核|审核中/,/尚未审核|没有审核|未进入审核|不是已经审核/],['approved',/审核(?:已经|已)?通过|审批(?:已经|已)?通过/,/审核未通过|审批未通过/]]){const clauses=current.split(/[，。；]/).filter(x=>!/不知道|不清楚|是否|能否|可以说/.test(x));if(clauses.some(x=>negative.test(x)))values[field]=false;else if(clauses.some(x=>positive.test(x)))values[field]=true}
 if(status.received!==undefined)values.received=status.received;
 const explicit=isExplicitCorrection(current)||isExplicitCorrection(text)
 for(const [key,value] of Object.entries(values)){
  const canonical=v=>{const n=normalized(v);if(key==='period'){const y=new Intl.DateTimeFormat('en',{timeZone:'Asia/Shanghai',year:'numeric'}).format(new Date(now));if(['今年','本年度'].includes(n))return y+'年';const m=String(n).match(/^(20\d{2})(?:年|年度)$/);return m?m[1]+'年':n}if(key!=='college')return n;const entry=Object.entries(collegeAliases).find(([alias])=>normalized(alias)===n);return entry?normalized(entry[1]):n}
  const old=facts[key],progress=old?.value===false&&value===true&&['receipt','submitted'].includes(key)&&/刚刚|刚才|现在|后来|已经收到|今天/.test(current),conflict=!explicit&&!switching&&!progress&&old&&(old.status==='conflict'||canonical(old.value)!==canonical(value))
  facts[key]={value,sourceTurn:turn,status:conflict?'conflict':'reported',...(conflict?{previousValue:old.value}:{})}
 }
 if(status.receivedConflict&&!explicit&&facts.received)facts.received.status='conflict';
 return {facts,current,originalText,changedTopic:Boolean(switching),corrected:explicit,conflicts:fields.filter(key=>facts[key]?.status==='conflict')}
}
export function factText(facts){
 const value=k=>facts[k]?.status==='reported'?facts[k].value:null
 return [value('facet')&&'当前事项：'+value('facet')+'。',value('college')&&'我在'+value('college')+'。',value('grade')&&'我是'+value('grade')+'学生。',value('period')&&'办理年度：'+value('period')+'。',value('submitted')===true?'材料已经提交。':value('submitted')===false?'材料尚未提交。':'',value('approved')===true?'审核已通过。':value('approved')===false?'审核未通过。':'',value('reviewed')===true?'已明确进入审核。':value('reviewed')===false?'尚未审核。':'',value('received')===true?'输入者报告：接收方已确认收件（非系统独立核实）。':value('received')===false?'输入者报告：接收方尚未收件。':'',value('receipt')===true?'已有回执。':value('receipt')===false?'没有回执。':''].filter(Boolean).join('')
}
export function createFactSessions({now=Date.now,ttlMs=30*MINUTE,maxPerAccount=20,maxSessions=1000}={}){
 const rows=new Map()
 const prune=()=>{for(const [id,row]of rows)if(now()-row.touched>=ttlMs)rows.delete(id)}
 function advance(owner,text,id){prune();let row=id&&rows.get(id),reset=Boolean(id&&!row)
  if(row&&row.owner!==owner)throw Object.assign(Error('会话不存在或无权访问。'),{status:404})
  if(!row){const own=[...rows.values()].filter(x=>x.owner===owner).sort((a,b)=>a.touched-b.touched);while(own.length>=maxPerAccount)rows.delete(own.shift().id);while(rows.size>=maxSessions)rows.delete(rows.keys().next().value);id=crypto.randomUUID();row={id,owner,facts:{},askedQuestions:[],suppressedQuestions:[],turn:0,version:0,touched:now()};rows.set(id,row)}
  const merged=mergeFacts(row.facts,text,++row.turn);row.facts=merged.facts;if(merged.changedTopic||/换个问题|改问/.test(merged.current)){row.focus=null;row.policyTopic=null}const specificTopic=consultationPolicyTopic(merged.current);if(specificTopic)row.policyTopic=specificTopic;else if(consultationFocus(merged.current))row.policyTopic=null;row.focus=consultationFocus(merged.current)||row.focus||null;row.task=consultationTask(merged.current,{previousTask:row.task});row.version++;row.touched=now()
  return {id,version:row.version,reset,askedQuestions:[...row.askedQuestions,...row.suppressedQuestions],focus:row.focus,policyTopic:row.policyTopic||null,task:row.task,...merged}
 }
 return {advance,markAsked(owner,id,version,question){const r=rows.get(id);if(r&&r.owner===owner&&r.version===version&&typeof question==='string'&&question.length<=160&&!r.askedQuestions.includes(question))r.askedQuestions.push(question)},suppressQuestion(owner,id,version,question){const r=rows.get(id);if(r&&r.owner===owner&&r.version===version&&typeof question==='string'&&question.length<=160&&!r.suppressedQuestions.includes(question))r.suppressedQuestions.push(question)},valid(owner,id,version){prune();const r=rows.get(id);return !!r&&r.owner===owner&&r.version===version},reset(owner,id){const r=rows.get(id);if(r&&r.owner===owner)rows.delete(id)},clearOwner(owner){for(const[id,r]of rows)if(r.owner===owner)rows.delete(id)},prune,size(){prune();return rows.size}}
}
