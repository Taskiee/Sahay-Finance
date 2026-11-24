const test=require('node:test'),assert=require('node:assert/strict');
const {runConversation}=require('../conversation-engine.cjs'),{prepareAttachment}=require('../assistant-attachments.cjs');
const fixture=require('./attachment-fixture.cjs');
const entity='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const u=(field,value,quote)=>({field,value,quote});
function harness(script,{snapshot=fixture(today).snapshot,write=true}={}){
 const calls=[],models=[],cache=new Map();
 const rpc=async(name,args)=>{calls.push({name,args});if(name==='sahay_assistant_capabilities')return{version:9,historical_trade:true,can_write:write};if(name==='sahay_finance_snapshot')return snapshot;if(name==='sahay_attachment_status')return{posted:false};if(name==='sahay_conversation_request'){if(args.p_action==='begin')return cache.has(args.p_request)?{cached:cache.get(args.p_request)}:{claim:'claim'};if(args.p_action==='finish'){cache.set(args.p_request,args.p_result);return args.p_result;}return{};}throw Error('Unexpected RPC '+name);};
 const fetchImpl=async(url,opts)=>{const payload=JSON.parse(opts.body);models.push(payload);const next=script.shift();assert.ok(next,'Extra provider request');if(typeof next==='function')return next(payload);return new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call-'+models.length,type:'function',function:{name:next[0],arguments:JSON.stringify(next[1])}}]}}]}));};
 return {calls,models,options:{rpc,fetchImpl,env:{GROQ_API_KEY:'test'}},body:{entity,request,question:'hello',mode:'unified',conversation_version:1,history:[]}};
}
test('one Ask Sahay answers general questions without a mode switch or write proposal',async()=>{
 const h=harness([['respond',{kind:'concept',answer:'Photosynthesis lets plants use sunlight to make food.'}]]);const r=await runConversation({...h.body,question:'Explain photosynthesis'},h.options);assert.match(r.text,/sunlight/);assert.equal(r.proposal,undefined);assert.equal(h.models.length,1);assert.ok(h.models[0].tools.every(t=>!['prepare_bookkeeping','continue_attachment'].includes(t.function.name)));
});
test('typed bookkeeping in the same conversation reuses one reservation, original wording and the structured trade flow',async()=>{
 const question='Book a sale to Meera Stores of two Cooking Oil units at 50 each, received in Cash today.';
 const h=harness([['prepare_bookkeeping',{instruction:'Invented instruction with a different amount of 999'}],['patch_transaction',{updates:[u('direction','sale','sale'),u('party_name','Meera Stores','Meera Stores'),u('item_name','Cooking Oil','Cooking Oil'),u('units','2','two'),u('unit_price_inr','50','50 each'),u('transaction_date',today,'today'),u('payment_date',today,'Cash today'),u('settlement','cash','Cash')]}]]);
 const r=await runConversation({...h.body,question},h.options);assert.equal(r.proposal.kind,'dated_trade');assert.equal(r.proposal.lines[0].price,5000);assert.equal(r.proposal.lines[0].units,2);assert.equal(h.calls.filter(c=>c.name==='sahay_conversation_request'&&c.args.p_action==='begin').length,1);assert.ok(!h.calls.some(c=>c.name==='sahay_ai_request'||c.name==='sahay_ai_action'));assert.equal(h.models[1].messages.at(-1).content,question);
});
test('a general interruption neither clears nor supersedes the pending trade',async()=>{
 const h=harness([['respond',{kind:'concept',answer:'Cash flow is the movement of money into and out of a business.'}]]),state={version:1,direction:'sale',party_name:'Meera Stores',lines:[{item_name:'Cooking Oil',units:2}],pending:{field:'amount_basis'}};
 const r=await runConversation({...h.body,question:'What does cashflow mean?',trade_state:state,replace_request:request},h.options);assert.equal(r.trade_state,undefined);assert.equal(r.task,undefined);assert.equal(r.supersedes,undefined);assert.equal(r.proposal,undefined);
});
test('post this invoice uses its extracted source and a proposed direction without inventing owner instructions',async()=>{
 const f=fixture(today),q='Post this invoice on credit, due 2099-11-30';
 const h=harness([['prepare_bookkeeping',{instruction:'Prepare the uploaded invoice',document_id:f.attachment.sha256,entry_type:'purchase'}],['prepare_attachment_entry',f.args]]);
 const r=await runConversation({...h.body,question:q,documents_context:[f.attachment],new_document_ids:[f.attachment.sha256]},h.options);
 assert.equal(r.proposal.kind,'attachment_entry');assert.equal(r.proposal.entry.kind,'purchase');assert.equal(r.proposal.source.total,12000);assert.equal(r.attachment_selection.sha256,f.attachment.sha256);assert.equal(r.attachment_context,undefined);const cached=h.calls.find(c=>c.args.p_action==='finish').args.p_result;assert.equal(cached.sections,undefined);assert.ok(!JSON.stringify(cached).includes('EXTRACTED FILE DATA'));assert.ok(h.models[1].messages[1].content.includes(q));assert.ok(!h.models[1].messages[1].content.includes('Prepare the uploaded invoice'));
});
test('reading a document never prepares a transaction and uses returned evidence',async()=>{
 const f=fixture(today),h=harness([['read_attachment',{document_id:f.attachment.sha256}],['respond',{kind:'business',answer:'The invoice total is INR 120.00 for two units of Cooking Oil.'}]]);
 const r=await runConversation({...h.body,question:'Summarise this invoice',documents_context:[f.attachment]},h.options);assert.match(r.text,/120/);assert.equal(r.proposal,undefined);assert.ok(!h.calls.some(c=>c.name==='sahay_attachment_status'));
});
test('source category and a unique cash account can be proposed from explicit receipt facts for review',async()=>{
 const text='Electricity receipt E-1\nDate '+today+'\nCurrency INR\nTax 0\nElectricity amount 250.00\nPaid cash in full\nTotal 250.00';
 const source={name:'receipt.png',sha256:'e'.repeat(64),partial:false,ocr:true,sections:[{reference:'Image OCR',text}]};
 const args={action:'expense',document_count:1,document_date:today,document_number:'E-1',document_total_inr:'250.00',currency:'INR',tax_inr:'0',amount_inr:'250',category_name:'Electricity',account_name:'Cash',evidence:[]};
 for(const [field,quote] of Object.entries({document_date:today,document_number:'E-1',document_total_inr:'Total 250.00',currency:'INR',tax_inr:'Tax 0',amount_inr:'amount 250.00',category_name:'Electricity',account_name:'Paid cash in full'}))args.evidence.push({field,quote,origin:'file',section:'s1'});
 const snapshot=fixture(today).snapshot;snapshot.expense_categories.push({id:'electricity',name:'Electricity'});
 const h=harness([['prepare_bookkeeping',{instruction:'Prepare the expense',document_id:source.sha256,entry_type:'expense'}],['prepare_attachment_entry',args]],{snapshot});
 const r=await runConversation({...h.body,question:'Post this receipt as an expense',documents_context:[source],new_document_ids:[source.sha256]},h.options);assert.equal(r.proposal.kind,'attachment_entry');assert.equal(r.proposal.entry.kind,'expense');assert.equal(r.proposal.entry.amount,25000);assert.equal(r.proposal.source.ocr,true);assert.equal(r.proposal.entry.account_id,'cash');
});
test('read-only accounts and forged read-question planner calls cannot prepare entries',async()=>{
 const read=harness([['prepare_bookkeeping',{instruction:'Record expense'}]],{write:false});await assert.rejects(runConversation({...read.body,question:'Record expense'},read.options),/read-only/);
 const wrong=harness([['prepare_bookkeeping',{instruction:'Post despite the read request'}]]);await assert.rejects(runConversation({...wrong.body,question:'Summarise this file'},wrong.options),/information question/);assert.ok(!wrong.calls.some(c=>c.args.p_result?.proposal));
});
test('unknown, partial and multiple new sources do not silently become an entry',async()=>{
 const f=fixture(today);const unknown=harness([['prepare_bookkeeping',{instruction:'Book file',document_id:'f'.repeat(64)}]]);await assert.rejects(runConversation({...unknown.body,question:'Book this file',documents_context:[f.attachment]},unknown.options),/not in/);
 const partial=harness([['prepare_bookkeeping',{instruction:'Book file',document_id:f.attachment.sha256,entry_type:'purchase'}]]);await assert.rejects(runConversation({...partial.body,question:'Book this file',documents_context:[{...f.attachment,partial:true}]},partial.options),/partly read/);
 const many=harness([['prepare_bookkeeping',{instruction:'Book the file'}]]);await assert.rejects(runConversation({...many.body,question:'Book the file',documents_context:[f.attachment,{...f.attachment,name:'other.pdf',sha256:'b'.repeat(64)}],new_document_ids:[f.attachment.sha256,'b'.repeat(64)]},many.options),/Which uploaded/);
});


test('source continuation retains the previously selected direction',async()=>{
 const f=fixture(today),h=harness([['continue_attachment',{instruction:'Continue'}],['prepare_attachment_entry',f.args]]);
 const r=await runConversation({...h.body,question:'Due 2099-11-30',attachment_context:{...f.attachment,proposed_action:'purchase',instructions:['Prepare a credit purchase from this file']}},h.options);
 assert.equal(r.proposal.entry.kind,'purchase');assert.equal(r.attachment_selection.proposed_action,'purchase');
});

test('unclear document direction asks the owner without locking an invented action',async()=>{
 const f=fixture(today),h=harness([['prepare_bookkeeping',{instruction:'Post source',document_id:f.attachment.sha256,entry_type:'sale'}],['prepare_attachment_entry',{...f.args,direction_uncertain:true}]]);
 const r=await runConversation({...h.body,question:'Post this document',documents_context:[f.attachment],new_document_ids:[f.attachment.sha256]},h.options);
 assert.equal(r.proposal,undefined);assert.equal(r.direction_pending,true);assert.equal(r.attachment_selection.proposed_action,undefined);
});
