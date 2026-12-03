// Sahay Finance · WhatsApp Connect and Google Profile Manager.
// WhatsApp uses free click-to-chat links: Sahay prepares the message and opens WhatsApp; the owner
// reviews it and presses Send. Nothing is sent automatically and no WhatsApp account is linked.
// Google Profile Manager stores the owner's public profile and review links (no Google API access).
const sahayIntegrationDefaults = {
  whatsappTemplate: "Namaste {party}, this is a friendly reminder from {business}. {amount} is pending for invoice {invoice}{date_text}{due_text}. Please let us know when we can expect the payment. Thank you!",
  reviewTemplate: "Namaste {party}, thank you for shopping with {business}! If you were happy with our service, please leave us a quick review on Google: {review_link}",
  reviewInReminders: false,
};
const sahayGoogleHosts = /^(?:[a-z0-9-]+\.)*(?:google\.com|google\.co\.in|g\.page|goo\.gl|maps\.app\.goo\.gl|share\.google)$/i;

function sahayNormalisePhone(raw) {
  let digits = String(raw || "").replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1).replace(/\D/g, "");
  else {
    digits = digits.replace(/\D/g, "");
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    if (digits.length === 12 && digits.startsWith("00")) digits = digits.slice(2);
    if (digits.length === 10) digits = "91" + digits;
  }
  return /^[1-9]\d{9,14}$/.test(digits) ? digits : null;
}

function sahayWhatsAppUrl(phone, text) {
  const number = sahayNormalisePhone(phone);
  return "https://wa.me/" + (number || "") + "?text=" + encodeURIComponent(text);
}

function sahayFillTemplate(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(values, key) ? String(values[key] ?? "") : match);
}

function sahayGoogleLink(value) {
  const text = String(value || "").trim();
  if (!text) return { ok: true, url: "" };
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || !sahayGoogleHosts.test(url.hostname)) return { ok: false, error: "Use the https:// link Google shows for your Business Profile or review form." };
    return { ok: true, url: url.href };
  } catch { return { ok: false, error: "Enter a complete link starting with https://" }; }
}

function sahayIntegrationSettings() {
  const saved = (typeof settings !== "undefined" && settings.integrations) || {};
  return { ...sahayIntegrationDefaults, ...saved };
}

function sahayReminderText(row, options = {}) {
  const integration = options.integration || sahayIntegrationSettings();
  const money = paise => "₹" + (Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const day = value => value ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(value + "T00:00:00Z")) : "";
  let text = sahayFillTemplate(integration.whatsappTemplate, {
    party: row.party, business: options.business || (typeof settings !== "undefined" ? settings.businessName : "") || "our shop",
    amount: money(row.open), invoice: row.reference || String(row.id || "").slice(0, 8).toUpperCase(), date: day(row.issued), date_text: row.issued ? " dated " + day(row.issued) : "",
    due: day(row.due), due_text: row.due ? (row.due < (options.asOf || "") ? ", which was due on " : ", due on ") + day(row.due) : "",
    review_link: integration.googleReviewUrl || "",
  });
  if (integration.reviewInReminders && integration.googleReviewUrl && !integration.whatsappTemplate.includes("{review_link}"))
    text += "\n\nPlease also leave us a review on Google: " + integration.googleReviewUrl;
  return text;
}

function sahayIssuedDate(row) {
  if (row.issued) return row.issued;
  const first = row.parts?.[0];
  return first?.created_at ? businessDate(new Date(first.created_at)) : "";
}

function sahayWhatsAppButton(row, snapshot, asOf) {
  const party = snapshot?.parties?.find(p => p.id === row.party_id);
  const phone = party?.details?.phone;
  const url = sahayWhatsAppUrl(phone, sahayReminderText({ ...row, issued: sahayIssuedDate(row) }, { asOf, business: liveWorkspace?.name }));
  return '<a class="button whatsapp-link" target="_blank" rel="noopener" href="' + escape(url) + '" title="' +
    (sahayNormalisePhone(phone) ? "Opens WhatsApp with this reminder ready to send" : "No phone number saved for this party; choose the contact in WhatsApp") +
    '">WhatsApp reminder' + (sahayNormalisePhone(phone) ? "" : " · choose contact") + '</a>';
}

