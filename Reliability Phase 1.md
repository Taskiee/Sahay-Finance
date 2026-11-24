# Ask Sahay reliability: Phase 1 baseline

Date: 24 November 2026 (Asia/Kolkata). Production/source baseline: `3673476`. Working branch: `reliability/phase-1-baseline`.

This phase records current behaviour and defines acceptance. It does not repair production code, change Supabase, deploy, or post financial entries. Existing user edits to Query 22 and the untracked Query 5 are outside this work.

## Evidence and limits

- The user's supplied production transcript is the evidence for the real zero-tax loop, expense-to-sale correction, missing customer context and unsolicited Hindi reply.
- The local characterisation runner executes the current application engines with controlled provider outputs, including deliberately omitted fields. It establishes what the application does under those conditions; it does not establish exactly what Groq returned in the user's failed production request.
- Seven checks meet their narrow baseline expectations, six checks expose gaps, and live Groq reproduction is not run. These are check outcomes, not thirteen independent defects. The tax-contract, omission and read-to-draft gaps share a missing structured-state root cause.
- No local Groq API key is configured. No production credentials are requested or exposed. Live model accuracy, latency, quota behaviour and authenticated database posting are not passed by these checks.

## Current behaviour

| ID | Result | Check | Observation |
|---|---|---|---|
| B01 | PASS | Explicit zero tax is valid | Both the printed zero-tax line and a supplied zero value produce an attachment review. |
| B02 | GAP | Planner omits tax already printed in the document | A repeated null tax value repeats the same question; the returned task contains no retained verified document-tax fact. This reproduces the omission failure, not the live model decision. |
| B03 | GAP | Document extraction contract | The tool does not require a tax field or a complete structured document record. Valid tool output may omit it entirely. |
| B04 | GAP | Expense-to-sale correction without a document identifier | prepare_bookkeeping with no document_id does not automatically bind the pending file. The typed trade path asks for a customer. |
| B05 | PASS | Explicit pending-file continuation | continue_attachment keeps the source; success currently depends on the router selecting this path. |
| B06 | GAP | Read tax fact followed by resume booking | A successful document answer does not publish a reusable verified tax fact into a shared transaction draft. A later planner may omit it again. |
| B07 | GAP | English reply consistency | An unsolicited Hindi response to an English question is accepted. The current prompt asks the model to infer the user language rather than keeping an English preference. |
| B08 | PASS | Typed sale with complete controlled extraction | Produces a dated review without posting; this is not a live-provider wording test. |
| B09 | PASS | Typed purchase with complete controlled extraction | Produces a dated review without posting; this is not a live-provider wording test. |
| B10 | PASS | Typed paid expense | Produces an expense review without posting when the extraction is complete. |
| B11 | PASS | Unknown tax safety | Missing tax does not silently become zero or reach posting. |
| B12 | PASS | Unsupported extraction safety | An unsupported quantity cannot produce a review. |
| B14 | GAP | Date-only quotation despite due-date wording | The date is rejected when its evidence quote omits the word due, even though due is present in the current owner message. |
| B13 | NOT RUN | Live Groq and authenticated production reproduction | No local Groq key is configured. No live provider request, hosted transaction or production-log claim is made. The supplied user transcript is the production failure evidence. |

## Main findings and ownership

1. **Shared verified state is missing (Phase 2).** A document's tax can be explained in a read response but remain absent from the next preparation call. Verified document facts need a durable structured representation, distinct from the untrusted raw text and from an action-specific draft. Unknown tax must not default to zero.
2. **Document continuation depends on routing (Phases 2-3).** The dedicated pending-file continuation preserves the file. Generic bookkeeping preparation without a document identifier can start the typed-sale path, even with a pending file. Corrections must deterministically bind to the active document/draft or explicitly ask which action is intended when ambiguous.
3. **Language consistency is not enforced (Phase 3).** Hindi output in response to an English request is currently allowed. Understanding Hindi/Hinglish must not silently switch the reply preference from English.
4. **Extraction wording remains brittle (Phase 3).** A due-date patch quoting only the date can be discarded even when its current owner message explicitly labels it due. Date roles must stay distinct without requiring a magic evidence phrase.
5. **Previous passing tests establish narrow contracts (Phases 4-6).** Complete controlled output reaches reviews. That is useful, but it does not demonstrate robust real-model extraction, end-to-end persistence or correct posting/reconciliation.

