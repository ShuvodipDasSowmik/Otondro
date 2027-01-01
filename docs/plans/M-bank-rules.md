# Module: Bank rules (F5) + PDF reader (F7) + shared Gemini wrapper

Owner: the bank-rules owner (see docs/features.md). Depends on nothing but the city API and Gemini. The event engine (teammate) will call `readPdf` and `applyRuleChange` / `findRules`.

## Facts from the Test Runner (checked 1 Jan 2027)
- 97 library documents: 76 with a text `body`, 21 with only a PDF `attachment` (never both). 34 contain Bangla. 6 have `replaces`.
- Issuers: BCB 20, NEON 19, OHB 19, SKY 16, DOEL 15, CITY 7, "Byte City Fraud Control Council" 1.
  `CN-01` says only the five banks and the City Banking Office issue rules; a document from anyone else has **no force** → the "Council" document is `off_topic`/no force.
- Precedence (`CN-01`): a bank's rules apply only to its own accounts; within a bank the **later effective date wins**; a **circular beats a manual**; no force before its effective date.
- 20 of the 21 PDFs have a text layer; `BC-C08` is a scanned image (the AI-fallback test case).
- **City rate limit: at most 10 requests/second per run, and 10/s for bank documents outside a run** → `SLOW_DOWN` error with HTTP error body. Every city call must go through one throttle.
- Document ids: `BC-M03` (manual), `BC-C08` (circular), `CN-01` (city notice). Ids encode bank prefix + type.

## Pieces
1. `server/src/services/llm.js` (shared by every AI feature)
   `generateJson({ tier: 'light'|'medium'|'heavy', system, parts, schema, jsonSchema, stage, runPk?, caseId?, thinking? })`
   → validated object. `parts` = `[{ text }]` or `[{ pdfBase64 }]`. Model from `GEMINI_MODEL_LIGHT|MEDIUM|HEAVY`. JSON mode + response schema, zod-validated, retry once on invalid output or 5xx/429 (429 → try `GEMINI_API_KEY_BACKUP` if set). Logs every call to `llm_calls` (tokens in/out incl. thinking, usd, latency, ok) and adds usd to `cases.cost_usd` when `caseId` is given. Prices per model from a small table in config with an env override `GEMINI_PRICES_JSON`.
2. `server/src/services/pdfText.js`
   `readPdf(buffer, { runPk?, caseId?, purpose: 'library'|'caller' })` → `{ text, fields: { transferRefs[], accounts[], amounts[], dates[], phonesMasked }, via: 'pdf_text_layer'|'llm', confidence, pages, language, costUsd }`.
   Cheapest first: sha256 cache (`pdf_cache`) → text layer (`unpdf`) + quality check (enough chars per page, not garbled legacy-font Bangla, printable ratio) → Gemini light with the PDF inline, structured output. Regex field extraction on the final text (Bangla digits → ASCII, account prefixes `BC- DW- NB- OH- SK-`, ৳/Tk/BDT amounts). Phone numbers masked in stored text (O4).
3. `server/src/services/bankRules.js` + `npm run prepare:docs`
   - `syncLibrary()`: page `GET /v1/documents` (throttled), download PDFs, `readPdf`, upsert `documents` (run_pk NULL). Idempotent; `--force` re-prepares.
   - Deterministic status first: issuer not in {5 banks, CITY} → `off_topic` (no force); `replaces` chain → older doc `replaced`; effective date in the future → still stored, flagged.
   - LLM step per document (medium tier): `{ fraudRelated, docType, topics[], summary, rules: [{ topic, action, channel, conditions, evidenceRequired[], amountMax, approvalAbove, timeWindow, quote }] }` → `rule_cards` (copy `effective`, `doc_type`, `applies_to_all`). Off-topic docs get no cards.
   - `findRules({ bankId, topic|action, runPk, asOf? })`: active cards for that bank + city-wide, excluding documents withdrawn in that run, including that run's RULE_CHANGE cards, ordered by precedence (effective desc, circular before manual). Returns cards with `document_id` to use as the freeze `basis`.
   - `applyRuleChange(runPk, event)`: store `event.document` under the run (PDF via `readPdf`), mark `event.withdrawn` as withdrawn **for that run only**, make its cards, return `event.freezes_under_review` for the engine to re-confirm.
4. Routes (contract): `GET /api/bank/documents` (officer: own bank + city-wide, with status and summary), `GET /api/bank/documents/:id` (full text + cards), `GET /api/admin/documents` (all, with prepare status), `POST /api/admin/documents/sync` (admin: re-run sync in the background).
5. Client: BankDocuments screen (read-only list + detail drawer), using the design reference.

## Done when
- `npm run prepare:docs` stores 97 documents, 21 PDFs read (20 via text layer, `BC-C08` via llm), rule cards created, cost logged in `llm_calls`.
- `findRules({ bankId: 'NEON', action: 'REQUEST_FREEZE' })` returns ordered cards with document ids.
- A second run costs ~0 (cache + idempotent).
