import type { ReactNode } from 'react'
function inline(text:string):ReactNode {
 return text.split(/(\*\*[^*]+\*\*|\[\d+\])/g).map((part,i)=>part.match(/^\[\d+\]$/)?<sup key={i} aria-label={'资料引用 '+part.slice(1,-1)}>{part}</sup>:part.startsWith('**')?<strong key={i}>{part.slice(2,-2)}</strong>:part)
}
export function ConsultationAnswer({text}:{text:string}) {
 const blocks=text.trim().split(/\n\s*\n/)
 return <div className="b-consult-answer">{blocks.map((block,i)=>{
 const lines=block.trim().split('\n')
 if(lines.every(line=>/^\s*(?:\d+[.、)]|[-•])\s*/.test(line)))return <ol key={i} className="b-consult-steps">{lines.map((line,j)=><li key={j}>{inline(line.replace(/^\s*(?:\d+[.、)]|[-•])\s*/,''))}</li>)}</ol>
 if(i===0 && lines.length>1)return <div key={i}><p className="b-consult-lead">{inline(lines[0])}</p><p>{inline(lines.slice(1).join('\n'))}</p></div>
 if(/^#{1,4}\s/.test(block))return <h3 key={i}>{inline(block.replace(/^#{1,4}\s+/,''))}</h3>
 const section=block.match(/^([^：\n]{2,12})：([\s\S]+)$/)
 if(section)return <section key={i} className="b-consult-section"><h3>{inline(section[1])}</h3><p>{inline(section[2])}</p></section>
 return <p key={i} className={i===0?'b-consult-lead':undefined}>{inline(block)}</p>
 })}</div>
}
