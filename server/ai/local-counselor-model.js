// Explicitly verified loopback deployment only. Never route private cases through a cloud alias.
export function localCounselorModel(env=process.env){
 if(env.COUNSELOR_LOCAL_MODEL_VERIFIED!=='true'||!env.COUNSELOR_LOCAL_MODEL?.trim())return null
 try{const url=new URL(env.COUNSELOR_LOCAL_MODEL_URL);if(url.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(url.hostname)||url.username||url.password||url.search||url.hash||!['/v1','/v1/'].includes(url.pathname))return null;return {baseUrl:url.origin+'/v1',model:env.COUNSELOR_LOCAL_MODEL.trim(),apiKey:env.COUNSELOR_LOCAL_MODEL_API_KEY?.trim()||'local-no-secret',local:true}}catch{return null}
}
