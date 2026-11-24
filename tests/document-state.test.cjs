const test=require('node:test'),assert=require('node:assert/strict');
const {parseAttachment,prepareAttachment,resolveEvidence}=require('../assistant-attachments.cjs');
const {interpretAssistant}=require('../assistant-core.cjs');
const {runAssistant}=require('../assistant-engine.cjs');
const {planUnified}=require('../unified-planner.cjs');
const {runConversation}=require('../conversation-engine.cjs');
const state=require('../document-state.cjs'),fixture=require('./attachment-fixture.cjs');
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const entity='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function source(f){return {...parseAttachment({...f.attachment,facts_from_source:true},f.question),entity};}
function prepare(f,args=f.args,s=source(f),question=f.question){return prepareAttachment(args,{attachment:s,question},f.snapshot,day,interpretAssistant);}
function reply(name,args){return new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}));}
function harness(f,sequence){const calls=[],models=[];return{calls,models,env:{GROQ_API_KEY:'test'},rpc:async(name,args)=>{calls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:9,historical_trade:true,can_write:true};if(name==='sahay_finance_snapshot')return f.snapshot;if(name==='sahay_attachment_status')return{posted:false};if(['sahay_ai_request','sahay_conversation_request'].includes(name))return args.p_action==='begin'?{claim:'claim'}:args.p_result||{};throw Error('Unexpected operation '+name);},fetchImpl:async(u,o)=>{models.push(JSON.parse(o.body));const next=sequence.shift();assert.ok(next,'Unexpected provider extraction');return reply(...next);}};}
test('missing model tax is filled only by explicit unambiguous printed zero and retained in a source record',()=>{
 const f=fixture(day);f.args.tax_inr=null;f.args.evidence=f.args.evidence.filter(e=>e.field!=='tax_inr');const r=prepare(f);
 assert.equal(r.proposal.kind,'attachment_entry');assert.equal(r.document_state.facts.find(v=>v.field==='tax_inr').value,'0');assert.equal(r.document_state.entity,entity);assert.ok(!JSON.stringify(r.document_state).includes('sections'));
});
test('unknown, negated, conflicting and nonzero tax never become a default zero',()=>{
 for(const text of ['Tax not stated','No tax information given','No tax amount provided','Tax unknown','Tax is not zero','Tax 0\nGST 18','Tax (0%) 18.00','Tax 18.00']){
  const f=fixture(day);f.attachment.sections[0].text=f.attachment.sections[0].text.replace('Tax 0',text);f.args.tax_inr=null;assert.equal(prepare(f).proposal,undefined,text);
 }
});
test('verified source facts hydrate a later sparse model result and survive a read interruption',()=>{
 const f=fixture(day),s=source(f),first=prepare(f);s.document_state=first.document_state;
 const read=state.readState(s,resolveEvidence);s.document_state=read;
 const resumed=prepare(f,{action:'purchase',document_count:1,evidence:[]},s,'book the purchase');
 assert.equal(resumed.proposal.entry.kind,'purchase');assert.equal(resumed.proposal.source.total,12000);assert.equal(resumed.proposal.entry.lines[0].price,6000);
});
test('changing action retains common source facts but not the former party, payment account or item mapping',()=>{
 const f=fixture(day),s=source(f);s.document_state=prepare(f).document_state;
 const args=state.hydrate({action:'sale',document_count:1,evidence:[]},s,'sale','sorry this is a sale',resolveEvidence);
 assert.equal(args.tax_inr,'0');assert.equal(args.document_total_inr,'120.00');assert.equal(args.party_name,undefined);assert.equal(args.lines,undefined);assert.equal(args.payment_terms,undefined);
});
test('wrong business, file hash, modified text and forged retained values cannot become trusted facts',()=>{
 const f=fixture(day),saved=prepare(f).document_state;
 for(const mutation of ['business','hash','text','value']){const s=source(f);s.document_state=structuredClone(saved);
  if(mutation==='business')s.entity='different-business';if(mutation==='hash')s.sha256='b'.repeat(64);if(mutation==='text')s.sections[0].text+=' revised';if(mutation==='value')s.document_state.facts.find(v=>v.field==='document_total_inr').value='999';
  const a=state.hydrate({action:'purchase',document_count:1,evidence:[]},s,'purchase','continue',resolveEvidence);assert.equal(a.document_total_inr,undefined,mutation);
 }
});
test('complete generic resume revalidates stock and produces a review without another extraction call',async()=>{
 const f=fixture(day),saved=prepare(f).document_state,h=harness(f,[]);
 const r=await runAssistant({entity,request,question:'book the purchase',assistant_version:2,attachment:{...f.attachment,document_state:saved,facts_from_source:true,instructions:[f.question]}},h);
 assert.ok(r.proposal);assert.equal(h.models.length,0);assert.ok(!h.calls.some(c=>c.name==='sahay_ai_action'));
 f.snapshot.parties=[];const blocked=await runAssistant({entity,request,question:'book the purchase',assistant_version:2,attachment:{...f.attachment,document_state:saved,facts_from_source:true,instructions:[f.question]}},harness(f,[['prepare_attachment_entry',f.args]]));assert.equal(blocked.proposal,undefined);
});
test('expense-to-sale correction keeps the pending file even when generic routing omits document_id',async()=>{
 const f=fixture(day),h=harness(f,[['prepare_attachment_entry',f.args]]);
 const input={entity,request,question:'sorry this is a purchase',history:[],documents:[f.attachment],newDocumentIds:[],fileContext:{...f.attachment,instructions:[f.question,'book this expense'],proposed_action:'expense'},tradeState:null,resumeTask:null,task:{action:'expense'}};
 const r=await planUnified({body:{},input,args:{entry_type:'purchase'},toolName:'prepare_bookkeeping',snapshot:f.snapshot,cap:{version:9,can_write:true},today:day,deadline:Date.now()+45000,...h});
 assert.equal(r.proposal.entry.kind,'purchase');assert.ok(JSON.stringify(h.models[0].messages).includes('EXTRACTED FILE DATA'));
});
test('unrelated typed request does not inherit a pending source and ambiguous new files still require selection',async()=>{
 const f=fixture(day),h=harness(f,[['patch_transaction',{updates:[{field:'direction',value:'sale',quote:'sale'}]}]]);
 const input={entity,request,question:'Book a sale to a different customer for 5 units',history:[],documents:[f.attachment],newDocumentIds:[],fileContext:{...f.attachment,instructions:[f.question],proposed_action:'purchase'},tradeState:null,resumeTask:null,task:null};
 await planUnified({body:{},input,args:{entry_type:'sale'},toolName:'prepare_bookkeeping',snapshot:f.snapshot,cap:{version:9,can_write:true},today:day,deadline:Date.now()+45000,...h});assert.ok(!JSON.stringify(h.models[0].messages).includes('EXTRACTED FILE DATA'));
 await assert.rejects(planUnified({body:{},input:{...input,question:'book this sale',newDocumentIds:['a'.repeat(64),'b'.repeat(64)]},args:{},toolName:'prepare_bookkeeping',snapshot:f.snapshot,cap:{version:9,can_write:true},today:day,...h}),/Which uploaded/);
});
test('a read-only document question returns reusable verified zero without starting or resetting a transaction',async()=>{
 const f=fixture(day),h=harness(f,[['read_attachment',{}],['respond',{kind:'business',answer:'The invoice shows INR 0.00 tax.'}]]);
 const r=await runConversation({entity,request,mode:'unified',conversation_version:1,question:'Is tax amount given in the PDF?',documents_context:[f.attachment]},h);
 assert.equal(r.document_states[0].facts.find(f=>f.field==='tax_inr').value,'0');assert.equal(r.proposal,undefined);assert.equal(r.task,undefined);assert.equal(r.trade_state,undefined);
});
test('an explicit new value is not silently replaced by a cached old value',()=>{
 const f=fixture(day),s=source(f);s.document_state=prepare(f).document_state;
 const bad={action:'purchase',document_count:1,tax_inr:'18',evidence:[]};const a=state.hydrate(bad,s,'purchase','change tax to 18',resolveEvidence);assert.equal(a.tax_inr,'18');assert.equal(prepare(f,bad,s,'change tax to 18').proposal,undefined);
});


