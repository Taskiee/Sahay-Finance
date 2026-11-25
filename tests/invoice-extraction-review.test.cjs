const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('./attachment-fixture.cjs'),{runAssistant}=require('../assistant-engine.cjs');
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const entity='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function harness(f){const calls=[];return{calls,env:{GROQ_API_KEY:'test'},rpc:async(n,p)=>{calls.push({n,p});if(n==='sahay_assistant_capabilities')return{version:9,can_write:true};if(n==='sahay_finance_snapshot')return f.snapshot;if(n==='sahay_attachment_status')return{posted:false};if(n==='sahay_ai_request')return p.p_action==='begin'?{claim:'claim'}:p.p_result;throw Error('Unexpected write '+n);},fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{function:{name:'prepare_attachment_entry',arguments:JSON.stringify(f.args)}}]}}]}))};}
test('first extraction shows values without a posting proposal, even when all fields are complete',async()=>{
 const f=fixture(today),h=harness(f);const r=await runAssistant({entity,request,question:f.question,invoice_review_flow:1,attachment:{...f.attachment,facts_from_source:true}},h);assert.equal(r.proposal,undefined);assert.equal(r.extraction_review.name,f.attachment.name);assert.equal(r.extraction_review.fields.find(f=>f.field==='document_total_inr').value,'120.00');assert.ok(!h.calls.some(c=>c.n==='sahay_ai_action'));
 const attachment={...f.attachment,instructions:[f.question],facts_from_source:true,document_state:r.document_state};h.fetchImpl=async()=>{throw Error('Unnecessary re-extraction');};
 const next=await runAssistant({entity,request,question:'Proceed with reviewed invoice details for this purchase.',invoice_review_flow:1,invoice_review_submit:true,invoice_review_edits:{},attachment},h);assert.equal(next.proposal.kind,'attachment_entry');assert.equal(next.proposal.source.total,12000);
});
test('reviewed correction revalidates amounts and does not permit a mismatch',async()=>{
 const f=fixture(today),h=harness(f);const r=await runAssistant({entity,request,question:f.question,invoice_review_flow:1,attachment:{...f.attachment,facts_from_source:true}},h);
 const next=await runAssistant({entity,request,question:'Proceed with reviewed invoice details for this purchase.\nlines.0.price_inr = 61',invoice_review_flow:1,invoice_review_submit:true,invoice_review_edits:{'lines.0.price_inr':'61'},attachment:{...f.attachment,instructions:[f.question],facts_from_source:true,document_state:r.document_state}},h);assert.equal(next.proposal,undefined);assert.ok(next.extraction_review);assert.match(next.text,/122.00/);
});
test('corrections must be authorised by matching owner text; printed source facts cannot be overwritten',async()=>{
 const f=fixture(today),h=harness(f);await assert.rejects(runAssistant({entity,request,question:'Proceed',invoice_review_flow:1,invoice_review_submit:true,invoice_review_edits:{document_total_inr:'1'},attachment:f.attachment},h),/Invalid invoice correction/);
 await assert.rejects(runAssistant({entity,request,question:'Proceed',invoice_review_flow:1,invoice_review_submit:true,invoice_review_edits:{due_date:'2099-12-01'},attachment:f.attachment},h),/matching owner instructions/);
});
test('server normalises authorised natural amount/date corrections before creating the reviewed proposal',async()=>{
 const f=fixture(today),h=harness(f);const first=await runAssistant({entity,request,question:f.question,invoice_review_flow:1,attachment:{...f.attachment,facts_from_source:true}},h);
 const q='Proceed with reviewed invoice details for this purchase.\nlines.0.price_inr = sixty rupees\ndue_date = 30 November 2099';
 const r=await runAssistant({entity,request,question:q,invoice_review_flow:1,invoice_review_submit:true,invoice_review_edits:{'lines.0.price_inr':'sixty rupees',due_date:'30 November 2099'},attachment:{...f.attachment,instructions:[f.question],facts_from_source:true,document_state:first.document_state}},h);
 assert.equal(r.proposal.entry.lines[0].price,6000);assert.equal(r.proposal.entry.due_date,'2099-11-30');assert.ok(!h.calls.some(c=>c.n==='sahay_ai_action'));
});
test('missing required source date, currency and tax can be supplied explicitly without another extraction',async()=>{
 const f=fixture(today);f.attachment.sections[0].text=f.attachment.sections[0].text.replace('Tax 0','Tax not specified');
 for(const key of ['document_date','currency','tax_inr']){f.args[key]=null;f.args.evidence=f.args.evidence.filter(e=>e.field!==key);}
 const h=harness(f),first=await runAssistant({entity,request,question:f.question,invoice_review_flow:1,attachment:{...f.attachment,facts_from_source:true}},h);
 for(const key of ['document_date','currency','tax_inr'])assert.ok(!first.extraction_review.fields.some(f=>f.field===key));
 h.fetchImpl=async()=>{throw Error('Unexpected re-extraction');};
 const edits={document_date:'today',currency:'inr',tax_inr:'no tax'},q='Proceed with reviewed invoice details for this purchase. Post today.\n'+Object.entries(edits).map(([k,v])=>k+' = '+v).join('\n');
 const r=await runAssistant({entity,request,question:q,invoice_review_flow:1,invoice_review_submit:true,invoice_review_edits:edits,attachment:{...f.attachment,instructions:[f.question],facts_from_source:true,document_state:first.document_state}},h);
 assert.equal(r.proposal.kind,'attachment_entry');assert.equal(r.proposal.source.document_date,today);assert.equal(r.proposal.source.currency,'INR');assert.ok(r.proposal.source.evidence.some(e=>e.field==='tax_inr'&&e.origin==='user'));
});
test('verified source details cannot be overwritten by an extraction form correction',async()=>{
 const f=fixture(today),h=harness(f),first=await runAssistant({entity,request,question:f.question,invoice_review_flow:1,attachment:{...f.attachment,facts_from_source:true}},h);
 await assert.rejects(runAssistant({entity,request,question:'Proceed.\ndocument_date = yesterday',invoice_review_flow:1,invoice_review_submit:true,invoice_review_edits:{document_date:'yesterday'},attachment:{...f.attachment,facts_from_source:true,document_state:first.document_state}},h),/already verified/);
});
test('verified receipt category remains distinct from saved category and validates after explicit master creation',async()=>{
 const f=fixture(today);f.question='Book this expense';f.attachment.sections[0].text+='\nExpense category Rent\nFully paid in cash\nPayment account Cash';
 Object.assign(f.args,{action:'expense',category_name:'Rent',account_name:'Cash',amount_inr:'120'});
 for(const [field,quote] of Object.entries({category_name:'Rent',account_name:'Cash',amount_inr:'Total 120.00'}))f.args.evidence.push({field,quote,origin:'file',section:'s1'});
 f.snapshot.expense_categories=[{id:'uncat',name:'Uncategorised'}];const h=harness(f);
 const body={entity,request,question:f.question,invoice_review_flow:1,attachment:{...f.attachment,facts_from_source:true}};
 const first=await runAssistant(body,h);assert.equal(first.extraction_review.fields.find(f=>f.field==='category_name').value,'Rent');assert.match(first.extraction_review.field_errors.category_name,/not a unique saved/);assert.deepEqual(first.extraction_review.choices.categories,['Uncategorised']);
 h.fetchImpl=async()=>{throw Error('Unexpected re-extraction');};
 const reviewed={...body,question:'Proceed with reviewed invoice details for this expense.',invoice_review_submit:true,invoice_review_edits:{},attachment:{...body.attachment,instructions:[f.question],document_state:first.document_state}};
 const blocked=await runAssistant(reviewed,h);assert.equal(blocked.proposal,undefined);assert.ok(blocked.extraction_review.field_errors.category_name);
 f.snapshot.expense_categories.push({id:'rent',name:'Rent'});
 const ready=await runAssistant({...reviewed,attachment:{...reviewed.attachment,document_state:blocked.document_state}},h);assert.equal(ready.proposal.entry.category_id,'rent');assert.equal(ready.proposal.kind,'attachment_entry');assert.ok(!h.calls.some(c=>c.n==='sahay_ai_action'));
});
