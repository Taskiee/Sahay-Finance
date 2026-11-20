const liveDocumentRoutes = {
  invoice: { kind: "sale", title: "Sale Invoices", action: "Add Sale", party: "customer" },
  bill: { kind: "purchase", title: "Purchase Bills", action: "Add Purchase", party: "supplier" },
  "payment-in": { kind: "receipt", title: "Payment-In", action: "Record Payment-In", source: "sale", account: true },
  "payment-out": { kind: "payment", title: "Payment-Out", action: "Record Payment-Out", source: "purchase", account: true },
  "sale-return": { kind: "sale_return", title: "Sale Return/Credit Note", action: "Add Credit Note", source: "sale", returned: true },
  "purchase-return": { kind: "purchase_return", title: "Purchase Return/Dr. Note", action: "Add Debit Note", source: "purchase", returned: true },
  expense: { kind: "expense", title: "Expenses", action: "Record Expense", account: true },
};

function liveDocumentRemaining(document, postings) {
  return document.amount - postings.filter(row => row.source_id === document.id && !row.voided && row.kind !== 'reversal').reduce((sum, row) => sum + row.amount - Number(row.refund_amount || 0), 0);
}

function liveReturnAmount(document, postings, quantity) {
  const returned = postings.filter(row => row.source_id === document.id && row.kind.endsWith("_return"))
    .reduce((sum, row) => sum + row.units, 0);
  return Math.round(document.amount * (returned + quantity) / document.units)
    - Math.round(document.amount * returned / document.units);
}

function liveDocumentPayload(definition, data, snapshot) {
  const payload = { kind: definition.kind };
  if (definition.party) {
    const units = Number(data.units);
    const price = Math.round(Number(data.price) * 100);
    if (!Number.isSafeInteger(units) || units < 1 || !Number.isSafeInteger(price) || price <= 0) throw new Error("Enter a positive whole quantity and unit price.");
    Object.assign(payload, { units, amount: units * price, party_id: data.party_id, item_id: data.item_id });
  } else if (definition.source) {
    const original = snapshot.postings.find(row => row.id === data.source_id && row.kind === definition.source);
    if (!original) throw new Error("Select the original document.");
    Object.assign(payload, { source_id: original.id, amount: Math.round(Number(data.amount) * 100) });
    if (definition.returned) {
      payload.units = Number(data.units);
      const returned = snapshot.postings.filter(row => row.source_id === original.id && row.kind.endsWith("_return")).reduce((sum, row) => sum + row.units, 0);
      if (!Number.isSafeInteger(payload.units) || payload.units < 1 || payload.units > original.units - returned) throw new Error("Quantity exceeds the remaining returnable units.");
      payload.amount = liveReturnAmount(original, snapshot.postings, payload.units);
    }
    if (payload.amount > liveDocumentRemaining(original, snapshot.postings)) throw new Error("Amount exceeds the outstanding balance.");
  } else payload.amount = Math.round(Number(data.amount) * 100);
  if (!Number.isSafeInteger(payload.amount) || payload.amount <= 0 || payload.amount > 1000000000000) throw new Error("Enter a valid positive amount.");
  if (definition.account) {payload.account = data.account;if(snapshot.money_accounts)Object.assign(payload,moneyAccountChoice(snapshot,data.account,data.account_id));}
  return payload;
}

