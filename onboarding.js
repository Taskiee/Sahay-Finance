const app = document.querySelector("#app");
const setup = {};
let email = "";
let account = "";
let workspaceName = "";
let mailFlow = "verify";
let cooldown = 0;
let timer;
const html = value => String(value ?? "").replace(/[&<>"']/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[character]));
const go = route => { location.hash = route; };
const link = (route, label) => `<a href="#${route}">${label}</a>`;
const emailField = () => `<label>Email address<input name="email" type="email" autocomplete="email" placeholder="you@business.com" value="${html(email)}" required></label>`;
const password = (label, name, fresh) => `<label>${label}<input name="${name}" type="password" placeholder="Enter your password" autocomplete="${fresh ? "new-password" : "current-password"}" ${fresh ? 'minlength="12"' : ""} required></label>`;
const submit = label => `<button class="primary">${label}</button>`;
const form = contents => `<form>${contents}<div class="error" role="alert"></div></form>`;
const demo = '<p class="demo muted">Frontend demo. Use a fictional email and password. Email links and account states are simulated.</p><p><a href="vyapar-workflows.html">Open the populated demo workspace</a></p>';
const booksRoutes = new Set(["home", "parties", "items", "transactions"]);
const protectedRoutes = new Set(["organisation", "entity", "choose", "lookup", "import", ...booksRoutes]);

function renderAccess() {
  if (liveAuth.hosted && !liveAuth.ready) return;
  clearInterval(timer);
  const route = location.hash.slice(1) || "signin";
  if (protectedRoutes.has(route) && !account) {
    location.replace("#signin");
    return;
  }
  if (route !== "lookup" && protectedRoutes.has(route) && liveAuth.lookupFailed) { go("lookup"); return; }
  if (liveAuth.client && route === "reset" && !liveAuth.recovering) { go("forgot"); return; }
  app.classList.remove("live-workspace");
  if (liveAuth.client && booksRoutes.has(route)) {
    const entity = liveAuth.activeEntity;
    if (!entity) { go(liveAuth.workspaces.length ? "choose" : "organisation"); return; }
    app.classList.add("live-workspace");
    document.title = "Sahay Finance | " + entity.name;
    const navLink = (id, label) => `<a href="#${id}"${route === id ? ' aria-current="page"' : ""}>${label}</a>`;
    app.innerHTML = `<aside class="live-sidebar"><strong>Sahay Finance</strong><nav aria-label="Workspace navigation">
      ${navLink("home", "Home")}${navLink("parties", "Parties")}${navLink("items", "Items")}${navLink("transactions", "Transactions")}
      </nav><details><summary>Other modules</summary><p>Explore the original screens with sample data.</p><a href="vyapar-workflows.html">Open sample workspace</a></details></aside>
      <div class="live-content"><header class="live-header"><strong>${html(entity.name)}</strong><div>
      ${liveAuth.workspaces.length > 1 ? link("choose", "Switch workspace") : ""}${link("signout", "Sign out")}</div></header>
      <section id="books"></section></div>`;
    renderBooks(app.querySelector("#books"), route, entity);
    return;
  }
  app.classList.toggle("home", route === "home" || route === "import");
  let title, body, handle;
  switch (route) {
    case "signup":
    case "reset": {
      const reset = route === "reset";
      title = reset ? "Set a new password" : "Create an account";
      body = form((reset ? "" : emailField()) + password("Password", "password", true)
        + '<small>At least 12 characters</small>' + password("Confirm password", "confirmation", true)
        + submit(reset ? "Set new password" : "Create account")) + link("signin", "Back to sign in");
      handle = async data => {
        if (data.password !== data.confirmation) return { field: "confirmation", message: "Passwords must match." };
        if (liveAuth.client) {
          const auth = liveAuth.client.auth;
          if (reset) {
            if (!liveAuth.recovering) throw new Error("Request a new password reset link.");
            const { error } = await auth.updateUser({ password: data.password });
            if (error) throw error;
            const result = await auth.signOut({ scope: "global" });
            if (result.error) throw result.error;
            liveAuth.recovering = false;
            go("signin");
          } else {
            email = data.email.trim();
            const { error } = await auth.signUp({ email, password: data.password, options: { emailRedirectTo: location.origin + "/" } });
            if (error && !["user_already_exists", "email_exists"].includes(error.code)) throw error;
            mailFlow = "verify";
            go("email");
          }
          return;
        }
        if (reset) { account = ""; go("signin"); }
        else { email = data.email; mailFlow = "verify"; go("email"); }
      };
      break;
    }
    case "forgot":
    case "magic":
      title = route === "forgot" ? "Forgot password?" : "Get a magic link";
      body = form(emailField() + submit("Send link")) + link("signin", "Back to sign in");
      handle = async data => { email = data.email; mailFlow = route; if (liveAuth.client) await liveAuth.send(route); go("email"); };
      break;
    case "email":
      title = "Check your email";
      body = '<p>If a link can be sent to this address, it will arrive shortly.</p>'
        + form(emailField() + submit(mailFlow === "verify" ? "Resend verification link" : "Send a new link"))
        + '<p role="status" id="cooldown"></p>'
        + (liveAuth.client ? "" : `<p>Demo link states · ${link("link-valid", "Valid link")} · ${link("link-expired", "Expired link")} · ${link("link-used", "Already-used link")}</p>`)
        + link("signin", "Back to sign in");
      handle = async data => { email = data.email; if (liveAuth.client) await liveAuth.send(mailFlow); cooldown = Date.now() + 15000; renderAccess(); };
      break;
    case "link-valid":
      title = mailFlow === "verify" ? "Email verified" : "Link ready";
      body = mailFlow === "forgot" ? link("reset", "Set a new password")
        : mailFlow === "magic" ? '<button class="primary" id="magic-continue">Continue to workspace</button>'
        : link("signin", "Continue to sign in");
      break;
    case "link-expired":
    case "link-used":
      title = route === "link-expired" ? "This link has expired" : "This link has already been used";
      body = `<p>${link(mailFlow === "verify" ? "email" : mailFlow, "Request a new link")}</p><p>${link("signin", "Back to sign in")}</p>`;
      break;
    case "organisation":
      if (workspaceName) { go("home"); return; }
      title = "Create your organisation";
      body = '<p>1. Organisation → 2. Business entity</p>' + form(`<label>Organisation name<input name="organisation" value="${html(setup.organisation)}" placeholder="ABC Group" maxlength="120" required aria-describedby="org-help"></label>
        <small id="org-help">One organisation can manage multiple business entities.</small>` + submit("Continue to business entity"));
      handle = data => {
        const name = data.organisation.trim();
        if (name.length < 2 || name.length > 120) return { field: "organisation", message: "Enter 2–120 characters." };
        setup.organisation = name;
        go("entity");
      };
      break;
    case "entity":
      if (workspaceName || !setup.organisation) { go(workspaceName ? "home" : "organisation"); return; }
      title = "Create your first business entity";
      body = '<p>1. Organisation → 2. Business entity</p>' + form(`
        <label>Business entity name<input name="entity" value="${html(setup.entity)}" placeholder="ABC Distributors" required maxlength="120"></label>
        <label>GSTIN (optional)<input name="gstin" value="${html(setup.gstin)}" aria-describedby="gst-help"></label><small id="gst-help">Checks GSTIN format only.</small>
        <label>Industry<select name="industry" required>${["", "Trading / Distribution", "Manufacturing", "Services", "Other"].map(value => `<option value="${value}" ${setup.industry === value ? "selected" : ""}>${value || "Choose industry"}</option>`).join("")}</select></label>
        <label>Financial year start<select name="year">${["1 April", "1 January", "1 July", "1 October"].map(value => `<option ${setup.year === value ? "selected" : ""}>${value}</option>`).join("")}</select></label>
        <label>Timezone<input value="Asia/Kolkata" readonly></label><label>Base currency<input value="INR (₹)" readonly></label>
        <div class="actions"><a href="#organisation">Back</a>${submit("Create organisation and business")}</div>`);
      handle = async data => {
        Object.assign(setup, data, { entity: data.entity.trim(), gstin: data.gstin.trim().toUpperCase() });
        if (!setup.entity) return { field: "entity", message: "Enter a business entity name." };
        if (setup.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(setup.gstin)) return { field: "gstin", message: "Enter a valid 15-character GSTIN format." };
        if (liveAuth.client) {
          const { error } = await liveAuth.client.rpc("sahay_initial_setup", {
            p_organisation: setup.organisation, p_entity: setup.entity, p_gstin: setup.gstin,
            p_industry: setup.industry, p_year: setup.year,
          });
          if (error) throw error;
          await liveAuth.lookup();
          return;
        }
        workspaceName = setup.entity;
        go("home");
      };
      break;
    case "choose":
      title = "Choose workspace";
      body = liveAuth.client ? liveAuth.workspaces.map((row, index) => `<p><button type="button" data-workspace="${index}">${html(row.name)} · ${html(row.organisation)}</button></p>`).join("")
        : `<p><a href="vyapar-workflows.html">Reference Retail Shop</a></p><p><a href="vyapar-workflows.html#scenario-analysis">Sample planning workspace</a></p>`;
      break;
    case "lookup":
      title = "Workspace unavailable";
      body = '<p>The workspace lookup could not finish.</p>' + (liveAuth.client ? form(submit("Try again")) : link("choose", "Try again"));
      if (liveAuth.client) handle = () => liveAuth.lookup();
      break;
    case "home":
    case "import":
      if (!workspaceName) { go("organisation"); return; }
      title = html(workspaceName);
      body = `<div class="workspace"><nav aria-label="Workspace navigation">${link("home", "Home")}${link("import", "Import data")}${link("signout", "Sign out")}</nav>
        <section>${route === "home" ? `<h2>Home</h2><p>${html(workspaceName)} is ready to use.</p><p>No financial records yet.</p>${link("import", "Import data")}` : '<h2>Import data</h2><p>Data import is a preview in this onboarding demo.</p>'}</section></div>`;
      break;
    case "signout":
      if (liveAuth.client) {
        title = "Sign out";
        body = form(submit("Sign out"));
        handle = async () => {
          const { error } = await liveAuth.client.auth.signOut({ scope: "local" });
          if (error) throw error;
          go("signin");
        };
        break;
      }
      account = "";
      workspaceName = "";
      for (const key of Object.keys(setup)) delete setup[key];
      go("signin");
      return;
    default:
      title = "Sign in";
      body = '<p>Sign in to your Sahay Finance account.</p>' + form(emailField() + password("Password", "password", false)
        + '<button type="button" id="password-toggle" aria-pressed="false">Show password</button>'
        + link("forgot", "Forgot password?") + submit("Sign in") + '<button type="button" id="magic">Get a magic link</button>')
        + `<p>New to Sahay Finance? ${link("signup", "Create an account")}</p>
        <details><summary>Demo sign-in states</summary><label>Outcome<select id="outcome"><option value="new">Verified · no workspace</option>
        <option value="returning">Verified · one workspace</option><option value="multiple">Verified · multiple workspaces</option>
        <option value="unverified">Unverified email</option><option value="invalid">Invalid credentials</option>
        <option value="unavailable">Service unavailable</option><option value="lookup">Workspace lookup fails</option></select></label></details>`;
      if (liveAuth.client) body = body.split("<details>")[0];
      handle = async data => {
        email = data.email;
        if (liveAuth.client) {
          const { data: result, error } = await liveAuth.client.auth.signInWithPassword({ email, password: data.password });
          if (error?.code === "email_not_confirmed") { mailFlow = "verify"; go("email"); return; }
          if (error?.code === "invalid_credentials") return { message: "Invalid email or password" };
          if (error) throw error;
          await liveAuth.enter(result.user);
          return;
        }
        const outcome = document.querySelector("#outcome").value;
        if (outcome === "invalid") return { message: "Invalid email or password" };
        if (outcome === "unavailable") return { message: "Sign-in is unavailable. Try again." };
        if (outcome === "unverified") { mailFlow = "verify"; go("email"); return; }
        if (account !== email) { workspaceName = ""; for (const key of Object.keys(setup)) delete setup[key]; }
        account = email;
        if (outcome === "returning") location.href = "vyapar-workflows.html";
        else go(outcome === "multiple" ? "choose" : outcome === "lookup" ? "lookup" : workspaceName ? "home" : "organisation");
      };
  }
  document.title = "Sahay Finance | " + (route === "home" || route === "import" ? workspaceName : title);
  app.innerHTML = `<h1>${title}</h1>${body}${liveAuth.client ? "" : demo}`;
  for (const button of app.querySelectorAll("[data-workspace]")) button.addEventListener("click", () => {
    liveAuth.select(liveAuth.workspaces[Number(button.dataset.workspace)]);
    go("home");
  });
  const current = app.querySelector("form");
  if (route === "entity") current.addEventListener("input", () => Object.assign(setup, Object.fromEntries(new FormData(current))));
  const toggle = app.querySelector("#password-toggle");
  toggle?.addEventListener("click", () => {
    const input = current.elements.password;
    const visible = input.type === "password";
    input.type = visible ? "text" : "password";
    toggle.textContent = visible ? "Hide password" : "Show password";
    toggle.setAttribute("aria-pressed", visible);
  });
  app.querySelector("#magic")?.addEventListener("click", () => { email = current.elements.email.value; go("magic"); });
  app.querySelector("#magic-continue")?.addEventListener("click", () => { account = email; location.href = "vyapar-workflows.html"; });
  if (route === "email") {
    const update = () => {
      const seconds = Math.max(0, Math.ceil((cooldown - Date.now()) / 1000));
      current.querySelector("button").disabled = seconds > 0;
      app.querySelector("#cooldown").textContent = seconds ? `You can resend in ${seconds} seconds.` : "";
    };
    update();
    timer = setInterval(update, 1000);
  }
  current?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = current.querySelector('button.primary');
    if (button.disabled) return;
    button.disabled = true;
    const original = button.textContent;
    button.textContent = route === "entity" ? "Creating organisation and business…" : route === "signin" ? "Signing in…" : "Submitting…";
    await new Promise(resolve => setTimeout(resolve, 200));
    if (!current.isConnected) return;
    let error;
    try { error = await handle(Object.fromEntries(new FormData(current))); }
    catch (failure) {
      error = { message: failure.status === 429 ? "Too many requests. Wait a moment and try again."
        : "The request could not be completed. Check your details and try again." };
    }
    current.querySelector("[role=alert]").textContent = error?.message || "";
    if (error?.field) {
      const input = current.elements.namedItem(error.field);
      current.querySelector("[role=alert]").id = "form-error";
      input.setAttribute("aria-errormessage", "form-error");
      input.setAttribute("aria-invalid", "true");
      input.focus();
    }
    button.textContent = original;
    button.disabled = false;
  });
}
window.addEventListener("hashchange", renderAccess);
if (liveAuth.hosted) {
  app.textContent = "Loading sign-in…";
  liveAuth.connect().catch(() => {
    app.textContent = "Sign-in is unavailable. Check the Vercel authentication configuration and reload to retry.";
  });
} else renderAccess();
