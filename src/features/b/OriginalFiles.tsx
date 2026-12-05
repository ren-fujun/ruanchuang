import {FileText} from 'lucide-react'
import type {DownloadableKnowledgeFile} from './ConsultationFiles'
export function OriginalFiles({citations=[]}:{answer?:string;citations?:{source:string;title:string;clauseId?:string;clauseNo?:string;excerpt?:string;reviewed?:boolean}[];files?:DownloadableKnowledgeFile[]}) {
 if(!citations.length)return null
 return <footer className="b-original-footer"><details className="b-citation-details"><summary><FileText size={16}/>核对回答依据（{citations.length}条）</summary>{citations.map((c,i)=><section key={c.clauseId||i}><strong>[{i+1}] {c.title}{c.clauseNo?' · '+c.clauseNo:''}</strong>{c.reviewed===false&&<p>此资料尚未审核，仅供核对。</p>}{c.excerpt&&<blockquote>{c.excerpt}</blockquote>}</section>)}</details></footer>
}