async function sahaySaveIntegrations(changes) {
  const next = { ...((typeof settings !== "undefined" && settings.integrations) || {}), ...changes };
  if (typeof liveWorkspace !== "undefined" && liveWorkspace) {
    const current = await liveAuth.client.rpc("sahay_preferences", { p_entity: liveWorkspace.id });
    if (current.error) throw current.error;
    const merged = { ...(current.data || {}), integrations: next };
    // sahay_preferences renames the business when businessName is present; keep the current name so a stale stored value never wins.
    if (Object.hasOwn(merged, "businessName")) merged.businessName = liveWorkspace.name;
    const { error } = await liveAuth.client.rpc("sahay_preferences", { p_entity: liveWorkspace.id, p_settings: merged });
    if (error) {
      const message = error.message || "";
      throw new Error(/role does not permit|owner/i.test(message) ? "Only the business owner can change these settings."
        : /Invalid settings/i.test(message) ? "Settings are too large to save. Shorten the message templates and try again." : message || "Could not save. Try again.");
    }
  }
  settings.integrations = next;
}

async function sahayIntegrationDues() {
  if (typeof liveWorkspace !== "undefined" && liveWorkspace) {
    const { data, error } = await liveAuth.client.rpc("sahay_dashboard_snapshot", { p_entity: liveWorkspace.id });
    if (error) throw error;
    const model = liveDashboardModel(data, businessDate(), 30);
    return { snapshot: data, asOf: model.asOf, rows: model.documents.filter(row => row.kind === "sale" && row.open > 0).map(row => ({ ...row, issued: sahayIssuedDate(row) })) };
  }
  const rows = collections.map(row => ({ id: row.ref, reference: row.ref, party: row.party, open: row.cents, due: row.due, parts: [] }));
  return { snapshot: { parties: [] }, asOf: collectionDate, rows };
}

async function renderIntegration(route) {
  const entity = typeof liveWorkspace !== "undefined" ? liveWorkspace : null;
  const hash = location.hash, current = () => location.hash === hash && (typeof liveWorkspace === "undefined" ? null : liveWorkspace) === entity;
  const signedIn = Boolean(entity);
  workspace.innerHTML = '<div class="panel" role="status">Loading…</div>';
  if (signedIn) {
    try {
      const { data, error } = await liveAuth.client.rpc("sahay_preferences", { p_entity: liveWorkspace.id });
      if (error) throw error;
      settings.integrations = (data || {}).integrations || {};
    } catch (error) {
      if (!current()) return;
      workspace.innerHTML = '<div class="panel"><p role="alert">Settings are unavailable. ' + escape(error.message || "") + '</p></div>';
      return;
    }
  }
  if (!current()) return;
  if (route === "google-profile") return renderGoogleProfile(signedIn);
  return renderWhatsAppConnect(signedIn, current);
}

function integrationCanEdit() {
  return typeof liveWorkspace === "undefined" || !liveWorkspace || liveWorkspace.role === "Owner";
}

function integrationNotice(signedIn) {
  if (!signedIn) return '<div class="panel muted">Sample workspace: changes here last for this session.</div>';
  return integrationCanEdit() ? "" : '<div class="panel muted">Only the business owner can change these settings. You can still send reminders.</div>';
}

