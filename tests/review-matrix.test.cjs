const test=require('node:test'),assert=require('node:assert/strict');
const {nextTrade,runTrade,applyUpdates}=require('../transaction-state.cjs');
const {interpretAssistant}=require('../assistant-core.cjs');
const {runAssistant}=require('../assistant-engine.cjs');
const {parseAttachment}=require('../assistant-attachments.cjs');
const fixture=require('./attachment-fixture.cjs');
const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),cap={version:9,historical_trade:true,can_write:true};
const snapshot=()=>fixture(day).snapshot;
const ready=(direction='sale',terms='cash')=>({version:1,direction,party_name:direction==='sale'?'Meera Stores':'Heera Stores',transaction_date:day,settlement:terms,lines:[{item_name:'Cooking Oil',units:2,unit_price_inr:'60'}],...(terms==='credit'||terms==='partial'?{due_date:'2099-11-30'}:{}),...(terms==='credit'?{}:{payment_date:day,account_name:terms==='bank'?'Main bank':'Cash'}),...(terms==='partial'?{payment_method:'cash',paid_amount_inr:'40'}:{})});
for(const direction of ['sale','purchase'])for(const terms of ['cash','bank','credit','partial'])test(`${direction} ${terms}: review has exact lines, dates, settlement and due rules`,()=>{
 const r=nextTrade(ready(direction,terms),snapshot(),day,cap),p=r.proposal;assert.equal(p.kind,'dated_trade');assert.equal(p.trade_kind,direction);assert.equal(p.terms,terms);assert.equal(p.lines.reduce((n,l)=>n+l.units*l.price,0),12000);assert.equal(p.date,day);assert.equal(p.due_date,terms==='credit'||terms==='partial'?'2099-11-30':undefined);assert.equal(p.payment_date,terms==='credit'?undefined:day);assert.equal(p.account_id,terms==='credit'?undefined:terms==='bank'?'bank':'cash');assert.equal(p.paid_amount,terms==='partial'?4000:undefined);
});
test('explicit wrong account never falls back silently to the sole account of another type',()=>{const s=ready();s.account_name='Main bank';const r=nextTrade(s,snapshot(),day,cap);assert.equal(r.proposal,undefined);assert.equal(r.trade_state.pending.field,'account_name');});
test('current sale aggregates repeated-item quantities and purchase validates available outgoing funds',()=>{
 const stock=snapshot();stock.items[0].units=3;const sale=ready();sale.lines.push({...sale.lines[0]});assert.equal(nextTrade(sale,stock,day,cap).trade_state.pending.field,'units');
 const money=snapshot();money.money_accounts[0].balance=3000;assert.equal(nextTrade(ready('purchase','cash'),money,day,cap).proposal,undefined);assert.equal(nextTrade(ready('purchase','partial'),money,day,cap).proposal,undefined);assert.ok(nextTrade(ready('purchase','credit'),money,day,cap).proposal);
});
test('ambiguous names and wrong party role ask for selection, not a duplicate master',()=>{
 const s=snapshot();s.parties.push({id:'other',name:'Meera Wholesale',kind:'customer'});let trade=ready();trade.party_name='Meera';let r=nextTrade(trade,s,day,cap);assert.equal(r.trade_state.pending.field,'party_name');assert.match(r.text,/More than one/);
 trade=ready();trade.party_name='Heera Stores';r=nextTrade(trade,s,day,cap);assert.equal(r.trade_state.pending.field,'party_name');assert.match(r.text,/saved as a supplier/);
});
test('partial amount boundaries and payment/due date ordering never produce a review',()=>{
 for(const paid of ['0','120','121']){const s=ready('sale','partial');s.paid_amount_inr=paid;assert.equal(nextTrade(s,snapshot(),day,cap).proposal,undefined);}
 const s=ready('sale','cash');s.payment_date='2000-01-01';assert.equal(nextTrade(s,snapshot(),day,cap).trade_state.pending.field,'payment_date');
});
for(const account of ['Cash','Main bank'])test('paid expense using '+account+' validates amount, category, account and date',()=>{
 const s=snapshot(),args={action:'expense',amount_inr:'250',category_name:'Rent',account_name:account,posting_date:day};assert.equal(interpretAssistant(args,s,day).proposal.kind,'expense');
 for(const patch of [{amount_inr:'0'},{amount_inr:'-1'},{category_name:'Unknown'},{account_name:'Unknown'},{posting_date:'2000-01-01'}])assert.equal(interpretAssistant({...args,...patch},s,day).proposal,undefined);
 s.money_accounts.find(a=>a.name===account).balance=100;assert.equal(interpretAssistant(args,s,day).proposal,undefined);
});
test('missing typed item is separately reviewed; unit and parent transaction survive approval',async()=>{
 const s=snapshot(),trade=ready('purchase','credit');trade.lines[0].item_name='New Oil';const first=nextTrade(trade,s,day,cap);assert.equal(first.trade_state.pending.field,'create_item');
 const opts={input:{question:'Create new'},state:first.trade_state,snapshot:s,today:day,cap,env:{},fetchImpl:async()=>{throw Error('No model needed');}};
 const unit=await runTrade(opts);assert.equal(unit.trade_state.pending.field,'unit_label');const master=await runTrade({...opts,input:{question:'bottle'},state:unit.trade_state});assert.equal(master.proposal.kind,'create_item');assert.equal(master.proposal.name,'New Oil');assert.equal(master.continuation_task.lines[0].units,2);
 const notConfirmed=await runTrade({...opts,input:{question:'yes'},state:master.trade_state});assert.match(notConfirmed.text,/Confirm Item/);assert.equal(notConfirmed.proposal,undefined);
 s.items.push({id:'new',name:'New Oil',units:0,value_paise:0});const resumed=await runTrade({...opts,input:{question:'Continue my pending purchase using the confirmed master record.'},state:master.trade_state});assert.equal(resumed.proposal.trade_kind,'purchase');assert.equal(resumed.proposal.lines[0].item_id,'new');
 const sale={...resumed.trade_state,direction:'sale',party_name:'Meera Stores'};assert.equal(nextTrade(sale,s,day,cap).proposal,undefined);
});
test('declining a missing master offers existing-record selection without creating it',async()=>{
 const s=snapshot(),trade=ready();trade.party_name='New Customer';const first=nextTrade(trade,s,day,cap);const r=await runTrade({input:{question:'no'},state:first.trade_state,snapshot:s,today:day,cap,env:{},fetchImpl:async()=>{throw Error('No model');}});assert.equal(r.proposal,undefined);assert.match(r.text,/will not create/);assert.equal(r.trade_state.pending.field,'party_name');
});
function harness(f){return{env:{GROQ_API_KEY:'test'},rpc:async(name,args)=>name==='sahay_assistant_capabilities'?cap:name==='sahay_finance_snapshot'?f.snapshot:name==='sahay_attachment_status'?{posted:false}:name==='sahay_ai_request'?(args.p_action==='begin'?{claim:'claim'}:args.p_result||{}):Promise.reject(Error('No posting RPC')),fetchImpl:async()=>new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name:'prepare_attachment_entry',arguments:JSON.stringify(f.args)}}]}}]}))};}
const base={entity:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',request:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',assistant_version:2};
test('source missing supplier creates a separate master review and resumes the same file',async()=>{
 const f=fixture(day);f.snapshot.parties=f.snapshot.parties.filter(p=>p.kind!=='supplier');let context={...f.attachment,facts_from_source:true};const h=harness(f);
 let r=await runAssistant({...base,question:f.question,attachment:context},h);assert.equal(r.document_state.pending_master.kind,'party');assert.equal(r.proposal,undefined);
 context={...context,document_state:r.document_state,instructions:[f.question]};r=await runAssistant({...base,question:'Create new',attachment:context},h);assert.equal(r.proposal.kind,'create_party');assert.equal(r.proposal.party_kind,'supplier');assert.equal(r.source_continuation.sha256,f.attachment.sha256);assert.equal(r.continuation_task.action,'purchase');
 f.snapshot.parties.push({id:'newSupplier',name:'Heera Stores',kind:'supplier'});context.document_state=r.document_state;context.instructions.push('Create new');r=await runAssistant({...base,question:'Continue my pending purchase using the confirmed master record.',attachment:context},h);assert.equal(r.proposal.kind,'attachment_entry');assert.equal(r.proposal.entry.party_id,'newSupplier');
});
test('source missing item asks its unit then returns a separate item review with no opening stock',async()=>{
 const f=fixture(day);f.snapshot.items=[];const h=harness(f);let context={...f.attachment,facts_from_source:true};let r=await runAssistant({...base,question:f.question,attachment:context},h);assert.equal(r.document_state.pending_master.kind,'item');context={...context,document_state:r.document_state,instructions:[f.question]};r=await runAssistant({...base,question:'Create new',attachment:context},h);assert.equal(r.document_state.pending_master.awaiting_unit,true);context.document_state=r.document_state;context.instructions.push('Create new');r=await runAssistant({...base,question:'bottle',attachment:context},h);assert.equal(r.proposal.kind,'create_item');assert.equal(r.proposal.unit_label,'bottle');assert.equal(r.proposal.opening_units,undefined);assert.ok(r.source_continuation);
});


