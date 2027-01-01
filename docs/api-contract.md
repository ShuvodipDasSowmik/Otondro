# API Contract

Source of truth for every endpoint between services. **Update this file first, commit it, then implement.**
Additive changes are fine. For breaking changes, tell the other owners first.

Error shape (all services): `{ "error": { "message": string, "code"?: string } }`

## server (Express): public, same origin as the client (relative `/api/...`)

| Method | Path | Request | Response | Owner |
|---|---|---|---|---|
| GET | `/health` | none | `{ "status": "ok" }` | shared |

### Auth model (M0, see `docs/plans/M0-foundation.md`)
- Roles: `admin`, `bank_officer`. Cookies: `accessToken` (15 min), `refreshToken` (1 day, or 30 days with `remember`), httpOnly, `sameSite=lax`.
- The client calls `POST /api/auth/refresh` once on a `401 TOKEN_INVALID | AUTH_REQUIRED`, then retries the request.
- Error codes: `AUTH_REQUIRED` 401, `TOKEN_INVALID` 401, `INVALID_CREDENTIALS` 401, `ACCOUNT_LOCKED` 423, `ACCOUNT_EXISTS` 409, `VALIDATION` 400, `FORBIDDEN_ROLE` 403, `ACCESS_PENDING` 403, `ACCESS_REJECTED` 403, `BANK_SUSPENDED` 403, `NOT_FOUND` 404, `RATE_LIMITED` 429.

`User` object (returned by every auth endpoint):
```json
{ "id": "uuid", "email": "nusrat@neonbank.example", "fullName": "Nusrat Jahan", "jobTitle": "Fraud officer",
  "role": "admin | bank_officer", "status": "pending | approved | rejected", "requestedAt": "ISO time (sign-up time)",
  "bank": { "id": "NEON", "name": "Neon Bank", "portalStatus": "none | pending | approved | suspended", "suspendedAt": "ISO time | null" } | null,
  "access": "full | pending | rejected | suspended" }
```
`access` for an admin is always `full`. For an officer it follows the table in the M0 plan.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| GET | `/api/banks` | public | none | `{ "banks": [{ "id", "name" }] }` (for the sign-up select) |
| POST | `/api/auth/login` | public | `{ "email", "password", "remember"?: bool, "portal": "admin" \| "bank" }` | `200 { "user" }` + cookies. `portal` must match the role, else `401 INVALID_CREDENTIALS`. 5 failures → `423 ACCOUNT_LOCKED` for 10 min |
| POST | `/api/auth/signup` | public | `{ "bankId", "fullName", "jobTitle"?, "email", "password" (min 8) }` | `201 { "user" }` (status `pending`) + cookies. Sets the bank's `portalStatus` to `pending` if it was `none` |
| POST | `/api/auth/refresh` | refresh cookie | none | `200 { "user" }` + new cookies |
| POST | `/api/auth/logout` | any | none | `200 { "ok": true }`, cookies cleared |
| GET | `/api/auth/me` | signed in (any access) | none | `200 { "user" }` (BankPending polls this) |
| GET | `/api/admin/banks` | admin | none | `{ "latestRunId": "R-3" \| null, "banks": [{ "id", "name", "portalStatus", "approvedAt", "suspendedAt", "officers": int, "casesThisRun": int, "requests": [{ "userId", "fullName", "email", "jobTitle", "requestedAt", "status" }] }] }` |
| POST | `/api/admin/banks/:bankId/approve` | admin | none | `{ "bank" }` (same shape as a `banks[]` item): sets `approved`, approves the bank's pending officers. Also reopens a `suspended` bank |
| POST | `/api/admin/banks/:bankId/suspend` | admin | none | `{ "bank" }`: sets `suspended` (portal only; the AI keeps working) |
| POST | `/api/admin/officers/:userId/approve` | admin | none | `{ "officer" }` (same shape as a `requests[]` item) |
| POST | `/api/admin/officers/:userId/reject` | admin | none | `{ "officer" }` |

