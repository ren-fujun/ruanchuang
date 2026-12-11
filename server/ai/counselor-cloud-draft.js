import { guardAnswerText } from './guard.js'

export const CLOUD_DRAFT_PURPOSE = 'counselor-cloud-draft'

// 任务、可发送字段和本地兜底集中定义。供应商永远只收到固定说明与枚举值。
const topics = {
  booking: {
    invite: {
      task: '邀请学生面谈，请学生提供方便的时间。',
      fallback: '同学你好，我想和你约个时间沟通。你可以发两个方便的时段，我们再确认具体安排。',
      check: /方便.{0,6}(?:时间|时段)|(?:时间|时段).{0,6}方便/,
    },
    change: {
      task: '说明需要调整原预约，并请学生提供新的可用时间。双方确认后才能更新预约。',
      fallback: '同学你好，这次预约需要调整，麻烦把你方便的新时段发给我。等双方确认后，再更新预约。',
      check: /改期|改约|(?:调整|更换|更新).{0,8}(?:预约|时间|安排)|新(?:的)?(?:时间|时段)/,
    },
    cancel: {
      task: '请学生确认是否取消这次预约，可询问是否还需要改约。',
      fallback: '同学你好，想确认一下你是否需要取消这次预约。如果想改约，可以告诉我你方便的时间。',
      check: /取消/,
    },
  },
  repair: {
    submit: {
      task: '请学生提供地点和故障现象。已有报修单时在原单补充。',
      fallback: '同学你好，麻烦写明报修地点和故障现象。如果已有报修单，请在原单补充，便于处理人员核对。',
      check: /(?:地点|位置|楼栋).{0,35}(?:故障|现象)|(?:故障|现象).{0,35}(?:地点|位置|楼栋)/,
    },
    followUp: {
      task: '跟进已有报修。请学生核对原单和当前故障状态，不要求重新报修。',
      fallback: '同学你好，麻烦在原报修单说明目前的故障情况。我们先核对原单的处理记录，再确认接下来怎么跟进。',
      check: /原(?:报修)?单|原.{0,5}(?:报修|工单)|现有.{0,5}(?:报修|工单)/,
    },
  },
  leave: {
    submit: {
      task: '提示学生按请假流程填写请假时间和必要说明。结果以正式审批记录为准。',
      fallback: '同学你好，请在请假申请中填写起止时间和必要说明。之后以本人申请记录中的正式审批结果为准。',
      check: /(?:请假|申请).{0,35}(?:时间|日期)|(?:时间|日期).{0,35}(?:请假|申请)/,
    },
    followUp: {
      task: '核对已有请假申请的正式审批状态，不承诺提交、批准或销假。',
      fallback: '同学你好，可以先查看原请假申请里的审批记录。请假是否通过和批准的时段，以正式审批结果为准。',
      check: /审批(?:状态|记录|结果)|审核(?:状态|记录|结果)/,
    },
  },
  receipt: {
    verify: {
      task: '围绕已提交材料核对是否收件及是否缺项。避免再次询问是否提交。',
      fallback: '请凭原提交时间、渠道或回执向接收方确认是否收件、是否有缺项，并保留答复。',
      check: /收件|签收|是否.{0,5}收到|有没有收到/,
    },
  },
}

const pick = (options, value) =>
  typeof value === 'string' && Object.hasOwn(options, value) ? value : null

// 路由和网络出口共用白名单。重建数据，不透传 input 的任务说明、自由文本或附加字段。
export function counselorCloudDraftInput(input) {
  const topic = pick(topics, input?.topic)
  const intent = topic && pick(topics[topic], input?.intent)
  if (!intent) return null
  const known = {}
  if (topic === 'receipt') {
    if (input.known?.submission !== 'reported-submitted') return null
    known.submission = 'reported-submitted'
    known.receipt = ['reported-available', 'reported-unavailable'].includes(input.known.receipt)
      ? input.known.receipt : 'unknown'
  }
  return {
    topic, intent, known, task: topics[topic][intent].task,
    style: ['warm', 'concise', 'detailed'].includes(input.style) ? input.style : 'warm',
  }
}

export function counselorCloudDraftProvider(env = process.env) {
  const apiKey = env.COUNSELOR_CLOUD_API_KEY?.trim()
  if (env.COUNSELOR_CLOUD_DRAFT_ENABLED !== 'true' || !apiKey) return null
  const model = ['deepseek-flash', 'deepseek-v4-pro'].includes(env.COUNSELOR_CLOUD_MODEL)
    ? env.COUNSELOR_CLOUD_MODEL : 'deepseek-flash'
  return { apiKey, model, baseUrl: 'https://api.deepseek.com', cloudDraft: true }
}

export function counselorCloudDraftTemperature(env = process.env) {
  const candidate = env.COUNSELOR_CLOUD_DRAFT_TEMPERATURE?.trim()
  const value = candidate ? Number(candidate) : NaN
  return Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0.1
}

export const counselorCloudDraftPrompt = {
  id: CLOUD_DRAFT_PURPOSE,
  version: '3',
  temperature: 0.1,
  maxTokens: 320,
  build: input => ({
    system: '你替高校辅导员写一段可以发给学生的中文草稿。第一句回应本次任务，接着给一个具体下一步。只根据任务说明与已知状态写。收件草稿的已知提交与回执状态由程序放在正文前，无需复述。receipt 为 reported-available 才可请学生参考回执；为 reported-unavailable 或 unknown 时，直接建议用提交时间、渠道或其他已有记录核对收件和缺项，正文不用提回执。提交、回执、收件、审批各自独立，未知保持未知；不重复询问已给信息。不编造时间、联系人、部门、校规、地址和处理结果，不写操作已完成。只输出 JSON，focus 必须等于输入的 intent，text 为可发送正文。',
    user: JSON.stringify(input),
  }),
}

