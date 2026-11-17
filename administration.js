const utilityScreens = [
  ["utilities", "Import Items"],
  ["business-setup", "Set Up My Business"],
  ["accountant-access", "Accountant Access"],
  ["barcode-generator", "Barcode Generator", true],
  ["bulk-items", "Update Items In Bulk", true],
  ["import-tally", "Import From Tally", true],
  ["import-parties", "Import Parties"],
  ["track-salesmen", "Track Your Salesmen", true],
  ["export-tally", "Exports To Tally", true],
  ["data-tools", "Export & Verify Data"],
];
const adminRoutes = new Set(["sync", "share", "backup", "settings", ...utilityScreens.map(([route]) => route)]);
const settings = { businessName: "Reference Retail Shop", defaultAccount: "cash", salesPeriod: "This Month", options: {} };
let storageRevision = 0;
let savedAt = "";
let savingWorkspace = false;
const localServer = location.protocol === "http:";

function workspaceCollections() {
  return { drafts, businessParties, businessItems, businessBanks, bankTransfers, cashAdjustments,
    stockAdjustments, demoCheques, demoLoans };
}

function workspaceSnapshot() {
  return structuredClone({ ...workspaceCollections(), settings });
}

function applyWorkspace(state) {
  for (const [key, rows] of Object.entries(workspaceCollections())) {
    rows.length = 0;
    for (const row of state[key]) rows.push(row);
  }
  for (const key of Object.keys(settings)) settings[key] = key === "options" ? state.settings.options ?? {} : state.settings[key];
}

async function workspaceRequest(options) {
  const response = await fetch("/api/workspace", options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Local storage is unavailable.");
  return result;
}

async function loadWorkspace() {
  const result = await workspaceRequest();
  if (result.state) applyWorkspace(result.state);
  storageRevision = result.revision;
  savedAt = result.savedAt || "";
}

async function writeWorkspace(state) {
  const result = await workspaceRequest({
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: 1, revision: storageRevision, state }),
  });
  storageRevision = result.revision;
  savedAt = result.savedAt;
}

async function changeWorkspace(change) {
  if (savingWorkspace) return "A save is in progress. Please try again.";
  const previous = workspaceSnapshot();
  savingWorkspace = true;
  try {
    const result = change();
    if (typeof result === "string") return result;
    if (localServer) await writeWorkspace(workspaceSnapshot());
    return result;
  } catch (error) {
    // Keep existing record objects attached to any open edit form after a failed save.
    for (const [key, rows] of Object.entries(workspaceCollections())) {
      rows.length = previous[key].length;
      previous[key].forEach((record, index) => {
        for (const field of Object.keys(rows[index])) if (!Object.hasOwn(record, field)) delete rows[index][field];
        Object.assign(rows[index], record);
      });
    }
    Object.assign(settings, previous.settings);
    return error.message;
  } finally {
    savingWorkspace = false;
  }
}

