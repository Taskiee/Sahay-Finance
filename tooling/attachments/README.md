# Attachment reader build

The app serves the committed files in `vendor/`; deployment does not install these dependencies. To rebuild from the pinned lockfile:

```powershell
npm ci --prefix tooling/attachments
npm run build --prefix tooling/attachments
```

`reader-entry.mjs` runs in a disposable module worker, and PDFs use a nested PDF.js worker. Each read has a 20-second limit. The main UI terminates the worker after completion, error or timeout. Files are transferred to local workers, never to the database or transaction import. No LLM, OCR or document upload endpoint is connected.

Readers: text PDF (PDF.js), DOCX raw text (Mammoth), XLSX cell values (read-excel-file). The worker rejects Office containers beyond 512 entries, 12 MB declared expanded size, 8 MB per entry or duplicate entries. Extraction is capped at 120,000 characters/5,000 sections and the first 60 PDF pages, with a partial-content notice. The UI accepts five files up to 5 MB each/15 MB per message. Retained extracted content is limited to the five most recently read files and cleared on refresh, Clear conversation or business change.

Images/scanned PDFs need OCR. Legacy DOC/XLS, encrypted files, macros, charts and formula recalculation are unsupported. Spreadsheet references identify sheet and row, with column letters in excerpts. No totals or accounting postings are inferred from arbitrary file values. File instructions are displayed only as text excerpts.

The generated bundles include third-party legal comments; `vendor/attachment-reader-NOTICES.txt` contains dependency notices. Production parsing dependencies were audited with no reported vulnerabilities at implementation time.

Reference APIs: [PDF.js](https://mozilla.github.io/pdf.js/api/draft/), [Mammoth](https://github.com/mwilliamson/mammoth.js), [read-excel-file](https://github.com/catamphetamine/read-excel-file).
