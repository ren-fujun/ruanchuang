const reviewTitles = new Map([
  ['assigned:辅导员审核通过', 'passed'],
  ['review:审核通过', 'passed'],
  ['review:审核驳回', 'rejected'],
  ['review:审核未通过', 'rejected'],
])

export function formalTicketState(ticket) {
  let review = 'unknown'
  let reviewRef = null
  let receiptRef = null
  for (const event of ticket?.timeline || []) {
    if (!event.id || !event.actor || !Number.isFinite(Date.parse(event.at))) continue
    const decision = reviewTitles.get(event.type + ':' + event.title)
    if (decision) {
      review = decision
      reviewRef = event.id
    }
    if (event.type === 'receipt' && ['已签收', '材料签收'].includes(event.title)) receiptRef = event.id
  }
  return { review, reviewRef, receiptRef }
}

// A recorded ticket dispatch is evidence about this ticket only.
export function protectWorkspaceResult(result, state, question) {
  if (result.engine === 'worklist') return result
  const ticketQuestion = /(?:本|这)(?:张|个|条)?(?:工单|诉求).{0,12}审核/.test(question)
  const explicitStatus = /审批成功|是否获批|听.{0,12}获批|审核结果|审核状态|是否.{0,3}(?:获批|通过审核)|审核.{0,4}(?:通过|驳回)|批了没/.test(question)
  const unsupported = /(?:审核|审批)(?:已经|已|没有|未|没|不)?(?:通过|获批|驳回)|(?:已被|已获|已经)(?:批准|驳回)|审核失败/.test(result.text)
  const receipt = /(?:^|[。！？，\s])已收到.{0,8}(?:申请|材料)|(?:材料|对方|老师|部门|接收方)(?:已经|现已|已)(?:完成)?(?:签收|收件|收到)|已取得签收确认/.test(result.text)
  if (!ticketQuestion && !explicitStatus && !unsupported && !receipt) return result
  const review = ticketQuestion ? state.review : 'unknown'
  const lines = []
  if (explicitStatus || ticketQuestion || unsupported) {
    if (/收到|收件|签收/.test(question)) lines.push('接收材料只能说明收件情况，审核结论还需查正式记录。')
    lines.push(review === 'passed' ? '记录显示，本次工单审核通过。' : review === 'rejected' ? '记录显示，本次工单审核被驳回。' : '当前记录中没有审核结果。')
  }
  if (receipt && !explicitStatus && !ticketQuestion && !unsupported && !/收件|提交|签收|回执|收到/.test(question)) return { ...result, engine:'source-fallback', reason:'unsupported-receipt', text:'当前提供的信息不足以确认。请核对本次适用的正式通知，再确认具体要求。',claims:[],memoryUsage:{selected:[]},composition:{body:'server-grounded-sentences'},methodContribution:{used:false,sourceCaseIds:[]} }
  if (receipt) lines.push(state.receiptRef && ticketQuestion ? '本次工单有正式签收记录。' : '签收情况仍需向接收方核实。')
  lines.push('可先核对本次提交凭证及对应办理记录，再向学生反馈。')
  return { ...result, engine:'source-fallback', reason:'formal-state-check', text:lines.join('\n\n'), claims:[],
    composition:{body:'server-grounded-sentences'}, methodContribution:{used:false,sourceCaseIds:[]},
    memoryUsage:{provided:result.memory?.items?.length || 0,selected:[]},
    formalState:ticketQuestion ? state : formalTicketState(null) }
}
