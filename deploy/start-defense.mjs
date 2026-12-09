import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { networkInterfaces } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { bTrialFixture } from '../scripts/fixtures/b-trial.mjs'

const gatewayPort = 5489
const firstPortalPort = 5491
const roles = ['学生端', '辅导员端', '教务处端', '后勤端', '导师端']
const root = new URL('../', import.meta.url)
const manifest = JSON.parse(await readFile(new URL('release-manifest.json', root), 'utf8'))
const state = new URL('demo-data/', root)
const dataFile = new URL('store.json', state)

await mkdir(state, { recursive: true })
try {
  await readFile(dataFile)
} catch (error) {
  if (error.code !== 'ENOENT') throw error
  const fixture = bTrialFixture()
  const scope = { school: '本校', college: '学院甲', grade: '2025' }
  for (const user of fixture.users) {
    if (user.college || user.id === 'cou-chen') Object.assign(user, scope)
  }
  for (const item of fixture.b.cases) item.college = scope.college
  try {
    await writeFile(dataFile, JSON.stringify(fixture, null, 2), { flag: 'wx' })
  } catch (writeError) {
    if (writeError.code !== 'EEXIST') throw writeError
  }
}

process.chdir(fileURLToPath(root))
Object.assign(process.env, {
  NODE_ENV: 'production',
  ZHIXINGQIAO_FIRST_PORT: String(firstPortalPort),
  ZHIXINGQIAO_PORTAL_HOST: '0.0.0.0',
  ZHIHUI_DATA_FILE: fileURLToPath(dataFile),
  APP_VERSION: manifest.commit,
  APP_BUILD_TIME: manifest.generatedAt,
  TRIAL_MODE: 'false',
  B_DEMO: 'false',
  DEEPSEEK_API_KEY: '',
  COUNSELOR_CLOUD_DRAFT_ENABLED: 'false',
  COUNSELOR_CLOUD_API_KEY: '',
  ASSISTANT_LLM_ENABLED: 'false',
  EMBEDDING_API_KEY: '',
  ANONYMOUS_CORPUS: 'true',
  ANONYMOUS_POLICY_ONLY: 'true',
  ANONYMOUS_RULES_FILE: '',
  RAG_DATA_DIR: fileURLToPath(new URL('server/anonymous-corpus/', root)),
  RAG_TEST_MODE: 'false',
})
await import('./autodl-private.mjs')

const backend = 'http://127.0.0.1:' + (firstPortalPort - 1)
for (let attempt = 0; ; attempt++) {
  if (await fetch(backend + '/api/health').then(response => response.ok, () => false)) break
  if (attempt >= 50) throw new Error('API startup timed out')
  await delay(200)
}

const roleLinks = roles.map((role, index) =>
  '<li><a data-port="' + (firstPortalPort + index) + '">' + role + '</a></li>').join('')
const page = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>知行桥 · 答辩演示入口</title>
<style>
body{font:17px/1.5 system-ui,sans-serif;background:#f4f1fb;color:#231c36;padding:24px;margin:0}
main{max-width:440px;margin:clamp(16px,8vh,64px) auto}h1{margin:0 0 8px}
p{color:#514665}ul{list-style:none;padding:0;display:grid;gap:12px;margin:22px 0}
a{display:block;background:#fff;color:#4d3482;padding:14px 16px;border-radius:12px;text-decoration:none;font-weight:600}
a:focus-visible{outline:3px solid #785ec4}
</style></head><body><main><h1>知行桥</h1><p>答辩演示 · 选择角色进入</p>
<ul>${roleLinks}</ul><small>版本 ${manifest.commit.slice(0, 12)}</small></main>
<script>document.querySelectorAll('[data-port]').forEach(link=>{const url=new URL(location.origin);url.port=link.dataset.port;link.href=url.href})</script>
</body></html>`
const entrance = http.createServer((req, res) => {
  if (req.method !== 'GET' || req.url !== '/') {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(page)
})
entrance.listen(gatewayPort, '0.0.0.0')
await once(entrance, 'listening')

console.log('\n知行桥五端已启动 · ' + manifest.commit.slice(0, 12))
console.log('电脑入口：http://127.0.0.1:' + gatewayPort + '/')
for (const [name, addresses] of Object.entries(networkInterfaces())) {
  if (/virtual|vmware|wsl|loopback/i.test(name)) continue
  for (const entry of addresses) {
    if (entry.family !== 'IPv4' || entry.internal || entry.address.startsWith('169.254.')) continue
    console.log('手机入口 [' + name + ']：http://' + entry.address + ':' + gatewayPort + '/')
    console.log('App 的「连接设置」填写：' + entry.address)
  }
}
console.log('演示时保持本窗口开启。按 Ctrl+C 停止。\n')
