# Activate the shared Ask Sahay assistant

**Phase 4 activation: run `supabase/Query 26.sql` once, after your already-applied Query 25, then refresh the deployed website.** Keep previous migrations; do not rerun them. No new key, model, account or environment variable is needed. Existing entries and Phase 1–3 actions remain available before Query 26; new corrections/combined tasks ask you to apply it.


Phase 2 adds quotations/proformas, sale/purchase orders, delivery challans, supported quantity conversions and original-document returns/refunds. Ask Sahay uses one conversation; there is no answer-mode selector. This milestone connects:

- Sales/purchases on credit, fully paid, or partially paid using saved parties/items, a named account for settlement, and a due date for the unpaid remainder.
- Create customers/suppliers with duplicate-name checks.
- Create items with an explicit unit label and optional selling price; opening stock starts at zero. Quantities remain whole numbers.
- Opening stock with initial cost, or stock loss/damage at carrying cost, with a reason.
- Transfers between saved cash/bank accounts.
- Loan creation/funding, single repayment instalment setup, and scheduled or explicitly unscheduled repayments with separate principal/interest.
- Standalone paid expenses using an explicit amount, saved category and saved money account.
- Payments against one saved pending recurring expense occurrence, with its actual amount and account.
- Expected collection/payment dates for one open document, preserving issued due dates.
- Customer collections against one outstanding invoice.
- Supplier payments against one outstanding purchase bill.
- “Explain my finances” with posted cash/bank, dues, inventory, period-specific sales/costs/expenses/profit, comparisons, source-linked breakdowns and end-date balances.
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

Money movements, loan funding/repayments and stock adjustments post **today only**; instalment due dates may be current/future. A fully settled sale/purchase creates the document and full receipt/payment atomically; insufficient funds or a failed settlement leaves neither a partial document nor stock movement. Partial settlement saves the document and initial payment/receipt atomically. Supply an initial amount strictly between zero and the document total, a named account, and an exact due date for the remainder. Remaining dues and forecasts use the unpaid amount.

Expected-date changes affect only outstanding document lines and the cash forecast. Original due dates stay unchanged. No receipt/payment is created. Changes to source balances/dates/notes require a refreshed review. An omitted promise note preserves existing notes; an explicit note replaces them.

Recurring expense payment selects exactly one Pending occurrence by plan name and due date/reference. Enter the actual amount and account explicitly. Confirmation links the expense posting and marks the occurrence Paid, removing its pending forecast commitment. It cannot be paid twice; reversal through the existing expense screen returns it to Pending. Standalone expenses remain separate. General collection/payment notes remain review context, not a dedicated persisted payment-note field.

Financial explanations use calculations from the authenticated finance snapshot. Recognised financial questions are calculated without a Groq call, work for read-only members, and show explicit dates. Phase 3 supports historical periods and comparisons; it is not a trained forecast. Forecast/source links open the existing dashboards. GST filing/classification, posted corrections and compound multi-step workflows are **not yet connected to assistant commands**; their normal screens remain available. Unsupported commands must not claim completion.

## Provider and data boundary

The existing Groq Free setup remains in use: one model call per supported conversational AI request, no model call for confirmation, no paid fallback. Shared limits remain 100 attempts per India day and 3 per minute, including failures. Groq’s own token/request limits can be lower. Completed request retries use cached results. Keep the provider account on Free; an API key alone cannot establish its billing plan.

Only bounded saved party/item names, stock, money account names/balances, expense category names, loan names/outstanding principal/instalment references and dates, outstanding document references, the pending task, current instruction and recent assistant-entry history are sent to Groq. Purchase costs must be supplied explicitly; selling prices are omitted from the shared catalog. File contents and financial/dashboard answer history stay outside the provider request. Attachments still use the existing local file/OCR readers and cannot directly post transactions.

The provider key stays on Vercel. The model produces named arguments; the server and database validate them and store an unposted review. Actual posting uses the existing authenticated accounting functions. No service-role key, arbitrary SQL or unrestricted screen automation is exposed. Drafts expire after 24 hours. Draft/request metadata is excluded from business backups; confirmed entries are ordinary records included in reports and backups.

## Verification

Local PostgreSQL checks cover expenses/categories, collections, supplier payments, unchanged books before confirmation, cached/repeated confirmation, stale balance and outstanding checks, cancellation/replacement, roles and own-user draft isolation. Concurrent expense checks prevent overspending. Existing credit-sale/purchase and quota/concurrency checks still pass. Browser checks cover the unified panel, clarification/task retention, intervening financial questions, replacement, confirmation, cancellation, links, mobile width and existing attachments/OCR. Provider responses in automated tests are simulated. Verify a sample business after running Query 25; no live business entry was posted by these tests.


## Phase 1 examples and boundaries

> Create supplier Gupta Wholesale.

> Create item Rice 5 kg, unit bag, selling price INR 350.

