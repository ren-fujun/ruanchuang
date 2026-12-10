import { createRequestId } from '../../lib/requestId'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { ChangeEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Check,
  CheckCircle2,
  ChevronRight,
  FileImage,
  FileText,
  GraduationCap,
  HeartHandshake,
  ImagePlus,
  ListChecks,
  LoaderCircle,
  MapPin,
  Mic,
  MoreHorizontal,
  PencilLine,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Wifi,
  Wrench,
  X,
} from 'lucide-react'
import { api, getToken } from '../../lib/api'
import { useToast } from '../../context/ToastContext'
import type { PrecheckResult, Ticket } from '../../types'
import { PageHeader } from '../../components/layout/AppShell'
import { RiskBadge } from '../../components/ui'
import './student-intake.css'

const categoryOptions = [
  { name: '宿舍生活', icon: BedDouble, tone: 'sage',
    guide: '说明宿舍里遇到的情况、持续了多久，以及对生活的影响。',
    example: '这周宿舍楼下连续几晚有噪声，影响休息，想请老师帮忙协调。' },
  { name: '校园设施', icon: Wrench, tone: 'peach',
    guide: '写清设施的位置、出现的问题和对使用的影响。',
    example: '图书馆二楼东侧的饮水机今天一直不出水，请帮忙联系工作人员查看。' },
  { name: '学籍教务', icon: FileText, tone: 'lilac',
    guide: '说明要办理的事项、用途，以及需要办好的时间。',
    example: '我下周实习报到需要一份盖章的在读证明，想确认去哪里办、要带什么材料。' },
  { name: '奖助资助', icon: GraduationCap, tone: 'yellow',
    guide: '写下申请的项目、目前办理到哪一步，以及需要确认的问题。',
    example: '我正在准备助学金申请，系统显示还需补交材料，想确认缺哪一项。' },
  { name: '心理支持', icon: HeartHandshake, tone: 'rose',
    guide: '只写你愿意分享的感受，也可以直接说希望得到怎样的支持。',
    example: '最近备考时很难放松，想和老师单独聊聊，可以帮我约个时间吗？' },
  { name: '安全保卫', icon: Shield, tone: 'sage',
    guide: '描述发现的情况、时间和大致位置。有眼前的危险，请立即向现场人员求助。',
    example: '今天傍晚看到东门通道被杂物挡住，行人需要绕到车道上，希望有人协调清理。' },
  { name: '网络服务', icon: Wifi, tone: 'blue',
    guide: '说明在哪儿、用什么设备上网，以及连接时看到的提示。',
    example: '今天下午在教学楼，手机能连校园网，电脑却反复跳回登录页，该怎么处理？' },
  { name: '其他', icon: MoreHorizontal, tone: 'neutral',
    guide: '说明想办什么事、已经问过哪里，以及还缺哪一步帮助。',
    example: '我想借一间教室办社团例会，已经问过班委，还想确认该找哪位老师申请。' },
]

const generalGuidance = {
  guide: '写下你想办的事，以及希望得到的帮助。选好类型后可以查看对应示例。',
  example: '我有一项手续快到截止时间了，还不清楚下一步该找谁，可以帮我确认吗？',
}

const locations = ['学生公寓', '图书馆', '教学楼', '线上咨询']
const urgencyOptions = [
  { key: 'normal', label: '普通' },
  { key: 'high', label: '较急' },
  { key: 'urgent', label: '紧急' },
]

