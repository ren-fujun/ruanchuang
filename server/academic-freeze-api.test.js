import { hashPassword } from './trial-auth.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { seedData } from './seed.js'

test('real API: single/batch assignment parity and result correction persist', { timeout: 30000 }, async t => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const directory = await mkdtemp(path.join(tmpdir(), 'academic-freeze-'))
  const file = path.join(directory, 'store.json')
  let child, base, childErrors = ''
  t.after(async () => {
    if (child && child.exitCode === null) { const exited = once(child, 'exit'); child.kill(); await exited }
    await rm(directory, { recursive: true, force: true })
  })
  const fixture = seedData()
  const actors = [
    { id: 'freeze-a', role: 'academic', academicStudentIds: ['freeze-s'], college: '测试学院' },
    { id: 'freeze-s', role: 'student', counselorIds: ['freeze-c'], college: '测试学院' },
    { id: 'freeze-c', role: 'counselor', studentIds: ['freeze-s'], college: '测试学院' },
    { id: 'freeze-m', role: 'mentor', college: '测试学院' },
  ].map(user => ({ ...user, name: user.id, account: user.id, password: 'test-only-password' }))
  fixture.users.push(...actors)
  const invalid = []
  for (const role of ['student', 'mentor', 'counselor']) {
    for (const [label, change] of Object.entries({ disabled: { disabled: true }, expired: { expiresAt: '2000-01-01' }, invalidExpiry: { expiresAt: 'bad-date' } })) {
      const original = actors.find(user => user.role === role)
      const person = { ...original, ...change, id: `freeze-${role}-${label}` }
      fixture.users.push(person)
      if (role === 'student') {
        actors[0].academicStudentIds.push(person.id)
        actors[2].studentIds.push(person.id)
      }
      invalid.push({ role, id: person.id })
    }
  }
  fixture.users.push({ ...actors[3], id: 'freeze-wrong-college', college: '其他学院' })
  invalid.push({ role: 'mentor', id: 'freeze-wrong-college' })
  fixture.users.push({ ...actors[2], id: 'freeze-unrelated-c', studentIds: [] })
  invalid.push({ role: 'counselor', id: 'freeze-unrelated-c' })
  await writeFile(file, JSON.stringify(fixture, (key, value) => key === "users" && Array.isArray(value) ? value.map(({password, ...user}) => password ? {...user, passwordHash: hashPassword(password)} : user) : value))
  // Reserve a free local port, then launch the ordinary application entrypoint.
  const { createServer } = await import('node:net')
  const reservation = createServer()
  reservation.listen(0, '127.0.0.1'); await once(reservation, 'listening')
  const port = reservation.address().port
  await new Promise(resolve => reservation.close(resolve))
  base = `http://127.0.0.1:${port}/api`
  async function launch() {
    child = spawn(process.execPath, ['server/index.js'], { cwd: root, windowsHide: true,
      env: { ...process.env, PORT: String(port), TRIAL_MODE: 'false', B_DEMO: 'false', ZHIHUI_DATA_FILE: file, ZHIHUI_STORE_DIAGNOSTICS: file + '.diagnostics.jsonl', DEEPSEEK_API_KEY: '' }, stdio: ['ignore', 'ignore', 'pipe'] })
    child.stderr.on('data', chunk => { childErrors += chunk })
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw Error('isolated API exited: ' + child.exitCode)
      try { if ((await fetch(base + '/health', { signal: AbortSignal.timeout(500) })).ok) return } catch {}
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw Error('isolated API startup timed out')
  }
  await launch()
  async function request(url, token, body, status = 200, method = 'POST') {
    const response = await fetch(base + url, { method: body === undefined ? 'GET' : method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(3000) })
    const result = await response.json()
    assert.equal(response.status, status, url + ': ' + JSON.stringify(result))
    return result
  }
  const login = async () => (await request('/auth/login', null, { account: 'freeze-a', password: 'test-only-password' })).token
  let token = await login()
  const row = { studentId: 'freeze-s', mentorId: 'freeze-m', counselorId: 'freeze-c', course: '测试课程' }
  for (const invalidPerson of invalid) {
    const field = { student: 'studentId', mentor: 'mentorId', counselor: 'counselorId' }[invalidPerson.role]
    const bad = { ...row, [field]: invalidPerson.id }
    await request('/b/cases', token, bad, 400)
    await request('/academic/batches', token, { rows: [bad] }, 400)
    const csv = 'studentId,course,mentorId,counselorId\n' + [bad.studentId, bad.course, bad.mentorId, bad.counselorId].join(',')
    await request('/academic/batches/preview', token, { csv }, 400)
  }
  let item = (await request('/b/cases', token, row, 201)).item
  item = (await request(`/b/cases/${item.id}/result`, token, { version: item.version, result: 'passed', source: '初次正式结果' }, 200, 'PATCH')).item
  await request(`/b/cases/${item.id}/result`, token, { version: item.version, result: 'failed', source: '更正正式结果' }, 409, 'PATCH')
  item = (await request(`/b/cases/${item.id}/result`, token, { version: item.version, result: 'failed', source: '更正正式结果', correctionReason: '测试纠错' }, 200, 'PATCH')).item
  assert.equal(item.status, 'pending_contact')
  assert.equal(item.collaboration.status, 'unassigned')
  assert.equal(item.resultHistory[1].before.value, 'passed')
  assert.equal(item.resultHistory[1].after.value, 'failed')
  // Await the existing store's debounced snapshot, and check through a fresh process.
  const deadline = Date.now() + 3000
  while (true) {
    const saved = JSON.parse(await readFile(file, 'utf8'))
    if (saved.b?.cases?.some(entry => entry.id === item.id && entry.resultHistory?.length === 2)) break
    if (Date.now() > deadline) throw Error('result history was not persisted: ' + JSON.stringify({ exitCode: child.exitCode, expectedId: item.id, cases: saved.b?.cases?.map(entry => ({ id: entry.id, history: entry.resultHistory?.length })), childErrors, diagnostics: await readFile(file + '.diagnostics.jsonl', 'utf8').catch(() => 'unavailable') }))
    await new Promise(resolve => setTimeout(resolve, 30))
  }
  const exited = once(child, 'exit'); child.kill(); await exited
  await launch(); token = await login()
  const reloaded = (await request('/b/cases', token)).items.find(entry => entry.id === item.id)
  assert.equal(reloaded.result.value, 'failed')
  assert.equal(reloaded.resultHistory.length, 2)
  assert.equal(reloaded.resultHistory[1].reason, '测试纠错')
})
