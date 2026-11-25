// Only document field assignment is configurable. Posting never happens here.
function invoiceProvider(env){
 const provider=env.SAHAY_INVOICE_PROVIDER||'groq';
 if(!['groq','gemini'].includes(provider))throw Error('SAHAY_INVOICE_PROVIDER must be groq or gemini.');
 const model=provider==='gemini'?(env.SAHAY_GEMINI_MODEL||'gemini-3.5-flash-lite'):'openai/gpt-oss-20b';
 if(!/^gemini-[a-z0-9.-]+$/.test(model)&&provider==='gemini')throw Error('Invalid Gemini invoice model configuration.');
 return {provider,model};
}
function validate(value,schema,path='response'){
 if(value===null&&([].concat(schema.type||[]).includes('null')))return;
 const types=[].concat(schema.type||[]),type=Array.isArray(value)?'array':value===null?'null':typeof value;
 if(types.length&&!types.includes(type)&&!(types.includes('integer')&&Number.isInteger(value)))throw Error('Gemini returned an invalid invoice field at '+path+'. Retry; nothing has been posted.');
 if(schema.enum&&!schema.enum.includes(value))throw Error('Gemini returned an unsupported invoice value at '+path+'.');
 if(type==='object'){
  for(const key of schema.required||[])if(!Object.hasOwn(value,key))throw Error('Gemini omitted a required invoice field: '+key+'.');
  for(const [key,child] of Object.entries(value)){if(!Object.hasOwn(schema.properties||{},key)){if(schema.additionalProperties===false)throw Error('Gemini returned an unexpected invoice field.');continue;}validate(child,schema.properties[key],path+'.'+key);}
 }
 if(type==='array'){if(schema.maxItems&&value.length>schema.maxItems)throw Error('Gemini returned too many invoice fields.');for(const child of value)validate(child,schema.items,path+'[]');}
 if(type==='string'&&schema.maxLength&&value.length>schema.maxLength)throw Error('Gemini returned an oversized invoice field.');
}
function geminiSchema(schema){
 // Google's enum accepts strings/numbers. Nullability belongs in type, not enum.
 // Length constraints are enforced locally; do not send unsupported keywords.
 const out={};for(const [key,value] of Object.entries(schema)){
  if(key==='maxLength'||key==='minLength')continue;
  if(key==='enum'){out[key]=value.filter(v=>v!==null);continue;}
  if(key==='properties'){out[key]=Object.fromEntries(Object.entries(value).map(([k,v])=>[k,geminiSchema(v)]));continue;}
  out[key]=key==='items'?geminiSchema(value):value;
 }return out;
}
function rejection(data){
 const error=data?.error||{},message=String(error.message||''),reasons=(Array.isArray(error.details)?error.details:[]).map(d=>String(d.reason||''));
 if(reasons.includes('API_KEY_INVALID')||/API key not valid|invalid API key/i.test(message))return 'invalid_api_key';
 if(/API_KEY_SERVICE_BLOCKED|API_KEY_HTTP_REFERRER_BLOCKED|API_KEY_IP_ADDRESS_BLOCKED/.test(reasons.join(' ')))return 'key_restriction';
 if(/location|region|country/i.test(message))return 'region_restriction';
 if(/billing|paid tier|free tier/i.test(message))return 'billing_or_tier';
 if(/not found|not supported.*model|model.*not supported/i.test(message))return 'model_access';
 if(/schema|enum|generation_config|generationConfig|response.*format|Unknown name|Invalid JSON payload/i.test(message))return 'request_schema';
 return 'unclassified';
}
async function geminiInvoice({env,fetchImpl,messages,tool,deadline}){
 const {model}=invoiceProvider(env);
 if(!env.GEMINI_API_KEY)throw Error('Gemini invoice assignment is selected, but GEMINI_API_KEY is missing. Keep the draft and ask the owner to configure it.');
 const system=messages.filter(m=>m.role==='system').map(m=>m.content).join('\n')+'\nReturn the invoice fields directly as JSON matching the supplied schema. Do not wrap them in a function call.';
 const body={systemInstruction:{parts:[{text:system}]},contents:messages.filter(m=>m.role!=='system').map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]})),generationConfig:{temperature:0,responseMimeType:'application/json',responseJsonSchema:geminiSchema(tool.function.parameters),maxOutputTokens:6000}};
 const response=await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',headers:{'x-goog-api-key':env.GEMINI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(Math.max(1,Math.min(25000,deadline-Date.now())))});
 if(!response.ok){
  // Never expose provider messages, source text or keys, and never silently switch providers.
  let data;try{data=await response.json();}catch{}
  const category=rejection(data),id=require('node:crypto').randomUUID();
  console.error(JSON.stringify({service:'gemini',stage:'invoice field assignment',status:response.status,category,id,model}));
  const error=Error('Gemini invoice assignment '+(response.status===429?'reached its rate/quota limit':response.status===401||response.status===403?'authentication/access failed':'request failed')+' (HTTP '+response.status+', reason '+category+', reference '+id+'). Your draft is kept for retry. Nothing has been posted.');error.status=response.status===429?429:502;throw error;
 }
 const data=await response.json(),candidate=data.candidates?.[0];
 if(data.promptFeedback?.blockReason||data.candidates?.length!==1||candidate?.finishReason!=='STOP')throw Error('Gemini could not complete the invoice extraction. Your draft is kept; nothing has been posted.');
 const parts=candidate.content?.parts;
 if(!Array.isArray(parts)||parts.some(p=>p.functionCall||p.inlineData))throw Error('Gemini returned an unsupported invoice response.');
 const text=parts.filter(p=>!p.thought).map(p=>p.text||'').join('');
 if(Buffer.byteLength(text)>40000)throw Error('Gemini invoice response is too large.');
 let args;try{args=JSON.parse(text);}catch{throw Error('Gemini returned incomplete invoice JSON. Retry; nothing has been posted.');}
 validate(args,tool.function.parameters);
 return {args,provider:'gemini',model};
}
module.exports={invoiceProvider,geminiInvoice,geminiSchema,rejection};
