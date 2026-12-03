import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'

// Fixed offline regression entry; no production data or paid model calls.
const dirs = ['server', 'server/ai', 'server/ai/rag', 'server/b', 'scripts/ai']
const tests = dirs.flatMap(dir => readdirSync(dir).filter(name => /\.test\.(js|mjs)$/.test(name)).map(name => `${dir}/${name}`))
for (const args of [['--test', ...tests], ['node_modules/typescript/bin/tsc', '--noEmit'], ['scripts/e2e/backend-journey.mjs']]) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', env: { ...process.env, DEEPSEEK_API_KEY: '', EMBEDDING_API_KEY: '' } })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
}
