import { memoryValidity } from './memory-validity.js'
import { ticketChatState } from '../ticket-chat.js'
// Only return fixed, general actions matched in the counselor's own description.
// Never copy arbitrary case text, identities, deadlines, or policy conclusions.
const ACTIONS = [
  [/确认|核对|了解/, /用途|目标|目的/, '确认本次办理用途或目标。'],
  [/说明|告知|解释/, /材料|证明/, '说明需要核对的材料要求。'],
  [/区分|确认|核对/, /首次|续贷|续申请|办理类型/, '确认首次申请或续办等办理类型。'],
  [/核对|查阅|查看|查询/, /细则|规定|政策|通知|文件|条款/, '核对适用的当期规定或通知。'],
  [/确认|核对|查看|检查/, /材料|凭证|记录|证明/, '确认相关材料或提交记录。'],
  [/确认|核对|了解/, /所属学院|所在学院|年级|身份|所属专业|所在专业/, '确认适用的学院、年级或身份范围。'],
  [/说明|答复|告知|解释/, /流程|规定|政策|结果|条件/, '结合当前规定向学生说明有关条件或流程。'],
  [/引导|建议|说明|告知/, /申诉|咨询|联系|部门|老师/, '说明可咨询的负责部门或后续途径。'],
  [/转介|转交|移交|转办/, /部门|中心|办公室|老师|导师/, '转介到负责部门或老师处理。'],
  [/回访|跟进|再次联系|复查/, /学生|结果|情况|处理/, '处理后再回访或跟进确认。'],
  [/告知|提醒|说明/, /截止|时限|时间|期限|窗口/, '告知学生办理时限或截止时间。'],
  [/留存|保存|归档/, /材料|记录|凭证|过程/, '留存处理记录或材料凭证。'],
]
export function safeMemoryActions(text) {
  const sentences = String(text || '').split(/[。！？；;\n]/)
  const found = []
  for (const sentence of sentences) {
    if (/没有|未曾|未能|无需|不需要|不必|不要|尚未|未核|未查/.test(sentence)) continue
    for (const [a,b,label] of ACTIONS) if (a.test(sentence) && b.test(sentence) && !found.includes(label)) found.push(label)
  }
  return found
}
export function memoryTokens(ticket) {
  const raw = [ticket.title, ...(Array.isArray(ticket.ai?.tags) ? ticket.ai.tags : []), ticket.ai?.summary].filter(Boolean).join(' ')
  const words = raw.toLowerCase().match(/[a-z0-9]{2,}|[\u4e00-\u9fff]+/g) || []
  const tokens = new Set()
  for (const word of words) {
    if (/^[\u4e00-\u9fff]+$/.test(word)) for (let i=0;i<word.length-1;i++) tokens.add(word.slice(i,i+2))
    else tokens.add(word)
  }
  return tokens
}
export function rankMemories(target, candidates) {
  const query = memoryTokens(target)
  return candidates.map(item => ({...item, score: [...memoryTokens(item.ticket)].filter(x => query.has(x)).length}))
    .filter(item => item.ticket.id !== target.id && item.ticket.category === target.category && item.score >= 2)
    .sort((a,b) => b.score-a.score || String(b.at).localeCompare(String(a.at)))
}
export const memoryLevel = n => n >= 3 ? 'common' : n > 0 ? 'single' : 'none'

