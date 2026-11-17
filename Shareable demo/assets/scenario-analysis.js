const forecastOpening = 1800000;
const forecastEnd = "2026-11-30";
const forecastEvents = [
  { date: "2026-11-05", name: "Customer collection", source: "Estimated receipt", cents: 1200000 },
  { date: "2026-11-10", name: "Supplier bill", source: "Scheduled payment", cents: -2000000 },
  { date: "2026-11-15", name: "Rent", source: "Scheduled payment", cents: -800000 },
  { date: "2026-11-20", name: "Planned stock purchase", source: "Owner assumption", cents: -700000 },
];
const basePurchase = forecastEvents.at(-1);
const examplePurchase = { ...basePurchase, date: "2026-12-03" };
const forecastView = { panel: "", weekly: false, applied: null, preview: examplePurchase };

function calculateForecast(events) {
  const rows = events.filter(row => row.date <= forecastEnd).sort((left, right) => left.date.localeCompare(right.date));
  let balance = forecastOpening;
  let index = 0;
  const daily = Array.from({ length: 30 }, (_, offset) => {
    const date = "2026-11-" + String(offset + 1).padStart(2, "0");
    while (index < rows.length && rows[index].date <= date) balance += rows[index++].cents;
    return { date, balance };
  });
  return { daily, closing: balance, shortfall: daily.find(day => day.balance < 0) };
}

const forecastMoney = cents => (cents < 0 ? "−" : "") + "₹" + (Math.abs(cents) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const forecastDate = date => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(date));
function scenarioEvents(events, purchase) {
  return [...events.filter(event => purchase.additive || event !== basePurchase), purchase];
}