Middleware for later bank routes: `requireAuth` → `requireRole('bank_officer')` → `requireBankAccess` (403 unless `access = full`; sets `req.auth.bankId` from the DB row). Bank-scoped queries use only `req.auth.bankId`.

### Bank documents (module: bank rules, `docs/plans/M-bank-rules.md`)
`DocumentSummary`: `{ "id": "BC-M03", "title", "issuer", "bankId": "BCB" | null, "appliesToAll": bool, "docType": "circular|manual|notice|other", "language": "en|bn|mixed", "issued", "effective", "replaces": string | null, "status": "current|replaced|withdrawn|off_topic|unprepared", "fraudRelated": bool | null, "topics": [string], "summary": string | null, "extractedVia": "text|pdf_text_layer|tesseract|llm" | null, "ruleCount": int, "usedInDecisions": int }`
`RuleCard`: `{ "id", "documentId", "topic", "action", "channel", "conditions": {}, "evidenceRequired": [string], "amountMax": int | null, "approvalAbove": int | null, "timeWindow": string | null, "quote", "summary" }`

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| GET | `/api/bank/documents` | officer, `access=full` | none | `{ "documents": [DocumentSummary] }`: own bank's documents + city-wide ones (read-only, R38) |
| GET | `/api/bank/documents/:id` | officer, `access=full` | none | `{ "document": DocumentSummary & { "body": string }, "rules": [RuleCard] }`. 404 if it is another bank's document |
| GET | `/api/admin/documents` | admin | none | `{ "documents": [DocumentSummary & { "prepareError": string \| null }], "totals": { "all", "prepared", "pdf", "viaLlm", "ruleCards", "costUsd" } }` |
| POST | `/api/admin/documents/sync` | admin | `{ "force"?: bool }` | `202 { "started": true }` (runs in the background; 409 `SYNC_RUNNING` if one is going) |

### Bank portal: cases, freezes, notices (F15, F16)
All officer routes: `requireAuth → requireRole('bank_officer') → requireBankAccess`; scope = `req.auth.bankId` only.
A case concerns a bank when the bank is in `cases.banks`. Default: cases of the most recent run (`?run=all` for every run, `?run=R-3` for one).

`CaseSummary`: `{ "id", "runId", "cityCaseId", "title", "summary", "kind", "status": "open|closing|closed", "outcome": string|null, "banks": [string], "amountAtStake": int|null, "flags": ["urgent"|"unsure"|"linked"], "costUsd": number, "openedCityAt", "updatedAt" }`

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| GET | `/api/bank/cases` | officer | `?status=open\|closed&flag=urgent\|unsure\|linked&run=` | `{ "runId": string\|null, "cases": [CaseSummary] }` newest first |
| GET | `/api/bank/cases/:id` | officer | none | see below. 404 if the case doesn't concern this bank |
| GET | `/api/bank/freezes` | officer | `?status=` | `{ "freezes": [{ "id", "caseId", "cityFreezeId", "accountId", "bankId", "amount", "kind", "status", "basis", "expiresCityAt", "createdAt" }] }`: freezes on this bank's accounts, or in cases that concern this bank |
| GET | `/api/bank/notices` | officer | none | `{ "notices": [{ "id", "title", "body", "timesQuoted", "lastCaseId", "createdAt", "updatedAt" }] }` (not deleted) |
| POST | `/api/bank/notices` | officer | `{ "title" (1–120), "body" (1–600) }` | `201 { "notice" }` |
| PUT | `/api/bank/notices/:id` | officer | `{ "title", "body" }` | `{ "notice" }` (replace). 404 if another bank's |
| DELETE | `/api/bank/notices/:id` | officer | none | `{ "ok": true }` (soft delete: `deleted_at`). The next AI answer stops using it |

