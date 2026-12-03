import fs from 'node:fs'
import path from 'node:path'
import { hashPassword } from '../../server/trial-auth.js'

const file = process.argv[2]
if (!file) throw new Error('用法：node scripts/ops/migrate-passwords.mjs <store.json>')
const target = path.resolve(file)
const backup = `${target}.backup-${new Date().toISOString().replace(/[:.]/g, '-')}`
const data = JSON.parse(fs.readFileSync(target, 'utf8'))
if (!Array.isArray(data.users)) throw new Error('数据文件缺少 users 数组。')
const resetRequired = []
let migrated = 0
for (const user of data.users) {
  if (typeof user.password !== 'string') continue
  if (typeof user.passwordHash === 'string' && /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(user.passwordHash)) {
    // Preserve an already configured hash instead of an obsolete plaintext field.
  } else if (user.password.length >= 10 && user.password.length <= 256) {
    user.passwordHash = hashPassword(user.password)
    migrated++
  } else {
    user.mustChangePassword = true
    resetRequired.push(user.account || user.id || '(unknown)')
  }
  delete user.password
}
// Existing bearer sessions must not survive credential migration.
data.sessions = []
fs.copyFileSync(target, backup, fs.constants.COPYFILE_EXCL)
const temp = `${target}.migration-tmp`
try {
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), { encoding: 'utf8', flag: 'wx' })
  fs.renameSync(temp, target)
} catch (error) {
  try { fs.rmSync(temp, { force: true }) } catch {}
  throw error
}
console.log(JSON.stringify({ migrated, resetRequired, backup }, null, 2))
