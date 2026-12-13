const saleScreens = [
  ["invoice", "Sale Invoices", "Sale"],
  ["estimate", "Estimate/Quotation", "Estimate", "sale-order"],
  ["proforma", "Proforma Invoice", "Proforma", "invoice"],
  ["payment-in", "Payment-In", "Payment-In"],
  ["sale-order", "Sale Order", "Sale Order", "invoice"],
  ["challan", "Delivery Challan", "Challan", "invoice"],
  ["sale-return", "Sale Return/Credit Note", "Sale Return"],
];
const purchaseScreens = [
  ["bill", "Purchase Bills", "Purchase Bill"],
  ["payment-out", "Payment-Out", "Payment-Out"],
  ["expense", "Expenses", "Expense"],
  ["purchase-order", "Purchase Order", "Purchase Order", "bill"],
  ["purchase-return", "Purchase Return/Dr. Note", "Purchase Return"],
];
const reportGroups = {
  "Transaction report": ["Sale", "Purchase", "Day book", "All Transactions", "Profit And Loss", "Bill Wise Profit", "Cash flow", "Trial Balance Report", "Balance Sheet"],
  "Party report": ["Party Statement", "Party wise Profit & Loss", "All parties", "Party Report By Item", "Sale Purchase By Party", "Sale Purchase By Party Group"],
  "GST reports": ["GSTR 1", "GSTR 2", "GSTR 3 B", "GSTR 9", "Sale Summary By HSN", "SAC Report"],
  "Item / Stock report": ["Stock summary", "Item Report By Party", "Item Wise Profit And Loss", "Item Category Wise Profit And Loss", "Low Stock Summary", "Stock Detail", "Item Detail", "Sale / Purchase Report By Item Category", "Stock Summary Report By Item Category", "Item Wise Discount"],
  "Business Status": ["Bank Statement", "Discount Report"],
  "Taxes": ["GST Report", "GST Rate Report", "Form No. 27EQ", "TCS Receivable", "TDS Payable", "TDS Receivable"],
  "Expense report": ["Expense", "Expense Category Report", "Expense Item Report"],
  "Sale Order report": ["Sale Orders", "Sale Order Item"],
  "Loan Accounts": ["Loan Statement"],
};
const screensById = new Map([...saleScreens, ...purchaseScreens].map(screen => [screen[0], screen]));
const drafts = [];
const workspace = document.querySelector("#workspace");
const navigation = document.querySelector("#navigation");
const today = "2026-11-07";
const money = value => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(value);
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));
const reportLink = name => "#reports/" + encodeURIComponent(name);

