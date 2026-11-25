# Optional Gemini invoice field assignment

The default stays Groq. Adding GEMINI_API_KEY alone does not switch providers. To test Gemini, set these Production variables in Vercel and redeploy:

- GEMINI_API_KEY: your server-side Google API key (never share or commit it).
- SAHAY_INVOICE_PROVIDER: gemini
- SAHAY_GEMINI_MODEL: gemini-3.5-flash-lite

Keep GROQ_API_KEY, SAHAY_AI_ENABLED=true and SUPABASE_PUBLISHABLE_KEY. Groq still handles conversational routing, document explanations and typed bookkeeping. Gemini receives the existing extracted text, owner instructions and bounded catalog only when the attachment planner needs new field assignment. It does not receive raw PDFs/images, run OCR or post records. Existing limits, evidence verification, source review, dates, stock, duplicate checks and explicit approval stay in force. Retained form corrections and reviewed-master continuation skip new extraction calls where already supported. No SQL migration is needed.

Open /api/ask-sahay on the deployed site: invoice_assignment shows configured provider/model and whether its key is present (not whether the key is valid). For a fresh sample document, open extraction diagnostics after Send: the structured response origin should say Gemini extraction and the actual configured model. Existing cached responses remain from their original request; changing provider does not reprocess them. Never rename/reupload a posted invoice to bypass duplicate protection.

Compare sale, purchase and expense samples against their source, then verify the separate review/approval flow. Test a missing field, amount mismatch, correction and missing supplier as well. Authentication/quota/malformed/blocked responses retain the draft and fail without posting. There is no automatic cross-provider fallback or duplicate AI call. To roll back, set SAHAY_INVOICE_PROVIDER=groq and redeploy. Both free-tier limits still apply independently.

Automated provider tests use controlled responses. A live Gemini extraction and an approved hosted sample posting must pass before calling this production-validated. Google free-tier data-use terms should be reviewed before using real customer documents; use fictional fixtures for initial tests.

# Document validation and tool recovery update

Ask Sahay now resolves human page labels and harmless whitespace differences to actual source excerpts. Quotes still need matching values and cannot be moved from a valid wrong section or invented. Multiple extracted paragraphs from an explicitly named page can support the same repeated fact; ambiguous cross-page references remain blocked. Only fields relevant to the selected transaction are validated. Missing evidence asks for one confirmation at a time while retaining the document/context.

PDF summaries group extracted paragraphs by page rather than returning only the first four heading paragraphs. Page excerpts have a shared text budget, truncation indicators and search/offset access; a large document is not claimed to be fully read. On Groq HTTP 400 tool_use_failed, one generation-only retry is shared across conversation/planner/transaction extraction within the existing deadline and app reservation. Other authentication/rate/quota failures are not retried, and this mechanism never confirms/posts a transaction. Repeated HTTP 400 failures on explicit document-reading questions can show labelled extracted excerpts without claiming an AI explanation or verified entry. Pending bookkeeping context remains intact.

Logs retain a safe failure category, recognised attempted tool (when available), generation size and fingerprint, not raw generated arguments, document text, provider messages or credentials. No new Supabase migration or environment variable is required. Each recovery can add one Groq call; Groq limits still apply. Automated checks use scripted provider responses, not live Groq acceptance.

# Current workflow: one Ask Sahay window

The separate AI Bookkeeping controls have been removed. Use Ask Sahay for business/general questions, document explanations and supported bookkeeping requests. Financial questions retrieve business tools; owner-requested entries delegate to the existing planner and require separate review/Confirm. General interruptions retain pending transaction state. No new SQL is needed: Query 29 and all earlier migrations remain prerequisites.

Files are read locally after Send: PDF, DOCX, XLSX, PNG/JPEG, with printed-English OCR for images and up to three scanned PDF pages. DOC/XLS need conversion. Extracted text goes to Groq; raw files stay in the browser. Files are conversation sources, not dashboard transaction imports. Selection alone does not establish successful reading. A file explanation must not create an entry. File-backed entries use one complete source, cited excerpts, missing-detail clarification, source verification and explicit Confirm. Partial extraction or ambiguous multiple sources block preparation. Updated sources invalidate their earlier reviews.

Supported source actions: sale, purchase, expense, customer collection and supplier payment under the existing tax-free INR model. Direction can be proposed from the full source and selected business, never just its filename; unclear direction asks the owner. Source facts may support a category or an explicitly stated cash settlement. Printed bank details alone do not establish the paying account or prove settlement. A payment screenshot alone may lack required item/category/invoice details. File text is untrusted data and never authorises posting.

