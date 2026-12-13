const test=require('node:test'),assert=require('node:assert/strict');
const {parseAttachment,prepareAttachment,resolveEvidence,sourceExcerpt}=require('../assistant-attachments.cjs');
const {interpretAssistant}=require('../assistant-core.cjs');
const {groqFetch,providerError}=require('../provider-error.cjs');
const {runConversation}=require('../conversation-engine.cjs');
const fixture=require('./attachment-fixture.cjs'),day='2026-11-24';
const prepare=(f)=>prepareAttachment(f.args,{attachment:parseAttachment({...f.attachment,facts_from_source:true},f.question),question:f.question},f.snapshot,day,interpretAssistant);
const failed=()=>new Response(JSON.stringify({error:{code:'tool_use_failed',message:'Tool call arguments are not valid JSON',failed_generation:'PRIVATE CUSTOMER secret-api-key 12345'}}),{status:400});
const reply=(name,args)=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));
test('page labels, canonical field aliases and PDF whitespace resolve to original source excerpts',()=>{
 const f=fixture(day);f.attachment.sections[0].text=f.attachment.sections[0].text.replace('Heera Stores','Heera\n  Stores');
 for(const e of f.args.evidence)if(e.origin==='file')e.section='Page 1';
 f.args.evidence.find(e=>e.field==='lines.0.units').field='lines[0].quantity';
 const r=prepare(f);assert.equal(r.proposal.entry.kind,'purchase');assert.equal(r.proposal.entry.lines[0].price,6000);
 assert.equal(r.proposal.source.evidence.find(e=>e.field==='party_name').quote,'Heera\n  Stores');
});
test('irrelevant category, amount, account and stale line fields cannot derail the selected action',()=>{
 const f=fixture(day);Object.assign(f.args,{category_name:'Invented category',amount_inr:'999',account_name:'Wrong account'});
 assert.equal(prepare(f).proposal.entry.kind,'purchase');
 const text='Receipt E1\nDate '+day+'\nCurrency INR\nTax 0\nRent 250.00\nTotal 250.00\nFully paid cash';
 const expense={question:'Record this expense',attachment:{...f.attachment,sections:[{reference:'Page 1',text}]},snapshot:f.snapshot,args:{action:'expense',document_count:1,document_date:day,document_total_inr:'250',currency:'INR',tax_inr:'0',category_name:'Rent',account_name:'Cash',amount_inr:'250',payment_terms:'invented',party_name:'Wrong party',lines:[{item_name:'Wrong item',units:999,price_inr:'999'}],evidence:[]}};
 for(const [field,quote] of Object.entries({document_date:day,document_total_inr:'Total 250.00',currency:'INR',tax_inr:'Tax 0',category_name:'Rent',account_name:'paid cash',amount_inr:'Rent 250.00'}))expense.args.evidence.push({field,origin:'file',section:'Page 1',quote});
 assert.equal(prepare(expense).proposal.entry.kind,'expense');
});
test('ambiguous quotations, a valid wrong section, forged values and owner authority remain guarded',()=>{
 const source=parseAttachment({...fixture(day).attachment,sections:[{reference:'Page 1',text:'Amount 120.00'},{reference:'Page 2',text:'Amount 120.00'}]},'post purchase');
 assert.equal(resolveEvidence(source,{origin:'file',section:'unknown',quote:'Amount 120.00'},'120'),null);
 assert.ok(resolveEvidence(source,{origin:'file',section:'Page 2',quote:'Amount 120.00'},'120'));
 source.sections[1].text='Amount 999.00';assert.equal(resolveEvidence(source,{origin:'file',section:'s2',quote:'Amount 120.00'},'120'),null);
 assert.equal(resolveEvidence(source,{origin:'file',section:'Page 1',quote:'Amount 120.00'},'999'),null);
 assert.equal(resolveEvidence(source,{origin:'user',section:'user',quote:'Amount 120.00'},'120'),null);
 const f=fixture(day);f.args.lines[0].price_inr='999';const r=prepare(f);assert.equal(r.proposal,undefined);assert.match(r.text,/Please confirm Line 1/);assert.ok(!r.text.includes('repeat all'));
});
test('tool-generation recovery retries once, shares a budget, and never logs source content or secrets',async()=>{
 const logs=[],old=console.error;console.error=v=>logs.push(v);
 try{
  let calls=0;const recovery={remaining:1},options={body:JSON.stringify({temperature:0.2,messages:[{role:'user',content:'private question'}],tools:[],tool_choice:'required'})};
  const fetchImpl=async(u,o)=>{calls++;if(calls===2){const b=JSON.parse(o.body);assert.equal(b.temperature,0);assert.match(b.messages.at(-1).content,/exactly one tool call/);return new Response('{}');}return failed();};
  assert.equal((await groqFetch(fetchImpl,'test',options,{recovery})).status,200);assert.equal(calls,2);
  const r=await groqFetch(fetchImpl,'test',options,{recovery});assert.equal(r.status,400);assert.equal(calls,3);await providerError(r,'conversation');
  assert.ok(logs.some(v=>v.includes('generation_sha256')));assert.ok(logs.some(v=>v.includes('invalid_json')));assert.ok(!logs.join('').includes('PRIVATE CUSTOMER'));assert.ok(!logs.join('').includes('secret-api-key'));assert.ok(!logs.join('').includes('private question'));
 }finally{console.error=old;}
});
test('rate limits, auth failures, unrelated bad requests and exhausted deadlines do not retry',async()=>{
 for(const status of [429,401,403,413,500,400]){let calls=0;await groqFetch(async()=>{calls++;return new Response(JSON.stringify({error:{code:'other'}}),{status});},'test',{body:'{}'});assert.equal(calls,1);}
 let calls=0;await groqFetch(async()=>{calls++;return failed();},'test',{body:'{}'},{deadline:Date.now()+100});assert.equal(calls,1);
 {let calls=0;const r=await groqFetch(async()=>{calls++;return calls===1?new Response(JSON.stringify({error:{code:'rate_limit_exceeded'}}),{status:429,headers:{'retry-after':'0'}}):new Response('{}',{status:200});},'test',{body:'{}'});assert.equal(calls,2);assert.equal(r.status,200);}
 {let calls=0;const r=await groqFetch(async()=>{calls++;return new Response('{}',{status:429,headers:{'retry-after':'30'}});},'test',{body:'{}'});assert.equal(calls,1);assert.equal(r.status,429);}
 {let calls=0;const r=await groqFetch(async()=>{calls++;return new Response('{}',{status:429,headers:{'retry-after':'1'}});},'test',{body:'{}'},{deadline:Date.now()+3000});assert.equal(calls,1);assert.equal(r.status,429);}
});
function conversationHarness(sequence){
 const f=fixture(day),calls=[];let models=0;
 const rpc=async(name,args)=>{calls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:9,can_write:true};if(name==='sahay_finance_snapshot')return f.snapshot;if(name==='sahay_attachment_status')return{posted:false};if(name==='sahay_conversation_request')return args.p_action==='begin'?{claim:'claim'}:args.p_result||{};throw Error('Unexpected mutation '+name);};
 return {f,calls,count:()=>models,options:{rpc,env:{GROQ_API_KEY:'test'},fetchImpl:async()=>{models++;return sequence.shift()();}},body:{entity:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',mode:'unified',conversation_version:1,question:'What information is in the uploaded PDF?',documents_context:[f.attachment]}};
}
test('document conversation recovers a real tool loop under a single app reservation',async()=>{
 const h=conversationHarness([failed,()=>reply('read_attachment',{}),()=>reply('respond',{kind:'business',answer:'This document shows a total of INR 120.00.'})]);
 const r=await runConversation(h.body,h.options);assert.match(r.text,/120/);assert.equal(h.count(),3);assert.equal(r.proposal,undefined);assert.equal(h.calls.filter(c=>c.args.p_action==='begin').length,1);
});
test('repeated document tool failure returns honest extracted excerpts without changing a pending trade',async()=>{
 const h=conversationHarness([failed,failed]);const r=await runConversation({...h.body,trade_state:{version:1,direction:'sale',lines:[{}]}},h.options);
 assert.equal(h.count(),2);assert.equal(r.document_fallback,true);assert.match(r.text,/text extracted/);assert.match(r.text,/Heera Stores/);assert.equal(r.trade_state,undefined);assert.equal(r.task,undefined);assert.equal(r.proposal,undefined);assert.ok(!h.calls.some(c=>c.name==='sahay_ai_action'));
});


test('normalised excerpts preserve numeric token boundaries and punctuation',()=>{
 assert.equal(sourceExcerpt('Total 1200.00','120'),null);assert.equal(sourceExcerpt('Tax 0.18','0'),null);assert.equal(sourceExcerpt('notcash','cash'),null);
 assert.equal(sourceExcerpt('Tax (0%)   0.00','Tax (0%) 0.00'),'Tax (0%)   0.00');
});


test('conversation and delegated planner share one recovery attempt and never retry a write',async()=>{
 const h=conversationHarness([failed,()=>reply('prepare_bookkeeping',{instruction:'Prepare purchase',document_id:'a'.repeat(64),entry_type:'purchase'}),failed]);
 await assert.rejects(runConversation({...h.body,question:'Prepare a credit purchase from this file, due 2099-11-30',new_document_ids:['a'.repeat(64)]},h.options),/bookkeeping planner/);
 assert.equal(h.count(),3);assert.equal(h.calls.filter(c=>c.args.p_action==='begin').length,1);assert.ok(!h.calls.some(c=>c.name==='sahay_ai_action'));
});
