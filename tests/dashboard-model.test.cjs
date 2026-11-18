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