const CONSULT_CATEGORIES = new Set(['奖助资助','学籍教务','网络服务','校园服务','其他'])
const EXCLUDED_CATEGORIES = new Set(['宿舍生活','校园设施','心理支持','安全保卫'])
export function isConsultationTicket(ticket) {
  if (!ticket || EXCLUDED_CATEGORIES.has(ticket.category)) return false
  return String(ticket.location || '').includes('咨询') || CONSULT_CATEGORIES.has(ticket.category)
}
// A correction marker starts a statement. A verb inside a request (e.g. 修改表单)
// does not replace earlier facts or strip the beginning of the question.
export const correctionMarkers = /(?<![^，,。！？!?；;\n])\s*(?:我(?:刚才|再)?|最后)?(?:更正(?:一下)?|(?:把[^，,。！？!?；;\n]{1,24})?说错了|改问|换个问题)[，,：:]?/g
export function isExplicitCorrection(text = '') {
 const source = String(text || '')
 if ([...source.matchAll(correctionMarkers)].length) return true
 return /不转专业|不是[^。；\n]{1,60}(?:而是|，是)/.test(source) &&
  !(/是不是|是否/.test(source) && !/问的是|只需要咨询/.test(source))
}
export function activeConsultationText(sources) {
 const statements=sources.filter(s=>s.kind==='student-statement')
 let effective=[]
 for(const original of statements) {
   const markers=[...String(original.text||'').matchAll(correctionMarkers)]
   const statement=markers.length?{...original,text:original.text.slice(markers.at(-1).index)}:original
   if(isExplicitCorrection(statement.text)) {
     const nextFacet=consultationFacet(statement.text)
     const priorFacet=consultationFacet(effective.map(s=>s.text).join('\n'))
     effective=nextFacet?[statement]:[...(priorFacet?[{text:'当前事项：'+priorFacet+'。'}]:[]),statement]
   } else effective.push(statement)
 }
 return effective.map(s=>s.text||'').join('\n')
}
export function consultationFacet(text) {
  const cleaned=String(text||'').replace(/(?<!是)不是[^，。；\n]*?而是/g,'而是').replace(/(?<!是)不是[^，。；\n]+/g,part=>/[吗?？]/.test(part)?part:'').replace(/不转专业/g,'').replace(/不(?:再)?(?:问|咨询|谈)[^，。；\n]+/g,'')
  const primary=/助学金|奖学金|贷款/.test(cleaned)?cleaned.replace(/困难认定(?=表|材料|证明|结果|凭证|还在办理|尚未完成|未完成|已经完成)/g,'认定材料'):cleaned
  const groups=[['综测',/综测|综合测评|综合素质/],['困难认定',/困难认定|家庭经济困难认定/],['临时困难补助',/临时困难补助|临时困难补贴|临时救助/],['困难补助',/(?<!临时)困难补助|(?<!临时)困难补贴/],['助学金',/助学金/],['奖学金',/奖学金/],['贷款',/贷款|续贷/],['成绩复核',/成绩复核|成绩复查/],['转专业',/转专业/],['学生证',/学生证/],['在读证明',/在读证明/],['校园卡',/校园卡/],['请假',/请假/]]
  const hits=groups.filter(([,re])=>re.test(primary)).map(([name])=>name)
  return hits.length===1?hits[0]:null
}
function queryTicket(db,target) {
 const messages=(db.ticketMessages||[]).filter(m=>m.ticketId===target.id&&m.senderId===target.studentId).sort((a,b)=>a.seq-b.seq)
 const text=activeConsultationText([{kind:'student-statement',text:target.description||target.title||''},...messages.map(m=>({kind:'student-statement',text:m.text}))])
 return {...target,title:text,description:text,ai:{...target.ai,summary:text,tags:[]}}
}
const loanMode=text=>/续贷/.test(text)?'renewal':/首次|第一次|初次/.test(text)?'first':null
export function eligibleMemories(db, target, actor, {general=false, queryText=null, includeTarget=false,now=Date.now(),policies=db.memoryPolicyVersions||{}}={}) {
  if (!target || actor?.role !== 'counselor' || !ticketChatState(db,target,actor).canRead || !isConsultationTicket(target)) return []
  const student = db.users.find(u=>u.id===target.studentId && u.role==='student')
  const account=db.consultMemory?.byCounselor?.[actor.id]
  if (student?.educationLevel!=='undergraduate' || account?.enabled===false) return []
  const query=queryText === null ? queryTicket(db,target) : {...target,title:queryText,ai:{summary:queryText,tags:[]}}, targetFacet=consultationFacet(query.title)
  const candidates=Object.entries(account?.records || {}).flatMap(([id,record])=>{
    const source=db.tickets.find(t=>t.id===id)
    const owner=source && db.users.find(u=>u.id===source.studentId && u.role==='student')
    const last=source?.timeline?.filter(e=>e.type==='awaiting_confirm').at(-1)
    if (!source || !isConsultationTicket(source) || owner?.educationLevel!=='undergraduate' ||
        !ticketChatState(db,source,actor).canRead || account.hidden?.includes(id) ||
        source.resolutionMode!=='counselor-direct' || !['awaiting_confirm','completed'].includes(source.status) ||
        !last || last.id!==record.eventId) return []
    const actions=(Array.isArray(record.actions)?record.actions:[]).filter(x=>ACTIONS.some(a=>a[2]===x))
    const replyPoints=(record.replyPoints||[]).filter(x=>x?.ref?.kind==='message' && (db.ticketMessages||[]).some(m=>m.id===x.ref.id&&m.ticketId===source.id&&m.senderId===actor.id) && ACTIONS.some(a=>a[2]===x.text))
    if(!memoryValidity(record,{source,now,policies}).automatic)return []
    if(!actions.length&&!replyPoints.length)return []
    const sourceFacet=record.schema>=2 ? record.facet : consultationFacet(source.title||source.description||'')
    if(general) {
      if(sourceFacet || source.category!==target.category)return []
    } else {
      if(!targetFacet || sourceFacet!==targetFacet)return []
      if(targetFacet==='贷款') {
        const a=loanMode(query.title),b=loanMode(source.title||'')
        if(a&&b&&a!==b)return []
      }
    }
    return [{ticket:source,at:record.at,actions:[...new Set([...actions,...replyPoints.map(x=>x.text)])],replyPoints}]
  })
  const words=memoryTokens(query)
  return candidates.map(item=>({...item,facet:targetFacet,score:[...memoryTokens(item.ticket)].filter(x=>words.has(x)).length}))
    .filter(item=>(includeTarget || item.ticket.id!==target.id) && (general || item.score>=1))
    .sort((a,b)=>b.score-a.score || String(b.at).localeCompare(String(a.at)))
    .slice(0,general?1:100)
}
export function memoryProfile(items) {
  const rows=new Map()
  for(const item of items)for(const text of new Set(item.actions))rows.set(text,(rows.get(text)||0)+1)
  return [...rows].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([text,count],i)=>({id:'method-'+i,text,count}))
}

