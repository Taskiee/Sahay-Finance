# Phase 3 and 4 release checks

Run Query 7 in Supabase, followed by Query 7.1 to populate planning inputs for the fictional Sahay Sample Retail Shop. Query 7.1 preserves planning records that already exist.

Run Query 8 after Query 7 to enable saved quotations, proforma invoices, sales orders, delivery challans and purchase orders. Test quotation → sales order → invoice and purchase order → bill. A successful conversion opens the created document, and repeating it returns the same result. Print / Save PDF opens the browser print dialog.

Trade documents currently contain one item with tax-free amounts. A saved delivery challan does not change stock. Its invoice posts the stock movement.

Run Query 9 after Query 8 for business preferences, master edits, CSV imports, exports, extended financial reports and traceable reversals. Run Query 9.1 afterwards for backup restoration. Restore creates a separate business and checks ledger and stock consistency before saving. Existing backups without the additional fields receive defaults.

Use Export & Verify Data to download parties and items or check journal and stock totals. CSV imports require name,type columns and a preview before saving. Type is item, customer or supplier. Set an item's saved sale price under Items → Edit a saved item before using bulk price updates.

To correct a posting, open its details and expand Correct this entry. Provide a reason and select Reverse posting. Reverse linked payments and returns first. Then enter the replacement through the normal form. Correction History preserves the original reference and reason. Historical reports use posting dates for reversals.

Run Query 10 after Query 9.1 to enable staff and accountant access. Open Utilities → Staff Access or Accountant Access as the owner. Save the intended person's email and role, then share the website link manually. The person signs up, verifies their email and signs in using that address. Pending invitations expire after seven days. Staff can record transactions and maintain business records. Accountants can read records, reports and exports. Only owners can manage access, change business settings, create sample businesses or restore backups. Removing access takes effect on subsequent requests.

## Review on the deployed app

1. Sign in and select the sample business. Check the Home balances.
2. Open Dashboard → Collections & Payments. Open the customer document, then save an expected payment date. Refresh to confirm it remains saved.
3. Open Stock & Reordering. Set stock thresholds, then review a reorder and test it in Scenario Analysis.
4. On Scenario Analysis, compare the base and scenario balances. Switch between 30 days and 13 weeks. Edit or remove a saved assumption.
5. Open Profitability and inspect the supporting sale and return records.
6. Ask Sahay about cash, profit, collections or the forecast. Compare its figures to the source dashboard.
7. Sign out, sign in again and verify the workspace is correct. Repeat with a second account and confirm that a workspace ID from the first account cannot be opened.

Forecasts use open documents, entered payment dates and saved owner assumptions. Missing dates and past expected dates are shown for review. Profitability covers the current calendar month. Reorder unit costs use the current carrying cost or last purchase cost if stock is empty.

## Checks performed locally

PostgreSQL migrations and rollback tests cover posting, allocation, stock limits, cash balances, returns, setup retries, planning persistence, and cross-workspace denial. Browser tests cover linked transaction forms, failed saves, retry IDs, dashboard navigation, reorder scenarios, 13-week forecasts, Ask Sahay and mobile width.

Live email delivery, deployed account permissions and saved data require verification after the Supabase migration is applied. Ask Sahay uses predefined calculations and responses. File analysis, external messaging and trained ML forecasting require further implementation and provider configuration.

Run Query 11 after Query 10 for multi-item sale invoices and purchase bills. The existing single-item editor remains available until this migration is applied. The new editor supports 1–100 item lines, saved sale-price defaults, a shared due date, and an atomic stock/ledger save. Bills and invoices display one document reference with line details. Earlier single-item postings and order conversions remain readable.

Open a multi-item document to record a whole-document partial payment. Allocations consume open lines in order; a rejected overpayment rolls back every allocation. Use Return on a line for quantity-based credits/debits under the existing outstanding-balance rules. Use View line / correct for traceable corrections. A payment cannot be returned as a credit after that line is fully settled; refund handling is a separate future workflow. Amounts remain tax-free; GST calculations and multi-item quotation/order conversion are not included in Query 11.

Query 11 backup exports preserve document grouping and restoration remaps the grouped references into the new business. Older backups without grouping remain supported. Local checks cover the migration sequence, atomic multi-line failure, duplicate retries, partial allocations, overpayment rollback, line returns, grouped backup restoration, read-only permissions, editor totals, add/remove rows, saved-price defaults, retries and narrow-screen layout. Browser checks use simulated service responses; live persistence requires applying Query 11 to Supabase.

## Multi-item document workflows (Query 12)

