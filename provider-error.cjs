const {createHash}=require('node:crypto');
const {failedCall,diagnoseCall}=require('./tool-validation.cjs');
const responseDiagnostics=new WeakMap();
async function providerError(response,stage){
 let data;try{data=await response.json();}catch{}
 const raw=data?.error?.code,code=typeof raw==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(raw)?raw:'unknown';
 const retry=response.headers?.get('retry-after'),wait=retry&&/^\d{1,5}$/.test(retry)?' Retry after '+retry+' seconds.':'';
 const reason=response.status===429?'Groq rate/token allowance reached':response.status===401||response.status===403?'Groq authentication/access failed':response.status===400?'Groq rejected the planner/tool request':response.status===413?'The request exceeds the provider size limit':'Groq service request failed';
 const issues=responseDiagnostics.get(response)||[];
 console.error(JSON.stringify({service:'groq',stage,status:response.status,code,...toolDiagnostic(data),...(issues.length?{schema_errors:issues}:{})}));
 const detail=issues.length?' Format check: '+issues.slice(0,3).map(e=>e.path+' expected '+e.expected+'; received '+e.received).join(' | ')+'.':'';
 const error=Error(reason+' ('+stage+', HTTP '+response.status+', code '+code+').'+detail+wait+' Your Sahay dashboard allowance is separate. No entry was posted.');error.status=response.status===429?429:502;return error;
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
 const body=JSON.parse(options.body);
 async function inspect(response,repair=false){
  let data;try{data=await response.clone().json();}catch{return response;}
  let issues=[];
  if(response.status===400&&data?.error?.code==='tool_use_failed')issues=diagnoseCall(failedCall(data.error.failed_generation),body.tools);
  // Validate repaired document output before interpretation. Leave successful
  // first responses on the existing normalization/evidence-validation path.
  if(repair&&response.ok&&body.tools?.length===1&&body.tools[0].function?.name==='prepare_attachment_entry'){
   const choice=data.choices?.[0],calls=choice?.message?.tool_calls;
   if(choice?.finish_reason!=='length'&&calls?.length===1){const call=failedCall(calls);if(call)issues=diagnoseCall(call,body.tools);}
   if(issues.length)response=new Response(JSON.stringify({error:{code:'tool_use_failed',message:'Local argument schema validation failed'}}),{status:400});
  }
  if(issues.length)responseDiagnostics.set(response,issues);
  return response;
 }
 let first=await fetchImpl(url,options);
 // Groq's per-minute token limit usually clears within seconds. Wait once and retry
 // when Groq says how long, and the request still has time left; otherwise report it.
 if(first.status===429){
  const raw=first.headers?.get('retry-after'),wait=raw&&/^\d{1,3}(?:\.\d+)?$/.test(raw)?Number(raw):NaN;
  if(wait<=20&&deadline-Date.now()>wait*1000+8000&&!options.signal?.aborted){
   console.error(JSON.stringify({service:'groq',stage,status:429,recovery:'wait_and_retry',wait_seconds:wait}));
   await new Promise(resolve=>setTimeout(resolve,Math.ceil(wait*1000)+300));
   first=await fetchImpl(url,{...options,signal:AbortSignal.timeout(Math.max(1000,Math.min(20000,deadline-Date.now())))});
  }
 }
 let response=await inspect(first);
 if(response.status!==400)return response;
 let data;try{data=await response.clone().json();}catch{return response;}
 if(data?.error?.code!=='tool_use_failed'||recovery.remaining<1||deadline-Date.now()<2500||options.signal?.aborted)return response;
 recovery.remaining--;
 const issues=responseDiagnostics.get(response)||[];
 console.error(JSON.stringify({service:'groq',stage,status:400,code:'tool_use_failed',recovery:'retry_once',...toolDiagnostic(data),...(issues.length?{schema_errors:issues}:{})}));
 body.temperature=0;
 const feedback=issues.length?' Specific schema errors (format feedback only): '+JSON.stringify(issues):' The rejected generation could not be safely parsed; regenerate from the original source and schema.';
 body.messages=[...body.messages,{role:'system',content:'The previous generation failed tool validation. Return exactly one tool call from the provided tools, with valid JSON arguments conforming to its schema. Never emit pseudo-function syntax or plain text. Use respond for a final answer if that tool is available. Do not add or infer facts from this recovery instruction. Repair formatting only using the original source; do not invent missing evidence, change amounts or dates, or treat a repair as approval. Unknown fields must follow the schema null/omission rules.'+feedback}];
 return inspect(await fetchImpl(url,{...options,body:JSON.stringify(body),signal:AbortSignal.any([...(options.signal?[options.signal]:[]),AbortSignal.timeout(Math.max(1000,Math.min(20000,deadline-Date.now())))])}),true);
}
module.exports={providerError,groqFetch,toolDiagnostic};
