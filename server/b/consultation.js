// Conversation history stays intact for audit; only retrieval focus is reset.
export function consultationFocus(turns) {
  let focused = []
  for (const text of turns) {
    const correction = text.match(/不是[^，,；;]+[，,；;]\s*(?:而)?是(.+)/)
    const switchTopic = text.match(/(?:改问|换个话题[，,:：]?|算了[，,]\s*问)(.+)/)
    if (correction) focused = [correction[1]]
    else if (switchTopic) focused = [switchTopic[1]]
    else focused.push(text)
  }
  return focused.join('；')
}
export function requestsHuman(text) {
  return !/(不要|不想|不用|不需要).{0,3}(转人工|找人工|转辅导员)/.test(text) &&
    /(找人工|转人工|转(?:给)?辅导员|联系(?:一下)?辅导员)/.test(text)
}
export function immediateDanger(text) {
  return text.split(/[。！？；\n]/).some(part => {
    const match=part.match(/(?:插座|插排|电线).{0,8}?(?:冒火花|火花|起火|着火|冒烟)|浓烟|呼吸困难/)
    if (!match) return false
    const before=part.slice(Math.max(0,match.index-5),match.index)
    return !/(没有|并无|不是|未见)\s*$/.test(before) && !/(没有|并无|不是|未见)\s*(?:冒火花|火花|起火|着火|冒烟)/.test(match[0])
  })
}

// Only guide the next question; do not infer eligibility, deadlines, or an official decision.
export function specificClarification(text) {
  if (/挂科|不及格|延毕/.test(text)) return '关于挂科或毕业进度，需要结合培养方案和教务记录核实。你想了解重修安排，还是毕业条件？'
  if (/室友|舍友/.test(text) && /吵|调宿|换宿/.test(text)) return '你希望协调宿舍作息或申请调宿，可以先联系辅导员或宿管说明情况。是否已经尝试过沟通？'
  if (/助学金|奖学金/.test(text) && /保证|一定|能不能/.test(text)) return '能否获得资助需要按学校当年通知和审核结果确定，无法保证。你想了解申请条件还是材料？'
  if (/心理咨询/.test(text) && /预约|链接/.test(text)) return '当前无法核实心理咨询的预约链接，请通过学校心理健康教育中心官方渠道或辅导员确认。'
  if (/图书馆/.test(text) && /几点|关门|开放时间/.test(text)) return '图书馆开放时间可能因校区和日期变化，请查看图书馆官方通知；你想查询哪个校区和日期？'
  if (/学籍/.test(text) && /特殊|没有|不知道/.test(text)) return '现有资料不足以确认这一学籍情况，请联系本科生院或辅导员核实。你希望确认哪一项学籍事项？'
  return null
}