import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium, devices } from 'playwright'
import { preview } from 'vite'
import { bTrialFixture } from '../fixtures/b-trial.mjs'
import { campusIso, shiftDay, weekStart } from '../../server/appointment-time.mjs'

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()))
  return port
}

async function assertMobileLayout(page, width) {
  const layout = await page.locator('.role-student .app-device').evaluate(device => {
    const scroll = device.querySelector('.app-scroll')
    const dock = device.querySelector('.student-dock')
    return {
      width: document.documentElement.clientWidth,
      contentWidth: scroll.scrollWidth,
      scrollWidth: scroll.clientWidth,
      height: device.getBoundingClientRect().height,
      visibleHeight: window.innerHeight,
      dockBelowContent: !dock || dock.getBoundingClientRect().top >= scroll.getBoundingClientRect().bottom - 1,
    }
  })
  assert.equal(layout.width, width)
  assert.ok(layout.contentWidth <= layout.scrollWidth + 1, 'Only the timetable should scroll horizontally')
  assert.ok(Math.abs(layout.height - layout.visibleHeight) < 2, 'App should fit the visible height')
  assert.ok(layout.dockBelowContent, 'Dock should not cover the scrolling content')
}

async function swipeTimetable(page) {
  const grid = page.getByRole('region', { name: '一周预约课表，可横向滚动' })
  await grid.scrollIntoViewIfNeeded()
  const { x, y, width } = await grid.boundingBox()
  const cdp = await page.context().newCDPSession(page)
  try {
    const start = x + width - 26
    const end = x + 22
    const point = (step) => ({ x: start + (end - start) * step / 15, y: y + 30, id: 1 })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(0)] })
    for (let step = 1; step <= 15; step++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(step)] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } finally {
    await cdp.detach()
  }
  await page.waitForFunction(() => {
    const wrapper = document.querySelector('.c-appointment-scroll')
    return wrapper && wrapper.scrollLeft > 0
  })
  await grid.evaluate(wrapper => new Promise(resolve => {
    let previous = wrapper.scrollLeft
    let stableFrames = 0
    const check = () => {
      const current = wrapper.scrollLeft
      stableFrames = current === previous ? stableFrames + 1 : 0
      previous = current
      if (stableFrames >= 6) resolve()
      else requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  }))
}

