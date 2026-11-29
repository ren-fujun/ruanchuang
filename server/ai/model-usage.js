const active = new WeakMap()
const finiteEnv = (key, fallback, min = 0) => {
  const raw = process.env[key]
  if (raw === undefined || raw.trim() === '') return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n >= min ? n : fallback
}
const rates = (usage, model) => {
  if (!model || process.env.RAG_GENERATION_PRICE_MODEL !== model || !process.env.RAG_GENERATION_PRICE_SOURCE?.trim()) return null
  const inputRaw = process.env.RAG_GENERATION_INPUT_CNY_PER_MILLION
  const outputRaw = process.env.RAG_GENERATION_OUTPUT_CNY_PER_MILLION
  const input = Number(inputRaw), output = Number(outputRaw)
  if (!usage || !inputRaw?.trim() || !outputRaw?.trim() || !Number.isFinite(input) || input < 0 || !Number.isFinite(output) || output < 0 || !Number.isFinite(Number(usage.prompt_tokens)) || !Number.isFinite(Number(usage.completion_tokens))) return null
  const cached = usage.prompt_cache_hit_tokens || 0
  const cachedRaw = process.env.RAG_GENERATION_CACHED_INPUT_CNY_PER_MILLION
  if (cached && (!cachedRaw?.trim() || !Number.isFinite(Number(cachedRaw)) || Number(cachedRaw) < 0)) return null
  return ((Number(usage.prompt_tokens) - cached) * input + cached * Number(cachedRaw || 0) + Number(usage.completion_tokens) * output) / 1e6
}
const safeUsage = usage => {
  if (!usage || !Number.isSafeInteger(usage.prompt_tokens) || usage.prompt_tokens < 0 || !Number.isSafeInteger(usage.completion_tokens) || usage.completion_tokens < 0) return null
  const cached = usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens
  if (cached !== undefined && (!Number.isSafeInteger(cached) || cached < 0 || cached > usage.prompt_tokens)) return null
  return { prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens, ...(cached === undefined ? {} : { prompt_cache_hit_tokens: cached }) }
}
export async function callTrackedModel({ db, save, generate, prompt, payload, traceId, actorId = 'anonymous', callOptions = {} }) {
  const rows = db.aiConsultUsage ||= []
  let pool = active.get(db)
  if (!pool) { pool = { total: 0, actors: new Map() }; active.set(db, pool) }
  const actor = actorId || 'anonymous'
  const reject = reason => { rows.push({ traceId, purpose: prompt.id, actorId: actor, at: new Date().toISOString(), status: 'rejected', reason, attempts: 0, actualAttempts: 0, usage: null, estimatedCostCny: 0, pricingStatus: 'not-called' }); save(); return { ok: false, reason } }
  if (pool.total >= 4 || (pool.actors.get(actor) || 0) >= 1) return reject('concurrency-limit')
  const configuredCalls = finiteEnv('RAG_MAX_GENERATION_CALLS', 400)
  const maxCalls = Number.isSafeInteger(configuredCalls) ? configuredCalls : 400
  const budget = finiteEnv('RAG_BUDGET_CNY', 50)
  const spent = rows.reduce((sum, row) => sum + (Number.isFinite(row.estimatedCostCny) ? row.estimatedCostCny : 0), 0)
  if (maxCalls === 0 || rows.filter(row => row.status !== 'rejected').length >= maxCalls || spent >= budget) return reject('budget-or-call-limit')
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
    try { result = await generate({ ...callOptions, prompt, payload, cacheable: callOptions.cacheable ?? false }) }
    catch (error) { result = { ok: false, reason: error?.reason || 'model-unavailable', meta: error?.meta, attempts: error?.attempts } }
    const accounting = result?.meta?.accounting
    const attemptRecords = Array.isArray(accounting?.attempts) ? accounting.attempts.map(a => ({ number: a.number, dispatched: a.dispatched === true, status: a.status, model: typeof a.model === 'string' ? a.model : null, usage: safeUsage(a.usage), reason: a.reason || null })) : null
    const dispatched = attemptRecords?.filter(a => a.dispatched)
    const complete = !!dispatched && dispatched.every(a => a.usage)
    const usage = complete && dispatched.length ? dispatched.reduce((sum, a) => ({ prompt_tokens: sum.prompt_tokens + a.usage.prompt_tokens, completion_tokens: sum.completion_tokens + a.usage.completion_tokens, prompt_cache_hit_tokens: sum.prompt_cache_hit_tokens + (a.usage.prompt_cache_hit_tokens || 0) }), { prompt_tokens: 0, completion_tokens: 0, prompt_cache_hit_tokens: 0 }) : null
    const costs = dispatched?.map(a => rates(a.usage, a.model))
    const cost = complete && !dispatched.length ? 0 : complete && costs.every(c => c !== null) ? costs.reduce((a,b) => a+b, 0) : null
    Object.assign(row, { status: result?.ok ? 'succeeded' : 'failed', ok: Boolean(result?.ok), reason: result?.reason || null, attempts: result?.attempts ?? null, actualAttempts: dispatched?.length ?? null, cached: result?.cached === true,
      attemptRecords, usageComplete: complete, model: result?.meta?.model || null, usage, lastResponseUsage: safeUsage(result?.meta?.usage), latencyMs: Date.now() - started,
      pricingStatus: cost === null ? 'missing-rates-or-usage' : 'estimated', pricingReason: cost === null ? 'incomplete-attempt-usage-or-model-specific-pricing' : null, estimatedCostCny: cost,
      priceSource: cost !== null && dispatched?.length ? process.env.RAG_GENERATION_PRICE_SOURCE : null, priceModel: cost !== null && dispatched?.length ? process.env.RAG_GENERATION_PRICE_MODEL : null })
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

// A cognition request may schedule risk and knowledge in parallel; serialize its
// model operations without changing the rule/guard branches or serializing users.
export function createTrackedCaller({ db, save, actorId, traceId, generate }) {
  let queue = Promise.resolve()
  return options => {
    const run = queue.then(() => callTrackedModel({ db, save, actorId, traceId, generate, prompt: options.prompt, payload: options.payload, callOptions: { cacheable: true, ...options } }))
    queue = run.catch(() => {})
    return run
  }
}
