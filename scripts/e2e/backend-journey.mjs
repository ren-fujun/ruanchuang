import { hashPassword } from '../../server/trial-auth.js'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, writeFile, readFile, mkdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { seedData } from '../../server/seed.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
const live = process.argv.includes('--live')
if (live) { try { process.loadEnvFile(path.join(root, '.env')) } catch {} }
if (live && (!process.env.DEEPSEEK_API_KEY || !process.env.EMBEDDING_API_KEY)) throw Error('Live mode requires local generation and embedding configuration; never pass keys as arguments.')
const outIndex = process.argv.indexOf('--out')
if (outIndex >= 0 && !process.argv[outIndex + 1]) throw Error('--out requires a file path')
const output = path.resolve(root, outIndex < 0 ? `.tmp/backend-journey/${live ? 'live' : 'offline'}-${Date.now()}.json` : process.argv[outIndex + 1])
const directory = await mkdtemp(path.join(os.tmpdir(), 'zhixing-journey-')), file = path.join(directory, 'store.json')
let child, base, checks = 0
const report = { schema: 1, mode: live ? 'real-model-and-vector-live-smoke' : 'real-http-no-external-model', syntheticAccounts: true, frontend: 'not-run', steps: [], quality: { humanAnswerReview: 'pending', accuracy: null }, billing: { actualCostCny: null, couponDeduction: 'not-verified' } }
async function request(step, url, token, body, method = 'POST', expected = 200) {
  const started = performance.now()
  const response = await fetch(base + url, { method: body === undefined ? 'GET' : method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(45000) })
  const data = await response.json()
  report.steps.push({ step, method: body === undefined ? 'GET' : method, status: response.status, latencyMs: Math.round(performance.now() - started) })
  assert.equal(response.status, expected, `${step}: unexpected HTTP ${response.status}`)
  checks++; return data
}
try {
  const db = seedData()
  db.users.push(
    { id: 'journey-student', role: 'student', name: '虚构试点学生', account: 'journey-student', password: 'isolated-test-password', school: '中南大学', college: '计算机学院', grade: '2023', counselorIds: ['journey-counselor'] },
    { id: 'journey-counselor', role: 'counselor', name: '虚构试点辅导员', account: 'journey-counselor', password: 'isolated-test-password', school: '中南大学', college: '计算机学院', studentIds: ['journey-student'] })
  await writeFile(file, JSON.stringify(db, (key, value) => key === "users" && Array.isArray(value) ? value.map(({password, ...user}) => password ? {...user, passwordHash: hashPassword(password.length < 10 ? "Zhixing-demo-2026!" : password)} : user) : value))
  const reservation = createServer(); reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening')
  const port = reservation.address().port; await new Promise(resolve => reservation.close(resolve)); base = `http://127.0.0.1:${port}/api`
  const env = { ...process.env, PORT: String(port), TRIAL_MODE: 'false', B_DEMO: 'false', ZHIHUI_DATA_FILE: file, LLM_MAX_RETRIES: '0', RAG_MAX_GENERATION_CALLS: '10' }
  if (!live) Object.assign(env, { DEEPSEEK_API_KEY: '', EMBEDDING_API_KEY: '', RAG_DATA_DIR: path.join(directory, 'empty-rag') })
  child = spawn(process.execPath, ['server/index.js'], { cwd: root, env, windowsHide: true, stdio: 'ignore' })
  const deadline = Date.now() + 10000
  while (true) {
    if (child.exitCode !== null) throw Error('Isolated backend exited')
    try { if ((await fetch(base + '/health', { signal: AbortSignal.timeout(500) })).ok) break } catch {}
    if (Date.now() > deadline) throw Error('Isolated backend startup timed out')
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  const student = (await request('student-login', '/auth/login', null, { account: 'journey-student', password: 'isolated-test-password' })).token
  const teacher = (await request('counselor-login', '/auth/login', null, { account: 'journey-counselor', password: 'isolated-test-password' })).token
  const consultation = await request('consultation', '/ai/consult', student, { text: '综测结果公示和异议复核应如何办理？' })
  report.consultation = { engine: consultation.engine, evidenceStatus: consultation.evidenceStatus, answer: consultation.answer, citationCount: consultation.citations?.length || 0,
    sources: (consultation.citations || []).map(c => ({ id: c.id, title: c.title, source: c.source, clauseId: c.clauseId })), telemetry: consultation.telemetry }
  if (live) {
    assert.equal(consultation.telemetry?.retrieval?.engine, 'hybrid', 'Live journey must actually use the vector service')
    assert.ok(consultation.citations?.length, 'Live journey must return grounded citations; degradation is not real AI success')
  } else assert.equal(consultation.engine, 'insufficient-evidence')
  const draft = (await request('handoff-draft', `/ai/consult/${consultation.sessionId}/ticket-draft`, student, { turn: 1 })).item
  const input = { description: '我已阅读综测公示与复核说明，希望老师核对我对办理流程的理解。', consultationSessionId: consultation.sessionId, consultationTurn: draft.sourceTurn,
    shareCitationIds: draft.citations.map(c => c.id), clientRequestId: 'journey-create-request' }
  const ticket = (await request('submit-ticket', '/tickets', student, input, 'POST', 201)).ticket
  assert.equal(ticket.chatCounselorId, 'journey-counselor')
  assert.equal((await request('submit-retry', '/tickets', student, input, 'POST', 201)).ticket.id, ticket.id)
  await request('student-message', `/tickets/${ticket.id}/messages`, student, { text: '老师您好，想进一步核对实际办理方式。', clientMessageId: 'journey-student-message' }, 'POST', 201)
  const received = await request('counselor-reads', `/tickets/${ticket.id}/messages?afterSeq=0`, teacher)
  await request('counselor-read-position', `/tickets/${ticket.id}/messages/read`, teacher, { lastReadSeq: received.nextAfterSeq })
  const assistSummary = (await request('counselor-ai-summary', '/tickets/'+ticket.id+'/ai-summary', teacher, {})).item
  const assistReply = (await request('counselor-ai-reply', '/tickets/'+ticket.id+'/ai-reply-draft', teacher, {inputVersion:assistSummary.inputVersion})).item
  assert.ok(assistReply.currentUnderstanding.latest.text.includes('进一步核对'))
  assert.ok(assistReply.nextActions.length)
  report.counselorAssist = {summaryEngine:assistSummary.engine,replyEngine:assistReply.engine,requiresConfirmation:assistReply.requiresConfirmation}
  await request('student-cannot-use-counselor-ai', '/tickets/'+ticket.id+'/ai-summary', student, {}, 'POST', 403)
  await request('counselor-reply', `/tickets/${ticket.id}/messages`, teacher, { text: assistReply.draft, clientMessageId: 'journey-counselor-message' }, 'POST', 201)
  const starts = Math.ceil((Date.now() + 3600000) / 300000) * 300000
  const slot = (await request('open-window', '/appointments/slots', teacher, { startsAt: new Date(starts).toISOString(), endsAt: new Date(starts + 3600000).toISOString() }, 'POST', 201)).item
  const appointment = (await request('create-appointment', '/appointments', student, { slotIds: [slot.id], topic: '综测办理流程核对', minutes: 15, requestId: 'journey-appointment-request', ticketId: ticket.id }, 'POST', 201)).item
  const scheduled = (await request('schedule', '/appointments/batch', teacher, { slotId: slot.id })).items.find(a => a.id === appointment.id)
  assert.equal(scheduled.status, 'scheduled')
  const outcome = (await request('organize-notes', `/appointments/${appointment.id}/outcome-draft`, teacher, { version: scheduled.version, notes: '核对学生描述的问题；说明正式办理渠道与人工核实边界' })).item
  report.outcome = { engine: outcome.engine, draft: outcome.draft }
  await request('confirm-appointment-outcome', `/appointments/${appointment.id}/complete`, teacher, { version: scheduled.version, outcome: outcome.draft }, 'PATCH')
  const before = (await request('read-ticket-before-resolution', `/tickets/${ticket.id}`, teacher)).ticket
  assert.equal(before.status, 'pending_review', 'Completing an appointment must not silently close the ticket')
  await request('submit-resolution', `/tickets/${ticket.id}/progress`, teacher, { action: 'resolve', result: '已完成办理流程核对，未替代正式审批或资格判断，请学生确认咨询是否解决。', expectedUpdatedAt: before.updatedAt }, 'PATCH')
  const final = (await request('student-confirms', `/tickets/${ticket.id}/confirm`, student, { score: 5, comment: '虚构验收：咨询已解答' })).ticket
  assert.equal(final.status, 'completed'); assert.deepEqual(final.departmentIds, [])
  await request('closed-chat-is-readonly', `/tickets/${ticket.id}/messages`, student, { text: '完成后的新消息应被拒绝', clientMessageId: 'journey-closed-message' }, 'POST', 409)
  const teacherNotifications = await request('verify-final-notification', '/notifications', teacher)
  assert.ok(teacherNotifications.notifications.some(n => n.ticketId === ticket.id && n.title === '学生确认办结'))
  const until = Date.now() + 3000
  let saved
  while (true) {
    saved = JSON.parse(await readFile(file, 'utf8'))
    if (saved.tickets.some(t => t.id === ticket.id && t.status === 'completed') && saved.appointments.some(a => a.id === appointment.id && a.status === 'completed')) break
    if (Date.now() > until) throw Error('Final journey snapshot not persisted')
    await new Promise(resolve => setTimeout(resolve, 30))
  }
  report.trackedGeneration = (saved.aiConsultUsage || []).map(row => ({ purpose: row.purpose, status: row.status, model: row.model, attempts: row.attempts, actualAttempts: row.actualAttempts, cached: row.cached, usageComplete: row.usageComplete, usage: row.usage, lastResponseUsage: row.lastResponseUsage, latencyMs: row.latencyMs, estimatedCostCny: row.estimatedCostCny, pricingStatus: row.pricingStatus, priceSource: row.priceSource }))
  report.trackingNote = 'This journey tracks consultation, ticket cognition and notes generation. Embedding usage is separate in retrieval telemetry. Unknown attempt usage or model-specific prices keep costs unknown; this is not a supplier invoice.'
  report.hardware = { platform: os.platform(), architecture: os.arch(), node: process.version, cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length, memoryGiB: Math.round(os.totalmem() / 1024 ** 3) }
  report.completedChecks = checks; report.status = 'passed'; report.finalTicketStatus = final.status; report.finalAppointmentStatus = 'completed'
} catch (error) {
  report.status = 'failed'; report.completedChecks = checks; report.failure = { name: error.name, message: String(error.message).slice(0, 300) }; process.exitCode = 1
} finally {
  if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited }
  await mkdir(path.dirname(output), { recursive: true }); await writeFile(output, JSON.stringify(report, null, 2) + '\n')
  await rm(directory, { recursive: true, force: true })
  console.log(JSON.stringify({ status: report.status, mode: report.mode, checks: report.completedChecks, output }))
}
