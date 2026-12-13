const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { mkdirSync } = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
const askSahayAPI = require("./api/ask-sahay");
const { initialiseOrganisations } = require("./organisations");

const assets = new Set(["theme.css", "fonts/mukta/mukta-latin-400-normal.woff2", "fonts/mukta/mukta-latin-500-normal.woff2", "fonts/mukta/mukta-latin-600-normal.woff2", "fonts/mukta/mukta-latin-700-normal.woff2", "fonts/mukta/mukta-latin-ext-400-normal.woff2", "fonts/mukta/mukta-latin-ext-500-normal.woff2", "fonts/mukta/mukta-latin-ext-600-normal.woff2", "fonts/mukta/mukta-latin-ext-700-normal.woff2", "cashflow-ml.js", "cashflow-ml-screen.js", "integrations.js", "parties-screen.js", "items-screen.js", "ml/cashflow-model.js", "ml/demo-shop.js", "screen-polish.css", "index.html", "signin.html", "features.html", "pricing.html", "about.html", "site.css", "site.js", "mobile-shell.js", "favicon.svg", "site-img/app-home.webp", "site-img/cashflow-ml.webp", "site-img/collections.webp", "site-img/invoice-new.webp", "site-img/reports.webp", "site-img/scenario.webp", "site-img/stock.webp", "site-img/whatsapp.webp", "onboarding.js", "live-auth.js", "accounting.js", "cash-bank.js", "inventory.js", "live-documents.js", "expenses.js", "return-documents.js", "multi-documents.js", "dashboard-model.js", "live-dashboards.js", "saved-scenarios.js", "forecast-export.js", "trade-documents.js", "multi-trade-documents.js", "live-administration.js", "live-reports.js", "business-reports.js", "access-management.js", "vyapar-workflows.html", "reference.js", "business-workspace.js", "vyapar-workflows.js", "administration.js", "settings-screen.js", "scenario-analysis.js", "dashboards.js", "ask-sahay.js", "ask-file-reader.js", "ask-correction-cards.js", "ask-attachment-cards.js", "attachment-fields.js", "invoice-inputs.js", "ask-sale-actions.js", "ask-daily-cards.js", "ask-document-cards.js", "assistant-finance.js", "finance-analysis.js", "vendor/sahay-file-worker.js", "vendor/pdf.worker.min.js", "vendor/attachment-reader-NOTICES.txt"]);
for(const file of ['worker.min.js','eng.traineddata.gz','tesseract-core.wasm.js','tesseract-core-simd.wasm.js','tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js','tesseract-core-relaxedsimd.wasm.js','tesseract-core-relaxedsimd-lstm.wasm.js'])assets.add('vendor/ocr/'+file);
const collections = ["drafts", "businessParties", "businessItems", "businessBanks", "bankTransfers", "cashAdjustments", "stockAdjustments", "demoCheques", "demoLoans"];
const draftTypes = new Set(["invoice", "estimate", "proforma", "payment-in", "sale-order", "challan", "sale-return", "bill", "payment-out", "expense", "purchase-order", "purchase-return"]);
const limit = 5 * 1024 * 1024;

function validateState(state) {
  const object = value => value && typeof value === "object" && !Array.isArray(value);
  const identifier = value => typeof value === "string" && /^[a-z0-9-]{1,80}$/.test(value);
  const text = value => typeof value === "string" && value.trim().length > 0 && value.length <= 300;
  const numeric = value => (typeof value === "number" || typeof value === "string") && Number.isFinite(Number(value));
  if (!object(state) || !object(state.settings) || !text(state.settings.businessName)
    || !["cash", "bank"].includes(state.settings.defaultAccount)
    || !["This Month", "Last Month", "All Time"].includes(state.settings.salesPeriod)) return false;
  const options = state.settings.options;
  if (options !== undefined && (!object(options) || Object.keys(options).length > 250
    || !Object.entries(options).every(([key, value]) => /^(general|transaction|print|gst|message|party|item|reminders|accounting|currency)\/.{1,120}$/.test(key)
      && (typeof value === "boolean" || (typeof value === "string" && value.length <= 300))))) return false;
  if (!collections.every(key => Array.isArray(state[key]) && state[key].every(object))) return false;
  for (const key of ["businessParties", "businessItems", "businessBanks"]) {
    if (!state[key].every(row => identifier(row.id) && text(row.name))
      || new Set(state[key].map(row => row.id)).size !== state[key].length) return false;
  }
  if (!state.businessParties.length || !state.businessItems.length
    || !state.businessParties.every(row => ["To Receive", "To Pay"].includes(row.type) && numeric(row.opening ?? 0) && numeric(row.postedDue ?? 0))
    || !state.businessItems.every(row => ["Product", "Service"].includes(row.type)
      && ["purchase", "sale", "opening", "openingCost", "postedQty", "postedValue"].every(key => numeric(row[key] ?? 0)))
    || !state.businessBanks.every(row => numeric(row.opening ?? 0))) return false;
  const keys = new Set(state.drafts.map(row => row.key));
  return keys.size === state.drafts.length
    && state.drafts.every(row => Number.isSafeInteger(row.key) && row.key > 0 && draftTypes.has(row.type)
      && text(row.reference) && text(row.party) && Array.isArray(row.lines) && row.lines.every(object)
      && (row.sourceKey == null || keys.has(row.sourceKey)))
    && state.bankTransfers.every(row => Number.isSafeInteger(row.cents) && state.businessBanks.some(bank => bank.id === row.bank))
    && state.cashAdjustments.every(row => Number.isSafeInteger(row.cents))
    && state.stockAdjustments.every(row => numeric(row.quantity) && numeric(row.cost) && state.businessItems.some(item => item.id === row.item))
    && [state.demoCheques, state.demoLoans].every(rows => rows.every(row => Number.isSafeInteger(row.id) && text(row.name) && text(row.reference) && numeric(row.value)));
}