async function renderLiveDocuments(route, mode, key) {
  const entity = liveWorkspace;
  const hash = location.hash;
  const definition = liveDocumentRoutes[route];
  const current = () => liveWorkspace?.id === entity.id && location.hash === hash;
  workspace.innerHTML = '<div class="panel">Loading records…</div>';
  const { data: snapshot, error } = await liveAuth.client.rpc("sahay_accounting_snapshot", { p_entity: entity.id });
  if (!current()) return;
  if (error) {
    workspace.innerHTML = '<div class="panel"><p role="alert">Could not load records.</p><button id="retry-documents">Try again</button></div>';
    workspace.querySelector("#retry-documents").addEventListener("click", () => renderLiveDocuments(route, mode, key));
    return;
  }
  liveBooks = snapshot;
  if(route==='expense'&&snapshot.expense_management)return renderExpenseWorkspace(mode,key,snapshot);
  if (definition.returned && snapshot.refund_returns && mode !== 'line') return renderReturnDocuments(route, mode, key, snapshot);
  if (mode === 'line') mode = 'view';
  const name = id => snapshot.parties.find(row => row.id === id)?.name || "—";
  const own = snapshot.postings.filter(row => row.kind === definition.kind);
  if (mode === "view") {
    const record = own.find(row => row.id === key) || snapshot.ledger_postings?.find(row=>row.id===key&&row.kind===definition.kind);
    if (!record) { location.hash = route; return; }
    const remaining = record.voided ? 0 : liveDocumentRemaining(record, snapshot.postings);
    const actions = definition.party && !record.voided ? (remaining>0 ? buttonLink((route === "invoice" ? "payment-in" : "payment-out") + "/new/" + record.id, "Record Payment") : "")
      + ((remaining>0 || snapshot.refund_returns) && liveReturnableUnits(record,snapshot.postings)>0 ? " " + buttonLink((route === "invoice" ? "sale-return" : "purchase-return") + "/new/" + record.id, "Record Return") : "") : "";
    workspace.innerHTML = pageTitle(definition.title, buttonLink(route, "Back to list")) +
      '<div class="panel"><h2>' + escape(record.id.slice(0, 8)) + '</h2>' +
      table(["Party", "Amount", ...(definition.party ? ["Outstanding"] : [])], [[name(record.party_id), booksMoney(record.amount), ...(definition.party ? [booksMoney(remaining)] : [])]]) +
      (definition.returned ? '<p>Credit against dues · '+booksMoney(record.amount-Number(record.refund_amount||0))+' · Refund · '+booksMoney(record.refund_amount||0)+' · '+escape(record.refund_account||'No money movement')+'</p><p class="chat-message">'+escape(record.return_note||'')+'</p><p>'+buttonLink((route==='sale-return'?'invoice':'bill')+'/view/'+record.source_id,'Open original line')+'</p>' : '') +
      '<p class="filters">' + actions + ' <button id="print-posted-document">Print / Save PDF</button></p>' + (record.voided ? '<p>This entry was reversed. '+buttonLink('reports/Correction%20History','Open correction history')+'</p>' : '<details><summary>Correct this entry</summary><p>Reverse this posting, then enter a replacement. Resolve linked payments and returns first.</p><label>Reason<input id="void-reason" minlength="3" maxlength="300"></label><button id="void-posting">Reverse posting</button><p class="error" role="alert"></p></details>') + '<h3>Linked activity</h3>' +
      table(["Reference", "Type", "Amount"], snapshot.postings.filter(row => row.source_id === record.id).map(row => [row.id.slice(0,8), postingKinds[row.kind], booksMoney(row.amount)])) + '</div>';
    loadSahayAttachmentSources(workspace,entity,record.id,current);
    workspace.querySelector("#print-posted-document").addEventListener("click", () => printSahayDocument({
      title: definition.title+(record.voided?" (reversed)":""), reference: record.id.slice(0,8), business: entity.name, party: name(record.party_id),
      notes: definition.returned ? 'Credit against dues: '+booksMoney(record.amount-Number(record.refund_amount||0))+'; Refund: '+booksMoney(record.refund_amount||0)+' '+(record.refund_account||'')+'; '+(record.return_note||'') : '',
      date: new Date(record.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }), total: record.amount,
      items: [{ name: snapshot.items.find(item => item.id === record.item_id)?.name || postingKinds[record.kind],
        units: record.units || "—", price: record.units ? booksMoney(record.amount / record.units) : "—", amount: booksMoney(record.amount) }],
    }));
    workspace.querySelector("#void-posting")?.addEventListener("click", async event => {
      const button = event.currentTarget;
      const reason = workspace.querySelector("#void-reason").value.trim();
      const errorBox = workspace.querySelector("[role=alert]");
      if (reason.length < 3) { errorBox.textContent = "Enter a correction reason of at least 3 characters."; return; }
      button.disabled = true;
      try {
        const { error } = await liveAuth.client.rpc("sahay_void_posting", { p_entity: entity.id, p_posting: record.id, p_reason: reason });
        if (error) throw error;
        if (current()) location.hash = route;
      } catch (error) { if (current()) errorBox.textContent = error.message || "Could not reverse. Try again."; }
      finally { button.disabled = false; }
    });
    return;
  }
  if (mode !== "new") {
    workspace.innerHTML = pageTitle(definition.title, buttonLink(route + "/new", "+ " + definition.action, true)) +
      '<div class="panel"><label>Search party or reference<input id="document-search" type="search"></label></div><div class="panel" id="document-list"></div>';
    const draw = () => {
      const search = workspace.querySelector("#document-search").value.toLowerCase().trim();
      const rows = own.filter(row => (name(row.party_id) + row.id).toLowerCase().includes(search));
      workspace.querySelector("#document-list").innerHTML = rows.length ? dashboardTable(
        ["Reference", "Party", "Date", "Amount", ...(definition.party ? ["Outstanding"] : [])],
        rows.map(row => [`<a href="#${route}/view/${row.id}">${row.id.slice(0,8)}</a>`, escape(name(row.party_id)),
          escape(new Date(row.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })), booksMoney(row.amount),
          ...(definition.party ? [booksMoney(liveDocumentRemaining(row, snapshot.postings))] : [])])) : '<div class="empty">No matching records.</div>';
    };
    workspace.querySelector("#document-search").addEventListener("input", draw);
    draw();
    return;
  }
  const select = (label, field, rows, display) => `<label>${label}<select name="${field}" required><option value="">Choose ${label.toLowerCase()}</option>${rows.map(row => `<option value="${row.id}">${escape(display(row))}</option>`).join("")}</select></label>`;
  const sourceRows = snapshot.postings.filter(row => row.kind === definition.source && liveDocumentRemaining(row, snapshot.postings) > 0);
  workspace.innerHTML = `<form id="live-document-form">${pageTitle(definition.action, buttonLink(route, "Back to list"))}
    <div class="panel editor-meta"><div>
    ${definition.party ? select("Party", "party_id", snapshot.parties.filter(row => row.kind === definition.party), row => row.name) : ""}
    ${definition.source ? select("Original document", "source_id", sourceRows, row => row.id.slice(0,8) + " · " + name(row.party_id) + " · Due " + booksMoney(liveDocumentRemaining(row,snapshot.postings))) : ""}
    ${definition.account ? '<label>Payment type<select name="account"><option value="cash">Cash</option><option value="bank">Bank</option></select></label>' : ""}
    ${definition.account ? moneyAccountField(snapshot) : ""}
    </div><div><p>Reference assigned when posted</p><p>Posting date · ${new Date().toLocaleDateString("en-IN",{timeZone:"Asia/Kolkata"})}</p></div></div>
    <div class="panel">
    ${definition.party ? '<p class="muted">Single-item entry · Amounts use the tax-free posting model.</p><div class="field-grid">' +
      select("Item", "item_id", snapshot.items, row => row.name + " · Stock " + row.units) +
      '<label>Quantity<input name="units" type="number" min="1" max="1000000" step="1" required></label><label>Price/unit (INR)<input name="price" type="number" min="0.01" step="0.01" required></label></div>' : ""}
    ${definition.returned ? '<label>Return quantity<input name="units" type="number" min="1" step="1" required></label><p>Credit uses the original price and is applied to the outstanding balance.</p>' : ""}
    ${!definition.party && !definition.returned ? '<label>Amount (INR)<input name="amount" type="number" min="0.01" step="0.01" required></label>' : ""}
    <p>Total · <strong id="document-total">—</strong></p><p id="document-error" role="alert" class="error"></p>
    </div><div class="panel footer"><span id="document-status" role="status"></span><button class="save" id="post-document">Post ${definition.title}</button></div></form>`;
  const form = workspace.querySelector("#live-document-form");
  if (form.elements.account) form.elements.account.value = settings.defaultAccount === "bank" ? "bank" : "cash";
  if (key && form.elements.source_id) form.elements.source_id.value = sourceRows.some(row => row.id === key) ? key : "";
  const storageKey = "sahay-pending/" + entity.id + "/" + route;
  let pending;
  try {
    pending = JSON.parse(sessionStorage.getItem(storageKey));
    if (pending?.fields) for (const [field, value] of Object.entries(pending.fields)) {
      if (form.elements.namedItem(field)) form.elements.namedItem(field).value = value;
    }
  } catch { pending = null; }
  const read = () => Object.fromEntries(new FormData(form));
  const preview = () => {
    try { workspace.querySelector("#document-total").textContent = booksMoney(liveDocumentPayload(definition, read(), snapshot).amount); }
    catch { workspace.querySelector("#document-total").textContent = "—"; }
  };
  form.addEventListener("input", preview);
  if (definition.party) form.elements.item_id.addEventListener("change", () => {
    const item = snapshot.items.find(item => item.id === form.elements.item_id.value);
    if (definition.kind === "sale" && item?.sale_price != null) form.elements.price.value = Number(item.sale_price) / 100;
    else if (definition.kind === "purchase" && item?.units > 0) form.elements.price.value = (Number(item.value_paise) / item.units / 100).toFixed(2);
    preview();
  });
  preview();
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("#post-document");
    if (button.disabled) return;
    const status = form.querySelector("#document-status");
    const errorBox = form.querySelector("#document-error");
    let payload;
    try { payload = liveDocumentPayload(definition, read(), snapshot); }
    catch (failure) { errorBox.textContent = failure.message; return; }
    const signature = JSON.stringify(payload);
    if (pending?.signature !== signature) pending = { signature, id: crypto.randomUUID(), fields: read() };
    try { sessionStorage.setItem(storageKey, JSON.stringify(pending)); } catch { /* In-memory retry remains available. */ }
    button.disabled = true;
    for (const control of form.querySelectorAll("input, select")) control.disabled = true;
    errorBox.textContent = "";
    status.textContent = "Posting…";
    try {
      const { error: failure } = await liveAuth.client.rpc("sahay_post", { p_entity: entity.id, p_request: pending.id, p_data: payload });
      if (failure) throw failure;
      try { sessionStorage.removeItem(storageKey); } catch { /* Continue after successful posting. */ }
      if (current()) location.hash = route;
    } catch (failure) {
      if (current()) { errorBox.textContent = failure.message || "Could not post. Try again."; status.textContent = ""; }
    } finally {
      button.disabled = false;
      for (const control of form.querySelectorAll("input, select")) control.disabled = false;
    }
  });
}
