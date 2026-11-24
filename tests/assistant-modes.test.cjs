const test=require('node:test'),assert=require('node:assert/strict');
const {runAssistant,prepareModelResult}=require('../assistant-engine.cjs');
const {plannerTool,assistantTool,interpretAssistant}=require('../assistant-core.cjs');
const {runConversation}=require('../conversation-engine.cjs');
const {workflowActions}=require('../assistant-corrections.cjs');
const {providerError}=require('../provider-error.cjs');
const fixture=require('./finance-fixture.cjs');
const entity='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const completion=(name,args)=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call-1',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));
function harness(script,snapshot=fixture()){
 const calls=[],rpcCalls=[];let cached;
 const rpc=async(name,args)=>{rpcCalls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:8,can_write:true};if(name==='sahay_finance_snapshot')return snapshot;if(['sahay_conversation_request','sahay_ai_request'].includes(name)){if(args.p_action==='begin')return cached?{cached}:{claim:'claim'};if(args.p_action==='finish')return cached=args.p_result;return{};}throw Error('Unexpected RPC '+name);};
 const fetchImpl=async(url,opts)=>{const payload=JSON.parse(opts.body);calls.push(payload);const next=script.shift();assert.ok(next,'Unexpected extra provider request');return typeof next==='function'?next(payload):completion(...next);};
 return {options:{rpc,fetchImpl,env:{GROQ_API_KEY:'not-a-real-key'}},calls,rpcCalls,snapshot};
}
test('one ordinary cash-sale request uses one dedicated planner call and a single settled-sale proposal',async()=>{
 const h=harness([['bookkeeping_assistant',{action:'sale',party_name:'Hira Stores',payment_terms:'cash',account_name:'Cash',posting_date:today,lines:[{item_name:'Cooking Oil',units:2,price_inr:'50'}]}]]);
 h.snapshot.parties.push({id:'hira',name:'Hira Stores',kind:'customer'});h.snapshot.money_accounts=[{id:'cash',name:'Cash',kind:'cash',balance:100000}];
 const result=await runAssistant({entity,request,question:'Please book two bottles of oil for Hira Stores, fifty rupees each, paid in cash today.',history:[]},h.options);
 assert.equal(result.proposal.kind,'settled_sale');assert.equal(result.proposal.lines[0].price,5000);assert.equal(result.proposal.lines[0].units,2);assert.equal(h.calls.length,1);assert.ok(!h.calls[0].tools[0].function.parameters.properties.action.enum.includes('workflow'));assert.ok(h.rpcCalls.every(c=>!['sahay_post','sahay_ai_action'].includes(c.name)));
});
test('combined-task schema can only emit actions accepted by its handler',()=>{
 assert.deepEqual(assistantTool.function.parameters.properties.steps.items.properties.action.enum,workflowActions);
 assert.ok(plannerTool({question:'Reverse the mistaken expense then record its replacement'}).function.parameters.properties.action.enum.includes('workflow'));
 assert.ok(!plannerTool({question:'Prepare a cash sale of two units of oil'}).function.parameters.properties.action.enum.includes('workflow'));
});
test('spoken ambiguity produces a clarification retaining unambiguous fields, without creating a new customer',async()=>{
 const question='So book a sale of two units of oil item at rupees 100 rupees which happened a day earlier on 22nd 11:00 2026 for the price of rupees 100 which I have already told you right and this sale has been made to Hira stores This is maybe the new customer so check';
 const h=harness([['bookkeeping_assistant',{action:'clarify',intended_action:'sale',party_name:'Hira Stores',lines:[{item_name:'Cooking Oil',units:2}],question:'Is ₹100 the total or the unit price, and do you mean 22 November 2026? Hira Stores is not saved; should I prepare a new customer for review?'}]]);
 const r=await runAssistant({entity,request,question,history:[]},h.options);assert.equal(r.proposal,undefined);assert.equal(r.task.action,'sale');assert.equal(r.task.lines[0].units,2);assert.match(r.text,/total or the unit price/);assert.ok(h.calls[0].messages[0].content.includes('Never silently create'));assert.equal(h.snapshot.parties.some(p=>p.name==='Hira Stores'),false);
});
test('explicit historical trade date is never silently changed to today, including full cash settlement',()=>{
 const s=fixture(),args={action:'sale',party_name:'Meera Stores',posting_date:'2026-11-22',payment_terms:'cash',account_name:'Cash',lines:[{item_name:'Cooking Oil',units:2,price_inr:'50'}]};
 const r=prepareModelResult(args,{question:'Book the sale from 22 November',task:null},s,'2026-11-24');assert.equal(r.proposal,undefined);assert.match(r.text,/Historical/);assert.equal(r.task.posting_date,'2026-11-22');
});
test('Ask Sahay has no write tools even for an Owner; forged planner calls are rejected',async()=>{
 const h=harness([payload=>{assert.ok(payload.tools.every(t=>!['prepare_bookkeeping','continue_attachment'].includes(t.function.name)));return completion('prepare_bookkeeping',{instruction:'Record an expense'});}]);
 await assert.rejects(runConversation({entity,request,mode:'ask',question:'Record an expense',history:[]},h.options),/read-only/);assert.ok(!h.rpcCalls.some(c=>c.args.p_result?.proposal));
});
test('general questions outside bookkeeping receive a conversational response without invented financial lookups',async()=>{
 const h=harness([['respond',{kind:'concept',answer:'Photosynthesis is how plants use sunlight to turn water and carbon dioxide into sugars and oxygen.'}]]);
 const r=await runConversation({entity,request,mode:'ask',question:'Explain photosynthesis simply',history:[]},h.options);assert.match(r.text,/sunlight/);assert.equal(h.calls.length,1);assert.ok(h.calls[0].messages[0].content.includes('General non-business questions'));
});
test('read document tools use the selected version, support followups and never prepare an entry',async()=>{
 const hash='a'.repeat(64),doc={name:'invoice.pdf',sha256:hash,partial:false,sections:[{reference:'Page 1',text:'Revised invoice: two bottles of oil. Total ₹100.00. Payment due 30 November.'}]};
 const h=harness([['read_attachment',{document_id:hash}],['respond',{kind:'business',answer:'The revised invoice totals ₹100.00 for two bottles of oil. Payment is due on 30 November.'}]]);
 const r=await runConversation({entity,request,mode:'ask',question:'What changed in this invoice?',documents_context:[doc],history:[{role:'user',content:'The old invoice was ₹80.00.'}]},h.options);
 assert.match(r.text,/₹100.00/);assert.equal(r.proposal,undefined);const tool=h.calls[1].messages.find(m=>m.role==='tool');assert.ok(tool.content.includes('Revised invoice'));assert.ok(!tool.content.includes('₹80.00'));assert.equal(h.calls.length,2);
});
test('document identity, size and extraction errors are explicit and never silently truncate source input',async()=>{
 const h=harness([]);await assert.rejects(runConversation({entity,request,mode:'ask',question:'Read it',documents_context:[{name:'file.pdf',sha256:'bad',sections:[]}]},h.options),/Invalid readable document/);
 await assert.rejects(runConversation({entity,request,mode:'ask',question:'Read it',documents_context:[{name:'file.pdf',sha256:'a'.repeat(64),sections:[{reference:'p1',text:'x'.repeat(25000)}]}]},h.options),/exceeds/);assert.equal(h.calls.length,0);
});
test('provider failures distinguish tool rejection from rate limits without echoing sensitive provider text',async()=>{
 const bad=await providerError(new Response(JSON.stringify({error:{code:'tool_use_failed',message:'secret-prompt-contents'}}),{status:400}),'bookkeeping planner');assert.match(bad.message,/HTTP 400/);assert.match(bad.message,/tool_use_failed/);assert.ok(!bad.message.includes('secret-prompt'));
 const rate=await providerError(new Response(JSON.stringify({error:{code:'rate_limit_exceeded'}}),{status:429,headers:{'retry-after':'20'}}),'conversation');assert.equal(rate.status,429);assert.match(rate.message,/20 seconds/);assert.match(rate.message,/dashboard allowance is separate/);
});
test('clarification and partial line fields retain the pending sale instead of repeatedly losing names and quantities',()=>{
 const task={action:'sale',party_name:'Meera Stores',payment_terms:'cash',account_name:'Cash',lines:[{item_name:'Cooking Oil',units:2,price_inr:'50'}]};
 const clarified=interpretAssistant({action:'clarify',intended_action:'sale',question:'Please confirm the date.'},fixture(),today,task);assert.equal(clarified.task.party_name,'Meera Stores');assert.equal(clarified.task.lines[0].units,2);
 const snapshot=fixture();snapshot.money_accounts=[{id:'cash',name:'Cash',kind:'cash',balance:100000}];const r=interpretAssistant({action:'sale',lines:[{item_name:null,units:null,price_inr:null}]},snapshot,today,clarified.task);assert.equal(r.proposal.kind,'settled_sale');assert.equal(r.proposal.lines[0].units,2);assert.equal(r.proposal.lines[0].price,5000);
});
test('Create new uses the already known Hira customer name and retains the complete parent sale without another model call',async()=>{
 const h=harness([]),task={action:'sale',party_name:'Hira Stores',posting_date:today,payment_terms:'cash',account_name:'Cash',lines:[{item_name:'Cooking Oil',units:2,price_inr:'50'}]};
 const r=await runAssistant({entity,request,question:'Create new',history:[],task,bookkeeping_origin:'Book two Cooking Oil units for Hira Stores at 50 each in cash.'},h.options);assert.equal(r.proposal.kind,'create_party');assert.equal(r.proposal.name,'Hira Stores');assert.equal(r.proposal.party_kind,'customer');assert.deepEqual(r.continuation_task,task);assert.equal(h.calls.length,0);
});
test('known customer name supplied as party_name is normalized to the master name and inferred from the parent sale',async()=>{
 const h=harness([['bookkeeping_assistant',{action:'create_party',party_name:'Hira Stores'}]]),parent={action:'sale',party_name:'Hira Stores',lines:[{item_name:'Cooking Oil',units:2,price_inr:'50'}]};
 const r=await runAssistant({entity,request,question:'Create Hira Stores',history:[],task:parent},h.options);assert.equal(r.proposal.name,'Hira Stores');assert.equal(r.proposal.party_kind,'customer');assert.equal(r.continuation_task.lines[0].units,2);
});
test('a status question checks the actual active draft without reasking for a transaction or calling the planner',async()=>{
 const h=harness([]);const rpc=async(name,args)=>name==='sahay_conversation_draft'?{found:true,status:'awaiting confirmation'}:h.options.rpc(name,args);
 const r=await runAssistant({entity,request,question:'Have you booked the transaction?',history:[],replace_request:request,task:{action:'sale',party_name:'Hira Stores'}},{...h.options,rpc});assert.match(r.text,/awaiting confirmation/);assert.equal(h.calls.length,0);assert.equal(r.proposal,undefined);
});
test('saved customer existence is checked against the snapshot rather than asking the owner',async()=>{
 const task={action:'sale',party_name:'Hira Stores',posting_date:today,payment_terms:'cash',account_name:'Cash',lines:[{item_name:'Cooking Oil',units:2,price_inr:'50'}]},args={...task,action:'clarify',intended_action:'sale',question:'Is Hira Stores an existing customer?'};
 const missing=harness([['bookkeeping_assistant',args]]);const no=await runAssistant({entity,request,question:'Check and book my sale',history:[]},missing.options);assert.match(no.text,/could not find a saved customer named Hira Stores/);assert.equal(no.task.lines[0].units,2);
 const found=harness([['bookkeeping_assistant',args]]);found.snapshot.parties.push({id:'hira',name:'Hira Stores',kind:'customer'});found.snapshot.money_accounts=[{id:'cash',name:'Cash',kind:'cash',balance:100000}];const yes=await runAssistant({entity,request,question:'Check and book my sale',history:[]},found.options);assert.equal(yes.proposal.kind,'settled_sale');assert.equal(yes.task.party_name,'Hira Stores');
});
