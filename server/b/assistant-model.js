import { chatJson, llmEnabled } from '../ai/llmClient.js'
import { PROMPTS } from '../ai/prompts.js'
import { procedureGuidance } from '../campus-guidance.js'
import { isNetworkConsultation, productGuidance } from './policy.js'

const repairTopics = new Set(['leak', 'repair'])
const campusTopics = new Set([...repairTopics, 'hours'])
const stages = new Set(['new', 'waiting', 'unresolved', 'unknown'])

function candidateTopics(question, priorTopic) {
  const candidates = []
  if (/漏水|渗水|滴水|滴答|往下滴|跑水/.test(question)) candidates.push('leak')
  if (/设施|热水器|空调|水龙头|水管|门锁|洗手池|维修|报修/.test(question)) candidates.push('repair')
  if (/宿舍|寝室/.test(question) && /作息|晚归|几点|关门|熄灯/.test(question)) candidates.push('hours')
  if (/辅导员|导员|老师/.test(question) && /空档|有空|见一面|当面聊|接待时间/.test(question)) candidates.push('appointment')
  if (/向(?:学校|学院).{0,10}反映|跟(?:学校|学院).{0,10}反映/.test(question)) candidates.push('request')
  if (!candidates.length && repairTopics.has(priorTopic) && /师傅|修完|又滴|又坏|又漏/.test(question)) {
    candidates.push(priorTopic)
  }
  return candidates
}

export async function assistantModelGuidance(text, priorTopic, ruleGuidance, user, modelCall = chatJson) {
  if (process.env.ASSISTANT_LLM_ENABLED !== 'true' || !llmEnabled()) return null
  if (ruleGuidance && !campusTopics.has(ruleGuidance.topic)) return null
  if (ruleGuidance?.next?.path === '/student/repairs' || isNetworkConsultation(text)) return null

  // Keep other conversation turns and all account data on the server.
  const question = text.normalize('NFKC')
  if (question.length > 500 ||
      /姓名|我叫|学号|身份证|电话|手机号|联系方式|邮箱|微信|住址|单号|密码|https?:\/\//i.test(question) ||
      /(?:没|尚未|并未)(?:提交|报修|报过修)/.test(question)) return null

  const candidates = ruleGuidance ? [ruleGuidance.topic] : candidateTopics(question, priorTopic)
  if (!candidates.length) return null

  const response = await modelCall({
    prompt: PROMPTS.assistantIntent,
    payload: {
      question: question
        .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[邮箱]')
        .replace(/\+?\d(?:[\d\s-]*\d)?/g, '[数字]'),
      priorTopic: campusTopics.has(priorTopic) ? priorTopic : null,
      ruleTopic: ruleGuidance?.topic || null,
      allowedTopics: candidates,
    },
    cacheable: false,
  })
  if (!response.ok) return null

  const { topic, stage } = response.data
  if (Object.keys(response.data).length !== 2 || !candidates.includes(topic) || !stages.has(stage)) return null
  if (repairTopics.has(topic)) return stage === 'unknown' ? null : procedureGuidance(topic, stage)
  if (stage !== 'unknown') return null
  return topic === 'hours' ? procedureGuidance(topic, stage) : productGuidance(topic, user)
}
