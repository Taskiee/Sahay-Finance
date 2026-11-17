const dashboardPages = new Map([
  ["collections-payments", renderCollections], ["stock-reordering", renderReordering], ["profitability", renderProfitability],
]);
const collectionDate = "2026-11-12";
const collectionWeekEnd = "2026-11-19";
const collections = [
  { party: "Meera Stores", ref: "INV-101", due: "2026-11-10", expected: "2026-11-15", cents: 800000 },
  { party: "Asha Retail", ref: "INV-102", due: "2026-11-16", expected: "", cents: 700000 },
  { party: "Patel Traders", ref: "INV-103", due: "2026-11-18", expected: "2026-11-18", cents: 500000 },
];
const payments = [
  { party: "City Packaging", ref: "BILL-201", due: "2026-11-09", cents: 500000 },
  { party: "Gupta Traders", ref: "BILL-202", due: "2026-11-17", cents: 2000000 },
];
const collectionView = { tab: "collect", filter: "All", search: "" };
const confirmedForecastReceipts = new Map();

function dashboardCards(entries) {
  return `<div class="forecast-summary">${entries.map(([label, value]) =>
    `<div class="panel">${label}<strong>${value}</strong></div>`).join("")}</div>`;
}

function dashboardTable(columns, rows) {
  return `<div class="scroll dashboard-table"><table><thead><tr>${columns.map(label => `<th scope="col">${label}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function dashboardPanel(title, route, content) {
  return `<section class="panel forecast-drawer"><div class="title"><h2>${title}</h2><a class="button" href="#${route}" aria-label="Close panel">×</a></div>${content}</section>`;
}

function collectionStatus(record) {
  return record.due < collectionDate ? "Overdue" : record.due <= collectionWeekEnd ? "Due in 7 days" : "Upcoming";
}

function renderCollections(mode, key) {
  const route = "collections-payments";
  const active = collectionView.tab === "collect" ? collections : payments;
  const collecting = active === collections;
  const record = active.find(row => row.ref === key);
  const confirming = mode === "confirm" && collecting && record;
  const total = (rows, status) => forecastMoney(rows.filter(row => collectionStatus(row) === status).reduce((sum, row) => sum + row.cents, 0));
  const tabs = [["collect", "To Collect"], ["pay", "To Pay"]].map(([tab, label]) =>
    `<button data-collection-tab="${tab}" aria-pressed="${tab === collectionView.tab}">${label}</button>`).join("");
  const filters = ["All", "Overdue", "Due in 7 days"].map(filter =>
    `<button data-collection-filter="${filter}" aria-pressed="${filter === collectionView.filter}">${filter}</button>`).join("");
  const panel = confirming ? dashboardPanel("Confirm Expected Collection", route, `
    <p><strong>${record.party}</strong> · ${record.ref} · ${forecastMoney(record.cents)} outstanding</p>
    <form id="confirm-collection"><label>Expected collection date<input name="expected" type="date" min="${collectionDate}" value="${record.expected || "2026-11-17"}" required></label>
    <label>Note<textarea name="note" maxlength="300">${escape(record.note || "")}</textarea></label>
    <p>The expected date updates Scenario Analysis. The original invoice due date stays as issued.</p>
    <button class="primary">Save Expected Date</button></form>`) : mode === "view" && record ? dashboardPanel(collecting ? "Sample invoice" : "Sample supplier bill", route, `
    <p><strong>${record.ref}</strong> · ${record.party}</p><p>Original due date · ${forecastDate(record.due)}</p>
    <p>Outstanding · ${forecastMoney(record.cents)}</p>${record.note ? `<p>${escape(record.note)}</p>` : ""}`) : "";
  workspace.innerHTML = `<div class="forecast-layout"><div>${pageTitle("Collections & Payments")}
    <div class="panel">Who do I need to follow up with or pay this week? <span class="muted"> · Sample data as of 12 November</span></div>
    ${dashboardCards([["Overdue to collect", total(collections, "Overdue")], ["Due to collect in 7 days", total(collections, "Due in 7 days")],
      ["Overdue to pay", total(payments, "Overdue")], ["Due to pay in 7 days", total(payments, "Due in 7 days")]])}
    <div class="panel filters">${tabs}<label>Search party<input id="collection-search" type="search" value="${escape(collectionView.search)}"></label>${filters}</div>
    <div class="panel" id="collection-rows"></div></div>${panel}</div>`;
  function renderRows() {
    const rows = active.filter(row => row.party.toLowerCase().includes(collectionView.search.toLowerCase())
      && (collectionView.filter === "All" || collectionStatus(row) === collectionView.filter));
    workspace.querySelector("#collection-rows").innerHTML = rows.length ? dashboardTable(
      ["Party", collecting ? "Invoice" : "Bill", "Due date", "Outstanding", ...(collecting ? ["Expected collection"] : []), "Status", "Action"],
      rows.map(row => [row.party, `<a href="#${route}/view/${row.ref}">${row.ref}</a>`, forecastDate(row.due), forecastMoney(row.cents),
        ...(collecting ? [row.expected ? forecastDate(row.expected) : "Unconfirmed"] : []), collectionStatus(row),
        collecting ? buttonLink(route + "/confirm/" + row.ref, row.expected ? "Edit expected date" : "Confirm collection date")
          : buttonLink(route + "/view/" + row.ref, "View bill")])) : "<p>No matching records.</p>";
  }
  renderRows();
  workspace.querySelector("#collection-search").addEventListener("input", event => {
    collectionView.search = event.target.value.trim();
    renderRows();
  });
  for (const button of workspace.querySelectorAll("[data-collection-tab], [data-collection-filter]")) button.addEventListener("click", () => {
    if (button.dataset.collectionTab) collectionView.tab = button.dataset.collectionTab;
    else collectionView.filter = button.dataset.collectionFilter;
    if (mode) location.hash = route;
    else renderCollections();
  });
  workspace.querySelector("#confirm-collection")?.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    record.expected = data.get("expected");
    record.note = data.get("note");
    confirmedForecastReceipts.set(record.ref, { date: record.expected, name: record.party + " · " + record.ref, source: "Owner-confirmed expected receipt", cents: record.cents });
    location.hash = route;
  });
}

