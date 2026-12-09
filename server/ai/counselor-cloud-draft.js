import { guardAnswerText } from './guard.js'

export const CLOUD_DRAFT_PURPOSE = 'counselor-cloud-draft'

const topics = {
  booking: {
    invite: '起草预约邀请。请学生提供方便的时间，并可先说明最希望讨论的问题。',
    change: '起草改期沟通。请学生提供新的可用时间，并在双方确认后更新预约。',
    cancel: '起草取消预约的沟通。请学生确认是否取消这次预约，以及是否需要改约。',
  },
  repair: {
    submit: '建议记录发生地点与故障现象。有原报修单时，优先在原报修单补充。',
    followUp: '建议核对原报修单及最新处理状态。区分待分配、处理中和学生确认。',
  },
  leave: {
    submit: '提醒按请假入口填写时间和必要说明。提交后以流程显示的正式结果为准。',
    followUp: '建议核对本次请假申请的状态和审批记录。提交和审批通过是不同阶段。',
  },
  receipt: {
    submitted: '学生表示已经提交。只建议核对接收情况和缺项，避免重复询问是否提交。',
    notSubmitted: '学生表示尚未提交。先核对当期提交要求和入口，再准备提交并保留凭证。',
    unknown: '当前提交情况未知。先核对是否已经提交，再查看接收记录。',
  },
}

const pick = (options, value, fallback) =>
  typeof value === 'string' && Object.hasOwn(options, value) ? value : fallback

// This request is reconstructed from fixed text at the transport boundary.
export function counselorCloudDraftInput(input) {
  const topic = pick(topics, input?.topic)
  if (!topic) return null
  const intent = pick(topics[topic], input?.intent)
  if (!intent) return null
  return {
    topic,
    intent,
    task: topics[topic][intent],
    format: input.format === 'steps' ? 'steps' : 'reply',
    style: ['warm', 'concise', 'detailed'].includes(input.style) ? input.style : 'warm',
  }
}

export function counselorCloudDraftProvider(env = process.env) {
  const apiKey = env.COUNSELOR_CLOUD_API_KEY?.trim()
  if (env.COUNSELOR_CLOUD_DRAFT_ENABLED !== 'true' || !apiKey) return null
  const model = ['deepseek-flash', 'deepseek-v4-pro'].includes(env.COUNSELOR_CLOUD_MODEL)
    ? env.COUNSELOR_CLOUD_MODEL
    : 'deepseek-flash'
  return { apiKey, model, baseUrl: 'https://api.deepseek.com', cloudDraft: true }
}

export const counselorCloudDraftPrompt = {
  id: CLOUD_DRAFT_PURPOSE,
  version: '1',
  temperature: 0.3,
  maxTokens: 320,
  build: input => ({
    system: '你帮高校辅导员写业务沟通草稿。只按任务说明写，步骤模式写简明的核对步骤，回复模式直接写给学生。用自然、清楚的中文，原则上 60 至 160 字。不得自行添加校规、日期、时长、受理地址、联系人、办理结果或已执行的操作。不要提及输入字段名称。只输出 JSON，例如 {"text":"同学你好，想和你约个方便的时间沟通，请把你方便的时间发给我。"}。',
    user: JSON.stringify(input),
  }),
}

export function cloudDraftScenario({ route, facts, mode, style }) {
  if (route.fixed || facts.policyTopic || facts.conflicts.length || !['reply', 'steps'].includes(mode)) return null
  const text = facts.text
  if (/心理咨询|伤害|医疗|诊断|病史|家庭情况|家庭暴力|经济困难|资助|侮辱|骚扰|学校规定|资格|条款|历史记录/.test(text)) return null
  let topic
  let intent
  if (route.id === 'booking') {
    topic = 'booking'
    intent = /取消/.test(text) ? 'cancel' : /改期|改约|换.{0,5}时间/.test(text) ? 'change' : 'invite'
  } else if (route.id === 'service') {
    topic = 'repair'
    intent = /进度|状态|处理结果|原单|跟进|核实/.test(text) ? 'followUp' : 'submit'
  } else if (['general', 'decision'].includes(route.id) && /请假|销假/.test(text)) {
    topic = 'leave'
    intent = /进度|状态|审批结果|通过了|批了/.test(text) ? 'followUp' : 'submit'
  } else if (route.id === 'receipt') {
    topic = 'receipt'
    const submitted = facts.ledger.submitted
    intent = submitted?.status === 'reported' && typeof submitted.value === 'boolean'
      ? submitted.value ? 'submitted' : 'notSubmitted'
      : 'unknown'
  }
  return counselorCloudDraftInput({ topic, intent, format: mode, style })
}

export function checkedCloudDraft(data) {
  const text = typeof data?.text === 'string' ? data.text.trim() : ''
  if (text.length < 12 || text.length > 360) return null
  if (/已(?:经|为你|给你|帮你)?(?:确认|收到|签收|获批|通过|派单|维修完成|批准|提交成功|核实|帮你|办结|预约|取消|改期|改约|转办|登记|报修成功)|https?:\/\/|规定要求|根据校规/i.test(text)) return null
  return guardAnswerText({ answer: text, maxLength: 360, allowPublicContacts: false }).ok ? text : null
}
