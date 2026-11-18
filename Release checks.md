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
