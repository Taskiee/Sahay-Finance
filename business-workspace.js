const businessRoutes = new Set(["home", "scenario-analysis", "parties", "items", "banks", "cash", "cheques", "loans", "whatsapp", "google-profile"]);
const shopHistory = replayReference(referenceSteps);
const shopClosing = shopHistory.at(-1);
const businessParties = [
  { id: "customer", name: "Meera Stores", type: "To Receive", postedDue: shopClosing.receivables },
  { id: "supplier", name: "Gupta Traders", type: "To Pay", postedDue: shopClosing.payables },
];
const businessItems = [
  { id: "item-a", name: "Item A", type: "Product", code: "ITEM-A", unit: "Pieces", purchase: 100, sale: 200, postedQty: shopClosing.units, postedValue: shopClosing.inventory },
];
const businessBanks = [];
const bankTransfers = [];
const cashAdjustments = [];
const stockAdjustments = [];
const demoCheques = [];
const demoLoans = [];

const amount = value => Math.round(Number(value || 0) * 100);
const partyBalance = party => (amount(party.opening) + amount(party.postedDue)) / 100;
const stockChanges = item => stockAdjustments.filter(change => change.item === item.id);
const itemQuantity = item => Math.round(((item.postedQty ?? 0) + Number(item.opening || 0)
  + stockChanges(item).reduce((sum, change) => sum + change.quantity, 0)) * 1000) / 1000;
const itemStockValue = item => ((item.postedValue ?? 0) + Number(item.opening || 0) * Number(item.openingCost || 0)
  + stockChanges(item).reduce((sum, change) => sum + change.quantity * change.cost, 0));
const cashBalance = () => (amount(shopClosing.cash) + cashAdjustments.reduce((sum, row) => sum + row.cents, 0)
  - bankTransfers.reduce((sum, row) => sum + row.cents, 0)) / 100;
const bankBalance = bank => (amount(bank.opening) + bankTransfers.filter(row => row.bank === bank.id).reduce((sum, row) => sum + row.cents, 0)) / 100;

function partyActivity(party) {
  const rows = [];
  if (Number(party.opening)) rows.push(["Opening balance", "—", party.date || today, money(party.opening)]);
  if (party.id === "customer") rows.push(["Sale", "INV-1", today, money(600)], ["Payment-In", "REC-1", today, money(250)], ["Credit Note", "RET-1", today, money(200)]);
  if (party.id === "supplier") rows.push(["Purchase", "BILL-1", today, money(1000)], ["Payment-Out", "PAY-1", today, money(1000)]);
  return rows;
}

function cashFlowRows() {
  const opening = shopHistory[0].cash + businessBanks.reduce((sum, bank) => sum + Number(bank.opening || 0), 0);
  const bank = businessBanks.reduce((sum, record) => sum + bankBalance(record), 0);
  return [["Opening funds", money(opening)], ["Net movement", money(cashBalance() + bank - opening)],
    ["Closing cash", money(cashBalance())], ["Closing bank", money(bank)], ["Closing funds", money(cashBalance() + bank)]];
}

function bankActivity(bank) {
  return [["Opening balance", bank.date, money(bank.opening)], ...bankTransfers.filter(row => row.bank === bank.id)
    .map(row => [row.cents > 0 ? "Cash deposit" : "Cash withdrawal", row.date, money(row.cents / 100)])];
}

function bankStatementRows() {
  return businessBanks.flatMap(bank => bankActivity(bank).map(row => [bank.name, ...row]));
}

function buttonLink(path, label, primary = false) {
  return `<a class="button${primary ? " primary" : ""}" href="#${path}">${label}</a>`;
}

function pageTitle(title, actions = "") {
  return `<div class="panel title"><h1>${title}</h1><div class="filters">${actions}</div></div>`;
}

function field(label, name, value = "", type = "text", rules = "") {
  return `<label>${label}<input name="${name}" type="${type}" value="${escape(value)}" ${rules}></label>`;
}

function selectField(label, name, options, current = "") {
  return `<label>${label}<select name="${name}">${options.map(([key, title]) =>
    `<option value="${escape(key)}"${key === current ? " selected" : ""}>${escape(title)}</option>`).join("")}</select></label>`;
}

