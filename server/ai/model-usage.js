const active = new WeakMap()
const finiteEnv = (key, fallback, min = 0) => {
  const raw = process.env[key]
  if (raw === undefined || raw.trim() === '') return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n >= min ? n : fallback
}
const rates = usage => {
  const inputRaw = process.env.RAG_GENERATION_INPUT_CNY_PER_MILLION
  const outputRaw = process.env.RAG_GENERATION_OUTPUT_CNY_PER_MILLION
  const input = Number(inputRaw), output = Number(outputRaw)
  if (!usage || !inputRaw?.trim() || !outputRaw?.trim() || !Number.isFinite(input) || input < 0 || !Number.isFinite(output) || output < 0 || !Number.isFinite(Number(usage.prompt_tokens)) || !Number.isFinite(Number(usage.completion_tokens))) return null
  return (Number(usage.prompt_tokens) * input + Number(usage.completion_tokens) * output) / 1e6
}
export async function callTrackedModel({ db, save, generate, prompt, payload, traceId, actorId = 'anonymous' }) {
  const rows = db.aiConsultUsage ||= []
  let pool = active.get(db)
  if (!pool) { pool = { total: 0, actors: new Map() }; active.set(db, pool) }
  const actor = actorId || 'anonymous'
  if (pool.total >= 4 || (pool.actors.get(actor) || 0) >= 1) return { ok: false, reason: 'concurrency-limit' }
  const configuredCalls = finiteEnv('RAG_MAX_GENERATION_CALLS', 400)
  const maxCalls = Number.isSafeInteger(configuredCalls) ? configuredCalls : 400
  const budget = finiteEnv('RAG_BUDGET_CNY', 50)
  const spent = rows.reduce((sum, row) => sum + (Number.isFinite(row.estimatedCostCny) ? row.estimatedCostCny : 0), 0)
  if (maxCalls === 0 || rows.length >= maxCalls || spent >= budget) return { ok: false, reason: 'budget-or-call-limit' }
  pool.total++
  pool.actors.set(actor, (pool.actors.get(actor) || 0) + 1)
  const row = { traceId, purpose: prompt.id, at: new Date().toISOString(), status: 'pending', actorId: actor, estimatedCostCny: null, pricingStatus: 'missing-rates-or-usage' }
  rows.push(row)
  let generationStarted = false
  try {
    save()
    const started = Date.now()
    generationStarted = true
    let result
    try { result = await generate({ prompt, payload, cacheable: false }) }
    catch (error) { result = { ok: false, reason: error?.reason || 'model-unavailable', meta: error?.meta, attempts: error?.attempts } }
    const usage = result?.meta?.usage || null
    const cost = rates(usage)
    Object.assign(row, { status: result?.ok ? 'succeeded' : 'failed', ok: Boolean(result?.ok), attempts: result?.attempts || 0, model: result?.meta?.model || null, usage, latencyMs: Date.now() - started, pricingStatus: cost === null ? 'missing-rates-or-usage' : 'estimated', estimatedCostCny: cost })
    save()
    return result || { ok: false, reason: 'model-unavailable' }
  } catch (error) {
    if (!generationStarted) rows.splice(rows.indexOf(row), 1)
    throw error
  } finally {
    pool.total--
    const count = (pool.actors.get(actor) || 1) - 1
    if (count) pool.actors.set(actor, count); else pool.actors.delete(actor)
  }
}
