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
 // Keep the provider grammar small. Bounds and large enums remain enforced by
 // validate() against the ORIGINAL schema, not this generation-only schema.
 const out={};for(const [key,value] of Object.entries(schema)){
  if(['maxLength','minLength','maxItems','minItems'].includes(key))continue;
  if(key==='enum'){const values=value.filter(v=>v!==null);if(values.length<=12)out[key]=values;else out.description=(schema.description?schema.description+' ':'')+'Allowed values (checked by the application): '+values.join(', ');continue;}
  if(key==='properties'){out[key]=Object.fromEntries(Object.entries(value).map(([k,v])=>[k,geminiSchema(v)]));continue;}
  out[key]=key==='items'?geminiSchema(value):value;
 }
 // Optional object properties multiply decoding branches. Emit a fixed set of
 // keys; existing nullable scalars use null and irrelevant arrays use [].
 if(out.properties)out.required=Object.keys(out.properties);
 return out;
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
function schemaDiagnostic(data){
 // Provider errors can echo input. Export only fixed explanations and paths
 // composed entirely of known request/schema keys, never raw descriptions.
 const error=data?.error||{},message=String(error.message||'');
 const detail=/too (?:many states|complex)|complexity|state (?:limit|space)|nesting (?:depth|limit)|too many (?:nested|optional|properties)/i.test(message)?'schema_complexity':/Unknown name|unknown field|unrecognized field/i.test(message)?'unsupported_parameter':/enum/i.test(message)?'enum_constraint':/type|nullable/i.test(message)?'field_type':/schema/i.test(message)?'schema_validation':'unspecified';
 const keys=new Set(['generation_config','generationConfig','response_json_schema','responseJsonSchema','response_schema','responseSchema','response_format','responseFormat','response_mime_type','responseMimeType','system_instruction','systemInstruction','contents','parts','text','schema','mime_type','mimeType','temperature','max_output_tokens','maxOutputTokens','properties','items','required','type','enum','additionalProperties','additional_properties','maxItems','max_items','maxLength','max_length','action','party_name','lines','due_date','payment_terms','amount_inr','account_name','category_name','document_reference','note','direction_uncertain','document_count','document_number','document_date','document_total_inr','currency','tax_inr','evidence','field','origin','section','quote','item_name','unit_label','units','price_inr','position','source_reference']);
 const safePath=value=>{if(typeof value!=='string'||value.length>240||!/^[A-Za-z_][A-Za-z0-9_.\[\]]*$/.test(value))return null;const segments=value.replace(/\[(\d+)\]/g,'.$1').split('.');return segments.every(s=>keys.has(s)||/^\d{1,3}$/.test(s))?value:null;};
 const paths=[];
 for(const entry of (Array.isArray(error.details)?error.details:[]))for(const violation of (Array.isArray(entry.fieldViolations)?entry.fieldViolations:[])){const p=safePath(violation.field);if(p)paths.push(p);}
 for(const m of message.matchAll(/(?:at|for|field)\s+["']([^"']+)["']/gi)){const p=safePath(m[1]);if(p)paths.push(p);}
 return {detail,parameters:[...new Set(paths)].slice(0,4)};
}
async function geminiInvoice({env,fetchImpl,messages,tool,deadline}){
 const {model}=invoiceProvider(env);
 if(!env.GEMINI_API_KEY)throw Error('Gemini invoice assignment is selected, but GEMINI_API_KEY is missing. Keep the draft and ask the owner to configure it.');
 const system=messages.filter(m=>m.role==='system').map(m=>m.content).join('\n')+'\nReturn the invoice fields directly as JSON matching the supplied schema. Do not wrap them in a function call. Emit every schema key. For unknown or irrelevant nullable fields return null, for irrelevant arrays return [], and direction_uncertain false only when direction is clear. Never invent facts to fill a required key. At most 10 item lines and 48 evidence entries. Evidence field paths must use the allowed field names; these and all length limits are checked again by the application.';
 const body={systemInstruction:{parts:[{text:system}]},contents:messages.filter(m=>m.role!=='system').map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]})),generationConfig:{temperature:0,responseMimeType:'application/json',responseJsonSchema:geminiSchema(tool.function.parameters),maxOutputTokens:6000}};
 const response=await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',headers:{'x-goog-api-key':env.GEMINI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(Math.max(1,Math.min(25000,deadline-Date.now())))});
 if(!response.ok){
  // Never expose provider messages, source text or keys, and never silently switch providers.
  let data;try{data=await response.json();}catch{}
  const category=rejection(data),id=require('node:crypto').randomUUID(),diagnostic=category==='request_schema'?schemaDiagnostic(data):null;
  console.error(JSON.stringify({service:'gemini',stage:'invoice field assignment',status:response.status,category,id,model,...(diagnostic?{diagnostic}:{})}));
  const context=diagnostic?', detail '+diagnostic.detail+(diagnostic.parameters.length?', parameter '+diagnostic.parameters.join('; '):''):'';
  const error=Error('Gemini invoice assignment '+(response.status===429?'reached its rate/quota limit':response.status===401||response.status===403?'authentication/access failed':'request failed')+' (HTTP '+response.status+', reason '+category+context+', reference '+id+'). Your draft is kept for retry. Nothing has been posted.');error.status=response.status===429?429:502;throw error;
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
module.exports={invoiceProvider,geminiInvoice,geminiSchema,rejection,schemaDiagnostic};
