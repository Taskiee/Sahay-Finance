async function createSahayAuthClient() {
  const response = await fetch("/api/auth-config");
  if (!response.ok) throw new Error("Authentication configuration is unavailable.");
  const { url, key } = await response.json();
  if (!key) throw new Error("Set SUPABASE_PUBLISHABLE_KEY in Vercel and redeploy.");
  const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.49.4");
  return createClient(url, key);
}

const liveAuth = {
  client: null,
  workspaces: [],
  ready: false,
  recovering: false,
  lookupFailed: false,
  activeEntity: null,
  hosted: location.protocol === "https:" || location.hostname === "localhost" && location.port === "3000",

  async connect() {
    const callback = new URLSearchParams(location.hash.slice(1));
    this.client = await createSahayAuthClient();
    let recovery = callback.get("type") === "recovery";
    this.client.auth.onAuthStateChange(event => {
      if (event === "PASSWORD_RECOVERY") recovery = true;
      if (event === "SIGNED_OUT" && account) {
        account = "";
        workspaceName = "";
        this.workspaces = [];
        this.activeEntity = null;
        this.lookupFailed = false;
        for (const key of Object.keys(setup)) delete setup[key];
        go("signin");
      }
    });
    const { data, error } = await this.client.auth.getSession();
    if (callback.has("error_code")) {
      this.ready = true;
      mailFlow = new URLSearchParams(location.search).get("flow") || "verify";
      go("link-expired");
      return;
    }
    if (error) throw error;
    this.ready = true;
    if (recovery && data.session) { this.recovering = true; go("reset"); return; }
    if (data.session?.user.email_confirmed_at) await this.enter(data.session.user);
    if (!location.hash || !data.session) renderAccess();
  },

  async enter(user) {
    if (account !== user.id) {
      workspaceName = "";
      for (const key of Object.keys(setup)) delete setup[key];
    }
    account = user.id;
    await this.lookup();
  },

  async lookup() {
    const { data, error } = await this.client.rpc("sahay_workspaces");
    this.lookupFailed = Boolean(error);
    if (error) { if (location.hash === "#lookup") renderAccess(); else go("lookup"); return; }
    this.workspaces = data;
    if (data.length === 1) this.select(data[0]);
    const target = data.length > 1 ? "choose" : data.length ? "home" : "organisation";
    if (location.hash === "#" + target) renderAccess();
    else go(target);
  },

  select(entity) {
    if (!entity) return;
    this.activeEntity = entity;
    workspaceName = entity.name;
  },

  async send(flow) {
    const redirect = new URL("/", location.origin);
    redirect.searchParams.set("flow", flow);
    const redirectTo = redirect.href;
    const auth = this.client.auth;
    const result = flow === "forgot"
      ? await auth.resetPasswordForEmail(email, { redirectTo })
      : flow === "magic"
        ? await auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo, shouldCreateUser: false } })
        : await auth.resend({ email, type: "signup", options: { emailRedirectTo: redirectTo } });
    if (result.error && (result.error.status === 429 || result.error.status >= 500)) throw result.error;
  },
};
