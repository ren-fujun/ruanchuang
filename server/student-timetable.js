import {inflateRawSync} from 'node:zlib'
export const csuPeriods=[['08:00','08:45'],['08:55','09:40'],['10:00','10:45'],['10:55','11:40'],['14:00','14:45'],['14:55','15:40'],['16:00','16:45'],['16:55','17:40'],['19:00','19:45'],['19:55','20:40']]
const decode=s=>s.replace(/&#(x[\da-f]+|\d+);/gi,(_,n)=>String.fromCodePoint(n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n))).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&')
const text=s=>decode(s.replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]+>/g,'')).trim()
export function csvRows(source){
 const rows=[];let row=[],cell='',quoted=false
 for(let i=0;i<source.length;i++){const c=source[i];if(c==='"'){if(quoted&&source[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if(!quoted&&(c===','||c==='\t')){row.push(cell.trim());cell=''}else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&source[i+1]==='\n')i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell=''}else cell+=c}
 if(quoted)throw Error('表格引号未闭合，请重新导出 CSV。');row.push(cell.trim());if(row.some(Boolean))rows.push(row);return rows
}
function xlsxRows(buffer){
 let eocd=-1;for(let i=buffer.length-22;i>=Math.max(0,buffer.length-65557);i--)if(buffer.readUInt32LE(i)===0x06054b50){eocd=i;break}
 if(eocd<0)throw Error('不是有效的 XLSX 文件。');const count=buffer.readUInt16LE(eocd+10);if(count>1000)throw Error('工作簿过大。');let at=buffer.readUInt32LE(eocd+16),total=0,actualTotal=0;const files={}
 for(let i=0;i<count;i++){if(at+46>buffer.length||buffer.readUInt32LE(at)!==0x02014b50)throw Error('工作簿目录损坏。');const method=buffer.readUInt16LE(at+10),size=buffer.readUInt32LE(at+20),unpacked=buffer.readUInt32LE(at+24),nl=buffer.readUInt16LE(at+28),xl=buffer.readUInt16LE(at+30),cl=buffer.readUInt16LE(at+32),offset=buffer.readUInt32LE(at+42),name=buffer.subarray(at+46,at+46+nl).toString();at+=46+nl+xl+cl;
 if(!/^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(name))continue
 total+=unpacked;if(total>8e6)throw Error('解压后的课表过大。');if(offset+30>buffer.length||buffer.readUInt32LE(offset)!==0x04034b50)throw Error('工作簿内容损坏。');const begin=offset+30+buffer.readUInt16LE(offset+26)+buffer.readUInt16LE(offset+28);if(begin+size>buffer.length)throw Error('工作簿内容不完整。');const data=buffer.subarray(begin,begin+size);const expanded=method===0?data:method===8?inflateRawSync(data,{maxOutputLength:8e6}):(()=>{throw Error('不支持的 Excel 压缩格式。')})();actualTotal+=expanded.length;if(actualTotal>8e6)throw Error('解压后的课表过大。');files[name]=expanded.toString('utf8')}
 const strings=[...(files['xl/sharedStrings.xml']||'').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>[...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(x=>decode(x[1])).join(''))
 const sheets=Object.keys(files).filter(n=>n.includes('/worksheets/')).sort();if(!sheets.length)throw Error('工作簿中没有工作表。')
 return sheets.map(name=>[...files[name].matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(m=>{const row=[];for(const c of m[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)){const ref=c[1].match(/\br="([A-Z]+)\d+"/);if(!ref)continue;let col=0;for(const letter of ref[1])col=col*26+letter.charCodeAt(0)-64;if(col>100)throw Error('课表列数过多。');const val=c[2].match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1]||'';row[col-1]=/\bt="s"/.test(c[1])?strings[Number(val)]||'':/\bt="inlineStr"/.test(c[1])?text(c[2]):decode(val)}return Array.from(row,x=>x||'')}))
}
const weekday=s=>{s=String(s).replace(/\s/g,'');const m=s.match(/(?:星期|周)([一二三四五六日天1-7])/);if(m)return '一二三四五六日'.indexOf(m[1].replace('天','日'))>=0?'一二三四五六日'.indexOf(m[1].replace('天','日')):Number(m[1])-1;return /^[1-7]$/.test(s)?Number(s)-1:-1}
function periods(s){const match=String(s).match(/(?:第)?\s*(\d{1,2})\s*(?:[-—~～至]\s*(\d{1,2}))?\s*(?:节)?/);if(!match)throw Error('缺少节次。');const start=Number(match[1]),end=Number(match[2]||start);if(start<1||end>10||end<start)throw Error('节次需在第1—10节之间。');return {start,end}}
function weeks(s){s=String(s||'').trim();if(!s)return '待确认';if(s.length>100)throw Error('周次内容过长。');return s}
export function lessonsFromRows(rows){
 if(rows.length>1000)throw Error('课表行数过多。');const headerIndex=rows.findIndex(r=>r.some(c=>/^(课程名称|课程|科目)$/.test(c))&&r.some(c=>/^(星期|周几|星期几)$/.test(c)))
 const lessons=[],warnings=[]
 if(headerIndex>=0){const h=rows[headerIndex],col=(pattern)=>h.findIndex(x=>pattern.test(x)),course=col(/^(课程名称|课程|科目)$/),day=col(/^(星期|周几|星期几)$/),period=col(/^(节次|上课节次)$/),room=col(/^(教室|地点|上课地点)$/),week=col(/^(周次|上课周次)$/);if(period<0)throw Error('需要“节次”列，例如 1-2。')
 for(let i=headerIndex+1;i<rows.length;i++){const r=rows[i];if(!r.some(Boolean))continue;try{if(!r[course])throw Error('缺少课程名称');const d=weekday(r[day]);if(d<0)throw Error('无法识别星期');const p=periods(r[period]);lessons.push({day:d,...p,course:r[course].slice(0,120),room:(r[room]||'待确认').slice(0,120),weeks:weeks(r[week])})}catch(e){warnings.push('第'+(i+1)+'行：'+e.message)}}
 }else{
 const hi=rows.findIndex(r=>r.filter(c=>/(?:星期|周)[一二三四五六日天]/.test(c)).length>=5);if(hi<0)throw Error('未识别出课表。请使用带“课程名称、星期、节次、教室、周次”表头的 Excel/CSV，或含周一至周日列的网页课表。')
 const cols=rows[hi].map(weekday);for(let i=hi+1;i<rows.length;i++){const r=rows[i];let p;try{const label=r.find((x,j)=>cols[j]<0&&/\d/.test(x));p=periods(label)}catch{continue}
 for(let j=0;j<r.length;j++){if(cols[j]<0||!r[j]?.trim())continue;const lines=r[j].split(/\n+/).map(x=>x.trim()).filter(Boolean);const course=lines.find(x=>!/^\d/.test(x)&&!/(?:周次|教室|地点)[:：]/.test(x));if(!course){warnings.push('第'+(i+1)+'行课程名称待确认');continue}const room=lines.find(x=>/^(?:教室|地点)[:：]/.test(x));const w=lines.find(x=>/周/.test(x));lessons.push({day:cols[j],...p,course:course.slice(0,120),room:room?room.replace(/^(?:教室|地点)[:：]/,''):'待确认',weeks:weeks(w)})}}
 }
 const unique=[...new Map(lessons.map(x=>[JSON.stringify(x),x])).values()];if(!unique.length)throw Error('没有识别到有效课程，请检查表头与节次。');if(unique.length>200)throw Error('课程数量超过200条。');return {lessons:unique,warnings:[...warnings,...(unique.some(x=>x.weeks==='待确认')?['部分课程未提供周次，请核对；本页将展示学期课程安排，不代表每周均有课。']:[])]}
}
export function parseTimetable({fileName,content}){
 if(typeof fileName!=='string'||fileName.length>200||typeof content!=='string'||content.length>3e6)throw Error('文件无效或超过2MB。');const bytes=Buffer.from(content,'base64');if(bytes.length>2e6||!bytes.length)throw Error('请选择2MB以内的课表。');const ext=fileName.split('.').pop().toLowerCase();let tables
 if(ext==='xlsx')tables=xlsxRows(bytes)
 else if(['csv','tsv'].includes(ext))tables=[csvRows(bytes.toString('utf8').replace(/^\uFEFF/,''))]
 else if(['html','htm','xls'].includes(ext)){const html=bytes.toString('utf8');if(!/<table\b/i.test(html))throw Error('仅支持网页表格式 XLS；旧版二进制 XLS 请另存为 XLSX。');tables=[...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].map(t=>[...t[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(r=>[...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>text(c[1]))))}
 else throw Error('支持 XLSX、CSV、TSV 和网页课表 HTML；PDF、截图请先转为表格。')
 const errors=[];for(const rows of tables){try{return lessonsFromRows(rows)}catch(e){errors.push(e.message)}}throw Error(errors[0]||'没有找到可识别的课表。')
}
export function mountTimetable(app,{db,save,requireAuth}){
 const student=(req,res,next)=>req.user.role==='student'?next():res.status(403).json({message:'仅学生可管理个人课表。'})
 app.get('/api/student/timetable',requireAuth,student,(req,res)=>res.json({item:(db.studentTimetables||[]).find(x=>x.studentId===req.user.id)||null}))
 app.post('/api/student/timetable/preview',requireAuth,student,(req,res)=>{try{res.json(parseTimetable(req.body||{}))}catch(e){res.status(400).json({message:e.message})}})
 app.post('/api/student/timetable',requireAuth,student,(req,res)=>{const {lessons,fileName,term}=req.body||{};if(!Array.isArray(lessons)||!lessons.length||lessons.length>200||typeof fileName!=='string'||fileName.length>200||typeof term!=='string'||!term.trim()||term.length>80)return res.status(400).json({message:'课表数据不完整。'});const clean=[];for(const l of lessons){if(!l||!Number.isInteger(l.day)||l.day<0||l.day>6||!Number.isInteger(l.start)||!Number.isInteger(l.end)||l.start<1||l.end>10||l.end<l.start||!['course','room','weeks'].every(k=>typeof l[k]==='string'&&l[k].length>0&&l[k].length<=120))return res.status(400).json({message:'课程信息无效，请重新识别。'});clean.push({day:l.day,start:l.start,end:l.end,course:l.course,room:l.room,weeks:l.weeks})}const item={studentId:req.user.id,fileName,term:term.trim(),lessons:clean,updatedAt:new Date().toISOString()};db.studentTimetables||=[];db.studentTimetables=db.studentTimetables.filter(x=>x.studentId!==req.user.id);db.studentTimetables.push(item);save();res.json({item})})
}