function bindIntegrationForm(form, read, onSaved) {
  if (!integrationCanEdit()) form.querySelectorAll("input, textarea, button[type=submit]").forEach(control => { control.disabled = true; });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const status = form.querySelector("[role=status]"), button = form.querySelector("button[type=submit]");
    const values = read(new FormData(form));
    if (values.error) { status.textContent = values.error; status.className = "error"; return; }
    button.disabled = true; status.className = "muted"; status.textContent = "Saving…";
    try { await sahaySaveIntegrations(values); status.textContent = "Saved."; onSaved?.(); }
    catch (error) { status.className = "error"; status.textContent = error.message || "Could not save. Try again."; }
    finally { button.disabled = false; }
  });
}

async function renderWhatsAppConnect(signedIn, current = () => true) {
  const integration = sahayIntegrationSettings();
  let dues;
  try { dues = await sahayIntegrationDues(); }
  catch (error) { if (!current()) return; workspace.innerHTML = '<div class="panel"><p role="alert">Customer dues are unavailable. ' + escape(error.message || "") + '</p></div>'; return; }
  if (!current()) return;
  const hasReview = Boolean(integration.googleReviewUrl);
  const rows = dues.rows.map(row => {
    const party = dues.snapshot.parties?.find(p => p.id === row.party_id);
    const phone = party?.details?.phone;
    const reminder = signedIn ? sahayWhatsAppButton(row, dues.snapshot, dues.asOf)
      : '<a class="button whatsapp-link" target="_blank" rel="noopener" href="' + escape(sahayWhatsAppUrl("", sahayReminderText(row, { asOf: dues.asOf }))) + '">WhatsApp reminder · choose contact</a>';
    const review = hasReview ? ' <a class="button" target="_blank" rel="noopener" href="' + escape(sahayWhatsAppUrl(phone, sahayFillTemplate(integration.reviewTemplate,
      { party: row.party, business: (signedIn ? liveWorkspace.name : settings.businessName), review_link: integration.googleReviewUrl }))) + '">Ask for review</a>' : "";
    return [escape(row.party), escape(sahayNormalisePhone(phone) ? "+" + sahayNormalisePhone(phone) : "Not saved"), booksMoney(row.open),
      row.due ? forecastDate(row.due) + (row.due < dues.asOf ? " · Overdue" : "") : "No due date", reminder + review];
  });
  workspace.innerHTML = pageTitle("WhatsApp Connect", buttonLink("collections-payments", "Collections & Payments")) + integrationNotice(signedIn) +
    '<div class="panel ml-note"><strong>How it works:</strong> Sahay prepares the message and opens WhatsApp (app or WhatsApp Web) with it filled in. You check it and press Send from your own WhatsApp. Nothing is sent automatically, and Sahay never reads your chats. Save customer phone numbers under Parties so the right chat opens directly.</div>' +
    '<div class="integration-grid"><form class="panel" id="whatsapp-settings"><h2>Message templates</h2>' +
    '<label>Payment reminder<textarea name="whatsappTemplate" maxlength="700">' + escape(integration.whatsappTemplate) + '</textarea></label>' +
    '<p class="muted">Placeholders: {party} {business} {amount} {invoice} {date} {date_text} {due} {due_text} {review_link}</p>' +
    '<label>Review request<textarea name="reviewTemplate" maxlength="700">' + escape(integration.reviewTemplate) + '</textarea></label>' +
    '<label class="checkbox"><input type="checkbox" name="reviewInReminders"' + (integration.reviewInReminders ? " checked" : "") + (hasReview ? "" : " disabled") + '> Add my Google review link to payment reminders</label>' +
    (hasReview ? "" : '<p class="muted">Add a review link in ' + buttonLink("google-profile", "Google Profile Manager") + ' to enable review requests.</p>') +
    '<p role="status"></p><button type="submit" class="primary">Save templates</button></form>' +
    '<div class="panel"><h2>Preview</h2><pre class="whatsapp-preview">' + escape(rows.length ? sahayReminderText(dues.rows[0], { asOf: dues.asOf, business: signedIn ? liveWorkspace.name : settings.businessName }) : "No customer has an outstanding balance.") + '</pre></div></div>' +
    '<div class="panel"><h2>Customers with outstanding balances</h2>' + (rows.length ? dashboardTable(["Customer", "WhatsApp number", "Outstanding", "Due", "Send"], rows) : "<p>No customer has an outstanding balance.</p>") + '</div>';
  bindIntegrationForm(workspace.querySelector("#whatsapp-settings"), data => {
    const reminder = String(data.get("whatsappTemplate") || "").trim(), review = String(data.get("reviewTemplate") || "").trim();
    if (!reminder || !review) return { error: "Both templates need some text." };
    return { whatsappTemplate: reminder, reviewTemplate: review, reviewInReminders: data.get("reviewInReminders") === "on" };
  }, () => renderWhatsAppConnect(signedIn, current));
}

