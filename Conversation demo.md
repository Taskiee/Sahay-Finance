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
