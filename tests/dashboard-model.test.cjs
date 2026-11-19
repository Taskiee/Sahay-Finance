const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const context = vm.createContext({});
for (const name of ["live-documents.js","dashboard-model.js"]) vm.runInContext(fs.readFileSync(__dirname+"/../"+name,"utf8"),context);
const snapshot = {
 parties:[{id:"customer",name:"Customer"}],items:[{id:"item",name:"Oil",units:8,value_paise:80000}],
 postings:[
  {id:"sale",kind:"sale",amount:60000,cost:30000,units:3,party_id:"customer",item_id:"item",created_at:"2026-11-10T12:00:00Z"},
  {id:"receipt",source_id:"sale",kind:"receipt",amount:25000},
  {id:"return",source_id:"sale",kind:"sale_return",amount:20000,cost:10000,units:1,item_id:"item",created_at:"2026-11-11T12:00:00Z"},
 ],
 balances:{cash:120000,bank:20000},payment_dates:[{posting_id:"sale",due_date:"2026-11-15",expected_date:"2026-11-20"}],
 item_rules:[{item_id:"item",minimum_units:10,reorder_units:20}],cash_plans:[
  {id:"rent",label:"Rent",payment_date:"2026-11-21",amount:200000,direction:"out",scenario:false},
  {id:"stock",label:"Stock",payment_date:"2026-12-20",amount:70000,direction:"out",scenario:true},
 ],
};
function model(value=snapshot,horizon=30) {
 context.snapshot=structuredClone(value);
 return vm.runInContext("liveDashboardModel(snapshot,'2026-11-18',"+horizon+")",context);
}
test("partial receipts and returns leave 150 due and reconcile forecast",()=>{
 const result=model();
 assert.equal(result.dues[0].open,15000);
 assert.equal(result.base.closing,-45000);
 assert.equal(result.base.shortfall.date,"2026-11-21");
 assert.equal(result.scenario.closing,-45000);
 assert.equal(result.products[0].sales,40000);
 assert.equal(result.products[0].cost,20000);
 assert.equal(result.products[0].recentSold,2);
});
test("13-week scenario includes deferred purchase without changing base",()=>{
 const result=model(snapshot,91);
 assert.equal(result.scenario.closing,-115000);
 assert.equal(result.base.closing,-45000);
});
test("missing and past dates are flagged without invented receipts",()=>{
 const missing=structuredClone(snapshot);missing.payment_dates=[];
 assert.equal(model(missing).missing.length,1);
 assert.equal(model(missing).base.receipts,0);
 const past=structuredClone(snapshot);past.payment_dates[0].expected_date="2026-11-17";
 assert.equal(model(past).overdue.length,1);
 assert.equal(model(past).base.receipts,0);
});
test("expected dates move receipts without changing invoice due date",()=>{
 const changed=structuredClone(snapshot);changed.payment_dates[0].expected_date="2026-11-25";
 const result=model(changed);
 assert.equal(result.dues[0].due,"2026-11-15");
 assert.equal(result.base.events.find(row=>row.id==="sale").date,"2026-11-25");
 assert.equal(result.base.shortfall.balance,-60000);
});

test('multi-item invoices group collections and dated cash without duplicating outstanding',()=>{
 const value=structuredClone(snapshot);value.cash_plans=[];
 value.postings.push({id:'second',kind:'sale',amount:10000,cost:5000,units:1,item_id:'item',party_id:'customer',created_at:'2026-11-10T12:00:00Z'});
 value.bundles=[{id:'invoice-group',kind:'sale'}];value.bundle_lines=[{posting_id:'sale',bundle_id:'invoice-group'},{posting_id:'second',bundle_id:'invoice-group'}];
 value.payment_dates.push({posting_id:'second',due_date:'2026-11-15',expected_date:'2026-11-20'});
 const result=model(value);assert.equal(result.documents.length,1);assert.equal(result.documents[0].open,25000);
 assert.equal(result.base.events.length,1);assert.equal(result.base.receipts,25000);assert.equal(result.base.events[0].route,'invoice/view/invoice-group');
 value.payment_dates[1].expected_date='2026-11-22';const mixed=model(value);assert.equal(mixed.documents[0].mixedExpected,true);assert.equal(mixed.base.events.length,2);assert.equal(mixed.base.receipts,25000);
 value.payment_dates=[];assert.equal(model(value).missing.length,1);
});
test('monthly profitability details reconcile returns and later reversals',()=>{
 const value=structuredClone(snapshot);value.ledger_postings=structuredClone(value.postings);
 value.ledger_postings.push({id:'reverse-sale',kind:'reversal',source_id:'sale',created_at:'2026-11-17T12:00:00Z'});
 value.ledger_postings.push({id:'old',kind:'sale',amount:90000,cost:40000,units:2,item_id:'item',created_at:'2026-10-01T12:00:00Z'});
 const result=model(value),rows=result.profitActivity;
 assert.equal(rows.length,3);assert.equal(rows.reduce((sum,row)=>sum+row.amount*(row.kind==='sale'?1:-1)*row.factor,0),result.products[0].sales);
 assert.equal(rows.reduce((sum,row)=>sum+row.cost*(row.kind==='sale'?1:-1)*row.factor,0),result.products[0].cost);
});

