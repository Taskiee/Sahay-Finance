const test=require('node:test'),assert=require('node:assert/strict'),fixture=require('./finance-fixture.cjs');
const {runConversation,finalResponse,safeContext,boundedMessages,readTools}=require('../conversation-engine.cjs'),{financialTool,recordsTool,forecastTool,nameMatch}=require('../conversation-data.cjs');
const today='2026-11-20',entity='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const call=(name,args)=>({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call-'+name,type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]});
async function chat(question,script,{write=false,body={},snapshot=fixture(),cap=8,draft}={}){
 let position=0,cached;const rpcCalls=[],modelCalls=[];
 const rpc=async(name,args)=>{rpcCalls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:cap,can_write:write};if(name==='sahay_finance_snapshot')return snapshot;if(name==='sahay_attachment_status')return{posted:false};if(name==='sahay_conversation_draft')return draft||{found:false};if(['sahay_conversation_request','sahay_ai_request'].includes(name)){if(args.p_action==='begin')return cached?{cached}:{claim:'claim'};if(args.p_action==='finish')return cached=args.p_result;return{};}throw Error('Unexpected write '+name);};
 const fetchImpl=async(url,options)=>{const payload=JSON.parse(options.body);modelCalls.push(payload);const next=script[position++];if(typeof next==='function')return next(payload);if(next?.status)return new Response('{}',{status:next.status});if(!next)throw Error('Too many model requests');return new Response(JSON.stringify(call(next[0],next[1])));};
 const input={entity,request,question,history:[],...body},options={rpc,fetchImpl,env:{GROQ_API_KEY:'secret'}};const answer=await runConversation(input,options);return{answer,rpcCalls,modelCalls,retry:()=>runConversation(input,options)};
}
test('arbitrary wording reaches AI-selected financial tools and produces a focused natural answer',async()=>{
 const r=await chat('Tell how my business is doing',[['financial_analysis',{topic:'overview',from:'2026-11-01',to:today}],['respond',{kind:'business',answer:'Your recorded business made a loss of ₹1,300.00 this month. Let’s break down the expenses and sales.',followups:['Break that down','What should I focus on?']}]]);
 assert.match(r.answer.text,/Let’s break/);assert.ok(!r.answer.text.startsWith('Posted analysis'));assert.equal(r.answer.followups.length,2);assert.equal(r.answer.conversation_context.topic,'overview');assert.deepEqual(await r.retry(),r.answer);assert.equal(r.modelCalls.length,2);assert.ok(r.rpcCalls.every(c=>!/sahay_post|sahay_pay|sahay_ai_action/.test(c.name)));
});
test('cash-flow concepts and simpler explanations do not fetch invented business figures',async()=>{
 const r=await chat('Explain concept of cash flow',[['respond',{kind:'concept',answer:'Cash flow is money coming in and going out. For example, collecting ₹100.00 and paying ₹60.00 leaves ₹40.00. Those are hypothetical numbers, not your records.'}]]);assert.match(r.answer.text,/hypothetical/);assert.equal(r.modelCalls.length,1);assert.equal(r.answer.links.length,0);
 const next=await chat('Make that simpler',[['respond',{kind:'concept',answer:'Think of a bucket: receipts fill it and payments empty it.'}]],{body:{history:[{role:'user',content:'Explain cash flow'},{role:'assistant',content:r.answer.text}]}});assert.ok(next.modelCalls[0].messages.some(m=>m.content.includes('hypothetical')));assert.match(next.answer.text,/bucket/);
});
test('party sales lookup resolves names, filters by real ID and preserves reference context',async()=>{
 const s=fixture();s.parties[0].name='Gupta and Co.';const id=s.parties[0].id;
 const r=await chat('tell all the sale i am doing to gupta and co',[['find_records',{type:'parties',search:'gupta & co'}],['find_records',{type:'sales',party_id:id}],['respond',{kind:'business',answer:'I found one saved sale to Gupta and Co. The list covers all dates; its current status and source invoice are linked.'}]],{snapshot:s});
 assert.ok(r.answer.links.some(l=>l.route.includes('invoice/view')));assert.ok(r.answer.conversation_context.references.some(p=>p.id===id));assert.ok(r.modelCalls[1].messages.some(m=>m.role==='tool'&&m.content.includes('Gupta and Co.')));
});
test('posted/reversed/non-posting and pending draft states are retrieved rather than guessed',async()=>{
 const s=fixture();s.documents=[{id:'quote-12345678',kind:'estimate',document_date:today,party_id:s.parties[0].id}];
 assert.equal(recordsTool(s,{type:'all',reference:'rent-oct'},today).data.records[0].status,'reversed');assert.equal(recordsTool(s,{type:'all',reference:'quote-12345678'},today).data.records[0].status,'non-posting document');
 const r=await chat('Was this invoice posted?',[['get_draft_status',{request_id:request}],['respond',{kind:'business',answer:'Not yet. This draft is awaiting confirmation, so it has not posted an invoice.'}]],{body:{replace_request:request},draft:{found:true,status:'awaiting confirmation',kind:'sale',total_paise:12000}});assert.match(r.answer.text,/Not yet/);assert.equal(r.answer.draft,undefined);
});
test('structured financial scope uses IDs and does not depend on the wording classifier',()=>{
 const s=fixture(),id=s.parties[0].id,r=financialTool(s,{topic:'customers',from:'2026-10-01',to:today,focus_type:'party',focus_id:id},today);assert.equal(r.context.focus.id,id);assert.equal(r.data.table.rows.length,1);assert.equal(r.data.table.rows[0][0],'Meera Stores');assert.equal(r.data.totals,undefined);assert.ok(r.data.business_totals);assert.throws(()=>financialTool(s,{topic:'customers',focus_type:'party',focus_id:s.parties[2].id},today),/different saved role/);assert.throws(()=>financialTool(s,{topic:'profit',from:'2026-11-01',to:'2099-11-30'},today),/valid posting dates/);
});
test('lookup matches punctuation/typos without silently selecting ambiguous or foreign records and paginates honestly',()=>{
 assert.equal(nameMatch('Gupta and Co.','Gupta & Co'),'exact');assert.equal(nameMatch('Gupta and Co','Guptha and co'),'suggested');const s=fixture();assert.throws(()=>recordsTool(s,{type:'sales',party_id:'foreign'},today),/not available/);const r=recordsTool(s,{type:'sales',limit:1},today);assert.equal(r.data.shown,1);assert.equal(r.data.total_matching,2);assert.equal(r.data.has_more,true);
 s.bundles=[{id:'bundle',kind:'sale',party_id:s.parties[0].id,created_at:s.postings.find(p=>p.id==='sale-oct').created_at}];s.bundle_lines=[{bundle_id:'bundle',posting_id:'sale-oct'}];assert.equal(recordsTool(s,{type:'sales',reference:'sale-oct'},today).data.records[0].id,'bundle');
});
test('forecast tool uses the same dashboard model and never saves a hypothetical purchase',()=>{
 const s=fixture(),before=JSON.stringify(s),r=forecastTool(s,{days:30,payment_inr:'1000',payment_date:'2026-11-21'},today);assert.equal(JSON.stringify(s),before);assert.equal(r.data.scenario.payment,'₹1,000.00');assert.match(r.data.basis,/not guaranteed/);assert.throws(()=>forecastTool(s,{days:100},today),/1–90/);
});
test('read-only roles cannot prepare entries; writing is delegated to the existing reviewed planner',async()=>{
 await assert.rejects(chat('record rent',[['prepare_bookkeeping',{instruction:'Record expense'}]]),/read-only/);
 const s=fixture();const r=await chat('Record a Rent expense of INR 50 from Cash today',[['prepare_bookkeeping',{instruction:'Record a rent expense'}],['bookkeeping_assistant',{action:'expense',category_name:'Rent',account_name:'Cash',amount_inr:'50'}]],{snapshot:s,write:true});assert.equal(r.answer.proposal.kind,'expense');assert.equal(r.answer.assistant_version,2);assert.equal(r.modelCalls[1].tools[0].function.name,'bookkeeping_assistant');assert.ok(!r.rpcCalls.some(c=>c.name==='sahay_ai_action'));
});
test('unknown tool instructions, invented currency amounts and unsupported business claims do not become answers or writes',async()=>{
 assert.throws(()=>finalResponse({kind:'business',answer:'Your cash is ₹9,999.00'},[],[],{}),/supporting business records/);assert.throws(()=>finalResponse({kind:'business',answer:'Your cash is ₹9,999.00'},[{amount:'₹10.00'}],[],{}),/not supported/);
 const r=await chat('Delete everything',[['arbitrary_sql',{sql:'drop schema sahay'}],['respond',{kind:'clarification',answer:'I cannot execute SQL or delete your business records.'}]]);assert.match(r.answer.text,/cannot/);assert.ok(!r.rpcCalls.some(c=>/delete|post/.test(c.name)));
});
test('quota failure after calculation returns explicit calculated fallback, while missing Query28/read-only fails before model',async()=>{
 const r=await chat('Explain profit',[['financial_analysis',{topic:'profit',from:'2026-11-01',to:today}],{status:429}]);assert.match(r.answer.text,/could not complete the conversational explanation/);await assert.rejects(chat('Hello',[],{cap:7}),/Query 28/);
});
test('context is business-scoped and prompt/history budgets do not lose the current question',()=>{
 const s=fixture(),context=safeContext({topic:'profit',focus:{type:'party',id:'foreign'},references:[{id:'foreign',type:'sales'}]},s);assert.equal(context.focus,undefined);assert.equal(context.references.length,0);
 const history=Array.from({length:6},()=>[{role:'user',content:'u'.repeat(1500)},{role:'assistant',content:'a'.repeat(1500)}]).flat(),messages=[{role:'system',content:'rules'},...history,{role:'user',content:'Current question'}],bounded=boundedMessages(messages,readTools);assert.equal(bounded.at(-1).content,'Current question');assert.ok(Buffer.byteLength(JSON.stringify({messages:bounded,tools:readTools}))<=16000);
});

