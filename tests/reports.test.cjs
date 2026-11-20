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

test('balance sheet includes loan principal as a liability and interest as an expense',()=>{
 context.snapshot={parties:[],items:[],postings:[],ledger_postings:[{id:'draw',kind:'loan_draw',amount:100000,created_at:'2026-11-19T00:00:00Z'},{id:'repay',kind:'loan_repayment',amount:11000,created_at:'2026-11-19T01:00:00Z'}],journal:[
  {posting_id:'draw',account:'bank',debit_minus_credit:100000},{posting_id:'draw',account:'loan_liability',debit_minus_credit:-100000},
  {posting_id:'repay',account:'loan_liability',debit_minus_credit:10000},{posting_id:'repay',account:'expense',debit_minus_credit:1000},{posting_id:'repay',account:'bank',debit_minus_credit:-11000}],
  loans:[{id:'loan',name:'Business loan'}],loan_entries:[{posting_id:'draw',loan_id:'loan',principal_delta:100000,interest:0},{posting_id:'repay',loan_id:'loan',principal_delta:-10000,interest:1000}]};
 const sheet=vm.runInContext('liveReportData(snapshot,"Balance Sheet",{to:"2026-11-30"})',context);assert.equal(sheet.rows.find(r=>r[0]==='Loan principal')[1],'900');assert.equal(sheet.rows.find(r=>r[0]==='Total assets')[1],'890');assert.equal(sheet.rows.at(-1)[1],'890');
 const profit=vm.runInContext('liveReportData(snapshot,"Profit And Loss",{from:"2026-11-01",to:"2026-11-30"})',context);assert.equal(profit.rows.at(-1)[1],'-10');
});

test('stock summary and stock movement report include opening stock and reversed losses',()=>{
 context.postingKinds={stock_opening:'Opening stock',stock_loss:'Stock loss'};
 context.snapshot={parties:[],items:[{id:'item',name:'Oil'}],postings:[],ledger_postings:[{id:'opening',kind:'stock_opening',item_id:'item',units:10,amount:10000,cost:10000,stock_reason:'Opening count',created_at:'2026-11-10T00:00:00Z'},{id:'loss',kind:'stock_loss',item_id:'item',units:3,amount:3000,cost:3000,stock_reason:'Damaged stock',voided:true,created_at:'2026-11-11T00:00:00Z'},{id:'reverse',kind:'reversal',source_id:'loss',amount:3000,created_at:'2026-11-12T00:00:00Z'}],journal:[
 {posting_id:'opening',account:'inventory',debit_minus_credit:10000},{posting_id:'opening',account:'equity',debit_minus_credit:-10000},{posting_id:'loss',account:'expense',debit_minus_credit:3000},{posting_id:'loss',account:'inventory',debit_minus_credit:-3000},{posting_id:'reverse',account:'expense',debit_minus_credit:-3000},{posting_id:'reverse',account:'inventory',debit_minus_credit:3000}]};
 const summary=vm.runInContext('liveReportData(snapshot,"Stock summary",{to:"2026-11-30"})',context);assert.equal(summary.rows[0][1],10);assert.equal(summary.rows[0][2],'100');
 const movements=vm.runInContext('liveReportData(snapshot,"Stock Movement",{from:"2026-11-01",to:"2026-11-30"})',context);assert.equal(movements.rows[0][4],10);assert.equal(movements.rows[1][4],-3);assert.equal(movements.rows[2][4],3);
});

test('expense breakdown reconciles categories, inventory losses, loan interest and reversals',()=>{
 context.snapshot={parties:[],items:[],postings:[],expense_categories:[{id:'rent',name:'Rent'}],ledger_postings:[{id:'rent-post',kind:'expense',expense_category_id:'rent',amount:10000,created_at:'2026-11-19T00:00:00Z',voided:true},{id:'rent-reverse',kind:'reversal',source_id:'rent-post',amount:10000,created_at:'2026-11-20T00:00:00Z'},{id:'stock',kind:'stock_loss',amount:2000,created_at:'2026-11-19T00:00:00Z'},{id:'loan',kind:'loan_repayment',amount:7000,created_at:'2026-11-19T00:00:00Z'}],journal:[{posting_id:'rent-post',account:'expense',debit_minus_credit:10000},{posting_id:'rent-reverse',account:'expense',debit_minus_credit:-10000},{posting_id:'stock',account:'expense',debit_minus_credit:2000},{posting_id:'loan',account:'expense',debit_minus_credit:1000}]};
 const r=vm.runInContext('liveReportData(snapshot,"Expense Breakdown",{from:"2026-11-01",to:"2026-11-30"})',context);assert.equal(r.rows.find(row=>row[0]==='Rent')[1],'0');assert.equal(r.rows.find(row=>row[0]==='Inventory losses')[1],'20');assert.equal(r.rows.find(row=>row[0]==='Loan interest')[1],'10');assert.equal(r.rows.reduce((sum,row)=>sum+Number(row[1]),0),30);
});

test('correction history includes old/new issued dates alongside reversals and obeys the period filter',()=>{
 context.snapshot={postings:[],ledger_postings:[],journal:[],parties:[],corrections:[{id:'reversal-1',source_id:'original-1',created_at:'2026-11-10T00:00:00Z',reason:'Wrong amount'}],due_date_corrections:[{id:'date-1',document_id:'original-2',created_at:'2026-11-15T00:00:00Z',old_due:'2026-11-16',new_due:'2026-11-25',reason:'Agreed extension'},{id:'date-old',document_id:'original-3',created_at:'2026-10-01T00:00:00Z',old_due:null,new_due:'2026-10-10',reason:'Missing terms'}]};
 const result=vm.runInContext('liveReportData(snapshot,"Correction History",{from:"2026-11-01",to:"2026-11-20"})',context);assert.equal(result.rows.length,2);assert.match(result.rows[1][3],/2026-11-16.*2026-11-25.*Agreed extension/);
});