Apply Query 11 first if it has not yet been applied, then run Query 12. After deployment and refresh, Estimates, Proforma Invoices, Sale Orders, Delivery Challans and Purchase Orders use multi-item editors. Existing records remain available. Before Query 12 is applied, the frontend retains the older document screens.

Save 1–100 item lines without changing stock or accounting. A quotation transfers all its lines to a sale order. Sales orders can allocate selected quantities either directly to invoices or to delivery challans. Challans and proforma invoices can invoice selected quantities; purchase orders can receive and bill selected quantities together. Enter 0 to leave a line for later. The server rejects excess quantities, duplicate positions, invalid destinations and repeated requests with different data. Competing conversions lock the same business before checking remaining quantities.

List statuses show Pending, Partially completed and Completed according to **quantities converted**, not cash collection or physical delivery. Sales-order quantities sent to a challan count as allocated; open that challan to invoice those quantities. Saving a challan leaves stock unchanged. Sales stock moves only on invoice posting. Purchase stock moves when a purchase order is converted into a bill; separate goods receipt before billing is not implemented.

Prices, quantities, party, due date and source links are carried into conversions. Generated trade documents cannot be edited independently of their source. Once a document has any conversion, its source lines cannot be edited. Linked documents and converted invoices expose navigation to their sources. Printing includes all item lines. Reversals and returns preserve conversion history and do not reopen ordered quantities; replacement postings remain separate corrections under the existing posting workflow.

Backup restoration now preserves item lines, partial allocations and linked conversions; old backups still restore. Restoration checks source quantities and destination prices as well as stock and ledger balances. GST filing and verified automatic tax classification remain deferred; see Development backlog.md for the final development review reminder.

Verified locally: clean migrations through Query 12; multi-line saves and retries; partial receiving; quotation → order → challan → invoice; direct partial invoicing; due dates; invalid/duplicate/excess quantities; stock-failure rollback; access restrictions; grouped backup restore and corrupt-backup rejection. Concurrent real database requests verified that competing conversions cannot over-fulfil and simultaneous retries create one bill. Browser checks use simulated service responses and cover all five editors, item rows, print output, failed requests, duplicate-click protection, partial quantities, links, status filters and accountant controls. Live Supabase persistence remains to be confirmed after Query 12 is applied.

## Invoice-level dashboards (Query 13)

Run Query 13 after Query 12. Collections & Payments groups open item postings into their invoice/bill reference. The row shows the full outstanding amount after active payments, returns and corrections. Overdue and next-seven-day cards still sum only the individual amounts due in each period. If a date filter matches part of a document, the row retains its full outstanding balance and the screen explains this distinction. Multiple line dates are shown as Multiple dates and can be reviewed in the date panel. Earlier single-item postings continue to appear as individual documents.

Expected-date updates apply atomically to all open lines. They preserve existing due dates, fill only missing due dates when supplied, and leave settled lines untouched. Clear the expected date to fall back to each line's due date. Missing dates remain explicit; overdue planned events are excluded from the forward forecast until given a suitable date. The grouped date editor requires Query 13. Existing single-item date editing remains available on older database versions.

Forecast events combine lines only when the invoice, payment date and source type match. Split schedules remain separate; links open the whole source invoice/bill. Collections CSV exports follow the displayed tab, search and filter. Product Profit Detail now uses the same calendar-month, reversal-aware activity as the displayed gross profit totals. Ask Sahay refreshes the authorised business's dashboard snapshot before responding, groups customer follow-ups by document, and can list supplier bills overdue or due within seven days. Failed refreshes preserve the chat draft. Answers remain calculation-based; no trained ML, general language model or attachment reader is introduced.

Local checks: migrations through Query 13, original due-date preservation, open-versus-settled line handling, repeated saves, missing-date filling, clearing dates, access denial, grouped forecast totals, mixed schedules, monthly reversal reconciliation, CSV export, browser retry behavior, source links, refreshed chat and read-only controls. Existing posting, conversion, backup and browser regression checks also pass. Browser service responses are simulated; live save verification follows the owner's Query 13 execution.

## Returns and refunds (Query 14)

Run Query 14 after Query 13. Sale Return/Credit Note and Purchase Return/Debit Note now support selecting multiple item lines from the original invoice or bill, including fully paid documents. Enter quantities, select Cash or Bank for any refund and review the separate return value, credit and refund totals before posting. Selecting 0 leaves a line unchanged. The original line's cumulative price and cost determine the return values; amounts cannot be freely overridden.

Each source line's unpaid balance is credited first. Any excess return value is refunded immediately: customer refunds reduce the selected money account, and supplier refunds increase it. This is per source line, following existing payment allocations; it does not offset other invoice lines or other documents belonging to the same party. Money refunds and stock changes commit together. Deferred refunds, general party credits, damaged-stock write-offs and purchase cost-difference adjustments are not implemented. A purchase return is blocked when original cost differs from current carrying cost or stock is insufficient.