`GET /api/bank/cases/:id` response:
```json
{ "case": CaseSummary & { "unsureAbout": [string], "messageToCaller": string|null, "reportToBank": string|null, "closedCityAt": string|null },
  "steps": [{ "id", "cityAt", "actor": "event|ai|action|result|caller|officer|system", "title", "detail", "result", "evidenceIds": [string], "documentId": string|null, "confidence": number|null, "unsure": bool, "data": {} | null }],
  "messages": [{ "id", "cityMessageId", "bankId", "customerName", "language", "text", "transferRef", "attachments": [], "reply": string|null, "createdAt" }],
  "freezes": [ ...same shape as /api/bank/freezes ],
  "trail": { "hops": [{ "ref", "from", "fromBank", "to", "toBank", "amount", "at", "frozen": bool }] } | null,
  "links": [{ "caseId", "accountId", "reason" }],
  "visibility": { "hiddenFields": [string], "reason": string } }
```
`steps[].data` keys (the pipeline writes them, the CaseDetail screen reads them): `factorsFor`, `factorsAgainst`, `unsureAbout` (arrays of strings: render "Why this decision"), `blocked: true` + `action` + `reason` (a blocked AI proposal; title starts "AI proposed"), `injection` or `givesOrders` (text that tried to instruct the system), `correction` (`{ id, reason, matchedOn: [string] }`: an officer correction applied), `attachments` (files of a caller answer), `bankId` (the bank the step is about; used for redaction).

Cross-bank rule (R40): a bank sees everything about its own customers and accounts; for another bank's customers the server replaces `customerName` with the bank name ("Doel Wallet customer") and masks account ids to the bank prefix + last 2 characters (`DW-••90`) unless the account is at the viewing bank; `visibility` says what was hidden and why. `trail` comes from `cases.investigation` (written by the pipeline); `null` until it exists.

### Internal service interfaces (server only, used by the event engine)
- `readPdf(buffer, { runPk?, caseId?, purpose })` → `{ text, fields: { transferRefs, accounts, amounts, dates }, via: "pdf_text_layer" | "tesseract" | "llm", confidence, pages, language, costUsd, cached }` (order: cache → text layer → Tesseract → Gemini; see README) (`server/src/services/pdfText.js`)
- `findRules({ bankId, action?, topic?, runPk? })` → `[RuleCard & { effective, docType, appliesToAll }]` in precedence order (`server/src/services/bankRules.js`)
- `applyRuleChange(runPk, ruleChangeEvent)` → `{ documentId, withdrawn, freezesUnderReview }` (`bankRules.js`)
- `generateJson({ tier, system, parts, schema, jsonSchema, stage, runPk?, caseId? })` → `{ data, usage: { tokensIn, tokensOut, usd, model, latencyMs } }` (data zod-validated, cost logged; `server/src/services/llm.js`)
- **Case pipeline interface** (`server/src/services/pipeline/types.js`, plan `docs/plans/M-case-pipeline.md`): Part A `buildCaseFile(caseId)` → `CaseFile`; Part B `decide(CaseFile)` → `Plan`, `executePlan(CaseFile, Plan)`, `answerMessage(event, ctx, reading)`, `renderTemplate(outcome, language, values)`. Handlers registered in `pipeline/index.js` when `PIPELINE=on`.
- All city calls go through `cityClient.js`, which throttles to < 10 requests/second (the city answers `SLOW_DOWN` above that).

## Byte City event API (public, not under `/api`)

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| POST | `/events` | `Authorization: Bearer <CITY_KEY>` | any city event (`run_id`, `n`, `kind`, `at`, ...) — see `docs/city/openapi.json` webhook `event` | `200 { "ok": true }` within 5 s, always after the event is stored. Duplicate `(run, n)` → still `200`. Wrong/missing key → `401` |

The route stores the event (masked) and answers; the event worker does the rest. `CONNECTION_CHECK` is answered but not stored.

## Engine functions (inside `server/`, F2 to F4)

Not HTTP routes: these are the functions the AI features call. `caseId` is always **our** uuid (`cases.id`), never the city's `K-1`. Amounts are whole taka. Free text is masked before it is saved.

