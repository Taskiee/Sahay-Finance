const settingsCategories = [
  ["general", "General"], ["transaction", "Transaction"], ["print", "Print"],
  ["gst", "Taxes & GST"], ["message", "Transaction Message"], ["party", "Party"],
  ["item", "Item"], ["reminders", "Service Reminders"], ["accounting", "Accounting"], ["currency", "Multi Currency"],
];

function renderSettings(requested) {
  const [category, title] = settingsCategories.find(([key]) => key === requested) ?? settingsCategories[0];
  const prefix = category + "/";
  const value = (key, fallback) => settings.options?.[prefix + key] ?? fallback;
  const check = (label, initial = false, disabled = false) => `<label class="setting-check"><input type="checkbox" name="${escape(label)}" ${value(label, initial) ? "checked" : ""} ${disabled ? "disabled" : ""}> ${escape(label)}</label>`;
  const checks = labels => labels.map(entry => Array.isArray(entry) ? check(...entry) : check(entry)).join("");
  const input = (label, initial = "", type = "text", rules = "") => field(label, label, value(label, initial), type, rules || 'maxlength="300"');
  const select = (label, values, initial = values[0]) => selectField(label, label, values.map(text => [text, text]), value(label, initial));
  const group = (label, content) => `<section class="setting-group"><h2>${label}</h2>${content}</section>`;
  const business = () => field("Business name", "businessName", settings.businessName, "text", 'required maxlength="300"');
  let body;
  switch (category) {
    case "general":
      body = group("Application", checks([["Enable Passcode", false, true]]) + select("Business Currency", ["₹ INR"])
        + input("Amount decimal places", "2", "number", 'min="0" max="4" required')
        + checks([["GSTIN Number", true], "Stop Sale on Negative Stock", "Block New Items from Txn Form", "Block New Parties from Txn Form"]))
        + group("Multi Firm", check("Multi Firm", false, true) + business())
        + group("Backup & History", check("Auto Backup", false, true) + '<p><a href="#backup">Backup & Restore</a></p>' + check("Audit Trail", true, true))
        + group("More Transactions", checks([["Estimate/Quotation", true], ["Proforma Invoice", true], ["Sale/Purchase Order", true], "Other Income",
          "Fixed Assets (FA)", ["Delivery Challan", true], ["Goods return on Delivery Challan", true], "Print amount in Delivery Challan"]))
        + group("Stock Transfer Between Godowns", '<p>Manage stock across locations.</p>' + check("Godown management & Stock transfer", false, true))
        + group("Customize Your View", select("Screen zoom", ["70%", "80%", "90%", "100%", "110%", "115%", "120%", "130%"], "100%")
          + selectField("Home sales period", "salesPeriod", ["This Month", "Last Month", "All Time"].map(period => [period, period]), settings.salesPeriod));
      break;
    case "transaction":
      body = group("Transaction Header", checks([["Invoice/Bill No.", true], "Add Time on Transactions", "Cash Sale by default", "Billing Name of Parties", "Customers P.O. Details on Transactions"])
        + selectField("Default payment type", "defaultAccount", [["cash", "Cash"], ["bank", "Bank"]], settings.defaultAccount))
        + group("Items Table", checks([["Inclusive/Exclusive Tax on Rate (Price/Unit)", true], ["Display Purchase Price of Items", true],
          "Show last 5 Sale Price of Items", "Show last 5 Purchase Price of Items", "Free Item Quantity", "Count"]))
        + group("Taxes, Discount & Totals", checks(["Transaction wise Tax", "Transaction wise Discount", ["Round Off Total", true]])
          + select("Round off direction", ["Nearest", "Up", "Down"]) + select("Round off to", ["1", "0.1", "0.01"]))
        + group("More Transaction Features", checks(["E-way bill no", "Quick Entry", "Do not Show Invoice Preview", "Repeat Invoices",
          ["Enable Passcode for transaction edit/delete", false, true], "Discount During Payments", "Link Payments to Invoices",
          "Due Dates and Payment Terms", "Show Profit while making Sale Invoice", ["Terms and Conditions", true]]))
        + group("Transaction Prefixes", '<p>Firm · ' + escape(settings.businessName) + '</p><div class="field-grid">'
          + ["Sale", "Credit Note", "Sale Order", "Purchase Order", "Estimate", "Proforma Invoice", "Delivery Challan", "Payment In"].map(label => input(label + " prefix")).join("") + "</div>")
        + group("Billing Type", select("Billing type", ["Lite Sale", "Full Sale"], "Full Sale"));
      break;
    case "print":
      body = `<div class="setting-preview-layout"><div>
        <div class="setting-tabs"><button type="button" data-printer="Regular Printer">Regular Printer</button><button type="button" data-printer="Thermal Printer">Thermal Printer</button></div>
        <input type="hidden" name="Printer mode" value="${escape(value("Printer mode", "Regular Printer"))}">
        <div id="regular-print">${group("Change Layout / Change Colors", select("Invoice theme", ["Classic Theme", "Landscape Theme 1", "Landscape Theme 2", "GST Theme 1"])
          + select("Invoice accent", ["Gray", "Blue", "Green"]))}
        ${group("Print Company Info / Header", checks([["Make Regular Printer Default", true], ["Print repeat header in all pages", true], ["Company Name", true], ["Company Logo", true]])
          + input("Company name on invoice", settings.businessName) + input("Address") + input("Email", "", "email") + input("Phone Number", "", "tel") + input("GSTIN on Sale")
          + select("Paper Size", ["A4", "A5", "Letter"]) + select("Orientation", ["Portrait", "Landscape"])
          + select("Company Name Text Size", ["Small", "Medium", "Large"], "Large") + select("Invoice Text Size", ["Small", "Medium", "Large"], "Medium")
          + check("Print Original/Duplicate") + input("Extra space on Top of PDF", "0", "number", 'min="0" max="100"'))}
        ${group("Item Table", check("Expand table to print on whole page", true) + input("Min No. of Rows in Item Table", "0", "number", 'min="0" max="100"'))}
        ${group("Totals & Taxes", checks([["Total Item Quantity", true], ["Amount with Decimal", true], ["Received Amount", true], ["Balance Amount", true],
          "Current Balance of Party", ["Tax Details", true], ["You Saved", true], ["Print Amount with Grouping", true]]) + select("Amount in Words", ["Indian", "International"]))}
        ${group("Footer", checks([["Print Description", true], ["Print Terms and Conditions", true], ["Print Received by details", true], ["Print Delivered by details", true]])
          + input("Print Signature Text", "Authorized Signatory"))}</div>
        <div id="thermal-print">${group("Change Layout", select("Thermal theme", ["Theme 1", "Theme 2", "Theme 3", "Theme 4"], "Theme 3")
          + check("Make Thermal Printer Default") + select("Page Size", ["2 Inch", "3 Inch", "4 Inch", "Custom"], "3 Inch")
          + select("Printing Type", ["Text Printing", "Image Printing"]) + checks([["Use Text Styling (Bold)", true], "Auto Cut Paper After Printing", "Open Cash Drawer After Printing"]))}</div>
        </div><article id="settings-invoice" class="settings-paper" aria-label="Sample invoice preview"></article></div>`;
      break;
    case "gst":
      body = group("GST Settings", checks([["Enable GST", true], ["Enable HSN/SAC Code", true], "Reverse Charge",
        ["Enable Place of Supply", true], "Composite Scheme", "Enable TCS", "Enable TDS"])
        + '<details><summary>Tax List</summary><p>Tax configuration is a preview. The existing sample books use tax-free figures.</p></details>');
      break;
    case "message":
      body = `<div class="setting-preview-layout"><div>${group("Select Message Type", select("Message channel", ["Sahay preview", "Personal WhatsApp"])
        + '<p class="muted">Message preview only. Delivery is unavailable.</p>')}
        ${group("Message Recipient Settings", checks([["Send Message to Party", true], "Send Transaction Update Message", "Send Message Copy to Self"]))}
        ${group("Message Content", checks(["Party Current Balance in Message", ["Web invoice link in Message", true], "Send payment link in Message"]))}
        ${group("Send Automatic Message for", '<div class="field-grid">' + checks([["Sales", true], ["Purchase", true], ["Sales Return", true],
          ["Purchase Return", true], ["Payment In", true], ["Payment Out", true], ["Sale Order", true], "Purchase Order", "Estimate",
          "Proforma Invoice", "Delivery Challan", ["Cancelled Invoice", true]]) + "</div>")}</div>
        <div>${group("Edit Message", select("Transaction Type", ["Sales Transaction", "Purchase Transaction", "Payment In", "Payment Out"])
          + input("Message header", "Thanks for your purchase with us!") + input("Message footer"))}
        ${group("Message Preview", '<div id="settings-message-preview" class="settings-message-preview"></div>')}</div></div>`;
      break;
    case "party":
      body = group("Party Settings", checks(["Party Grouping", "Shipping Address", "Manage Party Status", ["Enable Payment Reminder", true]])
        + input("Remind me for payment due in (days)", "1", "number", 'min="0" max="365"') + input("Reminder Message"))
        + group("Additional fields", [1, 2, 3, 4].map(number => check("Enable Additional Field " + number)
          + input("Additional Field " + number) + check("Show Field " + number + " In Print")).join(""))
        + group("Enable Loyalty Point", check("Enable Loyalty Point"));
      break;
    case "item":
      body = group("Item Settings", check("Enable Item", true) + select("What do you sell?", ["Product/Service", "Product", "Service"])
        + checks([["Stock Maintenance", true], ["Manufacturing", false, true], ["Show Low Stock Dialog", true], ["Items Unit", true],
          "Default Unit", ["Item Category", true], "Party Wise Item Rate", "Description", ["Item wise Tax", true], ["Item wise Discount", true], "Update Sale Price from Transaction"])
        + input("Quantity decimal places", "2", "number", 'min="0" max="4"') + check("Wholesale Price"))
        + group("Additional Item Fields", '<h3>MRP / Price</h3>' + checks(["MRP", "Calculate Tax based on MRP"])
          + '<h3>Serial No. Tracking</h3>' + check("Serial No. / IMEI No. etc")
          + '<h3>Batch Tracking</h3>' + checks(["Batch No.", "Exp Date", "Mfg Date", "Model No.", "Size"]))
        + group("Item Custom Fields", input("Custom field name"));
      break;
    case "reminders":
      body = group("Service Reminders", '<p>Configure reminder preferences for service customers.</p>' + check("Enable Service Reminders", false, true));
      break;
    case "accounting":
      body = group("Accounting", checks([["Enable Accounting module", false, true], ["Show GSTR-1 Errors", true]]));
      break;
    case "currency":
      body = group("Multi-Currency", '<p>Base currency · INR</p>' + check("Get Live Exchange Rate", false, true)
        + table(["Name", "Symbol", "Exchange Rate", "Set on Date", "Actions"], [])
        + '<p>No additional currencies to show.</p>');
      break;
  }
  workspace.innerHTML = `<div class="settings-shell"><nav class="settings-navigation" aria-label="Settings categories">
    <h1>Settings</h1><label>Find a category<input id="settings-search" type="search" placeholder="Search settings"></label>
    ${settingsCategories.map(([key, label]) => `<a href="#settings/${key}" ${key === category ? 'aria-current="page"' : ""}>${label}</a>`).join("")}
    </nav><form class="settings-content" id="settings-form"><div class="title settings-heading">
    <h2>${title}</h2><a href="#home" class="button" aria-label="Close settings">×</a></div>
    <p class="muted">Business name, default payment type and Home period apply to the app. Other controls save preferences for preview. Unavailable integrations are disabled.</p>
    <div class="${["print", "message"].includes(category) ? "" : "settings-columns"}">${body}</div>
    <div class="settings-save"><span role="status"></span><button class="save">Save settings</button></div></form></div>`;
  const search = workspace.querySelector("#settings-search");
  search.addEventListener("input", () => {
    const query = search.value.trim().toLowerCase();
    for (const link of workspace.querySelectorAll(".settings-navigation a")) link.hidden = !link.textContent.toLowerCase().includes(query);
  });
  const form = workspace.querySelector("#settings-form");
  const redraw = () => updateSettingsPreview(form, category);
  form.addEventListener("input", redraw);
  for (const tab of form.querySelectorAll("[data-printer]")) tab.addEventListener("click", () => {
    form.elements.namedItem("Printer mode").value = tab.dataset.printer;
    redraw();
  });
  redraw();
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const result = await changeWorkspace(() => {
      const businessName = form.elements.namedItem("businessName")?.value.trim();
      if (businessName === "") return "Enter a business name.";
      settings.options ??= {};
      for (const control of form.elements) {
        if (!control.name || control.disabled) continue;
        if (["businessName", "defaultAccount", "salesPeriod"].includes(control.name)) settings[control.name] = control.value.trim();
        else settings.options[prefix + control.name] = control.type === "checkbox" ? control.checked : control.value;
      }
    });
    form.querySelector("[role=status]").textContent = result || (localServer || typeof liveWorkspace !== "undefined" && liveWorkspace ? "Settings saved." : "Settings saved for this session.");
  });
}