function businessForm(route, title, fields, save) {
  workspace.innerHTML = pageTitle(title, buttonLink(route, "Back"))
    + `<form class="panel" id="business-editor"><div class="field-grid">${fields}</div>
      <p class="error" role="alert"></p><button class="save">Save</button></form>`;
  const form = workspace.querySelector("#business-editor");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const data = Object.fromEntries(Array.from(new FormData(form), ([name, value]) => [name, value.trim()]));
    const result = await changeWorkspace(() => save(data));
    if (typeof result === "string") form.querySelector("[role=alert]").textContent = result;
    else location.hash = result?.route ?? route;
  });
}

function recordsLayout(route, records, selected, queryLabel, caption, detail) {
  return `<div class="record-layout"><div class="panel record-list">
    <label>${queryLabel}<input type="search" id="record-search"></label>
    ${records.map(record => `<a href="#${route}/view/${record.id}" ${record === selected ? 'aria-current="page"' : ""}>
      <span>${escape(record.name)}</span><span>${escape(caption(record))}</span></a>`).join("")}
    <p id="no-records" hidden>No matching records.</p></div><div>${detail}</div></div>`;
}

function enableRecordSearch() {
  const search = workspace.querySelector("#record-search");
  const rows = [...workspace.querySelectorAll(".record-list a")];
  search.addEventListener("input", () => {
    const query = search.value.trim().toLowerCase();
    for (const row of rows) row.hidden = !row.textContent.toLowerCase().includes(query);
    workspace.querySelector("#no-records").hidden = rows.some(row => !row.hidden);
  });
}

function renderHome(snapshot) {
  const total = type => snapshot ? (type === "To Receive" ? Number(snapshot.balances.receivable || 0) : -Number(snapshot.balances.payable || 0)) / 100
    : businessParties.filter(party => party.type === type).reduce((sum, party) => sum + partyBalance(party), 0);
  workspace.innerHTML = `<div class="home-layout"><div>
    <div class="cards"><div class="panel">Total Receivable<strong>${money(total("To Receive"))}</strong><a href="#parties/view/customer">View customer dues</a></div>
    <div class="panel">Total Payable<strong>${money(total("To Pay"))}</strong><a href="#parties/view/supplier">View supplier dues</a></div></div>
    <div class="panel"><div class="title"><h1>Total Sale</h1><label>Period<select id="sales-period"><option>This Month</option><option>Last Month</option><option>All Time</option></select></label></div>
      <p><strong id="sales-total"></strong></p><div id="sales-chart"></div></div>
    <div class="panel"><div class="title"><strong>Most Used Reports</strong><a href="${reportLink("All Transactions")}">View All</a></div>
      <p class="filters">${["Sale", "All Transactions", "Day book", "Party Statement"].map(name => `<a class="button" href="${reportLink(name)}">${name} ›</a>`).join("")}</p></div></div>
    <div><div class="panel"><strong>WhatsApp Connect</strong><p>Connect messaging for your business.</p>${buttonLink("whatsapp", "Connect WhatsApp")}</div>
    <div class="panel"><strong>Google Profile Manager</strong><p>Manage your business profile.</p>${buttonLink("google-profile", "Connect Now")}</div>
    <div class="panel"><strong>Quick actions</strong><p class="filters">${buttonLink("invoice/new", "Add Sale")}${buttonLink("bill/new", "Add Purchase")}</p></div>
    <div class="panel"><label>Add Widget of Your Choice<select id="home-widget"><option value="">Choose a widget</option><option value="cash">Cash In Hand</option><option value="stock">Stock quantity</option></select></label><p id="widget-value" aria-live="polite"></p></div>
    ${snapshot && liveAuth.activeEntity.name !== "Sahay Sample Retail Shop" ? '<div class="panel"><button id="sample-shop">Open sample business</button><p role="status"></p></div>' : ""}</div></div>`;
  const period = workspace.querySelector("#sales-period");
  period.value = settings.salesPeriod;
  function renderSalesChart() {
    const month = new Date();
    if (period.value === "Last Month") month.setDate(0);
    const monthKey = date => new Intl.DateTimeFormat("en-CA", {year:"numeric",month:"2-digit",timeZone:"Asia/Kolkata"}).format(date);
    const values = snapshot ? [0, ...effectiveLedgerActivity(snapshot).slice().reverse()
      .filter(row => ["sale", "sale_return"].includes(row.kind) && (period.value === "All Time" || monthKey(new Date(row.created_at)) === monthKey(month)))
      .map(row => (row.kind === "sale" ? row.amount : -row.amount) * row.factor / 100)] : period.value === "Last Month" ? [0, 0, 0] : [0, shopClosing.sales, shopClosing.sales];
    if (snapshot) for (let i = 1; i < values.length; i++) values[i] += values[i - 1];
    if (values.length === 1) values.push(0);
    const low = Math.min(0, ...values);
    const high = Math.max(1, ...values);
    const points = values.map((value, index) => `${36 + index * 492 / (values.length - 1)},${142 - (value - low) / (high - low) * 105}`).join(" ");
    workspace.querySelector("#sales-total").textContent = money(values.at(-1));
    workspace.querySelector("#sales-chart").innerHTML = `<svg class="chart" viewBox="0 0 560 165" role="img" aria-label="Cumulative sales, ${money(values.at(-1))}">
      <path d="M36 37H528 M36 72H528 M36 107H528 M36 142H528" stroke="#d5dde6"/><polyline points="${points}" fill="none" stroke="#1877d4" stroke-width="3"/>
      <text x="36" y="160" fill="#566273" font-size="12">Period start</text><text x="475" y="160" fill="#566273" font-size="12">Period end</text></svg>`;
  }
  period.addEventListener("change", renderSalesChart);
  renderSalesChart();
  workspace.querySelector("#home-widget").addEventListener("change", event => {
    const value = event.target.value;
    workspace.querySelector("#widget-value").textContent = value === "cash" ? money(snapshot ? Number(snapshot.balances.cash || 0) / 100 : cashBalance())
      : value === "stock" ? (snapshot ? snapshot.items.reduce((sum, item) => sum + item.units, 0) : businessItems.reduce((sum, item) => sum + itemQuantity(item), 0)) + " units" : "";
  });
}

