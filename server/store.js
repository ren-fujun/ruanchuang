import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { seedData } from './seed.js'
import { normalizeDepartmentReferences } from './departments.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dataDir = path.join(__dirname, 'data')
const dataFile = process.env.ZHIHUI_DATA_FILE
  ? path.resolve(process.env.ZHIHUI_DATA_FILE)
  : path.join(dataDir, 'store.json')

const ensureLoaded = () => {
  fs.mkdirSync(path.dirname(dataFile), { recursive: true })
  if (fs.existsSync(dataFile)) {
    try {
      const raw = fs.readFileSync(dataFile, 'utf8')
      const parsed = JSON.parse(raw)
      if (parsed && Array.isArray(parsed.tickets) && Array.isArray(parsed.users)) {
        normalizeDepartmentReferences(parsed)
        return parsed
      }
      throw new Error('数据结构不完整')
    } catch (error) {
      throw new Error(`读取数据失败，已保留原文件，请检查或恢复备份：${error.message}`)
    }
  }
  const initial = seedData()
  fs.mkdirSync(path.dirname(dataFile), { recursive: true })
  fs.writeFileSync(dataFile, JSON.stringify(initial, null, 2), 'utf8')
  return initial
}

export const db = ensureLoaded()

let saveTimer = null
let quarantined = false
let requestedRevision = 0
let persistedRevision = 0
const diagnosticsFile = process.env.ZHIHUI_STORE_DIAGNOSTICS
const diagnostic = (event, extra = {}) => {
  if (!diagnosticsFile) return
  try {
    fs.mkdirSync(path.dirname(diagnosticsFile), { recursive: true })
    fs.appendFileSync(diagnosticsFile, `${JSON.stringify({ event, pid: process.pid, at: new Date().toISOString(), requestedRevision, persistedRevision, ...extra })}\n`, 'utf8')
  } catch {}
}
const persist = () => {
  const revision = requestedRevision
  diagnostic('write_start')
  try {
    writeSnapshot()
    persistedRevision = Math.max(persistedRevision, revision)
    lastErrorCode = null
    diagnostic('write_success')
  } catch (cause) {
    lastErrorCode = /^[A-Z0-9_]+$/.test(cause.code || '') ? cause.code : 'WRITE_FAILED'
    diagnostic('write_failure', { code: lastErrorCode })
    throw Object.assign(new Error('保存数据失败'), { code: lastErrorCode })
  }
}
const writeSnapshot = () => {
  const temp = `${dataFile}.tmp`
  fs.writeFileSync(temp, JSON.stringify(db, null, 2), 'utf8')
  fs.renameSync(temp, dataFile)
}
export const save = () => {
  if (quarantined) throw Object.assign(new Error('存储服务不可用'), {code: 'STORAGE_UNAVAILABLE'})
  requestedRevision++
  if (saveTimer) clearTimeout(saveTimer)
  schedulePersist(0)
}
const schedulePersist = (attempt) => {
  saveTimer = setTimeout(() => {
    saveTimer = null
    try { persist() } catch {
      console.error('STORE_WRITE_FAILED', lastErrorCode)
      if (attempt < 3 && ['EPERM', 'EACCES', 'EBUSY'].includes(lastErrorCode)) {
        diagnostic('write_retry', { attempt: attempt + 1, code: lastErrorCode })
        schedulePersist(attempt + 1)
      }
    }
  }, attempt === 0 ? 20 : 50 * 2 ** (attempt - 1))
}

export const saveNow = () => {
  if (quarantined) throw Object.assign(new Error('存储服务不可用'), {code: 'STORAGE_UNAVAILABLE'})
  requestedRevision++
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  persist()
}

const flushOnExit = () => {
  if (quarantined || requestedRevision <= persistedRevision) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  try { persist() } catch { process.exitCode = 1; console.error('STORE_WRITE_FAILED', lastErrorCode) }
}
process.on('exit', () => { flushOnExit(); diagnostic('process_exit') })
process.on('SIGTERM', () => { flushOnExit(); process.exit(process.exitCode || 0) })
process.on('SIGINT', () => { flushOnExit(); process.exit(process.exitCode || 0) })

let lastErrorCode = null
export const storageStatus = () => ({ requestedRevision, persistedRevision, lastErrorCode, quarantined })

export { dataFile }

// Confirm the existing revision before acknowledging an HTTP mutation.
// Failure quarantines memory: never serve or later flush an unconfirmed snapshot.
export const flushPending = () => {
  if (quarantined) throw Object.assign(new Error('存储服务不可用'), { code: 'STORAGE_UNAVAILABLE' })
  if (requestedRevision <= persistedRevision) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = null
  try { persist() } catch (error) { quarantined = true; diagnostic('storage_quarantined'); throw error }
}