## Acceptance sequence: the exact reported failure

Use a new conversation and the original Sample Sale Invoice.pdf. Do not silently alter the document to make a test pass.

1. Upload and say `book this expense`. Expected: detect the conflict between the explicit expense request and sale-invoice source and ask one focused question; do not post or discard the file.
2. Say `sorry this is a sale`. Expected: change the action, retain this invoice, resolve Hira Stores and Cooking Oil 1 L from source/saved masters, retain two bottles at INR 75, total INR 150, zero tax, unpaid credit and due 2026-11-30. A genuinely missing saved master may require separate review, without losing the sale.
3. Ask `Is tax amount given in the pdf?`. Expected: explain the printed zero tax in English, cite the source and preserve the same draft. It must not become a new entry request.
4. Say `book the sale`. Expected: show the same source-backed review, or ask only a genuinely missing question. It must not repeat a question for verified zero tax or ask for the customer already resolved from the invoice.
5. Approve exactly once in the sample business during authorised Phase 5/6 testing. Expected: save one entry with the reviewed dates and terms, return its record, and reconcile stock/dues/report effects. A retry must not duplicate it. Phase 1 does not perform this step.

The original documents are dated 2026-11-24. If testing on a later day, retain their original dates and follow the supported source-file posting-date acknowledgement rules; never silently replace dates or bypass historical stock safeguards.

## Acceptance matrix for subsequent phases

| Group | Required cases | Gate |
|---|---|---|
| Source reading | Sale INR 150; purchase INR 300; rent expense INR 250; text PDF and printed-English image/scanned PDF; unsupported or unreadable source | Facts/source references correct; partial content labelled; no invented values |
| Shared state | Zero tax; correction expense to sale; change quantity/price/party/terms; question interruption; resize and chat switching | Same draft/source retained; no cross-chat/business leakage |
| Conversation | Natural wording, short replies, Hindi/Hinglish input, English reply preference, general concept questions | No magic phrases or unsolicited language switches; no write intent inferred from questions |
| Review | Typed equivalents; cash/bank/credit/partial trades; paid expense; missing master/account; insufficient funds/stock; conflicting totals | Supported fields validate deterministically; focused clarification or clear limitation; no premature posting |
| Failure and approval | Provider failure, timeout, retry, duplicate approval, expired/stale review | Context retained; no duplicate/partial financial writes; revalidation at approval |
| Accounting | Saved document, event/payment/due dates, cash/bank, inventory, dues, reports | All effects match the approved review and existing ledger rules |
| Live provider | Exact reported dialogue plus paraphrases repeated with real Groq | Recorded actual requests/results; no simulated output presented as live acceptance |

## How to rerun

`node tests/reliability-baseline.cjs` emits a JSON baseline. It reports expected current gaps and exits unsuccessfully on unexpected behaviour. Its successful execution is not a product acceptance pass. Convert gap cases to desired-behaviour regressions during the later phases.

Existing unit/API suite: `node --test tests/*.test.cjs`.

Browser checks: `tests/pdf-recovery-ui.cjs`, `tests/chat-history-ui.cjs`, `tests/structured-trade-ui.cjs` using the existing Playwright configuration. Set SAHAY_SAMPLE_PDF_DIR to the supplied output/pdf directory to exercise the actual PDFs rather than generated equivalents. Browser provider output remains controlled.

## Recorded baseline run

- Characterisation runner completed: 7 PASS, 6 GAP, 1 NOT RUN. The six gap checks are expected current failures, not acceptance passes.
- Existing unit/API regression suite: 190 passed, 0 failed.
- Three browser workflows passed: actual three-PDF source reviews/recovery, expanded-history/unified conversation, structured trade clarification. All provider output was controlled.
- No production source file, database migration or hosted financial entry was changed by this phase. No live Groq accuracy or posting/reconciliation pass is claimed.

## Phase 1 gate

The baseline is complete when the known gaps are reproducible, expected behaviour is explicit and test limitations are recorded. Passing this diagnostic gate does not mean the defects are fixed or the product is ready. Phase 2 addresses the shared document/transaction state. No new SQL is requested in Phase 1.