function renderParties(mode, key) {
  const selected = businessParties.find(party => party.id === key) ?? businessParties[0];
  if (mode === "new" || mode === "edit") {
    const party = mode === "edit" ? selected : {};
    const balanceFields = party.postedDue === undefined
      ? selectField("Opening balance type", "type", [["To Receive", "To Receive"], ["To Pay", "To Pay"]], party.type)
      + field("Opening balance", "opening", party.opening, "number", 'min="0" step="0.01"')
      + field("As of date", "date", party.date || today, "date", "required") : "";
    businessForm(party.id ? "parties/view/" + party.id : "parties", party.id ? "Edit Party" : "Add Party",
      field("Party Name", "name", party.name, "text", "required") + field("Phone Number", "phone", party.phone, "tel")
      + field("Email", "email", party.email, "email") + field("GSTIN", "gstin", party.gstin)
      + field("Billing Address", "address", party.address) + balanceFields, data => {
        if (!data.name) return "Enter a party name.";
        if (businessParties.some(row => row !== party && row.name.toLowerCase() === data.name.toLowerCase())) return "A party with this name already exists.";
        if (party.id) Object.assign(party, data);
        else {
          const id = "party-" + businessParties.length;
          businessParties.push({ ...data, id });
          return { route: "parties/view/" + id };
        }
      });
    return;
  }
  const activity = partyActivity(selected);
  const matching = drafts.filter(draft => draft.party?.toLowerCase() === selected.name.toLowerCase());
  const details = `<div class="panel title"><strong>${escape(selected.name)}</strong>${buttonLink("parties/edit/" + selected.id, "Edit Party")}</div>
    <div class="panel"><div class="title"><strong>Transactions</strong><a href="${reportLink("Party Statement")}">Party Statement</a></div>
    <p>${selected.type}: <strong>${money(partyBalance(selected))}</strong></p>
    ${activity.length ? table(["Type", "Number", "Date", "Total"], activity) : '<p class="muted">No posted activity.</p>'}
    ${matching.length ? `<h3>Session drafts</h3><ul>${matching.map(draft => `<li><a href="#${draft.type}/edit/${draft.key}">${escape(draft.reference)}</a></li>`).join("")}</ul>` : ""}
    <p class="filters">${buttonLink(selected.type === "To Receive" ? "payment-in/new" : "payment-out/new", selected.type === "To Receive" ? "Payment-In" : "Payment-Out")}</p></div>`;
  workspace.innerHTML = pageTitle("Parties", buttonLink("parties/new", "+ Add Party", true))
    + recordsLayout("parties", businessParties, selected, "Search Party Name", party => money(partyBalance(party)), details);
  enableRecordSearch();
}