### Receive events: `services/eventWorker.js`
```js
onEvent('MESSAGE', async (event, ctx) => { ... })   // register once, at startup
```
- `event`: the city event as in `docs/city/openapi.json`, phone numbers masked. `ctx`: `{ runPk, runId, eventId, attempt, caseId | null, action? }`.
- Kinds: `MESSAGE`, `CALLER_UPDATE`, `ACTION_RESULT` (`ctx.action` is our `actions` row), `TRANSFER_SEEN`, `FREEZE_LAPSED`, `RULE_CHANGE`.
- Events of one case run in order; different cases run side by side. A handler that throws runs again (3 tries), so **it must be safe to run twice**.
- Already done before your handler runs: the message is in `case_messages`, action and freeze rows are up to date, the caller's answer is in the timeline, and freezes named in a rule change are `UNDER_REVIEW`.

### Act on the city and record it: `services/cityActions.js`
| Function | Returns |
|---|---|
| `openCase({ runPk, messageIds, title, kind, banks })` | the `cases` row. Safe to repeat |
| `addMessageToCase(caseId, messageId)` | nothing |
| `startAction(caseId, action, key)` | the `actions` row. `action` is the city's body, such as `{ type: 'REQUEST_FREEZE', account_id, amount, basis, evidence }`. `key` names this step in the case, such as `freeze:NB-4471:1`; the same key never acts twice |
| `closeCase(caseId, { outcome, messageToCaller, reportToBank, evidence })` | the `cases` row |
| `replyToMessage(runPk, messageId, text)` | nothing |

`actions.status`: `pending` → `sent` → `done` \| `rejected` (see `reason`), or `unknown` while we find out whether an unanswered request worked. `pending` with reason `BANK_DOWN` means that the bank is down and we keep trying. Results arrive later as `ACTION_RESULT`.

### Look things up: `services/cityClient.js`
`getTransfer(runId, ref)`, `getAccount(runId, id)`, `getAccountTransfers(runId, id, { from, to })`, `getRunFile(runId, fileId)` → `Buffer`, `getFreeze(runId, id)`, `listDocuments({ issuer })`, `listRunDocuments(runId, { issuer })`, `getDocumentFile(docId)` → `Buffer`. They throw `CityError` with the city's `code`, such as `ACCOUNT_NOT_FOUND`.

### Record: `services/caseRecords.js`
| Function | Use |
|---|---|
| `addStep(caseId, { actor, title, detail, result, evidenceIds, documentId, confidence, unsure, bankId, data })` | One timeline step. `actor`: `event \| ai \| action \| result \| caller \| officer \| system`. Steps with a `bankId` hold that bank's details (`data.bankId`), so the portal can hide them from other banks |
| `recordDecision(caseId, { action, reason, confidence, documentId, evidenceIds, factorsFor, factorsAgainst, unsureAbout })` | An AI decision. `unsureAbout: []` means sure |
| `updateCase(caseId, { title, summary, kind, amountAtStake, addBanks, addFlags })` | Case fields |
| `recordLlmCall({ runPk, caseId, stage, model, tokensIn, tokensOut, latencyMs, ok })` | Only for AI calls that don't go through `generateJson`, which already saves its cost (calling both would count it twice). `tokensOut` includes thinking tokens. Returns `{ id, usd }` |
| `attachLlmCalls(ids, caseId)` | For calls made before the case was opened |
| `recordFailure({ runPk, caseId, kind, bankId, detail })`, `resolveFailures({ runPk, kind, bankId })` | What failed, and that it recovered |

### City time: `services/cityClock.js`
`cityNow(runPk)` → city time string, `realMsUntil(runPk, cityTime)` → milliseconds.

## mlserver (Python): internal `ML_SERVER_URL` = `http://127.0.0.1:8000` (called by server only)

| Method | Path | Request | Response | Owner |
|---|---|---|---|---|
| GET | `/health` | none | `{ "status": "ok" }` | ML |

<!-- Template for new endpoints:
### POST /api/<feature>
Request:  { ... }
Response: 200 { ... }
Errors:   400 invalid input, 503 mlserver unavailable
-->