const reorderItems = [
  { id: "oil", name: "Cooking Oil 1 L", category: "Grocery", onHand: 6, minimum: 10, sold: 24, reorder: 20, cents: 15000 },
  { id: "rice", name: "Rice 5 kg", category: "Grocery", onHand: 3, minimum: 5, sold: 12, reorder: 10, cents: 35000 },
  { id: "spice", name: "Spice Mix", category: "Grocery", onHand: 4, minimum: 8, sold: 10, reorder: 12, cents: null },
  { id: "cleaner", name: "Floor Cleaner", category: "Household", onHand: 18, minimum: 5, sold: 1, reorder: 0, cents: 12000 },
];
const reorderView = { tab: "low", search: "", category: "" };

function renderReordering(mode, key) {
  const route = "stock-reordering";
  const item = reorderItems.find(row => row.id === key);
  const low = reorderItems.filter(row => row.onHand < row.minimum);
  const slow = reorderItems.filter(row => row.sold <= 2);
  const value = reorderItems.reduce((sum, row) => sum + row.onHand * (row.cents ?? 0), 0);
  const panel = mode === "review" && item && item.cents !== null ? dashboardPanel("Review Reorder", route, `
    <p><strong>${item.name}</strong></p><form id="review-reorder"><label>Reorder quantity<input name="quantity" type="number" min="1" max="100000" value="${item.reorder}" required></label>
    <p>Unit cost · ${forecastMoney(item.cents)}</p><label>Proposed payment date<input name="date" type="date" min="2026-11-01" value="2026-11-20" required></label>
    <p>Total · <strong id="reorder-total">${forecastMoney(item.reorder * item.cents)}</strong></p>
    <button class="primary">Test in Scenario Analysis</button></form>`) : mode === "item" && item ? dashboardPanel("Sample Item", route,
    `<p><strong>${item.name}</strong> · ${item.category}</p><p>On hand · ${item.onHand}</p><p>Unit cost · ${item.cents === null ? "Cost missing" : forecastMoney(item.cents)}</p>`) : "";
  workspace.innerHTML = `<div class="forecast-layout"><div>${pageTitle("Stock & Reordering")}<div class="panel">Last 30 days · Sample data</div>
    ${dashboardCards([["Low-stock items", low.length], ["Slow-moving items", slow.length], ["Stock value · known costs", forecastMoney(value)],
      ["Proposed reorder · known costs", forecastMoney(low.reduce((sum, row) => sum + row.reorder * (row.cents ?? 0), 0))]])}
    <div class="panel filters"><button data-stock-tab="low" aria-pressed="${reorderView.tab === "low"}">Low Stock</button>
    <button data-stock-tab="slow" aria-pressed="${reorderView.tab === "slow"}">Slow-Moving Stock</button>
    <label>Search items<input id="reorder-search" type="search" value="${escape(reorderView.search)}"></label>
    ${selectField("Category", "reorder-category", [["", "All categories"], ["Grocery", "Grocery"], ["Household", "Household"]], reorderView.category)}</div>
    <div class="panel" id="reorder-rows"></div></div>${panel}</div>`;
  function renderRows() {
    const rows = (reorderView.tab === "low" ? low : slow).filter(row => row.name.toLowerCase().includes(reorderView.search.toLowerCase())
      && (!reorderView.category || row.category === reorderView.category));
    workspace.querySelector("#reorder-rows").innerHTML = rows.length ? dashboardTable(
      ["Item", "On hand", "Minimum stock", "Units sold", "Proposed reorder", "Unit cost", "Reorder cost", "Action"],
      rows.map(row => [`<a href="#${route}/item/${row.id}">${row.name}</a>`, row.onHand, row.minimum, row.sold, row.reorder,
        row.cents === null ? "Cost missing" : forecastMoney(row.cents), row.cents === null ? "—" : forecastMoney(row.cents * row.reorder),
        row.cents !== null && row.reorder ? buttonLink(route + "/review/" + row.id, "Review Reorder") : "—"])) : "<p>No matching items.</p>";
  }
  renderRows();
  workspace.querySelector("#reorder-search").addEventListener("input", event => { reorderView.search = event.target.value.trim(); renderRows(); });
  workspace.querySelector('[name="reorder-category"]').addEventListener("change", event => { reorderView.category = event.target.value; renderRows(); });
  for (const button of workspace.querySelectorAll("[data-stock-tab]")) button.addEventListener("click", () => {
    reorderView.tab = button.dataset.stockTab;
    if (mode) location.hash = route;
    else renderReordering();
  });
  const form = workspace.querySelector("#review-reorder");
  form?.addEventListener("input", () => {
    workspace.querySelector("#reorder-total").textContent = form.elements.quantity.validity.valid
      ? forecastMoney(form.elements.quantity.valueAsNumber * item.cents) : "—";
  });
  form?.addEventListener("submit", event => {
    event.preventDefault();
    forecastView.preview = { name: item.name + " reorder", source: "Owner assumption", date: form.elements.date.value, cents: -form.elements.quantity.valueAsNumber * item.cents, additive: true };
    forecastView.panel = "compare";
    location.hash = "scenario-analysis";
  });
}