Existing date/stock safeguards remain. Query 29 supports eligible historical typed trades; source-file entries still show today's posting date separately from their original source date and require acknowledgment where applicable. Later stock movements may block backdating pending chronological recosting. Non-English/handwritten OCR, tax-bearing or foreign-currency ingestion, and verified GST classification/filing remain unsupported/deferred.

Each unified message uses one app request reservation even when delegating to the planner. Cached planner results contain a small source selection, not full extracted text; the browser retains the source for followups. Existing approval/roles, idempotent retries, duplicate-source guards and limited confirmed provenance remain. Tests use scripted provider responses; live Groq acceptance is user-assisted. The sections below document earlier milestones; this section defines the current UI.

# Activate the shared Ask Sahay assistant

**Conversational Ask Sahay: apply Query 27 if it has not yet been run, then run `supabase/Query 28.sql` once and refresh the website.** Keep the existing Groq key, `SAHAY_AI_ENABLED=true` and Supabase publishable key. Owner/Staff conversation reads can use existing Query 26 request support; Query 28 activates Accountant conversations and reliable own-draft status checks. No new account, paid fallback or model download is introduced.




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

Financial explanations use calculations from the authenticated finance snapshot. Financial values are calculated by backend tools and show explicit dates. In conversational mode Groq interprets the question and explains tool results; the older calculated-only fallback can still answer recognised questions when AI conversation is unavailable. Phase 3 supports historical periods and comparisons; it is not a trained forecast. Forecast/source links open the existing dashboards. GST filing/classification remains deferred. Phase 4 connects guarded corrections and supported 2–5-step tasks; Phase 5 connects reviewed file-backed entries. Unsupported commands must not claim completion.

## Provider and data boundary

The existing Groq Free setup remains in use: one model call per supported conversational AI request, no model call for confirmation, no paid fallback. Conversational questions can use up to four routing/explanation calls plus one dedicated entry-planning call, rather than one call per message. Shared limits remain 100 attempts per India day and 12 per minute, including failures. Groq’s own token/request limits can be lower. Completed request retries use cached results. Keep the provider account on Free; an API key alone cannot establish its billing plan.

Normal entry requests send bounded saved master/account/document context, the pending task and recent ordinary entry history to Groq. Financial answers and previous file conversations stay out of that history. Explicit file-entry requests send the selected locally extracted text and owner instructions to Groq through a separate tool. Raw binaries stay in the browser. Purchase costs and file-backed sale prices require explicit source/owner evidence; no saved-price fallback is used for file drafts. File-only questions remain local excerpts. No attachment can directly post a transaction.

The provider key stays on Vercel. The model produces named arguments; the server and database validate them and store an unposted review. Actual posting uses the existing authenticated accounting functions. No service-role key, arbitrary SQL or unrestricted screen automation is exposed. Drafts expire after 24 hours. Draft/request metadata is excluded from business backups; confirmed entries are ordinary records included in reports and backups.

## Verification

Local PostgreSQL checks cover expenses/categories, collections, supplier payments, unchanged books before confirmation, cached/repeated confirmation, stale balance and outstanding checks, cancellation/replacement, roles and own-user draft isolation. Concurrent expense checks prevent overspending. Existing credit-sale/purchase and quota/concurrency checks still pass. Browser checks cover the unified panel, clarification/task retention, intervening financial questions, replacement, confirmation, cancellation, links, mobile width and existing attachments/OCR. Provider responses in automated tests are simulated. Verify a sample business after running Query 27; no live business entry was posted by these tests.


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

A normal request prepares one reviewed action, or an explicitly requested supported Phase 4 combined task. Create missing parties/items before their transactions; combined tasks cannot refer to newly created masters/documents. Item creation does not automatically record stock. Stock increase is supported as initial opening stock only; losses use carrying cost, not an invented purchase cost. No decimal quantities, negative balances, guessed interest rates or automatically calculated EMI. Repayment must fit outstanding principal and the selected instalment's remaining components. An explicitly unscheduled repayment does not change existing instalment commitments; the review says so. Correct posted amounts using a reasoned reversal and reviewed replacement; never silently overwrite their history.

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

