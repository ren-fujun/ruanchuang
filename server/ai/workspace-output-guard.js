const hidden = /(?:不声称|代拟话术时|只写JSON|写作指令|回应核心问题|直接回应问题|不要输出标题|通常\s*\d+至\d+字|只输出JSON|answerPlan\.(?:intent|core|next)|建议供老师核对、修改)/i
const negativeStatus = /(?:尚未|还未|未|没|请核对是否|能否确认).{0,10}(?:安排|排上|接单|更新|修改)/
const statusAssertion = /(?:正在(?:处理|办理|维修)|(?:我们|我方)会尽快(?:解决|处理)|排好(?:了|啦)|排定了|已(?:经)?(?:接单|安排|排上|处理|解决|更正|修改|更新|撤回)|(?:名单|记录|事项)已更新|已经有其他同学被安排)/

const sentenceSplit = text => text.split(/(?<=[。！？\n])/).map(s => s.trim()).filter(Boolean)
const recordedTicket = ticket => ticket?.status === 'processing'

function ticketFact(ticket, question) {
  if (!recordedTicket(ticket)) return ''
  if (/网络|故障|处理/.test(question)) return '当前工单记录显示，该事项正在处理中。'
  return ''
}

function appointmentFact(appointments, question) {
  if (!Array.isArray(appointments) || !/预约|空档|排班/.test(question)) return ''
  const confirmed = appointments.filter(a => a.status === 'scheduled')
  if (!confirmed.length) return ''
  return '该诉求有已排定的关联预约，请核对对应记录中的时间。'
}

export function guardWorkspaceOutput(result, question = '', { ticket, appointments } = {}) {
  if (result?.engine === 'worklist' || !result || typeof result.text !== 'string') return result
  const original = result.text
  const lines = sentenceSplit(original)
  const safe = lines.filter(line => !hidden.test(line) && !line.split(/[，,；;]/).some(clause => statusAssertion.test(clause) && !negativeStatus.test(clause)))
  const changed = safe.length !== lines.length
  if (!changed) return result
  const facts = [ticketFact(ticket, question), appointmentFact(appointments, question)].filter(Boolean)
  const useful = safe.filter(s => !/^(?:您好|你好|请耐心等待|如有其他问题|欢迎咨询)/.test(s))
  const unknown = /预约|空档|排班/.test(question) ? '目前无法确认这位学生的预约是否排定。请核对本人的预约记录，再反馈可用时段。' : '目前还不能确认相关处理状态。请核对对应事项的正式记录，再向学生说明已确认的情况。'
  const text = [...facts, ...useful].join('\n') || unknown
  return { ...result, text, engine: 'source-fallback', reason: 'workspace-output-guard', claims: [], memoryUsage: { selected: [] }, methodContribution: { used: false, sourceCaseIds: [] }, composition: { body: 'server-output-guard' } }
}
