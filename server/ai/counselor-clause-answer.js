const topics = [
  [/测评小组.{0,10}(成员|哪些|人员|组成|谁)|(?:成员|组成).{0,8}测评小组/, /测评小组|综测组织/, /测评小组.{0,16}(由|组成|成员)/],
  [/德美劳|德育.{0,4}评议/, /德美劳素质分/, /德美劳素质分/],
  [/智育|体育课.{0,6}(成绩|计入)/, /智育/, /不含体育课成绩/],
  [/英语.{0,3}[四六]级|四六级/, /四六级|不加分/, /不加分项[^。]*四六级/],
  [/志愿服务/, /志愿服务|综测/, /志愿服务/],
  [/礼仪|文艺演出/, /礼仪|演出/, /每人每次.{0,12}分/],
  [/公示.{0,7}(多久|几天|期限|最短|至少|时间)/, /公示/, /公示期.{0,12}(日|天)/],
  [/计分构成|分数构成|综测.{0,8}(组成|构成)/, /计分构成/, /测评内容|测评总分/],
]
export const clauseTopic=text=>topics.find(([pattern])=>pattern.test(text))
function usable(c,scope){
  if(!c.id || c.referenceOnly || c.retired || c.reviewed===false || !(c.reviewed===true || Number.isFinite(Date.parse(c.reviewedAt))))return false
  if(c.effectiveFrom && !(Date.parse(c.effectiveFrom)<=Date.now()) || c.effectiveUntil && !(Date.parse(c.effectiveUntil)>Date.now()))return false
  return ['school','college'].every(k=>!c.scope?.[k]||c.scope[k]===scope[k]) &&
    (!c.scope?.grades?.length||c.scope.grades.map(String).includes(String(scope.grade)))
}
export async function counselorClauseAnswer({text,scope={},retrieve}){
  const topic=clauseTopic(text)
  if(!topic||typeof retrieve!=='function'||/去年|旧版|外院|其他学院|研究生|专科生/.test(text))return null
  const result=await retrieve(text,{scope,includeReferences:false})
  const rows=(Array.isArray(result)?result:result?.citations)||[]
  const matches=rows.filter(c=>usable(c,scope)&&topic[1].test(c.title+' '+c.excerpt))
    .sort((a,b)=>Number(!!a.scope?.college)-Number(!!b.scope?.college))
  for(const c of matches){
    const quote=c.excerpt?.match(/[^。]+。|[^。]+$/g)?.map(s=>s.trim()).find(s=>s.length<=650&&topic[2].test(s))
    if(!quote)continue
    let passage=quote
    if(/礼仪|演出/.test(text)){const cap=c.excerpt.slice(c.excerpt.indexOf(quote)+quote.length).match(/^\s*[（(]累计[^）)]+[）)]/);if(cap)passage+=cap[0]}
    return {text:passage,claims:[{text:passage,citationIds:[c.id],support:[{citationId:c.id,quote:passage}]}],engine:'source-fallback',retrievalEngine:result.engine,reason:'reviewed-policy-evidence'}
  }
  return {text:scope.grade?'当前适用资料未提供能直接回答这一点的条款，请核对本次正式细则的对应章节。':'现有通用资料不足以确认这一点。请补充学生入学年级，以便核对适用版本。',claims:[],engine:'source-fallback',reason:'insufficient-policy-evidence'}
}
