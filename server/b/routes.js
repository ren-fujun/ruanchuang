import express from 'express'
import crypto from 'node:crypto'
import { scanRisk } from '../ai/riskAgent.js'
import { mountLeaves } from './leaves.js'
import { mountCollaboration, caseView, canCounselorViewCase } from './collaboration.js'
import { operation } from './operations.js'
import { workflowGuidance } from './policy.js'
import { isCampusFollowUp } from '../campus-guidance.js'
import { assistantModelGuidance } from './assistant-model.js'
import { suggestAppointmentDuration } from './appointment-suggestion.js'
const id = () => crypto.randomUUID(),
  now = () => new Date().toISOString()
export function mountB(app, { db, save, requireAuth }) {
  db.b ||= { cases: [], knowledge: [], conversations: [], audit: [] }
  const state = db.b
  if (
    process.env.B_DEMO === 'true' &&
    !db.users.some((u) => u.id === 'mentor-demo')
  ) {
    db.users.push(
      {
        id: 'mentor-demo',
        role: 'mentor',
        account: 'mentor',
        password: '123456',
        name: '示例导师',
        college: '信息工程学院',
      },
      {
        id: 'academic-demo',
        role: 'academic',
        account: 'academic',
        password: '123456',
        name: '示例教务',
        college: '信息工程学院',
        academicStudentIds: ['stu-lin'],
      },
      {
        id: 'review-demo',
        role: 'counselor',
        account: 'reviewer',
        password: '123456',
        name: '知识审核员',
        knowledgeReviewer: true,
      },
    )
    state.cases.push({
      id: 'case-demo',
      studentId: 'stu-lin',
      studentName: '林知夏',
      college: '信息工程学院',
      mentorId: 'mentor-demo',
      counselorId: 'cou-chen',
      course: '高等数学',
      status: 'pending_contact',
      version: 1,
      result: null,
      records: [],
      createdAt: now(),
    })
    save()
  }
  const r = express.Router()
  r.use(requireAuth)
  r.use((req, res, next) => req.user.disabled ? res.status(403).json({ message: '账号已停用' }) : next())
  const audit = (req, action, target) => {
    state.audit.push({
      id: id(),
      actor: req.user.id,
      action,
      target,
      at: now(),
    })
    save()
  }
  const allowed = (roles) => (req, res, next) =>
    roles.includes(req.user.role)
      ? next()
      : res.status(403).json({ message: '无权访问此业务' })
  const visible = (c, u) =>
    u.role === 'mentor'
      ? c.mentorId === u.id
      : u.role === 'counselor'
        ? canCounselorViewCase(c, u)
        : u.role === 'academic'
          ? Boolean(u.college && c.college === u.college && Array.isArray(u.academicStudentIds) && u.academicStudentIds.includes(c.studentId))
          : false
  const projected = caseView
  mountLeaves(r, { db, save, state, audit })
  mountCollaboration(r, { db, save, state, visible, audit })
  const fail = (res, msg, status = 400) =>
    res.status(status).json({ message: msg })
  r.post('/cases', allowed(['academic']), (req, res) => {
    const { studentId, mentorId, counselorId, course } = req.body || {}
    const student = db.users.find(
      (u) =>
        u.id === studentId &&
        u.role === 'student' &&
        u.college === req.user.college,
    )
    const mentor = db.users.find(
      (u) =>
        u.id === mentorId &&
        u.role === 'mentor' &&
        u.college === req.user.college,
    )
    const counselor = db.users.find(
      (u) => u.id === counselorId && u.role === 'counselor',
    )
    if (
      !student ||
      !Array.isArray(req.user.academicStudentIds) || !req.user.academicStudentIds.includes(studentId) ||
      !mentor ||
      !counselor ||
      !Array.isArray(counselor.studentIds) || !counselor.studentIds.includes(studentId) ||
      !(Array.isArray(student.counselorIds) ? student.counselorIds.includes(counselor.id) : student.counselor === counselor.name) ||
      typeof course !== 'string' ||
      !course.trim() ||
      course.length > 100
    )
      return fail(
        res,
        '请校验学生、导师、辅导员和课程；学生和导师须属于授权学院',
      )
    if (
      state.cases.some(
        (c) =>
          c.studentId === studentId &&
          c.course === course.trim() &&
          c.status !== 'completed',
      )
    )
      return fail(res, '该学生课程已有未结束任务', 409)
    const item = {
      id: id(),
      studentId,
      studentName: student.name,
      college: student.college,
      mentorId,
      counselorId,
      course: course.trim(),
      status: 'pending_contact',
      version: 1,
      records: [],
      result: null,
      createdAt: now(),
    }
    state.cases.push(item)
    audit(req, 'academic_case_created', item.id)
    res.status(201).json({ item: projected(item, req.user) })
  })
  r.get('/cases', allowed(['mentor', 'counselor', 'academic']), (req, res) =>
    res.json({
      items: state.cases
        .filter((c) => visible(c, req.user) && (!c.correctionCancelled || req.user.role === 'academic'))
        .map((c) => projected(c, req.user)),
    }),
  )
  r.post('/cases/:id/events', allowed(['mentor', 'counselor']), (req, res) => {
    const c = state.cases.find(
      (c) => c.id === req.params.id && visible(c, req.user),
    )
    if (!c) return fail(res, '无权访问该学业任务', 403)
    const finish = operation(req, res, state, 'event:' + c.id); if (!finish) return
    const { type, text = '', scheduledAt, version, summary = '', visibility = 'private' } = req.body || {}
    if (version !== c.version) return fail(res, '任务已更新，请刷新后重试', 409)
    if (c.status === 'completed')
      return fail(res, '已结束任务不能追加办理动作', 409)
    if (c.collaboration?.status !== 'agreed') return fail(res, '请先协商并由被指定人确认安排', 409)
    if (!['contact', 'interview', 'remind', 'referral'].includes(type)) return fail(res, '不支持的跟进动作')
    if (!['private', 'shared'].includes(visibility) || typeof summary !== 'string' || summary.length > 500)
      return fail(res, '请检查可见范围与500字以内的协同摘要')
    if (typeof text !== 'string' || !text.trim() || text.length > 2000)
      return fail(res, '请填写不超过2000字的必要工作记录')
    if (
      scheduledAt &&
      (!Number.isFinite(Date.parse(scheduledAt)) ||
        Date.parse(scheduledAt) < Date.now())
    )
      return fail(res, '下次联系时间应晚于当前时间')
    c.records.push({
      id: id(),
      type,
      text: text.trim(),
      visibility,
      summary: summary.trim(),
      scheduledAt: scheduledAt || null,
      at: now(),
      actor: req.user.id,
    })
    if (type === 'contact')
      c.status = c.status === 'pending_contact' ? 'contacted' : c.status
    if (type === 'interview') c.status = 'interviewed'
    if (type === 'remind') c.status = 'awaiting_result'
    if (type === 'referral') {
      const recipient = req.user.id === c.mentorId ? c.counselorId : c.mentorId
      c.referral = { status: 'requested', recipient, at: now() }
      db.notifications.unshift({
        id: id(),
        userId: recipient,
        type: 'system',
        title: '学业事项请求协同支持',
        body: '学业任务需要人工跟进，请查看授权范围内的任务。',
        ticketId: null,
        tone: 'gold',
        at: now(),
        read: false,
      })
    }
    c.version++
    audit(req, type, c.id)
    finish({ item: projected(c, req.user) }); save()
  })
  r.patch('/cases/:id/result', allowed(['academic']), (req, res) => {
    const c = state.cases.find(
      (c) => c.id === req.params.id && visible(c, req.user),
    )
    if (!c) return fail(res, '无权更新', 403)
    if (c.correctionCancelled) return fail(res, '名单更正撤销的事项不能回写结果', 409)
    if (c.version !== req.body.version) return fail(res, '版本冲突', 409)
    if (
      !['passed', 'failed'].includes(req.body.result) ||
      !String(req.body.source || '').trim()
    )
      return fail(res, '需要正式结果及来源说明')
    c.result = {
      value: req.body.result,
      source: String(req.body.source).slice(0, 500),
      at: now(),
      actor: req.user.id,
    }
    c.records.push({
      id: id(),
      type: 'official_result',
      text: c.result.source,
      at: now(),
      actor: req.user.id,
    })
    c.status = req.body.result === 'passed' ? 'completed' : 'pending_contact'
    c.version++
    audit(req, 'official_result', c.id)
    res.json({ item: projected(c, req.user) })
  })
  r.get('/knowledge', allowed(['counselor']), (req, res) =>
    res.json({
      items: state.knowledge.filter(
        (k) => k.authorId === req.user.id || req.user.knowledgeReviewer,
      ),
    }),
  )
  r.post('/knowledge', allowed(['counselor']), (req, res) => {
    const {
      title,
      answer,
      keywords,
      source,
      sourceExcerpt,
      department,
      validUntil,
      parentId,
    } = req.body || {}
    if (
      ![title, answer, source, department].every(
        (v) => typeof v === 'string' && v.trim() && v.length <= 4000,
      ) ||
      (sourceExcerpt !== undefined && (typeof sourceExcerpt !== 'string' || sourceExcerpt.length > 4000)) ||
      !Array.isArray(keywords) ||
      !keywords.length ||
      keywords.length > 20 ||
      !keywords.every(
        (k) => typeof k === 'string' && k.trim().length >= 2 && k.length <= 30,
      ) ||
      !Number.isFinite(Date.parse(validUntil)) ||
      Date.parse(validUntil) <= Date.now()
    )
      return fail(res, '请填写标题、答案、关键词、来源、责任部门及未来有效期')
    const parent = parentId
      ? state.knowledge.find((k) => k.id === parentId)
      : null
    if (parentId && (!parent || parent.authorId !== req.user.id))
      return fail(res, '只能修订本人知识', 403)
    const family = parent?.family || id()
    const item = {
      id: id(),
      family,
      version:
        Math.max(
          0,
          ...state.knowledge
            .filter((k) => k.family === family)
            .map((k) => k.version),
        ) + 1,
      title,
      answer,
      keywords,
      source,
      sourceExcerpt: (sourceExcerpt || '').trim(),
      department,
      validUntil,
      status: 'draft',
      authorId: req.user.id,
      createdAt: now(),
    }
    state.knowledge.push(item)
    audit(req, 'knowledge_draft', item.id)
    res.status(201).json({ item })
  })
  r.post('/knowledge/:id/review', allowed(['counselor']), (req, res) => {
    const k = state.knowledge.find((k) => k.id === req.params.id)
    if (!k) return fail(res, '知识不存在', 404)
    if (!req.user.knowledgeReviewer || k.authorId === req.user.id)
      return fail(res, '需由另一位授权审核人员审核', 403)
    if (k.status !== 'draft') return fail(res, '该版本已审核', 409)
    if (
      !['publish', 'reject'].includes(req.body.action) ||
      !String(req.body.note || '').trim()
    )
      return fail(res, '需提供审核决定和意见')
    if (req.body.action === 'publish' && Date.parse(k.validUntil) <= Date.now())
      return fail(res, '过期版本不能发布')
    if (req.body.action === 'publish')
      state.knowledge
        .filter((x) => x.family === k.family && x.status === 'published')
        .forEach((x) => (x.status = 'superseded'))
    k.status = req.body.action === 'publish' ? 'published' : 'rejected'
    k.review = {
      actor: req.user.id,
      note: String(req.body.note).slice(0, 1000),
      at: now(),
    }
    audit(req, 'knowledge_' + k.status, k.id)
    res.json({ item: k })
  })
  r.post('/knowledge/:id/withdraw', allowed(['counselor']), (req, res) => {
    const k = state.knowledge.find((k) => k.id === req.params.id)
    if (!k || (!req.user.knowledgeReviewer && k.authorId !== req.user.id))
      return fail(res, '无权撤回', 403)
    k.status = 'withdrawn'
    audit(req, 'knowledge_withdraw', k.id)
    res.json({ item: k })
  })
  r.post('/appointment-suggestion', allowed(['student']), async (req, res, next) => {
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : ''
    if (topic.length < 2 || topic.length > 200) return fail(res, '请输入2至200字的预约事项')
    try {
      res.json(await suggestAppointmentDuration(topic))
    } catch (error) {
      next(error)
    }
  })
  const pendingConsultations = new Set()
  r.post('/assistant', allowed(['student']), (req, res, next) => {
    const text = String(req.body?.text || '').trim()
    if (text.length < 2 || text.length > 2000)
      return fail(res, '请输入2至2000字')
    const existing = req.body.conversationId
      ? state.conversations.find(
          (c) => c.id === req.body.conversationId && c.userId === req.user.id,
        )
      : null
    if (req.body.conversationId && !existing)
      return fail(res, '会话不存在或无权访问', 403)
    if (existing && pendingConsultations.has(existing.id))
      return fail(res, '上一条咨询正在处理中，请稍后再试', 409)
    if (existing && existing.turns.length >= 6)
      return fail(res, '本轮对话已结束，请转人工或新建对话', 409)
    const c = existing || { id: id(), userId: req.user.id, turns: [], createdAt: now() }
    const priorTopic = c.last && Object.hasOwn(c.last, 'topic') ? c.last.topic :
      [...c.turns].reverse().map(turn => workflowGuidance(turn, req.user)?.topic).find(Boolean)
    const combined = [...c.turns, text].join('；')
    const risk = scanRisk({ text: combined })
    const guidance = workflowGuidance(text, req.user, priorTopic, c.last?.stage)
    const wantsHuman = /(?:请(?:帮我)?|我(?:想|要|希望|需要)|帮我|^(?:想|要|希望|需要))(?:转(?:接)?|找|联系)(?:一下)?(?:人工|辅导员)|^转(?:接)?人工[吧。！!\s]*$/.test(text)
    const activeKnowledge = state.knowledge.filter(k =>
      k.status === 'published' && Date.parse(k.validUntil) > Date.now(),
    )
    const score = (k) =>
      k.keywords.reduce((n, w) => n + (text.includes(w) ? w.length : 0), 0)
    const matches = activeKnowledge
      .map((k) => ({ k, score: score(k) }))
      .filter((x) => x.score >= 4)
      .sort((a, b) => b.score - a.score)
    const knowledge = matches.length
      ? (!matches[1] || matches[0].score > matches[1].score ? matches[0].k : null)
      : isCampusFollowUp(text) && c.last?.action === 'answer'
        ? activeKnowledge.find(k => k.id === c.last.source?.id)
        : null
    let result = {
      conversationId: c.id,
      summary: combined,
      action: 'handoff',
      topic: null,
      answer: '暂未找到足够可靠的有效资料，可携带对话摘要转交辅导员。',
      source: null,
      risk: risk.level || risk.label,
      engine: 'local-rules',
    }
    if (risk.label === 'high' || risk.level === 'high') {
      result.answer =
        '这条诉求需要优先由人工关注，请联系学校确认的紧急支持渠道。'
      result.action = 'urgent_handoff'
    } else if (guidance?.topic === 'hygiene') {
      result = { ...result, action: 'guidance', ...guidance }
    } else if (wantsHuman) {
      result.answer = '可以转交辅导员。请核对对话摘要，确认后提交。'
    } else if (guidance) {
      result = { ...result, action: 'guidance', ...guidance }
    } else if (risk.level !== 'low') {
      result.answer = '当前情况建议由辅导员进一步核实，可确认提交对话摘要。'
    } else if (knowledge) {
      const k = knowledge
      result = {
        ...result,
        action: 'answer',
        answer: k.answer,
        source: {
          id: k.id,
          title: k.title,
          version: k.version,
          source: k.source,
          excerpt: k.sourceExcerpt || '',
          department: k.department,
          validUntil: k.validUntil,
        },
      }
    }
    const finish = async () => {
      if (!wantsHuman && risk.level === 'low' && (result.action === 'guidance' || result.action === 'handoff')) {
        const interpreted = await assistantModelGuidance(text, priorTopic, guidance, req.user)
        if (interpreted) {
          result = { ...result, ...interpreted, action: 'guidance', engine: 'deepseek+rules' }
        }
      }
      if (result.action === 'guidance') result.policyVersion = '知行桥办理指引 v4'
      c.turns.push(text)
      c.last = result
      if (!existing) state.conversations.push(c)
      save()
      res.json(result)
    }
    pendingConsultations.add(c.id)
    return finish().catch(next).finally(() => pendingConsultations.delete(c.id))
  })
  app.use('/api/b', r)
}
