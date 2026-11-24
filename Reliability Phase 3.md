# Ask Sahay reliability: Phase 3 conversation, language and dates

Working branch: reliability/phase-1-baseline. This is not a production release. No SQL migration, environment change or hosted financial posting is introduced.

## Behaviour implemented

- Reply language defaults to English and is retained in each conversation's existing context. An explicit owner request can select Hindi/Hinglish or switch back to English, including short requests such as `English please` and `Hindi mein samjhao`. Document content, Hindi input alone and complaints about language switching do not choose a new preference. This changes assistant replies, not platform-wide UI language.
- The conversation and bookkeeping prompts use the resolved preference. Unexpected Devanagari/common Roman-script Hindi in an English reply is detected while allowing known saved names and quoted source terms. One bounded rewrite uses a reply-only tool, without exposing bookkeeping actions. It must preserve numerals, dates, known names and draft/posting status. On a failed/unsafe rewrite the question stays retryable; the application does not substitute unsupported financial facts or display the rejected response. This is a practical language guard, not a universal language classifier. A rewrite adds a provider call within the existing deadline/request reservation; provider limits still apply.
- High-confidence informational questions remain read-only even when they contain words such as book or record. Examples: `How do I book a sale?`, `Could you just explain how to record a purchase?`, and `Is tax amount given in the pdf?`. Explicit action requests, directive introductions and mixed requests with a separate action clause still expose the reviewed planner. Ambiguous intent continues through AI interpretation rather than a mandatory command template.
- Short detail replies are attached to a file draft that is waiting for information even if the router omits document_id. Ready reviews, greetings, unrelated new actions and questions do not automatically become missing-detail answers. Preparation records now retain operational missing-detail context as well as source-evidence gaps.
- Starting an unrelated typed entry leaves the previous active file draft; its source remains available in the conversation documents for an explicit later reference. A source correction/resume retains the Phase 2 shared record. Nothing is posted from chat text.
- Typed transaction date evidence now uses the surrounding labelled clause rather than requiring the exact word due inside the model's quotation. Transaction, payment and due dates remain distinct in mixed-date messages. Explicitly negated dates and payment/occurrence dates masquerading as due dates remain rejected. Existing ISO, DD-MM-YYYY, named-month, unambiguous abbreviated English month, relative English date and Devanagari numeric date handling is covered. Ambiguous or unsupported dates still require clarification; historical stock/backend safeguards are unchanged.
- Hypothetical concept examples are recognised with Hindi as well as English labels. Devanagari numerals are normalised for the existing amount-grounding checks. The older planner's redundant instructions were shortened to preserve its existing bounded prompt size; no size/quota limit was raised.

## Tests

`tests/conversation-policy.test.cjs` covers question/action separation, stable language preference, explicit switching, short pending replies, proper names/quoted terms, date-only evidence, mixed/negated/relative dates, language rewrite success/failure, numeral/status safety and retained-file continuation. Tests use controlled provider responses, not live model accuracy.

`tests/conversation-policy-ui.cjs` runs the actual browser flow with the sample sale PDF: expense-to-sale correction, tax interruption, Hinglish input with an English answer, a deliberate unsolicited Hindi response rewritten to English, an explicit Hindi/English preference switch, failed-language-rewrite retry retaining the question/request/draft, and an unrelated typed credit purchase using a date-only due-date quotation. No hosted transaction is approved or posted.

Existing shared-state, history, conversation, structured-trade and attachment-approval browser workflows remain required. The Phase 1 historical JSON stays unchanged. Phase 3 adds desired-behaviour regressions for language drift and quotation-sensitive due dates; it does not establish that every wording or live provider response succeeds.

## Recorded verification

- 223 unit/API checks passed, including 19 new Phase 3 policy tests.
- Six browser workflows passed: conversation policy, shared document state, expanded history/unified conversation, existing conversation tools, structured trades and attachment approval.
- The browser tests use controlled provider responses and the actual sample sale PDF. No claim is made that live Groq has passed all natural-wording or latency cases.
- No Supabase query, production deployment or hosted financial posting was performed.

## Remaining gates

- Phase 4: broader sale/purchase/expense reviews and master-data/settlement edge cases.
- Phase 5: authenticated sample posting, reconciliation, retries and duplicate approvals.
- Phase 6: repeated live Groq acceptance and final production deployment.

Printed-English OCR and the earlier tax/currency/date/stock boundaries remain. Verified GST classification/filing stays deferred until after the agreed development work.
