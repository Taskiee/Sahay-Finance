// Dashboard → Cash Flow Prediction (ML).
// Shows model-predicted payment dates and routine weekly cash next to the committed plan.
// Nothing on this screen posts, edits or saves financial records.
const mlForecastView = { source: "live", horizon: 30 };
const mlScriptLoads = new Map();

function loadMlScript(src) {
  if (!mlScriptLoads.has(src)) mlScriptLoads.set(src, new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = resolve;
    script.onerror = () => { mlScriptLoads.delete(src); reject(new Error("Could not load " + src)); };
    document.head.appendChild(script);
  }));
  return mlScriptLoads.get(src);
}

function mlDemoInput(asOf) {
  const demo = window.SAHAY_CASHFLOW_DEMO;
  return { input: { asOf, postings: demo.postings, payment_dates: demo.payment_dates, parties: demo.parties },
    opening: demo.opening_balance, commitments: [], actual: demo.actual_future, label: demo.label };
}

function mlLiveInput(snapshot, asOf, horizon) {
  const plan = liveDashboardModel(snapshot, asOf, horizon);
  const commitments = plan.events.filter(event => !event.scenario && event.origin?.kind !== "postings" && event.date >= asOf)
    .map(event => ({ date: event.date, cents: event.cents, label: event.label, source: event.source }));
  const bundleOf = new Map((snapshot.bundle_lines || []).map(line => [line.posting_id, line.bundle_id]));
  return { input: { asOf, postings: snapshot.postings, payment_dates: snapshot.payment_dates, parties: snapshot.parties },
    opening: plan.opening, commitments, plan, bundleOf };
}

async function renderCashflowML() {
  const entity = typeof liveWorkspace !== "undefined" ? liveWorkspace : null;
  const hash = location.hash;
  const current = () => location.hash === hash && (typeof liveWorkspace === "undefined" ? null : liveWorkspace)?.id === entity?.id;
  workspace.innerHTML = '<div class="panel" role="status">Loading cash-flow prediction…</div>';
  const source = entity ? mlForecastView.source : "demo";
  let snapshot = null;
  try {
    await Promise.all([loadMlScript("ml/cashflow-model.js"), loadMlScript("cashflow-ml.js"), source === "demo" ? loadMlScript("ml/demo-shop.js") : null]);
    if (source === "live") {
      const { data, error } = await liveAuth.client.rpc("sahay_dashboard_snapshot", { p_entity: entity.id });
      if (error) throw error;
      snapshot = data;
    }
  } catch (error) {
    if (!current()) return;
    workspace.innerHTML = '<div class="panel"><p role="alert">Cash-flow prediction is unavailable. ' + escape(error.message || "") + '</p><button id="ml-retry">Try again</button></div>';
    workspace.querySelector("#ml-retry").addEventListener("click", renderCashflowML);
    return;
  }
  if (!current()) return;
  const asOf = businessDate();
  const prepared = source === "demo" ? mlDemoInput(asOf) : mlLiveInput(snapshot, asOf, mlForecastView.horizon);
  const model = window.SAHAY_CASHFLOW_MODEL;
  const result = sahayCashflowML.cashflowForecast(model, prepared.input,
    { horizon: mlForecastView.horizon, opening: prepared.opening, commitments: prepared.commitments });
  workspace.innerHTML = mlForecastPage(result, prepared, source, model, Boolean(entity));
  workspace.querySelector("#ml-horizon").addEventListener("change", event => { mlForecastView.horizon = Number(event.target.value); renderCashflowML(); });
  workspace.querySelectorAll("[data-ml-source]").forEach(button => button.addEventListener("click", () => {
    mlForecastView.source = button.dataset.mlSource; renderCashflowML();
  }));
}