const formatSize = (bytes: number) => {
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function NewTicket() {
  const [searchParams] = useSearchParams()
  return <NewTicketForm key={searchParams.toString()} searchParams={searchParams} />
}

function NewTicketForm({ searchParams }: { searchParams: URLSearchParams }) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const requestedCategory = searchParams.get('category')
  // 校园服务是办事指南的分类，诉求表单中归入“其他”。
  const initialCategory = requestedCategory === '校园服务' ? '其他' : requestedCategory
  const hint = searchParams.get('hint')
  const draftKey = `zhihui_student_draft_${getToken().slice(-10) || 'guest'}`
  const [savedDraft] = useState(() => {
    try { return JSON.parse(localStorage.getItem(draftKey) || 'null') as { entry?: string; category?: string; text?: string; location?: string; urgency?: string; studentFlaggedHighRisk?: boolean } | null }
    catch { return null }
  })
  const entry = searchParams.toString()
  const resumingEntry = savedDraft?.entry === entry
  const startingCategory = resumingEntry ? savedDraft?.category : initialCategory || savedDraft?.category
  const [step, setStep] = useState(1)
  const [category, setCategory] = useState(
    categoryOptions.find((item) => item.name === startingCategory)?.name || '智能识别',
  )
  const [text, setText] = useState(resumingEntry ? savedDraft?.text || '' : searchParams.get('description') || savedDraft?.text || '')
  const showGuideHint = Boolean(hint && category === initialCategory)
  const guidance = showGuideHint && requestedCategory === '校园服务'
    ? { guide: '说明你在办理这项校园服务时遇到的具体问题，以及还需要哪一步帮助。', example: `关于“${hint}”，我已经看过办事指南，想再确认需要准备哪些材料。` }
    : categoryOptions.find(item => item.name === category) ?? generalGuidance
  const [location, setLocation] = useState(savedDraft?.location || '')
  const [urgency, setUrgency] = useState(savedDraft?.urgency || 'normal')
  const [studentFlaggedHighRisk, setHighRisk] = useState(savedDraft?.studentFlaggedHighRisk === true)
  const [attachments, setAttachments] = useState<{ name: string; type: string; size: string }[]>([])
  const [precheck, setPrecheck] = useState<PrecheckResult | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [precheckUnavailable, setPrecheckUnavailable] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState<Ticket | null>(null)
  const [submissionMessage, setSubmissionMessage] = useState('')
  const [resolved, setResolved] = useState(false)
  const [error, setError] = useState('')
  const [recognizing, setRecognizing] = useState(false)
  const recognitionRef = useRef<any>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const submission = useRef<{ payload: string; id: string } | null>(null)
  const submitLock = useRef(false)

  useEffect(() => {
    if (step === 1 && (text || location || category !== '智能识别' || urgency !== 'normal' || studentFlaggedHighRisk)) {
      localStorage.setItem(draftKey, JSON.stringify({ entry, category, text, location, urgency, studentFlaggedHighRisk, savedAt: Date.now() }))
    } else if (step === 1) {
      localStorage.removeItem(draftKey)
    }
  }, [draftKey, entry, category, text, location, urgency, studentFlaggedHighRisk, step])

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.()
      } catch {
        // noop
      }
    }
  }, [])

  const startAnalysis = async () => {
    if (text.trim().length < 6) {
      setError('再多说一点点吧，至少 6 个字，AI 才能理解发生了什么。')
      return
    }
    setError('')
    setStep(2)
    setAnalyzing(true)
    setPrecheck(null)
    setPrecheckUnavailable(false)
    try {
      const [result] = await Promise.all([
        api.precheck({ text, category, location }),
        new Promise((resolve) => window.setTimeout(resolve, 1100)),
      ])
      setPrecheck(result)
    } catch (err: any) {
      setError(err?.message || 'AI 预检暂时不可用，你可以重试，或核对后以人工草稿提交。')
      setPrecheckUnavailable(true)
      toast('AI 预检暂时不可用，表单已保留。', 'info')
    } finally {
      setAnalyzing(false)
    }
  }

  const submitTicket = async () => {
    if (submitLock.current) return
    if (text.trim().length < 6) {
      setError('请至少填写 6 个字，说明需要什么帮助。')
      return
    }
    submitLock.current = true
    setSubmitting(true)
    setError('')
    try {
      const details = {
        description: text,
        category: precheck?.analysis.category || (category === '智能识别' ? '其他' : category),
        location: location || '未填写地点',
        urgency: studentFlaggedHighRisk ? 'urgent' : precheck?.analysis.urgency || urgency,
        attachments,
        title: text.replace(/\s+/g, '').slice(0, 24),
        studentFlaggedHighRisk,
        ...(studentFlaggedHighRisk && { useLlm: false as const }),
      }
      const payload = JSON.stringify(details)
      if (submission.current?.payload !== payload) submission.current = { payload, id: createRequestId() }
      const result = await api.createTicket({ ...details, clientRequestId: submission.current.id })
      setSubmitted(result.ticket)
      setSubmissionMessage(result.message)
      localStorage.removeItem(draftKey)
      setStep(3)
      toast(result.message, 'success')
      window.dispatchEvent(new CustomEvent('zhihui:refresh-unread'))
    } catch (err: any) {
      setError(err?.message || '提交失败，请稍后再试。')
      toast(err?.message || '提交失败，请稍后再试。', 'error')
    } finally {
      submitLock.current = false
      setSubmitting(false)
    }
  }

  const handleFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []).slice(0, 4 - attachments.length)
    const mapped = files.map((file) => ({
      name: file.name,
      type: file.type.startsWith('video') ? 'video' : 'image',
      size: formatSize(file.size),
    }))
    setAttachments((current) => [...current, ...mapped].slice(0, 4))
    event.target.value = ''
    if (mapped.length) toast(`已添加 ${mapped.length} 个附件`, 'info')
  }

  const toggleVoice = () => {
    if (recognizing) {
      recognitionRef.current?.stop?.()
      setRecognizing(false)
      return
    }
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SpeechRecognition) {
      toast('当前浏览器暂不支持语音识别，请先用文字描述。', 'error')
      return
    }
    try {
      const recognition = new SpeechRecognition()
      recognition.lang = 'zh-CN'
      recognition.continuous = false
      recognition.interimResults = true
      recognition.onresult = (event: any) => {
        let transcript = ''
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          transcript += event.results[index][0].transcript
        }
        if (transcript) setText((current) => `${current}${current ? ' ' : ''}${transcript}`)
      }
      recognition.onerror = () => {
        setRecognizing(false)
        toast('没有听清，可以再试一次或直接打字。', 'error')
      }
      recognition.onend = () => setRecognizing(false)
      recognitionRef.current = recognition
      recognition.start()
      setRecognizing(true)
      toast('正在聆听，请开始说话…', 'info')
    } catch {
      toast('麦克风暂时不可用，请检查浏览器权限。', 'error')
    }
  }

  const resetToForm = () => {
    setStep(1)
    setPrecheck(null)
    setError('')
  }

  return (
    <div className="page new-ticket-page">
      <PageHeader title={step === 3 ? '提交完成' : '发起诉求'} />

      {step < 3 && (
        <div className="wizard-steps" aria-label="诉求提交步骤">
          <div className={`wizard-step ${step >= 1 ? 'active' : ''} ${step > 1 ? 'done' : ''}`} aria-current={step === 1 ? 'step' : undefined}>
            <span aria-hidden="true">{step > 1 ? <Check size={14} /> : <PencilLine size={14} />}</span>
            <em>描述情况</em>
          </div>
          <i className="wizard-line" />
          <div className={`wizard-step ${step >= 2 ? 'active' : ''}`} aria-current={step === 2 ? 'step' : undefined}>
            <span aria-hidden="true"><ListChecks size={14} /></span>
            <em>AI 预检</em>
          </div>
          <i className="wizard-line" />
          <div className="wizard-step">
            <span aria-hidden="true"><CheckCircle2 size={14} /></span>
            <em>提交</em>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="wizard-body enter-up">
          <section className="wizard-intro">
            <span className="intake-intro-icon"><PencilLine size={23} aria-hidden="true" /></span>
            <h2>诉求内容</h2>
            <p id="intake-writing-guide" className="intake-intro-copy" aria-live="polite">{guidance.guide}</p>

            {showGuideHint && (
              <div className="hint-banner">
                <Sparkles size={14} />
                正在查看「{hint}」
              </div>
            )}
          </section>

          <section className="form-block">
            <div className="form-label-row">
              <h2 id="intake-category-label">选择类型</h2>

            </div>
            <div className="category-grid" role="group" aria-labelledby="intake-category-label">
              {categoryOptions.map(({ name, icon: Icon, tone }) => (
                <button
                  key={name}
                  type="button"
                  className={category === name ? 'active' : ''}
                  aria-pressed={category === name}
                  onClick={() => setCategory(category === name ? '智能识别' : name)}
                >
                  <span className={`intake-category-icon tone-${tone}`}><Icon size={19} aria-hidden="true" /></span>
                  <strong>{name}</strong>
                  {category === name && <i className="cat-check"><Check size={10} /></i>}
                </button>
              ))}
            </div>
          </section>

          <section className="form-block">
            <div className="form-label-row">
              <label htmlFor="intake-description">详细说明</label>

            </div>
            <aside className="intake-privacy-reminder" role="note"><Shield size={16} aria-hidden="true"/><span>温馨提醒：请勿填写身份证号、银行卡号等敏感信息。</span></aside>
            <div className={`composer ${text ? 'has-text' : ''}`}>
              <textarea
                id="intake-description"
                value={text}
                maxLength={800}
                onChange={(event) => {
                  setText(event.target.value)
                  setError('')
                }}
                aria-describedby="intake-writing-guide"
                placeholder={`例如：${guidance.example}`}
              />
              <div className="composer-tools">
                <button
                  type="button"
                  className={`voice-button ${recognizing ? 'recording' : ''}`}
                  onClick={toggleVoice}
                >
                  {recognizing ? <span className="voice-bars"><i /><i /><i /><i /></span> : <Mic size={16} />}
                  {recognizing ? '正在聆听…' : '语音描述'}
                </button>

              </div>
            </div>
          </section>

          <section className="form-block">
            <div className="form-label-row">
              <label htmlFor="intake-location">事发地点</label>
              <span>选填</span>
            </div>
            <div className="input-wrap">
              <MapPin size={17} />
              <input
                id="intake-location"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="楼栋 / 教室 / 线上"
              />
              {location && (
                <button type="button" className="input-clear" aria-label="清空地点" onClick={() => setLocation('')}>
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="location-chips">
              {locations.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={location === item ? 'active' : ''}
                  aria-pressed={location === item}
                  onClick={() => setLocation(location === item ? '' : item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </section>

          <section className="form-block">
            <div className="form-label-row">
              <h2 id="intake-urgency-label">紧急程度</h2>
            </div>
            <div className="urgency-selector" role="group" aria-labelledby="intake-urgency-label">
              {urgencyOptions.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`${item.key} ${urgency === item.key ? 'active' : ''}`}
                  aria-pressed={urgency === item.key}
                  onClick={() => setUrgency(item.key)}
                >
                  <span className="urgency-radio"><i /></span>
                  <strong>{item.label}</strong>
                </button>
              ))}
            </div>
            <label className="student-high-risk">
              <input type="checkbox" checked={studentFlaggedHighRisk} onChange={event => setHighRisk(event.target.checked)} />
              <span>标记为高危，请辅导员尽快查看</span>
            </label>
            {studentFlaggedHighRisk && <p className="student-high-risk-help" role="status">
              如有人身危险，请立即求助，不要等待平台回复。
            </p>}
          </section>

          <section className="form-block">
            <div className="form-label-row">
              <h2>现场图片 / 视频</h2>
              <span>选填</span>
            </div>
            <div className="attachment-row">
              {attachments.map((file, index) => (
                <div className="attachment-tile" key={`${file.name}-${index}`}>
                  <FileImage size={18} />
                  <span>{file.name}</span>
                  <small>{file.size}</small>
                  <button
                    type="button"
                    onClick={() => setAttachments((current) => current.filter((_, i) => i !== index))}
                    aria-label="移除附件"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
              {attachments.length < 4 && (
                <button type="button" className="attachment-add" onClick={() => fileRef.current?.click()}>
                  <ImagePlus size={20} />
                  <span>添加</span>
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*,video/*"
                multiple
                hidden
                onChange={handleFiles}
              />
            </div>
          </section>

          {error && <div className="form-error">{error}</div>}



          <div className="wizard-actions">
            <button className="primary-button" type="button" disabled={submitting}
              onClick={studentFlaggedHighRisk ? () => void submitTicket() : startAnalysis}>
              {studentFlaggedHighRisk ? (submitting ? '正在提交…' : '提交高危诉求') : <><Sparkles size={17} />让 AI 先看看</>}
            </button>

          </div>
        </div>
      )}

      {step === 2 && (
        <div className="wizard-body ai-review-body enter-up">
          {analyzing ? (
            <section className="ai-scanning">
              <span className="intake-intro-icon"><ListChecks size={27} aria-hidden="true" /></span>
              <h2>正在读懂你的诉求…</h2>
              <p>识别类型、风险与可协助的部门。</p>
            </section>
          ) : precheck?.outsideQueue ? (
            <section className="precheck-unavailable card">
              <h2>请通过后勤渠道反馈</h2>
              <p>{precheck.answer}</p>
              <button className="secondary-button" type="button" onClick={() => setStep(1)}>返回修改描述</button>
            </section>
          ) : precheckUnavailable || !precheck ? (
            <section className="precheck-unavailable card">
              <div className="ai-badge"><Sparkles size={13} /> AI 暂时未能完成预检</div>
              <h2>你的描述已经为你保留</h2>
              <p>{error || '你可以稍后重试，也可以核对当前填写内容后，以人工草稿提交。辅导员会在审核时复核分类和风险。'}</p>
              <div className="review-actions">
                <button className="secondary-button" type="button" onClick={() => { setStep(1); setError('') }}>
                  <ArrowLeft size={16} /> 返回修改
                </button>
                <button className="secondary-button" type="button" onClick={startAnalysis} disabled={analyzing}>
                  <Sparkles size={16} /> 重试预检
                </button>
                <button className="primary-button" type="button" onClick={submitTicket} disabled={submitting}>
                  {submitting ? '正在提交…' : '核对后提交草稿'}
                </button>
              </div>
            </section>
          ) : (
            <>
              <section className={`ai-result-hero ${precheck.analysis.risk === 'high' ? 'risk' : ''}`}>
                <div className="ai-result-top">
                  <span className="ai-badge">
                    <Sparkles size={13} />
                    AI 预检完成
                  </span>
                  <span className="confidence">置信度 {Math.round(precheck.analysis.confidence * 100)}%</span>
                </div>
                <h2>
                  {precheck.analysis.risk === 'high'
                    ? '这需要被优先看见。'
                    : precheck.canSelfSolve
                      ? '也许可以先这样解决。'
                      : '已经帮你整理好了。'}
                </h2>
                <p>{precheck.analysis.summary}</p>
                <div className="ai-human-review-note"><span>AI 工单草稿 · 仅供参考</span>请核对内容后再提交，风险提示由人工复核，不代表自动定性。</div>
                <div className="ai-tags">
                  {precheck.analysis.tags.slice(0, 3).map((tag) => (
                    <span key={tag}>#{tag}</span>
                  ))}
                </div>
              </section>

              {precheck.analysis.risk === 'high' && (
                <section className="risk-alert-card">
                  <div className="risk-alert-icon"><ShieldAlert size={22} /></div>
                  <div>
                    <strong>{precheck.analysis.category === '心理支持' ? '你不需要一个人扛着' : '这条诉求需要优先处理'}</strong>
                    <p>{precheck.analysis.riskReason}</p>
                    <div className="risk-alert-actions">
                      <span>提交后辅导员会优先联系你</span>
                    </div>
                  </div>
                </section>
              )}

              <section className="analysis-grid">
                <div>
                  <span className="analysis-label">识别类型</span>
                  <strong>{precheck.analysis.category}</strong>
                </div>
                <div>
                  <span className="analysis-label">建议时限</span>
                  <strong>{precheck.analysis.slaMinutes >= 60 ? `${precheck.analysis.slaMinutes / 60} 小时` : `${precheck.analysis.slaMinutes} 分钟`}</strong>
                </div>
                <div>
                  <span className="analysis-label">紧急程度</span>
                  <strong className={`text-${precheck.analysis.urgency}`}>
                    {precheck.analysis.urgency === 'urgent' ? '紧急' : precheck.analysis.urgency === 'high' ? '较急' : '普通'}
                  </strong>
                </div>
                <div>
                  <span className="analysis-label">风险等级</span>
                  <strong><RiskBadge risk={precheck.analysis.risk} label={precheck.analysis.risk === 'high' ? '高风险' : precheck.analysis.risk === 'medium' ? '需关注' : '低风险'} /></strong>
                </div>
              </section>

              <section className="suggested-depts">
                <span className="analysis-label">建议协同部门</span>
                <div>
                  {precheck.analysis.suggestedDepartmentNames.map((name) => (
                    <span className="suggested-dept" key={name}>{name}</span>
                  ))}
                </div>
              </section>

              {precheck.knowledge && (
                <section className={`knowledge-answer ${precheck.canSelfSolve ? '' : 'muted'}`}>
                  <div className="knowledge-answer-head">
                    <span className="knowledge-answer-icon"><Sparkles size={16} /></span>
                    <div>
                      <small>{precheck.canSelfSolve ? '可能不需要工单' : '知识库参考'}</small>
                      <strong>{precheck.knowledge.title}</strong>
                    </div>
                    {precheck.canSelfSolve && <span className="self-solve-badge">可自助解决</span>}
                  </div>
                  <p>{precheck.answer}</p>
                  {precheck.canSelfSolve && (
                    <div className="answer-steps">
                      {precheck.knowledge.steps.map((item, index) => (
                        <div key={item}>
                          <span>{index + 1}</span>
                          {item}
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="answer-source">
                    <span>依据：校内办事指南《{precheck.knowledge.title}》· {precheck.knowledge.updatedAt} 更新</span>
                    {precheck.canSelfSolve && (
                      <button type="button" onClick={() => setResolved(true)}>
                        按指引已解决
                        <ChevronRight size={13} />
                      </button>
                    )}
                  </div>
                </section>
              )}

              {error && <div className="form-error">{error}</div>}

              <div className="review-actions">
                <button className="secondary-button" type="button" onClick={resetToForm}>
                  <ArrowLeft size={16} />
                  返回修改
                </button>
                <button className="primary-button" type="button" onClick={submitTicket} disabled={submitting}>
                  {submitting ? <LoaderCircle size={17} className="spin" /> : <ArrowRight size={17} />}
                  {submitting ? '正在提交…' : precheck.canSelfSolve ? '仍要提交' : '确认提交'}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {resolved && (
        <div className="resolved-layer">
          <div className="resolved-card">
            <div className="resolved-icon"><CheckCircle2 size={34} /></div>
            <h2>很高兴帮到你。</h2>
            <p>问题解决了就好。如果再次出现，随时回来。</p>
            <button className="primary-button" onClick={() => navigate('/student/home')}>回到首页</button>
            <button className="text-button" onClick={() => setResolved(false)}>还没解决，继续提交</button>
          </div>
        </div>
      )}

      {step === 3 && submitted && (
        <div className="submit-success enter-up">
          <div className="success-orbit">
            <div className="success-ring" />
            <div className="success-core"><Check size={29} /></div>
          </div>
          <div className="eyebrow">提交编号 · {submitted.id}</div>
          <h1>已经接住了。</h1>
          <p>
            {submitted.studentFlaggedHighRisk ? submissionMessage : submitted.risk === 'high'
              ? '已标记为优先关注，辅导员会尽快联系你。'
              : '已进入辅导员审核队列，有进展会通知你。'}
          </p>

          <div className="success-ticket">
            <div className="success-ticket-top">
              <span>{submitted.category}</span>
              <span className={`risk-pill ${submitted.risk}`}>{submitted.risk === 'high' ? '优先关注' : '已受理'}</span>
            </div>
            <h3>{submitted.title}</h3>
            <div className="success-ticket-meta">
              <span><MapPin size={12} />{submitted.location}</span>
              {!submitted.studentFlaggedHighRisk && <span>时限 {submitted.slaMinutes >= 60 ? `${submitted.slaMinutes / 60}h` : `${submitted.slaMinutes}m`}</span>}
            </div>
          </div>

          <div className="success-actions">
            <button className="primary-button" onClick={() => navigate(`/student/tickets/${submitted.id}`, { replace: true })}>
              查看办理进度
              <ArrowRight size={17} />
            </button>
            <button className="text-button" onClick={() => navigate('/student/home')}>回到首页</button>
          </div>
          <div className="success-flow" aria-label="诉求办理流程">
            <span className="complete">已提交</span><i /><span>辅导员审核</span><i /><span>部门办理</span><i /><span>你来确认</span>
          </div>
          <div className="success-note">
            <Sparkles size={14} />
            有新的处理动作，我们会在消息里提醒你。
          </div>
        </div>
      )}
    </div>
  )
}