> Record opening stock of 10 Rice 5 kg bags at INR 250 per unit, reason Initial inventory.

> Record stock loss of 1 Rice 5 kg bag, reason Torn packaging.

> Book sale of 2 Rice 5 kg bags to Meera Stores at INR 350 each, receive INR 200 into Main bank now, remaining amount due [exact current/future date].

> Transfer INR 500 from Main bank to Cash today.

> Create and fund Shop loan with principal INR 5000 into Main bank today.

> Add one Shop loan instalment due [exact current/future date], principal INR 1000, interest INR 100.

> Repay the Shop loan instalment due [exact date], principal INR 400 and interest INR 50, from Main bank today.

Each request prepares one reviewed action. Create a missing party/item first, then book its transaction; compound workflows belong to a later phase. Item creation does not automatically record stock. Stock increase is supported as initial opening stock only; losses use carrying cost, not an invented purchase cost. No decimal quantities, negative balances, guessed interest rates or automatically calculated EMI. Repayment must fit outstanding principal and the selected instalment's remaining components. An explicitly unscheduled repayment does not change existing instalment commitments; the review says so. Cancelling or correcting posted records remains a normal-screen operation until the corrections phase.

Query 24 adds item unit labels (existing items default to pcs) and preserves them through backups/restores. Old backups without labels restore as pcs. The assistant request/draft metadata remains excluded from backups. Review cancellation/replacement, 24-hour expiry, permission checks, shared provider quotas and cached retries remain unchanged.


## Phase 2 document commands

> Create a quotation for Meera Stores: 2 Cooking Oil bottles at INR 150 each, due [exact date].

> Create a purchase order for Heera Stores: 5 Cooking Oil bottles at INR 60 each.

> Convert quotation [reference] in full to a sale order.

> Convert 2 units from line 1 of sale order [reference] into an invoice.

> Convert the remaining quantities of sale order [reference] into a delivery challan.

> Invoice all remaining quantities of delivery challan [reference].

> Return 1 unit from line 1 of original sales invoice [reference], reason Wrong bottle; refund any paid portion from Main bank.

> Return 1 unit from original purchase bill [reference], reason Damaged packaging; receive any refund into Main bank.

Saving a quotation, proforma, order or challan does not move stock or post dues. Allowed conversions: quotation → sale order (in full); sale order → invoice/challan; proforma/challan → invoice; purchase order → bill. Other sources support explicit partial quantities or an explicit all-remaining instruction. Conversions retain source prices/due dates and link source quantities to the result. Only invoice/bill conversion moves stock and posts dues. It creates a credit document; record its settlement as a separate action. Saving/converting a challan does not move stock until invoicing, matching the existing application workflow.

Returns use an original active invoice/bill, including fully paid documents. Specify line position or item and quantity; ambiguous lines require a reference/position. Original cumulative-price rounding determines return value. Credit reduces each selected line's unpaid balance first; the paid portion is refunded immediately. A named account is mandatory for money movement. Sale refunds require available funds. Purchase returns require enough stock and original cost matching current carrying cost, as on the normal return screen. The assistant cannot override original prices, invent standalone refund amounts, return more than the remaining quantity or bypass stock/cost constraints. Stock, credits and refunds save in one transaction.

Reviews show source links, original/remaining quantities, prices, credit/refund split and the account. Changed source revisions, allocations, payments, stock or refund funds require refreshed review. Repeated confirmations do not duplicate documents/conversions/returns. No automatic posting from attachments: explicit file questions stay with local readers, and business-document commands do not upload prior file contents. The later attachment-to-entry phase remains separate.

Query 25 also fixes backup restore validation for linked invoices when unrelated money postings have zero quantity; invalid linked quantities/prices are still rejected. Tests cover actual backup restoration with conversion/return links. Existing Phase 1 and ordinary document/return screens remain supported. New document/posting dates are today; due dates may be current/future, or unspecified when creating a non-posting document. Maximum 10 lines per assistant request. Document editing and correcting posted returns remain normal-screen actions until the corrections phase.


## Phase 3 — financial analysis (no new Supabase query)

Examples:

> Compare profit this month with last month.

> Explain my finances for October 2026.

> Show expense breakdown from 2026-10-01 to 2026-10-31.

> Why has profit fallen this month?

> Which product has the highest gross profit this month?

> Which product has the highest gross margin this month?

> Which customer has the highest sales this month?

> How much does Meera Stores owe as of 2026-10-31?

> Explain cash movements this month.

> Explain Main bank cash this month.

> How much did I refund last month?

“What about last month?” retains the previous financial topic/focus. Financial questions do not discard an unposted bookkeeping task. Drilldown buttons fill an editable draft; they do not send it. Report links apply the answer’s start/end/party filters, and named-account links open statements with the requested dates.

