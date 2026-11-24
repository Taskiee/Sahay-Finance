// Characterisation only: this records current gaps, not a release acceptance pass.
// No production services or accounting writes are used. Provider responses are controlled.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {prepareAttachment,parseAttachment,attachmentTool}=require('../assistant-attachments.cjs');
const {assistantTool,interpretAssistant}=require('../assistant-core.cjs');
const {planUnified}=require('../unified-planner.cjs');
const {runConversation}=require('../conversation-engine.cjs');
const {runAssistant}=require('../assistant-engine.cjs');
const fixture=require('./attachment-fixture.cjs');
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const entity='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const rows=[];
function row(id,status,subject,observed){rows.push({id,status,subject,observed,evidence:'controlled local execution'});}
function reply(name,args){return new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));}
function harness(sequence){const f=fixture(today),calls=[],models=[];return{f,calls,models,rpc:async(name,args)=>{calls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:9,historical_trade:true,can_write:true};if(name==='sahay_finance_snapshot')return f.snapshot;if(name==='sahay_attachment_status')return{posted:false};if(['sahay_ai_request','sahay_conversation_request'].includes(name))return args.p_action==='begin'?{claim:'claim'}:args.p_result||{};throw Error('Unexpected operation '+name);},fetchImpl:async(url,options)=>{models.push(JSON.parse(options.body));const next=sequence.shift();assert.ok(next,'Unexpected provider call');return reply(...next);},env:{GROQ_API_KEY:'local-placeholder-not-a-real-key'}};}
const input=f=>({question:f.question,attachment:parseAttachment({...f.attachment,facts_from_source:true},f.question)});
const prepare=f=>prepareAttachment(f.args,input(f),f.snapshot,today,interpretAssistant);
(async()=>{
 const f=fixture(today);f.attachment.sections[0].text=f.attachment.sections[0].text.replace('Tax 0','Tax (0% - test data)   0.00');f.args.evidence.find(e=>e.field==='tax_inr').quote='Tax (0% - test data)   0.00';
 assert.ok(prepare(f).proposal);row('B01','PASS','Explicit zero tax is valid','Both the printed zero-tax line and a supplied zero value produce an attachment review.');
 const blank=structuredClone(f);blank.args.tax_inr=null;const first=prepare(blank),second=prepare(blank);assert.match(first.text,/Please confirm Tax/);assert.equal(first.text,second.text);assert.equal(first.task.tax_inr,undefined);
 row('B02','GAP','Planner omits tax already printed in the document','A repeated null tax value repeats the same question; the returned task contains no retained verified document-tax fact. This reproduces the omission failure, not the live model decision.');
 assert.ok(!attachmentTool(assistantTool).function.parameters.required.includes('tax_inr'));row('B03','GAP','Document extraction contract','The tool does not require a tax field or a complete structured document record. Valid tool output may omit it entirely.');
 const common={entity,request,mode:'unified',history:[],documents:[f.attachment],newDocumentIds:[],fileContext:{...f.attachment,proposed_action:'expense',instructions:['book this expense']},task:{action:'expense'},tradeState:null,resumeTask:null,origin:null,question:'sorry this is a sale'};
 let h=harness([['patch_transaction',{updates:[{field:'direction',value:'sale',quote:'sale'}]}]]);
 const correction=await planUnified({body:{},input:common,args:{instruction:common.question,entry_type:'sale'},toolName:'prepare_bookkeeping',snapshot:h.f.snapshot,cap:{version:9,historical_trade:true,can_write:true},today,deadline:Date.now()+45000,recovery:{remaining:1},...h});
 assert.match(correction.text,/customer/);assert.ok(!JSON.stringify(h.models[0].messages).includes('EXTRACTED FILE DATA'));
 row('B04','GAP','Expense-to-sale correction without a document identifier','prepare_bookkeeping with no document_id does not automatically bind the pending file. The typed trade path asks for a customer.');
 h=harness([['prepare_attachment_entry',{...f.args,action:'sale'}]]);
 await planUnified({body:{},input:common,args:{instruction:common.question},toolName:'continue_attachment',snapshot:h.f.snapshot,cap:{version:9,historical_trade:true,can_write:true},today,deadline:Date.now()+45000,recovery:{remaining:1},...h});
 assert.ok(JSON.stringify(h.models[0].messages).includes('EXTRACTED FILE DATA'));row('B05','PASS','Explicit pending-file continuation','continue_attachment keeps the source; success currently depends on the router selecting this path.');
 h=harness([['read_attachment',{}],['respond',{kind:'business',answer:'The document tax is INR 0.00.'}]]);
 const read=await runConversation({entity,request,mode:'unified',conversation_version:1,question:'Is tax amount given in the PDF?',documents_context:[f.attachment],attachment_context:common.fileContext},h);
 assert.match(read.text,/0.00/);assert.equal(read.task,undefined);assert.ok(!JSON.stringify(read.conversation_context).includes('tax_inr'));
 row('B06','GAP','Read tax fact followed by resume booking','A successful document answer does not publish a reusable verified tax fact into a shared transaction draft. A later planner may omit it again.');
 h=harness([['respond',{kind:'concept',answer:'नकदी प्रवाह का मतलब पैसे का आना और जाना है।'}]]);
 const language=await runConversation({entity,request,mode:'unified',conversation_version:1,question:'Explain cash flow in simple terms.'},h);
 assert.match(language.text,/नकदी/);row('B07','GAP','English reply consistency','An unsolicited Hindi response to an English question is accepted. The current prompt asks the model to infer the user language rather than keeping an English preference.');
 const patch=(direction,party,settlement,price)=>({updates:[{field:'direction',value:direction,quote:direction},{field:'party_name',value:party,quote:party},{field:'item_name',value:'Cooking Oil',quote:'Cooking Oil'},{field:'units',value:'2',quote:'2'},{field:'unit_price_inr',value:price,quote:price+' each'},{field:'transaction_date',value:today,quote:'today'},{field:'settlement',value:settlement,quote:settlement},...(settlement==='credit'?[{field:'due_date',value:'2099-11-30',quote:'due 2099-11-30'}]:[{field:'payment_date',value:today,quote:'today'}])]});
 for(const [id,direction,party,settlement,price] of [['B08','sale','Meera Stores','cash','50'],['B09','purchase','Heera Stores','credit','60']]){
  h=harness([['patch_transaction',patch(direction,party,settlement,price)]]);
  const question='Book a '+direction+' to '+party+' for 2 Cooking Oil at '+price+' each today, '+settlement+(settlement==='credit'?' due 2099-11-30':' received today');
  const result=await runAssistant({entity,request,question,assistant_version:2,trade_protocol:1,mode:'unified'},h);
  assert.ok(result.proposal,JSON.stringify({id,result}));assert.equal(result.proposal.kind,'dated_trade');assert.equal(result.proposal.trade_kind,direction);assert.ok(!h.calls.some(c=>c.name==='sahay_ai_action'));
  row(id,'PASS','Typed '+direction+' with complete controlled extraction','Produces a dated review without posting; this is not a live-provider wording test.');
 }
 h=harness([['bookkeeping_assistant',{action:'expense',amount_inr:'250',category_name:'Rent',account_name:'Cash',posting_date:today}]]);
 const expense=await runAssistant({entity,request,question:'Record a Rent expense of INR 250 paid from Cash today',assistant_version:2,mode:'unified'},h);assert.equal(expense.proposal.kind,'expense');row('B10','PASS','Typed paid expense','Produces an expense review without posting when the extraction is complete.');
 const unknown=structuredClone(f);unknown.attachment.sections[0].text=unknown.attachment.sections[0].text.replace('Tax (0% - test data)   0.00','Tax not stated');unknown.args.tax_inr=null;assert.equal(prepare(unknown).proposal,undefined);row('B11','PASS','Unknown tax safety','Missing tax does not silently become zero or reach posting.');
 const mismatch=structuredClone(f);mismatch.args.lines[0].units=1;mismatch.args.evidence.find(e=>e.field==='lines.0.units').quote='Invoice H-100';assert.equal(prepare(mismatch).proposal,undefined);row('B12','PASS','Unsupported extraction safety','An unsupported quantity cannot produce a review.');
 const shortQuote=patch('purchase','Heera Stores','credit','60');shortQuote.updates.find(u=>u.field==='due_date').quote='2099-11-30';
 h=harness([['patch_transaction',shortQuote]]);const due=await runAssistant({entity,request,question:'Book a purchase to Heera Stores for 2 Cooking Oil at 60 each today, credit due 2099-11-30',assistant_version:2,trade_protocol:1,mode:'unified'},h);
 assert.equal(due.trade_state.pending.field,'due_date');row('B14','GAP','Date-only quotation despite due-date wording','The date is rejected when its evidence quote omits the word due, even though due is present in the current owner message.');
 row('B13','NOT RUN','Live Groq and authenticated production reproduction','No local Groq key is configured. No live provider request, hosted transaction or production-log claim is made. The supplied user transcript is the production failure evidence.');
 console.log(JSON.stringify({phase:1,baseCommit:'3673476',dateIndia:'2026-11-24',productionWrites:0,productionCodeChanges:0,provider:'controlled local responses',summary:Object.fromEntries(['PASS','GAP','NOT RUN'].map(s=>[s,rows.filter(r=>r.status===s).length])),cases:rows},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