function renderItems(mode, key) {
  const item = businessItems.find(record => record.id === key) ?? businessItems[0];
  const back = "items/view/" + item.id;
  if (mode === "adjust" && item.type === "Product") {
    businessForm(back, "Adjust Stock", selectField("Adjustment", "direction", [["add", "Add stock"], ["reduce", "Reduce stock"]])
      + field("Quantity", "quantity", "", "number", 'min="0.001" step="0.001" required')
      + field("Date", "date", today, "date", "required") + field("Reason", "reason", "", "text", "required"), data => {
      const quantity = Number(data.quantity) * (data.direction === "reduce" ? -1 : 1);
      if (itemQuantity(item) + quantity < -1e-9) return "This adjustment would make stock negative.";
      if (!data.reason) return "Enter a reason for the adjustment.";
      const current = itemQuantity(item);
      const cost = current ? itemStockValue(item) / current : Number(item.purchase || 0);
      stockAdjustments.push({ item: item.id, quantity, cost, date: data.date, reason: data.reason });
    });
    return;
  }
  if (mode === "new" || mode === "edit") {
    const record = mode === "edit" ? item : {};
    const recordRoute = record.id ? back : "items";
    businessForm(recordRoute, record.id ? "Edit Item" : "Add Item",
      field("Item Name", "name", record.name, "text", "required")
      + (!record.id ? selectField("Item type", "type", [["Product", "Product"], ["Service", "Service"]]) : "")
      + field("Item HSN / SAC", "hsn", record.hsn) + field("Unit", "unit", record.unit) + field("Category", "category", record.category)
      + field("Item Code", "code", record.code) + field("Sale Price", "sale", record.sale, "number", 'min="0" step="0.01"')
      + field("Purchase Price", "purchase", record.purchase, "number", 'min="0" step="0.01"')
      + field("Tax %", "tax", record.tax, "number", 'min="0" max="100" step="0.01"')
      + (!record.id ? field("Opening Quantity", "opening", "", "number", 'min="0" step="0.001"')
        + field("At Price", "openingCost", "", "number", 'min="0" step="0.01"') + field("As Of Date", "date", today, "date", "required") : "")
      + field("Min Stock To Maintain", "minimum", record.minimum, "number", 'min="0" step="0.001"')
      + field("Location", "location", record.location), data => {
        if (!data.name) return "Enter an item name.";
        if (businessItems.some(row => row !== record && (row.name.toLowerCase() === data.name.toLowerCase()
          || (data.code && row.code?.toLowerCase() === data.code.toLowerCase())))) return "This item name or code already exists.";
        if (data.type === "Service" && Number(data.opening)) return "Opening stock is available for products only.";
        if (record.id) Object.assign(record, data);
        else {
          const id = "item-" + businessItems.length;
          businessItems.push({ ...data, id });
          return { route: "items/view/" + id };
        }
      });
    return;
  }
  const movements = [];
  if (Number(item.opening)) movements.push(["Opening stock", item.date, item.opening]);
  if (item.id === "item-a") movements.push(["Purchase · BILL-1", today, 10], ["Sale · INV-1", today, -3], ["Sale Return · RET-1", today, 1]);
  movements.push(...stockChanges(item).map(row => [row.reason, row.date, row.quantity]));
  const detail = `<div class="panel title"><strong>${escape(item.name)}</strong><div class="filters">
    ${buttonLink("items/edit/" + item.id, "Edit Item")}${item.type === "Product" ? buttonLink("items/adjust/" + item.id, "Adjust Stock") : ""}</div></div>
    <div class="panel"><div class="summary"><div>Sale Price <strong>${money(item.sale || 0)}</strong></div><div>Purchase Price <strong>${money(item.purchase || 0)}</strong></div>
    ${item.type === "Product" ? `<div>Stock Quantity <strong>${itemQuantity(item)}</strong></div><div>Stock Value <strong>${money(itemStockValue(item))}</strong></div>` : ""}</div></div>
    <div class="panel"><div class="title"><strong>Transactions</strong><a href="${reportLink("Stock summary")}">Stock Summary</a></div>
    ${movements.length ? table(["Type / Reason", "Date", "Quantity"], movements) : '<p class="muted">No stock movements.</p>'}</div>`;
  workspace.innerHTML = pageTitle("Items", buttonLink("items/new", "+ Add Item", true))
    + recordsLayout("items", businessItems, item, "Search Item Name", row => row.type === "Service" ? "Service" : itemQuantity(row), detail);
  enableRecordSearch();
}

