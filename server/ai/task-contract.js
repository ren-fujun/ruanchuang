export const receivedState=facts=>facts.ledger?.received?.status==='reported'?facts.ledger.received.value:null;
export function stateContext(facts){const received=receivedState(facts);return {known:received===true?['输入者报告接收方已确认收件，保留该事实，不是系统核实']:[],unknown:received===null?['接收方是否收到材料未知']:[],conflicts:facts.ledger?.received?.status==='conflict'?['收件陈述冲突，先核对具体批次与接收方回复']:[]}}
export function taskContract(facts){
 const text=facts.text,kind=receivedState(facts)!==null||facts.ledger?.received?.status==='conflict'?'receipt':/20\d{2}|往年|去年|另一学院|其他学院/.test(text)&&/通知|细则|要求/.test(text)?'historical':/收件|回执|签收|收到/.test(text)?'receipt':/材料|证明|准备/.test(text)&&/补办|需要|哪些|什么|必交/.test(text)?'materials':/已提交|已经提交|审核|续贷/.test(text)?'status':'general';
 const plans={receipt:'首句区分提交与收件。使用本次已给的时间、方式与凭证，列出还应核对的接收记录和缺项；给一段可以询问接收方的话术。分支：确认收到则保留确认；未收到则核实原提交路径再按确认要求补交；缺项则只补确认缺项。不凭空要求重交。',materials:'先说明缺少适用通知，不能确认必交材料。不要猜照片尺寸、表格、证件等材料。交付核实清单：适用事项、办理渠道、官方材料列表、提交方式；给询问材料要求的话术。',status:'先回应最新事项，列清已知状态与未知状态。提交不代表收件，收件不代表审核，审核不代表通过。给出需要核对的下一环节，不承诺自己会通知、不假定审核已开始。',historical:'第一句直接说明：仅凭旧通知或其他学院通知，不能确认本学院今年仍适用。核对本学院现行通知、适用范围、生效或延续说明；找到正式依据前不认定截止或资格。',general:'首段直接回应核心问题，然后给具体可执行步骤，缺信息时说明需要核实的内容。'};
 return {kind,instructions:receivedState(facts)===true?'已提供接收方签收信息，不再问是否收到或是否提交。首句承认输入者报告已签收，说明不代表审核通过；下一步核对缺项、进度查询渠道或等待正式结果。给具体询问话术，不要求重交。':facts.ledger?.received?.status==='conflict'?'收件陈述存在冲突，先区分是否同一批材料与同一接收方，不能任选一条当结论；给核对话术。':plans[kind]}
}
export function scenarioFallback(facts){const k=taskContract(facts).kind;if(k==='receipt'&&receivedState(facts)===true)return '已提供签收信息，先保留该记录，不重复要求确认是否提交。下一步核对收到的材料是否完整、是否需要补充，以及后续查询结果的渠道。签收不代表审核通过，审核状态仍按正式反馈确认。';return ({receipt:'材料提交与收件确认是两件事。先用已给出的提交时间、方式和凭证向接收方核对：是否收到、是否缺项。可询问：“这份材料已提交，目前未取得收件确认，烦请核对接收记录及是否需要补充。”确认收到后保留回复；若未收到，核对原提交路径后再决定是否补交；若缺项，只补确认缺项。',materials:'目前没有适用的正式材料清单，不能确定必交材料。建议先核对办理事项、适用范围、正式材料列表和提交方式。可询问：“请问本次办理适用哪份通知，需要哪些材料、通过什么方式提交？”收到正式要求后逐项对照已有资料，不凭往年经验增加材料。',historical:'仅凭旧通知或其他学院通知，不能确认本学院今年仍适用。先查本学院当期通知及适用范围，再核对是否有延续执行或替代说明。未找到有效依据前，不把旧日期、资格和材料要求当成本次结论。',status:'先按最新更正区分提交、收件、审核和通过四个环节，尚未说明的状态保持未知。用现有提交或收件凭证核对下一环节；不能把提交当成已进入审核，也不能把审核当成通过。可先整理需核实的问题，再按实际回复告知学生。'})[k]}
export function checkTaskOutput(data,facts,evidence){
 const text=data.text,claims=data.policyClaims||[],kind=taskContract(facts).kind;
 if(receivedState(facts)===true&&/确认.{0,8}是否.{0,6}(?:收到|送达)|还无法确认.{0,12}收到|重新提交|再次提交/.test(text))return 'repeated-received-question';
 if(facts.ledger?.received?.status==='conflict'&&!/冲突|不一致|矛盾|两次|同一批/.test(text))return 'unresolved-receipt-conflict';
 if(facts.ledger?.reviewed?.status==='reported'&&facts.ledger.reviewed.value===true&&/是否.{0,4}提交|是否已提交成功/.test(text))return 'repeated-submission-question';
 if(/照片|身份证|申请表|校园卡/.test(text)&&/补办|必交/.test(facts.text)&&!evidence.some(e=>e.excerpt&&/照片|身份证|申请表|校园卡/.test(e.excerpt)))return 'unsupported-material-requirement';
 if(/没有回执|没有签收|无回执/.test(facts.text)&&/可以再次提交/.test(text))return 'premature-resubmission';
 if(/不是已经审核/.test(facts.text)&&/已明确进入审核/.test(text))return 'contradicted-review';
 if(/审核通过了吗/.test(facts.text)&&!/(?:不能|不可|不代表)/.test(text.split(/[。\n]/)[0]))return 'approval-not-answered';
 if(!Array.isArray(claims))return 'invalid-policy-claims';
 for(const c of claims){const e=evidence.find(x=>x.id===c.citationId);if(!e||!data.citationIds.includes(c.citationId)||typeof c.quote!=='string'||c.quote.length<4||!e.excerpt.includes(c.quote)||typeof c.claim!=='string'||!c.claim.trim()||!c.quote.includes(c.claim)||!text.includes(c.claim))return 'unsupported-policy-claim'}
 if(/(?:必须|需要|需|要|应当)(?:准备|提交|携带|提供)|(?:需要|准备|提交).{0,8}(?:照片|申请表|身份证|校园卡)/.test(text)&&/材料|补办|申请/.test(facts.text)&&!claims.length)return 'unsupported-material-requirement';
 if(!facts.ledger?.reviewed&&/(?:请|接下来|目前|现在).{0,6}等待.{0,4}审核|已进入审核/.test(text))return 'unestablished-review';
 if(/(?:我们|我)会及时通知|我们将尽快/.test(text))return 'unprovided-followup-promise';
 if(kind==='historical'&&!/不能|不可|不足以|无法|不代表/.test(text.split(/[。\n]/)[0]))return 'indirect-historical-answer';
 if(kind==='receipt'&&!/接收|收件|收到|签收/.test(text))return 'receipt-not-addressed';
 return null
}
