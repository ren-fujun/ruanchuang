// 状态比较由服务端直接回答。下列话术只解释流程语义，不推断个案的正式结果。
const booking = /预约|约谈|排班|同一空档/
const repair = /报修|维修|工单|派单/
const receipt = /材料|回执|收件|签收|接收方/
const asksImplication = /算|等于|代表|意味|说明|一定|证明|能否|是否|可以说|能告诉|要告诉/

const rules = [
  {
    matches: text => booking.test(text) && /同一空档|候补|没排上|未排上/.test(text),
    answer: '先核对预约列表中的本人记录。未排上的同学需要等待候补或选择其他开放时段。只有收到正式排定结果后，才按对应时间到场。',
  },
  {
    matches: text => booking.test(text) && /约谈.{0,10}结束|已见面/.test(text) && /结案|办结|问题.{0,10}处理/.test(text),
    answer: '面谈结束只说明沟通环节已经完成。原事项是否办结要看处理记录和结案条件。问题仍在处理时，应说明接下来要核对什么。',
  },
  {
    matches: text => booking.test(text) && asksImplication.test(text) &&
      /申请|提交|占位/.test(text) && /同意|通过|排定|排上|确定|确认|到场/.test(text),
    answer: '提交预约申请只表示已提出预约。是否排定要看本人的预约结果和确认时间。请打开原预约记录，核对结果后再按确认时间到场。',
  },
  {
    matches: text => booking.test(text) && /签字|盖章/.test(text) && /时长|几分钟|多久/.test(text),
    answer: '先问学生方便的时段，再确认签字或盖章前是否还要核对材料。按实际需求填写预计时长，具体见面时间以预约确认记录为准。',
  },
  {
    matches: text => booking.test(text) && /地点|教室|在哪里见|在哪见/.test(text) && /忘记|如何|怎样|怎么|核对/.test(text),
    answer: '先查本人的预约确认记录，核对时间、地点和沟通方式。记录未写明地点时，请向预约联系人确认具体位置，再告知学生前往哪里。',
  },
  {
    matches: text => repair.test(text) && /待分配|待接单/.test(text) && /在路上|出发|上门|已接单|派工/.test(text),
    answer: '待分配表示还需要安排经办人。请先查看原报修单的接单及上门记录，核实后再反馈，无需让学生重复报修。',
  },
  {
    matches: text => (repair.test(text) || /门锁|门禁|更换/.test(text)) &&
      /(?:仍|还)(?:在)?(?:漏水|打不开|断电|没修好)|(?:反馈|反映).{0,8}(?:没修好|未修好)/.test(text),
    answer: '按学生反馈，故障仍未消除。请在原单补充当前现象并联系处理方复核。若页面要求学生确认结果，可选择问题仍存在。',
  },
  {
    matches: text => /报修|维修单|维修员|维修师傅/.test(text) && /私人.{0,5}(?:微信|号码|电话)|维修员.{0,5}微信/.test(text),
    answer: '可以先在原报修单查看处理进度或补充问题。若需要沟通，使用原单或后勤公布的正式联系渠道，核对是否需要学生配合上门。',
  },
  {
    matches: text => /回执|提交成功|显示已提交|流水号|文件名|上传记录/.test(text) &&
      /收.?到|收件|签收|拿到/.test(text) && (asksImplication.test(text) || /怎样知道|怎么确认|能写/.test(text)),
    answer: '回执、编号或页面记录只能说明它明确记载的环节。办公室是否收件仍需核对。请凭原提交时间、渠道或凭证向接收方确认是否收到及是否有缺项。',
  },
  {
    matches: text => /投递|快递|收发室|代交|帮我交|转交/.test(text) && /收.?到|收件|签收|再交/.test(text),
    answer: '代交或投递记录只能用来追查交接。请保留原凭证，向代交人或中转点核对转交记录，再向最终接收方确认有没有收到。确有缺项或未收到时，再按核实结果补交。',
  },
  {
    matches: text => /材料|申请|扫描件/.test(text) && /补交|退回|缺.{0,3}(?:页|项)/.test(text) &&
      /重新提交|再交|确认什么|核对什么/.test(text),
    answer: '查看原申请的退回说明，核对具体缺哪一页或哪一项、通过哪个入口补齐。补齐后查看原申请是否还需要点重新提交。提示不明确时，请原经办人确认后再操作。',
  },
  {
    matches: text => /回执|提交凭证/.test(text) && /更新|更正|改.{0,4}记录/.test(text) && /后来|出示|原先|先说/.test(text),
    answer: '先核对回执对应的事项、批次、时间和记录的环节。保留原陈述与后续凭证，核实后补记更正原因。提交凭证不能直接用于修改收件或审核结果。',
  },
  {
    matches: text => receipt.test(text) &&
      /只.{0,8}(?:确认|看|核对|问|查).{0,18}(?:收件|收到|收没收到|收齐)|确认.{0,12}(?:进入.{0,8}收件箱|有没有收到)/.test(text),
    answer: '本次先核对收件。请向原接收方说明提交时间、渠道和材料名称，确认是否收到及是否缺项，并保留答复。',
  },
  {
    matches: text => /请假|销假/.test(text) && /申请|提交|受理/.test(text) &&
      asksImplication.test(text) && /审批|批准|通过|同意/.test(text),
    answer: '提交请假申请只表示已发起流程。请核对本人申请中的正式审批结果和批准时段，再按已确认的安排执行。',
  },
]

export function counselorStatusAnswer(facts) {
  if (facts.conflicts.length || facts.policyTopic || facts.focus === 'receipt-and-paper') return null
  const rule = rules.find(entry => entry.matches(facts.text))
  if (!rule) return null
  // 若本轮已有明确的收件反馈，保留为陈述来源，不用通用话术覆盖已有信息。
  if (receipt.test(facts.text) && facts.focus === 'receipt') {
    const { received, submitted } = facts.ledger
    if (received?.status === 'reported') {
      if (received.value === true) return '按已有反馈，接收方已确认收件。请保留回复，下一步核对材料是否齐全以及后续查询方式。签收与审批结果要分别确认。'
      if (received.value === false) return '按已有反馈，接收方暂未收到材料。请凭原提交记录复核接收渠道和时间，确认需要补交后再按原渠道补交。'
    }
    if (submitted?.status === 'reported' && submitted.value === false) {
      return '按当前说明，材料尚未提交。请先核对本次提交要求和接收渠道，提交后再确认收件。'
    }
  }
  return rule.answer
}