function renderCash(mode) {
  if (mode === "adjust") {
    businessForm("cash", "Adjust Cash", selectField("Adjustment", "direction", [["add", "Add Cash"], ["reduce", "Reduce Cash"]])
      + field("Amount", "value", "", "number", 'min="0.01" step="0.01" required') + field("Date", "date", today, "date", "required")
      + field("Reason", "reason", "", "text", "required"), data => {
      const cents = amount(data.value) * (data.direction === "reduce" ? -1 : 1);
      if (amount(cashBalance()) + cents < 0) return "Cash cannot go below zero.";
      if (!data.reason) return "Enter a reason for the adjustment.";
      cashAdjustments.push({ ...data, cents });
    });
    return;
  }
  const rows = [
    ...referenceSteps.filter(step => step.cash).map(step => [step.label, step.id, today, money(step.cash)]),
    ...cashAdjustments.map(row => ["Cash Adjustment", row.reason, row.date, money(row.cents / 100)]),
    ...bankTransfers.map(row => ["Bank Transfer", businessBanks.find(bank => bank.id === row.bank).name, row.date, money(-row.cents / 100)]),
  ];
  workspace.innerHTML = pageTitle("Cash In Hand · " + money(cashBalance()), buttonLink("cash/adjust", "Adjust Cash", true))
    + `<div class="panel title"><strong>Transactions</strong><a href="${reportLink("Cash flow")}">Cash Flow</a></div><div class="panel">${table(["Type", "Name / Reference", "Date", "Amount"], rows.reverse())}</div>`;
}

function renderBanks(mode, key) {
  const bank = businessBanks.find(row => row.id === key) ?? businessBanks[0];
  if (mode === "new" || (mode === "edit" && bank)) {
    const record = mode === "edit" ? bank : {};
    businessForm(record.id ? "banks/view/" + record.id : "banks", record.id ? "Edit Bank Account" : "Add Bank Account",
      field("Account Display Name", "name", record.name, "text", "required") + field("Bank Name", "bankName", record.bankName)
      + field("Account Number", "number", record.number) + field("IFSC Code", "ifsc", record.ifsc)
      + (!record.id ? field("Opening Balance", "opening", "", "number", 'min="0" step="0.01"')
        + field("As Of Date", "date", today, "date", "required") : ""), data => {
      if (!data.name) return "Enter an account name.";
      if (businessBanks.some(row => row !== record && row.name.toLowerCase() === data.name.toLowerCase())) return "An account with this name already exists.";
      if (record.id) Object.assign(record, data);
      else {
        const id = "bank-" + businessBanks.length;
        businessBanks.push({ ...data, id });
        return { route: "banks/view/" + id };
      }
    });
    return;
  }
  if (mode === "transfer" && bank) {
    businessForm("banks/view/" + bank.id, "Transfer Money",
      selectField("Transfer direction", "direction", [["deposit", "Cash to Bank"], ["withdraw", "Bank to Cash"]])
      + field("Amount", "value", "", "number", 'min="0.01" step="0.01" required') + field("Date", "date", today, "date", "required"), data => {
      const cents = amount(data.value) * (data.direction === "withdraw" ? -1 : 1);
      if (amount(cashBalance()) - cents < 0 || amount(bankBalance(bank)) + cents < 0) return "Insufficient funds in the source account.";
      bankTransfers.push({ bank: bank.id, cents, date: data.date });
    });
    return;
  }
  workspace.innerHTML = pageTitle("Banks", buttonLink("banks/new", "+ Add Bank Account", true)) + (bank
    ? recordsLayout("banks", businessBanks, bank, "Search Bank Account", row => money(bankBalance(row)),
      `<div class="panel title"><strong>${escape(bank.name)}</strong><div class="filters">${buttonLink("banks/edit/" + bank.id, "Edit Account")}${buttonLink("banks/transfer/" + bank.id, "Transfer Money")}</div></div>
      <div class="panel"><p>Balance <strong>${money(bankBalance(bank))}</strong></p><p><a href="${reportLink("Bank Statement")}">Bank Statement</a></p>
      ${table(["Type", "Date", "Amount"], bankActivity(bank))}</div>`)
    : `<div class="panel empty"><h2>Manage Multiple Bank Accounts</h2><p>Add an account to track its opening balance and transfers.</p>${buttonLink("banks/new", "+ Add Bank Account", true)}</div>`);
  if (bank) enableRecordSearch();
}

