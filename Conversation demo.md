# Query 29 live acceptance

Run Query 29 once in Supabase after Query 28. Then enter through https://sahayfinance.vercel.app/, sign in, select the sample business, refresh with Ctrl+Shift+R and start a fresh conversation. No environment change is needed. Use the sample business; do not post genuine commercial entries for this demonstration.

## Reported sale dialogue

Use the single Ask Sahay window. Try the original informal request for two units of oil at rupees 100 for Hira Stores, with the date phrased ambiguously. Expected:

1. The app checks saved names itself. If the customer is genuinely missing, “Create new” leads to ONE customer review with the known name/type; Confirm Party resumes the pending trade. An existing Hira Stores must not be created again.
2. If INR 100 could mean total or each, it asks that one question. Reply “100 total” or “100 each”. A bare yes cannot choose between them.
3. Clarify “Sale occurred on 22-11-2026”. This sets the transaction date, never a payment due date.
4. Say “We received cash”. The app must remove a credit assumption and not ask for a due date. If payment date is missing, it asks whether cash was received on the transaction date too. Say yes only if true, or supply the actual payment date.
5. The review must show the selected party/item, two units, the confirmed price basis/total, transaction date, cash account and payment date. A fully paid cash invoice has NO due date. Nothing should post before Confirm Sale.
6. If a later stock movement exists for that item, the backend must explain that safe backdating requires chronological recosting. This is a supported guard, not permission to change the real transaction date. Use a genuinely eligible sample item/history to exercise successful historical posting; do not falsify a real date to bypass it.
7. Confirm only an intended sample entry. Open the saved invoice, compare its dates/amounts with Reports, and verify stock/cash/dues. A retry must not duplicate the same request.
8. “Have you booked the transaction?” must use the current draft's saved/pending status and must not ask you to repeat the sale.

## Corrections and conversation

- “Actually 200 total” updates the amount; “make it four units” recomputes a total-derived price. Only the changed fields should change.
- “Partly received cash 40 out of 100” must retain a 60 unpaid balance, request a due date and never record full settlement.
- “Payment was 23-11-2026 and sale occurred 22-11-2026” must retain two distinct dates.
- Unknown settlement must be asked before any due date. A sale date alone does not establish credit terms.
- In Ask Sahay: test cashflow concepts, a simpler followup, business-health figures and a general question outside bookkeeping. Information questions must not prepare or post a write.
- Upload a readable document in Ask Sahay and ask followups; ask in the same window for a supported tax-free INR file entry. Updated same-name uploads replace the previous conversation source; old source reviews must not remain confirmable. File-backed historical posting is not added by Query 29; check the source and posting dates shown before approval.

The 100-attempt daily app allowance remains; the short app burst is now 12/minute. Groq has separate limits. Report the question, response and any stage/HTTP/code on failure, without sending keys/tokens/passwords. Automated tests use controlled model replies; live provider acceptance is still pending these checks.