test('an uncertain document direction stays pending even when the owner named an action',()=>{
 const {prepareAttachment}=require('../assistant-attachments.cjs'),f=fixture(day);f.args.direction_uncertain=true;const r=prepareAttachment(f.args,{attachment:parseAttachment({...f.attachment,facts_from_source:true},f.question),question:f.question},f.snapshot,day,interpretAssistant);assert.equal(r.proposal,undefined);assert.equal(r.direction_pending,true);assert.equal(r.document_state.document_count,null);assert.match(r.text,/direction needs confirmation/);
});


test('a new Hindi master name remains unchanged inside an English prerequisite message',async()=>{
 const {runConversation}=require('../conversation-engine.cjs'),f=fixture(day);f.snapshot.parties=[];f.attachment.sections[0].text=f.attachment.sections[0].text.replace('Heera Stores','नया व्यापारी');f.args.party_name='नया व्यापारी';f.args.evidence.find(e=>e.field==='party_name').quote='नया व्यापारी';let calls=0;const h=harness(f),original=h.fetchImpl;
 const r=await runConversation({...base,mode:'unified',conversation_version:1,question:f.question,documents_context:[f.attachment],new_document_ids:[f.attachment.sha256]}, {...h,fetchImpl:async(u,o)=>{calls++;if(calls===1)return new Response(JSON.stringify({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'call',type:'function',function:{name:'prepare_bookkeeping',arguments:JSON.stringify({instruction:f.question,document_id:f.attachment.sha256,entry_type:'purchase'})}}]}}]}));return original(u,o);},rpc:async(name,args)=>name==='sahay_conversation_request'?(args.p_action==='begin'?{claim:'claim'}:args.p_result||{}):h.rpc(name,args)});
 assert.match(r.text,/No saved supplier/);assert.ok(r.text.includes('नया व्यापारी'));assert.equal(calls,2);assert.equal(r.proposal,undefined);
});
