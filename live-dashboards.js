const liveDashboardView = { tab: "collect", filter: "All", search: "", horizon: 30, weekly: false, sort: "profit" };

async function renderLiveDashboard(route, mode, key) {
  const entity = liveWorkspace;
  const hash = location.hash;
  const current = () => location.hash === hash && liveWorkspace?.id === entity.id;
  workspace.innerHTML = '<div class="panel" role="status">Loading dashboard…</div>';
  const { data: snapshot, error } = await liveAuth.client.rpc("sahay_dashboard_snapshot", { p_entity: entity.id });
  if (!current()) return;
  if (error) {
    workspace.innerHTML = '<div class="panel"><p role="alert">Dashboard data is unavailable. Apply Query 7 to enable saved planning inputs.</p><button id="dashboard-retry">Try again</button></div>';
    workspace.querySelector("#dashboard-retry").addEventListener("click", () => renderLiveDashboard(route, mode, key));
    return;
  }
  liveBooks = snapshot;
  const model = liveDashboardModel(snapshot, businessDate(), liveDashboardView.horizon);
  liveDashboardData = model;
  const cash = booksMoney;
  const date = value => value ? forecastDate(value) : "Unconfirmed";
  const fmt = value => escape(value);
  const shortRef = value => value.slice(0, 8);
  const header = title => pageTitle(title) + '<div class="panel muted">As of ' + date(model.asOf) + ' · This business’s posted records</div>';
  const missing = model.missing.length || model.overdue.length ? '<div class="panel forecast-alert">' +
    (model.missing.length ? model.missing.length + ' open documents need a due or expected payment date. ' : '') +
    (model.overdue.length ? model.overdue.length + ' expected payments have dates in the past. ' : '') +
    '<a href="#collections-payments">Review dates</a>. These entries need a future date to appear in the forward cash plan.</div>' : "";
  const linkDocument = row => buttonLink((row.kind === "sale" ? "invoice" : "bill") + "/view/" + row.id, shortRef(row.id));
  let content = "", panel = "";
  const saveForm = { action: null, data: null };
  let savedComparison=null;
  function formBody(fields, label) {
    return '<form id="planning-form">' + fields + '<p role="alert" class="error"></p><button class="primary">' + label + '</button></form>';
  }
  const field = (label, name, value, type = "text", extra = "") => `<label>${label}<input name="${name}" type="${type}" value="${fmt(value ?? "")}" ${extra}></label>`;

  if (route === "collections-payments") {
    const amount = (kind, overdue) => model.dues.filter(row => row.kind === kind && row.due &&
      (overdue ? row.due < model.asOf : row.due >= model.asOf && row.due <= addBusinessDays(model.asOf, 7)))
      .reduce((sum, row) => sum + row.open, 0);
    content = header("Collections & Payments") + dashboardCards([
      ["Overdue to collect", cash(amount("sale", true))], ["Due to collect in 7 days", cash(amount("sale", false))],
      ["Overdue to pay", cash(amount("purchase", true))], ["Due to pay in 7 days", cash(amount("purchase", false))],
    ]) + '<div class="panel filters">' + ["collect", "pay"].map(tab => `<button data-live-tab="${tab}" aria-pressed="${liveDashboardView.tab === tab}">${tab === "collect" ? "To Collect" : "To Pay"}</button>`).join("") +
      '<label>Search party<input id="live-dashboard-search" type="search" value="' + fmt(liveDashboardView.search) + '"></label>' +
      selectField("Filter", "dues-filter", ["All", "Overdue", "Due in 7 days", "Missing date"].map(value => [value, value]), liveDashboardView.filter) + '<button id="export-dues">Export CSV</button></div>' + (model.documents.some(row=>row.missingDue) ? '<div class="panel forecast-alert">Some open documents have no due date. ' + buttonLink(route+"/dates/"+model.documents.find(row=>row.missingDue).id,"Add due date") + '</div>' : "") + '<div class="panel" id="live-dues"></div>';
    const record = model.documents.find(row => row.id === key || row.parts.some(part => part.id === key));
    if (mode === "dates" && record) {
      const schedule=table(["Line","Outstanding","Invoice/bill due date","Expected date"],record.parts.map(part=>[shortRef(part.id),cash(part.open),date(part.due),date(part.expected)]));
      if(snapshot.document_date_editing){
        panel=dashboardPanel("Payment dates",route,'<p>'+fmt(record.party)+' � '+cash(record.open)+'</p>'+schedule+formBody(
          (record.missingDue?field("Add missing due date","due","","date"):'')+
          field("Expected payment date","expected",record.expected,"date")+field("Note","note",record.note,"text",'maxlength="300"')+
          '<p>Applies to all open lines of this document. Original due dates stay as issued. A missing due date is filled only where it is absent. The expected date updates Scenario Analysis.</p>',"Save dates"));
        saveForm.rpc=true;
        saveForm.data=values=>({p_document:record.id,p_expected:values.expected||null,p_note:values.note,p_missing_due:values.due||null});
      }else if(record.bundled){
        panel=dashboardPanel("Payment dates",route,'<p>Apply Query 13 to update expected dates for this whole document.</p>'+schedule);
      }else{
        panel = dashboardPanel("Payment dates", route, '<p>' + fmt(record.party) + ' � ' + cash(record.open) + '</p>' + formBody(
          field("Invoice/bill due date", "due", record.due, "date") + field("Expected payment date", "expected", record.expected, "date") +
          field("Note", "note", record.note, "text", 'maxlength="300"') + '<p>Expected dates change the cash plan. Editing them preserves the document amount and payment history.</p>', "Save dates"));
        saveForm.action = "dates";
        saveForm.data = values => ({ id: record.id, ...values });
      }
    }
  } else if (route === "stock-reordering") {
    const low = model.products.filter(item => item.units < item.minimum);
    const slow = model.products.filter(item => item.units > 0 && item.recentSold <= 2);
    const selected = mode === "slow" ? slow : low;
    content = header("Stock & Reordering") + dashboardCards([
      ["Low-stock items", low.length], ["Slow-moving items", slow.length], ["Stock value", cash(snapshot.balances.inventory)],
      ["Proposed reorders · known costs", cash(low.reduce((sum, item) => sum + Math.round(item.reorder * (item.unitCost || 0)), 0))],
    ]) + '<div class="panel filters">' + buttonLink(route, "Low Stock") + buttonLink(route + "/slow", "Slow-Moving Stock") +
      '<p>Sales cover the last 30 days. Set an item’s minimum stock and reorder quantity to include it below.</p></div><div class="panel">' +
      dashboardTable(["Item", "On hand", "Minimum", "Sold in 30 days", "Reorder", "Unit cost", "Actions"], selected.map(item => [
        fmt(item.name), item.units, item.minimum, item.recentSold, item.reorder, item.unitCost === null ? "Cost missing" : cash(Math.round(item.unitCost)),
        buttonLink(route + "/reorder/" + item.id, "Review Reorder"),
      ])) + '<details><summary>Configure stock thresholds</summary>' + model.products.map(item =>
        '<p>' + fmt(item.name) + ' · ' + buttonLink(route + "/rules/" + item.id, "Set stock levels") + '</p>').join("") + '</details></div>';
    const item = model.products.find(row => row.id === key);
    if (item && mode === "rules") {
      panel = dashboardPanel("Stock levels", route, '<p>' + fmt(item.name) + '</p>' + formBody(
        field("Minimum stock", "minimum", item.minimum, "number", 'min="0" max="1000000" step="1" required') +
        field("Reorder quantity", "reorder", item.reorder, "number", 'min="0" max="1000000" step="1" required'), "Save stock levels"));
      saveForm.action = "stock";
      saveForm.data = values => ({ id: item.id, minimum: Number(values.minimum), reorder: Number(values.reorder) });
    } else if (item && mode === "reorder") {
      panel = dashboardPanel("Review Reorder", route, '<p>' + fmt(item.name) + '</p>' + formBody(
        field("Quantity", "quantity", item.reorder || 1, "number", 'min="1" max="1000000" step="1" required') +
        field("Unit cost (INR)", "price", item.unitCost === null ? "" : (Math.round(item.unitCost) / 100), "number", 'min="0.01" step="0.01" required') +
        field("Payment date", "date", model.asOf, "date", 'required') +
        '<p>Saved as an additional scenario purchase. Post the actual bill separately when purchased.</p>', "Test in Scenario Analysis"));
      saveForm.action = "plan";
      saveForm.data = values => ({ id: crypto.randomUUID(), label: item.name + " reorder", date: values.date,
        amount: Math.round(Number(values.price) * 100) * Number(values.quantity), direction: "out", scenario: true });
      saveForm.destination = "scenario-analysis";
    }
  } else if (route === "profitability") {
    const sales = model.products.reduce((sum, item) => sum + item.sales, 0);
    const cost = model.products.reduce((sum, item) => sum + item.cost, 0);
    const rows = [...model.products].sort((left, right) => liveDashboardView.sort === "name" ? left.name.localeCompare(right.name) : right.sales - right.cost - (left.sales - left.cost));
    content = header("Profitability") + '<div class="panel">This calendar month · Posted product costs</div>' + dashboardCards([
      ["Net sales", cash(sales)], ["Cost of goods sold", cash(cost)], ["Gross profit", cash(sales - cost)], ["Gross margin", sales ? ((sales-cost)/sales*100).toFixed(1)+"%" : "—"],
    ]) + '<div class="panel">Inventory losses this calendar month · '+cash(model.stockLosses)+'. Net profit includes these losses under expenses. '+buttonLink('reports/Stock%20Movement','View stock movements')+'</div><div class="panel">' + selectField("Sort by", "live-profit-sort", [["profit", "Gross profit"], ["name", "Product"]], liveDashboardView.sort) +
      dashboardTable(["Product", "Net units sold", "Net sales", "Cost", "Gross profit", "Margin"], rows.map(item => [
        buttonLink(route + "/detail/" + item.id, fmt(item.name)), item.sold, cash(item.sales), cash(item.cost), cash(item.sales - item.cost),
        item.sales ? ((item.sales-item.cost)/item.sales*100).toFixed(1)+"%" : "—",
      ])) + '</div>';
    const item = model.products.find(row => row.id === key);
    if (mode === "detail" && item) {
      const records = model.profitActivity.filter(post => post.item_id === item.id);
      panel = dashboardPanel("Product Profit Detail", route, '<p>' + fmt(item.name) + '</p><p>' + cash(item.sales) + ' net sales − ' + cash(item.cost) + ' cost = ' + cash(item.sales-item.cost) +
        ' gross profit this month.</p>' + dashboardTable(['Date','Source','Net sales','Cost','Gross profit'],records.map(row=>{
          const sign=(row.kind==='sale'?1:-1)*row.factor,sales=row.amount*sign,cost=row.cost*sign;
          const bundle=snapshot.bundle_lines?.find(l=>l.posting_id===row.id);
          return [date(businessDate(new Date(row.created_at))),row.factor<0?buttonLink('reports/Correction%20History','Reversal � '+shortRef(row.id)):
            buttonLink((row.kind==='sale'?'invoice':'sale-return')+'/view/'+(row.kind==='sale'&&bundle?bundle.bundle_id:row.id),shortRef(row.id)),cash(sales),cash(cost),cash(sales-cost)];
        })));
    }
  } else {
    const base = model.base, scenario = model.scenario;
    savedComparison=savedComparisonUI(snapshot,model,mode,key);if(savedComparison.panel)panel=savedComparison.panel;
    content = header("Cash Flow Forecast") + '<div class="panel filters">' +
      selectField("Forecast period", "live-horizon", [["30","Next 30 days"],["91","Next 13 weeks"]], String(liveDashboardView.horizon)) +
      '<button id="live-period-toggle">' + (liveDashboardView.weekly ? "Show daily" : "Show weekly") + '</button>' +
      '<button id="export-forecast">Export forecast CSV</button><button id="print-forecast">Print / Save PDF</button>' + buttonLink(route + "/plan/new", "Add cash commitment", true) + buttonLink(route + "/scenario/new", "Compare Scenario", true) + '</div>' +
      dashboardCards([["Opening cash + bank",cash(model.opening)],["Expected receipts",cash(base.receipts)],["Expected payments",cash(base.payments)],["Projected closing balance",cash(base.closing)]]) + savedComparison.controls +
      missing + '<div class="panel"><p>Based on entered dates and owner assumptions. Future sales require an explicit cash assumption.</p></div>' +
      (base.shortfall ? '<div class="panel title forecast-alert"><strong>Projected shortfall of ' + cash(-base.shortfall.balance) + ' on ' + date(base.shortfall.date) +
        '</strong><button id="live-why-short">Why am I short?</button></div>' : '<div class="panel">No projected shortfall in this period.</div>') +
      '<div class="panel">' + liveForecastChart(model, liveDashboardView.weekly) +
      '<p>Solid navy · Base plan. Dashed blue · Comparison. ' + (model.comparison.valid?'Comparison closing '+cash(scenario.closing):'Comparison needs review; base plan is shown') + '.</p></div>' +
      savedComparison.details + '<div class="panel"><h2>Expected receipts and payments</h2>' + dashboardTable(["Date","Description","Source","Amount"], model.comparisonEvents.filter(row => row.date >= model.asOf).sort((a,b)=>a.date.localeCompare(b.date)).map(row => [
        date(row.date) + (row.date > model.end ? " · Beyond forecast period" : ""), (row.route ? buttonLink(row.route,row.label) : fmt(row.label)), row.scenario ? "Scenario · "+row.source : row.source,
        (row.cents > 0 ? "+" : "") + cash(row.cents),
      ])) + '</div><div class="panel"><h2>Saved assumptions</h2>' + snapshot.cash_plans.map(row => '<p>' + fmt(row.label) + ' · ' + date(row.payment_date) +
        ' · ' + cash(row.amount) + ' ' + buttonLink(route + "/" + (row.scenario ? "scenario" : "plan") + "/" + row.id, "Edit") + ' ' +
        '<button data-remove-plan="' + row.id + '">Remove</button></p>').join("") + '</div>';
    if (mode === "plan" || mode === "scenario") {
      const plan = snapshot.cash_plans.find(row => row.id === key);
      panel = dashboardPanel(mode === "scenario" ? "Compare Scenario" : "Cash commitment", route, formBody(
        field("Description", "label", plan?.label, "text", 'required maxlength="120"') +
        field("Payment date", "date", plan?.payment_date || model.asOf, "date", 'required') +
        field("Amount (INR)", "amount", plan ? Number(plan.amount)/100 : "", "number", 'required min="0.01" max="10000000000" step="0.01"') +
        selectField("Direction", "direction", [["out","Money out"],["in","Money in"]], plan?.direction || "out") +
        '<p>' + (mode === "scenario" ? "This assumption adds to the base plan." : "Include only receipts or payments absent from open invoices and bills.") + '</p>',
        "Save " + (mode === "scenario" ? "Scenario" : "Commitment")));
      saveForm.action = "plan";
      const planId = plan?.id || crypto.randomUUID();
      saveForm.data = values => ({ ...values, id: planId, amount: Math.round(Number(values.amount)*100), scenario: mode === "scenario" });
    }
  }
  workspace.innerHTML = '<div class="forecast-layout"><div>' + content + '</div>' + panel + '</div>';
  savedComparison?.wire();
  const report = () => forecastReport(model, entity.name);
  workspace.querySelector("#export-forecast")?.addEventListener("click", () => exportRows("sahay-forecast-" + model.asOf + ".csv", forecastReportRows(report())));
  workspace.querySelector("#print-forecast")?.addEventListener("click", () => printForecastReport(report()));
  function refresh(newMode = mode) { renderLiveDashboard(route, newMode, key); }
  if (route === "collections-payments") {
    const draw = () => {
      const matchesDate=part=>liveDashboardView.filter === "All" || liveDashboardView.filter === "Overdue" && part.due && part.due < model.asOf ||
        liveDashboardView.filter === "Missing date" && !part.due || liveDashboardView.filter === "Due in 7 days" && part.due >= model.asOf && part.due <= addBusinessDays(model.asOf,7);
      const urgency=row=>row.parts.map(p=>p.due||'9999-12-31').sort()[0];
      const list=model.documents.filter(row=>row.kind===(liveDashboardView.tab==='collect'?'sale':'purchase')&&row.party.toLowerCase().includes(liveDashboardView.search.toLowerCase())&&row.parts.some(matchesDate))
        .sort((a,b)=>urgency(a).localeCompare(urgency(b))||a.party.localeCompare(b.party)||a.id.localeCompare(b.id));
      const dueLabel=row=>row.mixedDue?'Multiple dates':date(row.due);
      const expectedLabel=row=>row.mixedExpected?'Multiple dates':date(row.expected);
      workspace.querySelector("#live-dues").innerHTML = '<p class="muted">One row per invoice or bill. Amounts show the full outstanding balance; date filters match any open line. Summary cards count only amounts due in their stated period.</p>'+dashboardTable(["Party","Document","Due","Outstanding","Expected","Action"], list.map(row => [
        fmt(row.party), linkDocument(row), dueLabel(row), cash(row.open), expectedLabel(row), buttonLink(route+"/dates/"+row.id,"Edit dates")+(row.kind==="sale"&&typeof sahayWhatsAppButton==="function"?" "+sahayWhatsAppButton(row,snapshot,model.asOf):""),
      ]));
      const exportButton=workspace.querySelector('#export-dues');
      if(exportButton)exportButton.onclick=()=>exportRows('sahay-'+liveDashboardView.tab+'-dues.csv',[["Party","Document","Due","Outstanding (INR)","Expected"],...list.map(row=>[row.party,row.id,dueLabel(row),(row.open/100).toFixed(2),expectedLabel(row)])]);
    };
    draw();
    workspace.querySelector("#live-dashboard-search").addEventListener("input", event => {liveDashboardView.search=event.target.value;draw();});
    workspace.querySelector('[name="dues-filter"]').addEventListener("change", event => {liveDashboardView.filter=event.target.value;draw();});
    for (const button of workspace.querySelectorAll("[data-live-tab]")) button.addEventListener("click",()=>{liveDashboardView.tab=button.dataset.liveTab;refresh();});
  }
  workspace.querySelector('[name="live-profit-sort"]')?.addEventListener("change", event=>{liveDashboardView.sort=event.target.value;refresh();});
  workspace.querySelector('[name="live-horizon"]')?.addEventListener("change", event=>{liveDashboardView.horizon=Number(event.target.value);refresh();});
  workspace.querySelector("#live-period-toggle")?.addEventListener("click",()=>{liveDashboardView.weekly=!liveDashboardView.weekly;refresh();});
  workspace.querySelector("#live-why-short")?.addEventListener("click",event=>openSahayChat("Why am I projected to run short?",event.currentTarget));
  async function save(action, data) {
    const { error } = await liveAuth.client.rpc("sahay_save_planning", { p_entity: entity.id, p_action: action, p_data: data });
    if (error) throw error;
  }
  for (const button of workspace.querySelectorAll("[data-remove-plan]")) button.addEventListener("click",async()=>{
    button.disabled=true;
    try {await save("remove_plan",{id:button.dataset.removePlan});if(current())refresh();}
    catch {button.textContent="Remove failed. Retry";button.disabled=false;}
  });
  const form = workspace.querySelector("#planning-form");
  let cachedPlan;
  form?.addEventListener("submit",async event=>{
    event.preventDefault();
    const button=form.querySelector("button");
    if(button.disabled)return;
    button.disabled=true;
    try {
      const data=saveForm.data(Object.fromEntries(new FormData(form)));
      if(saveForm.action==="plan") { cachedPlan ??= data.id; data.id=cachedPlan; }
      if(saveForm.rpc){const {error}=await liveAuth.client.rpc("sahay_save_document_dates",{p_entity:entity.id,...data});if(error)throw error;}
      else await save(saveForm.action,data);
      if(snapshot.named_comparisons&&saveForm.action==='plan'&&data.scenario){const {error}=await liveAuth.client.rpc('sahay_scenarios',{p_entity:entity.id,p_request:crypto.randomUUID(),p_action:'select',p_data:{mode:'legacy'}});if(error)throw error;}
      if(current())location.hash=saveForm.destination||route;
    } catch (error) { form.querySelector("[role=alert]").textContent=error.message||"Save failed. Try again."; }
    finally {button.disabled=false;}
  });
}

