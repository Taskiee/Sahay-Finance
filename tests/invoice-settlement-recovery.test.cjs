const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('./attachment-fixture.cjs'),{parseAttachment,prepareAttachment}=require('../assistant-attachments.cjs'),{interpretAssistant}=require('../assistant-core.cjs'),{runConversation}=require('../conversation-engine.cjs');
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const entity='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function prepare(f,args=f.args){return prepareAttachment(args,{question:f.question,attachment:{...parseAttachment({...f.attachment,facts_from_source:true},f.question),entity}},f.snapshot,today,interpretAssistant);}
test('omitted or invalid settlement cannot fall through to obsolete credit-only message',()=>{
 for(const term of [null,undefined,'unpaid']){const f=fixture(today);f.args.payment_terms=term;f.args.evidence=f.args.evidence.filter(e=>e.field!=='payment_terms');const r=prepare(f);assert.equal(r.proposal,undefined);assert.ok(!r.text.includes('not supported in AI entry'));assert.ok(r.document_state.missing.some(v=>/settlement|paid|credit/i.test(v)));}
});
test('explicit source Credit - unpaid recovers omitted model terms with verified evidence',()=>{
 const f=fixture(today);f.attachment.sections[0].text+='\nPayment terms: Credit - unpaid';f.args.payment_terms=null;f.args.evidence=f.args.evidence.filter(e=>e.field!=='payment_terms');const r=prepare(f);assert.equal(r.proposal.kind,'attachment_entry');assert.equal(r.proposal.entry.terms,'credit');assert.equal(r.document_state.facts.find(v=>v.field==='payment_terms').origin,'file');
});
test('past and corrected date-only replies stay with pending file; no general router or extraction',async()=>{
 const f=fixture(today);f.question+='; post today';f.args.due_date=null;f.args.evidence=f.args.evidence.filter(e=>e.field!=='due_date');let state=prepare(f).document_state;
 const rpc=async(n,p)=>{if(n==='sahay_assistant_capabilities')return{version:9,can_write:true};if(n==='sahay_finance_snapshot')return f.snapshot;if(n==='sahay_attachment_status')return{posted:false};if(n==='sahay_conversation_request')return p.p_action==='begin'?{claim:'claim'}:p.p_result;throw Error('Unexpected write '+n);};
 for(const q of ['27-11-2024','30-11-2099']){const r=await runConversation({entity,request,mode:'unified',question:q,conversation_version:1,attachment_context:{...f.attachment,document_state:state,instructions:[f.question],facts_from_source:true,proposed_action:'purchase'}},{rpc,env:{},fetchImpl:async()=>{throw Error('Unexpected model call');}});if(q.endsWith('2024')){assert.equal(r.proposal,undefined);assert.match(r.text,/2024-11-27/);}else{assert.equal(r.proposal.entry.due_date,'2099-11-30');assert.equal(r.proposal.source.total,12000);}state=r.document_state;}
});