function createServer(dataFile = path.join(__dirname, ".local-data", "workspace.sqlite")) {
  mkdirSync(path.dirname(dataFile), { recursive: true });
  const db = new DatabaseSync(dataFile);
  initialiseOrganisations(db);
  db.exec(`PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS workspace (
      id INTEGER PRIMARY KEY CHECK (id = 1), revision INTEGER NOT NULL,
      saved_at TEXT, state TEXT
    );
    INSERT OR IGNORE INTO workspace (id, revision) VALUES (1, 0);`);
  const read = db.prepare("SELECT revision, saved_at, state FROM workspace WHERE id = 1");
  const write = db.prepare("UPDATE workspace SET revision = revision + 1, saved_at = ?, state = ? WHERE id = 1 AND revision = ?");
  function readWorkspace() {
    const row = read.get();
    const state = row.state === null ? null : JSON.parse(row.state);
    if (row.revision > 0 && !validateState(state)) {
      throw new Error("Saved workspace failed validation");
    }
    return { version: 1, revision: row.revision, savedAt: row.saved_at, state };
  }

  const send = (res, status, value) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(value));
  };
  const server = http.createServer(async (req, res) => {
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "")) return send(res, 403, { error: "Local access only." });
    try {
      const url = new URL(req.url, "http://localhost");
      if (url.pathname === "/api/ask-sahay") return askSahayAPI(req,res);
      if (url.pathname === "/api/workspace" && req.method === "GET") return send(res, 200, await readWorkspace());
      if (url.pathname === "/api/workspace" && req.method === "PUT") {
        if (req.headers.origin !== "http://" + req.headers.host || req.headers["content-type"] !== "application/json") {
          return send(res, 403, { error: "Save from the local Sahay page." });
        }
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size <= limit) chunks.push(chunk);
        }
        if (size > limit) return send(res, 413, { error: "Workspace exceeds 5 MB." });
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
        catch { return send(res, 400, { error: "Invalid JSON." }); }
        if (input?.version !== 1 || !Number.isSafeInteger(input.revision) || !validateState(input.state)) {
          return send(res, 422, { error: "Workspace records failed validation." });
        }
        const savedAt = new Date().toISOString();
        const result = write.run(savedAt, JSON.stringify(input.state), input.revision);
        if (!result.changes) return send(res, 409, { error: "Another tab saved changes. Use Refresh from local storage before retrying." });
        return send(res, 200, { version: 1, revision: input.revision + 1, savedAt, state: input.state });
      }
      const asset = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (req.method !== "GET" || !assets.has(asset)) return send(res, 404, { error: "Page not found." });
      const contents = await fs.readFile(path.join(__dirname, asset));
      res.writeHead(200, { "Content-Type": asset.endsWith(".html") ? "text/html; charset=utf-8" : asset.endsWith(".css") ? "text/css; charset=utf-8" : asset.endsWith(".txt") ? "text/plain; charset=utf-8" : asset.endsWith(".gz") ? "application/octet-stream" : asset.endsWith(".woff2") ? "font/woff2" : asset.endsWith(".webp") ? "image/webp" : asset.endsWith(".svg") ? "image/svg+xml" : "text/javascript; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      res.end(contents);
    } catch (error) {
      console.error(error);
      send(res, 500, { error: "Local storage could not be accessed." });
    }
  });
  server.once("close", () => db.close());
  return server;
}

if (require.main === module) {
  const port = Number(process.env.SAHAY_PORT || 4317);
  createServer().listen(port, "127.0.0.1", () => console.log("Open http://127.0.0.1:" + port));
}

module.exports = { createServer };
