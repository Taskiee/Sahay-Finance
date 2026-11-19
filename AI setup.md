# Activate the shared Ask Sahay assistant

Run **Query 23.sql once, after Query 22**. Keep previously applied migrations; do not rerun them. Keep your existing Groq key, `SAHAY_AI_ENABLED=true` and Supabase publishable key. No new account, model download or environment variable is needed. Refresh the deployed website after the migration.

Ask Sahay now uses one conversation; there is no answer-mode selector. This milestone connects:

- Credit sales/purchases using saved parties/items and exact due dates, or fully settled cash/bank sales/purchases using a named account.
- Standalone paid expenses using an explicit amount, saved category and saved money account.
- Payments against one saved pending recurring expense occurrence, with its actual amount and account.
- Expected collection/payment dates for one open document, preserving issued due dates.
- Customer collections against one outstanding invoice.
- Supplier payments against one outstanding purchase bill.
- “Explain my finances” with posted cash, bank, dues, inventory, this month’s sales/costs/expenses/profit, overdue amounts and the next seven days’ dues.
- Links to supported screens.

Examples (use names saved in your business):

> Record a paid expense of INR 250 under Rent from Cash today.

> Record INR 500 received from Meera Stores into Main bank against invoice [reference].

> Pay INR 600 to Heera Stores from Main bank against bill [reference].

> Book a purchase of 2 Cooking Oil bottles from Heera Stores at INR 60 each, fully paid from Main bank today.

> Update the expected collection date for Meera Stores invoice [reference] to [an exact future date].

> Pay the Monthly rent occurrence due [exact due date], actual amount INR 500, from Main bank today.

> Explain my finances.

Missing details remain in a structured pending task, so “Cash” can answer an account question without retyping the expense. A financial question can be asked while an entry is pending. Review every field before selecting **Confirm**. The assistant never posts merely because a message was sent. Changes to a pending draft cancel the previous review; a cancelled/replaced draft cannot be confirmed. Confirmation is idempotent and rechecks permissions, funds, source outstanding, stock and review version. Refresh a stale review and check it again.

Expenses, collections, supplier payments and full cash/bank settlements post **today only**. A fully settled sale/purchase creates the document and full receipt/payment atomically; insufficient funds or a failed settlement leaves neither a partial document nor stock movement. Partial settlement within a new document request remains unsupported: create a credit document, then record a collection/payment separately.

Expected-date changes affect only outstanding document lines and the cash forecast. Original due dates stay unchanged. No receipt/payment is created. Changes to source balances/dates/notes require a refreshed review. An omitted promise note preserves existing notes; an explicit note replaces them.

Recurring expense payment selects exactly one Pending occurrence by plan name and due date/reference. Enter the actual amount and account explicitly. Confirmation links the expense posting and marks the occurrence Paid, removing its pending forecast commitment. It cannot be paid twice; reversal through the existing expense screen returns it to Pending. Standalone expenses remain separate. General collection/payment notes remain review context, not a dedicated persisted payment-note field.

Financial explanations use calculations from the authenticated finance snapshot, not invented model figures. The direct “Explain my finances” route needs no Groq call, works for read-only members, and shows the current calendar month explicitly. It is not a historical comparison or a trained forecast. Forecast/source links open the existing dashboards. GST filing/classification, returns, master creation, stock adjustments, transfers, corrections and multi-step workflows are **not yet connected to assistant commands**; their normal screens remain available. Unsupported commands must not claim completion.

## Provider and data boundary

The existing Groq Free setup remains in use: one model call per supported conversational AI request, no model call for confirmation, no paid fallback. Shared limits remain 100 attempts per India day and 3 per minute, including failures. Groq’s own token/request limits can be lower. Completed request retries use cached results. Keep the provider account on Free; an API key alone cannot establish its billing plan.

Only bounded saved party/item names, stock, money account names/balances, expense category names, outstanding document references, the pending task, current instruction and recent assistant-entry history are sent to Groq. Purchase costs must be supplied explicitly; selling prices are omitted from the shared catalog. File contents and financial/dashboard answer history stay outside the provider request. Attachments still use the existing local file/OCR readers and cannot directly post transactions.

The provider key stays on Vercel. The model produces named arguments; the server and database validate them and store an unposted review. Actual posting uses the existing authenticated accounting functions. No service-role key, arbitrary SQL or unrestricted screen automation is exposed. Drafts expire after 24 hours. Draft/request metadata is excluded from business backups; confirmed entries are ordinary records included in reports and backups.

## Verification

Local PostgreSQL checks cover expenses/categories, collections, supplier payments, unchanged books before confirmation, cached/repeated confirmation, stale balance and outstanding checks, cancellation/replacement, roles and own-user draft isolation. Concurrent expense checks prevent overspending. Existing credit-sale/purchase and quota/concurrency checks still pass. Browser checks cover the unified panel, clarification/task retention, intervening financial questions, replacement, confirmation, cancellation, links, mobile width and existing attachments/OCR. Provider responses in automated tests are simulated. Verify a sample business after running Query 23; no live business entry was posted by these tests.
