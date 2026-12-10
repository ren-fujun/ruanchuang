import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { bTrialFixture } from '../fixtures/b-trial.mjs'

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = probe.address()
  await new Promise(resolve => probe.close(resolve))
  return port
}

// Compare the edges of the actual header/card on each page, not just its outer wrapper.
const pages = {
  home: '.campus-hero',
  new: '.wizard-intro',
  repairs: '.c-panel',
  'repairs/new': '.c-panel',
  messages: '.page-header',
  progress: '.student-progress-grid',
  profile: '.student-identity-card',
}
const results = []
const errors = []
await mkdir('.tmp', { recursive: true })
const folder = await mkdtemp(path.resolve('.tmp/student-layout-dialog-'))
const store = path.join(folder, 'store.json')
await writeFile(store, JSON.stringify(bTrialFixture()))
let api, web, browser
try {
  const port = await freePort()
  const apiUrl = 'http://127.0.0.1:' + port
  api = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: String(port), ZHIHUI_DATA_FILE: store, TRIAL_MODE: 'false', B_DEMO: 'false', DEEPSEEK_API_KEY: '' },
    stdio: 'ignore', windowsHide: true,
  })
  for (let i = 0; !await fetch(apiUrl + '/api/health').then(r => r.ok).catch(() => false); i++) {
    assert.ok(i < 100 && api.exitCode === null, 'Test API startup failed')
    await delay(100)
  }
  process.env.PORTAL_API_URL = apiUrl
  web = await preview({ configFile: 'apps/student/vite.config.mjs', preview: { port: await freePort(), strictPort: true } })
  const base = 'http://127.0.0.1:' + web.httpServer.address().port
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ locale: 'zh-CN', reducedMotion: 'reduce' })
  page.setDefaultTimeout(8000)
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(base)
  await page.getByLabel('账号', { exact: true }).fill('20230118')
  await page.getByLabel('密码', { exact: true }).fill('Zhixing-demo-2026!')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForURL('**/student/home')
  for (const [width, height] of [[1440, 900], [1024, 768], [768, 600], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height })
    let reference
    for (const [route, selector] of Object.entries(pages)) {
      await page.goto(base + '/student/' + route)
      const card = page.locator(selector).first()
      await card.waitFor()
      const edges = await card.evaluate(el => {
        const { left, right } = el.getBoundingClientRect()
        const scroll = document.querySelector('.app-scroll')
        return { left, right, overflow: scroll.scrollWidth - scroll.clientWidth }
      })
      assert.ok(edges.overflow <= 1, route + ' overflows at ' + width)
      reference ??= edges
      assert.ok(Math.abs(edges.left - reference.left) <= 1 && Math.abs(edges.right - reference.right) <= 1,
        route + ' at ' + width + ': ' + JSON.stringify({ reference, actual: edges }))
    }
    const trigger = page.getByRole('button', { name: /隐私与安全/ })
    await trigger.click()
    const panel = page.getByRole('dialog').locator('.sheet-panel')
    await panel.waitFor()
    const rect = await panel.boundingBox()
    assert.ok(rect.height <= height && rect.y >= 0 && rect.x >= 0)
    if (width >= 761) {
      assert.ok(Math.abs(rect.y + rect.height / 2 - height / 2) <= 1)
      assert.ok(Math.abs(rect.x + rect.width / 2 - width / 2) <= 1 && rect.width >= 540)
      assert.equal(await panel.locator('.sheet-grabber').isVisible(), false)
    } else {
      assert.ok(Math.abs(rect.y + rect.height - height) <= 1)
      assert.equal(await panel.locator('.sheet-grabber').isVisible(), true)
    }
    assert.ok(await panel.locator('.privacy-sheet p').first().evaluate(p => parseFloat(getComputedStyle(p).fontSize) >= 15))
    await panel.getByText('紧急求助', { exact: true }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(folder, 'privacy-' + width + '.png') })
    await page.keyboard.press('Escape')
    assert.equal(await panel.count(), 0)
    assert.ok(await trigger.evaluate(el => document.activeElement === el))
    results.push({ width, height, cardEdges: [reference.left, reference.right], modalWidth: rect.width })
  }
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ results, screenshots: folder }, null, 2))
} finally {
  await browser?.close()
  await web?.close()
  if (api && api.exitCode === null) {
    const closed = once(api, 'exit')
    api.kill()
    await closed
  }
}