const profitItems = [
  { id: "oil", name: "Cooking Oil 1 L", units: 120, sales: 2400000, cost: 1600000 },
  { id: "rice", name: "Rice 5 kg", units: 36, sales: 1800000, cost: 1200000 },
  { id: "spice", name: "Spice Mix", units: 20, sales: 200000, cost: null },
];
const profitView = { sort: "Gross profit", period: "This Month" };

function renderProfitability(mode, key) {
  const route = "profitability";
  const rows = profitView.period === "This Month" ? profitItems : [];
  const verified = rows.filter(row => row.cost !== null);
  const item = rows.find(row => row.id === key);
  const gross = row => row.sales - row.cost;
  const sales = verified.reduce((sum, row) => sum + row.sales, 0);
  const cost = verified.reduce((sum, row) => sum + row.cost, 0);
  const margin = (net, spend) => net ? ((net - spend) / net * 100).toFixed(1) + "%" : "—";
  const ranked = [...verified].sort((left, right) => gross(right) - gross(left));
  const sorted = [...rows].sort((left, right) => profitView.sort === "Product" ? left.name.localeCompare(right.name)
    : profitView.sort === "Net sales" ? right.sales - left.sales
      : (right.cost === null ? -Infinity : gross(right)) - (left.cost === null ? -Infinity : gross(left)));
  const pending = rows.filter(row => row.cost === null).reduce((sum, row) => sum + row.sales, 0);
  const panel = mode === "detail" && item ? dashboardPanel(item.cost === null ? "Review Item Cost" : "Product Profit Detail", route, `
    <p><strong>${item.name}</strong></p>${item.cost === null ? "<p>Cost missing in the sample records.</p>"
      : `<p>${forecastMoney(item.sales)} net sales − ${forecastMoney(item.cost)} cost of goods sold = <strong>${forecastMoney(gross(item))} gross profit</strong></p>`}
    <p><a href="${reportLink("Sale")}">Open Sales Report</a></p><p><a href="${reportLink("Stock summary")}">Open Stock Summary</a></p>
    <p class="muted">The product figures shown here are illustrative.</p>`) : "";
  workspace.innerHTML = `<div class="forecast-layout"><div>${pageTitle("Profitability")}
    <div class="panel filters">${selectField("Date range", "profit-period", [["This Month", "This Month"], ["Last Month", "Last Month"]], profitView.period)}
    <span>Items with verified costs · Sample data</span></div>
    ${dashboardCards([["Net sales", forecastMoney(sales)], ["Cost of goods sold", forecastMoney(cost)], ["Gross profit", forecastMoney(sales - cost)], ["Gross margin", margin(sales, cost)]])}
    ${pending ? `<div class="panel forecast-alert">${forecastMoney(pending)} in sales awaits cost verification.</div>` : ""}
    <div class="panel"><strong>Gross profit by product</strong>${ranked.map(row => `<p>${row.name} · ${forecastMoney(gross(row))}</p>
      <div class="profit-bar" style="width:${gross(row) / gross(ranked[0]) * 100}%" aria-hidden="true"></div>`).join("") || "<p>No sample activity for this period.</p>"}</div>
    <div class="panel">${selectField("Sort by", "profit-sort", ["Gross profit", "Net sales", "Product"].map(sort => [sort, sort]), profitView.sort)}
    ${dashboardTable(["Product", "Units sold", "Net sales", "Cost of goods sold", "Gross profit", "Gross margin", "Cost status"], sorted.map(row => [
      `<a href="#${route}/detail/${row.id}">${row.name}</a>`, row.units, forecastMoney(row.sales), row.cost === null ? "—" : forecastMoney(row.cost),
      row.cost === null ? "—" : forecastMoney(gross(row)), row.cost === null ? "—" : margin(row.sales, row.cost),
      row.cost === null ? buttonLink(route + "/detail/" + row.id, "Review item cost") : "Verified"]))}</div></div>${panel}</div>`;
  workspace.querySelector('[name="profit-period"]').addEventListener("change", event => {
    profitView.period = event.target.value;
    if (mode) location.hash = route;
    else renderProfitability();
  });
  workspace.querySelector('[name="profit-sort"]').addEventListener("change", event => { profitView.sort = event.target.value; renderProfitability(mode, key); });
}