function explicitDraft(facts) {
  const text = facts.text
  if (/(?:不要|不用|不必|别)(?:再|帮我|给我)?[写拟起草]{1,2}.{0,8}(?:回复|文案|消息|草稿|话术)/.test(text)) return false
  if (/(?:发给|写给|致).{0,8}(?:接收方|办公室|后勤|维修师傅|老师|导师)/.test(text)) return false
  // 仅使用本轮明确的写作动作。同一会话上一轮的写作目的不能授权本轮走云端。
  return /(?:写|起草|拟)(?:一[条段份句封]|个)?[^。！？；\n]{0,24}(?:回复|话术|文案|消息|草稿|通知)|(?:起草|润色)(?:这[条段]|一下)?(?:回复|话术|文案|消息|草稿)|怎么回复.{0,8}(?:学生|同学)|(?:怎么|如何).{0,8}(?:说明|告知).{0,8}(?:改期|改约)/.test(text)
}

export function cloudDraftScenario({ route, facts, mode, style }) {
  if (route.fixed || facts.policyTopic || facts.conflicts.length || mode !== 'reply' || !explicitDraft(facts)) return null
  const text = facts.text
  if (/心理咨询|伤害|医疗|诊断|病史|家庭情况|家庭暴力|经济困难|资助|侮辱|骚扰|学校规定|资格|条款|历史记录/.test(text)) return null
  const routeId = route.id
  if (routeId === 'booking' || (routeId === 'general' && /面谈/.test(text))) {
    const intent = /取消/.test(text) ? 'cancel' : /改期|改约|换.{0,5}时间/.test(text) ? 'change' :
      /邀请|邀约|约.{0,7}(?:面谈|见面|聊聊|沟通)/.test(text) ? 'invite' : null
    return intent ? counselorCloudDraftInput({ topic: 'booking', intent, style }) : null
  }
  if (routeId === 'service') {
    const intent = /原(?:报修)?单|进度|状态|跟进|核实/.test(text) ? 'followUp' :
      /提交报修|发起报修|申请报修|提醒.{0,12}报修/.test(text) ? 'submit' : null
    return intent ? counselorCloudDraftInput({ topic: 'repair', intent, style }) : null
  }
  if (['general', 'decision', 'policy'].includes(routeId) && /请假|销假/.test(text)) {
    const intent = /进度|状态|审批结果/.test(text) ? 'followUp' :
      /提交请假|填写请假|发起请假|申请请假|提醒.{0,12}请假/.test(text) ? 'submit' : null
    return intent ? counselorCloudDraftInput({ topic: 'leave', intent, style }) : null
  }
  if (['receipt', 'channel'].includes(routeId) && facts.focus === 'receipt' &&
    facts.ledger.submitted?.status === 'reported' && facts.ledger.submitted.value === true &&
    facts.ledger.received?.status !== 'reported') {
    const receipt = facts.ledger.receipt
    return counselorCloudDraftInput({ topic: 'receipt', intent: 'verify', style, known: {
      submission: 'reported-submitted',
      receipt: receipt?.status === 'reported'
        ? receipt.value === true ? 'reported-available' : 'reported-unavailable'
        : 'unknown',
    } })
  }
  return null
}

function preserveDraftFacts(text, input) {
  if (input.topic !== 'receipt') return text
  const receiptNote = {
    'reported-available': '，已有回执',
    'reported-unavailable': '，目前没有回执',
    unknown: '',
  }[input.known.receipt]
  return '同学你好，按你提供的信息，材料已提交' + receiptNote + '。' +
    text.replace(/^同学[，,\s]*你好[，,。！：:\s]*/, '')
}

export function counselorCloudDraftFallback(input) {
  if (input.topic === 'receipt' && input.known.receipt !== 'reported-available') {
    return preserveDraftFacts('请凭原提交时间、渠道或其他已有记录向接收方确认是否收件、是否缺项，并保留答复。', input)
  }
  return preserveDraftFacts(topics[input.topic][input.intent].fallback, input)
}

export function checkedCloudDraft(data, input) {
  const text = typeof data?.text === 'string' ? data.text.trim() : ''
  if (data?.focus !== input.intent || text.length < 12 || text.length > 360) return null
  if (!topics[input.topic][input.intent].check.test(text)) return null
  // 命中主题词也可能回答另一件事。禁止把已提交重新写成待提交或要求再次确认。
  if (input.topic === 'receipt' && /是否.{0,4}(?:提交|递交)|有没有.{0,4}(?:提交|递交)|如果.{0,5}(?:已经|还没|未).{0,3}提交|请.{0,5}(?:重新|再次)提交/.test(text)) return null
  if (input.topic === 'receipt' && input.known.receipt !== 'reported-available' && /回执|签收凭证/.test(text)) return null
  const assertions = text.replace(/(?:是否|尚未|没有|还没)已?(?:经)?(?:收到|签收|批准|通过|取消|核实|确认)/g, '')
  if (/已(?:经|为你|给你|帮你)?(?:确认|收到|签收|获批|通过|派单|维修完成|批准|提交成功|核实|帮你|办结|预约|取消|改期|改约|转办|登记|报修成功)|https?:\/\/|规定要求|根据校规/i.test(assertions)) return null
  if (!guardAnswerText({ answer: text, maxLength: 360, allowPublicContacts: false }).ok) return null
  // 事实句直接由服务端保留，避免润色漏掉提交和回执状态。
  return preserveDraftFacts(text, input)
}
