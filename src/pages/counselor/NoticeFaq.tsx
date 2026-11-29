import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Clipboard, FileText, MessageSquareText, ShieldCheck, Sparkles } from 'lucide-react'
import { useToast } from '../../context/ToastContext'
import { write } from '../../features/c/api'
import { useAction } from '../../features/c/ui'
import './notice-faq.css'

const noticeMinimum = 10
const noticeLimit = 6000
const questionsLimit = 4000

interface NoticeInput {
  notice: string
  questions: string
}

interface NoticeFaqResult {
  engine: 'deepseek+rules' | 'local-rules'
  items: Array<{ question: string; answer: string; evidence: string; needsReview: boolean }>
  reply: string
}

export function NoticeFaq() {
  const [notice, setNotice] = useState('')
  const [questions, setQuestions] = useState('')
  const [generated, setGenerated] = useState<{ result: NoticeFaqResult; input: NoticeInput } | null>(null)
  const [draft, setDraft] = useState('')
  const draftField = useRef<HTMLTextAreaElement>(null)
  const { toast } = useToast()
  const action = useAction()
  const input = { notice: notice.trim(), questions: questions.trim() }
  const result = generated?.result
  const needsReview = result?.items.filter(item => item.needsReview).length ?? 0
  const hasNewInput = generated && (input.notice !== generated.input.notice || input.questions !== generated.input.questions)

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (input.notice.length < noticeMinimum || notice.length > noticeLimit || questions.length > questionsLimit) return
    void action.run(async () => {
      const result = await write<NoticeFaqResult>('/counselor/notice-faq', input)
      setGenerated({ result, input })
      setDraft(result.reply)
    }, '答疑草稿已生成。')
  }

  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(draft)
      toast('已复制回复草稿')
    } catch {
      draftField.current?.focus()
      draftField.current?.select()
      toast('请使用复制快捷键复制已选中的草稿。', 'info')
    }
  }

  return (
    <div className="page notice-faq-page">
      <header className="notice-faq-heading">
        <h1>通知答疑</h1>
        <p>把群里的不同问法归并成常见问题，整理一份可以统一回复的草稿。</p>
      </header>

      <div className="notice-faq-workbench">
        <form className="notice-faq-panel notice-faq-form" aria-labelledby="notice-source-heading" onSubmit={generate}>
          <h2 id="notice-source-heading"><FileText size={19} aria-hidden="true" /> 收集通知与提问</h2>
          <div className="notice-faq-field">
            <div className="notice-faq-field-label">
              <label htmlFor="notice-faq-source">通知原文</label>
              <small>{notice.length} / {noticeLimit}</small>
            </div>
            <textarea id="notice-faq-source" required minLength={noticeMinimum} maxLength={noticeLimit}
              rows={7} value={notice} disabled={action.busy} onChange={event => setNotice(event.target.value)}
              placeholder="粘贴年级群通知，尽量保留时间、对象、材料和办理入口。" />
          </div>
          <div className="notice-faq-field">
            <div className="notice-faq-field-label">
              <label htmlFor="notice-faq-questions">同学们的提问 <small>选填</small></label>
              <small>{questions.length} / {questionsLimit}</small>
            </div>
            <textarea id="notice-faq-questions" maxLength={questionsLimit} rows={5} value={questions}
              disabled={action.busy} onChange={event => setQuestions(event.target.value)}
              placeholder={'每行一个问题，例如：\n这个通知适用于研究生吗？\n最晚哪天提交？'} />
          </div>
          <p className="notice-faq-privacy"><ShieldCheck size={16} aria-hidden="true" />
            请先去掉姓名、学号和手机号。启用模型时，填写的内容会发给已配置的模型服务。
          </p>
          <div className="notice-faq-actions">
            <button className="primary-button" type="submit" disabled={action.busy || input.notice.length < noticeMinimum}>
              <Sparkles size={17} aria-hidden="true" />{action.busy ? '正在整理…' : '生成答疑草稿'}
            </button>
            {action.feedback}
          </div>
        </form>

        <section className="notice-faq-panel notice-faq-output" aria-labelledby="notice-result-heading" aria-busy={action.busy}>
          <div className="notice-faq-panel-head">
            <h2 id="notice-result-heading"><MessageSquareText size={19} aria-hidden="true" /> 群回复草稿</h2>
            {result && <span className="notice-faq-badge">{result.engine === 'deepseek+rules' ? 'DeepSeek 参与' : '规则整理'}</span>}
          </div>
          {result ? (
            <>
              <p className="notice-faq-output-note">
                {hasNewInput ? '输入内容已修改，请重新生成后再使用这份草稿。' : '可直接编辑。核对通知依据和待确认事项后，再复制到群里。'}
              </p>
              <textarea aria-label="可编辑的群回复草稿" ref={draftField} rows={12} value={draft}
                onChange={event => setDraft(event.target.value)} disabled={action.busy} />
              <div className="notice-faq-actions">
                <button className="secondary-button" type="button" onClick={() => void copyDraft()}
                  disabled={!draft.trim() || action.busy || Boolean(hasNewInput)}>
                  <Clipboard size={16} aria-hidden="true" />复制草稿
                </button>
              </div>
            </>
          ) : (
            <div className="notice-faq-empty">
              <span><MessageSquareText size={24} aria-hidden="true" /></span>
              <p>{action.busy ? '正在整理常见问题和原文依据…' : '生成后，可在这里核对和修改群回复草稿。'}</p>
            </div>
          )}
        </section>
      </div>

      {result && result.items.length > 0 && (
        <section className="notice-faq-panel notice-faq-results" aria-labelledby="notice-groups-heading">
          <div className="notice-faq-panel-head">
            <h2 id="notice-groups-heading">归并后的问题（{result.items.length}）</h2>
            {needsReview > 0 && <span className="notice-faq-badge is-review">{needsReview} 项待确认</span>}
          </div>
          <ul className="notice-faq-items">
            {result.items.map((item, index) => (
              <li key={`${index}-${item.question}`}>
                <div className="notice-faq-panel-head">
                  <h3>{item.question}</h3>
                  {item.needsReview && <span className="notice-faq-badge is-review">待确认</span>}
                </div>
                <p>{item.answer}</p>
                {item.evidence && <blockquote><strong>原文依据</strong>{item.evidence}</blockquote>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
