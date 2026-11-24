# Ask Sahay reliability: Phase 4 review and prerequisite coverage

Working branch: reliability/phase-1-baseline. Main/production are unchanged. No database migration or environment setting is introduced.

## Review coverage and changes

- Eight typed trade cases: sale/purchase with cash, bank, credit or partial settlement. Exact quantity/price totals, distinct transaction/payment/due dates, account selection and unpaid remainder are checked. Partial dated reviews now show the remaining outstanding amount explicitly.
- Paid cash/bank expenses validate positive amount, category, paying account, available funds and supported posting date. An unpaid expense must use the purchase-bill workflow; unknown categories/accounts are not invented.
- An explicitly supplied wrong account cannot silently fall back to the only account of another type. Current-day purchases check outgoing funds; current-day sales aggregate repeated-item quantities against stock. Historical funding, later stock movements and confirm-time balances remain authoritative database checks.
- Ambiguous saved names prompt a choice rather than offering duplicate creation. A party saved in the wrong role is not silently reused/reclassified or duplicated. Missing typed items can be separately prepared/approved with a unit label, preserving the parent trade. Item creation does not invent opening stock; a sale still requires real stock.
- Source-backed missing customers/suppliers/items are derived from revalidated source facts and current catalog data. After explicit consent they receive separate master reviews. Missing item units are collected without losing the source. Master approval resumes the original file review, but never posts the sale/purchase automatically. Declining creation asks for an existing record instead.
- Replaced/removed sources invalidate linked master-review controls in the UI. Master names absent from the saved catalog remain protected as proper names by the English reply guard.
- If the model identifies an unresolved document-direction conflict, even for an explicitly named action, the application keeps it pending and asks for confirmation. The model is instructed to consider source/business roles; an invoice title alone is not treated as proof of direction. Real-model detection remains a live-acceptance requirement.

## Evidence

`tests/review-matrix.test.cjs` covers the review combinations, funds/stock limits, wrong account/role, ambiguous names, invalid payment dates/partial amounts, paid expenses, master consent/decline, source continuation and preservation of Hindi proper names. Existing unit/API and browser suites remain regressions.

The real-database browser work in Phase 5 verifies these controls beyond simulated review objects: separate missing-customer approval and source resume, approved sample sale/purchase/expense, and a separately approved missing item followed by its own purchase approval. Provider/JWT inputs are controlled, not hosted Groq/Supabase acceptance.

## Boundaries

No automatic master creation, payment, opening stock, tax classification, historical inventory recosting or arbitrary multi-action execution was added. New source-master workflows still use the existing Query 24/27/29 functions. File/type/size and source-evidence limits remain. Source partial settlements retain the full printed total separately from initial payment.