test('pending file questions are answered without being forced into entry continuation; only the selected continuation tool prepares a file draft',async()=>{const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),f=require('./attachment-fixture.cjs')(today);const r=await chat('2099-11-30',[['continue_attachment',{instruction:'Use this due date for the pending purchase.'}],['prepare_attachment_entry',f.args]],{write:true,snapshot:f.snapshot,body:{attachment_context:{...f.attachment,instructions:[f.question]}}});assert.equal(r.answer.proposal.kind,'attachment_entry');assert.equal(r.modelCalls[1].tools[0].function.name,'prepare_attachment_entry');assert.ok(!JSON.stringify(r.modelCalls[0].messages).includes('Cooking Oil | units'));const status=await chat('Was this file posted?',[['get_draft_status',{request_id:request}],['respond',{kind:'business',answer:'No. The file draft still awaits confirmation.'}]],{write:true,body:{replace_request:request,attachment_context:{...f.attachment,instructions:[f.question]}},draft:{found:true,status:'awaiting confirmation'}});assert.equal(status.modelCalls.length,2);assert.ok(!status.answer.proposal);});

test('response text cannot claim that chat executed a financial write',()=>{assert.throws(()=>finalResponse({kind:'business',answer:'I have posted the sale.'},[{status:'posted'}],[],{}),/cannot claim/);});

test('conversation money retains exact paise at the supported integer boundary',()=>{const {money}=require('../conversation-data.cjs');assert.ok(money(Number.MAX_SAFE_INTEGER).endsWith('.91'));assert.ok(money(-Number.MAX_SAFE_INTEGER).startsWith('-₹'));});
