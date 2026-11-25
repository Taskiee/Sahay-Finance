const liveReportNames=["All Transactions","Sale","Purchase","Day book","Party Statement","Profit And Loss","Trial Balance Report","Balance Sheet","Cash flow","Bank Statement","Expense","Stock summary","Correction History","Returns & Refunds","Loan Statement","Stock Movement","Sales Order Status","Purchase Order Status","Customer Ageing","Supplier Ageing","Expense Breakdown"];
const liveReportFilters={from:"",to:"",party:"",status:""};
function liveReportData(snapshot,name,filters=liveReportFilters){
 if(typeof operationalReportNames!=='undefined'&&operationalReportNames.includes(name))return businessReportData(snapshot,name,filters);
 const end=filters.to||"9999-12-31",start=filters.from||"0001-01-01";
 const dated=row=>businessDate(new Date(row.created_at));
 const ledger=snapshot.ledger_postings||snapshot.postings;
 const effective=row=>row.kind==="reversal"?ledger.find(source=>source.id===row.source_id):row;
 const through=ledger.filter(row=>dated(row)<=end);
 const period=through.filter(row=>dated(row)>=start&&(!filters.party||effective(row)?.party_id===filters.party));
 const ids=new Set(through.map(row=>row.id));
 const balances={};
 for(const line of snapshot.journal)if(ids.has(line.posting_id))balances[line.account]=(balances[line.account]||0)+Number(line.debit_minus_credit);
 const nameOf=id=>snapshot.parties.find(party=>party.id===id)?.name||"—";
 const journalFor=posting=>snapshot.journal.filter(line=>line.posting_id===posting.id);
 const cash=booksMoney;
 const history=rows=>({columns:["Reference","Type","Date","Party","Document amount","Status"],rows:rows.map(row=>[row.id.slice(0,8),postingKinds[row.kind]||"Reversal",dated(row),nameOf(effective(row)?.party_id),cash(row.amount),row.voided?"Reversed":"Posted"]),sources:rows.filter(row=>!row.voided&&row.kind!=="reversal")});
 if(name==='Loan Statement')return {columns:['Loan','Reference','Date','Principal change','Interest expense'],rows:(snapshot.loan_entries||[]).filter(e=>period.some(p=>p.id===e.posting_id)).map(e=>{
  const p=ledger.find(p=>p.id===e.posting_id);return [snapshot.loans.find(l=>l.id===e.loan_id)?.name||'—',e.posting_id.slice(0,8),dated(p),cash(e.principal_delta),cash(e.interest)];})};
 if(name==='Returns & Refunds'){
  const rows=period.filter(row=>['sale_return','purchase_return'].includes(effective(row)?.kind));
  return {columns:['Reference','Original document','Date','Party','Return value','Credit against dues','Refund','Account','Status'],rows:rows.map(row=>{
   const source=effective(row),factor=row.kind==='reversal'?-1:1;
   return [row.id.slice(0,8),source.source_id?.slice(0,8)||'—',dated(row),nameOf(source.party_id),cash(source.amount*factor),cash((source.amount-Number(source.refund_amount||0))*factor),cash(Number(source.refund_amount||0)*factor),source.refund_account||'—',row.kind==='reversal'?'Reversal':row.voided?'Reversed':'Posted'];
  }),sources:rows.filter(row=>!row.voided&&row.kind!=='reversal')};
 }
 if(name==="Correction History")return {columns:["Correction","Original","Date","Reason / date change"],rows:[...(snapshot.corrections||[]).map(row=>({...row,detail:row.reason})),...(snapshot.due_date_corrections||[]).map(row=>({...row,source_id:row.document_id,detail:'Issued due: '+(row.old_due||'Not set')+' → '+row.new_due+' · '+row.reason}))].filter(row=>dated(row)>=start&&dated(row)<=end).map(row=>[row.id.slice(0,8),row.source_id.slice(0,8),dated(row),row.detail])};
 if(name==="Sale")return history(period.filter(row=>["sale","sale_return"].includes(effective(row)?.kind)));
 if(name==="Purchase")return history(period.filter(row=>["purchase","purchase_return"].includes(effective(row)?.kind)));
 if(name==='Expense Breakdown'){
  const groups=new Map();for(const row of period){const source=effective(row);const amount=journalFor(row).filter(j=>j.account==='expense').reduce((sum,j)=>sum+j.debit_minus_credit,0);if(!amount)continue;
   const category=source?.kind==='expense'?(snapshot.expense_categories?.find(c=>c.id===source.expense_category_id)?.name||'Uncategorised'):source?.kind==='stock_loss'?'Inventory losses':source?.kind==='loan_repayment'?'Loan interest':'Other expenses';groups.set(category,(groups.get(category)||0)+amount);
  }return {columns:['Category','Expense amount'],rows:[...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([name,amount])=>[name,cash(amount)]),sources:period.filter(row=>journalFor(row).some(j=>j.account==='expense')&&!row.voided&&row.kind!=='reversal')};
 }
 if(name==="Expense")return history(period.filter(row=>effective(row)?.kind==="expense"));
 if(name==="Party Statement")return {columns:["Party","Type","Outstanding as of "+end],rows:snapshot.parties.filter(party=>!filters.party||party.id===filters.party).map(party=>[
  party.name,party.kind,cash(through.filter(row=>effective(row)?.party_id===party.id).reduce((sum,row)=>sum+journalFor(row).filter(line=>line.account===(party.kind==="customer"?"receivable":"payable")).reduce((total,line)=>total+Number(line.debit_minus_credit)*(party.kind==="customer"?1:-1),0),0)),
 ])};
 if(name==="Profit And Loss"){
  const values={};
  const periodIds=new Set(period.map(row=>row.id));
  for(const line of snapshot.journal)if(periodIds.has(line.posting_id))values[line.account]=(values[line.account]||0)+Number(line.debit_minus_credit);
  const sales=-(values.sales||0),cost=values.cogs||0,expenses=values.expense||0;
  return {columns:["Measure","Amount"],rows:[["Net sales",sales],["Cost of goods sold",cost],["Gross profit",sales-cost],["Expenses",expenses],["Net profit",sales-cost-expenses]].map(([label,value])=>[label,cash(value)])};
 }
 if(name==="Trial Balance Report")return {columns:["Account","Debit","Credit"],rows:[...Object.entries(balances).map(([account,total])=>[account,cash(Math.max(total,0)),cash(Math.max(-total,0))]),
  ["Total",cash(Object.values(balances).reduce((sum,value)=>sum+Math.max(value,0),0)),cash(Object.values(balances).reduce((sum,value)=>sum+Math.max(-value,0),0))]]};
 if(name==="Balance Sheet"){
  const assets=(balances.cash||0)+(balances.bank||0)+(balances.receivable||0)+(balances.inventory||0);
  const profit=-(balances.sales||0)-(balances.cogs||0)-(balances.expense||0);
  const liabilities=-(balances.payable||0)-(balances.loan_liability||0),equity=-(balances.equity||0);
  return {columns:["Measure","Amount"],rows:[["Cash",balances.cash||0],["Bank",balances.bank||0],["Receivables",balances.receivable||0],["Inventory",balances.inventory||0],
    ["Total assets",assets],["Payables",-(balances.payable||0)],["Loan principal",-(balances.loan_liability||0)],["Opening equity",equity],["Retained profit",profit],["Liabilities + equity + profit",liabilities+equity+profit]].map(([label,value])=>[label,cash(value)])};
 }
 if(name==='Stock Movement'){
  const rows=period.filter(row=>effective(row)?.item_id);
  return {columns:['Date','Reference','Item','Activity','Quantity change','Value change','Reason','Status'],rows:rows.map(row=>{const source=effective(row),factor=row.kind==='reversal'?-1:1;return [dated(row),row.id.slice(0,8),snapshot.items.find(i=>i.id===source.item_id)?.name||'—',postingKinds[source.kind],source.units*(['purchase','sale_return','stock_opening'].includes(source.kind)?1:-1)*factor,cash(journalFor(row).filter(j=>j.account==='inventory').reduce((sum,j)=>sum+j.debit_minus_credit,0)),source.stock_reason||'',row.kind==='reversal'?'Reversal':row.voided?'Reversed':'Posted'];}),sources:rows.filter(row=>!row.voided&&row.kind!=='reversal')};
 }
 if(name==="Stock summary")return {columns:["Item","Quantity as of "+end,"Carrying value"],rows:snapshot.items.map(item=>{
  const activity=through.filter(row=>effective(row)?.item_id===item.id);
  const units=activity.reduce((sum,row)=>{const source=effective(row);return sum+(["purchase","sale_return","stock_opening"].includes(source.kind)?Number(source.units):-Number(source.units))*(row.kind==="reversal"?-1:1);},0);
  const value=activity.reduce((sum,row)=>sum+journalFor(row).filter(line=>line.account==="inventory").reduce((total,line)=>total+Number(line.debit_minus_credit),0),0);
  return [item.name,units,cash(value)];
 })};
 if(name==="Day book"||name==="Cash flow"||name==="Bank Statement"){
  const rows=period.filter(row=>journalFor(row).some(line=>name==="Bank Statement"?line.account==="bank":["cash","bank"].includes(line.account)));
  return {columns:["Reference","Activity","Date","Cash movement","Bank movement"],rows:rows.map(row=>{
   const lines=journalFor(row),value=account=>lines.filter(line=>line.account===account).reduce((sum,line)=>sum+Number(line.debit_minus_credit),0);
   return [row.id.slice(0,8),postingKinds[row.kind]||"Reversal",dated(row),cash(value("cash")),cash(value("bank"))];
  }),sources:rows};
 }
 return history(period);
}
async function renderLiveReports(requested){
 const name=liveReportNames.includes(requested)?requested:"All Transactions";
 const entity=liveWorkspace,hash=location.hash;
 workspace.innerHTML='<div class="panel">Loading report…</div>';
 const {data:snapshot,error}=await liveAuth.client.rpc("sahay_finance_snapshot",{p_entity:entity.id});
 if(location.hash!==hash||liveWorkspace?.id!==entity.id)return;
 if(error){workspace.innerHTML='<div class="panel">Reports are unavailable. Apply Query 9, then reload.</div>';return;}
 liveBooks=snapshot;
 const operational=operationalReportNames.includes(name),ageing=name.endsWith('Ageing'),expenseBreakdown=name==='Expense Breakdown';
 if(expenseBreakdown)liveReportFilters.party='';
 const statuses=ageing?['All outstanding','Overdue','Not yet due','Missing due date']:['All','Pending','Partially completed','Completed',...(name==='Sales Order Status'?['Awaiting challan invoice']:[])];
 if(operational&&!statuses.includes(liveReportFilters.status))liveReportFilters.status=statuses[0];
 const partyKind=name==='Customer Ageing'||name==='Sales Order Status'?'customer':name==='Supplier Ageing'||name==='Purchase Order Status'?'supplier':null;
 const parties=snapshot.parties.filter(p=>!partyKind||p.kind===partyKind);
 if(!parties.some(p=>p.id===liveReportFilters.party))liveReportFilters.party='';
 workspace.innerHTML='<div class="report-layout"><nav class="catalogue" aria-label="Reports">'+liveReportNames.map(label=>'<a href="'+reportLink(label)+'" '+(label===name?'aria-current="page"':"")+'>'+label+'</a>').join("")+
  '</nav><div><div class="panel title"><h1>'+escape(name)+'</h1><button id="live-report-export">Export CSV</button></div>'+
  '<div class="panel filters">'+(ageing?'':'<label>From<input id="report-from" type="date" value="'+liveReportFilters.from+'"></label>')+'<label>'+(ageing?'As of':'Through')+'<input id="report-to" type="date" value="'+(liveReportFilters.to||(ageing?businessDate():''))+'"></label>'+
  (expenseBreakdown?'':selectField("Party","report-party",[["","All parties"],...parties.map(party=>[party.id,party.name])],liveReportFilters.party))+(operational?selectField('Status','business-report-status',statuses.map(s=>[s,s]),liveReportFilters.status):'')+'</div>'+
  '<div id="business-report-summary"></div><div class="panel" id="live-report-data"></div><p class="muted">'+(operational?'Order status shows current conversion progress. Ageing uses the selected as-of date and saved due dates.':'Balance Sheet, Trial Balance, Party Statement and Stock Summary show balances through the end date. Other reports use the selected date range.')+'</p></div></div>';
 let report;
 const draw=()=>{
  workspace.querySelector('#business-report-summary').innerHTML='';
  if(operational&&!snapshot.operational_reports){report=null;workspace.querySelector('#live-report-data').textContent='Apply Query 17 to enable order status and ageing reports.';return;}
  if(!ageing&&liveReportFilters.from&&liveReportFilters.to&&liveReportFilters.from>liveReportFilters.to){report=null;workspace.querySelector("#live-report-data").textContent="The start date must be on or before the end date.";return;}
  report=liveReportData(snapshot,name);
  workspace.querySelector("#live-report-data").innerHTML=report.rowLinks?dashboardTable(report.columns.map(escape),report.rows.map((row,i)=>row.map((cell,col)=>col===0?buttonLink(report.rowLinks[i],String(cell)):escape(cell)))):table(report.columns,report.rows);
  if(expenseBreakdown)workspace.querySelector('#live-report-data').insertAdjacentHTML('afterbegin','<p class="report-range-note">'+(!liveReportFilters.from&&!liveReportFilters.to?'Showing all recorded dates.':!liveReportFilters.from?'Showing records through '+escape(liveReportFilters.to)+'.':!liveReportFilters.to?'Showing records from '+escape(liveReportFilters.from)+' onward.':'Showing '+escape(liveReportFilters.from)+' through '+escape(liveReportFilters.to)+'.')+'</p>');
  if(operational){const m=report.metrics;
   workspace.querySelector('#business-report-summary').innerHTML=ageing?dashboardCards([['All outstanding',booksMoney(m.total)],['Overdue',booksMoney(m.overdue)],['Missing due date',booksMoney(m.missing)],['Ledger control',booksMoney(m.ledger)]])+'<div class="panel '+(m.matched?'':'forecast-alert')+'">'+(m.matched?'Document balances match the ledger.':'Document balances differ from the ledger. Review the source entries.')+' Displayed rows total '+booksMoney(m.shown)+'.</div>':dashboardCards([['Orders in date range',m.orders],['Unallocated units',m.remaining],['Unallocated value',booksMoney(m.value)],['Challan units to invoice',m.awaitingInvoice]]);
   workspace.querySelector('#business-report-summary').innerHTML+='<div class="panel muted">'+escape(report.note)+'</div>';
  }
  if(report.sources?.length)workspace.querySelector("#live-report-data").innerHTML+='<details><summary>Open source records</summary>'+
   report.sources.map(row=>{
    if(['stock_opening','stock_loss'].includes(row.kind))return '<p>'+buttonLink('items/stock-view/'+row.id,row.id.slice(0,8)+' - '+postingKinds[row.kind])+'</p>';
    const route=Object.keys(liveDocumentRoutes).find(route=>liveDocumentRoutes[route].kind===row.kind);
    return route?'<p>'+buttonLink(route+"/view/"+row.id,row.id.slice(0,8)+" · "+postingKinds[row.kind])+'</p>':"";
   }).join("")+'</details>';
 };
 draw();
 for(const [selector,key]of [["#report-from","from"],["#report-to","to"],['[name="report-party"]',"party"]])workspace.querySelector(selector)?.addEventListener("change",event=>{liveReportFilters[key]=event.target.value;draw();});
 workspace.querySelector('[name="business-report-status"]')?.addEventListener('change',event=>{liveReportFilters.status=event.target.value;draw();});
 workspace.querySelector("#live-report-export").addEventListener("click",()=>{if(report){const context=operational?[[name],ageing?['As of',liveReportFilters.to||businessDate()]:['Order document dates',liveReportFilters.from||'All',liveReportFilters.to||'All'],['Party',parties.find(p=>p.id===liveReportFilters.party)?.name||'All parties'],['Status',liveReportFilters.status],['Note',report.note],[]]:[];exportRows("sahay-"+name.toLowerCase().replaceAll(" ","-")+".csv",[...context,report.columns,...report.rows]);}});
}
