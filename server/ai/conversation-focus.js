// Ephemeral task/focus labels, not conversation history or model-derived facts.
export function consultationTask(text,{previousTask}={}){
 if(/(?:列|整理|做|给).{0,8}(?:清单|检查表|核对表)/.test(text))return 'checklist';
 const draftText=String(text||'').replace(/(?:不要|不用|不必)[^，。；\n]{0,18}(?:草稿|消息|回复)/g,'');
 if(/帮我.{0,8}(?:写|起草)|帮我问(?:.{0,8}(?:老师|人员|接收)|清(?:提交|接收)(?:要求|方式))|写[一二两三四1234]句(?:话)?|怎么问|发给.{0,8}(?:老师|人员)|询问.{0,4}(?:话|消息|草稿)|(?:回复|消息|联系).{0,4}(?:草稿|文案)/.test(draftText))return 'message-draft';
 if(/简短|短一点|精简|缩短|压缩|短一些/.test(text))return ['message-draft','message-short'].includes(previousTask)?'message-short':'short-answer';
 if(/下一步|接下来|然后呢|之后呢|怎么跟进|现在能做什么|先做什么/.test(text))return 'next-step';return 'answer'
}
export function consultationFocus(text){
 if(/收件|收到|收没收到|收齐|回执|凭证/.test(text)&&/纸质/.test(text))return 'receipt-and-paper';
 if((/审核|审批|受理/.test(text)&&/完成|通过|结果|进度|说明什么|意味着|代表|等于/.test(text))||/办理环节|当前环节|办到哪|到哪一步/.test(text))return 'approval-status';
 if(/收件|收到|收没收到|收齐|回执|凭证|缺项/.test(text))return 'receipt';if(/纸质/.test(text))return 'paper-copy';if(/多少钱|金额|额度/.test(text))return 'amount';if(/截止|期限|什么时候/.test(text))return 'deadline';if(/资格|条件/.test(text))return 'eligibility';if(/材料|清单/.test(text)&&/什么|哪些|准备|要求/.test(text))return 'materials';if(/入口|哪里|何处/.test(text))return 'entry';if(/流程|怎么办|如何办理|怎么申请/.test(text))return 'process';return null
}
export const focusText=focus=>({'receipt-and-paper':'本轮同时关注收件与纸质版要求。',receipt:'本轮关注收件核对。','paper-copy':'本轮关注是否另需纸质版。','approval-status':'本轮关注审核状态。',amount:'本轮关注具体金额。',deadline:'本轮关注办理截止时间。',eligibility:'本轮关注申请资格。',materials:'本轮关注材料要求。',entry:'本轮关注办理入口。',process:'本轮关注办理流程。'}[focus]||'')
