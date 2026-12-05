import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { createServer as createHttpServer } from 'node:http'
import { chromium } from 'playwright'
import { createServer as createViteServer } from 'vite'
import { seedData } from '../../server/seed.js'

const out = 'D:/知行桥/运行/AI双线证据-20261204/页面验收'
await fs.mkdir(out, { recursive: true })
const temp = await fs.mkdtemp(path.join(out, 'isolated-'))
const portOf = async () => { const s = createServer().listen(0, '127.0.0.1'); await once(s, 'listening'); const p = s.address().port; await new Promise(r => s.close(r)); return p }
const port = await portOf(), webPort = await portOf(), store = path.join(temp, 'store.json')
const db = seedData(), student = db.users.find(u => u.id === 'stu-lin'), counselor = db.users.find(u => u.role === 'counselor'), ticket = db.tickets.find(t => t.studentId === student.id && t.status !== 'completed')
student.counselorIds = [counselor.id]
const other = { ...counselor, id: 'other-counselor', account: 'other-counselor', name: '隔离测试老师', studentIds: [] }; db.users.push(other)
const completed = db.tickets.find(t => t.studentId === student.id && t.status === 'completed')
db.ticketMessages = [{ id: 'ui-synthetic-msg', ticketId: ticket.id, seq: 1, senderId: student.id, text: '昨天已经提交，只问是否需要重交。', clientMessageId: 'synthetic-student-01', createdAt: new Date().toISOString() }]
await fs.writeFile(store, JSON.stringify(db))
let server, web, studentWeb, browser, page, studentPage, otherPage, modelServer
let holdModel = false, releaseModel, modelStarted
const checks = [], capture = async name => page.screenshot({ path: path.join(out, name), fullPage: true })
try {
 modelServer = createHttpServer((req, res) => { req.resume(); if (holdModel) { holdModel = false; modelStarted?.(); releaseModel = () => { res.writeHead(500); res.end('isolated test failure') } } else { res.writeHead(500); res.end('isolated test failure') } }); modelServer.listen(0, '127.0.0.1'); await once(modelServer, 'listening')
 server = spawn(process.execPath, ['server/index.js'], { windowsHide: true, stdio: 'ignore', env: { ...process.env, PORT: String(port), TRIAL_MODE: 'false', B_DEMO: 'false', ZHIHUI_DATA_FILE: store, DEEPSEEK_API_KEY: 'local-test-only', DEEPSEEK_BASE_URL: `http://127.0.0.1:${modelServer.address().port}`, LLM_MAX_RETRIES: '0', LLM_CIRCUIT_FAILURES: '100', EMBEDDING_API_KEY: '' } })
 const base = `http://127.0.0.1:${port}`
 const deadline = Date.now() + 15000
 while (!await fetch(base + '/api/health').then(r => r.ok).catch(() => false)) { if (Date.now() > deadline) throw Error('隔离服务未启动'); await new Promise(r => setTimeout(r, 100)) }
 process.env.PORTAL_API_URL = base
 web = await createViteServer({ configFile: 'apps/counselor/vite.config.mjs', server: { port: webPort, strictPort: true } }); await web.listen()
 const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: counselor.account, password: 'Zhixing-demo-2026!' }) }); assert.equal(login.status, 200)
 const auth = await login.json()
 const studentLoginEarly = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: student.account, password: 'Zhixing-demo-2026!' }) }); assert.equal(studentLoginEarly.status, 200); const earlyStudentAuth = await studentLoginEarly.json()
 const otherLogin = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: other.account, password: 'Zhixing-demo-2026!' }) }); assert.equal(otherLogin.status, 200); const otherAuth = await otherLogin.json()
 for (const [label, token] of [['student', earlyStudentAuth.token], ['other counselor', otherAuth.token]]) for (const suffix of ['ai-summary','ai-reply-draft']) { const denied = await fetch(base + `/api/tickets/${ticket.id}/${suffix}`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}' }); assert.equal(denied.status, 403, label + ' ' + suffix) }; checks.push('真实接口：非负责老师和学生均被拒绝（403）')
 browser = await chromium.launch({ channel: 'msedge', headless: true }); page = await browser.newPage({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' })
 await page.goto(`http://127.0.0.1:${webPort}`); await page.evaluate(token => localStorage.setItem('zhihui_token', token), auth.token)
 await page.goto(`http://127.0.0.1:${webPort}/counselor/tickets/${ticket.id}`)
 await page.getByRole('button', { name: '更新摘要' }).waitFor()
 await page.getByRole('button', { name: '更新摘要' }).click()
 await page.getByText('AI 辅助整理，请核对后使用。当前使用原文摘录。', { exact: false }).waitFor(); assert.ok(await page.getByText('昨天已经提交，只问是否需要重交。').first().isVisible()); assert.equal(await page.getByRole('heading', { name: '学生诉求', exact: true }).count(), 0); assert.equal(await page.getByText('来源：ticket', { exact: false }).count(), 0); checks.push('真实接口：最新补充与模型降级提示')
 await page.getByRole('button', { name: '生成回复草稿' }).click(); const box = page.getByLabel('回复内容'); await page.waitForFunction(() => document.querySelector('#ticket-assist-draft')?.value.length > 0); checks.push('真实接口：生成草稿且未自动发送')
 const before = await fetch(base + `/api/tickets/${ticket.id}/messages`, { headers: { Authorization: `Bearer ${auth.token}` } }).then(r => r.json()); assert.equal(before.items.length, 1)
 await box.fill('已核对，请保留原材料并联系老师。')
 await page.route('**/api/tickets/*/ai-reply-draft', route => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ code: 'AI_CONTEXT_STALE', message: '信息已变化' }) }), { times: 1 })
 await page.getByRole('button', { name: '生成回复草稿' }).click(); await page.getByText('学生资料或办理进展已变化，请核对最新内容后重新生成。已编辑文字仍保留。').waitFor(); assert.equal(await box.inputValue(), '已核对，请保留原材料并联系老师。'); checks.push('模拟 409：提示并保留编辑文字')
 await page.getByRole('button', { name: '更新摘要' }).click(); await page.getByText('AI 辅助整理，请核对后使用。', { exact: false }).waitFor()
 const started = new Promise(resolve => { modelStarted = resolve }); holdModel = true
 const response409 = page.waitForResponse(r => r.url().endsWith('/ai-reply-draft') && r.request().method() === 'POST')
 await page.getByRole('button', { name: '生成回复草稿' }).click(); await Promise.race([started, new Promise((_, reject) => setTimeout(() => reject(Error('本地模型未进入等待')), 8000))])
 const newer = await fetch(base + `/api/tickets/${ticket.id}/messages`, { method: 'POST', headers: { Authorization: `Bearer ${earlyStudentAuth.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ text: '生成期间新增的学生补充。', clientMessageId: 'during-generation-01' }) }); assert.equal(newer.status, 201); releaseModel()
 assert.equal((await response409).status(), 409); await page.getByText('学生资料或办理进展已变化，请核对最新内容后重新生成。已编辑文字仍保留。').waitFor(); assert.equal(await box.inputValue(), '已核对，请保留原材料并联系老师。'); await page.getByText('生成期间新增的学生补充。').waitFor(); checks.push('真实后端 409：生成中学生补充后保留编辑并刷新')
 let failedId; await page.route('**/api/tickets/*/messages', route => { failedId = route.request().postDataJSON().clientMessageId; return route.abort('failed') }, { times: 1 }); await page.getByRole('button', { name: '发送消息' }).click(); await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === '发送消息' && !b.disabled)); assert.equal(await box.inputValue(), '已核对，请保留原材料并联系老师。'); let retryId; await page.route('**/api/tickets/*/messages', route => { retryId = route.request().postDataJSON().clientMessageId; return route.continue() }, { times: 1 }); await page.getByRole('button', { name: '发送消息' }).click(); await page.getByText('消息已发送。').waitFor(); assert.equal(retryId, failedId); checks.push('发送失败保留文本，重试复用消息编号'); const after = await fetch(base + `/api/tickets/${ticket.id}/messages`, { headers: { Authorization: `Bearer ${auth.token}` } }).then(r => r.json()); assert.equal(after.items.length, 3); assert.equal(after.items[2].text, '已核对，请保留原材料并联系老师。'); checks.push('真实接口：编辑后手动发送')
 await page.getByRole('button', { name: '更新摘要' }).click(); await page.getByText('AI 辅助整理，请核对后使用。当前使用原文摘录。', { exact: false }).waitFor(); await capture('辅导员桌面.png')
 await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await capture('辅导员手机.png'); checks.push('手机 390px 无横向溢出')
 otherPage = await browser.newPage({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await otherPage.goto(`http://127.0.0.1:${webPort}`); await otherPage.evaluate(token => localStorage.setItem('zhihui_token', token), otherAuth.token); await otherPage.goto(`http://127.0.0.1:${webPort}/counselor/tickets/${ticket.id}`); await otherPage.waitForLoadState('networkidle'); assert.equal(await otherPage.getByRole('button', { name: '更新摘要' }).count(), 0); checks.push('页面：非负责辅导员无法使用 AI 入口')
 const studentPort = await portOf()
 studentWeb = await createViteServer({ configFile: 'apps/student/vite.config.mjs', server: { port: studentPort, strictPort: true } }); await studentWeb.listen()
 const studentLogin = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: student.account, password: 'Zhixing-demo-2026!' }) }); assert.equal(studentLogin.status, 200)
 const studentAuth = await studentLogin.json()
 studentPage = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
 await studentPage.goto(`http://127.0.0.1:${studentPort}`); await studentPage.evaluate(token => localStorage.setItem('zhihui_token', token), studentAuth.token)
 await studentPage.goto(`http://127.0.0.1:${studentPort}/student/tickets/${ticket.id}`)
 await studentPage.getByRole('heading', { name: '与辅导员对话' }).waitFor()
 await studentPage.getByText('已核对，请保留原材料并联系老师。').waitFor()
 await studentPage.getByLabel('补充或回复').fill('好的，我会保留材料。'); await studentPage.getByRole('button', { name: '发送消息' }).click(); await studentPage.getByText('消息已发送。').waitFor()
 await page.getByRole('button', { name: '刷新消息' }).click(); await page.getByText('好的，我会保留材料。').waitFor()
 assert.ok(await studentPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await studentPage.screenshot({ path: path.join(out, '学生对话手机.png'), fullPage: true }); checks.push('学生端接收老师回复并补充，老师端可见')
 await page.goto(`http://127.0.0.1:${webPort}/counselor/tickets/${completed.id}`); await page.getByRole('button', { name: '更新摘要' }).waitFor(); await page.getByText('该诉求目前为只读状态，不能发送消息。').waitFor(); assert.equal(await page.getByRole('button', { name: '发送消息' }).count(), 0)
 await studentPage.goto(`http://127.0.0.1:${studentPort}/student/tickets/${completed.id}`); await studentPage.getByText('该诉求目前为只读状态，不能发送消息。').waitFor(); assert.equal(await studentPage.getByRole('button', { name: '发送消息' }).count(), 0)
 await studentPage.getByRole('link', { name: '申请重办' }).click(); await studentPage.getByLabel('未解决的问题与重开原因').fill('问题仍未解决，希望继续跟进。'); await studentPage.getByRole('button', { name: '确认提交' }).click(); await studentPage.getByText('重新办理申请已提交').waitFor(); await studentPage.goto(`http://127.0.0.1:${studentPort}/student/tickets/${completed.id}`); await studentPage.getByRole('button', { name: '发送消息' }).waitFor(); await page.reload(); await page.getByRole('button', { name: '发送消息' }).waitFor(); checks.push('页面：完成态双方只读，学生申请重新办理后恢复对话')
 const commit = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
 await fs.writeFile(path.join(out, '验收记录.json'), JSON.stringify({ generatedAt: new Date().toISOString(), fixture: '隔离合成账号与数据', commit, dirty: Boolean(spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).stdout.trim()), ai: '本地模型故障模拟，未访问真实模型', checks, limitations: ['非真实模型和真实用户试点'] }, null, 2))
 console.log(JSON.stringify({ checks, screenshots: out, commit }))
} finally {
 await browser?.close(); await studentWeb?.close(); await web?.close(); if (modelServer) await new Promise(resolve => modelServer.close(resolve)); if (server && server.exitCode === null) { const done = once(server, 'exit'); server.kill(); await done }
 await fs.rm(temp, { recursive: true, force: true })
}


