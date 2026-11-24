# Ask Sahay reliability: Phase 5 real database posting and recovery

All financial tests ran in a disposable PostgreSQL 16 container named sahay-reliability-p5, with external networking disabled and no exposed database port. No hosted Supabase financial records were changed. The committed migration chain through Query 29 was loaded from Git, preserving local edits to Query 22 and the untracked Query 5.

## What was real and what was controlled

Real: PostgreSQL functions/schema, membership and role checks, review storage, source provenance, posting, journal/cost/stock/dues effects, stale-review validation, idempotent confirmation, rollback and competing transactions. Calls execute as the authenticated database role with a test auth.uid claim.

Controlled: model tool responses, browser session/JWT and initial fictional fixture setup. These tests do not verify the hosted Supabase Auth gateway, email delivery, live Groq wording/latency or Vercel production deployment. Those are Phase 6/live acceptance concerns. Local database checks are not described as hosted posting tests.

## Assistant-to-database posting matrix

The current conversation/planner engines prepared four purchases and four sales (credit/cash/bank/partial), plus cash/bank paid expenses. Every review left accounting unchanged before approval. Every confirmation was repeated with the same request and returned the same saved result.

| Measure after the ten approved entries | Verified amount |
|---|---:|
| Combined available cash/bank | INR 34,560 |
| Customer receivables | INR 260 |
| Supplier payable magnitude | INR 200 |
| Inventory carrying value | INR 1,200 |
| Inventory quantity | 20 units |
| Net sales | INR 600 |
| COGS | INR 480 |
| Expenses | INR 500 |
| Net loss | INR 380 |
| Sum of journal debits minus credits | INR 0 |

A later real expense changed the account after another review was prepared. Old confirmation failed without changing the books; refreshing the review and using its new version succeeded. Cancelled reviews could not post. This is executed by tests/reliability-posting.cjs.

## Real browser and three actual PDFs

The local browser read the actual PDFs, then used the current assistant engines and actual authenticated database functions. It separately approved a missing Hira Stores customer, resumed the original source-backed sale review without posting, and then approved the sale, purchase and Rent expense. The saved invoice link opened the correct source screen.

The first financial confirmation deliberately lost its response after the database committed. The UI preserved the confirmation for retry. Retrying used the same request and created no second posting. A subsequent direct repeat also returned the same record. Three linked source-provenance records were verified.

Before the separate new-item scenario, the three-PDF ledger reconciled to cash INR 250, receivables INR 150, payable magnitude INR 300, 23 stock units carrying INR 1,380, sales INR 150, COGS INR 120 and expenses INR 250, with a zero-sum journal. The new-item scenario then approved Test Soap with zero stock and separately approved its pending credit purchase; only that purchase added two stock units. This is tests/reliability-posting-ui.cjs.

## Regression and concurrency coverage

Thirteen SQL suites passed: accounting, money, inventory, AI sales, AI purchases, assistant, daily/master/partial workflows, documents, corrections, attachments, conversation, business reports and structured dated trades. These include roles/outsiders/private-helper protections, historical safety, backup/restore, source ownership/duplicates and rollback.

Five real concurrency suites passed: assistant spending, daily/master operations, attachments, document conversions/returns and corrections/workflows. They verify no duplicate masters/source postings, overspending, excess stock loss, excess loan principal, duplicate partial purchase, excessive conversion/return or partially saved competing workflow.

## Rerun and release gate

The test harness refuses an arbitrary database container name. Bootstrap uses the committed SQL, not the user's working-tree migration edits. Tests use a fresh fictional entity per posting/browser run. The disposable container is removed after verification.

No new SQL query is required. Main and production remain unchanged. Phase 6 still needs repeated live Groq/authenticated hosted acceptance followed by the authorised final release; no overall product-completion claim is made here. Deferred GST classification/filing remains outside this work.

Final regression result: 243 unit/API tests passed, six simulated-service browser workflows passed, and the separate real-database browser workflow passed. All 13 SQL suites and five concurrency suites passed. Live provider and hosted acceptance remain Phase 6.
