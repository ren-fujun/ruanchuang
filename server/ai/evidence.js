import { guardAnswerText } from './guard.js'

function originalSpan(excerpt, quote) {
  if (typeof quote !== 'string' || quote.trim().length < 4 || quote.length > 650) return null
  // PDF soft line breaks must not invalidate otherwise verbatim evidence.
  const needle = quote.replace(/\s/g, ''), positions = [], chars = []
  for (let i = 0; i < excerpt.length; i++) if (!/\s/.test(excerpt[i])) { chars.push(excerpt[i]); positions.push(i) }
  const at = chars.join('').indexOf(needle)
  return needle.length >= 4 && at >= 0 ? excerpt.slice(positions[at], positions[at + needle.length - 1] + 1) : null
}

export function supportedClaims(data, evidence) {
  const known = new Map(evidence.map(c => [c.id, c]))
  const claims = Array.isArray(data?.claims) ? data.claims.slice(0, 6) : []
  const accepted = [], rejected = []
  for (const claim of claims) {
    const ids = claim?.citationIds
    const support = Array.isArray(claim?.support) ? claim.support.map(s => ({ citationId: s?.citationId, quote: known.has(s?.citationId) ? originalSpan(known.get(s.citationId).excerpt, s?.quote) : null })) : null
    const valid = typeof claim?.text === 'string' && claim.text.trim() && claim.text.length <= 500 &&
      Array.isArray(ids) && ids.length > 0 && ids.length <= 6 && ids.every(id => known.has(id)) &&
      Array.isArray(support) && support.length <= 6 && ids.every(id => support.some(s => s?.citationId === id && typeof s.quote === 'string' && s.quote.trim().length >= 4 && s.quote.length <= 650 && known.get(id).excerpt.includes(s.quote))) &&
      support.every(s => ids.includes(s?.citationId) && typeof s.quote === 'string' && s.quote.trim().length >= 4 && s.quote.length <= 650 && known.get(s.citationId)?.excerpt.includes(s.quote)) &&
      guardAnswerText({ answer: claim.text, sources: ids.map(id => known.get(id).excerpt), maxLength: 500, allowPublicContacts: false }).ok
    if (valid) accepted.push({ text: claim.text.trim(), kind: ['step', 'material'].includes(claim.kind) ? claim.kind : 'explanation', citationIds: [...new Set(ids)], support: support.map(s => ({ citationId: s.citationId, quote: s.quote })) })
    else rejected.push('missing-or-invalid-evidence-support')
  }
  return { claims: accepted, rejected, status: !accepted.length ? 'insufficient' : rejected.length || data?.insufficient !== false ? 'partial' : 'supported' }
}
