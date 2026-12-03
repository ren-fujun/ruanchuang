// Null means the imported expression needs confirmation; never assume it is weekly.
export function occursInWeek(expression:string, week:number):boolean|null {
 if(!Number.isInteger(week)||week<1||week>60)return null
 let value=expression.normalize('NFKC').replace(/\s/g,'').replace(/^(?:上课)?周次[:：]?/,'').replace(/[—–~～至]/g,'-').replace(/[()（）]/g,'').replace(/第/g,'')
 if(/^(?:每周|全周|全部周)$/.test(value))return true
 if(/^(?:单|双)周$/.test(value))return value[0]==='单'?week%2===1:week%2===0
 const parts=value.split(/[,，、;；/]+/);let matched=false
 for(const part of parts){const m=part.match(/^(\d+)(?:-(\d+))?周?(单周?|双周?)?$/);if(!m)return null
 const from=Number(m[1]),to=Number(m[2]||m[1]);if(from<1||to<from||to>60)return null
 const parity=m[3];if(week>=from&&week<=to&&(!parity||(parity.startsWith('单')?week%2===1:week%2===0)))matched=true
 }return matched
}
