import { ruleAppointmentAdvice } from '../b/appointment-advice.js'
import crypto from 'node:crypto'

const clean = (v, max = 300) => typeof v === 'string' ? v.trim().slice(0, max) : ''
// Only verbatim student statements enter the structured factual record.
export function consultationContext(session, text, parsed = {}) {
  const round = session.turns.length + 1
  const identify = f => ({ ...f, id: f.id || crypto.createHash('sha256').update(`${f.sourceTurn}:${f.text}`).digest('hex').slice(0, 16) })
  const oldFacts = (session.context?.facts || []).map(identify)
  const switchTopic = /改问|换问|换个问题|换一个问题|我想换到|不问.{0,20}了|不是.{0,15}(?:就业|综测)[，,。；;]?是/.test(text) || parsed.updateMode === 'switch' && /换|不问|改|不是.{0,30}(就业|综测)/.test(text)
  const explicitReplacement = /^改成(?:学业面谈|签字|综测|就业)/.test(text)
  const correction = /更正|说错|刚才.{0,8}错了|不是.+(?:而是|[，,]是)|并非.+而是/.test(text)
  const negated = text.match(/(?:不是|并非)([^，,。；;]{1,35})(?:[，,。；;]|而是|是)/)?.[1]
  const replace = correction && Array.isArray(parsed.replaceFactIds) ? parsed.replaceFactIds.filter(id => oldFacts.some(f => f.id === id)) : []
  const removed = switchTopic || explicitReplacement ? oldFacts : oldFacts.filter(f => replace.includes(f.id) || negated && f.text.includes(negated))
  const retired = [...new Set([...(session.context?.retiredFactIds || []), ...removed.map(f => f.id)])].slice(-64)
  const retiredStatements = [...(session.context?.retiredStatements || []), ...removed.map(f => ({ text: f.text, sourceTurn: f.sourceTurn }))].slice(-64)
  const previous = oldFacts.filter(f => !removed.some(r => r.id === f.id))
  const activeSinceTurn = switchTopic || removed.length && !previous.length ? round : (session.context?.activeSinceTurn || 1)
  const statements = session.turns.map((t, i) => ({ turn: i + 1, text: t.text })).concat({ turn: round, text })
  const facts = (Array.isArray(parsed.facts) ? parsed.facts : []).slice(0, 8).flatMap(f => {
    const quote = clean(f?.quote), sourceTurn = Number(f?.sourceTurn)
    if (!quote || !Number.isInteger(sourceTurn) || sourceTurn < activeSinceTurn || !statements.find(s => s.turn === sourceTurn)?.text.includes(quote)) return []
    const fact = identify({ text: quote, sourceTurn })
    if (retired.includes(fact.id) || retiredStatements.some(f => f.sourceTurn === sourceTurn && (f.text.includes(quote) || quote.includes(f.text)))) return []
    return [fact]
  })
  const merged = [...previous, ...facts, identify({ text: text.trim(), sourceTurn: round })]
  return { topic: clean(parsed.topic, 100) || text.slice(0, 100),
    facts: merged.filter((f, i) => merged.findIndex(x => x.text === f.text && x.sourceTurn === f.sourceTurn) === i).slice(-8),
    goal: typeof parsed.goal === 'string' && text.includes(parsed.goal) ? clean(parsed.goal) : switchTopic ? '' : session.context?.goal || '',
    pendingInformation: ['办理对象', '希望解决的问题', '事项类型'].filter(label => Array.isArray(parsed.pendingInformation) && parsed.pendingInformation.includes(label)),
    retiredFactIds: retired, retiredStatements, updatedTurn: round, activeSinceTurn, corrected: removed.length > 0, updateMode: switchTopic ? 'switch' : removed.length ? 'correct' : 'supplement' }
}

export function contextSummary(context) {
  return context.facts.filter((f, i, all) => !all.some((other, j) => j !== i && other.sourceTurn === f.sourceTurn && other.text.length > f.text.length && other.text.includes(f.text))).map(f => f.text).join('；').slice(-2000)
}

export function contextAdvice(context) {
  return ruleAppointmentAdvice(context.facts.map(f => f.text).join('；'))
}