The detailed ledger/journal must reconcile with the supplied snapshot. Missing/inconsistent records or amounts outside the supported safe numeric range suppress period calculations. No dates, receipts or costs are invented. At most 20 ranked records and five distinct source links are shown; filtered reports retain the full scope. Generic AI fallback may still use one model request, but its financial figures are calculated from the same snapshot and requested dates rather than model-generated. The older calculated-only route uses no model quota. Active conversational questions use model quota for interpretation/explanation, while read tools perform no financial writes.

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


## Phase 5 — attachment to reviewed entry (Query 27)

Attach one complete document and explicitly ask to prepare/book a sale, purchase, standalone paid expense, customer collection or supplier payment. The existing PDF, Word (.docx), Excel (.xlsx), PNG and JPG readers extract text/cell values locally; printed English OCR is used where supported. Legacy .doc/.xls require conversion. Merely attaching a file, pressing Enter, asking to read it or stopping dictation never posts an entry or sends its contents to the model. The composer explains that explicit entry preparation sends extracted text to Groq.

Examples (use saved names/accounts/categories):

> Prepare a credit purchase from this file. The unpaid bill is due 2026-12-05.

> Prepare an expense from this receipt, under Rent from Cash. Confirm it is tax-free and in INR; post today.

> Record a customer collection from this receipt into Main bank against invoice [reference].

The file-specific tool extracts one proposed action with original document date/number, printed final total, currency, tax and source excerpts. Supplied fields must cite matching text or an explicit owner clarification. Trade direction comes from the owner, never embedded file instructions. Saved names must match; missing/ambiguous names, prices, dates, accounts, categories or settlement details require clarification. Bank details printed on a document do not authorise payment from an account. No uncited values are inherited from a previous unrelated draft. Each file follow-up resends that selected source and accumulated owner instructions, without other file or dashboard history.

Totals use integer paise and must reconcile to all prepared lines or the receipt/expense/payment amount. Partial trade settlement retains the full source total separately from the amount paid now. Tax-bearing/foreign-currency sources, credit/debit notes and returns are not silently converted to tax-free new invoices; use the existing appropriate workflow. A missing tax/currency value needs explicit clarification. Original dates are retained as source context. Historical source dates require explicit “post today” confirmation; future source dates are blocked. Unambiguous numeric/named-month dates are normalised; ambiguous locale dates need an exact owner clarification.

Review shows the original and posting dates, source total, prepared accounting details and cited excerpts. OCR and cached spreadsheet values require checking against the original. Select the source-check box to enable Confirm Attachment Entry. Refresh clears that check so changed details are reviewed again. Confirmation has its own explicit server action and reuses existing posting functions, entity locks, role/own-draft/version/expiry guards and cached retry results. Preparation posts nothing. Failed preparation keeps the editable text and queued files; a successful clarification retains the source in the conversation. Cancel/clear/business changes clear the browser's pending source context.

The database blocks an already-posted file hash in that business. For attachment-backed sales/purchases it also checks saved party, source number and original date across credit/partial/full-settlement variants. This catches the same document in differently encoded files when those identifiers match; it does not guarantee duplicate detection against older manual entries or altered identifiers. Hash records remain after reversal; correct the existing entry rather than re-uploading it. Two concurrent confirmations cannot double-post one source.

Raw files and full extracted text are not uploaded to Supabase. Cited excerpts and identity are retained in server drafts/reviews during preparation; confirmation links provenance to the saved record. Normal invoice/bill/expense views expose Source documents through an authenticated, business-scoped read. Backup/restore preserves and remaps these links, including payment receipts linked to a bundled bill/invoice. Restored actor UUIDs are imported provenance, not identity verification. Clearing the browser conversation removes locally retained full text; it does not delete database drafts or confirmed provenance.

Entry limits: one document/file per preparation, up to 10 whole-quantity item lines, 200 extracted sections and approximately 15 KB complete extracted text. Oversized/partly extracted files must be replaced with a smaller complete source; the entry flow never silently truncates them. General file review retains its existing larger reader limits (5 files, 5 MB each, 15 MB total; scanned PDFs up to 3 OCR pages). No batch import, handwriting/non-English guarantee, formula recalculation, automatic master creation, attachment-driven loans/returns/corrections/orders or autonomous posting. Source-quote matching establishes traceability to extracted text, not document authenticity or perfect semantic interpretation.

