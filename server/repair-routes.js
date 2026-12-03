import {normalizeRepairImages,publicRepairImages} from './repair-images.js'
import crypto from 'node:crypto'
import express from 'express'
import { HYGIENE_CHANNEL, isHygieneOutsideQueue } from './campus-guidance.js'
import {
  REPAIR_STATUS,
  REPAIR_STATUS_LABELS,
  RepairWorkflowError,
  claimRepair,
  coordinateRepair,
  createRepair,
  isRepairResponseOverdue,
  needsRepairCoordination,
  repairResponseDueAt,
  remindRepair,
  respondToRepairObjection,
  submitRepairFeedback,
  submitRepairResult,
} from './repair-workflow.js'
import { REPAIR_LOCATIONS, resolveRepairLocation } from './repair-locations.js'

const REPAIR_TYPES = ['水电', '门窗', '空调采暖', '网络设施', '公共设施', '其他']
const COUNSELOR_ROLES = ['student', 'counselor', 'logistics']

const requestIdOf = (body) =>
  typeof body?.requestId === 'string' ? body.requestId.trim() : ''

const inLogisticsScope = (user, repair) =>
  Array.isArray(user.repairScopes) && user.repairScopes.includes(repair.campus)

const canViewRepair = (user, repair) => {
  if (user.role === 'student') return repair.studentId === user.id
  if (user.role === 'counselor') return repair.counselorId === user.id
  if (user.role === 'logistics') {
    return inLogisticsScope(user, repair) &&
      (!repair.claimantId || repair.claimantId === user.id)
  }
  return false
}

const decorateRepair = (repair) => {
  const now = Date.now()
  return {
    ...repair,
    images: publicRepairImages(repair.images),
    statusLabel: REPAIR_STATUS_LABELS[repair.status] || repair.status,
    minutesUntilClaim: repair.claimDueAt
      ? Math.max(0, Math.ceil((new Date(repair.claimDueAt).getTime() - Date.now()) / 60_000))
      : null,
    claimOverdue:
      repair.status === REPAIR_STATUS.PENDING_ASSIGNMENT &&
      Boolean(repair.claimDueAt) &&
      new Date(repair.claimDueAt).getTime() <= Date.now(),
    responseDueAt: repairResponseDueAt(repair),
    responseOverdue: isRepairResponseOverdue(repair, now),
    needsCoordination: needsRepairCoordination(repair, now),
    terminal: [REPAIR_STATUS.SATISFIED, REPAIR_STATUS.COORDINATED_CLOSED].includes(
      repair.status,
    ),
  }
}

