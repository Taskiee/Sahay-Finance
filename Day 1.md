# Sahay Finance | Day 1 build baseline

The later [Vyapar parity addendum](Vyapar%20parity.md) supersedes this baseline's exclusions for quotations and orders and its narrower report catalogue.

## Release boundary

One owner, one shop per workspace, INR, one invoice PDF layout and one stock costing method. Sahay is the source of record for transactions posted in Sahay. Ship sign-in and opening balances, parties, items, invoicing, purchase bills, expenses, linked receipts and supplier payments, basic returns, stock adjustments, transfers, reports and CSV export. Include AI supplier-bill drafts and three report questions covering sales and expenses, customer dues and supplier dues.

Defer POS, quotations and orders, bank feeds, OCR, data imports, additional roles and lending. The reference shop uses tax-free sample transactions. Live invoice issuance requires a reviewed list of supported tax cases and an approved invoice format.

## Screen map

| Screen | Primary routes and connections |
|---|---|
| Sign-in and setup | Owner → business details → opening cash/bank → Home. Parties and Items collect dated opening dues and stock. |
| Home | Sales, expense, funds and dues cards → corresponding filtered Reports. Quick actions open standard forms. |
| Parties | Customers / Suppliers → party details → invoice or bill → payment. |
| Items | Products / Services → item detail → stock movements → source invoice, bill, return or adjustment. |
| Sale | List → new or existing invoice → draft review → post → PDF, Payment-In or linked return. |
| Purchase & Expense | List → bill, expense or AI bill draft → review → post. Bill detail opens Payment-Out or linked return. |
| Cash & Bank | Accounts → activity → source document. Internal transfer uses source and destination accounts. |
| Reports | All Transactions, sales, purchases, expenses, ageing, funds and P&L → source record. Keep dates when returning from a source. |
| Settings | Business details, numbering and reviewed tax configuration. Store the values used on issued documents. |

The companion HTML has four clickable wireframes for purchase bill, sale invoice, payment and report. The forms are review mockups. The report shows the computed reference shop.

## Posting contract

| Operation | Debit | Credit | Other effects |
|---|---|---|---|
| Opening cash or stock | Cash, bank or inventory | Opening balance account | Stock opening creates a dated quantity and cost movement. |
| Opening customer due | Receivables | Opening balance account | Create an allocatable opening item for the party. |
| Opening supplier due | Opening balance account | Payables | Create an allocatable opening item for the party. |
| Credit purchase | Inventory | Payables | Increase tracked stock at acquisition cost. A service purchase uses its expense account. |
| Credit sale | Receivables and cost of goods sold | Sales and inventory | Reduce tracked stock at current average cost. Services have no stock movement. |
| Customer receipt | Cash or bank | Receivables | Allocate to one document. |
| Supplier payment | Payables | Cash or bank | Allocate to one document. |
| Paid expense | Expense | Cash or bank | Record category and account. |
| Internal transfer | Destination money account | Source money account | Two account entries, one source document. |
| Sales return applied to invoice | Sales returns and inventory | Receivables and cost of goods sold | Restore resellable units using original sale cost. Validate remaining returnable quantity and open credit capacity. |
| Purchase return applied to bill | Payables | Inventory | Reduce stock and apply the supplier credit. Pilot supports returns against an open bill when return cost matches carrying cost. Cost differences or refunds need a defined treatment before enabling those cases. |
| Stock adjustment | Inventory for increases, stock adjustment expense for decreases | Stock adjustment account for increases, inventory for decreases | Require quantity, reason and cost basis. |

- Drafts affect no balances. On post, validate the source, selected business, available stock, open amount and posting date. Assign document number where applicable.
- One database transaction saves the document, balanced journal, allocations, stock movements and audit event. Use a unique business-scoped request key. Lock affected stock and open documents before checking quantities and balances. Reusing a key for a different request is an error.
- Store currency in fixed precision. Define line rounding and document rounding before enabling taxes. Weighted average is derived from stock quantity and carrying value. Keep the posted cost on every sale line for returns. Reject negative stock and stock movements that precede the latest posted movement for an affected item.
- Use linked reversal and replacement for corrections. If a document has dependent payments or returns, require resolving those links before reversal. Use separate timestamps for posting and audit history.
- Reports read posted records. Historical dues use only allocations and credits posted by the as-of date. Overdue means a positive open amount with a due date before that date.

## Data relationships

```mermaid
erDiagram
    BUSINESS ||--o{ MEMBERSHIP : grants
    BUSINESS ||--o{ PARTY : owns
    BUSINESS ||--o{ ITEM : owns
    BUSINESS ||--o{ ACCOUNT : owns
    BUSINESS ||--o{ DOCUMENT : owns
    PARTY ||--o{ DOCUMENT : trades
    DOCUMENT ||--o{ DOCUMENT_LINE : contains
    ITEM ||--o{ DOCUMENT_LINE : describes
    DOCUMENT ||--o{ JOURNAL_ENTRY : posts
    JOURNAL_ENTRY ||--|{ JOURNAL_LINE : balances
    ACCOUNT ||--o{ JOURNAL_LINE : records
    DOCUMENT_LINE ||--o{ STOCK_MOVEMENT : moves
    DOCUMENT ||--o{ PAYMENT_ALLOCATION : settles
    PAYMENT ||--|| PAYMENT_ALLOCATION : applies
    DOCUMENT ||--o{ AUDIT_EVENT : traces
```

Payments, transfers, expenses, openings and adjustments have posting references. Each persisted row carries business scope, and the server validates that related IDs belong to the same business. Posted lines retain the quantities, descriptions, prices and costs used at posting.

## Acceptance

Run `node --test "Sahay Finance/reference.test.js"` from the workspace root. The reference scenario checks every balance after each step, a retry and a rejected sale. The HTML wireframes load the same reference data. These tests verify the Day 1 model, which uses one item and tax-free integer amounts.

| AI case | Expected |
|---|---|
| “Bought 10 units of Item A from Gupta Traders at ₹100 each, on credit.” | Match party and item, fill quantity and price, leave unknown dates or tax fields for review. Open the standard bill draft. |
| “Bought some stock from Gupta.” | Ask for the supplier, item, quantity and price where unclear. Leave unknown fields empty. |
| “Who owes me money?” after Step 7 | Use the server report result of ₹150. Link to the invoice, ₹250 receipt and ₹200 return credit. |
| Provider unavailable | Manual forms and reports remain usable. |

AI uses predefined server queries for reports and has no permission to post. A draft becomes a financial record only after the owner reviews and submits it.