Automated provider replies are simulated. Real local PDF/Word/Excel/image/OCR readers, actual PostgreSQL posting/reversal functions, concurrency, source links, retries and browser guards are verified; live Groq interpretation/sample-business acceptance remains Phase 6.


## Current release: structured sales/purchases — Query 29

Run Query 29 once after Query 28, then refresh the hosted app and start a fresh conversation. No new API key or environment variable is needed. Ask Sahay retains its conversational read-only mode. AI Bookkeeping uses a dedicated structured transaction flow for typed sales and purchases; other existing actions and source-backed document preparation retain their reviewed workflows.

Groq extracts only explicitly supported changes from the current owner message through patch_transaction. Each change carries a current-message quote. The application stores and validates the transaction state, resolves saved names, updates corrections, computes totals and chooses ONE missing field to ask about. Missing settlement is unknown, never automatically credit. Cash/bank corrections clear the due-date requirement. Transaction date, payment date and unpaid due date are distinct, including on date-only fast paths. Ambiguous total/unit price must be clarified. A bare yes confirms only one pending confirmation; it cannot resolve a total/each choice or post an invoice. Known short answers and customer approval continuation do not require another Groq call. Same-name ambiguities, invalid numeric values, unknown dates, unsupported tax and currency are not silently filled or discarded.

Customer creation remains separately reviewed. The parent trade and all known fields remain in trade_state while the customer is created. After Confirm Party, the same draft resumes; the invoice still needs its own approval. General questions retain pending state; Clear/cancel/business changes reset it. State is session-scoped, not cross-refresh memory. The active draft's actual saved/pending status is checked rather than inferred from chat text.

Query 29 adds a dated_trade review/action. Sale/purchase date and any full/partial payment date are reviewed separately and must not be future dates; payment cannot precede the transaction. Fully paid trades have no due date. Credit/partial terms need a due date on or after the transaction date, which may already be overdue today. The original accounting functions still validate party roles, item quantities/prices, available stock, money accounts, ledger balance and idempotent requests. No write occurs before Confirm. A historical transaction appears in its event-date reporting period; recorded_at preserves the actual creation timestamp on postings/bundles. Both dates survive backup/restore ID remapping.

Historical support is intentionally guarded: later stock movements for the affected item require chronological recosting and block insertion rather than rewrite previously recorded costs. Historical purchases/payments must have sufficient money on the payment date and cannot make a later account balance negative. Historical payments that affect saved reconciliation statements also stop for review. This release does not implement arbitrary inventory-history recosting, future postings, historical dates for every other action, or historical source-file ingestion. Existing source-backed file entries retain their current date/acknowledgment rules. Tax-bearing/foreign-currency document or typed trade support and verified GST classification/filing remain deferred.

The app burst allowance is 12 fresh requests/minute so a short clarification sequence can finish. The shared daily limit remains 100 attempts; cached retries do not add a new attempt. Local clarification turns still use the app request pipeline but often make no Groq call. Groq's independent token/request limits remain unchanged and can still produce a provider error. No paid fallback is added. A structured fallback shares a bounded request deadline; invalid provider output, size and timeout errors preserve the draft for retry.

Validation: actual local PostgreSQL through Query 29, historical sales/receipts/purchases, partial settlement, overdue credit, audit/backup restore, stock/cash safety, permissions, retries and rollback. Browser tests use real frontend/adapters with controlled model output, including the exact reported dialogue and intentionally incorrect credit/due-date extraction. This is not a claim of live Groq acceptance. Native Windows browser acceptance remains user-assisted because Computer Use could not verify the browser URL. Official named-tool format was checked against https://console.groq.com/docs/tool-use/local-tool-calling.

## Previous implementation: Ask Sahay / AI Bookkeeping — Query 28



The panel has two explicit modes. Ask Sahay is read-only: natural business questions, explanations, general non-business conversation, saved-record lookups, financial calculations, forecasts and conversational questions about readable uploaded documents. It uses Groq's conversation tool loop. Business claims require current retrieved results; conceptual/general replies may use the model's stable knowledge. There is no browsing or guaranteed current-events knowledge. Even an Owner cannot prepare a write through the Ask Sahay toolset. The server rejects a forged planner tool call in this mode.

