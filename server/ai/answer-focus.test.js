import test from 'node:test'
import assert from 'node:assert/strict'
import {focusedClaims} from './answer-focus.js'
test('general materials question excludes unsolicited category claims',()=>{
 const claims=[{text:'需提供证书或证明材料'},{text:'新闻稿件由宣传中心审核'},{text:'CSP认证不重复加分'}]
 assert.deepEqual(focusedClaims(claims,'综测加分申请需要什么材料'),[claims[0]])
 assert.deepEqual(focusedClaims(claims,'CSP认证需要什么材料'),[claims[0],claims[2]])
})

test('materials plus repetition question does not expand into score ceiling',()=>{
 const a={text:'须提供证书原件或证明材料。'},b={text:'同类项目不重复累计。'},c={text:'总加分上限为3分。'}
 assert.deepEqual(focusedClaims([a,b,c],'需要什么证明材料，同一项目能累计吗？'),[a,b])
})

test('composition question retains all relevant dimensions',()=>{
 const claims=[{text:'德美劳素质分占25%。'},{text:'体育素质分占5%。'},{text:'智育素质分占70%。'}]
 assert.deepEqual(focusedClaims(claims,'综测计分构成'),claims)
})

test('broad rules overview keeps the full scoring formula',()=>{const claim={text:'计分构成：德美劳25%加智育70%加体育5%。'};assert.deepEqual(focusedClaims([claim],'综测的细则'),[claim])})

test('student overview omits administrative details unless explicitly requested',()=>{const formula={text:'计分构成：德美劳25%加智育70%加体育5%。'},excel={text:'数据验算须使用excel表格公式。'},ranking={text:'测评分以专业为单位进行排序。'};assert.deepEqual(focusedClaims([formula,excel,ranking],'综测的细则'),[formula]);assert.deepEqual(focusedClaims([excel],'数据如何验算？'),[excel]);assert.deepEqual(focusedClaims([ranking],'测评分怎么排序？'),[ranking])})

test('scholarship and graduation requirements must not be removed by scoring category filter',()=>{
 const sport={text:'申请奖学金需要满足体育锻炼要求。'}, thesis={text:'毕业论文须达到规定要求。'}
 assert.deepEqual(focusedClaims([sport],'申请奖学金有哪些条件'),[sport])
 assert.deepEqual(focusedClaims([thesis],'毕业有哪些条件'),[thesis])
})
