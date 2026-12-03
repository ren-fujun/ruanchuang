// Service-owned clarification rules: model questions never become mandatory fields.
const rules = [
  {id:'form', match:/这个表|那个表|表格|申请表|模板/, missing:'form', question:'你指的是哪一份申请表？'},
  {id:'deadline', match:/截止|什么时候结束|最晚/, missing:'matter', question:'你想确认哪一项申请或办理事项的截止时间？'},
  {id:'repair', match:/宿舍有问题|宿舍出问题/, missing:'problem', question:'宿舍具体出现了什么问题？'},
  {id:'sign', match:/签字|签章/, missing:'document', question:'你需要老师在哪份材料上签字？'},
  {id:'score', match:/加分没算|加分没计|漏.*加分/, missing:'bonusType', question:'没有计入的是哪一类加分？'},
  {id:'unclear', match:/^(?:我)?(?:有个问题|有问题|想咨询|想问一下|帮帮我)[。？?]?$/, missing:'matter', question:'你想咨询什么事情，或者遇到了什么具体问题？'},
  {id:'general', match:/^(?:我)?(?:想|要)?(?:问|咨询|了解)(?:一下)?综测(?:的问题)?[。？?]?$/, missing:'goal', question:'关于综测，你最想解决的具体问题是什么？'}
]
export const clarificationRules = rules
export function decideClarification({text, previousTexts=[], previousDecisions=[], files=[], hasAnswer=false, scopeBlocked=false}) {
  if(scopeBlocked) return {kind:'scope-blocked',question:null,key:null}
  const unknown=/不知道|不清楚|记不清|不记得|没法确认/.test(text)
  const prior=previousDecisions.at(-1)
  if(unknown && prior?.question) return {kind:'cannot-provide',question:null,key:prior.key}
  const history=previousTexts.join('；')
  const topic=/综测|综合测评|奖学金|助学金|请假|转专业|贷款|毕业|就业|报修/.test(text)
  const rule=rules.find(r=>r.match.test(text))
  let missing=Boolean(rule)
  if(rule?.id==='form') missing=files.length!==1 && !/德美劳|体育|加分申请表/.test(text) && !/德美劳|体育|加分申请表/.test(history)
  if(rule?.id==='deadline') missing=!topic && !/综测|奖学金|助学金|请假|转专业|贷款|毕业/.test(history)
  if(rule?.id==='sign') missing=!/证明|申请表|成绩单|协议|登记表/.test(text+'；'+history)
  if(rule?.id==='score') missing=!/竞赛|志愿|四六级|体育|德美劳|论文|专利/.test(text+'；'+history)
  if(!missing) return {kind:hasAnswer?'answer':'knowledge-gap',question:null,key:null}
  const asked=previousDecisions.some(d=>d.key===rule.missing && d.question)
  const consecutive=previousDecisions.slice(-2).filter(d=>d.question).length
  if(asked || consecutive>=2 || previousDecisions.some(d=>d.kind==='cannot-provide' && d.key===rule.missing)) return {kind:'clarification-limit',question:null,key:rule.missing}
  return {kind:hasAnswer?'partial-answer':'clarify',question:rule.question,key:rule.missing}
}