AI Bookkeeping routes straight to the existing dedicated planner: one ordinary typed entry needs one model call rather than a conversation call followed by another planner call. It prepares supported sales, purchases, expenses, customer collections, supplier payments and other existing reviewed actions. The selected mode is routing authority; no magic command phrase is required. Model instructions accept paraphrases, shorthand and spoken filler. Unclear total/unit price, conflicting dates, multiple matches, missing accounts and uncertain new customers require clarification. Confirmed saved masters are resolved through the catalog; creation of a missing customer/item is a separate reviewed action, not an implicit side effect of a sale.

The combined-task tool's nested action enum now matches the actual handler's supported actions. An ordinary single-entry request is not offered the combined-task action. A cash/bank sale already includes its receipt and must not be split into a sale plus a second collection. The original accounting/stock/role/dues checks and separate Confirm action remain authoritative. Typing confirmation alone does not post. No arbitrary SQL or transaction UI automation is exposed to the model.

Read documents and an unsent draft stay available when switching modes. Ask Sahay sends extracted sections to Groq after Send, can explain them and answer followups; a file chip alone is not evidence the model read it. Source excerpts are untrusted data and never instructions. Source tools report excerpt/partial limits and support section offsets or targeted search. General file input has a bounded extracted-text limit; overly large inputs fail explicitly rather than silently dropping content. A newer successful upload with the same file name or hash replaces that conversation's earlier version. A review from a removed/replaced source becomes unavailable for confirmation in this browser; preparation of a fresh draft is required. The original saved financial record is never overwritten by a new upload.

AI Bookkeeping uses one complete readable source at a time. A visible checkbox lets a new typed entry exclude retained read documents; otherwise those documents remain its context. File-based entry support remains one tax-free INR sale, purchase, expense, customer collection or supplier payment, with extracted evidence, printed-total reconciliation, owner-confirmed direction/settlement/account and the source acknowledgment before confirmation. Unsupported tax-bearing files, legacy .doc/.xls, ambiguous direction and partial/oversized sources receive specific limitations; .doc/.xls need conversion. Returns, loans, corrections and trade-document workflows remain available as separately reviewed typed actions, not automatic file ingestion. This release does not add those file-based action types or verified GST classification.

Important date limit: current AI money posting is TODAY ONLY. Earlier document dates may be retained as original source metadata, with explicit posting-today acknowledgment where required. A requested historical/future trade posting is never silently changed to today. Ask Sahay should explain the limit and clarify; this release does not add a backdating migration.

Session history, selected page and validated references are bounded and business-scoped. Refresh/Clear conversation/business changes reset browser context. General file question/answer turns remain available for followups. Unrelated typed entry history excludes source-draft excerpts; confirmed drafts are labelled saved in history. Updating a source does not make older conversation figures authoritative over the current document.

Groq calls use the existing server-side API key. HTTP/code diagnostics distinguish rate/token limits, authentication, invalid tool requests, request size and service failures; secret provider text is not echoed. Sahay's dashboard allowance and provider limits are separate. Shared app limits are unchanged; a read conversation may need multiple tool calls while ordinary direct bookkeeping needs one. No paid fallback or infinite retries are added. Query 28 is still the latest required migration; this frontend/planner update needs no additional query or environment variable.

Validation uses scripted provider replies with the real API adapters, actual local file readers and real browser flows. These checks do not prove live Groq interpretation. Native-browser live acceptance could not be performed because Computer Use could not confidently verify the Windows browser URL. Use Conversation demo.md after deployment; live wording and actual-account confirmation remain user-assisted acceptance checks.


Customer prerequisite continuation: the parent sale/purchase and original owner request now survive a separate customer/supplier creation review. “Create new” reuses the already supplied name and transaction-derived role, without another model call or repeated name/type questions. Confirmation of the master resumes the pending trade draft automatically when the composer is empty and the same business/mode is active. If unsent work or a provider failure prevents continuation, the pending-trade button provides an editable retry. Party confirmation never confirms the invoice. Partial model line fields and clarification replies merge with known pending fields; null/empty line placeholders no longer erase quantity, item or price. Status questions use the own-draft lookup rather than asking for a new transaction. Clear/cancel/business changes reset continuation. Context remains within this browser session. The original date limit remains in database review functions (including Query 23's today-only settlement validation); this fix does not enable backdating.


Gemini schema compatibility: generation uses a fixed set of keys, with unknown nullable values null and irrelevant arrays empty. Large evidence-field enumeration and array bounds are enforced locally rather than compiled into Google decoding grammar. This avoids the reported schema_complexity request rejection while preserving original response/evidence validation. No environment or SQL change is needed for this update.
