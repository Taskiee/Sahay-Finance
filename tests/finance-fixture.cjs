module.exports=function financeFixture(){
 const s={parties:[{id:'11111111-1111-4111-8111-111111111111',name:'Meera Stores',kind:'customer'},{id:'22222222-2222-4222-8222-222222222222',name:'Asha Retail',kind:'customer'},{id:'33333333-3333-4333-8333-333333333333',name:'Supplier',kind:'supplier'}],items:[{id:'oil',name:'Cooking Oil',units:5,value_paise:450000,sale_price:150000},{id:'rice',name:'Rice',units:7,value_paise:420000,sale_price:100000}],expense_categories:[{id:'rent',name:'Rent'},{id:'travel',name:'Travel'}],postings:[],ledger_postings:[],journal:[],balances:{},payment_dates:[],item_rules:[],cash_plans:[],loans:[],loan_entries:[],loan_schedule:[],bundles:[],bundle_lines:[],return_lines:[],money_accounts:[],money_entries:[],money_statements:[],cheques:[]};
 const [meera,asha,supplier]=s.parties.map(p=>p.id);
 function post(id,date,kind,fields,entries){const p={id,created_at:date+'T10:00:00+05:30',kind,units:0,amount:0,refund_amount:0,...fields};s.ledger_postings.push(p);for(const [account,value]of Object.entries(entries)){s.journal.push({posting_id:id,account,debit_minus_credit:value});s.balances[account]=(s.balances[account]||0)+value;}return p;}
 post('opening','2026-10-01','opening',{amount:1800000},{cash:1800000,equity:-1800000});
 post('purchase','2026-10-02','purchase',{party_id:supplier,item_id:'oil',amount:900000,cost:900000,units:10},{inventory:900000,payable:-900000});
 post('rice-opening','2026-10-02','stock_opening',{item_id:'rice',amount:600000,cost:600000,units:10},{inventory:600000,equity:-600000});
 post('sale-oct','2026-10-05','sale',{party_id:meera,item_id:'oil',amount:750000,cost:450000,units:5},{receivable:750000,sales:-750000,cogs:450000,inventory:-450000});
 post('receipt-oct','2026-10-10','receipt',{party_id:meera,source_id:'sale-oct',amount:500000},{cash:500000,receivable:-500000});
 post('rent-oct','2026-10-15','expense',{expense_category_id:'rent',amount:200000,voided:true},{expense:200000,cash:-200000});
 post('return-oct','2026-10-18','sale_return',{party_id:meera,item_id:'oil',source_id:'sale-oct',amount:150000,cost:90000,units:1},{sales:150000,receivable:-150000,cogs:-90000,inventory:90000});
 post('rent-nov','2026-11-01','expense',{expense_category_id:'rent',amount:300000},{expense:300000,cash:-300000});
 post('loan','2026-11-02','loan_draw',{amount:1000000},{bank:1000000,loan_liability:-1000000});
 post('repay','2026-11-04','loan_repayment',{amount:110000},{bank:-110000,loan_liability:100000,expense:10000});
 post('reverse-rent','2026-11-05','reversal',{source_id:'rent-oct',amount:200000},{expense:-200000,cash:200000});
 post('sale-nov','2026-11-06','sale',{party_id:asha,item_id:'rice',amount:400000,cost:240000,units:4},{receivable:400000,sales:-400000,cogs:240000,inventory:-240000});
 post('receipt-nov','2026-11-08','receipt',{party_id:asha,source_id:'sale-nov',amount:100000},{bank:100000,receivable:-100000});
 post('travel','2026-11-09','expense',{expense_category_id:'travel',amount:50000},{expense:50000,cash:-50000});
 post('loss','2026-11-10','stock_loss',{item_id:'oil',units:1,amount:90000,cost:90000},{expense:90000,inventory:-90000});
 post('return-nov','2026-11-12','sale_return',{party_id:asha,item_id:'rice',source_id:'sale-nov',amount:100000,cost:60000,units:1},{sales:100000,receivable:-100000,cogs:-60000,inventory:60000});
 post('transfer','2026-11-15','account_transfer',{amount:100000},{cash:-100000,bank:100000});
 post('payment','2026-11-18','payment',{party_id:supplier,source_id:'purchase',amount:200000},{bank:-200000,payable:200000});
 s.money_accounts=[{id:'44444444-4444-4444-8444-444444444444',name:'Cash',kind:'cash',is_default:true,balance:s.balances.cash},{id:'55555555-5555-4555-8555-555555555555',name:'Main bank',kind:'bank',is_default:false,balance:s.balances.bank}];s.money_entries=s.journal.filter(j=>['cash','bank'].includes(j.account)).map(j=>({posting_id:j.posting_id,account_id:s.money_accounts.find(a=>a.kind===j.account).id,amount:j.debit_minus_credit}));
 s.postings=s.ledger_postings.filter(p=>!p.voided&&p.kind!=='reversal');s.payment_dates=[{posting_id:'sale-oct',due_date:'2026-10-20'},{posting_id:'sale-nov',due_date:'2026-11-15'},{posting_id:'purchase',due_date:'2026-10-25'}];return s;
};