function downloadFile(name, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportRows(name, rows) {
  const csv = rows.map(row => row.map(value => {
    const cell = String(value ?? "");
    const safe = typeof value === "string" && /^[\s]*[=+@-]/.test(cell) ? "'" + cell : cell;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
  downloadFile(name, "\uFEFF" + csv, "text/csv;charset=utf-8");
}

function renderImportItems(mode) {
  const methods = {
    barcode: ["Import From Barcode", "Look up item details by scanning a standard barcode."],
    excel: ["Import From Excel", "Import item data from Excel files on your computer."],
    library: ["Import From Vyapar Library", "Browse the item catalogue."],
  };
  if (Object.hasOwn(methods, mode)) {
    const [title] = methods[mode];
    const detail = {
      barcode: "Barcode lookup requires a product catalogue connection.",
      excel: "Excel file upload and column mapping are pending.",
      library: "The Vyapar item catalogue is unavailable in Sahay.",
    }[mode];
    workspace.innerHTML = pageTitle(title, buttonLink("utilities", "Back to import methods"))
      + `<div class="panel"><p>${detail}</p></div>`;
    return;
  }
  const illustrations = {
    barcode: '<path fill="#3998ed" d="m25 36 34-19 35 19v40L59 95 25 76z"/><path d="m59 94 1-39 34-19M26 37l33 18" fill="none" stroke="#246fc4" stroke-width="3"/><path d="m40 45 35-20 10 6-35 21v14l-10-6z" fill="#fff"/><rect x="64" y="66" width="42" height="29" rx="4" fill="#fff"/><path d="M70 72v16m4-16v16m6-16v16m4-16v16m6-16v16m4-16v16m6-16v16" stroke="#3998ed" stroke-width="2"/>',
    excel: '<rect x="64" y="27" width="35" height="67" rx="3" fill="#fff"/><path d="M77 38h13m-13 9h13m-13 9h13m-13 9h13m-13 9h13m-13 9h13" stroke="#c5d3dd" stroke-width="3"/><path d="m24 31 54-12v84L24 91z" fill="#3998ed"/><path d="m43 49 17 22m0-22L43 71" stroke="#fff" stroke-width="4" stroke-linecap="round"/>',
  };
  function option(key) {
    const [title, description] = methods[key];
    return `<label class="import-option import-option--${key}">
      <input type="radio" name="method" value="${key}" ${key === "barcode" ? "checked" : ""}>
      ${key === "barcode" ? '<span class="import-recommended">Recommended</span>' : ""}
      ${illustrations[key] ? `<svg viewBox="0 0 120 120" class="import-illustration" aria-hidden="true"><circle cx="60" cy="60" r="60" fill="#c7e1f5"/>${illustrations[key]}</svg>` : ""}
      <span class="import-option-copy"><strong>${title}</strong><span>${description}</span></span>
    </label>`;
  }
  workspace.innerHTML = pageTitle("Import Items") + `<form class="import-form" id="import-method">
    <fieldset class="import-methods"><legend>Select Import Method</legend>
      <div class="import-grid">${option("barcode")}${option("excel")}</div>
      <div class="import-divider" aria-hidden="true">OR</div>
      ${option("library")}
    </fieldset><div class="import-footer"><button class="primary">Continue</button></div>
  </form>`;
  workspace.querySelector("#import-method").addEventListener("submit", event => {
    event.preventDefault();
    const method = new FormData(event.currentTarget).get("method");
    if (Object.hasOwn(methods, method)) location.hash = "utilities/" + method;
  });
}

function renderAdministration(route, mode) {
  const output = () => workspace.querySelector("#admin-result");
  const panel = (title, content) => {
    workspace.innerHTML = pageTitle(title) + `<div class="panel">${content}<p id="admin-result" role="status"></p></div>`;
  };
  const click = (selector, action) => workspace.querySelector(selector).addEventListener("click", async () => {
    try { const message = await action(); if (message && output()) output().textContent = message; }
    catch (error) { if (output()) output().textContent = error.message; }
  });
  switch (route) {
    case "sync":
      panel("Sync", `<p>${localServer ? "Workspace changes save to this computer's local server." : "File preview uses session storage in memory. Start the local server for durable saves."}</p>
        <p>${savedAt ? "Last saved " + escape(new Date(savedAt).toLocaleString()) : "No local save yet."}</p>
        <button id="refresh" ${localServer ? "" : "disabled"}>Refresh from local storage</button>`);
      click("#refresh", async () => {
        if (savingWorkspace) return "Wait for the current save to finish.";
        savingWorkspace = true;
        try { await loadWorkspace(); render(); return "Workspace refreshed."; }
        finally { savingWorkspace = false; }
      });
      break;
    case "share":
      panel("Share", '<p>Download a summary to share manually. It contains totals and excludes account numbers and contact details.</p><button id="share-export">Download business summary</button>');
      click("#share-export", () => exportRows("sahay-summary.csv", [["Business", settings.businessName], ["Metric", "Amount (INR)"],
        ["Cash in hand", cashBalance()], ["Bank balance", businessBanks.reduce((sum, bank) => sum + bankBalance(bank), 0)],
        ...["To Receive", "To Pay"].map(type => [type, businessParties.filter(party => party.type === type).reduce((sum, party) => sum + partyBalance(party), 0)])]));
      break;
    case "backup":
      panel("Backup & Restore", `<p>Download a Sahay backup containing the current workspace. Keep it with your business records.</p>
        <button id="download-backup">Download backup</button><hr>
        <p>Restoring replaces the current workspace. Download a current backup first if you want to keep it.</p>
        <label>Choose Sahay backup<input type="file" id="restore-file" accept=".json,application/json"></label>
        <label><input type="checkbox" id="replace-workspace"> Replace this workspace</label>
        <button id="restore" ${localServer ? "" : "disabled"}>Restore backup</button>
        ${localServer ? "" : "<p>Start the local server to restore backups.</p>"}`);
      click("#download-backup", () => {
        if (savingWorkspace) return "Wait for the current save to finish.";
        downloadFile("sahay-backup.json", JSON.stringify({ version: 1, state: workspaceSnapshot() }, null, 2), "application/json");
      });
      click("#restore", async () => {
        const file = workspace.querySelector("#restore-file").files[0];
        if (!file || !workspace.querySelector("#replace-workspace").checked) return "Choose a backup and confirm replacement.";
        if (file.size > 5 * 1024 * 1024) return "Backup exceeds 5 MB.";
        let backup;
        try { backup = JSON.parse(await file.text()); }
        catch { return "The file is not a readable JSON backup."; }
        if (backup?.version !== 1 || !backup.state) return "Unsupported backup format.";
        if (savingWorkspace) return "Wait for the current save to finish.";
        savingWorkspace = true;
        try {
          await writeWorkspace(backup.state);
          applyWorkspace(backup.state);
          render();
          return "Backup restored.";
        } finally { savingWorkspace = false; }
      });
      break;
    case "utilities":
      renderImportItems(mode);
      break;
    case "data-tools":
      panel("Export & Verify Data", `<div class="filters"><button id="item-export">Export Items</button><button id="party-export">Export Parties</button>
        <button id="verify" ${localServer ? "" : "disabled"}>Verify Saved Data</button></div>`);
      click("#item-export", () => exportRows("sahay-items.csv", [["Name", "Type", "Code", "Unit", "Sale price", "Purchase price", "Stock"],
        ...businessItems.map(item => [item.name, item.type, item.code, item.unit, Number(item.sale || 0), Number(item.purchase || 0), item.type === "Product" ? itemQuantity(item) : ""])]));
      click("#party-export", () => exportRows("sahay-parties.csv", [["Party", "Direction", "Balance"], ...businessParties.map(party => [party.name, party.type, partyBalance(party)])]));
      click("#verify", async () => {
        const result = await workspaceRequest();
        return result.state ? "Saved workspace passed structure and reference checks. Revision " + result.revision + "." : "There is no saved workspace yet.";
      });
      break;
    case "bulk-items":
      panel("Update Items In Bulk", `<p>Apply a percentage change to sale prices across the item list.</p>
        <form id="bulk-price"><label>Sale price change %<input type="number" name="percent" min="-100" max="1000" step="0.01" required></label>
        <label><input type="checkbox" name="confirm" required> Apply to all item sale prices</label>
        <button class="save">Apply</button></form>`);
      workspace.querySelector("#bulk-price").addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const percent = Number(new FormData(form).get("percent"));
        if (!Number.isFinite(percent) || percent < -100 || percent > 1000) return;
        const error = await changeWorkspace(() => {
          for (const item of businessItems) item.sale = Math.round(amount(item.sale) * (1 + percent / 100)) / 100;
        });
        if (!error) form.reset();
        if (output()) output().textContent = error || "Updated " + businessItems.length + " sale prices.";
      });
      break;
    case "settings":
      renderSettings(mode);
      break;
    case "business-setup":
      businessForm("home", "Set Up My Business", field("Business Name", "businessName", settings.businessName, "text", 'required maxlength="300"')
        + selectField("Default payment account", "defaultAccount", [["cash", "Cash"], ["bank", "Bank"]], settings.defaultAccount)
        + selectField("Home sales period", "salesPeriod", ["This Month", "Last Month", "All Time"].map(period => [period, period]), settings.salesPeriod),
      data => {
        if (!data.businessName) return "Enter a business name.";
        Object.assign(settings, data);
      });
      break;
    default: {
      const [, title] = utilityScreens.find(([key]) => key === route);
      panel(title, "<p>This utility is shown in the navigation. Its workflow is pending.</p>");
    }
  }
}