Supported periods: today/yesterday, this/last week, last/past N days, named months with optional year, this/last month, quarters, calendar years and exact date ranges. Comparisons show both actual ranges. Month-to-date comparisons align prior-month elapsed days where calendar length permits. Week comparisons use the same weekdays; year-over-year uses the corresponding prior-year dates. Margin changes are percentage points. Ambiguous financial-year settings, unsupported relative periods and invalid/future ranges ask for exact dates instead of silently using this month. This is posted analysis; Scenario Analysis remains the forecast screen.

Profit and expense figures reconcile to journal entries in their posting period. Reversals are included on their reversal date, even when the original currently shows Reversed. Product/customer profitability is gross profit before shared expenses. Rankings distinguish gross profit, margin, sales, units, dues and net collections. Supplier/purchase summaries distinguish inventory acquired from expenses. Return summaries split credit against dues and refund money. Historical customer/supplier balances use activity through the end date, while ageing uses currently saved due dates rather than reconstructing historical terms from correction history. Source screens show current names/status.

Cash analysis reconciles opening + posted movement = closing. Loan funding is not revenue; principal repayment is not an expense; purchases tie up inventory before cost is recognised on sale. Combined-account transfers have zero effect, while transfers affect a selected named account. Expense categories include inventory losses and loan interest, with reversals in the correct period. Comparisons explain arithmetic contributions, without inventing market/customer causes.

The detailed ledger/journal must reconcile with the supplied snapshot. Missing/inconsistent records or amounts outside the supported safe numeric range suppress period calculations. No dates, receipts or costs are invented. At most 20 ranked records and five distinct source links are shown; filtered reports retain the full scope. Generic AI fallback may still use one model request, but its financial figures are calculated from the same snapshot and requested dates rather than model-generated. Normal recognised financial questions use no model quota and perform no financial writes.

Tests reconcile answers with the existing reports and with real accounting transactions in a disposable PostgreSQL database, including an Accountant member, historical returns/reversals, stock loss, loans, account transfers, balances and zero model attempts. Browser checks cover date-scoped reports/statements, editable drilldowns, followup context, read-only access, pending-task preservation, retry/missing data, business isolation and mobile width. No production business records are written during development.


## Phase 4 — reviewed corrections and combined tasks (Query 26)

- Reverse a posted entry or a whole sales invoice/purchase bill, with an explicit source reference and reason. Preview original dates/amounts, before/after stock quantities and value, account balances and ledger effects. Originals remain available with an offsetting reversal dated today; this never deletes history or silently overwrites a posted amount.
- Change an issued due date on an invoice/bill whose active lines still have a balance. Exact dates may be historical when correcting terms. This is separate from expected-date edits. Previous/new dates, actor, time and reason are recorded per line, visible in Correction History and retained by backup/restore. Expected dates and payment notes stay unchanged; original bundle payloads remain immutable.
- Combine 2–5 ordered sales/purchases (credit, partial/full settlement), standalone expenses, receipts, supplier payments, transfers, reversals and issued-date corrections. Each step needs its full details and existing saved masters/document references. Review all steps and confirm once. All steps commit together or none commit; a failed request is safe to refresh/retry without duplicate records.
- A dependent correction can reverse an existing collection, reverse its invoice, then rebook the corrected invoice. A purchase can add stock used by a later sale; a transfer can fund a later expense. Issued-date edits do not post money. No model-inferred replacement prices, payments or dates are authorised by confirmation of a different entry.

Examples (substitute real references/names):

> Reverse expense [reference] because it was entered twice.

> Change the issued due date of invoice [reference] to 2026-12-05 because the agreed terms were entered incorrectly. Keep the expected collection date unchanged.

> Reverse expense [reference] because the amount was wrong, then record a replacement expense of INR 250 under Rent from Cash today. Review both together.

> Transfer INR 500 from Main bank to Cash, then record an INR 250 Rent expense from Cash today.

The database rehearses the exact production actions inside a rolled-back subtransaction, with the same entity lock and validations used on confirmation. No postings, date audits or child drafts persist during a preview. Refresh review if source data or balances change. One confirmation uses the same saved request for retries. Read-only members cannot prepare/confirm writes; another editor cannot use your draft. Cancel/replacement and 24-hour expiry remain in force.

Boundaries: no nested workflows, more than five steps, new-master dependencies, references to newly created documents, or combined loans/documents/conversions/returns. Use separate reviewed actions for those. Linked receipts/returns must be reversed first; reconciled entries must be unmarked in the normal screen. Stock/current-cost, selected-account funds, loan/schedule and return-consistency guards remain authoritative. Invoices created from fulfilments require an original-document return instead of reversal, preserving source allocations. Due-date changes require all active source lines to remain open. Historical ageing still uses current saved due dates. Restored history carries the original actor UUID as imported provenance, not a verified identity on a different installation.

Validation uses simulated provider replies, real PostgreSQL posting/reversal functions and browser interactions. Live Groq interpretation with the sample business is reserved for Phase 6.