function mlForecastPage(result, prepared, source, model, signedIn) {
  const cash = booksMoney, day = value => value ? forecastDate(value) : "—";
  const range = (low, high) => low === high ? day(low) : day(low) + " – " + day(high);
  const pct = value => Math.round(value * 100) + "%";
  const ev = model.evaluation;
  const sourceButtons = signedIn
    ? '<div class="ml-source"><button data-ml-source="live"' + (source === "live" ? ' class="primary" aria-pressed="true"' : ' aria-pressed="false"') + '>This business</button>' +
      '<button data-ml-source="demo"' + (source === "demo" ? ' class="primary" aria-pressed="true"' : ' aria-pressed="false"') + '>Demo shop (synthetic)</button></div>' : "";
  const banner = source === "demo"
    ? '<div class="panel ml-note"><strong>Synthetic demo data.</strong> ' + escape(prepared.label) + '. Use it to see the model with 26 weeks of history; it is not your business.</div>'
    : '<div class="panel muted">As of ' + day(result.asOf) + ' · Predictions from this business’s posted records. Committed dates stay on Scenario Analysis.</div>';
  const alert = result.shortfall
    ? '<div class="panel forecast-alert"><strong>Likely shortfall of ' + cash(-result.shortfall.balance) + ' on ' + day(result.shortfall.date) + '.</strong> Based on the most likely payment dates.</div>'
    : result.risk
      ? '<div class="panel ml-warning"><strong>Possible shortfall if collections are slow:</strong> the low end of the range falls to ' + cash(result.risk.low) + ' on ' + day(result.risk.date) + '.</div>'
      : '<div class="panel">No shortfall predicted in this period, even at the low end of the range.</div>';
  const documents = result.documents.map(row => {
    const docId = source === "live" ? prepared.bundleOf.get(row.id) || row.id : null;
    const ref = docId ? buttonLink((row.kind === "sale" ? "invoice" : "bill") + "/view/" + docId, escape(docId.slice(0, 8))) : escape(row.id.slice(-5));
    const versus = row.lateDays === null ? "No due date" : row.lateDays > 0 ? "~" + row.lateDays + " days late" : row.lateDays < 0 ? "~" + -row.lateDays + " days early" : "On due date";
    return [escape(row.party), ref, row.kind === "sale" ? "Collect" : "Pay", cash(row.open), day(row.due), "<strong>" + day(row.likely) + "</strong>",
      range(row.low, row.high), versus, pct(row.withinHorizon), row.history ? row.history + " past document" + (row.history === 1 ? "" : "s") : "General pattern only"];
  });
  const weeklyRows = result.weekly ? result.weekly.map((w, i) => {
    const cells = [day(w.week), cash(w.inflow.mid) + ' <span class="muted">(' + cash(w.inflow.low) + ' – ' + cash(w.inflow.high) + ')</span>',
      cash(w.outflow.mid) + ' <span class="muted">(' + cash(w.outflow.low) + ' – ' + cash(w.outflow.high) + ')</span>'];
    if (prepared.actual) cells.push(cash(prepared.actual.weekly_in[i]) + " / " + cash(prepared.actual.weekly_out[i]));
    return cells;
  }) : [];
  const live = result.liveAccuracy;
  const liveAccuracy = live.documents >= 5
    ? '<p><strong>On ' + (source === "demo" ? "this demo shop’s" : "your") + ' settled documents</strong> (' + live.documents + ', each predicted using only earlier records): average error ' +
      live.maeDays.toFixed(1) + ' days, against ' + live.baselineMaeDays.toFixed(1) + ' days for “pays on the due date”.</p>'
    : '<p><strong>This business:</strong> ' + live.documents + ' settled credit document' + (live.documents === 1 ? "" : "s") + ' so far. At least 5 are needed before an accuracy figure for your own records is shown; until then predictions lean on the general pattern.</p>';
  return pageTitle("Cash Flow Prediction", sourceButtons) + banner +
    '<div class="panel filters">' + selectField("Forecast period", "ml-horizon", [["30", "Next 30 days"], ["91", "Next 13 weeks"]], String(mlForecastView.horizon)).replace('name="ml-horizon"', 'id="ml-horizon" name="ml-horizon"') +
    (signedIn ? buttonLink("scenario-analysis", "Compare with committed plan") : "") + '</div>' +
    dashboardCards([["Opening cash + bank", cash(result.opening)], ["Predicted collections in period", cash(result.expectedReceipts)],
      ["Predicted bill payments in period", cash(result.expectedPayments)],
      ["Likely closing balance", cash(result.closing.balance) + (result.closing.low !== result.closing.high ? '<small class="ml-range">Range ' + cash(result.closing.low) + ' – ' + cash(result.closing.high) + '</small>' : '')]]) +
    alert +
    '<div class="panel">' + mlForecastChart(result, source === "live" ? prepared.plan.base.days : null) +
    '<p>Solid navy · Most likely balance. Shaded · 10th–90th percentile range.' + (source === "live" ? " Dashed grey · Committed plan (due dates and owner assumptions only)." : "") + '</p></div>' +
    '<div class="panel"><h2>When open invoices and bills are likely to be paid</h2>' +
    (documents.length ? dashboardTable(["Party", "Document", "Action", "Open amount", "Due date", "Likely date", "Likely range", "Versus due date", "Chance within period", "Based on"], documents)
      : '<p>No open invoices or bills.</p>') + '</div>' +
    '<div class="panel"><h2>Routine weekly cash (cash sales and day-to-day expenses)</h2>' +
    (result.weekly ? '<p class="muted">Predicted from the last ' + result.weeksOfHistory + ' weeks. Recurring expense plans, loan instalments and owner assumptions are added separately as commitments.</p>' +
      dashboardTable(["Week starting", "Money in · likely (range)", "Money out · likely (range)"].concat(prepared.actual ? ["Actual in / out (synthetic)"] : []), weeklyRows)
      : '<p>Needs at least ' + model.constants.min_weekly_history + ' weeks of cash sales or day-to-day expenses; this business has ' + result.weeksOfHistory + '. The forecast above uses open documents and commitments only until then.</p>') + '</div>' +
    '<div class="panel ml-accuracy"><h2>How accurate is this?</h2>' +
    '<p>Tested on ' + escape(model.trained_on.replace(/^Synthetic data: /, "").replace(/\. Not real business records\.$/, "")) + ' (synthetic):</p><ul>' +
    '<li>Payment dates: average error <strong>' + ev.timing.at_issue.mae_days + ' days</strong> when an invoice is raised, against ' + ev.timing.at_issue.baseline_mae_days + ' days for “pays on the due date”; ' + ev.timing.while_open.mae_days + ' days for invoices already open. The likely range contained the actual date ' + pct(ev.timing.at_issue.interval_coverage) + ' of the time.</li>' +
    '<li>Weekly money in: ' + pct(ev.weekly_in.wape) + ' error, against ' + pct(ev.weekly_in.wape_last_week) + ' for “same as last week”. Weekly money out is harder to predict (' + pct(ev.weekly_out.wape) + ' error, against ' + pct(ev.weekly_out.wape_4_week_average) + ' for a 4-week average) because expenses arrive in lumps.</li></ul>' +
    liveAccuracy +
    '<p class="muted">Model: quantile gradient-boosted trees (version ' + escape(model.version) + '), trained on synthetic shop data and run in your browser. Predictions are estimates, not commitments; they never post or change records. Real-world accuracy needs real payment history.</p></div>';
}

