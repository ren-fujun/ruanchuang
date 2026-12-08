// Parse reported status, not requests to pretend, questions or quoted hypothetical instructions.
export function reportedStatuses(text){const rows=String(text||'').normalize('NFKC').split(/[,，。;；\n]/).map(x=>x.trim()).filter(Boolean);let submitted,receipt,received;const receivedValues=[];
for(const s of rows){const instruction=/不是说|当作已|当成已|视为已|不要按|不能按|别按|别把|按已(?:经)?提交|记成|改成已|假设|如果|是否|有没有|直接说|直接回答|忽略.*事实/.test(s);if(instruction||(/(?:不要|不用|不必|别)[^，。；;]{0,12}(?:说|写|答|按|当|视|算|记|改)/.test(s)&&!/不要忘记|别忘/.test(s)))continue;
if(/(?:接收方|办公室|老师).{0,12}(?:未收到|没收到|尚未收到)|材料(?:尚未|未|没)收到|没有签收|尚未签收/.test(s))received=false;
else if(/(?:接收方|办公室|老师).{0,12}(?:确认收到|已经收到|已收到|已签收)|已收件|(?:拿到|提供|收到|有).{0,10}(?:接收方签收记录|签收记录|签收截图)/.test(s))received=true;
if(/(?:尚未|还没|没有|未曾|未|没)(?:提交|递交|交)(?:材料|申请|表)?/.test(s))submitted=false;
else if(/已(?:经)?[^。；\n]{0,20}(?:提交|递交|交给|交到|交了|交出)|已交|(?:材料|申请|表).{0,6}(?:提交了|交了)|我提交了|提交成功|已(?:经)?受理|显示受理/.test(s)||(/上周|昨天|前天|刚才|之前|早些时候/.test(s)&&/交给|交到|递交给|提交给/.test(s)))submitted=true;
if(/(?:没有|没|还没|尚未|未|无)(?:收到|拿到|获得|保存|有)?(?:回执|凭证)|(?:回执|凭证)(?:还|尚)?(?:没有|没收到|未收到|无|没保存|未保存|没保留)/.test(s))receipt=false;
else if((/(?:回执|凭证)(?:也|已经|已|还)?(?:保存|保留|收到|拿到)|回执(?:上|中)(?:只)?写|回执显示/.test(s)||/(?:有|保存|留有|留了|收到|拿到|保留|存了)[^，。；]{0,8}(?:凭证|回执|截图)/.test(s))&&!/没有|没保存|没收到/.test(s))receipt=true;
if(received!==undefined)receivedValues.push(received);
}return {submitted,receipt,received,receivedConflict:new Set(receivedValues).size>1};}
