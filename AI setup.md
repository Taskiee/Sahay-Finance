# Activate Ask Sahay credit-sale entry

Complete these steps after the code is deployed. No model download or local server is needed for the professor.

1. Run **Query 20.sql** in Supabase after Query 19.
2. Create a Groq account at https://console.groq.com/ and keep it on the **Free** plan. Do not activate Developer billing or a paid fallback.
3. Create an API key under https://console.groq.com/keys. Do not paste it into a chat, commit it to GitHub or put it into browser code.
4. In the Sahay Vercel project, open Settings → Environment Variables. Add `GROQ_API_KEY` with your key and `SAHAY_AI_ENABLED` with the value `true`. Keep the existing `SUPABASE_PUBLISHABLE_KEY`. Set the values for Production; set Preview separately only if you intend to test there.
5. Redeploy the project so the new environment values take effect, then refresh Sahay Finance.
6. Sign in as Owner or Staff. Open Ask Sahay and select **AI · prepare credit sale**, or type a sale instruction. Use customer/item names that exist in the selected business, a whole quantity, credit terms and a current/future due date. An explicit price is recommended; otherwise the saved sale price is used if present.
7. Review the customer, items, available stock, unit prices, total and due date. Select **Confirm Sale**. Open the returned invoice and verify stock and customer dues. Without confirmation, no sale is posted.

Example (replace the names and date with your actual saved records):

> Book a credit sale of 3 Cooking Oil bottles to Meera Stores at INR 150 each, due on [a current or future date].

Missing/ambiguous names, quantity, credit terms, prices and due date are requested rather than filled with invented values. If stock, names or saved selling prices change, **Refresh review** updates the observed source data; check it again before confirming. Prices explicitly entered in the prepared sale remain its agreed prices. Drafts expire after 24 hours. Up to 10 distinct items are supported. Payments, cash/bank settlement, tax, returns, purchases and arbitrary screen automation are not available through this first AI action. The normal transaction screens remain available.

## Usage and service boundary

The server uses Groq-hosted `openai/gpt-oss-20b`. One AI message makes at most one model call; confirmation and invoice posting do not make another model call. A shared database counter limits this deployment to 100 attempts per India business day and 3 attempts per minute across all users/businesses, including failures. Retries of completed messages use cached results. These application caps do not override Groq's own request/token limits. Large messages or account-level usage elsewhere may exhaust Groq's free allowance earlier. The app shows a retry/limit message and never switches to a paid provider. We cannot infer your Groq billing plan from an API key: keep the account on Free to maintain the zero-spend setup.

The key stays on Vercel. Only a bounded subset of authorised customer/item names, stock and saved selling prices, the current instruction and two recent AI-sale turns are sent to Groq. File excerpts and dashboard conversation turns are excluded from AI-sale history. Existing file readers/OCR still process files locally. No unrestricted SQL, arbitrary code or direct database credential is exposed to the model. The backend validates the model's named arguments and stores a proposal; the signed-in user separately confirms through a permission-checked RPC. Existing stock, journal and idempotency checks perform the actual posting.

The new request/draft tables store fingerprints, results and structured proposals, not raw prompt history. Unposted AI proposals and usage counters are operational metadata and are excluded from business backups. Confirmed invoices are normal business records and remain included in backups and reports.

## Verification status

Local tests use real PostgreSQL for migrations, budgets, source/version checks, atomic invoice posting, roles and concurrent submissions. Provider and browser orchestration tests use simulated Groq responses. A real Groq call cannot be verified until the owner configures the key and enables the feature. Test a sample business first after activation. Professor access uses the existing website and account roles; no installation or API key is needed on their device.
