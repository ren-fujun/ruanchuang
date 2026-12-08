import {reportedStatuses} from './reported-facts.js'
import {activeConsultationText,consultationFacet,isExplicitCorrection} from './consult-memory.js'
export function buildReplyPlan(context) {
 const text=activeConsultationText(context.sources),facet=consultationFacet(text)
 const clauses=text.split(/[，。；\n]/)
 const status=reportedStatuses(text),submitted=status.submitted===true,hasReceipt=status.receipt===true
 const corrected=context.sources.filter(x=>x.kind==='student-statement').some(x=>isExplicitCorrection(x.text))
 const years=[...new Set(text.match(/20\d{2}(?!级|\d)(?:\s*[—–-]\s*20\d{2})?/g)||[])]
 const currentYear=Number(new Intl.DateTimeFormat('en',{timeZone:'Asia/Shanghai',year:'numeric'}).format(new Date()))
 const oldPeriod=(/上学期|上学年/.test(text)&&/通知|细则|办法/.test(text)&&/这学期|本学期|这学年|本学年/.test(text)) || (/去年|往年|上年度|旧年度/.test(text)&&/通知|细则|办法/.test(text)&&/今年|本年度|当前|照用|沿用/.test(text)) || (years.length>1&&/通知|旧|照|日期|窗口|截止|时间/.test(text)) || (years.length===1&&/^20\d{2}$/.test(years[0])&&Number(years[0])<currentYear&&/通知/.test(text)&&/今年|本年度/.test(text))
 const trackingOnly=/收齐|收件|回执|收没收到|办理进度|查询进度/.test(text)&&!/资格|申请条件|申请流程/.test(text)
 const anonymousColleges=(text.match(/学院[甲乙丙丁戊]|[甲乙丙丁戊]学院/g)||[]).map(name=>name.startsWith('学院')?name:'学院'+name[0]);const otherColleges=(text.replace(/学院[甲乙丙丁戊]|[甲乙丙丁戊]学院/g,' ').match(/[\u4e00-\u9fff]{1,16}?学院/g)||[]).map(name=>name.split(/适用|照用|照搬|沿用|我在|我是|我来自|学生为|学生是|该生为|该生是|发布于|属于/).at(-1)).filter(Boolean);
 const namedColleges=new Set([...anonymousColleges,...otherColleges]);
 const crossScope=/其他学院|别的学院|另一学院|另一个学院|跨学院|不同学院/.test(text)||(namedColleges.size>=2&&/适用|照用|照搬|沿用/.test(text))
 let lead=facet?('你咨询的是'+facet+'办理事项，具体要求需要按适用的当期通知核对。'):'我可以先帮你梳理办理事项；目前还需要核对具体问题与适用的办理渠道。'
 let nextStep='请确认负责老师或学校官方渠道公布的办理要求，再按相应流程操作。',clarification=null
 if(facet==='学生证'){lead='学生证补办需要先核对学校当前的办理入口与材料要求，目前没有足够依据直接列出材料清单。';nextStep='可以先从学校官方办事入口或负责老师处核对补办流程。'}
 if(facet==='在读证明'){lead='在读证明需要先核对学校的官方开具渠道和用途要求，目前不能直接确定具体入口。';nextStep='可以先查学校官方办事入口中的证明办理事项，再按公布的要求申请。'}
 if(facet==='贷款'&&!/首次|第一次|初次|续贷/.test(text)){lead='助学贷款需要先区分首次申请与续贷，再核对相应的办理安排。';clarification='你这次是首次申请，还是办理续贷？';nextStep='确认办理类型后，再核对官方通知中的材料与办理渠道。'}
 if(corrected&&facet){lead='你现在咨询的是'+(years.length===1&&/学年|年度/.test(text)?years[0]+(/学年/.test(text)?'学年':'年度')+'的':'')+facet+(/续申请/.test(text)?'续申请':'办理')+'；我会按最新更正的事项核对流程。';nextStep='先核对这一事项适用的当期通知，再确认对应的材料和办理渠道。'}
 if(submitted) {
  lead=trackingOnly?'按你的描述，材料已经交给负责人员；是否收件、是否齐全，还需要核对收件记录，不能把提交当作审核完成。':/纸质/.test(text)?'按你的描述，材料已经'+(/线上|系统|网上|平台/.test(text)?'线上提交':'提交')+(hasReceipt?'并有凭证':'')+'；是否还需要纸质版，要核对当期通知，不能默认要求重复提交。':
   /补材料|补充材料|补正/.test(text)?'按你的描述，材料已提交或已受理；后续是否需要补充，要以具体补正要求为准，不能仅凭受理状态判断。':
   '按你的描述，材料已经提交；是否需要重交或补充，还要核对本次要求与提交记录，先不要仅因不确定就重复申请。'
  nextStep=(hasReceipt?'先保留已有提交凭证，':'如有提交凭证，建议保留；')+'核对负责人员的具体要求；如有补正通知，再按通知处理。'
 }
 if(crossScope){lead='其他学院的通知不能直接用来判断你所在学院的办理要求或申请资格，需要核对适用于你的学院和当期安排。';nextStep='请核对你所在学院发布的同一事项通知；暂时找不到时，可请负责老师确认适用范围。'}
 if(oldPeriod){lead='旧年度通知中的日期不能直接作为本年度办理窗口；这也不等于旧文件全部失效，需要核对当年的具体安排。';nextStep='请以本年度官方通知或负责人员确认的安排为准，暂不根据旧日期判断已经截止。'}
 const scope=context.studentScope||{}
 const knownCollege=Boolean(scope.college)||/我是[^，。；？?]{1,20}学院|我(?:在|属于|来自)[^，。；？?]{1,20}学院|^[\u4e00-\u9fff]{2,10}学院[，。]/.test(text)
 const knownYear=years.length>0||/今年|本年度|本学年|本学期|当期/.test(text)
 if(!clarification&&!crossScope&&!oldPeriod&&!trackingOnly&&['综测','奖学金','助学金','困难认定','临时困难补助'].includes(facet)) {
   if(!knownCollege)clarification='你所在学院是哪一个？'
   else if(!knownYear)clarification='你咨询的是哪个评定年度或学年？'
 }
 if(submitted&&trackingOnly)nextStep='请联系收件的负责人员或办公室，核对收件记录和材料清单；如需补交，再确认具体要求。'
 if(facet==='困难补助'&&!clarification)clarification='你说的是哪一项具体的困难补助项目？'
 const statements=context.sources.filter(s=>s.kind==='student-statement')
 if(statements.length>1&&/不知道|不清楚|无法提供|记不清/.test(statements.at(-1).text||'')) {
   clarification=null
   nextStep='如果暂时无法补充，可以把已有材料和问题交给负责老师，请其帮助确认适用通知和办理渠道。'
 }
 return {facet,text,submitted,hasReceipt,corrected,crossScope,oldPeriod,knownCollege,knownYear,lead,nextStep,clarification}
}
export function renderReplyOpening(value,plan) {
 if(typeof value!=='string'||!value.trim()||value.length>220)return plan.lead
 const text=value.trim()
 if(!/核对|暂时|目前|不能|取决|为准|先.*(?:确认|区分|核实|查看)|可先|建议|官方|当期|区分|分清|尚未确定/.test(text))return plan.lead
 if((text.match(/\d+(?:[./:-]\d+)*/g)||[]).some(n=>!plan.lead.includes(n)))return plan.lead
 if(/保证|一定可以|审批通过|已经批准|符合资格|无需重交|不需重交|不用重交|不必重交|必须重交|不再补材料/.test(text))return plan.lead
 if(plan.facet&&!text.includes(plan.facet)&&!plan.submitted&&!plan.crossScope&&!plan.oldPeriod)return plan.lead
 if((plan.crossScope||plan.oldPeriod||plan.submitted)&&!/核对|确认|不能|不宜|还需|仍需|取决|为准/.test(text))return plan.lead
 if(plan.submitted&&!plan.hasReceipt&&/有凭证|留有凭证|保存.*凭证|有回执/.test(text))return plan.lead
 if(plan.submitted&&!/已.*提交|已.*受理|提交成功|已交/.test(text))return plan.lead
 return text
}
