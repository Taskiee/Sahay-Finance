const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const context=vm.createContext({});for(const file of ['live-documents.js','return-documents.js','dashboard-model.js'])vm.runInContext(fs.readFileSync(__dirname+'/../'+file,'utf8'),context);
function evaluate(snapshot,expression){context.snapshot=structuredClone(snapshot);return vm.runInContext(expression,context);}
const snapshot={parties:[{id:'c',name:'Customer'}],items:[{id:'item',name:'Item',units:8,value_paise:8000}],balances:{cash:10000},payment_dates:[],cash_plans:[],item_rules:[],
 postings:[{id:'sale',kind:'sale',party_id:'c',item_id:'item',units:10,amount:10000,cost:5000,created_at:'2026-11-19T00:00:00Z'},{id:'paid',kind:'receipt',source_id:'sale',amount:4000},{id:'returned',kind:'sale_return',source_id:'sale',party_id:'c',item_id:'item',units:8,amount:8000,cost:4000,refund_amount:2000,created_at:'2026-11-19T00:00:00Z'}]};
test('return value and refund do not create negative dues or duplicate forecast receipts',()=>{
 assert.equal(evaluate(snapshot,'liveDocumentRemaining(snapshot.postings[0],snapshot.postings)'),0);
 assert.equal(evaluate(snapshot,'liveReturnableUnits(snapshot.postings[0],snapshot.postings)'),2);
 const preview=evaluate(snapshot,'liveReturnPreview(snapshot.postings[0],2,snapshot)');assert.equal(preview.amount,2000);assert.equal(preview.credit,0);assert.equal(preview.refund,2000);
 const model=evaluate(snapshot,'liveDashboardModel(snapshot,"2026-11-19")');assert.equal(model.documents.length,0);assert.equal(model.base.receipts,0);assert.equal(model.products[0].sales,2000);assert.equal(model.products[0].cost,1000);
});
test('reversed returns free quantity but never consume outstanding dues',()=>{
 const value=structuredClone(snapshot);value.postings[2].voided=true;
 assert.equal(evaluate(value,'liveDocumentRemaining(snapshot.postings[0],snapshot.postings)'),6000);
 assert.equal(evaluate(value,'liveReturnableUnits(snapshot.postings[0],snapshot.postings)'),10);
 const preview=evaluate(value,'liveReturnPreview(snapshot.postings[0],8,snapshot)');assert.equal(preview.credit,6000);assert.equal(preview.refund,2000);
});
test('fully paid multi-item sources stay selectable until all units are returned',()=>{
 const value=structuredClone(snapshot);value.bundles=[{id:'invoice',kind:'sale'}];value.bundle_lines=[{posting_id:'sale',bundle_id:'invoice'}];
 const sources=evaluate(value,'liveReturnSources(snapshot,"sale_return")');assert.equal(sources.length,1);assert.equal(sources[0].id,'invoice');
 value.postings.push({kind:'sale_return',source_id:'sale',units:2,amount:2000,refund_amount:2000});assert.equal(evaluate(value,'liveReturnSources(snapshot,"sale_return").length'),0);
});
