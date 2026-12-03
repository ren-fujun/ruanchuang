import { useState } from 'react'
import { downloadKnowledgeFile } from '../../lib/api'

export type DownloadableKnowledgeFile = {
  id: string
  title: string
  fileName: string
  bytes: number
  academicYear: string
  reviewStatus: string
  notice: string
}

function FileCard({ file }: { file: DownloadableKnowledgeFile }) {
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  async function download() {
    if (downloading) return
    setDownloading(true)
    setError('')
    setStatus('')
    try {
      await downloadKnowledgeFile(file.id, file.fileName)
      setStatus('已发起下载，请在浏览器下载列表查看。')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '下载失败，请稍后重试。')
    } finally {
      setDownloading(false)
    }
  }
  return <article className="b-assistant-file" aria-label={file.title}>
    <h3>{file.title}</h3>
    <p className="b-assistant-file-meta">DOCX · {Math.max(1, Math.ceil(file.bytes / 1024))} KB · {file.academicYear} 学年</p>
    {file.reviewStatus === 'pending-official-verification' && <span className="b-assistant-file-review">官网原件待核验</span>}
    <p className="b-assistant-file-notice">{file.notice}</p>
    <button type="button" className="secondary-button" disabled={downloading} onClick={() => void download()}>
      {downloading ? '正在下载…' : '下载原文件'}
    </button>
    {error && <p className="b-assistant-error" role="alert">{error}</p>}
    {status && <p className="b-assistant-file-status" role="status">{status}</p>}
  </article>
}

export function ConsultationFiles({ files }: { files?: DownloadableKnowledgeFile[] }) {
  if (!files?.length) return null
  return <div className="b-assistant-files" aria-label="可下载的申请表">
    <h2>申请表下载</h2>
    {files.map(file => <FileCard key={file.id} file={file} />)}
  </div>
}
