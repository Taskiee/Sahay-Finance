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
function liveDashboardModel(snapshot, asOf = businessDate(), horizon = 30) {
  const remaining = posting => liveDocumentRemaining(posting, snapshot.postings);
  const dues = snapshot.postings.filter(row => ["sale", "purchase"].includes(row.kind) && remaining(row) > 0).map(row => {
    const dates = snapshot.payment_dates.find(date => date.posting_id === row.id);
    return { ...row, open: remaining(row), party: snapshot.parties.find(party => party.id === row.party_id)?.name || "Unknown party",
      due: dates?.due_date, expected: dates?.expected_date, note: dates?.note || "" };
  });
  const end = addBusinessDays(asOf, horizon - 1);
  const events = dues.filter(row => row.expected || row.due).map(row => ({
    id: row.id, label: row.party + " · " + row.id.slice(0, 8), date: row.expected || row.due,
    cents: row.kind === "sale" ? row.open : -row.open, source: row.expected ? "Expected payment date" : "Invoice/bill due date",
    route: (row.kind === "sale" ? "invoice" : "bill") + "/view/" + row.id,
  }));
  for (const plan of snapshot.cash_plans) events.push({ id: plan.id, label: plan.label, date: plan.payment_date,
    cents: plan.direction === "in" ? Number(plan.amount) : -Number(plan.amount), scenario: plan.scenario, source: "Owner assumption" });
  const opening = Number(snapshot.balances.cash || 0) + Number(snapshot.balances.bank || 0);
  function forecast(includeScenario) {
    const included = events.filter(event => (includeScenario || !event.scenario) && event.date >= asOf && event.date <= end)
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
      payments: -included.filter(event => event.cents < 0).reduce((sum, event) => sum + event.cents, 0) };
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
  return { asOf, end, opening, dues, events, base: forecast(false), scenario: forecast(true), products,
    overdue: events.filter(event => event.date < asOf && !event.scenario), missing: dues.filter(row => !row.expected && !row.due) };
}
if (typeof module !== "undefined") module.exports = { businessDate, addBusinessDays, liveDashboardModel };
