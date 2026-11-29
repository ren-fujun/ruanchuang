import { chatJson, llmEnabled } from './ai/llmClient.js'
import { PROMPTS } from './ai/prompts.js'

const MAX_QUESTIONS = 40
const MAX_EVIDENCE = 320
const uncertainEvidence = /(?:暂定|待定|尚未确定|另行通知|届时通知|以.{1,20}为准)/
const questionSign = /[？?]$/

const topics = [
  {
    question: '什么时候截止？',
    asks: /^(?:请问)?(?:什么(?:时间|时候)截止|几点截止|哪天截止|截止到什么(?:时候|时间)|截止时间(?:是)?(?:什么时候|几点|哪天)?)$/,
    source: /截止|截至|最迟/,
  },
  {
    question: '报名什么时候截止？',
    asks: /^(?:请问)?(?:报名(?:什么时候|什么时间|几点|哪天)截止|报名截止(?:时间)?(?:是)?(?:什么时候|几点|哪天)|最晚什么时候报名)$/,
    source: /报名.{0,10}(?:截止|截至|最迟)|(?:截止|截至|最迟).{0,18}报名/,
  },
  { question: '具体时间是什么时候？', asks: /^(?:请问)?(?:(?:这次|活动|会议|讲座|通知)?(?:什么时候|什么时间|几点|哪天)(?:开始|举行|进行)?|(?:开始|举办|活动|会议)时间(?:是)?(?:什么时候|几点|哪天)?)$/, source: /(?:(?:开始|活动|举办|会议|安排|举行)时间|(?:时间|日期)[：:]|(?:将|定)于.{1,40}(?:举行|举办|召开|开始))/ },
  { question: '在哪里办理或参加？', asks: /^(?:请问)?(?:地点(?:是)?(?:哪里|哪儿)?|在哪(?:里|儿)?(?:办理|参加|集合)?|去(?:哪里|哪儿)(?:办理|参加|集合)?|哪里集合)$/, source: /(?:地点[：:]|地点(?:为|在)|地址[：:]|集合地点|在.{1,36}(?:报告厅|会议室|教室|体育馆|学生活动中心).{0,8}(?:举行|开始|举办|集合))/ },
  { question: '哪些同学符合条件？', asks: /^(?:请问)?(?:谁|哪些同学|什么人|哪些人)(?:可以|需要|必须)?(?:报名|参加)$|^(?:报名|参加)(?:对象|资格|条件)(?:是什么|有哪些)?$/, source: /参加对象|报名对象|适用对象|面向|仅限|报名条件|参加条件/ },
  { question: '如何报名或办理？', asks: /^(?:请问)?(?:(?:怎么|怎样|如何)(?:报名|办理|提交)|报名(?:入口|方式)(?:在哪|是什么)?|去(?:哪里|哪儿)报名)$/, source: /报名方式|报名入口|(?:扫码|扫描|登录|填写|通过|前往|打开|点击|发送).{0,80}(?:报名|登记|填报|提交|预约)/ },
  { question: '需要准备哪些材料？', asks: /^(?:请问)?(?:(?:需要|要)?(?:带|携带|准备|提交)(?:什么|哪些)(?:材料|证件|东西)?|需要(?:什么|哪些)材料)$/, source: /所需材料|材料要求|请(?:携带|准备|提交)|需(?:携带|准备|提交)/ },
  { question: '错过时限还能补交或补报吗？', asks: /^(?:请问)?(?:(?:可以|能|还能|能不能)?(?:补交|补报|补报名)(?:吗)?|(?:逾期|错过(?:了)?|来不及)(?:怎么|如何|怎)办)$/, source: /补交|补报|逾期|过期.{0,12}(?:受理|处理)/ },
  { question: '无法参加时怎么处理？', asks: /^(?:请问)?(?:(?:不能|无法|没法|去不了|不去)(?:参加|到场|参会)?(?:怎么|如何|怎)办|(?:怎么|怎样|如何)请假|(?:可以|能不能)请假(?:吗)?)$/, source: /请假|缺席|无法(?:参加|到场|参会)|不能(?:参加|到场|参会)/ },
  { question: '有疑问应联系谁？', asks: /^(?:请问)?(?:(?:有问题|有疑问)?(?:联系|咨询|找)谁|联系人(?:是)?谁|联系方式(?:是什么|在哪)?)$/, source: /联系人|联系方式|联系(?:人|电话|邮箱)|咨询(?:电话|邮箱|群)|如有疑问.{0,12}(?:联系|咨询)/ },
]

const personDetails = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)|(?:学号|身份证号?)\s*[：:]?\s*[\dXx]{6,}|(?:姓名|我叫)\s*[：:]\s*[\p{Script=Han}·]{2,6}/giu

const normalizeQuestion = (text) => text.normalize('NFKC').replace(/[\s?？。！!]+$/g, '').trim()

