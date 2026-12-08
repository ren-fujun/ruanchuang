// A response objective, not a school policy source. Derived solely from current facts.
export function answerPlan(facts,mode='reply'){
 const p=facts.plan,t=facts.text;let core=p.lead,next=p.nextStep,intent='policy-or-process';
 if(p.submitted&&(facts.focus==='receipt'||/收件|收到|收齐|收没收到/.test(t))){intent='receipt';core='按你的描述，材料已经交出；目前要核实的是对方是否收到、材料是否齐全，不能把提交当作审核完成。';next='向当时接收材料的人员说明提交时间、方式和材料名称，请其核对收件记录及是否缺项，并保留回复或收件凭证。'}
 else if((p.submitted||p.hasReceipt)&&(facts.focus==='approval-status'||/审核.{0,6}(?:完成|通过)|受理.{0,8}(?:通过|完成)/.test(t))){intent='approval-status';core=p.submitted?'材料已提交或已受理，并不等于审核已经完成；当前还不能据此判断通过。':'你提到保留了回执；请先核对记载的是提交、受理还是审核结果，不能仅凭有回执判断审批通过。';next=p.hasReceipt?'核对已有回执写的是提交、受理还是审核结果，再向接收人员确认当前环节及是否需要补充材料。':'没有收件凭证时，先向当时接收材料的人员核对是否收到、当前处于什么环节，以及是否还需补充材料；取得答复后留存记录。'}
 else if(p.submitted&&(facts.focus==='paper-copy'||/纸质/.test(t))){intent='paper-copy';core='按你的描述，材料已经提交，但现有信息还不能确认是否另需纸质版，不宜仅因不确定就重复交。';next=p.hasReceipt?'先对照当期通知与已有回执是否写明纸质版要求；没有明确说明时，请接收材料的人员确认是否需要另交、交到哪里及何时提交。':'先核对当期通知是否写明纸质版要求；如果没有回执或通知未写清，请接收材料的人员确认是否需要另交、交到哪里及何时提交。'}
 else if(p.facet==='学生证'){intent='missing-material-list';core='目前没有可核对的学生证补办通知，不能可靠列出材料清单。';next='先找到当前负责学生证事务的办理渠道，核对补办入口、材料清单和办理时间；拿到要求后再准备，避免按网上零散说法反复补材料。'}
 else if(p.facet==='在读证明'){intent='missing-entry';core='目前没有可核对的官方开具说明，不能确定在读证明的具体入口或负责部门。';next='可以在学校官方办事渠道检索“在读证明”；找不到时，请辅导员协助确认负责人员，同时说明证明用途以及需要电子版还是盖章纸质版。'}
 if(/资格|符合.{0,8}(?:条件|要求)/.test(t)){intent='eligibility-unknown';core='现有信息不足以确认本次申请资格，不能只凭一项认定是否完成就直接判断能否申请。';next='核对具体项目、评定年度和适用对象，查看当期条件如何规定；认定仍在办理时，请负责人员确认能否先受理以及后续补充方式，不自行断定必须先办完。'}
 if(/多少钱|金额|额度/.test(t)){intent='amount-unknown';core='没有具体项目和当期标准，目前无法确定你能获得的金额。';next='先明确奖助项目名称、年度及档次，再核对对应通知中的金额；没有依据时不按其他项目或往年数字估算本次结果。'}
 if(/截止|期限|什么时候/.test(t)&&!p.oldPeriod){intent='deadline-unknown';core='目前没有可核对的当期安排，不能可靠给出本次办理截止时间。';next='先确认具体项目、年度和适用学院，再核对当期通知的提交窗口；暂时找不到时，请接收材料的人员确认，不据往年日期判断已截止。'}
 if(p.crossScope){intent='cross-scope';core=p.lead;next='先核对文件的发布单位、适用对象和评定年度；找不到适用于本人的文件时，请负责老师确认是否沿用同一要求，不直接照搬另一学院标准。'}
 if(p.oldPeriod){intent='policy-date';core=p.lead;next='把旧通知的年度、发布日期与所问办理窗口区分开；核对本年度是否有新通知或明确沿用说明，未确认前不据旧日期判断已截止。'}
 if(facts.unresolved?.length){next='暂时无法补充的信息先保留为待核实；把现有材料和当前问题交给负责老师，说明需要其协助确认的具体事项，不再反复要求你提供同一信息。'}
 if((['receipt','receipt-and-paper','paper-copy','approval-status'].includes(facts.focus)||intent==='policy-or-process')&&facts.ledger.submitted?.status==='reported'&&facts.ledger.submitted.value===false){intent='before-submission';core=(p.corrected?'按最新更正，':'按你的描述，')+'材料尚未提交，目前还不能核对是否收件。';next='先核对适用要求、接收方式和材料是否齐全，实际提交后再确认收件'+(p.corrected?'；不再沿用先前已提交的说法。':'。')}
 if(facts.focus==='receipt-and-paper'&&p.submitted){intent='receipt-and-paper';core='这次需要分开确认两件事：对方是否收到材料，以及是否另需纸质版。';next=(facts.ledger.receipt?.status==='reported'&&facts.ledger.receipt.value===false?'你提到没有回执，':'')+'先请接收人员核对收件及缺项，再对照当期通知确认纸质版要求；已提交不等于免交纸质版，也不代表必须重交。'}
 if(mode==='reply'&&facts.task==='next-step'&&intent==='receipt'){core='下一步先联系当时接收材料的人员，核对是否收到、是否缺项。';next='联系时说明提交时间、方式和材料名称；如果对方暂时无法确认，再约定一个可回复的时间，并留存答复记录。'}
 if(mode==='reply'&&facts.task==='next-step'&&intent==='before-submission'){core='下一步先确认本次材料要求和接收方式，再准备提交。';next='把尚不明确的材料项目列出来，请负责人员确认；实际提交后再核对收件，不按先前已交的说法追查。'}
 if(mode==='reply'&&facts.task==='message-draft'&&intent==='receipt'){core='老师您好，我此前提交了相关材料，想请您帮忙确认是否已经收到、是否有缺项需要补充。';next='如果便于核对，我可以补充提交时间、方式和材料名称。谢谢老师。'}
 if(mode==='reply'&&facts.task==='message-draft'&&intent==='paper-copy'){core='老师您好，我已经提交了相关材料，想确认是否还需要另交纸质版。';next='如果需要，烦请告知接收方式和提交时间；我会按本次要求准备，谢谢老师。'}
 if(mode==='reply'&&facts.task==='message-draft'&&intent==='before-submission'){core='老师您好，我的材料还没有提交，想请您帮忙确认本次提交要求和接收方式。';next='我会先核对材料是否齐全，再按要求提交，谢谢老师。'}
 if(mode==='reply'&&facts.task==='message-draft'&&!['receipt','paper-copy','before-submission'].includes(intent)){core='老师您好，我想咨询'+(p.facet||'这项事务')+'，想请您帮忙确认适用的通知和办理要求。';next='烦请告知目前可核对的办理渠道及需要准备的信息，谢谢老师。'}
 if(mode==='reply'&&facts.task==='message-draft'&&facts.focus==='receipt'&&facts.ledger.submitted?.value!==false&&!p.submitted&&intent==='policy-or-process'){core='老师您好，我想请您帮忙核对材料的收件情况，确认是否已收到、是否有缺项需要补充。';next='我可以提供材料名称和提交情况，便于核对，谢谢老师。'}
 if(mode==='reply'&&facts.task==='message-draft'&&intent==='receipt-and-paper'){core='老师您好，我此前提交了相关材料，想请您帮忙确认是否收到，以及是否还需要另交纸质版。';next='如果需要补充或另交，烦请告知具体要求，谢谢老师。'}
 if(mode==='reply'&&facts.task==='message-short'){
  core=intent==='before-submission'?'老师您好，我的材料还未提交，想确认本次提交要求和接收方式。':intent==='receipt-and-paper'?'老师您好，想确认已交材料是否收到、是否还需纸质版。':intent==='receipt'?'老师您好，想确认我提交的材料是否收到、是否需补充。':intent==='paper-copy'?'老师您好，想确认已交材料是否还需要纸质版。':'老师您好，想请您告知'+(p.facet||'这项事务')+'的适用要求和办理渠道。';next='谢谢老师。'
 }
 if(mode==='reply'&&facts.task==='short-answer'){next='可先按这一步核对，有新信息后再继续处理。'}
 if(mode==='reply'&&facts.task==='checklist'){
  core='可以按下面几项核对：';
  next=intent==='receipt'?'1. 说明材料名称、提交时间和方式。\n2. 请接收人员确认是否收到、是否缺项。\n3. 留存答复或收件凭证。':intent==='receipt-and-paper'?'1. 确认已交材料是否收到、是否缺项。\n2. 核对当期通知的纸质版要求。\n3. 向接收人员确认是否另交纸质版及接收方式。':intent==='paper-copy'?'1. 核对当期通知是否要求纸质版。\n2. 如有回执，一并核对其说明。\n3. 请接收人员确认是否另交及接收方式。':intent==='before-submission'?'1. 核对适用通知和本次材料要求。\n2. 确认接收方式，检查材料是否齐全。\n3. 提交后再核对收件并留存记录。':'1. 明确当前事项与已经知道的信息。\n2. 核对适用通知、办理范围和负责渠道。\n3. 列出尚待确认的问题，保留负责人员答复。'
 }
 if(/挂科|(?:期末|补考|课程|考试).{0,10}未通过/.test(t)&&/跟进|帮扶|复习|导师|谈话/.test(t)&&!facts.conflicts?.length){intent='academic-followup';core='建议把这次学业跟进分成事实核对、导师协商和执行回访；未通过一门课不等于已经作出学业预警或其他认定。';next='1. 核对课程正式成绩、学生已采取的措施和当前困难，区分学生陈述与教务记录。\n2. 与学生、关联导师商量薄弱章节、可投入时间和具体复习任务；已约好的谈话沿用现有安排，不重复预约。\n3. 明确谁提供学习指导、谁跟进执行，以及双方认可的下一次核对时间。\n4. 回访时记录任务完成情况和障碍，必要时调整安排；补考日期、资格与正式结果以教务信息为准。\n以上是待老师核对的建议，不代表已执行，也不保证考试通过。'}
 if(facts.conflicts?.length){intent='conflict';core=p.lead;next='先核实前后不同的陈述，以最新确认的信息为准；未澄清前不判断资格、提交状态或办理结果。';if(['message-draft','message-short'].includes(facts.task)){core='老师您好，我有一项信息还需要核实，想请您帮忙确认本次应以哪项记录为准。';next='谢谢老师。'}if(facts.task==='checklist'){core='先核实以下差异：';next='1. 列出前后不同的陈述或记录。\n2. 请负责人员确认哪项信息适用于本次事项。\n3. 核实前不下资格、提交状态或办理结果结论。'}}
 return {intent,core,next,mode,task:facts.task||'answer',known:facts.known,missing:mode==='reply'?facts.missing:[],policyBoundary:'以上为核对建议，不是学校政策、既定入口或已执行动作。'}
}
