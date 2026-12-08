import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {isAcademicPersonActive} from './academic-relations.js'
import { competitionMode } from './competition-corpus.js'

const directory = fileURLToPath(new URL('./knowledge-files/files/', import.meta.url))
function loadCatalog() {
  try {
    return JSON.parse(fs.readFileSync(new URL('./knowledge-files/catalog.json', import.meta.url), 'utf8'))
  } catch (error) {
    // The anonymous release bundle deliberately excludes the source files.
    if (error.code === 'ENOENT') return []
    throw error
  }
}
const catalog = loadCatalog()
const requestPattern = /申请表|表格|模板|表单|下载|这个表|那个表/
const topicPattern = /综测|综合测评|综合素质|加减分|加分|减分|德美劳|德育|体育/
const allowed = (item, user) => isAcademicPersonActive(user) && ['student', 'counselor'].includes(user.role) &&
  (user.school || '中南大学') === item.school && user.college === item.college &&
  (user.role === 'counselor' || ((!user.educationLevel || user.educationLevel === 'undergraduate') && item.grades.includes(String(user.grade || '').replace(/\D/g, ''))))
const publicFile = ({storageFile, topics, provenance, ...item}) => ({...item, downloadUrl: `/api/knowledge-files/${encodeURIComponent(item.id)}/download`})

// Match registered templates using user-authored text, never a model-generated path or URL.
export function suggestedKnowledgeFiles(user, text, previousTexts = []) {
  if (competitionMode()) return []
  if (!requestPattern.test(text) || /(?:不需要|不要|不用).{0,8}(?:申请表|表格|模板|表单|下载)/.test(text)) return []
  if (/其他学院|别的学院|不是计算机学院|就业|请假|报修|学籍|转专业|贷款|毕业|奖学金|助学金|成绩复核/.test(text)) return []
  const explicitCollege = text.match(/(?:我是|我在|我属于|我来自)([^，。；？\s]{2,20}学院)/)?.[1]
  const explicitGrade = text.match(/(20\d{2})级/)?.[1]
  if (explicitCollege && !explicitCollege.endsWith(user.college || '\0') || explicitGrade && explicitGrade !== String(user.grade || '').replace(/\D/g, '')) return []
  const query = topicPattern.test(text) ? text : (topicPattern.test(previousTexts.at(-1) || '') ? previousTexts.at(-1) : '')
  if (!query) return []
  const selectedTopics = catalog.flatMap(item => item.topics).filter(t => query.includes(t))
  return catalog.filter(item => allowed(item, user) && (!selectedTopics.length || item.topics.some(t => selectedTopics.includes(t)))).map(publicFile)
}

export function mountKnowledgeFiles(app, {requireAuth}) {
  const authorize = (req, res, next) => {
    if (!isAcademicPersonActive(req.user) || !['student', 'counselor'].includes(req.user.role)) return res.status(403).json({code:'KNOWLEDGE_FILE_FORBIDDEN',message:'该身份无权访问申请表资料。'})
    next()
  }
  app.get('/api/knowledge-files', requireAuth, authorize, (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    if (competitionMode()) return res.json({ items: [] })
    if (req.query.q !== undefined && (typeof req.query.q !== 'string' || req.query.q.length > 500)) return res.status(400).json({code:'INVALID_FILE_QUERY',message:'检索文字最多500字。'})
    const items = req.query.q ? suggestedKnowledgeFiles(req.user, req.query.q) : catalog.filter(item => allowed(item, req.user)).map(publicFile)
    res.json({items})
  })
  app.get('/api/knowledge-files/:id/download', requireAuth, authorize, (req, res) => {
    if (competitionMode()) {
      return res.status(410).set('Cache-Control', 'no-store').json({
        code: 'KNOWLEDGE_DOWNLOAD_DISABLED', message: '原文件下载已关闭，可核对回答中的资料摘录。'
      })
    }
    const item = catalog.find(item => item.id === req.params.id && allowed(item, req.user))
    if (!item) return res.status(404).json({code:'KNOWLEDGE_FILE_NOT_FOUND',message:'文件不存在或不适用于当前账号。'})
    let bytes
    try {
      if (!/^[a-z0-9-]+\.docx$/.test(item.storageFile)) throw Error('Invalid registered file')
      bytes = fs.readFileSync(path.join(directory, item.storageFile))
      if (bytes.length !== item.bytes || crypto.createHash('sha256').update(bytes).digest('hex') !== item.sha256) throw Error('File integrity mismatch')
    } catch {
      return res.status(503).json({code:'KNOWLEDGE_FILE_UNAVAILABLE',message:'文件暂不可用，请联系老师确认。'})
    }
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
    res.attachment(item.fileName).type(item.mediaType).send(bytes)
  })
}
