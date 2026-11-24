const test=require('node:test'),assert=require('node:assert/strict');
const {applyUpdates,nextTrade,stateFrom,ownerDate,runTrade}=require('../transaction-state.cjs');
const today='2026-11-24',cap={version:9,historical_trade:true},snapshot={parties:[{id:'hira',name:'Hira Stores',kind:'customer'},{id:'supplier',name:'Supplier',kind:'supplier'}],items:[{id:'oil',name:'Cooking Oil 1 L',units:10}],money_accounts:[{id:'cash',name:'Cash',kind:'cash',balance:100000},{id:'bank',name:'Bank',kind:'bank',balance:100000}]};
const u=(field,value,quote,line)=>({field,value,quote,...(line===undefined?{}:{line})});
const ready=()=>({version:1,direction:'sale',party_name:'Hira Stores',lines:[{item_name:'Cooking Oil 1 L',units:2}],amount_inr:'100',amount_basis:'total',transaction_date:'2026-11-22',settlement:'cash',payment_date:'2026-11-22'});
test('the reported dialogue cannot infer credit or bind a sale/payment date as its due date',()=>{
 const original='So book a sale of two units of oil item at rupees 100 rupees which happened a day earlier on 22nd 11:00 2026 for the price of rupees 100 which I have already told you right and this sale has been made to Hira stores This is maybe the new customer so check';
 let s=applyUpdates(null,[u('direction','sale','book a sale'),u('party_name','Hira stores','Hira stores'),u('item_name','oil item','oil item'),u('units','2','two units'),u('unit_price_inr','100','at rupees 100 rupees'),u('settlement','credit',original),u('due_date','2026-11-22','22nd 11:00 2026')],original,today);
 let r=nextTrade(s,snapshot,today,cap);assert.equal(r.trade_state.pending.field,'amount_basis');assert.equal(r.proposal,undefined);assert.equal(s.settlement,undefined);
 s=applyUpdates(r.trade_state,[u('amount_basis','total','yes!')],'yes!',today);r=nextTrade(s,snapshot,today,cap);assert.equal(r.trade_state.pending.field,'amount_basis');
 s=applyUpdates(r.trade_state,[u('amount_basis','total','total')],'100 total',today);r=nextTrade(s,snapshot,today,cap);assert.equal(r.trade_state.pending.field,'transaction_date');assert.equal(s.lines[0].unit_price_inr,'50.00');
 s=applyUpdates(r.trade_state,[u('due_date','2026-11-22','22-11-2026')],'sale occured on 22-11-2026',today);r=nextTrade(s,snapshot,today,cap);assert.equal(s.transaction_date,'2026-11-22');assert.equal(s.due_date,undefined);assert.equal(r.trade_state.pending.field,'settlement');
 s=applyUpdates(r.trade_state,[u('due_date','2026-11-22','22nd 11:00 2026')],original+' for which we received cash',today);r=nextTrade(s,snapshot,today,cap);assert.equal(s.settlement,'cash');assert.equal(s.due_date,undefined);assert.equal(r.trade_state.pending.field,'payment_date');
 s=applyUpdates(r.trade_state,[u('due_date','2026-11-22','22-11-2026')],'date of payment was 22-11-2026',today);r=nextTrade(s,snapshot,today,cap);assert.equal(r.proposal.kind,'dated_trade');assert.equal(r.proposal.date,'2026-11-22');assert.equal(r.proposal.payment_date,'2026-11-22');assert.equal(r.proposal.terms,'cash');assert.equal(r.proposal.lines[0].price,5000);assert.equal(r.proposal.due_date,undefined);
});
test('cash explicitly overrides a stale credit assumption and clears its due date',()=>{
 const prior={...ready(),settlement:'credit',due_date:'2026-11-30'};const s=applyUpdates(prior,[u('settlement','credit','received cash')],'We received cash',today);assert.equal(s.settlement,'cash');assert.equal(s.due_date,undefined);assert.equal(nextTrade(s,snapshot,today,cap).proposal.terms,'cash');
});
test('yes confirms only the single pending confirmation, never an unresolved choice or an invoice',async()=>{
 const s=ready();delete s.payment_date;const r=nextTrade(s,snapshot,today,cap);assert.equal(r.trade_state.pending.field,'payment_date');let calls=0;
 const answer=await runTrade({input:{question:'yes!'},state:r.trade_state,snapshot,today,cap,env:{},fetchImpl:async()=>{calls++;throw Error('Unexpected provider request');}});assert.equal(calls,0);assert.equal(answer.proposal.payment_date,'2026-11-22');assert.ok(!answer.invoice_id);
 const master={...ready(),party_name:'New customer',pending:{field:'master_approval'}};const wait=await runTrade({input:{question:'yes!'},state:master,snapshot,today,cap,env:{},fetchImpl:async()=>{throw Error('No model needed');}});assert.match(wait.text,/Confirm Party/);assert.equal(wait.proposal,undefined);
});
test('repricing and quantity corrections recompute a derived per-unit price rather than retaining stale arithmetic',()=>{
 let s=nextTrade(ready(),snapshot,today,cap).trade_state;
 s=applyUpdates(s,[u('amount_inr','200','200 total')],'Actually 200 total',today);assert.equal(nextTrade(s,snapshot,today,cap).proposal.lines[0].price,10000);
 s=applyUpdates(s,[u('units','4','4 units')],'Make it 4 units',today);assert.equal(nextTrade(s,snapshot,today,cap).proposal.lines[0].price,5000);
 s=applyUpdates(s,[u('unit_price_inr','60','60 each')],'No, 60 each',today);assert.equal(nextTrade(s,snapshot,today,cap).proposal.lines[0].price,6000);
});
test('partial cash payments retain the outstanding due date and do not become full settlement',()=>{
 let s={...ready(),settlement:'partial',paid_amount_inr:'40',due_date:'2026-11-30'};
 s=applyUpdates(s,[u('settlement','partial','partially received cash 40 out of 100'),u('paid_amount_inr','40','received cash 40')],'We partially received cash 40 out of 100',today);
 const r=nextTrade(s,snapshot,today,cap);assert.equal(s.payment_method,'cash');assert.equal(r.proposal.terms,'partial');assert.equal(r.proposal.paid_amount,4000);assert.equal(r.proposal.due_date,'2026-11-30');
});
test('negation of a received payment is not turned into a cash sale',()=>{
 const s=applyUpdates(ready(),[u('settlement','cash','not received cash')],'We have not received cash',today);assert.equal(s.settlement,'credit');assert.equal(s.payment_date,undefined);assert.equal(nextTrade(s,snapshot,today,cap).trade_state.pending.field,'due_date');
});
test('missing settlement is unknown even if a provider supplies a due date',()=>{
 const s=ready();delete s.settlement;delete s.payment_date;s.due_date='2026-11-30';assert.equal(nextTrade(s,snapshot,today,cap).trade_state.pending.field,'settlement');
});
test('date confirmation preserves exact owner dates, rejects unsupported dates, and handles relative dates explicitly',()=>{
 const different=applyUpdates(ready(),[],'Payment was 23-11-2026 and the sale occurred 22-11-2026',today);assert.equal(different.transaction_date,'2026-11-22');assert.equal(different.payment_date,'2026-11-23');
 const onlyPayment=applyUpdates({version:1,lines:[{}]},[u('transaction_date','2026-11-22','date of payment 22-11-2026')],'date of payment 22-11-2026',today);assert.equal(onlyPayment.transaction_date,undefined);assert.equal(onlyPayment.payment_date,'2026-11-22');
 assert.equal(ownerDate('22-11-2026',today),'2026-11-22');assert.equal(ownerDate('yesterday',today),'2026-11-23');assert.equal(ownerDate('tomorrow',today),'2026-11-25');assert.equal(ownerDate('22nd 11:00 2026',today),null);assert.equal(ownerDate('31-02-2026',today),null);
 const s=applyUpdates(ready(),[u('transaction_date','2026-11-24','22-11-2026')],'sale occurred 22-11-2026',today);assert.equal(s.transaction_date,'2026-11-22');
});
test('missing/ambiguous saved names ask one focused question and never manufacture a master',()=>{
 const s=ready();s.party_name='New Customer';const r=nextTrade(s,snapshot,today,cap);assert.equal(r.trade_state.pending.field,'create_party');assert.equal(r.proposal,undefined);assert.equal(snapshot.parties.length,2);
 const items={...snapshot,items:[...snapshot.items,{id:'oil2',name:'Hair Oil'}]};const item=ready();item.lines[0].item_name='oil';assert.equal(nextTrade(item,items,today,cap).trade_state.pending.field,'item_name');
});
test('complete state requires Query29; oversized state and unsupported evidence never silently alter a transaction',()=>{
 assert.equal(nextTrade(ready(),snapshot,today,{version:8}).trade_state.pending.field,'query29');assert.throws(()=>stateFrom({...ready(),extra:'x'.repeat(15000)}),/Invalid/);
 const s=applyUpdates(ready(),[u('amount_inr','500','hidden old message')],'hello',today);assert.equal(s.amount_inr,'100');assert.equal(s.transaction_date,'2026-11-22');
});
test('tax/currency limitations stop preparation instead of silently dropping requested amounts',async()=>{
 const options={state:ready(),snapshot,today,cap,env:{},fetchImpl:async()=>{throw Error('No provider call is needed for this limitation');}};
 const tax=await runTrade({...options,input:{question:'Book it with 18% GST'}});assert.equal(tax.proposal,undefined);assert.match(tax.text,/will not discard/);
 const currency=await runTrade({...options,input:{question:'The total is USD 100'}});assert.equal(currency.proposal,undefined);assert.match(currency.text,/INR only/);
});
test('invalid prices stop the update and very large totals cannot become unsafe numeric proposals',()=>{
 assert.throws(()=>applyUpdates(ready(),[u('unit_price_inr','0','0 each')],'Make it 0 each',today),/positive/);
 const s=ready();s.amount_inr='9999999999';s.amount_basis='unit';s.lines[0].units=1000000;const r=nextTrade(s,snapshot,today,cap);assert.equal(r.proposal,undefined);assert.match(r.text,/exceeds/);
});
test('date fast paths do not bind an explicitly labelled sale date to a pending payment question',async()=>{
 const s=ready();delete s.payment_date;nextTrade(s,snapshot,today,cap);let calls=0;
 const r=await runTrade({input:{question:'The sale occurred 22-11-2026'},state:s,snapshot,today,cap,env:{},fetchImpl:async()=>{calls++;throw Error('No model call needed');}});
 assert.equal(calls,0);assert.equal(r.trade_state.transaction_date,'2026-11-22');assert.equal(r.trade_state.payment_date,undefined);assert.equal(r.trade_state.pending.field,'payment_date');assert.equal(r.proposal,undefined);
});


test('natural total and cash replies resolve the reported clarification loop',()=>{
 let state={...ready(),pending:{field:'amount_basis'}};delete state.amount_basis;
 state=applyUpdates(state,[u('amount_basis','total','100 for 2 units')],'100 for 2 units',today);
 assert.equal(state.amount_basis,'total');assert.equal(nextTrade(state,snapshot,today,cap).proposal.lines[0].price,5000);
 delete state.settlement;state.pending={field:'settlement'};
 state=applyUpdates(state,[u('settlement','fully_paid','fully paid through cash')],'fully paid through cash',today);
 assert.equal(state.settlement,'cash');assert.equal(nextTrade(state,snapshot,today,cap).proposal.terms,'cash');
});
