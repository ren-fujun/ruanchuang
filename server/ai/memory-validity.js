const DAY=86400000
const historical=reason=>({automatic:false,reason,activeClaims:[],retiredClaims:[]})
// Pure read-time projection: rebuilding a card must never renew its source age.
export function memoryValidity(card,{source,now=Date.now(),policies={}}={}){
 const event=source?.timeline?.find(e=>e.id===card.eventId)
 const at=Date.parse(event?.at||card.resolvedAt||card.at),clock=typeof now==='function'?now():Number(now)
 if(!Number.isFinite(at)||!Number.isFinite(clock)||at>clock)return historical('source-time-invalid')
 if(clock-at>=180*DAY)return historical('source-expired')
 if(card.needsReconciliation)return historical('unverified-conflict')
 if(card.status&&card.status!=='ready')return historical('not-ready')
 if(card.schema<4||!Array.isArray(card.policyRefs)||!Array.isArray(card.policyClaims))return historical('policy-mapping-missing')
 if(card.policyMappingStatus==='methods-only'&&card.policyRefs.length===0&&card.policyClaims.length===0)return {automatic:true,reason:null,activeClaims:[],retiredClaims:[]}
 if(card.policyMappingStatus!=='verified'||!card.policyRefs.length||!card.policyClaims.length)return historical('policy-mapping-unverified')
 const mapped=new Set(card.policyClaims.flatMap(c=>Array.isArray(c.policyRefs)?c.policyRefs:[]))
 if(card.policyRefs.some(ref=>!mapped.has(ref))||card.policyClaims.some(c=>!Array.isArray(c.policyRefs)||!c.policyRefs.length||!c.sourceRefs?.length))return historical('policy-mapping-incomplete')
 const activeClaims=[],retiredClaims=[]
 for(const claim of card.policyClaims){let retired=false
  for(const ref of claim.policyRefs){if(!card.policyRefs.includes(ref))return historical('policy-mapping-incomplete');const split=ref.indexOf('#'),doc=ref.slice(0,split),article=ref.slice(split+1),p=policies[doc],version=card.policyVersions?.[doc];if(split<1||!article||!p||!version||!p.version)return historical('policy-version-unknown');const clause=p.clauses?.[article],clauseVersion=card.policyClauseVersions?.[ref];if(p.supersededBy||p.active===false||clause?.active===false||clause?.retired)retired=true;else if(clauseVersion&&clause){if(clause.version!==clauseVersion)retired=true}else if(p.version!==version)retired=true}
  ;(retired?retiredClaims:activeClaims).push(claim)
 }
 return {automatic:true,reason:retiredClaims.length?'policy-claims-retired':null,activeClaims,retiredClaims}
}
