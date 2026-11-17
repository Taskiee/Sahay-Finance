# Sahay Finance | Vyapar workflow parity

Use the audited Windows build as the reference for menu order, document layout and navigation. The [clickable prototype](vyapar-workflows.html) demonstrates the requested screen families with Sahay branding. Drafts last for the current page session. Reports with sample data run from the reference shop, independently of those drafts.

## Home, Parties, Items and Cash & Bank

| Area | Frontend behavior | Production work |
|---|---|---|
| Home | Receivable/payable cards, sales period view, common reports, quick sale/purchase and selectable cash or stock widget | Query dated totals and persist widget preferences. |
| Parties | Searchable list, details, add/edit contact and GST fields, opening dues, reference transactions, session draft links and Party Statement | Store party IDs on posted records and enforce access controls. WhatsApp Connect is a placeholder. |
| Items | Searchable product/service list, prices, stock setup, quantity adjustments and Stock Summary | Persist stock movements with valuation rules and concurrency checks. |
| Bank Accounts and Cash In Hand | Add/edit local accounts, opening balances, cash adjustments, cash-to-bank and bank-to-cash transfers, Bank Statement and Cash Flow | Post balanced journal entries and reconcile against bank records. This transfer behavior is a prototype decision because the audit did not execute a transfer. |
| Cheques and Loan Accounts | Session registers with add/edit and status controls | Define clearing, bounce, repayment and journal behavior against populated examples. Current registers leave funds unchanged. |

Party, stock, cash and bank prototype reports reflect their corresponding session changes. Invoice and bill forms suggest the parties and items created in this session. Drafts stay outside the posted figures.

| Menu entry | Required production workflow | Accounting and stock behavior |
|---|---|---|
| Sale Invoices | List → new or converted invoice → review → post → print/share or record payment | Post sales, tax where applicable, stock cost and customer dues. Post any simultaneous receipt as a distinct settlement. |
| Estimate/Quotation | List with open/converted totals → add or review estimate → convert to Sale Order | Quote lines and terms carry forward. Saving the estimate creates no ledger or stock entry. |
| Proforma Invoice | Add proforma → review/print → convert to invoice draft | Saving the proforma creates no financial posting. Confirm conversion details against Vyapar before finalising. |
| Payment-In | Select party, amount and money account → Link Payment → review allocations → save | Post the receipt and reduce allocated dues. Audit confirms partial receipt and AutoLink in the test company. |
| Sale Order | Add or convert estimate → review open order → convert to sale | Keep the originating estimate reference. Invoice posting changes the ledger. Verify advance and partial fulfilment behaviour separately. |
| Delivery Challan | Add challan → review/print → convert to sale draft | Decide when dispatched stock leaves available stock using an observed challan save/conversion test. Prevent a second deduction when invoicing. |
| Sale Return/Credit Note | Open from source invoice or return list → select quantities → choose credit or refund → post | Limit quantities to the remaining returnable amount. Restore resellable units at original sale cost and record the credit or refund. |
| Purchase Bills | New or converted bill → item and tax review → post → pay or return | Post purchased stock and supplier dues. Record settlement separately. |
| Payment-Out | Select supplier and money account → Link Payment → review allocations → save | Post money paid and reduce allocated supplier dues. |
| Expenses | Select category and money account → review → save → inspect history | Post expense and money movement. Keep before/after evidence on correction. |
| Purchase Order | Create order → review → convert to purchase bill | Keep original reference and quantities. Record inventory and payable at bill posting. Verify advances and partial conversions separately. |
| Purchase Return/Dr. Note | Open from purchase bill → choose lines and quantities → review → post | Decrease stock and apply supplier credit or record refund. Define cost differences before allowing those cases. |

## Shared screen and data contracts

- Document lists open the relevant editor and expose a source reference for conversions. Editors share party, number, date, item grid, discounts, tax, total and review controls. Payment forms share money account, amount and allocation review. Expenses use a category and payment account.
- Model estimate, proforma, sale order, challan and purchase order as typed documents with stable source links. A conversion copies the relevant lines into a new draft and preserves the source. The production service must define partial conversion and retry behavior before enabling it.
- Reports use the separate, scrollable catalogue beside the report body, with the groups and labels transcribed in the prototype. Each production report needs its own column list, filters, date semantics, totals, drill-down and applicable export controls. Compare to a populated reference, not a blank screenshot.
- Transaction, party, cash and stock reports derive from the posted journal, allocations and stock movements. GST and other tax reports need validated tax data and examples. Order reports use document state and linked fulfilment. Loan Statement needs loan records and schedules.

## What the audit established

The estimate → sale order → invoice chain, customer receipt, supplier payment, expense correction and linked returns were exercised in the test company. Proforma, challan and purchase order were inspected as screens without a saved conversion. Several catalogue entries were mapped without verifying their columns, filters or calculations. Those cases require a populated parity check before sign-off.

This request expands the 15-day plan. The walkthrough gives all requested modules a screen now. Production posting and verified report calculations should still ship in stages, starting with invoices, bills, payments and their core reports, then conversions, then the remaining reports grouped by data dependency.
