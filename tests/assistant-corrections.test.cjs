const test=require('node:test'),assert=require('node:assert/strict');
const {interpretAssistant,normalizeTask,assistantMessages,assistantTool}=require('../assistant-core.cjs');
const {correctionSources}=require('../assistant-corrections.cjs');
const today='2026-11-20',snapshot={parties:[{id:'customer',kind:'customer',name:'Customer'},{id:'supplier',kind:'supplier',name:'Supplier'}],items:[{id:'oil',name:'Oil',units:3,value_paise:18000,sale_price:10000}],money_accounts:[{id:'cash',name:'Cash',kind:'cash',balance:10000},{id:'bank',name:'Main bank',kind:'bank',balance:100000}],expense_categories:[{id:'rent',name:'Rent'}],postings:[{id:'aaaaaaaa-sale',kind:'sale',item_id:'oil',party_id:'customer',units:2,amount:20000,cost:12000},{id:'bbbbbbbb-receipt',kind:'receipt',source_id:'aaaaaaaa-sale',amount:5000},{id:'cccccccc-expense',kind:'expense',amount:1000}],bundles:[{id:'dddddddd-bundle',kind:'sale',party_id:'customer'}],bundle_lines:[{bundle_id:'dddddddd-bundle',posting_id:'aaaaaaaa-sale'}],money_entries:[{posting_id:'bbbbbbbb-receipt',account_id:'cash',amount:5000}]};
const read=args=>interpretAssistant(args,snapshot,today);
test('corrections need explicit source and reason, bundled lines cannot be selected alone',()=>{
 assert.deepEqual(correctionSources(snapshot).map(d=>d.id),['dddddddd-bundle','bbbbbbbb-receipt','cccccccc-expense']);
 assert.ok(!read({action:'reverse_entry',document_reference:'aaaaaaaa-sale',reason:'Wrong entry'}).proposal);
 assert.ok(!read({action:'reverse_entry',document_reference:'dddddddd',reason:'x'}).proposal);
 const p=read({action:'reverse_entry',document_reference:'dddddddd',reason:'Wrong quantity'}).proposal;assert.equal(p.document_id,'dddddddd-bundle');assert.equal(p.bundled,true);assert.equal(p.date,today);
 assert.ok(!read({action:'reverse_entry',reason:'Wrong entry'}).proposal);
});
test('issued date uses real dates including historical corrections and never aliases expected date',()=>{
 const args={action:'issued_due_date',document_reference:'dddddddd',reason:'Agreed terms'};
 assert.ok(!read({...args,due_date:'2026-02-30'}).proposal);assert.ok(!read({...args,expected_date:'2026-12-01'}).proposal);
 assert.equal(read({...args,due_date:'2026-11-01'}).proposal.due_date,'2026-11-01');
 assert.ok(!read({...args,document_reference:'cccccccc',due_date:'2026-12-01'}).proposal);
});
test('combined task stages every step, projects funds/stock and preserves actual snapshot',()=>{
 const before=JSON.stringify(snapshot),expense={action:'expense',amount_inr:'90',account_name:'Cash',category_name:'Rent'};
 const r=read({action:'workflow',steps:[{action:'transfer',account_name:'Main bank',to_account_name:'Cash',amount_inr:'100'},expense,expense]});assert.equal(r.proposal.steps.length,3);assert.equal(new Set(r.proposal.steps.map(p=>p.request_id)).size,3);assert.equal(JSON.stringify(snapshot),before);
 const over=read({action:'workflow',steps:[expense,expense]});assert.ok(!over.proposal);assert.match(over.text,/Step 2/);
 const trade=read({action:'workflow',steps:[{action:'purchase',party_name:'Supplier',payment_terms:'credit',due_date:'2026-12-01',lines:[{item_name:'Oil',units:5,price_inr:'60'}]},{action:'sale',party_name:'Customer',payment_terms:'credit',due_date:'2026-12-01',lines:[{item_name:'Oil',units:6}]}]});assert.equal(trade.proposal.steps[1].data.lines[0].units,6);
});
test('dependent reverse/rebook is prepared without falsely erasing a still-linked payment',()=>{
 const r=read({action:'workflow',steps:[{action:'reverse_entry',document_reference:'bbbbbbbb',reason:'Wrong collection'},{action:'reverse_entry',document_reference:'dddddddd',reason:'Wrong quantity'},{action:'sale',party_name:'Customer',payment_terms:'credit',due_date:'2026-12-01',lines:[{item_name:'Oil',units:5}]}]});assert.equal(r.proposal.steps.length,3);assert.equal(r.proposal.steps[2].data.kind,'sale');
});
test('unsupported/nested/oversized/missing steps never produce a partial proposal; context is bounded',()=>{
 for(const steps of [[],[{}],Array.from({length:6},()=>({action:'expense'})),[{action:'workflow'},{action:'expense'}],[{action:'create_party'},{action:'expense'}],[{action:'expense',amount_inr:'1',account_name:'Cash',category_name:'Rent'},{action:'sale'}]])assert.ok(!read({action:'workflow',steps}).proposal);
 assert.equal(normalizeTask({action:'workflow',steps:[{action:'workflow',steps:[{action:'expense'}]},{action:'expense'}]}).steps[0].steps,undefined);
 const m=assistantMessages({question:'Correct invoice dddddddd then record replacement',history:[]},snapshot,today);assert.match(m[0].content,/dddddddd-bundle/);assert.ok(Buffer.byteLength(JSON.stringify({messages:m,tools:[assistantTool]}))<=10000);
});

test('correction instructions reach the entry flow rather than financial read routing',()=>{const {classifySahayFinance}=require('../finance-analysis.js');for(const q of ['Reverse expense cccccccc because wrong account','Change supplier bill issued due date to 2026-12-01','Correct customer sale quantity'])assert.equal(classifySahayFinance(q,today),null);});
