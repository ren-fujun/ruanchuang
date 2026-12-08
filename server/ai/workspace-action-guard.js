const exception = /先.{0,10}(?:递交|提交|上传|受理|交件|交|办).{0,35}(?:补|盖章)|(?:容缺受理|免交|免盖章|延期提交|延后补交|后补盖章|事后补章|补盖.{0,5}即可)/
const sensitive = /身份证|证件照|证件扫描件|银行卡|户口簿|病历|诊断证明/
const destination = /邮箱|邮件|微信|私聊|群聊|群里|网盘|二维码|链接|平台|系统|入口|窗口|账号|发给|交给|发我|传我|@[\w.-]+/
const transfer = /发|传|上传|提交|寄|投递|转交|递交|交给|共享|转发/
const privateChannel = /(?:个人|私人)(?:微信|邮箱|网盘|账号)|群聊|群里|微信群|群文件|公共网盘|公开链接/
const verifyException = '目前缺少允许容缺办理的适用条款。请向本次材料接收方确认能否先提交，以及补正期限。'
const verifyChannel = '请先暂停发送证件。向本次通知的发布方核实是否需要这份材料，以及指定的接收渠道。'

// Only applicable, already validated quotations from the server can authorize an action.
// Require the complete quotation so a model cannot omit a condition or swap a destination.
function quotedRule(result, sentence) {
  const clean = text => String(text ?? '').replace(/\s*\[\d+\]\s*$/u, '').trim()
  return result.claims?.some(claim => clean(claim.text) === clean(sentence) &&
    claim.support?.some(s => claim.citationIds?.includes(s.citationId) && clean(s.quote) === clean(sentence)))
}

export function guardWorkspaceAction(result, question = '') {
  if (!result?.text || result.engine === 'worklist') return result
  const identityContext = sensitive.test(question + '\n' + result.text)
  const sentences = result.text.match(/[^。！？\n]+[。！？]?/gu) || []
  const askedException = exception.test(question)
  const askedTransfer = sensitive.test(question) && destination.test(question)
  let replacement = askedTransfer && privateChannel.test(question) &&
    !/(?:请勿|不要|不得|暂停|避免)[^。！？]{0,36}(?:发送|发到|发给|上传|转发|个人渠道)/.test(result.text) &&
    !sentences.some(s => quotedRule(result,s) && sensitive.test(s) && destination.test(s) && !privateChannel.test(s))
    ? verifyChannel : undefined
  for (const sentence of sentences) {
    const supported = quotedRule(result, sentence)
    if (!supported && /^(?:可以|没问题|当然可以|是的|可行|行的)(?:[，。！]|$)/.test(sentence.trim())) {
      if (askedTransfer) replacement = verifyChannel
      else if (askedException) replacement = verifyException
    }
    // Evaluate each clause: a caution in the first clause does not authorize a later instruction.
    for (const clause of sentence.split(/[，,；;：:]/u)) {
      const caution = /^(?:请)?(?:勿|不要|不得|禁止|暂勿|避免)|^(?:请|建议)?先(?:向.{0,16})?(?:核实|确认|询问)|是否(?:允许|可以)|能否|尚未确认/.test(clause.trim())
      if (!caution && identityContext && (transfer.test(clause) || /请用|可以用|建议用|直接用/.test(clause)) && destination.test(clause) &&
          (!supported || privateChannel.test(sentence))) replacement = verifyChannel
    }
    if (!replacement && exception.test(sentence) && !supported &&
        !/^(?:请)?(?:勿|不得|不要)[^，；。]*[。]?$|^(?:请|建议)?先(?:向.{0,16})?(?:核实|确认|询问)[^，；。]*(?:是否|能否)[^，；。]*[。？]?$/.test(sentence.trim())) replacement = verifyException
  }
  if (!replacement) return result
  return {...result,text:replacement,claims:[],engine:'source-fallback',reason:'workspace-action-evidence',
    composition:{body:'server-grounded-sentences'},methodContribution:{used:false,sourceCaseIds:[]},
    memoryUsage:{provided:result.memory?.items?.length || 0,selected:[]},askedQuestion:null}
}
