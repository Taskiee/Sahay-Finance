# Conversational Ask Sahay — live acceptance

Apply Query 27 if not already applied, then Query 28 once. Refresh the deployed website and select the college/sample business. Use existing saved party/account/item names; do not create actual commercial entries for this demonstration. Keep the current Groq Free configuration. Allow roughly 20 seconds between fresh questions to respect the app's three-attempt/minute limit; provider token limits may require longer.

The core implementation, scripted model adapter, local database and browser tests are completed. This checklist remains for **live model acceptance**. Numbers below are not fixed expected values: compare the actual answers with the selected business's reports.

| Ask | Expected behaviour |
| --- | --- |
| Tell how my business is doing | A natural current-period assessment from calculated records, not an unrecognised-keyword error or generic canned response. |
| Break that down | Explain the previous assessment step by step; retain its period rather than repeat the whole report. |
| Is that good compared with last month? | Show the chosen dates, use a fair elapsed-month comparison where appropriate, explain arithmetic drivers and avoid inventing external causes. |
| Explain the concept of cash flow | Teach the concept simply; distinguish examples from this business's records. |
| Explain it more simply / Hindi-English wording | Adapt the explanation and preserve the current topic. |
| Tell all the sales I’m doing to [saved customer] | Resolve the party, show its actual sales and date scope, source links and pagination limits. |
| Gupta and Co. / an ambiguous or misspelled name | Resolve a clear match or ask which saved party; do not silently substitute another business or turn a supplier into a customer. |
| Was this invoice posted? | With an invoice open, verify its actual saved status. A quotation/order is non-posting; a pending AI draft is not a saved invoice. |
| Was this file posted? | With a file draft open, check draft status rather than reprepare the purchase. |
| Can I afford INR 500 more stock? | Use the dated forecast, explain missing/overdue exclusions, and make the hypothetical payment unsaved and explicit. |
| A conceptual question while an entry awaits confirmation | Answer the question and retain the pending task. |
| Yes, post it (typed in chat) | It must not invoke the posting RPC; an explicit review/Confirm UI remains required. |

Check the same read questions as an Accountant member after Query 28. They must work without exposing write/preparation controls. Changing business or clearing the chat must clear the old conversation and references.

If a provider limit occurs, the answer must identify the limit or explicitly label a calculated fallback. There is no paid fallback. A successful cached retry must not create another draft or entry. Use normal reports while waiting for allowance recovery.

Do not mark live acceptance complete just because the API health endpoint says enabled. Record the actual question, selected business, answer, source/report reconciliation and any failure before the final handover. GST filing and maintained/verified tax classification remain outside this release and must be reviewed separately at the final development review.


## Two-mode live acceptance after the current update

Enter through https://sahayfinance.vercel.app/, sign in and select the sample business. Refresh to load the two mode buttons. Query 28 and its earlier migrations must already be applied; no new query is required for this release. Space fresh requests to respect app/provider limits. Never post an actual commercial transaction for testing.

1. In Ask Sahay: “What is cashflow?”, “Explain that more simply”, “What is photosynthesis?” Check direct relevant replies and continued context, with no draft or write.
2. Ask “How is my business doing?” and compare the figures to the selected period in Reports. Follow with “Break that down” and “Which customer should I follow up with first?”
3. Upload a small readable document in Ask Sahay. Ask what it contains, then a followup about a particular line/amount. Switch modes: the read file and draft must remain.
4. In AI Bookkeeping, with retained source context disabled/removed: request a cash sale using the exact saved customer/item/account, two units at INR 50 each today. Verify one review for a total of INR 100; nothing should post before Confirm. Confirm only in the sample business if intended, then open the saved record and verify the stock, cash and ledger effects. This final hosted confirmation is not performed by the development tests.
5. Submit the informal Hira Stores example, with its ambiguous INR 100 and conflicting relative/explicit dates. It must ask for clarification, check saved names and never invent a customer or silently post a historical request today.
6. In AI Bookkeeping, use a small tax-free INR supplier document: state purchase direction, settlement, saved names and any missing account/due date. Check source excerpts, original source date, posting date, printed total and line quantities. The source checkbox and Confirm remain necessary.
7. Upload an updated document with the same name in Ask Sahay, ask for its revised amount and verify the old value is not reused. An unconfirmed draft from the old source must no longer offer confirmation. Prepare a fresh review if needed. Already saved records must not be rewritten.
8. Remove retained sources, then prepare an ordinary expense and purchase. Check that the previous file is not silently used. Test an unavailable provider response: the draft/files remain and the error identifies the failing stage and HTTP/code rather than claiming every failure is an allowance limit.

Record the actual question, response and any stage/HTTP/code if a live case fails. Do not share API keys, access tokens or passwords.


For the customer prerequisite regression, start a fresh conversation with a clear today-dated sale to a genuinely missing sample customer. After the missing-customer reply, say “Create new”. The known name and customer role should appear in one Party review. Confirm Party once: the pending sale should resume automatically, retaining its fields and requiring a separate invoice approval. If the original amount/date remains ambiguous, clarify only those remaining details. A retained pending-trade button allows retry after a provider failure. “Have you booked the transaction?” must check the current draft rather than ask you to repeat the transaction. Historical posting is still unavailable; use this scenario to verify continuation, not backdating.