function readQuestions(raw) {
  const questions = new Map()
  for (const line of raw.split(/\r\n?|\n/)) {
    const question = line.trim().replace(/^(?:[-*•]|\d+[.、)）])\s*/, '').trim()
    if (!question) continue
    const masked = question.replace(personDetails, '[已省略]')
    const key = normalizeQuestion(masked)
    if (key && !questions.has(key)) questions.set(key, masked)
  }
  return [...questions.values()].map((text, index) => ({ id: index + 1, text }))
}

function sourceSentences(notice) {
  return (notice.match(/[^\r\n。！？]+(?:[。！？]+|(?=[\r\n]|$))/g) || []).map(sentence => sentence.trim())
}

function itemFor(question, evidence = '', needsReview = false) {
  const review = needsReview || !evidence || uncertainEvidence.test(evidence)
  const answer = evidence
    ? `通知原文：\u201c${evidence}\u201d${review ? '。具体情况还需核实，请以补充说明为准。' : ''}`
    : '这条通知没有写清，具体情况还需核实，请以补充说明为准。'
  return { question, answer, evidence, needsReview: review }
}

function ruleItems(sentences, questions) {
  const evidenceFor = (topic) => {
    const matches = sentences.filter(sentence => topic.source.test(sentence))
    return matches.length === 1 && matches[0].length <= MAX_EVIDENCE ? matches[0] : ''
  }
  if (!questions.length) {
    const anticipated = topics.slice(1).map(topic => itemFor(topic.question, evidenceFor(topic)))
      .filter(item => item.evidence).slice(0, 6)
    return anticipated.length ? anticipated : [itemFor('这条通知有哪些需要补充说明的地方？')]
  }
  const groups = new Map()
  for (const { text } of questions) {
    const topic = topics.find(candidate => candidate.asks.test(normalizeQuestion(text)))
    const group = topic?.question ?? text
    if (!groups.has(group)) groups.set(group, itemFor(group, topic ? evidenceFor(topic) : ''))
  }
  return [...groups.values()]
}

function modelItems(data, notice, sentences, questions) {
  if (!Array.isArray(data?.items) || !data.items.length || data.items.length > (questions.length || 6)) return null
  const assigned = new Set()
  const items = []
  for (const row of data.items) {
    if (typeof row?.question !== 'string' || typeof row.evidence !== 'string' ||
        typeof row.needsReview !== 'boolean' || !Array.isArray(row.questionIds)) return null
    const question = row.question.trim().replace(personDetails, '[已省略]')
    if (!question || question.length > 100 || /[\r\n]/.test(question) || !questionSign.test(question)) return null
    if (Boolean(row.questionIds.length) !== Boolean(questions.length)) return null
    for (const id of row.questionIds) {
      if (!Number.isInteger(id) || id < 1 || id > questions.length || assigned.has(id)) return null
      assigned.add(id)
    }
    const quote = row.evidence.trim()
    const exact = quote.length >= 4 && quote.length <= MAX_EVIDENCE && notice.includes(quote)
    const sentence = exact ? sentences.find(part => part.includes(quote)) : ''
    const evidence = exact && (!sentence || sentence.length <= MAX_EVIDENCE) ? sentence || quote : ''
    items.push(itemFor(question, evidence, row.needsReview))
  }
  return assigned.size === questions.length ? items : null
}

function draftFor(items) {
  const entries = items.map((item, index) => `${index + 1}. ${item.question}\n${item.answer}`)
  return ['同学们好，关于这条通知，常见问题统一说明如下。', ...entries].join('\n\n')
}

export function mountNoticeFaq(app, { requireAuth, requireRole, asyncRoute }) {
  app.post('/api/counselor/notice-faq', requireAuth, requireRole('counselor'), asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const { notice: rawNotice, questions: rawQuestions = '' } = req.body || {}
    const notice = typeof rawNotice === 'string' ? rawNotice.trim() : ''
    if (notice.length < 10 || notice.length > 6000) {
      return res.status(400).json({ message: '请输入 10 至 6000 字的通知原文。' })
    }
    if (typeof rawQuestions !== 'string' || rawQuestions.length > 4000) {
      return res.status(400).json({ message: '学生提问最多 4000 字，请每行填写一个问题。' })
    }
    const questions = readQuestions(rawQuestions)
    if (questions.length > MAX_QUESTIONS) {
      return res.status(400).json({ message: `一次最多整理 ${MAX_QUESTIONS} 条不同的问题。` })
    }

    const sentences = sourceSentences(notice)
    let model = null
    const noticeHasDetails = notice.replace(personDetails, '[已省略]') !== notice
    if (llmEnabled() && !noticeHasDetails) {
      const result = await chatJson({
        prompt: PROMPTS.noticeFaq,
        payload: { notice, questions },
        cacheable: false,
      })
      if (result.ok) model = modelItems(result.data, notice, sentences, questions)
    }
    const items = model || ruleItems(sentences, questions)
    return res.json({ engine: model ? 'deepseek+rules' : 'local-rules', items, reply: draftFor(items) })
  }))
}