test('a read-only zero fact does not establish that a file contains exactly one document',()=>{
 const f=fixture(day),s=source(f);s.document_state=state.readState(s,resolveEvidence);
 const a=state.hydrate({action:'purchase',evidence:[]},s,'purchase','continue',resolveEvidence);assert.equal(a.document_count,undefined);
});
test('nonzero tax after a zero rate cannot be hidden by a zero-valued model field',()=>{
 const f=fixture(day);f.attachment.sections[0].text=f.attachment.sections[0].text.replace('Tax 0','Tax (0%) 18.00');f.args.evidence.find(e=>e.field==='tax_inr').quote='Tax (0%)';const r=prepare(f);assert.equal(r.proposal,undefined);assert.match(r.text,/non-zero tax/);
});
test('a new typed invoice is not automatically bound to an old pending file',()=>{
 assert.equal(state.refersToPending('Create an invoice for Meera Stores for 5 units of oil at 100 each'),false);
 assert.equal(state.refersToPending('book the sale'),true);assert.equal(state.refersToPending('Prepare this invoice'),true);
});


test('an unrelated printed zero is not tax evidence when tax is unstated',()=>{
 const f=fixture(day);f.attachment.sections[0].text=f.attachment.sections[0].text.replace('Tax 0','Tax not stated\nDiscount 0.00');f.args.evidence.find(e=>e.field==='tax_inr').quote='Discount 0.00';assert.equal(prepare(f).proposal,undefined);
});