test('loan schedules forecast only unpaid principal and interest and skip cancellations',()=>{
 const value=structuredClone(snapshot);value.cash_plans=[];value.payment_dates=[];
 value.loans=[{id:'loan',name:'Business loan',funding_posting_id:'draw'}];
 value.loan_schedule=[{id:'instalment',loan_id:'loan',due_date:'2026-11-25',principal_due:10000,interest_due:1000,cancelled:false},{id:'cancelled',loan_id:'loan',due_date:'2026-11-26',principal_due:10000,interest_due:1000,cancelled:true}];
 value.loan_entries=[{loan_id:'loan',schedule_id:'instalment',principal_delta:-5000,interest:500}];
 const result=model(value);assert.equal(result.base.payments,5500);assert.equal(result.base.events[0].source,'Loan repayment schedule');assert.equal(result.base.events[0].route,'loans/pay/instalment');
});

test('monthly inventory losses reverse as expenses without counting as product sales',()=>{
 const value=structuredClone(snapshot);value.postings.push({id:'loss',kind:'stock_loss',item_id:'item',amount:10000,cost:10000,units:1,created_at:'2026-11-15T12:00:00Z'});
 assert.equal(model(value).stockLosses,10000);value.ledger_postings=[...value.postings,{id:'reverse-loss',kind:'reversal',source_id:'loss',created_at:'2026-11-17T12:00:00Z'}];assert.equal(model(value).stockLosses,0);assert.equal(model(value).products[0].sales,40000);
});

test('expense occurrences enter the forecast once until paid or skipped',()=>{
 const value=structuredClone(snapshot);value.cash_plans=[];value.payment_dates=[];value.expense_plans=[{id:'rent',name:'Rent'}];value.expense_occurrences=[{id:'o1',plan_id:'rent',status:'pending',due_date:'2026-11-20',amount:10000},{id:'o2',plan_id:'rent',status:'paid',due_date:'2026-11-21',amount:10000},{id:'o3',plan_id:'rent',status:'skipped',due_date:'2026-11-22',amount:10000}];
 const result=model(value);assert.equal(result.base.payments,10000);assert.equal(result.base.events[0].route,'expense/pay/o1');value.expense_occurrences[0].status='paid';assert.equal(model(value).base.payments,0);
});

test('saved comparison defers a base payment without changing base data or dropping the future commitment',()=>{
 const value=structuredClone(snapshot);value.comparison_selection={mode:'saved',id:'defer'};value.scenarios=[{id:'defer',name:'Defer rent'}];value.scenario_changes=[{id:'change',scenario_id:'defer',origin:{kind:'plan',id:'rent'},original_date:'2026-11-21',original_amount:-200000,revised_date:'2026-12-20',revised_amount:-200000,stale:false}];
 const result=model(value);assert.equal(result.base.closing,-45000);assert.equal(result.scenario.closing,155000);assert.equal(result.comparison.valid,true);assert.equal(result.comparisonEvents.find(e=>e.origin?.id==='rent').date,'2026-12-20');assert.equal(value.cash_plans[0].payment_date,'2026-11-21');assert.equal(model(value,91).scenario.closing,-45000);
});
test('changed or expired comparison sources require review and fall back to the base plan',()=>{
 const value=structuredClone(snapshot);value.comparison_selection={mode:'saved',id:'saved'};value.scenarios=[{id:'saved',name:'Saved'}];value.scenario_changes=[{id:'change',scenario_id:'saved',origin:{kind:'plan',id:'rent'},original_date:'2026-11-21',original_amount:-190000,revised_date:'2026-12-20',revised_amount:-190000}];
 const result=model(value);assert.equal(result.comparison.valid,false);assert.equal(result.scenario.closing,result.base.closing);value.scenario_changes[0].original_amount=-200000;value.scenario_changes[0].revised_date='2026-11-17';assert.equal(model(value).comparison.issues[0].reason,'Revised date has passed');
});
test('reset to base excludes additional assumptions while legacy comparison retains them',()=>{
 const value=structuredClone(snapshot);value.comparison_selection={mode:'base'};assert.equal(model(value,91).scenario.closing,model(value,91).base.closing);value.comparison_selection={mode:'legacy'};assert.equal(model(value,91).scenario.closing,-115000);
 context.originA={kind:'postings',ids:['b','a']};context.originB={kind:'postings',ids:['a','b']};assert.equal(vm.runInContext('scenarioOriginKey(originA)===scenarioOriginKey(originB)',context),true);
});