function updateSettingsPreview(form, category) {
  const fieldValue = name => form.elements.namedItem(name)?.value ?? "";
  if (category === "print") {
    const thermal = fieldValue("Printer mode") === "Thermal Printer";
    form.querySelector("#regular-print").hidden = thermal;
    form.querySelector("#thermal-print").hidden = !thermal;
    for (const tab of form.querySelectorAll("[data-printer]")) tab.setAttribute("aria-pressed", String(tab.dataset.printer === fieldValue("Printer mode")));
    const invoice = form.querySelector("#settings-invoice");
    invoice.classList.toggle("thermal-paper", thermal);
    invoice.dataset.accent = thermal ? "Gray" : fieldValue("Invoice accent");
    invoice.dataset.orientation = thermal ? "" : fieldValue("Orientation");
    const show = label => form.elements.namedItem(label)?.checked;
    invoice.innerHTML = '<h2>Tax Invoice</h2>' + (thermal || show("Company Name") ? `<h3>${escape(fieldValue("Company name on invoice") || settings.businessName)}</h3>` : "")
      + `<p>${[fieldValue("Address"), fieldValue("Email"), fieldValue("Phone Number"), fieldValue("GSTIN on Sale")].filter(Boolean).map(escape).join("<br>")}</p>`
      + '<p>Bill To: Sample Retail Customer<br>Invoice No.: DEMO-101</p>'
      + table(["Item", "Qty", "Price", "Amount"], [["Sample Item", 2, "₹20.00", "₹40.00"]])
      + '<p><strong>Total · ₹40.00</strong></p>' + (show("Received Amount") ? "<p>Received · ₹12.00</p>" : "")
      + (show("Balance Amount") ? "<p>Balance · ₹28.00</p>" : "") + `<p>${escape(fieldValue("Print Signature Text"))}</p>`;
  } else if (category === "message") {
    const example = { "Sales Transaction": "Invoice amount: ₹792\nReceived: ₹300\nBalance: ₹492",
      "Purchase Transaction": "Bill amount: ₹792\nPaid: ₹300\nBalance: ₹492", "Payment In": "Received: ₹300", "Payment Out": "Paid: ₹300" };
    const lines = [fieldValue("Message header"), example[fieldValue("Transaction Type")]];
    if (form.elements.namedItem("Party Current Balance in Message").checked) lines.push("Party balance: ₹800");
    if (form.elements.namedItem("Web invoice link in Message").checked) lines.push("[Invoice link preview]");
    if (form.elements.namedItem("Send payment link in Message").checked) lines.push("[Payment link preview]");
    lines.push(fieldValue("Message footer"));
    form.querySelector("#settings-message-preview").textContent = lines.filter(Boolean).join("\n");
  }
}
