import { campusProcedure, isCampusFollowUp } from '../campus-guidance.js'

export const isNetworkConsultation = (text) =>
  /校园网|网络|wifi|ｗｉｆｉ|认证|断网|掉线/i.test(text) && !/漏水|渗水|爆管/.test(text)

// Product entry points are stable. School-specific requirements belong in reviewed knowledge.
export function productGuidance(topic, user, stage = null) {
  if (topic === 'leave') return {
    topic, stage,
    answer: user.educationLevel === 'undergraduate' ? '本科生请假由系统关联的辅导员审批，如有多位可选审批人请按页面选择，请到“我的请假”提交。AI不能替老师批假。' :
      user.educationLevel === 'postgraduate' ? '研究生请假由系统关联的班导师审批，如有多位可选审批人请按页面选择，请到“我的请假”提交。学业导师不自动具有班导师审批权限，AI不能批假。' :
      '请先联系管理员配置本科生或研究生身份及审批人关系，再到“我的请假”申请。AI不能批假。',
    next: { label: '前往我的请假', path: '/student/leaves' },
  }
  if (topic === 'academic') return {
    topic, stage,
    answer: '关联导师和辅导员自行协商行动安排，由被指定人确认，不固定由哪一种身份承担联系或面谈；正式学业结果由教务核实。AI不能替双方决定职责。',
    next: null,
  }
  if (topic === 'appointment') return {
    topic, stage,
    answer: '打开“我的预约”，在周课表里选择辅导员已开放的时段，填写预约事项后提交。预约成功后可在预约记录里核对时间。没有可约时段时，可联系辅导员确认是否有其他时间。',
    next: { label: '前往我的预约', path: '/student/appointments' },
  }
  if (topic === 'request') return stage === 'waiting' ? {
    topic, stage,
    answer: '到学生端“我的诉求”打开原事项，查看办理进度和已有反馈。需要补充情况时，可以从原事项提交补充材料。',
    next: { label: '查看我的诉求', path: '/student/tickets' },
  } : {
    topic, stage,
    answer: '打开“发起诉求”，写清发生了什么、希望得到什么帮助。核对后自行提交，后续可在“我的诉求”查看办理进度。',
    next: { label: '前往发起诉求', path: '/student/new' },
  }
  return null
}

export function workflowGuidance(text, user, priorTopic, priorStage) {
  const campus = campusProcedure(text, priorTopic, priorStage)
  if (campus?.topic === 'hygiene') return campus
  const query = text.normalize('NFKC')
  if (/请假|批假/.test(query)) return productGuidance('leave', user)
  if (/学业预警|谁.{0,8}(?:联系我|面谈)|导师.*职责|辅导员.*职责/.test(query)) return productGuidance('academic', user)
  if (/预约.{0,8}(?:辅导员|老师|面谈|约谈)|约谈预约|(?:辅导员|老师|面谈|约谈).{0,12}(?:怎么约|如何约|空闲时段|预约时段)/.test(query) ||
      (priorTopic === 'academic' && /^(?:那|我)?(?:该)?(?:怎么|如何)(?:约|预约)[呢?。！!\s]*$/.test(query))) {
    return productGuidance('appointment', user)
  }
  if (isNetworkConsultation(query)) return null
  if (/诉求|(?:向学校|向学院)反映(?:问题|情况)/.test(query) && !/报修|维修/.test(query)) {
    const stage = /进度|查|查看|处理结果|办理结果|状态|有没有回复|已提交|提交了/.test(query) ? 'waiting' : null
    return productGuidance('request', user, stage)
  }
  return campus || (isCampusFollowUp(query) ? productGuidance(priorTopic, user, priorStage) : null)
}
