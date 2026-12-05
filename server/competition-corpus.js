import fs from 'node:fs'
export const competitionMode=()=>process.env.ANONYMOUS_CORPUS==='true'
let cachePath,cache
function rules(){const file=process.env.ANONYMOUS_RULES_FILE;if(!file)return [];if(file!==cachePath){cache=JSON.parse(fs.readFileSync(file,'utf8')).replacements||[];cachePath=file}return cache}
export function anonymousText(value){let text=String(value??'');if(!competitionMode())return text;for(const [from,to] of rules())text=text.split(from).join(to);return text.replace(/\b1[3-9]\d{9}\b/g,'〔手机号已移除〕').replace(/https?:\/\/[^\s，。；<>"'）)]+/gi,'〔外部地址已移除〕').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'〔邮箱已移除〕')}
export function anonymousValue(value){if(!competitionMode())return value;if(typeof value==='string')return anonymousText(value);if(Array.isArray(value))return value.map(anonymousValue);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,anonymousValue(v)]));return value}
export function evidenceSource(c){return /^https:\/\//.test(c.source||'')||competitionMode()&&c.anonymized===true&&/^anon:doc-\d+$/.test(c.source||'')}
export function anonymousScope(scope){return competitionMode()?anonymousValue({...scope,school:scope.school||'本校'}):scope}
export function competitionMiddleware(req,res,next){if(!competitionMode())return next();res.setHeader('Cache-Control','no-store');const send=res.json.bind(res);res.json=value=>send(anonymousValue(value));if(req.body&&req.path!=='/api/auth/login')req.body=anonymousValue(req.body);next()}



// The anonymous runtime may send policy evidence, never case histories or arbitrary input text.
export function policyQuery(text){const words=['综测','综合测评','国家奖学金','国家励志奖学金','学年奖学金','奖学金','助学金','困难认定','贷款','转专业','推免','学籍','休学','复学','处分','申诉','考试','心理咨询','预约','迟到','学生证','证明','补办','宿舍','租房','勤工助学','加分','计分','分数','构成','比例','金额','期限','时间','材料','条件','资格','限制','例外','补交','提交','回执','流程','办法','规定','评定','成绩','公示','复核'];const found=words.filter(w=>String(text).includes(w));return found.length?found.join('，')+'，请仅依据资料解释。':'请仅依据当前资料回答，资料不足则明确说明。'}
export function policyPayload(payload){const question=policyQuery(String(payload?.question||'')+' '+String(payload?.currentQuestion||'')),scope=anonymousScope(payload?.scope||{});return {question,currentQuestion:question,scope:{school:'本校',college:/^学院(?:[甲乙丙丁戊]|\d+)$/.test(scope.college||'')?scope.college:undefined,grade:/^20\d{2}(?:级)?$/.test(String(scope.grade||''))?String(scope.grade).slice(0,4):undefined},evidence:(payload?.evidence||[]).filter(c=>c.anonymized===true&&evidenceSource(c)).map(c=>({id:c.id,title:c.title,excerpt:c.excerpt,verificationStatus:c.verificationStatus,referenceOnly:c.referenceOnly,policyVersion:c.policyVersion,effectiveFrom:c.effectiveFrom,effectiveUntil:c.effectiveUntil}))}}
