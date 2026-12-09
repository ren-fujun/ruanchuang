import { isAcademicPersonActive } from '../academic-relations.js'
import { anonymousScope, competitionMode, evidenceSource } from '../competition-corpus.js'
import { permitted } from './rag/index.js'

export function mountPolicySearch(app, { requireAuth, retrieve }) {
  app.get('/api/ai/policy-search', requireAuth, async (req, res, next) => {
    try {
      const user = req.user
      if (!['student', 'counselor'].includes(user.role) || !isAcademicPersonActive(user)) {
        return res.status(403).json({ message: '当前账号无法查询政策。' })
      }
      const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''
      const grade = user.role === 'counselor' ? req.query.grade : user.grade
      if (query.length < 2 || query.length > 200 || user.role === 'counselor' && grade && (typeof grade !== 'string' || !/^20\d{2}$/.test(grade))) {
        return res.status(400).json({ message: '请输入 2 至 200 字的关键词，并选择有效的入学年级。' })
      }
      const scope = anonymousScope({
        school: user.school || (competitionMode() ? '本校' : '中南大学'),
        college: user.college || undefined,
        grade: grade || undefined,
      })
      const result = await retrieve(query, { scope, mode: 'lexical', includeReferences: false })
      const items = []
      const documents = new Map()
      for (const excerpt of result.citations || []) {
        if (!excerpt.scope || excerpt.referenceOnly || excerpt.testOnly || excerpt.retired || excerpt.reviewed === false ||
            Date.parse(excerpt.reviewedAt) > Date.now() ||
            excerpt.reviewed !== true && !Number.isFinite(Date.parse(excerpt.reviewedAt)) ||
            !evidenceSource(excerpt) || !permitted(excerpt, scope)) continue
        const key = excerpt.documentId || excerpt.id
        const count = documents.get(key) || 0
        if (count >= 2) continue
        documents.set(key, count + 1)
        items.push({
          id: excerpt.id, title: excerpt.title, excerpt: excerpt.excerpt, source: excerpt.source,
          version: excerpt.policyVersion, reviewedAt: excerpt.reviewedAt, scope: excerpt.scope,
          effectiveFrom: excerpt.effectiveFrom, effectiveUntil: excerpt.effectiveUntil, clauseId: excerpt.clauseId,
        })
      }
      res.set('Cache-Control', 'no-store').json({
        items, scope, status: items.length ? 'matched' : result.engine === 'unavailable' ? result.reason : 'no-match',
      })
    } catch (error) {
      next(error)
    }
  })
}
