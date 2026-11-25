# Phase 6 live acceptance — in progress

Date: 24 November 2026 (Asia/Kolkata).
Candidate: reliability/phase-1-baseline, 9cca4b7. Main remains 3673476. Do not treat production-only checks as candidate acceptance.

## Observed production baseline

Confirmed visible https://sahayfinance.vercel.app with the fictional Sahay Sample Retail Shop selected, signed-in controls and expanded Ask Sahay.

- Asked: Can you explain what cash flow is in simple English? Received a natural English conceptual answer, rather than a fixed balance summary. No approval/posting occurred.
- Follow-up: Explain that with a small shop example. Is cash flow the same as profit? Received a contextual English shop example and distinction. Quality concern: it called taxes a non-cash item and introduced a hypothetical profit without deriving it. Needs candidate retest and explanation-quality review; not a clean accuracy pass.
- A third business-data question was attempted in the composer, but was not visibly entered or sent after a window geometry change. Do not count as executed.

## Candidate acceptance still required

Preview deployment for 9cca4b7 has not been identified. Connected GitHub status lookup returned 404; the browser was signed out of GitHub. Requested the Vercel Preview URL, without requesting credentials or keys.

On the candidate with live Groq and hosted sample auth: verify concepts/follow-ups/general questions, recorded financial figures against reports, English default and explicit Hindi switching, original informal typed trade/clarifications, missing-master continuation, all three supplied PDFs including zero tax and direction correction, file follow-ups/replacement, explicit approvals and saved records, retry/duplicate protection, and ledger reconciliation. Record exact deployment/commit, observed outcomes and any provider stage/HTTP/code without secrets. Use disposable fictional entries only. Phase 5 local real-database checks are separate evidence and do not replace these checks.

No main push, production release, hosted financial posting or Phase 6 completion is claimed.

## User-directed production release

The owner explicitly requested pushing all tested development changes to main and performing remaining acceptance on production instead of Preview. This overrides the earlier preview-first release sequence. Phase 6 is still incomplete: deployment and live acceptance must be verified after the push. The supplied Preview URL was confirmed in Vercel as Ready for 9cca4b7, but authentication/environment access prevented live candidate acceptance. No new SQL migration is needed. Local Query 22 edits and untracked Query 5 are excluded from release.

## Invoice settlement recovery — 25 November 2026

Closed a validation gap where absent payment terms/due dates escaped source validation and reached the legacy credit-only error. Required transaction fields now remain source-validated; explicit unambiguous Credit - unpaid source text can restore model-omitted terms with evidence. Past due dates get a focused response containing the supplied date, and date-only answers to pending due-date questions bypass general routing without modifying amounts. Existing unsupported-tax, account authority, reconciliation, approval and posting-date safeguards remain. Local PDF browser regressions passed; live Groq/hosted sample posting is still unverified at this checkpoint.

## Extraction-first document review — 25 November 2026

The current client opts into a separate extraction review before server posting-draft creation. The review shows verified source fields and excerpts, marks absent/unverified fields, accepts bounded owner corrections to party, settlement, due date, account, category, amounts and item lines, and has a Proceed to validation action. Original source identifiers/date/printed total/currency/tax remain source facts, not editable overrides. Corrections require matching owner instructions and are revalidated against the source and ledger. Failed validation returns editable details; mismatched line totals cannot proceed. The final existing attachment review retains its independent source checkbox and Confirm action. Removed/replaced sources disable old extraction controls. Request fingerprints include the new protocol fields.

Historical file posting and tax-bearing sources remain unsupported. Where source date differs, the first review explicitly offers posting today while preserving original source date; no silent date substitution. No new SQL is required. Verification: 253 unit/API tests passed; the actual sample PDF local-browser workflow verified extraction display, wrong-price rejection, corrected price/due date, no re-extraction on Proceed, and separate disabled final confirmation before acknowledgment. Provider responses in these checks were controlled; live Groq and hosted posting remain unverified.

## Extraction diagnostics — 25 November 2026