const folder = await mkdtemp(path.join(tmpdir(), 'zhixing-student-android-'))
const dataFile = path.join(folder, 'store.json')
const demoPassword = 'Zhixing-demo-2026!'
const staffPortals = [
  { role: 'academic', login: '登录', heading: '教务处 · 名单批次', section: '正式结果回写' },
  { role: 'logistics', login: '进入后勤维修台', heading: '后勤维修工作台', section: '异议与监督' },
  { role: 'mentor', login: '登录', heading: '学业跟进', section: '请假审批' },
]
const staffPreviews = []
let child, frontend, counselorFrontend, browser
try {
  const fixture = bTrialFixture()
  const testDays = [shiftDay(weekStart(), 7), shiftDay(weekStart(), 8)]
  fixture.appointments = { slots: testDays.map((day, index) => ({
    id: 'android-duration-' + index, version: 1, ownerId: 'cou-chen', ownerName: '陈老师',
    startsAt: campusIso(day, 9 * 60), endsAt: campusIso(day, 9 * 60 + 30),
  })), bookings: [] }
  await writeFile(dataFile, JSON.stringify(fixture))
  const apiPort = await freePort()
  const api = `http://127.0.0.1:${apiPort}`
  child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: String(apiPort), ZHIHUI_DATA_FILE: dataFile, TRIAL_MODE: 'false', B_DEMO: 'false', DEEPSEEK_API_KEY: '' },
    stdio: 'inherit', windowsHide: true,
  })
  for (let attempt = 0; !(await fetch(api + '/api/health').then(response => response.ok).catch(() => false)); attempt++) {
    assert.ok(attempt < 100 && child.exitCode === null, 'Test API startup failed')
    await delay(100)
  }
  process.env.PORTAL_API_URL = api
  frontend = await preview({ configFile: 'apps/student/vite.config.mjs', preview: { port: await freePort(), strictPort: true } })
  counselorFrontend = await preview({ configFile: 'apps/counselor/vite.config.mjs', preview: { port: await freePort(), strictPort: true } })
  const origin = `http://127.0.0.1:${frontend.httpServer.address().port}`
  const counselorOrigin = `http://127.0.0.1:${counselorFrontend.httpServer.address().port}`
  for (const portal of staffPortals) {
    staffPreviews.push(await preview({
      configFile: 'apps/' + portal.role + '/vite.config.mjs',
      preview: { port: await freePort(), strictPort: true },
    }))
  }
  browser = await chromium.launch({ channel: 'msedge', headless: true })

  for (const [index, name] of ['Galaxy S8', 'Pixel 7'].entries()) {
    const device = devices[name]
    const context = await browser.newContext({ ...device, locale: 'zh-CN' })
    await context.addInitScript(() => {
      const start = OscillatorNode.prototype.start
      window.alertTones = 0
      OscillatorNode.prototype.start = function (...args) {
        window.alertTones++
        return start.apply(this, args)
      }
    })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    try {
      await page.goto(origin)
      await page.getByLabel('账号', { exact: true }).fill('20230118')
      await page.getByLabel('密码', { exact: true }).fill(demoPassword)
      await page.getByRole('button', { name: '登录', exact: true }).tap()
      await page.getByRole('heading', { name: /校园里的大小事/ }).waitFor()
      const viewport = await page.locator('meta[name="viewport"]').getAttribute('content')
      assert.match(viewport, /interactive-widget=resizes-content/)
      assert.doesNotMatch(viewport, /user-scalable=no|maximum-scale=1(?:[,\s]|$)/)
      await assertMobileLayout(page, device.viewport.width)
      assert.equal(await page.locator('.campus-service').count(), 4)

      await page.getByRole('link', { name: '我的预约', exact: true }).tap()
      await page.getByRole('heading', { name: '申请预约' }).waitFor()
      await swipeTimetable(page)
      await assertMobileLayout(page, device.viewport.width)
      const slot = page.getByRole('button', { name: new RegExp(testDays[index] + '.*可申请') })
      await slot.tap()
      await page.getByLabel('预约事项', { exact: true }).fill('我就找老师签个字')
      await page.getByRole('button', { name: '获取 AI 时长建议' }).tap()
      await page.getByRole('button', { name: '采用建议' }).tap()
      const duration = page.getByLabel('预计时长（分钟）', { exact: true })
      assert.equal(await duration.inputValue(), '5')
      await duration.fill('15')
      assert.equal(await duration.inputValue(), '15')
      await page.getByRole('button', { name: /提交申请/ }).tap()
      await page.getByText('已提交：有空位自动预约，满额进入候补，请查看下方结果', { exact: true }).waitFor()
      await assertMobileLayout(page, device.viewport.width)

      await page.getByRole('button', { name: '返回', exact: true }).tap()
      await page.waitForURL('**/student/home')
      await page.getByRole('link', { name: 'AI 咨询与追问', exact: true }).tap()
      const composer = page.getByRole('textbox', { name: '咨询内容' })
      await composer.tap()
      await composer.fill('宿舍漏水怎么处理？')
      // Chromium emulation does not show the OS keyboard. Shrink the viewport while editing.
      await page.setViewportSize({ ...device.viewport, height: 386 })
      await assertMobileLayout(page, device.viewport.width)
      await composer.scrollIntoViewIfNeeded()
      assert.equal(await composer.evaluate(input => document.activeElement === input), true)
      await page.getByRole('button', { name: '发送', exact: true }).tap()
      await page.getByText('前往报修填写页', { exact: true }).waitFor()
      await page.setViewportSize({ width: device.viewport.height, height: device.viewport.width })
      await assertMobileLayout(page, device.viewport.height)
      await page.setViewportSize(device.viewport)

      const counselor = await context.newPage()
      counselor.setDefaultTimeout(8000)
      await counselor.goto(counselorOrigin)
      await counselor.getByLabel('账号', { exact: true }).fill('chenyuan')
      await counselor.getByLabel('密码', { exact: true }).fill(demoPassword)
      await counselor.getByRole('button', { name: '登录', exact: true }).tap()
      await counselor.getByRole('heading', { name: '工作概览', exact: true }).waitFor()
      const counselorViewport = await counselor.locator('meta[name="viewport"]').getAttribute('content')
      assert.match(counselorViewport, /interactive-widget=resizes-content/)
      const mobileCounselor = async () => assert(await counselor.evaluate(() =>
        document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'Counselor page overflows')
      await mobileCounselor()
      await counselor.getByRole('button', { name: '打开导航' }).tap()
      await counselor.getByRole('navigation', { name: '辅导员主导航' })
        .locator('a[href="/counselor/appointments"]').tap()
      await counselor.getByRole('heading', { name: '预约与排班', exact: true }).waitFor()
      await mobileCounselor()
      for (const [target, root, role] of [[page, origin, 'student'], [counselor, counselorOrigin, 'counselor']]) {
        assert.equal(await target.locator('link[rel="manifest"]').getAttribute('href'), '/' + role + '.webmanifest')
        const manifest = await (await target.request.get(root + '/' + role + '.webmanifest')).json()
        assert.equal(manifest.display, 'standalone')
        assert((await target.request.get(root + manifest.icons[0].src)).ok())
      }
      const auth = async target => ({ Authorization: 'Bearer ' + await target.evaluate(() => localStorage.getItem('zhihui_token')) })
      const studentAuth = await auth(page)
      const counselorAuth = await auth(counselor)
      const record = (await (await page.request.get(api + '/api/appointments', { headers: studentAuth })).json())
        .items.find(item => item.slotId === 'android-duration-' + index)
      assert.equal(record?.status, 'scheduled', 'The submitted appointment is scheduled and available for chat')
      const messagePath = api + '/api/appointments/' + record.id + '/messages'
      const sendChat = async (target, headers, text) => {
        const response = await target.request.post(messagePath, { headers, data: { text, requestId: crypto.randomUUID() } })
        assert.equal(response.status(), 201)
      }
      const openSound = async (target, root, role) => {
        await target.bringToFront()
        const loaded = target.waitForResponse(response => response.url().endsWith('/api/notification-alerts') && response.ok())
        await target.goto(root + '/' + role + '/messages')
        await loaded
        await target.getByRole('button', { name: '开启网页提示音', exact: true }).tap()
        await target.getByRole('button', { name: '网页提示音已开启', exact: true }).waitFor()
        assert.equal(await target.evaluate(() => window.alertTones), 2)
      }
      await openSound(counselor, counselorOrigin, 'counselor')
      await sendChat(page, studentAuth, '安卓验证：预约咨询')
      await counselor.waitForFunction(() => window.alertTones === 4, undefined, { timeout: 9000 })
      await counselor.getByText('收到新的预约消息', { exact: true }).first().waitFor()
      await counselor.locator('.message-item').filter({ hasText: '收到新的预约消息' }).first().tap()
      await counselor.getByRole('log', { name: '预约消息记录' }).getByText('安卓验证：预约咨询').waitFor()
      await mobileCounselor()
      await counselor.setViewportSize({ ...device.viewport, height: 385 })
      await mobileCounselor()
      await counselor.setViewportSize(device.viewport)

      await openSound(page, origin, 'student')
      await sendChat(counselor, counselorAuth, '安卓验证：预约回复')
      await page.waitForFunction(() => window.alertTones === 4, undefined, { timeout: 9000 })
      await page.goto(origin + '/student/new')
      await page.locator('textarea').first().fill('这是用于测试学生主动标记的虚构高危诉求')
      await page.getByRole('checkbox', { name: /标记为高危/ }).check()
      await counselor.bringToFront()
      const ticketResponse = page.waitForResponse(response => response.url().endsWith('/api/tickets') && response.request().method() === 'POST')
      await page.getByRole('button', { name: '提交高危诉求', exact: true }).click()
      const response = await ticketResponse
      assert.equal(response.status(), 201)
      const { ticket } = await response.json()
      assert.equal(ticket.studentFlaggedHighRisk, true)
      assert.equal(ticket.risk, 'high')
      await counselor.bringToFront()
      await counselor.waitForFunction(() => window.alertTones === 7, undefined, { timeout: 9000 })
      await counselor.getByRole('link', { name: /消息中心/ }).tap()
      await counselor.locator('.message-item').filter({ hasText: '学生主动标记高危' }).first().tap()
      await counselor.getByText('高危（学生主动标记）', { exact: true }).waitFor()
      await mobileCounselor()
      for (const [staffIndex, portal] of staffPortals.entries()) {
        const staff = await context.newPage()
        const port = staffPreviews[staffIndex].httpServer.address().port
        await staff.goto('http://127.0.0.1:' + port)
        const login = staff.getByRole('button', { name: portal.login, exact: true })
        await login.waitFor()
        const assertStaffWidth = async () => {
          const dimensions = await staff.evaluate(() => ({
            width: document.documentElement.clientWidth,
            content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
          }))
          assert.equal(dimensions.width, device.viewport.width, portal.role + ' viewport')
          assert.ok(dimensions.content <= dimensions.width + 1, portal.role + ' overflow: ' + dimensions.content)
        }
        await assertStaffWidth()
        await staff.getByLabel('账号', { exact: true }).fill(portal.role)
        await staff.getByLabel('密码', { exact: true }).fill(demoPassword)
        const staffLogin = staff.waitForResponse(response => response.url().endsWith('/api/auth/login') && response.request().method() === 'POST')
        await login.tap()
        assert.equal((await staffLogin).status(), 200, portal.role + ' login')
        await staff.getByRole('heading', { name: portal.heading, exact: true }).waitFor()
        if (portal.role === 'academic') {
          await staff.getByRole('heading', { name: portal.section, exact: true }).scrollIntoViewIfNeeded()
        } else {
          await staff.getByRole('button', { name: portal.section, exact: true }).first().tap()
          await staff.getByRole('heading', { name: portal.section }).first().waitFor()
        }
        await assertStaffWidth()
        await staff.close()
      }
      console.log(`PASS ${name}: five mobile portals, timetable, chat and priority alerts, notification links`)
    } finally {
      await context.close()
    }
  }
} finally {
  await browser?.close()
  for (const server of [frontend, counselorFrontend, ...staffPreviews]) {
    if (!server) continue
    server.httpServer.closeAllConnections()
    await new Promise(resolve => server.httpServer.close(resolve))
  }
  if (child && child.exitCode === null) {
    const exit = once(child, 'exit')
    child.kill()
    await exit
  }
  await unlink(dataFile).catch(() => {})
  await rmdir(folder).catch(() => {})
}
