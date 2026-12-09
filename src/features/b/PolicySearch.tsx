import { useState } from 'react'
import { BookOpen, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useApi } from '../../lib/useApi'
import { useAuth } from '../../context/AuthContext'
import '../../pages/counselor/work-tools.css'

type Scope = { school?: string; college?: string; grade?: string; grades?: string[] }
type Passage = {
  id: string; title: string; excerpt: string; source: string; version?: string; reviewedAt?: string
  scope: Scope; effectiveFrom?: string; effectiveUntil?: string; clauseId?: string
}
type SearchResult = { scope: Scope; items: Passage[]; status: string }
const dateOnly = (value?: string) => value?.slice(0, 10)

export function PolicySearch() {
  const { user } = useAuth()
  const student = user?.role === 'student'
  const [query, setQuery] = useState('')
  const [grade, setGrade] = useState('')
  const [url, setUrl] = useState<string | null>(null)
  const result = useApi<SearchResult>(url)
  const submitted = result.data?.scope
  return <main className="page work-tools">
    <header className="work-tools-header">
      <div><span className="work-tools-icon"><BookOpen aria-hidden="true" /></span><h1>政策查询</h1></div>
      <Link className="work-tools-link" to={student ? '/student/assistant' : '/counselor/assistant'}>返回 AI 助手</Link>
    </header>
    <form className="work-tools-panel work-tools-form policy-search-form" onSubmit={e => {
      e.preventDefault()
      const next = '/ai/policy-search?' + new URLSearchParams({ q: query.trim(), ...(!student && grade ? { grade } : {}) })
      if (next === url) result.reload()
      else setUrl(next)
    }}>
      <label>政策关键词<input type="search" value={query} maxLength={200} placeholder="例如：综测计分构成、学籍证明" onChange={e => setQuery(e.target.value)} /></label>
      {!student && <label>学生入学年级<input inputMode="numeric" value={grade} pattern="20[0-9]{2}" maxLength={4} placeholder="例如：2025" onChange={e => setGrade(e.target.value)} /></label>}
      <button type="submit" className="primary-button" disabled={query.trim().length < 2 || result.loading}><Search size={17} aria-hidden="true" />查询条款</button>
    </form>
    {result.loading && <p role="status">正在查询已审核条款…</p>}
    {result.error && !result.loading && <p role="alert">{result.error}</p>}
    {result.data && !result.error && !result.loading && <>
      <p className="work-tools-muted" role="status">{[submitted?.school, submitted?.college, submitted?.grade && submitted.grade + '级'].filter(Boolean).join(' · ')} · 找到 {result.data.items.length} 条原文摘录</p>
      {!result.data.items.length && <div className="work-tools-panel">
        <h2>{result.data.status === 'index-not-imported' ? '政策库尚未接入' : '暂无可引用的条款'}</h2>
        <p>可以用文件名或具体事项重新查询。{!student && !grade && '涉及年级细则时，请补充学生的入学年级。'}</p>
      </div>}
      <div className="work-tools-results">
        {result.data.items.map(item => <article className="work-tools-panel" key={item.id}>
          <h2>{item.title}</h2>
          <p className="work-tools-muted">{[
            item.version && '版本 ' + item.version, item.reviewedAt && '审核于 ' + dateOnly(item.reviewedAt),
            item.effectiveFrom && '生效 ' + dateOnly(item.effectiveFrom), item.effectiveUntil && '截至 ' + dateOnly(item.effectiveUntil),
            item.scope.college, item.scope.grades?.join('、') && item.scope.grades.join('、') + '级',
          ].filter(Boolean).join(' · ')}</p>
          <blockquote className="policy-excerpt">{item.excerpt}</blockquote>
          {item.source.startsWith('https://') ? <a className="work-tools-link" href={item.source} target="_blank" rel="noreferrer">打开政策出处</a>
            : <small className="work-tools-muted">出处 {item.source} · {item.clauseId || item.id}</small>}
        </article>)}
      </div>
    </>}
  </main>
}