function renderRegister(route, mode, key) {
  const cheque = route === "cheques";
  const title = cheque ? "Cheque Details" : "Loan Accounts";
  const records = cheque ? demoCheques : demoLoans;
  const current = records.find(record => String(record.id) === key);
  if (mode === "new" || (mode === "edit" && current)) {
    const record = mode === "edit" ? current : {};
    const statuses = cheque ? ["Pending", "Cleared", "Bounced", "Cancelled"] : ["Active", "Closed"];
    businessForm(route, record.id ? "Edit " + (cheque ? "Cheque" : "Loan Account") : "Add " + (cheque ? "Cheque" : "Loan Account"),
      field(cheque ? "Party" : "Lender", "name", record.name, "text", "required")
      + field(cheque ? "Cheque Number" : "Loan Reference", "reference", record.reference, "text", "required")
      + field("Amount", "value", record.value, "number", 'min="0.01" step="0.01" required')
      + field("Date", "date", record.date || today, "date", "required")
      + (cheque ? selectField("Direction", "direction", [["Received", "Received"], ["Issued", "Issued"]], record.direction) : "")
      + selectField("Status", "status", statuses.map(status => [status, status]), record.status), data => {
      if (!data.name || !data.reference) return "Enter a name and reference.";
      if (record.id) Object.assign(record, data);
      else records.push({ ...data, id: records.length + 1 });
    });
    return;
  }
  workspace.innerHTML = pageTitle(title, buttonLink(route + "/new", cheque ? "+ Add Cheque" : "+ Add Loan Account", true))
    + '<div class="panel"><p class="muted">Tracking only. These records do not change cash or bank balances.</p>'
    + (records.length ? table([cheque ? "Party" : "Lender", "Reference", "Date", "Amount", "Status"],
      records.map(row => [row.name, row.reference, row.date, money(row.value), row.status])) + '<p class="filters">'
      + records.map(row => buttonLink(route + "/edit/" + row.id, "Edit " + escape(row.reference))).join("") + "</p>"
      : `<div class="empty"><strong>${cheque ? "No Cheques to Show" : "No Loan Accounts to Show"}</strong></div>`) + "</div>";
}

function renderBusiness(route, mode, key) {
  switch (route) {
    case "home": return renderHome();
    case "scenario-analysis": return renderScenarioAnalysis();
    case "parties": return renderParties(mode, key);
    case "items": return renderItems(mode, key);
    case "cash": return renderCash(mode);
    case "banks": return renderBanks(mode, key);
    case "cheques":
    case "loans": return renderRegister(route, mode, key);
    default: {
      const title = { whatsapp: "WhatsApp Connect", "google-profile": "Google Profile Manager" }[route];
      workspace.innerHTML = pageTitle(title, buttonLink("home", "Back to Home"))
        + '<div class="panel empty">This screen is mapped for navigation. A live connection requires a separate integration.</div>';
    }
  }
}
