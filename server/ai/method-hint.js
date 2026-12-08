// History can affect the order of a safe check, never the current policy or outcome.
export function methodHint(plan,methods){
 if(plan.crossScope||plan.oldPeriod||!plan.facet)return null
 for(const item of methods){const text=typeof item==='string'?item:item.text
  if(text==='核对适用的当期规定或通知。'&&!/当期|官方通知/.test(plan.nextStep))return {source:text,text:'可先核对适用的当期通知。'}
  if(text==='确认相关材料或提交记录。'&&plan.submitted&&!/收件记录/.test(plan.nextStep))return {source:text,text:'可先核对本次收件记录。'}
 }
 return null
}
