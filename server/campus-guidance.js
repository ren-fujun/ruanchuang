export const HYGIENE_CHANNEL = '请在学校官网或校园服务大厅查询后勤保障处公布的餐饮投诉渠道，也可直接找食堂值班经理。写明校区、食堂楼层、档口、时间和具体问题，可附照片。此类投诉不进入辅导员督办队列。'

export function isHygieneOutsideQueue(text, location = '') {
  const content = `${text || ''} ${location || ''}`
  if (/自杀|自残|轻生|不想活|跳楼|威胁我|殴打|着火|起火|电线冒火|触电|漏电|煤气泄漏|燃气泄漏/.test(content)) return false
  return /食堂|餐厅|档口|餐饮|饭菜|食品|后勤卫生|公区卫生|公共区域/.test(content) &&
    /卫生|不干净|清洁|保洁|生熟混|异物|虫子|变质|发霉|中毒|腹泻|呕吐|垃圾桶/.test(content)
}

const repairNext = { label: '前往报修填写页', path: '/student/repairs/new' }
const progressNext = { label: '查看报修进度', path: '/student/repairs' }
const repairIssueKeywords = ['空调不制冷', '空调坏了', '热水器坏了', '门锁坏了', '灯不亮', '下水堵塞']

export const campusProcedures = {
  leak: {
    id: 'kb-dorm-leak', title: '宿舍漏水和渗水处理', category: '宿舍生活', departmentId: 'logistics',
    keywords: ['宿舍漏水', '寝室漏水', '漏水', '渗水', '跑水', '水龙头', '水管破裂', '水管破了', '水管裂了', '天花板滴水', '爆管', '墙渗水'],
    steps: ['远离积水附近的插座和电器，移走安全范围内的物品。漏水持续扩大时，立即找本楼宿管值班室。',
      '打开学生端「报修」，选「水电」，填写楼栋、房间、漏水位置和开始时间，提交给后勤。',
      '在「报修进度」查看接单；长时间没有进展时，可带单号联系宿管值班室询问。实际响应以回执和学校通知为准。'],
    next: repairNext,
  },
  repair: {
    id: 'kb-dorm', title: '宿舍和校园设施报修流程', category: '宿舍生活', departmentId: 'logistics',
    keywords: ['报修', '维修', '维修进度', ...repairIssueKeywords],
    steps: ['学生端进入「报修」，选故障类型，写清楼栋、房间、故障现象和发生时间。',
      '提交后由后勤处理，在「报修进度」查看受理状态。长时间没有进展时，可带单号向楼栋值班室询问。',
      '维修结果回填后可确认；现场仍有问题时，原单可提出一次异议。'],
    next: repairNext,
  },
  hours: {
    id: 'kb-dorm-hours', title: '查询宿舍作息与晚归规定', category: '宿舍生活', departmentId: 'dorm',
    keywords: ['作息时间', '宿舍几点关门', '晚归', '熄灯', '寝室作息', '宿舍作息', '门禁时间', '宿舍门禁', '寝室门禁', '几点熄灯'],
    steps: ['查所在楼栋门口的宿舍管理公告，或学校宿管中心的官方通知，核对校区、楼栋和适用日期。',
      '公告没写清或即将晚归时，直接问本楼宿管值班室，确认门禁时间与登记办法。系统目前没有核实过各楼栋的统一时间。'],
    next: { label: '预约辅导员', path: '/student/appointments' },
  },
}

const followUp = /^(?:那|这个|那这个|然后|现在)?(?:呢|怎么办|咋办|怎么处理|怎么联系|找谁|去哪(?:里)?(?:办)?|(?:需要|还要)?多久)[？?。！!\s]*$/
export const isCampusFollowUp = (text) => text.length <= 40 && followUp.test(text.trim())