export function memoryManagement(db,target,actor) {
 if(!target || actor?.role!=='counselor' || !ticketChatState(db,target,actor).canRead)return []
 const account=db.consultMemory?.byCounselor?.[actor.id]
 const policies=db.memoryPolicyVersions||{}
 const current=new Set(eligibleMemories(db,target,actor,{policies}).map(x=>x.ticket.id))
 return Object.entries(account?.records||{}).flatMap(([id,record])=>{
   const source=db.tickets.find(t=>t.id===id)
   if(!source || !ticketChatState(db,source,actor).canRead)return []
   const event=source.timeline?.filter(e=>e.type==='awaiting_confirm').at(-1)
   const actions=(record.actions||[]).filter(x=>ACTIONS.some(a=>a[2]===x))
   const hidden=account.hidden?.includes(id)===true
   const reason=hidden?'已隐藏':account.enabled===false?'参考已关闭':
     source.resolutionMode!=='counselor-direct'||!['awaiting_confirm','completed'].includes(source.status)?'原处理已重新打开或失效':
     event?.id!==record.eventId?'处理版本已变化':!memoryValidity(record,{source,policies}).automatic?'历史参考：'+memoryValidity(record,{source}).reason:record.needsReconciliation?'存在未核实差异，仅供查看':!actions.length?'暂无可安全展示的处理动作':
     !isConsultationTicket(source)?'不属于本期咨询范围':current.has(id)?'适用于本次咨询':'事项或情境不匹配'
   return [{ticketId:id,at:record.at,facet:consultationFacet(source.title||''),hidden,reason,reference:actions}]
 }).sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,100)
}
// Build only fixed, non-identifying observations; raw messages remain in the ticket.
export function extractTicketMemory({ ticket, messages = [], counselorId, eventId, at, summary = '' }) {
  if (!ticket || !counselorId || !eventId) throw new Error('invalid memory input')
  const ordered = messages.filter(m => m.ticketId === ticket.id && typeof m.text === 'string').slice().sort((a,b)=>(a.seq||0)-(b.seq||0))
  const statements = [{kind:'student-statement',text:ticket.description||ticket.title||''}, ...ordered.filter(m=>m.senderId===ticket.studentId).map(m=>({kind:'student-statement',text:m.text}))]
  const current=activeConsultationText(statements), facet=consultationFacet(current)
  const sent=ordered.filter(m=>m.senderId===counselorId && m.id)
  const replies=sent.flatMap(m=>safeMemoryActions(m.text).map(text=>({text,ref:{kind:'message',id:m.id}}))).slice(-5)
  const timeline=(ticket.timeline||[]).filter(e=>e.id && ['transferred','accepted','awaiting_confirm'].includes(e.type)).map(e=>({text:({transferred:'记录了转交',accepted:'记录了接收',awaiting_confirm:'辅导员提交了处理结果'})[e.type],ref:{kind:'timeline',id:e.id}}))
  const actions=safeMemoryActions(summary)
  const status=facet && (replies.length || actions.length) ? 'ready' : 'insufficient'
  return {schema:2,status,eventId,at,facet,actions,replyPoints:replies,timeline,outcome:'辅导员认为已解决',cautions:['重新核对当期要求，不直接沿用历史结果。']}
}