function mlForecastChart(result, committedDays) {
  const days = result.days, n = days.length;
  const values = days.flatMap(d => [d.low, d.high, d.balance]).concat(committedDays ? committedDays.map(d => d.balance) : []);
  const low = Math.min(0, ...values), high = Math.max(1, ...values);
  const y = value => 160 - (value - low) / (high - low || 1) * 140;
  const x = index => 70 + index / Math.max(1, n - 1) * 820;
  const line = key => days.map((d, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(d[key]).toFixed(1)).join(" ");
  const band = days.map((d, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(d.high).toFixed(1)).join(" ") + " " +
    days.slice().reverse().map((d, i) => "L" + x(n - 1 - i).toFixed(1) + " " + y(d.low).toFixed(1)).join(" ") + " Z";
  const committed = committedDays ? '<path d="' + committedDays.slice(0, n).map((d, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(d.balance).toFixed(1)).join(" ") + '" fill="none" stroke="#8391a7" stroke-width="2" stroke-dasharray="6 5"/>' : "";
  const short = result.shortfall ? days.findIndex(d => d.date === result.shortfall.date) : -1;
  return '<svg class="forecast-chart" viewBox="0 0 950 195" role="img" aria-label="Predicted cash balance from ' + result.asOf + ' to ' + result.end + '">' +
    '<text x="5" y="22">' + escape(booksMoney(high)) + '</text><text x="5" y="160">' + escape(booksMoney(low)) + '</text>' +
    '<path d="M70 ' + y(0).toFixed(1) + 'H890" stroke="#8391a7" stroke-dasharray="4 4"/><text x="896" y="' + (y(0) + 4).toFixed(1) + '">₹0</text>' +
    '<path d="' + band + '" fill="#176bc4" fill-opacity="0.14" stroke="none"/>' + committed +
    '<path d="' + line("balance") + '" fill="none" stroke="#172b55" stroke-width="3"/>' +
    (short >= 0 ? '<circle r="5" fill="#c91f49" cx="' + x(short) + '" cy="' + y(result.shortfall.balance) + '"><title>Likely shortfall</title></circle>' : "") +
    '<text x="70" y="188">' + result.asOf + '</text><text x="790" y="188">' + result.end + '</text></svg>';
}

dashboardPages.set("cashflow-ml", renderCashflowML);
