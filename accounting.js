const postingKinds = {
  opening: "Opening funds", purchase: "Purchase bill", sale: "Sales invoice",
  receipt: "Customer receipt", payment: "Supplier payment", expense: "Expense",
  transfer: "Cash / bank transfer", sale_return: "Sales return", purchase_return: "Purchase return",
};
const booksMoney = paise => (Number(paise || 0) / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });

async function renderBooks(container, route, entity) {
  container.textContent = "Loading business records…";
  const current = () => container.isConnected && location.hash === "#" + route && liveAuth.activeEntity?.id === entity.id;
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
  const { parties, items, postings, balances } = snapshot;
  const table = (headers, rows) => rows.length ? `<div class="books-scroll"><table><thead><tr>${headers.map(text => `<th scope="col">${text}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${html(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : "<p>No records yet.</p>";
  const balanceRows = [
    ["Cash", balances.cash], ["Bank", balances.bank], ["Receivables", balances.receivable],
    ["Payables", -Number(balances.payable || 0)], ["Inventory", balances.inventory],
  ];
  if (route === "home") {
    container.innerHTML = '<h2>Home</h2><div class="live-figures">' + balanceRows.map(([label, amount]) =>
      `<div>${label}<strong>${booksMoney(amount)}</strong></div>`).join("") +
      '</div><p><a href="#transactions">Open Transactions</a></p>';
    return;
  }
  const master = route === "parties" || route === "items";
  const isParty = route === "parties";
  const options = (rows, label = row => row.name) => rows.map(row => `<option value="${row.id}">${html(label(row))}</option>`).join("");
  if (master) {
    container.innerHTML = `<h2>${isParty ? "Parties" : "Items"}</h2><form id="books-form">
      <label>Name<input name="name" maxlength="120" required></label>
      ${isParty ? '<label>Type<select name="kind"><option value="customer">Customer</option><option value="supplier">Supplier</option></select></label>' : ""}
      <button class="primary">Add ${isParty ? "party" : "item"}</button><p class="error" role="alert"></p></form>`
      + (isParty ? table(["Party", "Type", "Outstanding"], parties.map(row => {
        const own = postings.filter(post => post.party_id === row.id);
        const due = own.reduce((sum, post) => sum + (["sale", "purchase"].includes(post.kind) ? post.amount : -post.amount), 0);
        return [row.name, row.kind, booksMoney(due)];
      })) : table(["Item", "Units", "Stock cost"], items.map(row => [row.name, row.units, booksMoney(row.value_paise)])));
  } else {
    container.innerHTML = `<h2>Transactions</h2><form id="books-form">
      <label>Type<select name="kind">${Object.entries(postingKinds).map(([key,label]) => `<option value="${key}">${label}</option>`).join("")}</select></label>
      <div data-field="party_id"><label>Party<select name="party_id"><option value="">Choose party</option></select></label></div>
      <div data-field="item_id"><label>Item<select name="item_id"><option value="">Choose item</option>${options(items)}</select></label></div>
      <div data-field="source_id"><label>Source document<select name="source_id"><option value="">Choose document</option></select></label></div>
      <div data-field="units"><label>Quantity<input name="units" type="number" min="1" max="1000000" step="1"></label></div>
      <div data-field="account"><label><span id="account-label">Account</span><select name="account"><option value="cash">Cash</option><option value="bank">Bank</option></select></label></div>
      <label>Total amount (INR)<input name="amount" required type="number" min="0.01" max="10000000000" step="0.01"></label>
      <button class="primary">Post transaction</button><p class="error" role="alert"></p></form>` +
      table(["Reference", "Type", "Date", "Amount"], postings.map(row => [
        row.id.slice(0, 8), postingKinds[row.kind], new Date(row.created_at).toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"}), booksMoney(row.amount),
      ]));
  }
  const form = container.querySelector("#books-form");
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
      if (master) await rpc("sahay_add_master", { p_type: isParty ? "party" : "item", p_name: data.name, p_kind: data.kind ?? null });
      else {
        const payload = { ...data, amount: Math.round(Number(data.amount) * 100), units: Number(data.units || 0) };
        const signature = JSON.stringify(payload);
        if (request?.signature !== signature) request = { signature, id: crypto.randomUUID() };
        await rpc("sahay_post", { p_request: request.id, p_data: payload });
      }
      if (current()) await renderBooks(container, route, entity);
    } catch (error) {
      status.textContent = error.message || "Could not save. Try again.";
    } finally { button.disabled = false; }
  });
}
