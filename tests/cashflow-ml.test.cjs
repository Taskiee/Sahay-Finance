const assert = require("node:assert/strict");
const path = require("node:path");
require(path.join(__dirname, "..", "ml", "cashflow-model.js"));
require(path.join(__dirname, "..", "ml", "demo-shop.js"));
const ml = require(path.join(__dirname, "..", "cashflow-ml.js"));
const vectors = require(path.join(__dirname, "fixtures", "ml-vectors.json"));
const model = globalThis.SAHAY_CASHFLOW_MODEL, demo = globalThis.SAHAY_CASHFLOW_DEMO;

// 1. JavaScript tree evaluation reproduces scikit-learn's raw predictions.
for (const [group, key] of [[model.timing, "timing"], [model.weekly_in, "weekly_in"]]) {
  const { x, raw } = vectors[key];
  let worst = 0;
  x.forEach((row, i) => group.models.forEach((m, q) => { worst = Math.max(worst, Math.abs(ml.rawPredict(m, row) - raw[q][i])); }));
  assert.ok(worst < 1e-3, key + " parity drift " + worst);
}

// 2. Model metadata states synthetic training and beats the simple baselines it reports.
assert.match(model.trained_on, /Synthetic/);
const ev = model.evaluation;
assert.ok(ev.timing.at_issue.mae_days < ev.timing.at_issue.baseline_mae_days);
assert.ok(ev.weekly_in.wape < ev.weekly_in.wape_last_week);

// 3. Feature definitions behave as documented.
const constants = model.constants;
const doc = { kind: "sale", amount: 10000, issue: 100, due: 115, payments: [{ day: 105, amount: 4000 }] };
const f = ml.timingFeatures(doc, 120, [{ delay: 10 }, { delay: -2 }], 10000, constants);
assert.deepEqual(f.slice(0, 8), [1, 0, 1, 15, 20, 5, 0.4, 2]);
assert.ok(Math.abs(f[8] - (8 + 3 * constants.population_delay) / 5) < 1e-12);

// 4. Records: a cash sale is routine inflow, a credit invoice becomes an open document.
const asOf = "2026-12-01";
const day = n => ml.fromDay(ml.toDay(asOf) + n) + "T06:00:00Z";
const records = ml.prepareRecords({ asOf, parties: [{ id: "p1", name: "Meera Stores" }], payment_dates: [{ posting_id: "inv", due_date: "2026-12-10" }],
  postings: [
    { id: "cash", kind: "sale", amount: 5000, created_at: day(-3) }, { id: "r1", kind: "receipt", source_id: "cash", amount: 5000, created_at: day(-3) },
    { id: "inv", kind: "sale", party_id: "p1", amount: 60000, created_at: day(-5) }, { id: "r2", kind: "receipt", source_id: "inv", amount: 25000, created_at: day(-2) },
    { id: "void", kind: "sale", party_id: "p1", amount: 999, created_at: day(-1), voided: true },
    { id: "exp", kind: "expense", amount: 700, created_at: day(-1) }, { id: "plan", kind: "expense", amount: 900, created_at: day(-1), expense_occurrence_id: "o" },
  ] });
assert.equal(records.docs.length, 1);
assert.equal(records.docs[0].open, 35000);
assert.equal(records.docs[0].due, ml.toDay("2026-12-10"));

// 5. Demo shop: full forecast with sensible output.
const result = ml.cashflowForecast(model, { asOf, postings: demo.postings, payment_dates: demo.payment_dates, parties: demo.parties },
  { horizon: 91, opening: demo.opening_balance, commitments: [{ date: "2026-12-05", cents: -100000, label: "Rent" }] });
assert.equal(result.days.length, 91);
assert.ok(result.weeksOfHistory >= 20);
assert.ok(result.documents.length > 0);
for (const row of result.documents) assert.ok(row.low <= row.likely && row.likely <= row.high && row.likely >= asOf);
for (const d of result.days) assert.ok(d.low <= d.balance + 1 && d.balance <= d.high + 1, "band ordering " + d.date);
assert.equal(result.weekly.length, 13);
assert.ok(result.liveAccuracy.documents > 10);
const actual = demo.actual_future.weekly_in.reduce((a, b) => a + b, 0), predicted = result.weekly.reduce((a, w) => a + w.inflow.mid, 0);
assert.ok(Math.abs(predicted - actual) / actual < 0.35, "demo inflow within 35% over 13 weeks");

// 6. Too little history: weekly model declines rather than guessing.
const short = ml.cashflowForecast(model, { asOf, postings: [{ id: "a", kind: "sale", amount: 100, created_at: day(-3) }] }, { horizon: 30, opening: 0 });
assert.equal(short.weekly, null);
assert.equal(short.days.length, 30);
console.log("cashflow-ml tests passed");
