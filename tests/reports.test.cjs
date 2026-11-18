const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const context=vm.createContext({Intl,Date});
vm.runInContext('const booksMoney=value=>String(Number(value||0)/100);',context);
for(const name of ["live-documents.js","dashboard-model.js","live-reports.js","live-administration.js"])vm.runInContext(fs.readFileSync(__dirname+"/../"+name,"utf8"),context);
test("historical P&L includes a later reversal in the correct period",()=>{
 context.snapshot={items:[{id:"item",name:"Oil",units:10,value_paise:100000}],parties:[{id:"customer",name:"Customer",kind:"customer"}],postings:[],balances:{},ledger_postings:[
  {id:"sale",kind:"sale",voided:true,created_at:"2026-10-15T12:00:00Z",party_id:"customer",item_id:"item",units:2,amount:40000,cost:20000},
  {id:"reverse",kind:"reversal",source_id:"sale",created_at:"2026-11-15T12:00:00Z",amount:40000},
 ],journal:[
  {posting_id:"sale",account:"receivable",debit_minus_credit:40000},{posting_id:"sale",account:"sales",debit_minus_credit:-40000},
  {posting_id:"sale",account:"cogs",debit_minus_credit:20000},{posting_id:"sale",account:"inventory",debit_minus_credit:-20000},
  {posting_id:"reverse",account:"receivable",debit_minus_credit:-40000},{posting_id:"reverse",account:"sales",debit_minus_credit:40000},
  {posting_id:"reverse",account:"cogs",debit_minus_credit:-20000},{posting_id:"reverse",account:"inventory",debit_minus_credit:20000},
 ],payment_dates:[],item_rules:[],cash_plans:[]};
 const october=vm.runInContext('liveReportData(snapshot,"Profit And Loss",{from:"2026-10-01",to:"2026-10-31"})',context);
 const november=vm.runInContext('liveReportData(snapshot,"Profit And Loss",{from:"2026-11-01",to:"2026-11-30"})',context);
 assert.equal(october.rows.at(-1)[1],"200");
 assert.equal(november.rows.at(-1)[1],"-200");
 const model=vm.runInContext('liveDashboardModel(snapshot,"2026-11-18")',context);
 assert.equal(model.products[0].sales,-40000);
 assert.equal(model.products[0].cost,-20000);
});
test("CSV handles embedded commas, quotes and multiline names",()=>{
 const rows=vm.runInContext('parseSahayCsv(\'name,type\\r\\n"Rice, ""Premium""",item\\r\\n"Two\\nLines",customer\')',context);
 assert.equal(rows[1][0],'Rice, "Premium"');
 assert.equal(rows[2][0],"Two\nLines");
 assert.throws(()=>vm.runInContext('parseSahayCsv(\'"unclosed\')',context),/closing quote/);
});

test('refund report separates full return value from credit and money, including reversals',()=>{
 context.snapshot={parties:[{id:'customer',name:'Customer',kind:'customer'}],items:[],postings:[],journal:[],ledger_postings:[
  {id:'return',kind:'sale_return',source_id:'invoice',party_id:'customer',amount:8000,refund_amount:2000,refund_account:'cash',voided:true,created_at:'2026-11-10T12:00:00Z'},
  {id:'reversed',kind:'reversal',source_id:'return',amount:8000,created_at:'2026-11-11T12:00:00Z'},
 ]};
 const report=vm.runInContext('liveReportData(snapshot,"Returns & Refunds",{from:"2026-11-01",to:"2026-11-30"})',context);
 assert.equal(report.rows[0][4],'80');assert.equal(report.rows[0][5],'60');assert.equal(report.rows[0][6],'20');assert.equal(report.rows[0][7],'cash');
 assert.equal(report.rows[1][4],'-80');assert.equal(report.rows[1][5],'-60');assert.equal(report.rows[1][6],'-20');
});