Returns restore sales stock at original recorded cost or remove returned purchase stock. They reduce sales/cost and supplier/customer dues appropriately. Refunded portions do not consume dues a second time. Cash flow, bank statements, parties, collections, forecast and profitability use the updated ledger or net allocation. Reports → Returns & Refunds separates total return value, credit against dues and money refunded, with signed reversal entries and CSV export.

Return detail pages show original-document links, refund accounts, notes, printing and line corrections. Reversing a return also reverses its refund and stock. Payments cannot be reversed while that would leave active refunds exceeding actual paid amounts; reverse refunded returns first. Quantity rounding may require reversing later returns first. Existing stock-cost and nonnegative-money safeguards still apply. Correction History retains reasons. Retry identifiers prevent a second return/refund, including simultaneous requests.

Backups include refund metadata and grouped return links; restore validates their ledger, quantities, cost and source references. Older backups default to zero refunds and remain supported. Local checks cover paid/partial returns, credit/refund splits, cash shortages, multi-line atomic rollback, quantity limits, changed retries, duplicate lines, carrying cost, permissions, reversal dependencies, round-trip backup, corrupted refund metadata and concurrent requests. Browser checks use simulated service responses and cover multi-item previews, settled-document links, retries, double clicks, printing, source/correction navigation, supplier refunds and read-only roles. Live Supabase behavior requires the owner's Query 14 execution. GST remains deferred.

## Cash, named banks, cheques and loans (Query 15)

Run Query 15 once after Query 14. Existing cash journal entries are assigned to Cash and existing bank entries to Bank (existing), including reversals. Their totals are preserved. New businesses receive both default accounts automatically. Add named banks under Cash & Bank → Bank Accounts. Opening funds increase the selected account and opening equity; use them for opening funds, not normal sales or loan receipts. Transfers support cash/bank and bank/bank movements, enforce each account's own available balance and preserve combined money totals. Receipts, supplier payments, expenses and refunds now offer a named bank selector. Generic older requests continue to use the default Cash/Bank accounts.

Account statements show dated movements, running balances, correction links, date filters and CSV export. Bank reconciliation is manual: match entries to a statement, mark a clearing date and save the bank's stated closing balance. The difference compares cleared book entries through that statement date with its closing balance. There is no bank feed or automatic statement import. Unmark reconciled entries before correcting them. Cash and every bank are kept nonnegative; overdrafts are not supported.

Cheques are linked to an invoice/bill item posting and a bank account. Pending cheques leave money and dues unchanged; they do not add a separate forecast event. The original invoice's entered payment date remains the forecast input. Clearing posts a receipt/payment exactly once. Bouncing a cleared cheque reverses it and reopens its dues, subject to available funds, refund dependencies and reconciliation safeguards. A bounced cheque cannot be reused; record a replacement. Partial payment elsewhere may leave insufficient dues for clearing, which is rejected without changing cheque status. Register actual bank charges separately as expenses.

Loan funding increases the selected money account and loan principal liability. Repayments separate principal from interest expense; principal cannot exceed the loan or selected instalment balance. Add dated instalments using the agreed principal and interest amounts. No EMI, interest rate, penalty or policy calculation is inferred. Pending instalments feed Scenario Analysis; payments reduce the remaining forecast amounts. Cancel unpaid or fully reversed instalments to remove their future commitments while retaining history. Reverse repayments and cancel instalments before correcting funding. Scheduled principal cannot exceed outstanding principal. Reports include Loan Statement and loan principal on the Balance Sheet; interest affects Profit & Loss.

Backups preserve accounts, movements, reconciliation dates/statements, cheques, loans and schedules. Restoration verifies subledger and aggregate balances and source links, while older backups receive default account mappings. Staff can record these operations and accountants remain read only. Query 15 adds no external bank connection, messaging provider or tax integration. GST remains deferred for the final review.

Verified locally: migrations through Query 15 on clean and populated databases; preservation of pre-upgrade bank balances and old backups; named settlements/refunds; bank-to-bank totals; insufficient-account rollback; reconciliation correction protection; cheque clearance retries and bounce; loan principal/interest splits, partial payments and reversals; schedule cancellation; backup restoration; access restrictions and concurrent transfer retry/overdraw protection. Browser service responses are simulated and cover account creation retries, statements/CSV, reconciliation, cheque actions, linked repayment prefill, named-bank choices, sample navigation, mobile layout and read-only access. Live persistence requires the owner's Query 15 execution.
