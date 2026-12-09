import { isAcademicPersonActive } from '../academic-relations.js'

export const focusAreas = ['academic', 'leave', 'appointment', 'repair', 'ticket']
const styles = ['concise', 'warm', 'detailed']
const emptyProfile = { enabled: false, style: 'concise', focus: 'academic', playbooks: [], version: 0 }

export function personalProfile(db, userId) {
  return (db.aiPersonalProfiles || []).find(profile => profile.userId === userId) || emptyProfile
}

export function taskArea(text) {
  if (/报修|维修|后勤/.test(text)) return 'repair'
  if (/请假|销假/.test(text)) return 'leave'
  if (/预约|面谈|约谈|签字/.test(text)) return 'appointment'
  if (/学业|挂科|补考|预警|导师/.test(text)) return 'academic'
  return 'ticket'
}

export function publicProfile(profile) {
  const { enabled, style, focus, playbooks, version } = profile
  return { enabled, style, focus, playbooks, version }
}

export function mountPersonalProfile(app, { db, save, requireAuth }) {
  const allowed = (req, res, next) => {
    if (!['student', 'counselor'].includes(req.user.role) || !isAcademicPersonActive(req.user)) {
      return res.status(403).json({ message: '当前账号无法使用个人记忆。' })
    }
    next()
  }
  app.get('/api/ai/personal-profile', requireAuth, allowed, (req, res) =>
    res.set('Cache-Control', 'no-store').json(publicProfile(personalProfile(db, req.user.id))))

  app.put('/api/ai/personal-profile', requireAuth, allowed, (req, res) => {
    const { enabled, style, focus, playbooks, version } = req.body || {}
    if (typeof enabled !== 'boolean' || !styles.includes(style) || !focusAreas.includes(focus) ||
        !Array.isArray(playbooks) || playbooks.length > focusAreas.length || !Number.isSafeInteger(version)) {
      return res.status(400).json({ message: '请检查偏好、分类和记忆条目。' })
    }
    const byArea = new Map()
    for (const entry of playbooks) {
      if (!focusAreas.includes(entry?.area) || byArea.has(entry.area) ||
          typeof entry.text !== 'string' || !entry.text.trim() || entry.text.length > 240) {
        return res.status(400).json({ message: '每类可保存一条经验，最多 240 字。' })
      }
      byArea.set(entry.area, entry.text.trim())
    }
    if (personalProfile(db, req.user.id).version !== version) {
      return res.status(409).json({ message: '个人记忆已更新，请刷新页面后再保存。' })
    }
    const profile = {
      userId: req.user.id, enabled, style, focus, version: version + 1,
      playbooks: [...byArea].map(([area, text]) => ({ area, text })),
    }
    db.aiPersonalProfiles = [...(db.aiPersonalProfiles || []).filter(saved => saved.userId !== req.user.id), profile]
    save()
    res.json(publicProfile(profile))
  })
}
