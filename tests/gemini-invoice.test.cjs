const test=require('node:test'),assert=require('node:assert/strict');
const {geminiInvoice,invoiceProvider}=require('../invoice-provider.cjs');
const {attachmentTool}=require('../assistant-attachments.cjs'),{assistantTool}=require('../assistant-core.cjs');
const {runAssistant}=require('../assistant-engine.cjs'),fixture=require('./attachment-fixture.cjs');
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const env={SAHAY_INVOICE_PROVIDER:'gemini',GEMINI_API_KEY:'secret-test',GROQ_API_KEY:'groq-test'};
const reply=args=>new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify(args)}]}}]}));
test('schema rejection diagnostics retain known parameter paths and never echo arbitrary provider input',async()=>{
 const {schemaDiagnostic}=require('../invoice-provider.cjs');
 assert.deepEqual(schemaDiagnostic({error:{message:'The response schema is too complex for serving.'}}),{detail:'schema_complexity',parameters:[]});
 const data={error:{message:'Invalid JSON payload. Unknown name "PRIVATE CUSTOMER" at "generation_config.response_json_schema": SECRET API KEY',details:[{fieldViolations:[{field:'generation_config.response_json_schema.properties.payment_terms.enum[4]',description:'PRIVATE INVOICE'},{field:'PRIVATE_CUSTOMER'}]}]}};
 const d=schemaDiagnostic(data);assert.equal(d.detail,'unsupported_parameter');assert.deepEqual(d.parameters,['generation_config.response_json_schema.properties.payment_terms.enum[4]','generation_config.response_json_schema']);assert.ok(!JSON.stringify(d).includes('PRIVATE'));
 const logs=[],old=console.error;console.error=s=>logs.push(s);
 try{await assert.rejects(geminiInvoice({env,tool:attachmentTool(assistantTool),messages:[],deadline:Date.now()+30000,fetchImpl:async()=>new Response(JSON.stringify(data),{status:400})}),e=>e.message.includes('unsupported_parameter')&&e.message.includes('payment_terms.enum[4]')&&!e.message.includes('PRIVATE')&&!e.message.includes('SECRET'));}finally{console.error=old;}
 assert.ok(!logs.join('').includes('PRIVATE'));assert.ok(!logs.join('').includes('SECRET'));
});
test('Gemini transport removes unsupported null enums and lengths while preserving local source schema',()=>{
 const {geminiSchema,rejection}=require('../invoice-provider.cjs'),original=attachmentTool(assistantTool).function.parameters,schema=geminiSchema(original);
 assert.deepEqual(schema.properties.payment_terms.enum,['credit','cash','bank','partial']);assert.ok(schema.properties.payment_terms.type.includes('null'));
 assert.ok(original.properties.payment_terms.enum.includes(null));assert.equal(schema.properties.evidence.items.properties.quote.maxLength,undefined);assert.equal(original.properties.evidence.items.properties.quote.maxLength,240);
 for(const [message,category] of [['API key not valid','invalid_api_key'],['Unknown name in generation_config','request_schema'],['User location is not supported','region_restriction'],['Unrelated secret data','unclassified']])assert.equal(rejection({error:{message}}),category);
});
test('Gemini generation schema avoids optional-property, bounded-array and large-enum branch expansion',()=>{
 const {geminiSchema}=require('../invoice-provider.cjs'),original=attachmentTool(assistantTool).function.parameters,schema=geminiSchema(original);
 function check(s){if(s.properties){assert.deepEqual(s.required,Object.keys(s.properties));for(const p of Object.values(s.properties))check(p);}if(s.items)check(s.items);assert.equal(s.maxItems,undefined);if(s.enum)assert.ok(s.enum.length<=12);}
 check(schema);assert.equal(schema.properties.evidence.items.properties.field.enum,undefined);assert.match(schema.properties.evidence.items.properties.field.description,/lines.9.price_inr/);
 assert.equal(original.properties.evidence.maxItems,48);assert.equal(original.properties.evidence.items.properties.field.enum.length,52);assert.notDeepEqual(original.required,Object.keys(original.properties));
});
test('simplified provider grammar does not weaken original evidence bounds, paths or excerpt validation',async()=>{
 const f=fixture(today),options={env,tool:attachmentTool(assistantTool),messages:[],deadline:Date.now()+30000};
 for(const mutate of [a=>a.evidence.push({field:'invented',origin:'file',section:'s1',quote:'x'}),a=>a.evidence=Array.from({length:49},()=>a.evidence[0]),a=>a.evidence[0].quote='x'.repeat(241)]){
  const args=structuredClone(f.args);mutate(args);await assert.rejects(geminiInvoice({...options,fetchImpl:async()=>reply(args)}));
 }
});
test('Groq remains default; invalid provider/model never silently changes provider',()=>{
 assert.equal(invoiceProvider({GEMINI_API_KEY:'key'}).provider,'groq');
 assert.throws(()=>invoiceProvider({SAHAY_INVOICE_PROVIDER:'typo'}));
 assert.throws(()=>invoiceProvider({...env,SAHAY_GEMINI_MODEL:'../../other'}));
});
test('Gemini uses server header and the existing evidence schema, then reaches unchanged review and confirmation flow',async()=>{
 const f=fixture(today),calls=[];let count=0;
 const rpc=async(n,p)=>{calls.push(n);if(n==='sahay_assistant_capabilities')return{version:9,can_write:true};if(n==='sahay_finance_snapshot')return f.snapshot;if(n==='sahay_attachment_status')return{posted:false};if(n==='sahay_ai_request')return p.p_action==='begin'?{claim:'claim'}:p.p_result;throw Error('Unexpected write '+n);};
 const fetchImpl=async(url,options)=>{count++;assert.match(url,/generativelanguage.googleapis.com/);assert.ok(!url.includes(env.GEMINI_API_KEY));assert.equal(options.headers['x-goog-api-key'],env.GEMINI_API_KEY);const body=JSON.parse(options.body);assert.equal(body.generationConfig.responseMimeType,'application/json');assert.ok(body.generationConfig.responseJsonSchema.properties.evidence);return reply(f.args);};
 const body={entity:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',question:f.question,invoice_review_flow:1,attachment:{...f.attachment,facts_from_source:true}};
 const first=await runAssistant(body,{rpc,env,fetchImpl});assert.ok(first.extraction_review);assert.match(first.extraction_review.diagnostics.origin,/Gemini/);assert.equal(first.proposal,undefined);
 const next=await runAssistant({...body,question:'Proceed with reviewed invoice details for this purchase.',invoice_review_submit:true,invoice_review_edits:{},attachment:{...body.attachment,instructions:[f.question],document_state:first.document_state}},{rpc,env,fetchImpl});
 assert.equal(next.proposal.kind,'attachment_entry');assert.equal(count,1);assert.ok(!calls.includes('sahay_ai_action'));
});
test('Gemini rejects incomplete, malformed and blocked output without a second provider request',async()=>{
 const f=fixture(today),tool=attachmentTool(assistantTool),options={env,tool,messages:[{role:'system',content:'policy'},{role:'user',content:'data'}],deadline:Date.now()+30000};
 for(const response of [new Response(JSON.stringify({candidates:[{finishReason:'MAX_TOKENS'}]})),new Response(JSON.stringify({promptFeedback:{blockReason:'SAFETY'}})),reply({...f.args,document_count:'one'}),reply({...f.args,unexpected:'data'}),new Response(JSON.stringify({candidates:[{finishReason:'STOP',content:{parts:[{text:'not json'}]}}]}))]){
  let n=0;await assert.rejects(geminiInvoice({...options,fetchImpl:async()=>{n++;return response;}}));assert.equal(n,1);
 }
});
test('Gemini quota/auth failures preserve a safe error and never leak provider message',async()=>{
 for(const status of [400,403,429,500]){let count=0;await assert.rejects(geminiInvoice({env,tool:attachmentTool(assistantTool),messages:[],deadline:Date.now()+30000,fetchImpl:async()=>{count++;return new Response(JSON.stringify({error:{message:'SECRET DOCUMENT'}}),{status});}}),e=>!e.message.includes('SECRET')&&e.message.includes('Nothing has been posted'));assert.equal(count,1);}
});
