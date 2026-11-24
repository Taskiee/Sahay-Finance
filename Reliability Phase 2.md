# Ask Sahay reliability: Phase 2 shared document and transaction state

Working branch: reliability/phase-1-baseline. Phase 2 is not a production release. No new SQL migration, environment variable or hosted financial posting is introduced.

## What changed

- Added a bounded versioned document record tied to the selected business, file SHA-256 and extracted-text hash. It retains verified field values, source/owner excerpts, current action and missing fields. Raw document sections stay in their existing browser conversation context; the record does not duplicate full source text.
- Revalidate retained evidence against the current source/instructions before reuse. Changed content, another business/file, unsupported values and forged excerpts cannot silently become trusted facts.
- Preserve common original-document fields when the owner corrects the action. Action-specific party, item and settlement mappings are re-extracted/rechecked for the corrected action, rather than blindly transferring an expense's account/category into a sale.
- Retain verified facts across read-only questions and per-chat history switching. Reuploading identical content keeps its record; changed content must establish new facts. New/read document records are kept in the existing browser session; no cross-refresh/device persistence is claimed.
- Accept explicit unambiguous printed zero tax as a source fact even if the model omits the tax field. Unknown/negated/unstated/conflicting tax never defaults to zero. Parenthesised nonzero rates or amounts remain blocked by the existing unsupported-tax boundary. The extraction tool now requires tax/date/currency/total keys, allowing null for genuinely unknown values.
- Bind a generic correction/resume referring to the pending document back to that document, even when the router omits document_id. Unrelated new typed transactions and ambiguous multiple new sources do not inherit the old file.
- Reuse a complete retained review on simple repeat/resume commands without another dedicated extraction call. Existing permissions, duplicate-source, stock, funds, total/date and confirmation checks still run; there is no automatic financial write.
- Treat the reported `Is tax amount given in the pdf?` interruption as read-only. This is a targeted prerequisite; broader intent understanding and English reply preference remain Phase 3.

## Acceptance and evidence

The new local browser scenario uses the actual Sample Sale Invoice.pdf and the reported sequence:

1. `book this expense` with the PDF. Retain the source and verified zero tax; no entry is posted.
2. `sorry this is a sale`. The controlled router deliberately omits the document identifier. The corrected sale remains source-backed and reaches a review.
3. `Is tax amount given in the pdf?`. The document response retains the active draft and source record.
4. `book the sale`. The complete verified facts produce the sale review without another extraction call.
5. Expand, create another chat and return. Source facts and pending review stay isolated to the original chat.

The controlled extraction deliberately returns null tax; the application resolves the printed zero safely. This test checks application resilience under those outputs; it does not establish that live Groq always chooses the same route or wording. The test does not approve or post the sale.

`tests/document-state.test.cjs` checks missing/unknown/conflicting tax, sparse followups, action changes, business/file/text integrity, forged retained values, catalog revalidation, unrelated requests, multi-source ambiguity, read-only state, explicit corrections and numeric/document-count safety. `tests/document-state-ui.cjs` is the complete browser dialogue. The Phase 1 JSON remains a historical baseline; its gap assertions are not the current acceptance suite.

## Recorded verification

- 204 unit/API checks passed, including 14 new shared-state tests.
- Five browser workflows passed: exact shared-document dialogue using the actual sale PDF, three actual PDF source reviews/recovery, attachment approval, expanded history/unified conversation, and structured trade clarification.
- Deliberate provider omissions and routing choices are controlled. No live Groq acceptance, hosted posting or ledger reconciliation is claimed in Phase 2.
- The Phase 1 omission/contract, pending-source routing and read-to-draft checks now have desired-behaviour coverage in the Phase 2 tests. Language consistency, broader wording/date evidence and live acceptance remain open.
- Source records are bounded to 12 KB and existing request/response/file limits remain enforced. Retained state is revalidated data, not independent posting authority.

## Remaining phases

- Phase 3: broader conversational intent/clarification, consistent English preference with Hindi/Hinglish input, date-evidence robustness and interruptions beyond the targeted case.
- Phase 4: fuller sale/purchase/expense review coverage and master-data edge cases.
- Phase 5: authenticated posting/reconciliation, retries and duplicate approvals.
- Phase 6: repeated live Groq acceptance and final production deployment.

Tax-bearing/foreign-currency source posting, chronological inventory recosting, handwritten/Hindi OCR and cross-device history remain outside the agreed scope. Deferred GST work must be revisited after all development is complete.