function table(columns, rows) {
  return `<div class="scroll"><table><thead><tr>${columns.map(name => `<th scope="col">${escape(name)}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(value => `<td>${escape(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function renderNavigation(active) {
  const group = (label, screens) => `<details ${screens.some(([id]) => id === active) ? "open" : ""}>
    <summary>${label}</summary>${screens.map(([id, name, badge]) => `<a href="#${id}" ${active === id ? 'aria-current="page"' : ""}>${name}${badge === true ? '<span class="utility-badge" aria-hidden="true">♛</span>' : ""}</a>`).join("")}</details>`;
  const link = (id, label) => `<a href="#${id}" ${active === id ? 'aria-current="page"' : ""}>${label}</a>`;
  navigation.innerHTML = link("home", "Home")
    + group("Dashboard", [["scenario-analysis", "Scenario Analysis"], ["cashflow-ml", "Cash Flow Prediction (ML)"], ["collections-payments", "Collections & Payments"], ["stock-reordering", "Stock & Reordering"], ["profitability", "Profitability"]])
    + group("Parties", [["parties", "Party Details"], ["whatsapp", "WhatsApp Connect"], ["google-profile", "Google Profile Manager"]])
    + link("items", "Items")
    + group("Sale", saleScreens) + group("Purchase & Expense", purchaseScreens)
    + group("Cash & Bank", [["banks", "Bank Accounts"], ["cash", "Cash In Hand"], ["cheques", "Cheques"], ["loans", "Loan Accounts"]])
    + `<a href="${reportLink("All Transactions")}" ${active === "reports" ? 'aria-current="page"' : ""}>Reports</a>`
    + group("Sync, Share & Backup", [["sync", "Sync"], ["share", "Share"], ["backup", "Backup & Restore"]])
    + group("Utilities", utilityScreens) + link("settings", "Settings");
}

function renderList([id, title, action, convertTo]) {
  const entries = drafts.filter(draft => draft.type === id);
  workspace.innerHTML = `<div class="panel title"><h1>${title}</h1><a class="button primary" href="#${id}/new">+ Add ${action}</a></div>
    <div class="panel filters"><label>Search drafts <input id="draft-search" placeholder="Party or reference"></label></div>
    <div class="panel summary"><div>Drafts <strong>${entries.length}</strong></div></div>
    <div class="panel" id="draft-results"></div>`;
  const results = document.querySelector("#draft-results");
  const search = document.querySelector("#draft-search");
  function renderResults() {
    const query = search.value.toLowerCase().trim();
    const matches = entries.filter(draft => [draft.reference, draft.party].some(value => (value ?? "").toLowerCase().includes(query)));
    if (!matches.length) {
      results.innerHTML = `<div class="empty"><strong>${query ? "No matching drafts" : "No transactions to show"}</strong>
        <p class="muted">Saved drafts appear here.</p><a class="button primary" href="#${id}/new">+ Add ${action}</a></div>`;
      return;
    }
    results.innerHTML = `<div class="scroll"><table><thead><tr><th>Date</th><th>Reference</th><th>Party / Category</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${matches.map(draft => `<tr><td>${escape(draft.date)}</td><td>${escape(draft.reference)}</td><td>${escape(draft.party)}</td>
        <td>${draft.converted ? "Converted to draft" : "Draft"}</td><td><a href="#${id}/edit/${draft.key}">Review</a>
        ${convertTo && !draft.converted ? ` · <a href="#${convertTo}/convert/${draft.key}">Convert to ${screensById.get(convertTo)[2]}</a>` : ""}</td></tr>`).join("")}</tbody></table></div>`;
  }
  search.addEventListener("input", renderResults);
  renderResults();
}

function renderEditor([id, title], mode, key) {
  const source = drafts.find(draft => String(draft.key) === key);
  const converting = mode === "convert";
  if (mode !== "new" && (!source || (converting
    ? source.converted || screensById.get(source.type)[3] !== id
    : source.type !== id))) {
    location.hash = id;
    return;
  }
  const payment = id.startsWith("payment-");
  const expense = id === "expense";
  const linkedReturn = id.endsWith("-return");
  const isNote = ["estimate", "proforma", "sale-order", "challan", "purchase-order"].includes(id);
  const initial = source ?? {};
  const field = (label, name, type = "text", attributes = "") =>
    `<label>${label}<input name="${name}" type="${type}" value="${escape(initial[name])}" ${attributes}></label>`;
  workspace.innerHTML = `<form id="editor">
    <div class="panel title"><h1>${title}</h1><a href="#${id}">Back to list</a></div>
    <div class="panel editor-meta"><div>
      ${field(expense ? "Expense category" : "Party", "party", "text", expense ? "required" : 'required list="workspace-parties"')}
      ${linkedReturn || payment ? field(payment ? "Link payment to invoice or bill" : "Original invoice or bill", "linked", "text", "required") : ""}
      ${payment || expense ? '<label>Payment type<select name="account"><option>Cash</option><option>Bank</option></select></label>' : ""}
    </div><div>
      <label>Reference no.<input name="reference" value="${converting ? "" : escape(initial.reference)}" required></label>
      <label>Date<input name="date" type="date" value="${escape(initial.date || today)}" required></label>
      ${!payment && !expense ? field("Due date", "due", "date") + field("State of supply", "state") : ""}
    </div></div>
    <div class="panel scroll">
      ${payment || expense ? field(payment ? (id === "payment-in" ? "Received" : "Paid") : "Amount", "amount", "number", 'min="0.01" step="0.01" required') : `
      <table><thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th>Price/unit</th><th>Discount %</th><th>Tax %</th></tr></thead><tbody id="lines"></tbody></table>
      <p><button type="button" id="add-line">Add row</button></p>`}
      <p>${field("Description", "description")}</p>
      <p>Total <output id="total"></output></p>
    </div>
    <datalist id="workspace-parties">${businessParties.map(party => `<option value="${escape(party.name)}"></option>`).join("")}</datalist>
    <datalist id="workspace-items">${businessItems.map(item => `<option value="${escape(item.name)}"></option>`).join("")}</datalist>
    <div class="panel footer"><span class="muted">${isNote ? "Pre-invoice document" : "Accounting document"} · prototype draft</span>
      <button class="save">Save draft</button></div><p role="alert" class="error"></p></form>`;
  const form = document.querySelector("#editor");
  const lines = document.querySelector("#lines");
  const numericFields = [["quantity", "Quantity", 'min="0.001" step="0.001" required'], ["price", "Price/unit", 'min="0" step="0.01" required'], ["discount", "Discount %", 'min="0" max="100" step="0.01"'], ["tax", "Tax %", 'min="0" max="100" step="0.01"']];
  function addLine(line = {}) {
    const row = lines.insertRow();
    const input = (name, label, type, constraints = "") => `<input aria-label="${label}" name="${name}" type="${type}" value="${escape(line[name])}" ${constraints}>`;
    const cells = [input("item", "Item", "text", 'required list="workspace-items"'), ...numericFields.slice(0, 1).map(([name, label, rules]) => input(name, label, "number", rules)),
      input("unit", "Unit", "text"), ...numericFields.slice(1).map(([name, label, rules]) => input(name, label, "number", rules))];
    for (const cell of cells) row.insertCell().innerHTML = cell;
  }
  if (lines) {
    for (const line of initial.lines?.length ? initial.lines : [{}]) addLine(line);
    document.querySelector("#add-line").addEventListener("click", () => addLine());
  }
  if (form.elements.account) form.elements.account.value = initial.account || (settings.defaultAccount === "bank" ? "Bank" : "Cash");
  function readLines() {
    return lines ? Array.from(lines.rows, row => Object.fromEntries(Array.from(row.querySelectorAll("input"), input => [input.name, input.value]))) : [];
  }
  function updateTotal() {
    const total = lines
      ? readLines().reduce((sum, line) => sum + Number(line.quantity) * Number(line.price) * (1 - Number(line.discount) / 100) * (1 + Number(line.tax) / 100), 0)
      : Number(form.elements.amount.value);
    document.querySelector("#total").textContent = money(total);
  }
  updateTotal();
  form.addEventListener("input", updateTotal);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    for (const name of ["item", "quantity", "unit", "price", "discount", "tax"]) delete values[name];
    const data = { ...values, lines: readLines() };
    const error = await changeWorkspace(() => {
      if (mode === "edit") Object.assign(source, data);
      else {
        const nextKey = Math.max(0, ...drafts.map(draft => draft.key)) + 1;
        drafts.push({ ...data, type: id, key: nextKey, sourceKey: converting ? source.key : null });
        if (converting) source.converted = true;
      }
    });
    if (error) {
      form.querySelector("[role=alert]").textContent = error;
      return;
    }
    location.hash = id;
  });
}

function renderReport(name) {
  const reports = Object.values(reportGroups).flat();
  if (!reports.includes(name)) name = "All Transactions";
  const history = replayReference(referenceSteps);
  const last = history.at(-1);
  const activity = history.map(row => [row.id, row.label, money(row.cash), row.units, money(row.receivables), money(row.payables)]);
  const datasets = {
    "All Transactions": [["Reference", "Activity", "Cash after", "Stock after", "Receivable after", "Payable after"], activity],
    "Day book": [["Reference", "Activity", "Cash movement"], history.map((row, index) => [row.id, row.label, money(row.cash - (history[index - 1]?.cash ?? 0))])],
    "Profit And Loss": [["Account", "Amount"], [["Net sales", money(last.sales)], ["Cost of goods sold", money(last.cost)], ["Gross profit", money(last.grossProfit)], ["Expenses", money(last.expenses)], ["Net profit", money(last.netProfit)]]],
    "Cash flow": [["Metric", "Amount"], cashFlowRows()],
    "Bank Statement": [["Account", "Activity", "Date", "Amount"], bankStatementRows()],
    "All parties": [["Party", "Receivable", "Payable"], businessParties.map(party => [party.name, money(party.type === "To Receive" ? partyBalance(party) : 0), money(party.type === "To Pay" ? partyBalance(party) : 0)])],
    "Stock summary": [["Item", "Closing quantity", "Stock value"], businessItems.filter(item => item.type === "Product").map(item => [item.name, itemQuantity(item), money(itemStockValue(item))])],
    "Sale": [["Reference", "Type", "Amount"], [["INV-1", "Invoice", money(600)], ["RET-1", "Sales return", money(-200)]]],
    "Purchase": [["Reference", "Type", "Amount"], [["BILL-1", "Purchase bill", money(1000)]]],
    "Expense": [["Reference", "Type", "Amount"], [["EXP-1", "Business expense", money(last.expenses)]]],
    "Party Statement": [["Party", "Type", "Reference", "Date", "Amount"], businessParties.flatMap(party => partyActivity(party).map(row => [party.name, ...row]))],
  };
  workspace.innerHTML = `<div class="report-layout"><nav class="catalogue" aria-label="Report catalogue">
    ${Object.entries(reportGroups).map(([group, entries]) => `<h2>${group}</h2>${entries.map(entry =>
      `<a href="${reportLink(entry)}" ${entry === name ? 'aria-current="page"' : ""}>${escape(entry)}</a>`).join("")}`).join("")}</nav>
    <div><div class="panel title"><h1>${escape(name)}</h1><span class="muted">Reference dataset</span></div>
    <div class="panel">${Object.hasOwn(datasets, name) ? table(...datasets[name]) : '<p>This report is mapped in the catalogue. Its calculation and report layout are pending.</p>'}</div></div></div>`;
  const catalogue = workspace.querySelector(".catalogue");
  const activeReport = catalogue.querySelector("[aria-current]");
  catalogue.scrollTop = Math.max(0, activeReport.offsetTop - catalogue.offsetTop - 120);
}

function render() {
  const [requested, mode, key] = location.hash.slice(1).split("/");
  const id = requested === "reports" || screensById.has(requested) || businessRoutes.has(requested) || adminRoutes.has(requested) || dashboardPages.has(requested) ? requested : "home";
  document.querySelector(".app").classList.toggle("settings-open", id === "settings");
  document.querySelector("#business-name").textContent = liveWorkspace
    ? liveWorkspace.name + (liveWorkspace.role === "Accountant" ? " · Accountant (read only)" : liveWorkspace.role === "Staff" ? " · Staff" : "")
    : settings.businessName;
  workspace.classList.toggle('screen-polish', ['items','invoice','estimate','proforma','sale-order','challan','bill','expense','purchase-order','sale-return','purchase-return','cheques','backup'].includes(id) || id==='reports' && ['Expense%20Breakdown','Expense Breakdown'].includes(mode));
  setSahayChatContext(id);
  renderNavigation(id);
  if (id === "whatsapp" || id === "google-profile") { renderIntegration(id); return; }
  if (liveWorkspace) { renderLiveWorkspace(id, mode, key); return; }
  if (dashboardPages.has(id)) dashboardPages.get(id)(mode, key);
  else if (adminRoutes.has(id)) renderAdministration(id, mode);
  else if (businessRoutes.has(id)) renderBusiness(id, mode, key);
  else if (id === "reports") {
    let report = "All Transactions";
    try { if (mode) report = decodeURIComponent(mode); } catch { /* Keep default on a malformed link. */ }
    renderReport(report);
  } else if (["new", "edit", "convert"].includes(mode)) renderEditor(screensById.get(id), mode, key);
  else renderList(screensById.get(id));
}

let liveWorkspace = null;
let liveBooks = null;
const livePostingRoutes = {
  invoice: ["sale"], "payment-in": ["receipt"], "sale-return": ["sale_return"],
  bill: ["purchase"], "payment-out": ["payment"], expense: ["expense"], "purchase-return": ["purchase_return"],
  cash: ["opening", "transfer"], banks: ["opening", "transfer"],
};
function renderLiveWorkspace(id, mode, key) {
  const show = (options = {}) => renderBooks(workspace, id, liveWorkspace, { ...options, onSnapshot: snapshot => { liveBooks = snapshot; } });
  if (id === "home") show({ home: renderHome, onSampleReady: () => { location.href = "signin.html#choose"; } });
  else if (['banks','cash','cheques','loans'].includes(id)) renderMoneyWorkspace(id, mode, key);
  else if (adminRoutes.has(id)) renderLiveAdministration(id);
  else if (id === "cashflow-ml") renderCashflowML();
  else if (dashboardPages.has(id) || id === "scenario-analysis") renderLiveDashboard(id, mode, key);
  else if (id === "items" && ["stock","stock-view"].includes(mode)) renderStockWorkspace(mode,key);
  else if (id === "parties") renderPartiesWorkspace(mode, key);
  else if (id === "items") renderItemsWorkspace(mode, key);
  else if (id === "reports") {
    let name = "All Transactions";
    try { if (mode) name = decodeURIComponent(mode); } catch {}
    renderLiveReports(name);
  } else if (Object.hasOwn(tradeDocumentKinds, id)) {
    renderTradeDocuments(id, mode, key);
  } else if (Object.hasOwn(liveDocumentRoutes, id)) {
    if (id === "invoice" || id === "bill") renderMultiDocuments(id, mode, key);
    else renderLiveDocuments(id, mode, key);
  } else if (Object.hasOwn(livePostingRoutes, id)) {
    show({ kinds: livePostingRoutes[id], title: screensById.get(id)?.[1] ?? (id === "cash" ? "Cash In Hand" : "Bank Accounts") });
  } else {
    const title = screensById.get(id)?.[1] ?? id.replaceAll("-", " ");
    workspace.innerHTML = `<div class="panel"><h1>${escape(title)}</h1><p>This screen is available in the sample workspace while its live data connection is being developed.</p><a href="vyapar-workflows.html#${id}">Open sample screen</a></div>`;
  }
}

async function startWorkspace() {
  const notice = document.querySelector("#storage-notice");
  const entityId = new URLSearchParams(location.search).get("workspace");
  if (entityId && liveAuth.hosted) {
    try {
      liveAuth.client = await createSahayAuthClient();
      const { data: session } = await liveAuth.client.auth.getSession();
      if (!session.session) { location.replace("signin.html#signin"); return; }
      const { data, error } = await liveAuth.client.rpc("sahay_workspaces");
      if (error) throw error;
      liveWorkspace = data.find(entity => entity.id === entityId);
      if (!liveWorkspace) { location.replace("signin.html"); return; }
      liveAuth.activeEntity = liveWorkspace;
      const preferences = await liveAuth.client.rpc("sahay_preferences", { p_entity: liveWorkspace.id });
      if (!preferences.error) Object.assign(settings, preferences.data, { businessName: liveWorkspace.name });
      document.querySelector("#switch-workspace").hidden = data.length < 2;
      const signout = document.querySelector("#workspace-signout");
      signout.hidden = false;
      signout.addEventListener("click", async () => {
        const { error } = await liveAuth.client.auth.signOut({ scope: "local" });
        if (error) { notice.textContent = "Could not sign out. Try again."; return; }
        location.replace("signin.html#signin");
      });
      liveAuth.client.auth.onAuthStateChange(event => {
        if (event === "SIGNED_OUT") location.replace("signin.html#signin");
      });
      notice.textContent = liveWorkspace.name === "Sahay Sample Retail Shop" ? "Fictional sample business · Posted records" : "Signed-in business · Posted records";
    } catch {
      notice.textContent = "Could not open the business workspace. Reload to retry.";
      return;
    }
  } else if (localServer && !liveAuth.hosted) {
    notice.textContent = "Loading local workspace…";
    try { await loadWorkspace(); }
    catch (error) {
      notice.textContent = error.message + " Reload the page to retry.";
      return;
    }
    notice.textContent = "Changes save on this computer. Sale and purchase drafts stay separate from posted sample figures.";
  } else {
    notice.textContent = "Sample workspace. Changes last for this session.";
  }
  window.addEventListener("hashchange", render);
  render();
}
startWorkspace();
