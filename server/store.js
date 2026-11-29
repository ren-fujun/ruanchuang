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
const writeSnapshot = () => {
  const temp = `${dataFile}.tmp`
  fs.writeFileSync(temp, JSON.stringify(db, null, 2), 'utf8')
  fs.renameSync(temp, dataFile)
}
export const save = () => {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    writeSnapshot()
  }, 20)
}

export const saveNow = () => {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  writeSnapshot()
}

export { dataFile }