New extraction reviews expose an optional read-only diagnostic disclosure. Stage 1 reads exact available browser-extracted sections from the conversation (not a new server copy). Stage 2 shows allowlisted, bounded pre-hydration structured planner fields and evidence, labelled Groq extraction versus retained facts/owner corrections. Stage 3 shows field-proof acceptance, missing values, rejected citations and unevaluated fields. It distinguishes field evidence from later accounting/date validity. Arbitrary provider properties, prompts, keys and configuration are excluded, and nothing is written to console logs. This is captured on a new extraction; prior responses cannot be reconstructed. The view does not approve entries or call Groq again. Unit tests cover omitted/rejected/recovered values and allowlist limits; the local browser test checks all three stages against the actual sample PDF. Live extraction of the newly reported missing due-date response remains to be captured.

## Evidence hardening from captured live failure — 25 November 2026

Stored the fictional B72 extracted sections and actual captured Groq structured output as a permanent fixture. Payment wording is normalised into supported canonical terms before conditional validation; attachment tool terms now have an explicit enum. Due-date evidence is checked even while payment classification is unresolved. Wrong section IDs can recover only within the cited page, with a unique matching quotation; item recovery additionally requires item name, quantity and unit price together on one source row. It cannot combine separate notes, rebind an isolated amount, choose duplicate candidate rows or jump to another page. Actual resolved section and recovery reason appear in diagnostics. Original source row facts remain independently revalidated when an owner corrects a field. Explicit conflicting paid/unpaid statements block progression. Credit account/paid-amount placeholders now say Not applicable.

The exact recorded failure now verifies all required fields and reaches a INR 180 attachment proposal without changing source amounts. Additional tests cover missing settlement with retained due date, fabricated quotations, duplicate rows, cross-page errors, split-row forgery, conflicting settlements and 40 irrelevant numeric notes. Browser tests read the actual B72 PDF and replay the captured Groq response, then exercise mismatch rejection, owner correction and separately gated final review. These are recorded-live-output replay/local tests, not a new live Groq run or hosted posting. This increment does not implement new OCR/layout reconstruction, multi-invoice splitting, historical file posting or tax accounting.

## Document confirmation form repair — 25 November 2026

Root cause of unchanged-form no-op: the generated no-edit request ended with a newline while sendSahayQuestion trimmed it, so the exact-match review-submit marker was absent. Request matching is now trimmed and bound to source SHA. Extraction forms use Confirm Sale Invoice / Confirm Purchase Bill / Confirm Expense, with inline required-field, date, currency/tax, whole-quantity, total reconciliation and partial-payment checks. Invalid forms do not send a request. A valid form prepares a separate Confirm & Post review; financial saving still requires the independent source acknowledgment and database confirmation. Busy status, service errors and retry feedback are visible beside the initiating action, and retry retains the generated request and form values. Unsaved unrelated composer text is preserved with a clear blocking explanation.

A shared browser/server input normaliser accepts clear ISO/DMY or month-name dates, today/tomorrow/yesterday using the business date, INR symbols/grouping and supported English number words. It shows interpreted values on blur and in the final approval. Ambiguous numeric dates, unsupported phrases, malformed amounts and fractional quantities fail explicitly. This is bounded interpretation, not a promise to accept arbitrary strings. Existing source dates, historical file-posting limits, authority checks and accounting safety remain unchanged. Frontend parser and review assets use no-store headers.

Validation: 266 unit/API tests passed. Four browser workflows passed: unchanged complete invoice with empty edit payload; missing due date with no request; natural-date conversion; visible temporary failure with retained idempotent request and successful retry; actual B72 captured-output replay; original sale PDF; purchase and expense PDFs with type-specific controls and English-word amount conversion. Local browser/provider responses are controlled and no financial posting occurred; this does not claim a hosted live-Groq posting.

## Source supplier continuation — 25 November 2026

Captured hosted purchase output verified all financial fields but no saved Heera Stores supplier existed. Supplier consent was still delegated to the conversational router, allowing unnecessary model/tool failures or unsupported business-response errors. Pending source-master consent/decline/unit replies now route directly to the existing reviewed-master preparation. The post-approval continuation revalidates the retained source against a fresh catalog and returns the purchase approval without re-extraction. A no-longer-missing supplier is reused, and master creation never confirms the financial entry.