function forecastChart(baseForecast, scenario) {
  const base = baseForecast.daily;
  const balances = [...base, ...(scenario?.daily ?? [])].map(day => day.balance);
  const lowest = Math.min(-1000000, ...balances);
  const highest = Math.max(3500000, ...balances);
  const x = index => 84 + index * 30;
  const y = cents => 12 + (highest - cents) * 150 / (highest - lowest);
  const tickDays = forecastView.weekly ? [0, 6, 13, 20, 27, 29] : [0, 4, 9, 14, 19, 24, 29];
  const chartDays = forecastView.weekly ? tickDays : base.map((_, index) => index);
  const path = days => chartDays.map((index, position) => position
    ? `H${x(index)} V${y(days[index].balance)}`
    : `M${x(index)} ${y(days[index].balance)}`).join(" ");
  const shortfallIndex = base.indexOf(baseForecast.shortfall);
  return `<svg class="forecast-chart" viewBox="0 0 1000 194" role="img" aria-label="Base closing balance ${forecastMoney(baseForecast.closing)}.${scenario ? " Scenario closing balance " + forecastMoney(scenario.closing) + "." : ""}">
    ${[3000000, 2000000, 1000000, 0, lowest].map(cents => `<path d="M84 ${y(cents)}H954" stroke="${cents === 0 ? "#65748c" : "#dce3eb"}" stroke-dasharray="${cents === 0 ? "5 4" : "none"}"/><text x="74" y="${y(cents) + 4}" text-anchor="end" fill="#344057">${forecastMoney(cents)}</text>`).join("")}
    <path d="${path(base)}" fill="none" stroke="#172b55" stroke-width="3"/>
    ${scenario ? `<path d="${path(scenario.daily)}" fill="none" stroke="#176bc4" stroke-width="3" stroke-dasharray="7 5"/>` : ""}
    ${baseForecast.shortfall ? `<circle cx="${x(shortfallIndex)}" cy="${y(baseForecast.shortfall.balance)}" r="5" fill="#c91f49"><title>First shortfall on ${forecastDate(baseForecast.shortfall.date)}</title></circle>` : ""}
    ${tickDays.map(index => `<text x="${x(index)}" y="188" text-anchor="middle" fill="#344057">${index + 1} Nov</text>`).join("")}
  </svg>`;
}

function renderScenarioAnalysis() {
  const events = [...forecastEvents, ...confirmedForecastReceipts.values()];
  const inPeriod = events.filter(row => row.date <= forecastEnd).sort((left, right) => left.date.localeCompare(right.date));
  const baseForecast = calculateForecast(inPeriod);
  const comparing = forecastView.panel === "compare";
  const purchase = comparing ? forecastView.preview : forecastView.applied;
  const scenario = purchase ? calculateForecast(scenarioEvents(events, purchase)) : null;
  const shortfall = baseForecast.shortfall;
  const total = incoming => inPeriod.filter(row => incoming ? row.cents > 0 : row.cents < 0).reduce((sum, row) => sum + Math.abs(row.cents), 0);
  let balance = forecastOpening;
  const rows = inPeriod.map((row, index) => {
    balance += row.cents;
    return `<tr id="forecast-entry-${index}" tabindex="-1"><td>${forecastDate(row.date)}</td><td>${row.name}</td><td>${row.source}</td>
      <td>${row.cents > 0 ? "+" : ""}${forecastMoney(row.cents)}</td><td>${forecastMoney(balance)}</td></tr>`;
  }).join("");
  workspace.innerHTML = `<div class="forecast-layout"><div>
    <div class="panel title"><div><h1>Cash Flow Forecast</h1><p>See when cash may run short and compare a change before you commit.</p></div>
    <button class="primary" data-forecast="compare">Compare Scenario</button></div>
    <div class="panel filters"><strong>Next 30 days</strong><span>1–30 November · Sample data</span>
    <button data-forecast="daily" aria-pressed="${!forecastView.weekly}">Daily</button><button data-forecast="weekly" aria-pressed="${forecastView.weekly}">Weekly</button></div>
    <div class="forecast-summary">${[["Opening available cash", forecastOpening], ["Expected receipts", total(true)], ["Expected payments", total(false)], ["Projected closing balance", baseForecast.closing]].map(([label, value]) => `<div class="panel">${label}<strong>${forecastMoney(value)}</strong></div>`).join("")}</div>
    ${shortfall ? `<div class="panel title forecast-alert"><strong>Projected shortfall of ${forecastMoney(-shortfall.balance)} on ${forecastDate(shortfall.date)}</strong>
    <button data-forecast="explain">Why am I short?</button></div>` : '<div class="panel">No projected shortfall in this period.</div>'}
    <div class="panel"><strong>Projected cash balance</strong>${forecastView.weekly ? " · Week-end balances" : ""}${forecastChart(baseForecast, scenario)}
    ${scenario ? `<p>Solid navy · Base case &nbsp; | &nbsp; Dashed blue · Scenario closes at ${forecastMoney(scenario.closing)}${purchase.date > forecastEnd ? " · " + forecastMoney(-purchase.cents) + " deferred to " + forecastDate(purchase.date) : ""}</p>` : ""}</div>
    <div class="panel"><strong>Expected receipts and payments</strong><div class="scroll"><table><thead><tr>
    <th>Date</th><th>Description</th><th>Source</th><th>Amount</th><th>Balance after transaction</th></tr></thead><tbody>${rows}</tbody></table></div></div>
    </div>${comparing ? `<section class="panel forecast-drawer"><div class="title"><h1>Compare Scenario</h1>
    <button data-forecast="close" aria-label="Close panel">×</button></div>
    <p><strong>${purchase.name}</strong>${purchase.additive ? " · Additional proposed purchase" : ""}</p><form id="forecast-form">
    <label>Payment date<input name="date" type="date" min="2026-11-01" max="9999-12-31" value="${purchase.date}" required></label>
    <label>Amount (INR)<input name="amount" type="number" min="0" max="100000000" step="0.01" value="${-purchase.cents / 100}" required></label>
    <p id="forecast-deferred">${purchase.date > forecastEnd ? forecastMoney(-purchase.cents) + " deferred beyond the forecast period." : ""}</p>
    <p>At 30 November</p><p>Base case <strong>${forecastMoney(baseForecast.closing)}</strong></p>
    <p>Scenario <strong id="forecast-closing" aria-live="polite">${forecastMoney(scenario.closing)}</strong></p>
    <button class="primary">Apply Scenario</button> <button type="button" data-forecast="reset">Reset</button></form></section>` : ""}</div>`;
  for (const button of workspace.querySelectorAll("[data-forecast]")) button.addEventListener("click", () => {
    const action = button.dataset.forecast;
    if (action === "explain") {
      openSahayChat("Why am I projected to run short?", button);
      return;
    }
    if (action === "compare") {
      forecastView.preview = forecastView.applied ?? examplePurchase;
      forecastView.panel = "compare";
    } else if (action === "daily" || action === "weekly") forecastView.weekly = action === "weekly";
    else if (action === "reset") {
      forecastView.preview = basePurchase;
      forecastView.applied = null;
    } else forecastView.panel = action === "close" ? "" : action;
    renderScenarioAnalysis();
    const focus = action === "compare" ? '#forecast-form input' : action === "close" ? '[data-forecast="compare"]' : '[data-forecast="' + action + '"]';
    workspace.querySelector(focus)?.focus({ preventScroll: true });
  });
  if (!comparing) return;
  const form = workspace.querySelector("#forecast-form");
  form.addEventListener("input", () => {
    if (!form.checkValidity()) return;
    forecastView.preview = { ...forecastView.preview, date: form.elements.date.value, cents: -Math.round(form.elements.amount.valueAsNumber * 100) };
    const updated = calculateForecast(scenarioEvents(events, forecastView.preview));
    workspace.querySelector("#forecast-closing").textContent = forecastMoney(updated.closing);
    workspace.querySelector("#forecast-deferred").textContent = forecastView.preview.date > forecastEnd
      ? forecastMoney(-forecastView.preview.cents) + " deferred beyond the forecast period." : "";
    workspace.querySelector(".forecast-chart").outerHTML = forecastChart(baseForecast, updated);
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    forecastView.applied = forecastView.preview;
    forecastView.panel = "";
    renderScenarioAnalysis();
    workspace.querySelector('[data-forecast="compare"]')?.focus();
  });
}
