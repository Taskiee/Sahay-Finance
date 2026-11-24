const {createHash}=require('node:crypto');
async function providerError(response,stage){
 let data;try{data=await response.json();}catch{}
 const raw=data?.error?.code,code=typeof raw==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(raw)?raw:'unknown';
 const retry=response.headers?.get('retry-after'),wait=retry&&/^\d{1,5}$/.test(retry)?' Retry after '+retry+' seconds.':'';
 const reason=response.status===429?'Groq rate/token allowance reached':response.status===401||response.status===403?'Groq authentication/access failed':response.status===400?'Groq rejected the planner/tool request':response.status===413?'The request exceeds the provider size limit':'Groq service request failed';
 console.error(JSON.stringify({service:'groq',stage,status:response.status,code,...toolDiagnostic(data)}));
 const error=Error(reason+' ('+stage+', HTTP '+response.status+', code '+code+').'+wait+' Your Sahay dashboard allowance is separate. No entry was posted.');error.status=response.status===429?429:502;return error;
}
function toolDiagnostic(data){
 const e=data?.error||{},failed=e.failed_generation,raw=typeof failed==='string'?failed:failed?JSON.stringify(failed):'';
 const message=String(e.message||'')+' '+(typeof failed==='object'?String(failed?.reason||''):'');
 const category=/not.*(?:request.tools|provided|registered)|unknown.*(?:tool|function)/i.test(message)?'unavailable_tool':/json/i.test(message)?'invalid_json':/argument|schema|parameter/i.test(message)?'invalid_arguments':/required|must.*tool/i.test(message)?'required_tool_missing':'invalid_tool_generation';
 const name=raw.match(/(?:function=|\"name\"\s*:\s*\")([a-z_]{1,60})/i)?.[1];
 const known=['get_draft_status','financial_analysis','find_records','cash_forecast','read_attachment','continue_attachment','prepare_bookkeeping','respond','render_reply','prepare_attachment_entry','patch_transaction','bookkeeping_assistant'];
 // No raw provider message, generated arguments, document text or credentials in logs.
 return {category,...(name?{attempted_tool:known.includes(name)?name:'unregistered_tool'}:{}),...(raw?{generation_bytes:Buffer.byteLength(raw),generation_sha256:createHash('sha256').update(raw).digest('hex')}:{} )};
}
async function groqFetch(fetchImpl,url,options,{deadline=Date.now()+45000,recovery={remaining:1},stage='conversation'}={}){
 let response=await fetchImpl(url,options);
 if(response.status!==400)return response;
 let data;try{data=await response.clone().json();}catch{return response;}
 if(data?.error?.code!=='tool_use_failed'||recovery.remaining<1||deadline-Date.now()<2500||options.signal?.aborted)return response;
 recovery.remaining--;
 console.error(JSON.stringify({service:'groq',stage,status:400,code:'tool_use_failed',recovery:'retry_once',...toolDiagnostic(data)}));
 const body=JSON.parse(options.body);body.temperature=0;
 body.messages=[...body.messages,{role:'system',content:'The previous generation failed tool validation. Return exactly one tool call from the provided tools, with valid JSON arguments conforming to its schema. Never emit pseudo-function syntax or plain text. Use respond for a final answer if that tool is available. Do not add or infer facts from this recovery instruction.'}];
 return fetchImpl(url,{...options,body:JSON.stringify(body),signal:AbortSignal.any([...(options.signal?[options.signal]:[]),AbortSignal.timeout(Math.max(1000,Math.min(20000,deadline-Date.now())))])});
}
module.exports={providerError,groqFetch,toolDiagnostic};
