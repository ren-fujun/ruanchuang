const channels = [
  {id:'academic-office', name:'学院教务办', topic:/学业|综测|考试|成绩/},
  {id:'registrar', name:'教务处学籍科', topic:/学籍|休学|复学/},
  {id:'student-affairs', name:'学工部', topic:/资助|续贷|奖学金|助学/},
  {id:'it-center', name:'信息中心', topic:/账号|账户|校园网/},
  {id:'submission-page', name:'原提交页面的补充材料入口', topic:/材料|补充/},
]
export function permittedChannel(question, evidence) {
  for (const entry of channels) {
    if (!entry.topic.test(question)) continue
    const source = evidence.find(e => e.id && e.reviewed !== false && !e.referenceOnly &&
      e.excerpt?.split(/[。；\n]/).some(sentence => sentence.includes(entry.name) &&
        /提交|咨询|联系|上传|办理/.test(sentence) && !/不(?:得|要|再|向|由)|禁止/.test(sentence)))
    if (source) return {id:entry.id, name:entry.name, sourceRef:source.id}
  }
  return null
}

export function policyConditions(evidence) {
  const patterns = {subject:/适用于|本科生|研究生|新生|毕业生/, timing:/学期|学年|截止|工作日/,
    materials:/提交|携带|出具|上传/, exceptions:/除外|不适用|不得|但|不具备/}
  const output = {}
  for (const [key, pattern] of Object.entries(patterns)) {
    output[key] = evidence.flatMap(source => (source.excerpt || '').split(/[。；\n]/)
      .map(quote => quote.trim()).filter(quote => quote && pattern.test(quote))
      .map(quote => ({citationId:source.id,quote}))).slice(0,8)
  }
  return output
}