let liveDashboardData = null;
function liveForecastChart(model, weekly) {
  const indices = model.base.days.map((_,index)=>index).filter(index=>!weekly || index%7===0 || index===model.base.days.length-1);
  const values=[...model.base.days,...model.scenario.days].map(day=>day.balance);
  const low=Math.min(0,...values), high=Math.max(1,...values);
  const y=value=>150-(value-low)/(high-low)*130;
  const x=index=>70+index/(model.base.days.length-1)*820;
  const path=days=>indices.map((index,position)=>(position?"H"+x(index)+"V":"M"+x(index)+" ")+y(days[index].balance)).join(" ");
  return '<svg class="forecast-chart" viewBox="0 0 950 190" role="img" aria-label="Cash plan from '+model.asOf+' to '+model.end+'">'+
    '<text x="5" y="18">'+escape(booksMoney(high))+'</text><text x="5" y="165">'+escape(booksMoney(low))+'</text>'+
    '<path d="M70 '+y(0)+'H890" stroke="#8391a7" stroke-dasharray="4 4"/><text x="70" y="'+(y(0)-4)+'">₹0</text>'+
    '<path d="'+path(model.base.days)+'" fill="none" stroke="#172b55" stroke-width="3"/>'+
    '<path d="'+path(model.scenario.days)+'" fill="none" stroke="#176bc4" stroke-width="2" stroke-dasharray="6 5"/>'+
    (model.base.shortfall ? '<circle r="5" fill="#c91f49" cx="'+x(model.base.days.findIndex(day=>day.date===model.base.shortfall.date))+'" cy="'+y(model.base.shortfall.balance)+'"><title>First projected shortfall</title></circle>' : '')+
    '<text x="70" y="183">'+model.asOf+'</text><text x="790" y="183">'+model.end+'</text></svg>';
}
