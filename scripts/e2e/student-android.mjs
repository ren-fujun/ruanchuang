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
    const wrapper = document.querySelector('.appointment-scroll')
    const friday = wrapper.querySelector('thead th:nth-child(6)').getBoundingClientRect()
    return wrapper.scrollLeft > 0 && friday.right <= wrapper.getBoundingClientRect().right + 1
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
let child, frontend, browser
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
  const origin = `http://127.0.0.1:${frontend.httpServer.address().port}`
  browser = await chromium.launch({ channel: 'msedge', headless: true })

  for (const [index, name] of ['Galaxy S8', 'Pixel 7'].entries()) {
    const device = devices[name]
    const context = await browser.newContext({ ...device, locale: 'zh-CN' })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    try {
      await page.goto(origin)
      await page.getByLabel('账号', { exact: true }).fill('20230118')
      await page.getByLabel('密码', { exact: true }).fill('123456')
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
      await page.getByRole('button', { name: '下一周' }).tap()
      await page.getByRole('button', { name: new RegExp(testDays[index] + '.*可预约') }).tap()
      await page.getByLabel('预约事项', { exact: true }).fill('我就找老师签个字')
      await page.getByRole('button', { name: '获取时长建议' }).tap()
      await page.getByRole('status').filter({ hasText: '建议 5 分钟' }).waitFor()
      const duration = page.getByLabel('预计沟通时长', { exact: true })
      assert.equal(await duration.inputValue(), '5')
      await duration.selectOption('15')
      assert.equal(await duration.inputValue(), '15')
      await page.getByRole('button', { name: '提交预约', exact: true }).tap()
      await page.getByText('预约已提交', { exact: true }).waitFor()
      await assertMobileLayout(page, device.viewport.width)

      await page.getByRole('link', { name: '首页', exact: true }).tap()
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
      console.log(`PASS ${name}: sign-in, portrait, touch timetable, reduced-height form, landscape`)
    } finally {
      await context.close()
    }
  }
} finally {
  await browser?.close()
  if (frontend) {
    frontend.httpServer.closeAllConnections()
    await new Promise(resolve => frontend.httpServer.close(resolve))
  }
  if (child && child.exitCode === null) {
    const exit = once(child, 'exit')
    child.kill()
    await exit
  }
  await unlink(dataFile).catch(() => {})
  await rmdir(folder).catch(() => {})
}
