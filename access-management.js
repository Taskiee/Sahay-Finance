async function renderAccessManagement(route) {
  const entity = liveWorkspace;
  const hash = location.hash;
  const current = () => liveWorkspace?.id === entity.id && location.hash === hash;
  const role = entity.role || "Owner";
  workspace.innerHTML = pageTitle(route === "accountant-access" ? "Accountant Access" : "Staff Access")
    + '<div class="panel" id="access-content">Loading access…</div>';
  const area = workspace.querySelector("#access-content");
  if (role !== "Owner") {
    area.innerHTML = '<p>Your role is <strong>' + escape(role) + '</strong>. The business owner manages access.</p>';
    return;
  }
  const { data, error } = await liveAuth.client.rpc("sahay_access_list", { p_entity: entity.id });
  if (!current()) return;
  if (error) { area.textContent = "Apply Query 10 to enable access management, then reload."; return; }
  const revoke = (email, label) => '<button type="button" data-revoke-access="' + escape(email) + '">' + label + '</button>';
  area.innerHTML = '<p>Access applies to the businesses in this organisation.</p><form id="access-form"><div class="field-grid">'
    + '<label>Email<input name="email" type="email" maxlength="254" required></label>'
    + selectField("Role", "role", [["Staff", "Staff — record transactions"], ["Accountant", "Accountant — read only"]],
      route === "accountant-access" ? "Accountant" : "Staff")
    + '</div><button class="primary">Save access</button><p role="alert" class="error"></p></form>'
    + '<p>The invited person signs up, verifies their email, and signs in at ' + escape(location.origin)
    + '. Pending invitations expire after seven days. Share the website link with them.</p>'
    + '<h2>Members</h2>' + dashboardTable(["Email", "Role", "Action"], data.members.map(member => [
      escape(member.email), member.role, member.role === "Owner" ? "Owner" : revoke(member.email, "Remove access"),
    ]))
    + '<h2>Pending invitations</h2>' + dashboardTable(["Email", "Role", "Expires", "Action"], data.invitations.map(invite => [
      escape(invite.email), invite.role, escape(new Date(invite.expires_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })),
      revoke(invite.email, "Cancel invitation"),
    ])) + '<p id="access-status" role="status"></p>';
  const form = area.querySelector("#access-form");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("button");
    if (button.disabled) return;
    button.disabled = true;
    const fields = Object.fromEntries(new FormData(form));
    const { error } = await liveAuth.client.rpc("sahay_manage_access", {
      p_entity: entity.id, p_action: "invite", p_email: fields.email, p_role: fields.role,
    });
    if (!current()) return;
    if (error) {
      form.querySelector("[role=alert]").textContent = error.message || "Could not save access.";
      button.disabled = false;
    } else await renderAccessManagement(route);
  });
  for (const button of area.querySelectorAll("[data-revoke-access]")) button.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true;
    const { error } = await liveAuth.client.rpc("sahay_manage_access", {
      p_entity: entity.id, p_action: "revoke", p_email: button.dataset.revokeAccess,
    });
    if (!current()) return;
    if (error) {
      area.querySelector("#access-status").textContent = error.message || "Could not remove access.";
      button.disabled = false;
    } else await renderAccessManagement(route);
  });
}

function applyLiveRoleControls() {
  if (typeof liveWorkspace === "undefined" || !liveWorkspace) return;
  const role = liveWorkspace.role || "Owner";
  for (const selector of ["#sample-shop", "#live-restore"]) {
    const button = workspace.querySelector(selector);
    if (button && role !== "Owner") { button.disabled = true; button.title = "Owner access required"; }
  }
  if (role !== "Owner") {
    for (const control of workspace.querySelectorAll("#settings-form input,#settings-form select,#settings-form button")) control.disabled = true;
  }
  if (role !== "Accountant") return;
  for (const control of workspace.querySelectorAll("form input,form select,form textarea,form button,#void-posting,#convert-trade,#live-bulk-prices,#live-import,[data-remove-plan],[data-edit-master]")) {
    control.disabled = true;
    control.title = "Accountant access is read only";
  }
  for (const link of workspace.querySelectorAll("a[href]")) {
    if (/\/(new|edit|dates|rules|reorder|plan|scenario|adjust|transfer)(\/|$)/.test(link.hash)) link.hidden = true;
  }
}
const liveRoleObserver = new MutationObserver(applyLiveRoleControls);
liveRoleObserver.observe(document.querySelector("#workspace"), { childList: true, subtree: true });
