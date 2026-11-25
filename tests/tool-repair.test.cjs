const test=require('node:test'),assert=require('node:assert/strict');
const {schemaErrors,failedCall}=require('../tool-validation.cjs'),{groqFetch,providerError}=require('../provider-error.cjs');
const {attachmentTool}=require('../assistant-attachments.cjs'),{assistantTool}=require('../assistant-core.cjs'),fixture=require('./attachment-fixture.cjs');
const tool=attachmentTool(assistantTool),f=fixture('2026-11-25');
const response=args=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{function:{name:tool.function.name,arguments:JSON.stringify(args)}}]}}]}));
const failure=args=>new Response(JSON.stringify({error:{code:'tool_use_failed',message:'Invalid tool arguments PRIVATE SOURCE',failed_generation:'<function=prepare_attachment_entry>'+JSON.stringify(args)+'</function>'}}),{status:400});
const options={body:JSON.stringify({temperature:0.1,messages:[{role:'user',content:'Original source'}],tools:[tool],tool_choice:'required'})};
test('format diagnostics name known fields without logging argument values or unknown names',()=>{
 const args=structuredClone(f.args);args.lines[0].units='PRIVATE VALUE';delete args.tax_inr;args.evidence[0].quote='x'.repeat(241);args['PRIVATE NAME']='secret';
 const errors=schemaErrors(args,tool.function.parameters);assert.ok(errors.some(e=>e.path==='arguments.lines[0].units'&&e.expected==='integer or null'&&e.received==='string'));assert.ok(errors.some(e=>e.path==='arguments.tax_inr'&&e.rule==='required'));assert.ok(errors.some(e=>e.rule==='maxLength'));assert.ok(!JSON.stringify(errors).includes('PRIVATE'));
 assert.deepEqual(failedCall('<function=prepare_attachment_entry>'+JSON.stringify(f.args)+'</function>').args,f.args);assert.equal(failedCall('untrusted plain text'),null);
});
test('one repair receives the exact schema errors, retains original source, and returns a revalidated answer',async()=>{
 const args=structuredClone(f.args);args.lines[0].units='2';const recovery={remaining:1},logs=[],old=console.error;let n=0;console.error=v=>logs.push(v);
 try{
  const result=await groqFetch(async(u,o)=>{n++;if(n===1)return failure(args);const b=JSON.parse(o.body);assert.equal(b.messages[0].content,'Original source');assert.match(b.messages.at(-1).content,/arguments.lines\[0\].units/);assert.match(b.messages.at(-1).content,/integer or null/);assert.ok(!b.messages.at(-1).content.includes('PRIVATE SOURCE'));return response(f.args);},'test',options,{recovery});
  assert.equal(result.status,200);assert.equal(n,2);assert.equal(recovery.remaining,0);assert.ok(logs.some(s=>s.includes('schema_errors')));assert.ok(!logs.join('').includes('PRIVATE SOURCE'));
 }finally{console.error=old;}
});
test('malformed repaired document arguments are caught and repair exhaustion exposes safe field details',async()=>{
 const args=structuredClone(f.args);args.lines[0].units='2';let n=0;
 const result=await groqFetch(async()=>++n===1?failure(args):response(args),'test',options);assert.equal(result.status,400);assert.equal(n,2);
 const error=await providerError(result,'bookkeeping planner');assert.match(error.message,/arguments.lines\[0\].units/);assert.match(error.message,/received string/);assert.ok(!error.message.includes('Heera'));
});
test('successful first responses retain the existing application normalization path without an extra call',async()=>{
 const args={...f.args,payment_terms:'Credit - unpaid'};let n=0;const result=await groqFetch(async()=>{n++;return response(args);},'test',options);assert.equal(result.status,200);assert.equal(n,1);
});
test('schema repair never converts fabricated evidence into verified transaction facts',async()=>{
 const {runAssistant}=require('../assistant-engine.cjs');let n=0;const args=structuredClone(f.args);args.lines[0].units='2';const repaired=structuredClone(f.args);repaired.lines[0].price_inr='999';
 const rpc=async(name,p)=>name==='sahay_assistant_capabilities'?{version:9,can_write:true}:name==='sahay_finance_snapshot'?f.snapshot:name==='sahay_attachment_status'?{posted:false}:name==='sahay_ai_request'?(p.p_action==='begin'?{claim:'claim'}:p.p_result):Promise.reject(Error('Unexpected write '+name));
 const result=await runAssistant({entity:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',question:f.question,invoice_review_flow:1,attachment:{...f.attachment,facts_from_source:true}},{rpc,env:{GROQ_API_KEY:'test'},fetchImpl:async()=>++n===1?failure(args):response(repaired)});
 assert.equal(n,2);assert.equal(result.proposal,undefined);assert.ok(result.extraction_review);assert.ok(result.document_state.missing.some(s=>/price/i.test(s)));
});