The source prompt now has Prepare Supplier/Customer/Item and Choose existing controls. They preserve unrelated drafts, verify the active source, and show request errors. Completed extraction cards say Validation finished instead of retaining Validating. Verification: 267 unit/API tests passed; the actual purchase-PDF browser test exercised missing supplier, button consent, separate supplier approval and same-source auto-resume with no new Groq call and no purchase confirmation. Existing invoice retry and purchase/expense form browser workflows passed. Provider/master-save responses in this browser test are controlled; no new hosted financial posting is claimed.


## Optional Gemini field assignment - 25 November 2026

Added server-side SAHAY_INVOICE_PROVIDER=gemini, GEMINI_API_KEY and SAHAY_GEMINI_MODEL (default gemini-3.5-flash-lite). Default Groq behavior remains unchanged. Only attachment field assignment changes; browser text/OCR, source evidence/mapping, review, master continuation, posting dates, stock/total guards and separate explicit financial confirmation stay in place. Gemini uses generateContent JSON-schema output and local shape checks before the existing evidence checks. No silent cross-provider fallback; errors preserve the client draft. Diagnostics identify the provider/model, and GET /api/ask-sahay exposes non-secret configured provider/key-presence metadata. No SQL migration.

Verification: 271 unit/API tests passed. Actual B72 PDF browser review/retry/approval-gate regression passed under both Groq and Gemini-shaped controlled responses. Gemini adapter checks include missing/invalid output, blocked/truncated output, quota/auth errors and same-source confirm without re-extraction or financial writes. These are controlled tests, not live Gemini acceptance. The local process has no Gemini key; the owner configured it in Vercel. Live extraction and approved hosted sample posting remain pending and Phase 6 is not declared complete. Enable the optional provider in Vercel only for fictional-document evaluation, compare sale/purchase/expense, then retain Groq as rollback.


## Gemini HTTP 400 investigation - 25 November 2026

Owner reported production Gemini HTTP 400 before extraction. Original adapter discarded the provider reason, so the exact original cause cannot be established from that message. Found a transport compatibility issue: shared payment_terms enum included JSON null, while Google documents enum strings/numbers and separate nullable type. Gemini transport now removes null enum members and unsupported string-length keywords recursively, retaining the original local schema and existing evidence/accounting checks. Added bounded allowlisted rejection categories and per-failure reference UUID in the UI and safe server logs; raw Google messages, invoice text and keys are neither exposed nor logged. No automatic retry/provider switch/write is added. Controlled tests verify transport shape and classification; live retry remains necessary and no hosted success is claimed.


## Gemini exact-rejection diagnostics - 25 November 2026

Latest owner response is HTTP 400 request_schema (reference fccdab40-b269-4c7a-8064-41f041ebc35e). Exact original Google details were discarded; they cannot be recovered from that UUID. Local Gemini key is absent and Vercel CLI had no authenticated session; its automatic login was cancelled. Static review found a potential schema complexity issue (48 bounded evidence entries, 52-value field enum and optional nullable nested fields), consistent with Google documented constrained-decoding limits, but not a confirmed live cause. No request/schema/accounting changes made in this diagnostic iteration. Added filtered detail categories and known request/schema parameter paths from Google fieldViolations or quoted locations. No raw descriptions/messages/documents/keys are logged or returned. Tests cover schema complexity, unsupported-parameter paths, malicious/arbitrary provider data redaction, safe logs and client error. A new hosted retry is needed to obtain a specific rejection. No live success or root-cause confirmation is claimed.


## Confirmed Gemini schema complexity rejection - 25 November 2026

Owner supplied live HTTP 400 request_schema/detail schema_complexity, reference 30d55c18-bcbc-477e-8668-9600357b55d1. This establishes provider-side schema compilation complexity, not invoice extraction, API quota or accounting validation. Simplified Gemini generation-only schema: all declared object properties required (unknown nullable scalars remain null; irrelevant arrays []), removed generation array bounds, moved the large 52-value evidence field enum to its description. Original shared schema remains intact and local validation continues to enforce evidence path enum, max48 excerpts and max240-character quotations, followed by original source/accounting checks. Groq path remains unchanged; no database migration or provider fallback added. Focused tests verify reduction and local guard retention; browser B72 PDF review/retry/approval flow passed with controlled Gemini responses. Live Google acceptance still needs a hosted retry because no local API credentials or authenticated Vercel CLI are available. Do not claim end-to-end completion until that passes.
