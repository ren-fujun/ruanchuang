// Remove unsolicited category-specific claims; never rewrite policy text or citations.
const categories=[/新闻|稿件|宣传|新媒体/,/礼仪|文艺演出/,/CSP/i,/体育|体测/,/德美劳|德育/,/竞赛/,/论文|专利/]
export function focusedClaims(claims,question){
 const asksMaterials=/材料|证明|证书/.test(question), asksRepeat=/累计|重复|叠加/.test(question)
 const asksComposition=/综测|综合素质|综合测评/.test(question) && /构成|组成|怎么算|计算|计分|细则|总览|概览/.test(question)
 const asksAdministration=/验算|excel|复制粘贴|表格格式|数据作废|排序|排名|专业为单位/i.test(question)
 const administrativeOnly=claim=>/验算|excel|复制粘贴|表格格式|数据作废|以专业为单位.*排/i.test(claim.text) && !/计分构成|测评分[=＝]|25%|70%/.test(claim.text)
 return claims.filter(claim=>(asksAdministration || !administrativeOnly(claim)) && !(asksMaterials && asksRepeat && /上限|总分|满分/.test(claim.text) && !/材料|证明|证书|重复|累计|叠加/.test(claim.text)) && (!(/综测|综合素质|综合测评|加分/.test(question) || categories.some(category=>category.test(question))) || asksComposition || !categories.some(category=>category.test(claim.text) && !category.test(question))))
}
