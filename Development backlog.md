# Deferred development review

At the final development review, remind the owner about GST filing and verified automatic HSN/SAC and tax-rate classification. These remain deferred, are not implemented, and must not be described as regulatory compliance. Current billing uses tax-free amounts. Any later implementation needs authoritative, current rules, maintained effective dates and validation.


## Phase 1 development and testing — Query 24

Implemented: shared assistant framework; sales/purchases with credit, partial and full settlement; parties/items with duplicate checks and saved unit labels; stock opening and loss/damage; transfers; loan creation/funding, instalment setup and scheduled/unscheduled split repayments; standalone and recurring expenses; collections/payments; expected dates; current-month financial overview; reviewed confirmation/cancellation/replacement and retry protection.

Phase 1 is activated with Query 24 (owner confirmed). Phase 2 activation requires Query 25 after Query 24. Automated tests simulate Groq output. A live sample-business interpretation check remains part of the final validation phase; no hosted business entry is posted during development.

Phase 2 development/testing implemented in Query 25: quotations, proformas, sale/purchase orders, challans, allowed full/partial quantity conversions and original-document returns/refunds. Reviews retain source links/prices, credit/refund splits, stock/account checks and retry protection. Purchase-return carrying-cost restrictions and challan stock timing match the normal screens. Query 25 also fixes linked-invoice backup validation with zero-quantity money entries.
Phase 3 development/testing: period-specific financial explanations and comparisons; expense/category breakdowns; product/customer rankings and supplier/purchase/return summaries; cash bridges and named-account movements; historical end-date balances, filtered report/statement links, conversational period focus and read-only/no-quota recognised questions. Uses existing Query 25 data; no new migration. This is calculated posted analysis, not a trained forecasting model.
Phase 4 development/testing implemented in Query 26: reasoned posted/whole-bundle reversal with before/after effects; issued-date correction audit and portable backup history; 2–5-step atomic workflows for existing-record sales/purchases, expenses, collections/payments, transfers and corrections. Rehearsal leaves no writes; confirmation rechecks and retries are cached. Linked, reconciled, stock/cost/funds, role and own-draft guards remain active. Owner activation requires Query 26 after Query 25. Combined new-master/document/loan dependencies remain outside the supported workflow catalog; use separate reviewed actions.
Remaining Phase 5: attachment extraction into reviewed financial entries (current file reading stays local and cannot autonomously post).
Remaining Phase 6: live Groq/sample-business checks, full demonstration and handover. Normal screens already cover many actions still awaiting assistant integration.

Supported Phase 1 boundaries: whole quantities; stock opening on unused items plus losses; current-day money/stock posting; one instalment per schedule request; explicit principal/interest; no inferred EMI or interest rate. Unscheduled repayments do not settle scheduled commitments. GST remains deferred as above.
