// Sahay Finance · cash-flow prediction runtime.
// Runs the exported quantile gradient-boosted models (ml/cashflow-model.js) in the browser.
// Predictions are estimates from patterns in synthetic training data and this business's own
// settled records. They never change posted figures and are always shown separately from commitments.
(function (root) {
  "use strict";
  const DAY = 86400000;

  function toDay(iso) { return Math.round(Date.parse(iso + "T00:00:00Z") / DAY); }
  function fromDay(day) { return new Date(day * DAY).toISOString().slice(0, 10); }
  function businessDateOf(value) {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(value));
    const get = type => parts.find(part => part.type === type).value;
    return get("year") + "-" + get("month") + "-" + get("day");
  }

  // ---- Model evaluation (sklearn GradientBoostingRegressor export) --------------------------
  function treeValue(tree, x) {
    let node = 0;
    while (tree.l[node] !== -1) node = x[tree.f[node]] <= tree.t[node] ? tree.l[node] : tree.r[node];
    return tree.v[node];
  }
  function rawPredict(model, x) {
    let sum = 0;
    for (const tree of model.trees) sum += treeValue(tree, x);
    return model.init + model.rate * sum;
  }
  function quantiles(group, x, transform) {
    const raw = group.models.map(model => rawPredict(model, x));
    const values = (transform || group.transform) === "log1p" ? raw.map(v => Math.expm1(v)) : raw;
    const sorted = [...values].sort((a, b) => a - b);
    return { low: sorted[0], mid: sorted[1], high: sorted[2] };
  }

  // ---- Shared features (mirror tooling/ml/train_cashflow.py) --------------------------------
  function expectedDay(doc, constants) { return doc.due !== null ? doc.due : doc.issue + constants.default_terms; }
  function timingFeatures(doc, obsDay, prior, medianAmount, constants) {
    const hasDue = doc.due !== null;
    const terms = hasDue ? doc.due - doc.issue : 0;
    const age = obsDay - doc.issue;
    const paid = doc.payments.filter(p => p.day <= obsDay).reduce((sum, p) => sum + p.amount, 0);
    const n = prior.length, k = constants.shrink_k;
    const delay = (prior.reduce((sum, p) => sum + p.delay, 0) + k * constants.population_delay) / (n + k);
    const late = (prior.filter(p => p.delay > 0).length + k * constants.population_late_share) / (n + k);
    return [doc.kind === "sale" ? 1 : 0, Math.log(doc.amount / medianAmount), hasDue ? 1 : 0, terms, age,
      hasDue ? age - terms : 0, Math.min(1, paid / doc.amount), Math.min(n, 20), delay, late];
  }
  function weeklyFeatures(history, horizon, targetStartDay) {
    const h = history.slice(-8);
    const scale = h.reduce((a, b) => a + b, 0) / h.length;
    const lag = k => history.length >= k && scale > 0 ? history[history.length - k] / scale : 1;
    const last4 = history.slice(-4);
    const mean4 = scale > 0 ? last4.reduce((a, b) => a + b, 0) / last4.length / scale : 1;
    const std8 = scale > 0 ? Math.sqrt(h.reduce((s, x) => s + (x - scale) ** 2, 0) / h.length) / scale : 0;
    let monthStart = 0;
    for (let i = 0; i < 7; i++) if (Number(fromDay(targetStartDay + i).slice(8, 10)) <= 7) monthStart++;
    const month = Number(fromDay(targetStartDay + 3).slice(5, 7));
    const angle = 2 * Math.PI * (month - 1) / 12;
    return { x: [lag(1), lag(2), lag(3), lag(4), mean4, std8, horizon, monthStart / 7, Math.sin(angle), Math.cos(angle),
      month === 10 || month === 11 ? 1 : 0, Math.min(history.length, 26)], scale };
  }

  // ---- Records → documents and weekly routine flows -----------------------------------------
  // input: { asOf:"YYYY-MM-DD", postings:[{id,kind,party_id,source_id,amount,refund_amount,day|created_at,
  //          voided,expense_occurrence_id}], payment_dates:[{posting_id,due_date|due_date_day}], parties:[{id,name,kind}] }
  function prepareRecords(input) {
    const asOfDay = toDay(input.asOf);
    const dayOf = row => row.day !== undefined ? asOfDay + row.day : toDay(businessDateOf(row.created_at));
    const rows = (input.postings || []).filter(row => !row.voided && row.kind !== "reversal")
      .map(row => ({ ...row, _day: dayOf(row) })).filter(row => row._day <= asOfDay);
    const children = new Map();
    for (const row of rows) if (row.source_id) {
      if (!children.has(row.source_id)) children.set(row.source_id, []);
      children.get(row.source_id).push(row);
    }
    const dueFor = new Map((input.payment_dates || []).map(d => [d.posting_id,
      d.due_date_day !== undefined ? asOfDay + d.due_date_day : d.due_date ? toDay(d.due_date) : null]));
    const partyName = new Map((input.parties || []).map(p => [p.id, p.name]));
    const docs = [], cashIn = new Map(), cashOut = new Map();
    const add = (map, day, amount) => map.set(day, (map.get(day) || 0) + amount);
    let firstDay = asOfDay; // first routine cash movement (cash sale, same-day purchase or ad-hoc expense)
    for (const row of rows) {
      if (row.kind === "expense" && !row.expense_occurrence_id) { add(cashOut, row._day, Number(row.amount)); firstDay = Math.min(firstDay, row._day); }
      if (row.kind !== "sale" && row.kind !== "purchase") continue;
      const kids = (children.get(row.id) || []).sort((a, b) => a._day - b._day);
      const payments = kids.map(k => ({ day: k._day, amount: Number(k.amount) - Number(k.refund_amount || 0), kind: k.kind }));
      let cumulative = 0, settle = null;
      for (const p of payments) { cumulative += p.amount; if (settle === null && cumulative >= Number(row.amount)) settle = p.day; }
      const sameDay = payments.filter(p => p.day === row._day && (p.kind === "receipt" || p.kind === "payment")).reduce((s, p) => s + p.amount, 0);
      if (sameDay > 0) { add(row.kind === "sale" ? cashIn : cashOut, row._day, sameDay); firstDay = Math.min(firstDay, row._day); }
      if (settle === row._day) continue; // paid at the time of sale/purchase: routine cash, not a credit document
      docs.push({ id: row.id, kind: row.kind, party: row.party_id || "unknown", partyName: partyName.get(row.party_id) || "Unknown party",
        amount: Number(row.amount), issue: row._day, due: dueFor.has(row.id) ? dueFor.get(row.id) : null,
        payments, settle,
        open: Math.max(0, Number(row.amount) - cumulative) });
    }
    const amounts = docs.map(d => d.amount).sort((a, b) => a - b);
    const median = amounts.length ? (amounts.length % 2 ? amounts[(amounts.length - 1) / 2] : (amounts[amounts.length / 2 - 1] + amounts[amounts.length / 2]) / 2) : 1;
    const weeksAvailable = Math.min(26, Math.floor((asOfDay - firstDay) / 7));
    const weekly = map => Array.from({ length: weeksAvailable }, (_, i) => {
      const start = asOfDay - 7 * (weeksAvailable - i);
      let total = 0;
      for (let d = start; d < start + 7; d++) total += map.get(d) || 0;
      return total;
    });
    return { asOfDay, docs, median, weeklyIn: weekly(cashIn), weeklyOut: weekly(cashOut), weeksAvailable };
  }

  function priorFor(records, doc, obsDay, constants) {
    return records.docs.filter(p => p.party === doc.party && p !== doc && p.settle !== null && p.settle < obsDay)
      .map(p => ({ delay: p.settle - expectedDay(p, constants) }));
  }

  function predictDocument(model, records, doc, obsDay) {
    const c = model.constants;
    const x = timingFeatures(doc, obsDay, priorFor(records, doc, obsDay, c), records.median || doc.amount, c);
    const q = quantiles(model.timing, x, "log1p");
    const clamp = v => Math.max(0, v);
    return { x, low: obsDay + Math.round(clamp(q.low)), mid: obsDay + Math.round(clamp(q.mid)), high: obsDay + Math.round(clamp(q.high)),
      history: Math.min(priorFor(records, doc, obsDay, c).length, 99) };
  }

  // Piecewise-linear probability that settlement happens on or before `day`.
  function probabilityBy(prediction, day) {
    const pts = [[prediction.low, 0.1], [prediction.mid, 0.5], [prediction.high, 0.9]];
    if (day < pts[0][0]) return Math.max(0, 0.1 * (1 - (pts[0][0] - day) / Math.max(1, pts[0][0] - prediction.obs)));
    for (let i = 0; i < 2; i++) {
      const [d0, p0] = pts[i], [d1, p1] = pts[i + 1];
      if (day <= d1) return d1 === d0 ? p1 : p0 + (p1 - p0) * (day - d0) / (d1 - d0);
    }
    return Math.min(0.97, 0.9 + 0.07 * Math.min(1, (day - prediction.high) / 30));
  }

  function backtest(model, records) {
    const c = model.constants, rows = [];
    for (const doc of records.docs) {
      if (doc.settle === null) continue;
      if (priorFor(records, doc, doc.issue, c).length === 0 && records.docs.filter(d => d.party === doc.party).length < 2) continue;
      const p = predictDocument(model, records, doc, doc.issue);
      rows.push({ error: Math.abs(p.mid - doc.settle), baseline: Math.abs(Math.max(doc.issue, expectedDay(doc, c)) - doc.settle) });
    }
    if (!rows.length) return { documents: 0 };
    const mean = key => rows.reduce((s, r) => s + r[key], 0) / rows.length;
    return { documents: rows.length, maeDays: mean("error"), baselineMaeDays: mean("baseline") };
  }

  function forecastWeekly(model, records, weeks) {
    if (records.weeksAvailable < model.constants.min_weekly_history) return null;
    const out = { inflow: [], outflow: [] };
    for (const [key, history, group] of [["inflow", records.weeklyIn, model.weekly_in], ["outflow", records.weeklyOut, model.weekly_out]]) {
      for (let h = 1; h <= weeks; h++) {
        const f = weeklyFeatures(history, h, records.asOfDay + 7 * (h - 1));
        if (f.scale <= 0) { out[key].push({ low: 0, mid: 0, high: 0 }); continue; }
        const q = quantiles(group, f.x);
        out[key].push({ low: Math.max(0, q.low * f.scale), mid: Math.max(0, q.mid * f.scale), high: Math.max(0, q.high * f.scale) });
      }
    }
    return out;
  }

  // ---- Combined forecast -------------------------------------------------------------------
  // options: { horizon (days), opening (paise), commitments:[{date, cents, label, source}] }
  function cashflowForecast(model, input, options) {
    const records = prepareRecords(input);
    const horizon = options.horizon || 30, start = records.asOfDay, end = start + horizon - 1;
    const weeks = Math.ceil(horizon / 7);
    const open = records.docs.filter(d => d.open > 0).map(doc => {
      const p = predictDocument(model, records, doc, start);
      p.obs = start;
      return { ...doc, prediction: p, withinHorizon: probabilityBy(p, end),
        committed: doc.due !== null ? doc.due : null };
    }).sort((a, b) => a.prediction.mid - b.prediction.mid || b.open - a.open);
    const weekly = forecastWeekly(model, records, weeks);
    const delta = { mid: new Float64Array(horizon), low: new Float64Array(horizon), high: new Float64Array(horizon) };
    const at = (arr, day, cents) => { if (day >= start && day <= end) arr[day - start] += cents; };
    for (const c of options.commitments || []) { const d = toDay(c.date); for (const k of ["mid", "low", "high"]) at(delta[k], d, c.cents); }
    for (const doc of open) {
      const sign = doc.kind === "sale" ? 1 : -1, p = doc.prediction;
      at(delta.mid, p.mid, sign * doc.open);
      at(delta.high, sign > 0 ? p.low : p.high, sign * doc.open); // early receipts, late payments
      at(delta.low, sign > 0 ? p.high : p.low, sign * doc.open);  // late receipts, early payments
    }
    // Routine weekly flows: the 10th–90th percentile range is about ±1.28 standard deviations.
    // Weekly errors are treated as independent, so the band widens with the square root of time
    // instead of adding every week's extreme.
    const variance = new Float64Array(horizon);
    if (weekly) for (let w = 0; w < weeks; w++) {
      const i = weekly.inflow[w], o = weekly.outflow[w];
      const sigma = Math.hypot((i.high - i.low) / 2.5631, (o.high - o.low) / 2.5631);
      for (let d = 0; d < 7; d++) {
        const day = start + 7 * w + d, net = (i.mid - o.mid) / 7;
        for (const k of ["mid", "low", "high"]) at(delta[k], day, net);
        if (day <= end) variance[day - start] += sigma * sigma / 7;
      }
    }
    const days = [];
    let mid = options.opening, low = options.opening, high = options.opening, spread = 0;
    for (let k = 0; k < horizon; k++) {
      mid += delta.mid[k]; low += delta.low[k]; high += delta.high[k]; spread += variance[k];
      const band = 1.2816 * Math.sqrt(spread);
      days.push({ date: fromDay(start + k), balance: Math.round(mid), low: Math.round(Math.min(low, mid) - band), high: Math.round(Math.max(high, mid) + band) });
    }
    const sum = (rows, pick) => rows.reduce((s, r) => s + pick(r), 0);
    return {
      asOf: input.asOf, end: fromDay(end), horizon, opening: options.opening, days,
      closing: days[days.length - 1], shortfall: days.find(d => d.balance < 0) || null, risk: days.find(d => d.low < 0) || null,
      documents: open.map(doc => ({ id: doc.id, kind: doc.kind, party: doc.partyName, open: doc.open, issue: fromDay(doc.issue),
        due: doc.due !== null ? fromDay(doc.due) : null, low: fromDay(doc.prediction.low), likely: fromDay(doc.prediction.mid),
        high: fromDay(doc.prediction.high), lateDays: doc.due !== null ? doc.prediction.mid - doc.due : null,
        history: doc.prediction.history, withinHorizon: doc.withinHorizon })),
      weekly: weekly && weekly.inflow.map((w, i) => ({ week: fromDay(start + 7 * i), inflow: w, outflow: weekly.outflow[i] })),
      weeksOfHistory: records.weeksAvailable,
      expectedReceipts: sum(open.filter(d => d.kind === "sale" && d.prediction.mid <= end), d => d.open),
      expectedPayments: sum(open.filter(d => d.kind === "purchase" && d.prediction.mid <= end), d => d.open),
      settledDocuments: records.docs.filter(d => d.settle !== null).length,
      liveAccuracy: backtest(model, records),
    };
  }

  const api = { toDay, fromDay, rawPredict, quantiles, timingFeatures, weeklyFeatures, prepareRecords, predictDocument,
    probabilityBy, forecastWeekly, cashflowForecast, backtest };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.sahayCashflowML = api;
})(typeof window !== "undefined" ? window : globalThis);
