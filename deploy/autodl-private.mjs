import express from 'express'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const roles = ['student', 'counselor', 'academic', 'logistics', 'mentor']
const firstPort = Number(process.env.ZHIXINGQIAO_FIRST_PORT || '15191')
if (!Number.isInteger(firstPort) || firstPort < 1025 || firstPort + roles.length - 1 > 65535) {
  throw new Error('Invalid first portal port')
}
const backendPort = firstPort - 1
const portalHost = process.env.ZHIXINGQIAO_PORTAL_HOST === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1'
process.env.PORT = String(backendPort)
const { commit } = JSON.parse(await readFile(new URL('../release-manifest.json', import.meta.url), 'utf8'))

function proxy(req, res) {
  const headers = { ...req.headers, connection: 'close' }
  delete headers['transfer-encoding']
  const upstream = http.request({
    hostname: '127.0.0.1',
    port: backendPort,
    method: req.method,
    path: req.originalUrl,
    headers,
    timeout: 65_000,
  }, (incoming) => {
    res.writeHead(incoming.statusCode ?? 502, incoming.headers)
    incoming.pipe(res)
  })
  upstream.on('timeout', () => upstream.destroy(new Error('API timeout')))
  upstream.on('error', () => {
    if (res.headersSent) res.destroy()
    else res.status(502).json({ message: 'API unavailable' })
  })
  req.on('aborted', () => upstream.destroy())
  res.on('close', () => upstream.destroy())
  req.pipe(upstream)
}

for (const [index, role] of roles.entries()) {
  const app = express()
  app.disable('x-powered-by')
  const root = fileURLToPath(new URL('../portals/' + role + '/', import.meta.url))
  app.get('/release-version.json', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ commit, role })
  })
  app.use('/api', proxy)
  app.use(express.static(root))
  app.get('*', (_req, res) => res.sendFile('index.html', { root }))
  app.listen(firstPort + index, portalHost)
}
await import('../server/index.js')