const repairSymptoms = /空调.{0,8}(?:不凉|不冷|不制热|已(?:经)?修过|修好了)/
const beforeSubmit = /(?:还没|尚未|没有|没)(?:提交|报修|报过修)|还没报过|如何报修|怎么报修/
const unresolved = /补救无效|修完.{0,24}(?:没解决|又|仍然|还是)|(?:修过|维修过|来过).{0,24}(?:还是不行|没效果|没用|没解决|又滴|又漏|仍然|还在漏)|还在漏|还漏|没效果|不管用|还是不行|没解决/
const waiting = /已(?:经)?报修|报修了|报过修|没人接单|没接单|无人接单|维修进度|报修进度|(?:报修|提交)后.{0,18}(?:没回复|没有回复|没人来|未处理|没有处理|在等)|等了很久/

export function procedureGuidance(topic, stage) {
  if (!Object.hasOwn(campusProcedures, topic)) return null
  if (topic !== 'hours' && stage === 'waiting') {
    return {
      topic, stage,
      answer: '如果已提交报修，打开「报修进度」查看受理状态。长时间没有进展时，可带单号联系楼栋宿管值班室询问；漏水持续扩大时立即联系值班室。实际响应以回执和学校通知为准。',
      next: progressNext,
    }
  }
  if (topic !== 'hours' && stage === 'unresolved') {
    return {
      topic, stage,
      answer: '先打开「报修进度」查看原单。\n1. 还没报过：从报修页提交，写明故障及现场变化。\n2. 已报但无人接单：可带单号联系楼栋宿管值班室询问；漏水持续扩大时立即联系值班室。\n3. 后勤已回填结果但问题仍在：打开原单，选择「提出一次异议」，补充未解决的位置与现状。无需重复报单。',
      next: progressNext,
    }
  }
  const { steps, next } = campusProcedures[topic]
  return { topic, stage: topic === 'hours' ? null : 'new', answer: steps.map((step, index) => `${index + 1}. ${step}`).join('\n'), next }
}

export function campusProcedure(text, priorTopic, priorStage) {
  if (isHygieneOutsideQueue(text)) {
    return { topic: 'hygiene', answer: HYGIENE_CHANNEL + ' 如已出现明显不适，请及时联系校医院或就医。', next: null }
  }
  const knownTopics = ['leak', 'hours', 'repair']
  const explicit = knownTopics.find(topic => campusProcedures[topic].keywords.some(word => text.includes(word)))
  const repairIssue = repairSymptoms.test(text) || repairIssueKeywords.some(word => text.includes(word))
  const stage = beforeSubmit.test(text) ? 'new' : unresolved.test(text) ? 'unresolved' : waiting.test(text) ? 'waiting' : null
  const short = isCampusFollowUp(text)
  const repairContext = ['leak', 'repair'].includes(priorTopic)
  const genericRepairFollowUp = explicit === 'repair' && repairContext && !repairIssue
  const topic = (genericRepairFollowUp && stage ? priorTopic : explicit) ||
    (repairIssue ? 'repair' : null) ||
    (short && [...knownTopics, 'hygiene'].includes(priorTopic) ? priorTopic : null) ||
    (stage && repairContext ? priorTopic : null)
  if (topic === 'hygiene') return { topic, answer: HYGIENE_CHANNEL, next: null }
  if (['leak', 'repair'].includes(topic) && /多久|多长时间|什么时候|几点|今天.*(?:修好|修完)|(?:能|会|肯定|保证).{0,6}(?:修好|修完)/.test(text)) {
    return { topic, stage: stage || 'waiting', answer: '目前无法确认具体上门或修复时间，也不能保证今天修好。如果已经提交报修，可到「报修进度」查看受理情况；需要了解安排时，可联系楼栋值班室或受理人员。紧急危险请先远离现场并立即联系现场应急人员。', next: progressNext }
  }
  const inheritedStage = short && topic === priorTopic ? priorStage : null
  return topic ? procedureGuidance(topic, stage || inheritedStage || 'new') : null
}