const addNotification = (db, save, {
  userId,
  type,
  title,
  body,
  repairId,
  tone = 'mint',
}) => {
  db.notifications.unshift({
    id: `n-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    type,
    title,
    body,
    at: new Date().toISOString(),
    read: false,
    ticketId: null,
    repairId,
    tone,
  })
  save()
}

export function mountRepairRoutes(
  app,
  { db, save, requireAuth },
) {
  db.repairs ||= []
  const responseMinutes =
    Number.isFinite(Number(process.env.REPAIR_RESPONSE_MINUTES)) &&
    Number(process.env.REPAIR_RESPONSE_MINUTES) >= 0
      ? Number(process.env.REPAIR_RESPONSE_MINUTES)
      : 1440
  const claimMinutes =
    Number.isFinite(Number(process.env.REPAIR_CLAIM_MINUTES)) &&
    Number(process.env.REPAIR_CLAIM_MINUTES) > 0
      ? Number(process.env.REPAIR_CLAIM_MINUTES)
      : 30
  const router = express.Router()
  router.use(requireAuth)

  const fail = (res, error) => {
    if (error instanceof RepairWorkflowError) {
      return res.status(error.status).json({ message: error.message })
    }
    console.error('报修模块处理失败：', error)
    return res.status(500).json({ message: '报修服务暂时不可用，请稍后重试。' })
  }

  const getRepairOr404 = (id, res) => {
    const repair = db.repairs.find((item) => item.id === id)
    if (!repair) {
      res.status(404).json({ message: '没有找到该报修事项。' })
      return null
    }
    return repair
  }

  const fingerprint = (req) => crypto.createHash('sha256').update(JSON.stringify({ action:req.originalUrl.split('?')[0], body:req.body })).digest('hex')

  const replaceRepair = (next, req) => {
    const index = db.repairs.findIndex((repair) => repair.id === next.id)
    if (index < 0) throw new RepairWorkflowError('报修事项不存在', 404)
    next.history.at(-1).requestFingerprint = fingerprint(req)
    db.repairs[index] = next
    save()
    return next
  }

  router.use((req, res, next) => {
    if (!COUNSELOR_ROLES.includes(req.user.role)) {
      return res.status(403).json({ message: '当前身份不能访问报修服务。' })
    }
    next()
  })

  router.get('/meta', (req, res) => {
    res.json({
      repairTypes: REPAIR_TYPES,
      campus: req.user.campus || null,
      locations: REPAIR_LOCATIONS.filter(({ campus }) => db.users.some(user =>
        user.role === 'logistics' && !user.disabled && inLogisticsScope(user, { campus }))),
      responseMinutes,
      claimMinutes,
    })
  })

  router.get('/', (req, res) => {
    const repairs = db.repairs
      .filter((repair) => canViewRepair(req.user, repair))
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .map(decorateRepair)
    res.json({ items: repairs })
  })

  router.get('/:id/images/:imageId',(req,res)=>{
    const repair=db.repairs.find(item=>item.id===req.params.id)
    if(!repair)return res.status(404).json({message:'报修事项不存在。'})
    if(!canViewRepair(req.user,repair))return res.status(403).json({message:'无权查看该报修图片。'})
    const image=repair.images?.find(image=>image.id===req.params.imageId)
    if(!image)return res.status(404).json({message:'图片不存在。'})
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Type':image.type});return res.send(Buffer.from(image.base64,'base64'))
  })
  router.get('/:id', (req, res) => {
    const repair = db.repairs.find((item) => item.id === req.params.id)
    if (!repair) return res.status(404).json({ message: '没有找到该报修事项。' })
    if (!canViewRepair(req.user, repair)) {
      return res.status(403).json({ message: '无权查看该报修事项。' })
    }
    return res.json({ repair: decorateRepair(repair) })
  })

  router.use('/:id/:action', (req, res, next) => {
    if (req.method !== 'POST' || !['claim','result','feedback','respond','remind','coordinate'].includes(req.params.action)) return next()
    const repair = db.repairs.find(item => item.id === req.params.id)
    if (!repair) return res.status(404).json({ message:'没有找到该报修事项。' })
    const roles = { claim:'logistics', result:'logistics', feedback:'student', respond:'logistics', remind:'counselor', coordinate:'counselor' }
    const inScope = req.params.action === 'claim' ? inLogisticsScope(req.user, repair) : canViewRepair(req.user, repair)
    if (req.user.role !== roles[req.params.action] || !inScope || (['result','respond'].includes(req.params.action) && repair.claimantId !== req.user.id)) return res.status(403).json({ message:'无权操作该报修事项。' })
    const id = requestIdOf(req.body)
    const old = id && repair.history.find(entry => entry.requestId === id)
    if (!old) return next()
    if (old.actorId !== req.user.id || !old.requestFingerprint || old.requestFingerprint !== fingerprint(req)) return res.status(409).json({ message:'请求编号已使用，请核对后重新提交。' })
    return res.json({ repair:decorateRepair(repair), duplicate:true })
  })

  router.post('/', (req, res) => {
    if (req.user.role !== 'student') {
      return res.status(403).json({ message: '只有学生可以提交报修。' })
    }
    if (isHygieneOutsideQueue(req.body?.description, req.body?.location)) return res.status(422).json({ message: HYGIENE_CHANNEL })
    if (typeof req.user.campus !== 'string' || !req.user.campus.trim()) return res.status(403).json({ message:'尚未配置所属校区，请联系管理员。' })
    try {
      const key = requestIdOf(req.body)
      const existing = key && db.repairs.find(item => item.history.some(entry => entry.requestId === key))
      if (existing) {
        const prior = existing.history.find(entry => entry.requestId === key)
        if (existing.studentId !== req.user.id || prior.action !== 'created' || !prior.requestFingerprint || prior.requestFingerprint !== fingerprint(req)) return res.status(409).json({ message:'请求编号已使用，请核对后重新提交。' })
        return res.json({ repair:decorateRepair(existing), duplicate:true })
      }
      const counselor = db.users.find(
        (user) =>
          user.role === 'counselor' &&
          user.studentIds?.includes(req.user.id),
      )
      const structuredLocation = req.body?.buildingId && req.body?.room
        ? resolveRepairLocation(req.body.campus, req.body.buildingId, req.body.room)
        : null
      if (req.body?.buildingId && !structuredLocation) {
        return res.status(400).json({ message: '报修地点不在当前校区可办理范围内。' })
      }
      if(req.body?.requireCampusInLocation===true && !structuredLocation && (typeof req.body.location!=='string'||!req.body.location.includes('校区')))return res.status(400).json({message:'请在报修地点中填写校区及具体位置。'})
      const images=normalizeRepairImages(req.body?.images)
      const repair = createRepair({
        repairs: db.repairs,
        student: req.user,
        counselorId: counselor?.id || null,
        repairType: req.body?.repairType,
        location: structuredLocation?.label || req.body?.location,
        description: req.body?.description,
        campus: structuredLocation?.campus || req.user.campus,
        requestId: requestIdOf(req.body),
        claimMinutes,
      })
      repair.images=images
      if (structuredLocation) {
        repair.buildingId = structuredLocation.buildingId
        repair.buildingName = structuredLocation.buildingName
        repair.room = structuredLocation.room
      }
      const exists = db.repairs.some((item) => item.id === repair.id)
      if (!exists) {
        repair.history.at(-1).requestFingerprint = fingerprint(req)
        db.repairs.push(repair)
        save()
        const recipients = db.users.filter(
          (user) => user.role === 'logistics' && inLogisticsScope(user, repair),
        )
        for (const recipient of recipients) {
          addNotification(db, save, {
            userId: recipient.id,
            type: 'repair',
            title: '新的直达报修待领取',
            body: `${repair.location} · ${repair.repairType}，请按责任范围处理。`,
            repairId: repair.id,
            tone: 'gold',
          })
        }
      }
      return res.status(exists ? 200 : 201).json({ repair: decorateRepair(repair) })
    } catch (error) {
      return fail(res, error)
    }
  })

  router.post('/:id/claim', (req, res) => {
    const repair = getRepairOr404(req.params.id, res)
    if (!repair) return
    const requestId = requestIdOf(req.body)
    if (req.user.role !== 'logistics' || !inLogisticsScope(req.user, repair)) {
      return res.status(403).json({ message: '该报修不在你的责任范围。' })
    }
    try {
      const next = replaceRepair(
        claimRepair({
          repair,
          logistics: req.user,
          version: req.body?.version,
          requestId,
        }), req,
      )
      addNotification(db, save, {
        userId: next.studentId,
        type: 'repair',
        title: '后勤已领取报修',
        body: `${next.claimantName} 已领取「${next.repairType}」报修，正在处理。`,
        repairId: next.id,
      })
      return res.json({ repair: decorateRepair(next) })
    } catch (error) {
      return fail(res, error)
    }
  })

  router.post('/:id/result', (req, res) => {
    const repair = getRepairOr404(req.params.id, res)
    if (!repair) return
    const requestId = requestIdOf(req.body)
    try {
      const next = replaceRepair(
        submitRepairResult({
          repair,
          logistics: req.user,
          version: req.body?.version,
          result: req.body?.result,
          requestId,
        }), req,
      )
      addNotification(db, save, {
        userId: next.studentId,
        type: 'repair',
        title: '维修结果待你反馈',
        body: `后勤已提交「${next.repairType}」处理结果，请确认是否解决。`,
        repairId: next.id,
        tone: 'peach',
      })
      return res.json({ repair: decorateRepair(next) })
    } catch (error) {
      return fail(res, error)
    }
  })

  router.post('/:id/feedback', (req, res) => {
    const repair = getRepairOr404(req.params.id, res)
    if (!repair) return
    const requestId = requestIdOf(req.body)
    try {
      const next = replaceRepair(
        submitRepairFeedback({
          repair,
          student: req.user,
          version: req.body?.version,
          decision: req.body?.decision,
          reason: req.body?.reason,
          requestId,
          responseMinutes,
        }), req,
      )
      const recipients = [next.claimantId, next.counselorId].filter(Boolean)
      for (const userId of new Set(recipients)) {
        addNotification(db, save, {
          userId,
          type: next.status === REPAIR_STATUS.SATISFIED ? 'repair' : 'risk',
          title: next.status === REPAIR_STATUS.SATISFIED
            ? '学生已确认维修结果'
            : '学生提出维修异议',
          body: next.status === REPAIR_STATUS.SATISFIED
            ? `${next.location} 的报修已由学生确认。`
            : `${next.location} 的报修被反馈未解决，请查看异议说明。`,
          repairId: next.id,
          tone: next.status === REPAIR_STATUS.SATISFIED ? 'mint' : 'gold',
        })
      }
      return res.json({ repair: decorateRepair(next) })
    } catch (error) {
      return fail(res, error)
    }
  })

  router.post('/:id/respond', (req, res) => {
    const repair = getRepairOr404(req.params.id, res)
    if (!repair) return
    const requestId = requestIdOf(req.body)
    try {
      const next = replaceRepair(
        respondToRepairObjection({
          repair,
          logistics: req.user,
          version: req.body?.version,
          response: req.body?.response,
          requestId,
        }), req,
      )
      for (const userId of [next.studentId, next.counselorId].filter(Boolean)) {
        addNotification(db, save, {
          userId,
          type: 'repair',
          title: '后勤已补充异议说明',
          body: `${next.location} 的异议已收到后勤书面回应，待辅导员协调。`,
          repairId: next.id,
          tone: 'blue',
        })
      }
      return res.json({ repair: decorateRepair(next) })
    } catch (error) {
      return fail(res, error)
    }
  })

  router.post('/:id/remind', (req, res) => {
    const repair = getRepairOr404(req.params.id, res)
    if (!repair) return
    const requestId = requestIdOf(req.body)
    try {
      const next = replaceRepair(
        remindRepair({
          repair,
          counselor: req.user,
          version: req.body?.version,
          note: req.body?.note,
          requestId,
        }), req,
      )
      for (const userId of [next.claimantId, next.studentId].filter(Boolean)) {
        addNotification(db, save, {
          userId,
          type: 'repair',
          title: '辅导员提醒跟进报修',
          body: next.history.at(-1)?.detail || '请及时查看报修进展。',
          repairId: next.id,
          tone: 'gold',
        })
      }
      return res.json({ repair: decorateRepair(next) })
    } catch (error) {
      return fail(res, error)
    }
  })

  router.post('/:id/coordinate', (req, res) => {
    const repair = getRepairOr404(req.params.id, res)
    if (!repair) return
    const requestId = requestIdOf(req.body)
    try {
      const next = replaceRepair(
        coordinateRepair({
          repair,
          counselor: req.user,
          version: req.body?.version,
          conclusion: req.body?.conclusion,
          followUp: req.body?.followUp,
          owner: req.body?.owner,
          dueAt: req.body?.dueAt,
          requestId,
        }), req,
      )
      for (const userId of [next.studentId, next.claimantId].filter(Boolean)) {
        addNotification(db, save, {
          userId,
          type: 'repair',
          title: '报修异议已协调结案',
          body: `辅导员已记录协调结论与后续安排：${next.coordination.conclusion}`,
          repairId: next.id,
          tone: 'mint',
        })
      }
      return res.json({ repair: decorateRepair(next) })
    } catch (error) {
      return fail(res, error)
    }
  })

  app.use('/api/repairs', router)
}
