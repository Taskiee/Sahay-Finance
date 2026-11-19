const operationalReportNames=['Sales Order Status','Purchase Order Status','Customer Ageing','Supplier Ageing'];
function businessReportData(snapshot,name,filters={}){
 const ageing=name.endsWith('Ageing'),partyKind=name==='Customer Ageing'?'customer':'supplier';
 const cash=booksMoney,nameOf=id=>snapshot.parties.find(p=>p.id===id)?.name||'Unknown party';
 if(ageing){
  const asOf=filters.to||businessDate(),ledger=snapshot.ledger_postings||snapshot.postings;
  const date=p=>businessDate(new Date(p.created_at));
  const through=ledger.filter(p=>date(p)<=asOf),reversed=new Set(through.filter(p=>p.kind==='reversal').map(p=>p.source_id));
  const active=p=>p.kind!=='reversal'&&!reversed.has(p.id),kind=partyKind==='customer'?'sale':'purchase';
  const originals=through.filter(p=>p.kind===kind&&active(p)&&(!filters.party||p.party_id===filters.party));
  const documents=new Map(),bucketNames=['Not yet due','1–7 days','8–30 days','31–60 days','61–90 days','Over 90 days','Missing due date'];
  for(const original of originals){
   const allocated=through.filter(p=>p.source_id===original.id&&active(p)).reduce((sum,p)=>sum+p.amount-Number(p.refund_amount||0),0);
   const open=original.amount-allocated;if(open<=0)continue;
   const linked=snapshot.bundle_lines?.find(l=>l.posting_id===original.id),bundle=linked&&snapshot.bundles?.find(b=>b.id===linked.bundle_id&&b.kind===kind);
   const id=bundle?.id||original.id,due=snapshot.payment_dates.find(d=>d.posting_id===original.id)?.due_date||'';
   const days=due?Math.round((Date.parse(asOf+'T00:00:00Z')-Date.parse(due+'T00:00:00Z'))/86400000):null;
   const bucket=days===null?6:days<=0?0:days<=7?1:days<=30?2:days<=60?3:days<=90?4:5;
   if(!documents.has(id))documents.set(id,{id,party_id:original.party_id,buckets:Array(7).fill(0),parts:[],open:0});
   const doc=documents.get(id);doc.open+=open;doc.buckets[bucket]+=open;doc.parts.push({id:original.id,due,open,bucket});
  }
  const all=[...documents.values()];let ledgerBalance=0;
  const postingIds=new Set(through.filter(p=>!filters.party||(p.kind==='reversal'?ledger.find(o=>o.id===p.source_id)?.party_id:p.party_id)===filters.party).map(p=>p.id));
  for(const entry of snapshot.journal)if(postingIds.has(entry.posting_id)&&entry.account===(partyKind==='customer'?'receivable':'payable'))ledgerBalance+=entry.debit_minus_credit*(partyKind==='customer'?1:-1);
  const total=all.reduce((s,d)=>s+d.open,0),overdue=all.reduce((s,d)=>s+d.buckets.slice(1,6).reduce((a,b)=>a+b,0),0),missing=all.reduce((s,d)=>s+d.buckets[6],0);
  const status=filters.status||'All outstanding',matches=d=>status==='Overdue'?d.buckets.slice(1,6).some(n=>n>0):status==='Not yet due'?d.buckets[0]>0:status==='Missing due date'?d.buckets[6]>0:true;
  const rows=all.filter(matches).sort((a,b)=>nameOf(a.party_id).localeCompare(nameOf(b.party_id))||a.id.localeCompare(b.id));
  return {columns:['Document','Party','Due date','Outstanding',...bucketNames],rows:rows.map(d=>{
   const dates=new Set(d.parts.map(p=>p.due));return [d.id.slice(0,8),nameOf(d.party_id),dates.size>1?'Multiple due dates':d.parts[0].due||'Unspecified',cash(d.open),...d.buckets.map(cash)];
  }),rowLinks:rows.map(d=>(kind==='sale'?'invoice':'bill')+'/view/'+d.id),metrics:{total,overdue,missing,ledger:ledgerBalance,matched:total===ledgerBalance,shown:rows.reduce((sum,d)=>sum+d.open,0)},
  note:'Balances use posted activity through '+asOf+' and currently saved due dates. Status filters include a whole document when any open line matches; each bucket contains only its matching amount. Expected collection dates do not change overdue ageing.'};
 }
 const kind=name==='Sales Order Status'?'sale-order':'purchase-order',start=filters.from||'0001-01-01',end=filters.to||'9999-12-31';
 const all=snapshot.documents.filter(d=>d.kind===kind&&d.document_date>=start&&d.document_date<=end&&(!filters.party||d.party_id===filters.party)).map(doc=>{
  const lines=snapshot.trade_lines.filter(l=>l.document_id===doc.id),legacy=Boolean(doc.converted_posting_id||doc.converted_document_id);
  let ordered=0,converted=0,remaining=0,value=0;
  for(const line of lines){const used=legacy?line.units:snapshot.allocations.filter(a=>a.document_id===doc.id&&a.position===line.position).reduce((sum,a)=>sum+a.units,0);ordered+=line.units;converted+=used;remaining+=line.units-used;value+=(line.units-used)*line.unit_price;}
  const conversions=snapshot.fulfilments.filter(f=>f.document_id===doc.id);
  const direct=legacy?ordered:conversions.filter(f=>f.target_bundle_id).reduce((sum,f)=>sum+snapshot.allocations.filter(a=>a.fulfilment_id===f.id).reduce((s,a)=>s+a.units,0),0);
  const challans=conversions.filter(f=>snapshot.documents.find(d=>d.id===f.target_document_id)?.kind==='challan');
  const sent=challans.reduce((sum,f)=>sum+snapshot.allocations.filter(a=>a.fulfilment_id===f.id).reduce((s,a)=>s+a.units,0),0);
  const challanInvoiced=challans.reduce((sum,f)=>sum+snapshot.allocations.filter(a=>a.document_id===f.target_document_id).reduce((s,a)=>s+a.units,0),0);
  return {doc,ordered,converted,remaining,value,invoiced:direct+challanInvoiced,sent,awaitingInvoice:sent-challanInvoiced,status:converted===0?'Pending':remaining===0?'Completed':'Partially completed'};
 });
 const rows=all.filter(r=>!filters.status||filters.status==='All'||filters.status==='Awaiting challan invoice'&&r.awaitingInvoice>0||r.status===filters.status);
 const sales=kind==='sale-order';
 return {columns:['Order','Party','Document date','Ordered units',sales?'Invoiced units':'Received / billed units',...(sales?['Sent to challans','Challan units to invoice']:[]),'Unallocated units','Unallocated value','Status'],
 rows:rows.map(r=>[r.doc.id.slice(0,8),nameOf(r.doc.party_id),r.doc.document_date,r.ordered,r.invoiced,...(sales?[r.sent,r.awaitingInvoice]:[]),r.remaining,cash(r.value),r.status]),rowLinks:rows.map(r=>kind+'/view/'+r.doc.id),
 metrics:{orders:all.length,remaining:all.reduce((s,r)=>s+r.remaining,0),value:all.reduce((s,r)=>s+r.value,0),awaitingInvoice:all.reduce((s,r)=>s+r.awaitingInvoice,0)},
 note:sales?'Current conversion history for orders dated within the selected range. Quantities sent to challans count as allocated; open those challans to invoice them. Returns and reversals retain conversion history. Unallocated value covers order quantities still available to convert.':'Current conversion history for orders dated within the selected range. Receipt of quantities is recorded when purchase bills are posted. Returns and reversals retain conversion history. Unallocated value covers order quantities still available to convert.'};
}
