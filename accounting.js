const postingKinds = {
  account_transfer: "Account transfer", loan_draw: "Loan funding", loan_repayment: "Loan repayment",
  stock_opening: "Opening stock", stock_loss: "Stock loss",
  opening: "Opening funds", purchase: "Purchase bill", sale: "Sales invoice",
  receipt: "Customer receipt", payment: "Supplier payment", expense: "Expense",
  transfer: "Cash / bank transfer", sale_return: "Sales return", purchase_return: "Purchase return",
};
const booksMoney = paise => (Number(paise || 0) / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });

async function renderBooks(container, route, entity, config = {}) {
  const hash = location.hash;
  const { kinds = [], title = "Transactions", report, home } = config;
  const kindsShown = kinds.length ? kinds : Object.keys(postingKinds);
  container.textContent = "Loading business records…";
  const current = () => container.isConnected && location.hash === hash && liveAuth.activeEntity?.id === entity.id;
  async function rpc(name, params = {}) {
    const { data, error } = await liveAuth.client.rpc(name, { p_entity: entity.id, ...params });
    if (error) throw error;
    return data;
  }
  let snapshot;
  try { snapshot = await rpc("sahay_accounting_snapshot"); }
  catch {
    if (!current()) return;
    container.textContent = "Business records could not be loaded. Apply Query 3 and try again.";
    return;
  }
  if (!current()) return;
  if (config.onSnapshot) config.onSnapshot(snapshot);
  const { parties, items, postings, balances } = snapshot;
  const table = (headers, rows) => rows.length ? `<div class="books-scroll"><table><thead><tr>${headers.map(text => `<th scope="col">${text}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${escape(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : "<p>No records yet.</p>";
  const balanceRows = [
    ["Cash", balances.cash], ["Bank", balances.bank], ["Receivables", balances.receivable],
    ["Payables", -Number(balances.payable || 0)], ["Inventory", balances.inventory],
  ];
  const history = rows => table(["Reference", "Type", "Date", "Amount"], rows.map(row => [
    row.id.slice(0, 8), postingKinds[row.kind], new Date(row.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }), booksMoney(row.amount),
  ]));
  if (route === "reports") {
    const sales = -Number(balances.sales || 0);
    const cost = Number(balances.cogs || 0);
    const expenses = Number(balances.expense || 0);
    const reportLinks = ["All Transactions", "Sale", "Purchase", "Day book", "Party Statement", "Profit And Loss"];
    const rows = report === "Sale" ? postings.filter(row => ["sale","sale_return"].includes(row.kind))
      : report === "Purchase" ? postings.filter(row => ["purchase","purchase_return"].includes(row.kind)) : postings;
    const result = report === "Profit And Loss" ? table(["Measure", "Amount"], [
      ["Net sales", sales], ["Cost of goods sold", cost], ["Gross profit", sales - cost],
      ["Expenses", expenses], ["Net profit", sales - cost - expenses],
    ].map(([label, amount]) => [label, booksMoney(amount)])) : report === "Party Statement"
      ? table(["Party", "Type", "Outstanding"], partyRows()) : history(rows);
    container.innerHTML = `<div class="report-layout"><nav class="catalogue" aria-label="Reports">${reportLinks.map(name =>
      `<a href="${reportLink(name)}"${name === report ? ' aria-current="page"' : ""}>${name}</a>`).join("")}</nav>
      <div class="panel"><h1>${escape(report)}</h1><p>Posted records</p>${result}</div></div>`;
    return;
  }
  if (route === "home") {
    if (home) home(snapshot);
    else container.innerHTML = '<h2>Home</h2><div class="live-figures">' + balanceRows.map(([label, amount]) =>
      `<div>${label}<strong>${booksMoney(amount)}</strong></div>`).join("") +
      '</div><p><a href="#transactions">Open Transactions</a></p>' +
      (entity.name === "Sahay Sample Retail Shop" ? '<p class="muted">Fictional sample business for demonstration.</p>'
        : '<p>Create a separate fictional shop with sample transactions for your presentation.</p><button type="button" id="sample-shop">Open sample business</button><p role="status"></p>');
    const sample = container.querySelector("#sample-shop");
    sample?.addEventListener("click", async () => {
      if (sample.disabled) return;
      sample.disabled = true;
      const status = container.querySelector("[role=status]");
      status.textContent = "Preparing sample business…";
      try {
        await rpc("sahay_create_sample");
        if (config.onSampleReady) config.onSampleReady();
        else await liveAuth.lookup();
      } catch (error) {
        status.textContent = error.code === "PGRST202" ? "Run Query 6 in Supabase to enable sample setup." : "Could not open the sample business. Try again.";
      } finally {
        sample.disabled = false;
      }
    });
    return;
  }
  const master = route === "parties" || route === "items";
  const isParty = route === "parties";
  function partyRows() {
    return parties.map(row => {
      const own = postings.filter(post => post.party_id === row.id);
      const due = own.reduce((sum, post) => sum + (["sale", "purchase"].includes(post.kind) ? post.amount : -post.amount + Number(post.refund_amount || 0)), 0);
      return [row.name, row.kind, booksMoney(due)];
    });
  }
  const options = (rows, label = row => row.name) => rows.map(row => `<option value="${row.id}">${escape(label(row))}</option>`).join("");
  if (master) {
    container.innerHTML = `<h2>${isParty ? "Parties" : "Items"}</h2><form id="books-form">
      <label>Name<input name="name" maxlength="120" required></label>
      ${isParty ? '<label>Type<select name="kind"><option value="customer">Customer</option><option value="supplier">Supplier</option></select></label>' : ""}
      <button class="primary">Add ${isParty ? "party" : "item"}</button><p class="error" role="alert"></p></form>`
      + (isParty ? table(["Party", "Type", "Outstanding"], partyRows()) : table(["Item", "Unit label", "Units", "Stock cost"], items.map(row => [row.name, row.unit_label||"pcs", row.units, booksMoney(row.value_paise)])));
  } else {
    container.innerHTML = `<h2>${title}</h2>${["cash", "banks"].includes(route) ? `<p>Balance · ${booksMoney(balances[route === "cash" ? "cash" : "bank"])}</p>` : ""}<form id="books-form">
      <label>Type<select name="kind">${kindsShown.map(key => `<option value="${key}">${postingKinds[key]}</option>`).join("")}</select></label>
      <div data-field="party_id"><label>Party<select name="party_id"><option value="">Choose party</option></select></label></div>
      <div data-field="item_id"><label>Item<select name="item_id"><option value="">Choose item</option>${options(items)}</select></label></div>
      <div data-field="source_id"><label>Source document<select name="source_id"><option value="">Choose document</option></select></label></div>
      <div data-field="units"><label>Quantity<input name="units" type="number" min="1" max="1000000" step="1"></label></div>
      <div data-field="account"><label><span id="account-label">Account</span><select name="account"><option value="cash">Cash</option><option value="bank">Bank</option></select></label></div>
      <label>Total amount (INR)<input name="amount" required type="number" min="0.01" max="10000000000" step="0.01"></label>
      <button class="primary">Post transaction</button><p class="error" role="alert"></p></form>` +
      history(postings.filter(row => kindsShown.includes(row.kind)));
  }
  if(route==='items') {
    container.querySelector('h2').outerHTML=pageTitle('Items');
    container.querySelector('#books-form').classList.add('panel','items-master-form');
    const list=container.querySelector('.books-scroll');if(list)list.classList.add('panel','items-table');else{const empty=container.querySelector('#books-form').nextElementSibling;if(empty)empty.classList.add('panel','screen-empty');}
  }
  if(route==='items'&&snapshot.stock_adjustments)container.insertAdjacentHTML('beforeend','<div class="panel"><h3>Inventory Management</h3>'+buttonLink('items/stock','Record opening stock / loss')+' '+buttonLink('reports/Stock%20Movement','Stock movement history')+'</div>');
  const form = container.querySelector("#books-form");
  let editingMaster = null;
  if (master) {
    container.insertAdjacentHTML("beforeend", '<details><summary>Edit a saved ' + (isParty ? 'party' : 'item') +
      '</summary><div class="filters">' + (isParty ? parties : items).map(row =>
        '<button type="button" data-edit-master="' + row.id + '">' + escape(row.name) + '</button>').join("") + '</div></details>');
    if(route==='items')container.querySelector('details').classList.add('panel','items-edit');
    for (const button of container.querySelectorAll("[data-edit-master]")) button.addEventListener("click", () => {
      editingMaster = (isParty ? parties : items).find(row => row.id === button.dataset.editMaster);
      form.elements.name.value = editingMaster.name;
      if (isParty) { form.elements.kind.value = editingMaster.kind; form.elements.kind.disabled = true; }
      form.querySelector(".master-details")?.remove();
      const details = isParty ? [["Phone", "phone", editingMaster.details?.phone], ["Email", "email", editingMaster.details?.email],
        ["GSTIN", "gstin", editingMaster.details?.gstin], ["Address", "address", editingMaster.details?.address]]
        : [["Sale price (INR)", "sale_price", editingMaster.sale_price == null ? "" : Number(editingMaster.sale_price) / 100]];
      form.insertAdjacentHTML("afterbegin", '<div class="master-details field-grid">' + details.map(([label,name,value]) =>
        '<label>' + label + '<input name="' + name + '" value="' + escape(value ?? "") + '" ' +
        (name === "sale_price" ? 'type="number" min="0" step="0.01"' : 'maxlength="300"') + '></label>').join("") + '</div>');
      form.querySelector("button").textContent = "Save changes";
      form.elements.name.focus();
    });
  }
  let request = null;
  if (!master) {
    const updateFields = () => {
      const kind = form.elements.kind.value;
      const trade = ["sale", "purchase"].includes(kind);
      const returned = kind.endsWith("_return");
      const linked = returned || ["receipt", "payment"].includes(kind);
      for (const [name, visible] of Object.entries({ party_id: trade, item_id: trade, source_id: linked, units: trade || returned, account: !trade && !returned })) {
        const control = form.elements.namedItem(name);
        control.disabled = !visible;
        control.required = visible;
        control.closest("[data-field]").hidden = !visible;
      }
      form.elements.party_id.innerHTML = '<option value="">Choose party</option>' + options(parties.filter(row => row.kind === (kind === "sale" ? "customer" : "supplier")));
      form.elements.source_id.innerHTML = '<option value="">Choose document</option>' + options(
        postings.filter(row => row.kind === (["receipt", "sale_return"].includes(kind) ? "sale" : "purchase")),
        row => row.id.slice(0, 8) + " · " + booksMoney(row.amount));
      form.querySelector("#account-label").textContent = kind === "transfer" ? "Transfer from" : "Account";
    };
    form.elements.kind.addEventListener("change", updateFields);
    updateFields();
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    if (button.disabled) return;
    const data = Object.fromEntries(new FormData(form));
    const status = form.querySelector("[role=alert]");
    button.disabled = true;
    status.textContent = "";
    try {
      if (master && editingMaster) {
        const fields = isParty ? { phone: data.phone, email: data.email, gstin: data.gstin, address: data.address }
          : { sale_price: data.sale_price === "" ? "" : Math.round(Number(data.sale_price) * 100) };
        await rpc("sahay_edit_master", { p_type: isParty ? "party" : "item", p_id: editingMaster.id, p_name: data.name, p_fields: fields });
      } else if (master) await rpc("sahay_add_master", { p_type: isParty ? "party" : "item", p_name: data.name, p_kind: data.kind ?? null });
      else {
        const payload = { ...data, amount: Math.round(Number(data.amount) * 100), units: Number(data.units || 0) };
        const signature = JSON.stringify(payload);
        if (request?.signature !== signature) request = { signature, id: crypto.randomUUID() };
        await rpc("sahay_post", { p_request: request.id, p_data: payload });
      }
      if (current()) await renderBooks(container, route, entity, config);
    } catch (error) {
      status.textContent = error.message || "Could not save. Try again.";
    } finally { button.disabled = false; }
  });
}
