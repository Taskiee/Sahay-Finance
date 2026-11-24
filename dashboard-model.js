function businessDate(value = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
  const get = type => parts.find(part => part.type === type).value;
  return get("year") + "-" + get("month") + "-" + get("day");
}
function addBusinessDays(date, days) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function effectiveLedgerActivity(snapshot) {
  const ledger = snapshot.ledger_postings || snapshot.postings;
  return ledger.map(posting => {
    if (posting.kind !== "reversal") return { ...posting, factor: 1 };
    const source = ledger.find(source => source.id === posting.source_id);
    return source ? { ...source, created_at: posting.created_at, factor: -1 } : { ...posting, factor: 0 };
  });
}
function scenarioOriginKey(origin){
 if(!origin)return '';
 return origin.kind==='postings'?JSON.stringify({kind:origin.kind,ids:[...origin.ids].sort()}):JSON.stringify({kind:origin.kind,id:origin.id});
}
function savedScenarioComparison(snapshot,events,asOf){
 const selection=snapshot.comparison_selection||{mode:'legacy'},base=events.filter(e=>!e.scenario);
 if(selection.mode==='base')return {events:base,valid:true,mode:'base',issues:[],scenario:null};
 if(selection.mode!=='saved')return {events,valid:true,mode:'legacy',issues:[],scenario:null};
 const scenario=snapshot.scenarios?.find(s=>s.id===selection.id),changes=(snapshot.scenario_changes||[]).filter(c=>c.scenario_id===selection.id),issues=[];
 if(!scenario)issues.push({id:selection.id,reason:'Comparison unavailable'});
 const modified=new Map();
 for(const change of changes){
  const event=base.find(e=>scenarioOriginKey(e.origin)===scenarioOriginKey(change.origin));
  const reason=!event?'Source is no longer in the cash plan':change.stale||event.date!==change.original_date||event.cents!==change.original_amount?'Source data changed':change.revised_date<asOf?'Revised date has passed':'';
  if(reason)issues.push({id:change.id,reason});else modified.set(scenarioOriginKey(change.origin),change);
 }
 const valid=issues.length===0;
 return {events:valid?base.map(event=>{const change=modified.get(scenarioOriginKey(event.origin));return change?{...event,date:change.revised_date,cents:change.revised_amount,scenario:true,baseDate:event.date,baseCents:event.cents}:event;}):base,valid,mode:'saved',scenario,issues};
}
function liveDashboardModel(snapshot, asOf = businessDate(), horizon = 30) {
  const remaining = posting => posting.amount-snapshot.postings.filter(row=>row.source_id===posting.id&&!row.voided&&row.kind!=='reversal').reduce((sum,row)=>sum+row.amount-Number(row.refund_amount||0),0);
  const dues = snapshot.postings.filter(row => ["sale", "purchase"].includes(row.kind) && remaining(row) > 0).map(row => {
    const dates = snapshot.payment_dates.find(date => date.posting_id === row.id);
    return { ...row, open: remaining(row), party: snapshot.parties.find(party => party.id === row.party_id)?.name || "Unknown party",
      due: dates?.due_date, expected: dates?.expected_date, note: dates?.note || "" };
  });
  const groups = new Map();
  for (const row of dues) {
    const link = snapshot.bundle_lines?.find(line => line.posting_id === row.id);
    const bundle = link && snapshot.bundles?.find(bundle => bundle.id === link.bundle_id && bundle.kind === row.kind);
    const id = bundle?.id || row.id;
    if (!groups.has(id)) groups.set(id, { id, kind:row.kind, party_id:row.party_id, party:row.party, bundled:Boolean(bundle), parts:[], open:0 });
    const group=groups.get(id); group.parts.push(row);group.open+=row.open;
    row.document_id=id;
  }
  const documents=[...groups.values()].map(group=>{
    const common=key=>group.parts.every(p=>p[key]===group.parts[0][key])?group.parts[0][key]:null;
    return {...group,due:common('due'),expected:common('expected'),note:common('note')||'',
      mixedDue:new Set(group.parts.map(p=>p.due||'')).size>1,mixedExpected:new Set(group.parts.map(p=>p.expected||'')).size>1,
      missingDue:group.parts.some(p=>!p.due),missingDate:group.parts.some(p=>!p.due&&!p.expected)};
  });
  const end = addBusinessDays(asOf, horizon - 1);
  const eventGroups=new Map();
  for(const row of dues.filter(row=>row.expected||row.due)){
    const date=row.expected||row.due,source=row.expected?'Expected payment date':'Invoice/bill due date';
    const key=row.document_id+'|'+date+'|'+source;
    if(!eventGroups.has(key))eventGroups.set(key,{id:row.document_id===row.id?row.id:row.document_id+'@'+date+'@'+source,label:row.party+' · '+row.document_id.slice(0,8),date,cents:0,source,
      route:(row.kind==='sale'?'invoice':'bill')+'/view/'+row.document_id,origin:{kind:'postings',ids:[]}});
    eventGroups.get(key).cents+=row.kind==='sale'?row.open:-row.open;eventGroups.get(key).origin.ids.push(row.id);
  }
  const events=[...eventGroups.values()];
  for(const occurrence of snapshot.expense_occurrences||[]){
    if(occurrence.status!=='pending')continue;
    const plan=snapshot.expense_plans?.find(p=>p.id===occurrence.plan_id);
    if(plan)events.push({id:occurrence.id,label:plan.name,date:occurrence.due_date,cents:-Number(occurrence.amount),source:'Recurring expense plan',route:'expense/pay/'+occurrence.id,origin:{kind:'expense',id:occurrence.id}});
  }
  for(const schedule of snapshot.loan_schedule||[]){
    if(schedule.cancelled)continue;
    const loan=snapshot.loans?.find(l=>l.id===schedule.loan_id);
    if(!loan||(snapshot.ledger_postings||snapshot.postings).find(p=>p.id===loan.funding_posting_id)?.voided)continue;
    const entries=(snapshot.loan_entries||[]).filter(e=>e.schedule_id===schedule.id);
    const principal=Math.max(0,schedule.principal_due+entries.reduce((sum,e)=>sum+e.principal_delta,0));
    const interest=Math.max(0,schedule.interest_due-entries.reduce((sum,e)=>sum+e.interest,0));
    if(principal+interest>0)events.push({id:schedule.id,label:loan.name+' repayment',date:schedule.due_date,cents:-principal-interest,source:'Loan repayment schedule',route:'loans/pay/'+schedule.id,origin:{kind:'loan',id:schedule.id}});
  }
  for (const plan of snapshot.cash_plans) events.push({ id: plan.id, label: plan.label, date: plan.payment_date,
    cents: plan.direction === "in" ? Number(plan.amount) : -Number(plan.amount), scenario: plan.scenario, source: "Owner assumption",origin:{kind:"plan",id:plan.id} });
  const opening = Number(snapshot.balances.cash || 0) + Number(snapshot.balances.bank || 0);
  const comparison=savedScenarioComparison(snapshot,events,asOf);
  function forecast(sourceEvents) {
    const included = sourceEvents.filter(event => event.date >= asOf && event.date <= end)
      .sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id));
    let balance = opening;
    let cursor = 0;
    const days = Array.from({ length: horizon }, (_, index) => {
      const date = addBusinessDays(asOf, index);
      while (cursor < included.length && included[cursor].date <= date) balance += included[cursor++].cents;
      return { date, balance };
    });
    return { events: included, days, closing: balance, shortfall: days.find(day => day.balance < 0),
      receipts: included.filter(event => event.cents > 0).reduce((sum, event) => sum + event.cents, 0),
      payments: Math.abs(included.filter(event => event.cents < 0).reduce((sum, event) => sum + event.cents, 0)) };
  }
  const monthStart = asOf.slice(0, 7) + "-01";
  const inMonth = posting => {
    const date = businessDate(new Date(posting.created_at));
    return date >= monthStart && date <= asOf;
  };
  const activity = effectiveLedgerActivity(snapshot);
  const products = snapshot.items.map(item => {
    const posts = activity.filter(row => row.item_id === item.id);
    const sold = posts.filter(row => row.kind === "sale" || row.kind === "sale_return");
    const net = (rows, field) => rows.reduce((sum, row) => sum + (row.kind === "sale" ? 1 : -1) * Number(row[field]) * row.factor, 0);
    const month = sold.filter(inMonth);
    const recent = sold.filter(row => businessDate(new Date(row.created_at)) >= addBusinessDays(asOf, -29) && businessDate(new Date(row.created_at)) <= asOf);
    const rule = snapshot.item_rules.find(rule => rule.item_id === item.id);
    const purchases = snapshot.postings.filter(row => row.item_id === item.id && row.kind === "purchase").sort((left, right) => right.created_at.localeCompare(left.created_at));
    const unitCost = item.units > 0 ? Number(item.value_paise) / item.units : purchases.length ? purchases[0].amount / purchases[0].units : null;
    return { ...item, minimum: Number(rule?.minimum_units || 0), reorder: Number(rule?.reorder_units || 0),
      unitCost, sales: net(month, "amount"), cost: net(month, "cost"), sold: net(month, "units"), recentSold: net(recent, "units") };
  });
  return { asOf, end, opening, dues, documents, events,stockLosses:activity.filter(row=>row.kind==='stock_loss'&&inMonth(row)).reduce((sum,row)=>sum+row.amount*row.factor,0), profitActivity:activity.filter(row => ["sale","sale_return"].includes(row.kind) && inMonth(row)), comparison,comparisonEvents:comparison.events,base: forecast(events.filter(e=>!e.scenario)), scenario: forecast(comparison.events), products,
    overdue: events.filter(event => event.date < asOf && !event.scenario), missing: documents.filter(row => row.missingDate) };
}
if (typeof module !== "undefined") module.exports = { businessDate, addBusinessDays, liveDashboardModel };
function weeklySahayReview(model) {
  const through = addBusinessDays(model.asOf, 7);
  const links = [];
  const lines = ['Business review as of ' + model.asOf + '. Upcoming amounts cover ' + model.asOf + ' through ' + through + '; overdue amounts are separate.'];
  const money = cents => 'INR ' + (cents / 100).toLocaleString('en-IN', {minimumFractionDigits:2,maximumFractionDigits:2});
  for (const [kind, label, tab] of [['sale','Customer collections','collect'],['purchase','Supplier payments','pay']]) {
    const documents = model.documents.filter(row => row.kind === kind);
    const total = test => documents.reduce((sum,row)=>sum+row.parts.filter(test).reduce((sum,p)=>sum+p.open,0),0);
    const overdue = total(p=>p.due && p.due < model.asOf);
    const upcoming = total(p=>p.due && p.due >= model.asOf && p.due <= through);
    const undated = total(p=>!p.due);
    lines.push(label + ': ' + money(overdue) + ' overdue; ' + money(upcoming) + ' due in the next seven days. ' + money(undated) + ' has no invoice due date.');
    const urgent = documents.map(row=>({...row, due:row.parts.filter(p=>p.due && p.due <= through).map(p=>p.due).sort()[0]})).filter(row=>row.due).sort((a,b)=>a.due.localeCompare(b.due)||a.id.localeCompare(b.id));
    for (const row of urgent.slice(0,3)) links.push({label:label+' · '+row.party+' · '+row.id.slice(0,8),route:(kind==='sale'?'invoice':'bill')+'/view/'+row.id});
    links.push({label:'Review '+label.toLowerCase(),route:'collections-payments',tab});
    if(urgent.length>3)lines.push('Showing source links for the first three '+label.toLowerCase()+' documents; the dashboard contains the full list.');
  }
  const weekDays = model.base.days.filter(day=>day.date <= through);
  const short = weekDays.find(day=>day.balance < 0);
  lines.push(short ? 'Base cash plan: first projected negative balance is '+money(short.balance)+' on '+short.date+'.' : 'Base cash plan: no projected negative balance through '+through+'.');
  lines.push('Base projected balance at '+through+': '+money(weekDays.at(-1)?.balance ?? model.opening)+'. This excludes undated and past-date commitments.');
  lines.push('Payment-date review: '+model.missing.length+' open document'+(model.missing.length===1?' has':'s have')+' no due or expected date; '+model.overdue.length+' base commitment'+(model.overdue.length===1?' has a date':'s have dates')+' in the past.');
  const low = model.products.filter(item=>item.units<item.minimum);
  lines.push('Stock: '+low.length+' item'+(low.length===1?' is':'s are')+' below the saved minimum'+(low.length?' ('+low.slice(0,3).map(item=>item.name).join(', ')+(low.length>3?', and more':'')+')':'')+'.');
  lines.push('Cash figures use the base plan, not a selected hypothetical comparison. These are calculations from entered records and assumptions, not guaranteed receipts or automatic payments.');
  links.push({label:'Review base cash plan and missing dates',route:'scenario-analysis'},{label:'Review stock and reorder quantities',route:'stock-reordering'});
  return {text:lines.join('\n\n'),links};
}