function renderGoogleProfile(signedIn) {
  const integration = sahayIntegrationSettings();
  const open = (url, label) => url ? '<a class="button" target="_blank" rel="noopener" href="' + escape(url) + '">' + label + '</a>' : "";
  workspace.innerHTML = pageTitle("Google Profile Manager", buttonLink("whatsapp", "WhatsApp Connect")) + integrationNotice(signedIn) +
    '<div class="integration-grid"><form class="panel" id="google-settings"><h2>Connect your Business Profile</h2>' +
    '<label>Business Profile link<input name="googleProfileUrl" type="url" placeholder="https://maps.app.goo.gl/…" value="' + escape(integration.googleProfileUrl || "") + '"></label>' +
    '<p class="muted">On Google Maps, open your business and choose Share → Copy link.</p>' +
    '<label>Review link<input name="googleReviewUrl" type="url" placeholder="https://g.page/r/…/review" value="' + escape(integration.googleReviewUrl || "") + '"></label>' +
    '<p class="muted">In your Business Profile on Google, choose “Ask for reviews” and copy the link.</p>' +
    '<p role="status"></p><button type="submit" class="primary">Save links</button></form>' +
    '<div class="panel"><h2>Use your profile</h2>' + (integration.googleProfileUrl || integration.googleReviewUrl
      ? '<p class="filters">' + open(integration.googleProfileUrl, "Open profile") + open(integration.googleReviewUrl, "Open review form") +
        (integration.googleReviewUrl ? '<button type="button" id="copy-review">Copy review link</button>' : "") + '</p>' +
        '<p>Customers receive the review link through ' + buttonLink("whatsapp", "WhatsApp Connect") + ' review requests' + (integration.reviewInReminders ? " and payment reminders" : "") + '.</p>'
      : '<p>Save your links to open your profile, copy the review link and send review requests on WhatsApp.</p>') + '</div></div>' +
    '<div class="panel"><h2>Not included yet</h2><p>Reading reviews, replying, posting updates and profile insights inside Sahay need Google’s Business Profile API. Google grants that access only after reviewing an application from a verified business with a website. These features are on the roadmap; Sahay does not sign in to your Google account.</p></div>';
  bindIntegrationForm(workspace.querySelector("#google-settings"), data => {
    const profile = sahayGoogleLink(data.get("googleProfileUrl")), review = sahayGoogleLink(data.get("googleReviewUrl"));
    if (!profile.ok) return { error: "Business Profile link: " + profile.error };
    if (!review.ok) return { error: "Review link: " + review.error };
    return { googleProfileUrl: profile.url, googleReviewUrl: review.url };
  }, () => renderGoogleProfile(signedIn));
  workspace.querySelector("#copy-review")?.addEventListener("click", async event => {
    try { await navigator.clipboard.writeText(integration.googleReviewUrl); event.target.textContent = "Copied"; }
    catch { event.target.textContent = "Copy failed; select the link above"; }
  });
}

if (typeof module !== "undefined" && module.exports) module.exports = { sahayNormalisePhone, sahayWhatsAppUrl, sahayFillTemplate, sahayGoogleLink, sahayReminderText };
