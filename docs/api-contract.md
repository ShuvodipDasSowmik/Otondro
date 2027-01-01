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

### Admin monitoring (F17): activity, runs, costs, settings
All routes: `requireAuth → requireRole('admin')`. Run filter `?run=` = most recent run excluding `R-0` by default, `all`, or a run id.

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/admin/activity` | `?run=&limit=50` | `{ "runId", "feed": [{ "id", "at", "cityAt", "runId", "caseId", "cityCaseId", "banks": [string], "actor", "title", "result" }], "openFailures": [{ "id", "kind", "bankId", "detail", "cityAt", "since", "runId", "caseId" }], "recentFailures": [ ...same + "recovered", "recoveredAt" ] }`: newest steps across all banks (R30), what failed |
| GET | `/api/admin/runs` | none | `{ "active": { "runId", "source", "status", "cityClock", "endsAt", "secondsPerMinute", "eventsReceived", "eventsDone", "eventsQueued", "queueLagSeconds" } \| null, "runs": [{ "runId", "source", "status", "startsAt", "endsAt", "secondsPerMinute", "events", "eventsDone", "eventsFailed", "cases", "openCases", "failures", "costUsd", "createdAt" }] }` |
| GET | `/api/admin/costs` | `?run=` | `{ "runId", "totals": { "run": usd, "allRuns": usd, "calls": int }, "byStage": [{ "stage", "calls", "tokensIn", "tokensOut", "usd", "share" }], "byModel": [{ "model", "calls", "usd" }], "byCase": [{ "caseId", "cityCaseId", "title", "runId", "calls", "tokensIn", "tokensOut", "usd" }], "withoutLlmShare": number }`: R31. `withoutLlmShare` = share of case steps that needed no LLM call, estimated as `1 - (llm_calls in the run / case_steps in the run)` kept in 0..1; `0` when there are no case steps |
| GET | `/api/admin/settings` | none | `{ "cityUrl", "citySource", "keyLast4", "pipeline": "on\|off", "models": { "light", "medium", "heavy" }, "ocrLocal": "on\|off" }` (never the full key) |
| POST | `/api/admin/settings/test-city` | none | `{ "ok": bool, "ms": int, "documents": int \| null, "error": string \| null }`: calls `GET {CITY_URL}/v1/documents?limit=1` with our key (R46) |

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
  "trail": { "hops": [{ "ref", "from", "fromBank", "to", "toBank", "amount", "at", "frozen": bool, "otherCases": int }] } | null,
  "links": [{ "accountId", "reason", "caseId", "cityCaseId", "title", "kind", "status", "outcome", "amountAtStake" }],
  "visibility": { "hiddenFields": [string], "reason": string } }
```
`links` (O1): one entry per shared account and case. When the other case does not involve this bank, everything except `accountId` and `reason` is null. `hops[].otherCases`: how many linked cases reach the account in `to`.

`steps[].data` keys (the pipeline writes them, the CaseDetail screen reads them): `factorsFor`, `factorsAgainst`, `unsureAbout` (arrays of strings: render "Why this decision"), `blocked: true` + `action` + `reason` (a blocked AI proposal; title starts "AI proposed"), `injection` or `givesOrders` (text that tried to instruct the system), `correction` (`{ id, reason, effect: "CAUTION|URGENCY|NOTE|null", matchedOn: [string], conflict: bool }`: an officer correction of a similar case, see "Officer corrections"; the step has `bankId`, so other banks don't see it), `attachments` (files of a caller answer), `bankId` (the bank the step is about; used for redaction).

Cross-bank rule (R40): a bank sees everything about its own customers and accounts; for another bank's customers the server replaces `customerName` with the bank name ("Doel Wallet customer") and masks account ids to the bank prefix + last 2 characters (`DW-••90`) unless the account is at the viewing bank; `visibility` says what was hidden and why. `trail` comes from `cases.investigation` (written by the pipeline); `null` until it exists.

### Officer corrections (O3)
An officer reviews an **AI decision step** (`actor: "ai"` with `data.factorsFor`). Nothing ever waits for a review.
Bank routes: `requireAuth → requireRole('bank_officer') → requireBankAccess`, scope = `req.auth.bankId`. Admins don't review.
A decision is **about a bank** when the case concerns it (`cases.banks`) and: the step's `data.bankId` is that bank; or, for a step without `bankId`, the bank holds a traced or frozen account of the case, or its customer reported the case.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| PUT | `/api/bank/cases/:id/steps/:stepId/review` | officer | `{ "verdict": "CORRECT" }` or `{ "verdict": "WRONG", "reasonCode", "shouldHave", "note"? (max 500) }` | `{ "review": Review, "correction": BankCorrection \| null }`. One review per decision step, a new one replaces it |
| GET | `/api/bank/corrections` | officer | none | `{ "corrections": [BankCorrection] }`: own bank's "wrong" reviews, newest first |
| GET | `/api/bank/reviews/summary` | officer | none | `{ "bankId", ...Counts, "targets": Targets }` (all runs) |
| GET | `/api/admin/reviews/summary` | admin | none | `{ "totals": Counts, "banks": [{ "bankId", "name", ...Counts }], "targets": Targets }` (all runs) |

- `reasonCode`: `SHOULD_NOT_FREEZE`, `WRONG_ACCOUNT`, `WRONG_AMOUNT`, `MISSED_FREEZE`, `TOO_SLOW`, `WRONG_RELEASE`, `WRONG_REFUSAL`, `WRONG_DOCUMENT`, `WRONG_OUTCOME`.
- `shouldHave`: `FREEZE`, `TEMPORARY_FREEZE`, `ASK_PROOF`, `WATCH`, `RELEASE`, `KEEP_FREEZE`, `CLOSE`, `OTHER`.
- `Review`: `{ "verdict": "CORRECT|WRONG|null", "reasonCode": string|null, "shouldHave": string|null, "note": string|null, "reviewable": bool }`. `GET /api/bank/cases/:id` adds `review` to every decision step (`steps[].review`); other steps have no `review`. `reviewable: false`: not about this bank, already reviewed by another bank, or the database is not migrated.
- `BankCorrection`: `{ "id", "caseId", "cityCaseId", "runId", "caseTitle", "stepId": int|null, "decision": "FREEZE", "reasonCode", "shouldHave", "note": string|null, "reason": string, "effect": "CAUTION|URGENCY|NOTE", "documentId": string|null, "appliedCount": int, "stale": bool, "createdAt" }`
- `Counts`: `{ "decisions": int, "reviewed": int, "correct": int, "wrong": int, "notReviewed": int, "wrongByReason": { "<reasonCode>": int }, "appliedCount": int, "staleCount": int }`. `notReviewed` is never counted as correct. `appliedCount`: how often corrections were applied to cases.
- `Targets`: `{ "reviewed": 738, "wrong": 185, "label": "planning estimate, not a guarantee" }` (env `REVIEW_TARGET_REVIEWED`, `REVIEW_TARGET_WRONG`).
- Errors: `400 VALIDATION`, `404 NOT_FOUND` (also for a decision that is not about this bank), `409 ALREADY_REVIEWED` (another bank reviewed this decision), `503 MIGRATION_PENDING` (migration 004 not applied).
- Officers should not name people: phone numbers, account ids and the callers' names are masked in `note`.

**What a correction does** (`pipeline/corrections.js`, code only, no LLM): before a later decision of the same bank, same kind of case and same decision family, its pattern (document, scam type, involvement, signs, amount band, evidence kinds) is compared; at 60% or more it applies. `CAUTION` (`SHOULD_NOT_FREEZE`, `WRONG_ACCOUNT`, `WRONG_RELEASE`): the verdict is at most unsure. `URGENCY` (`MISSED_FREEZE`, `TOO_SLOW`, `WRONG_REFUSAL`): the case is flagged `urgent`, the account watched, missing proof asked at once, and an unsure case gets the temporary (reversible) step. `NOTE` (the rest): shown only. Contradicting matches change nothing and mark the decision unsure. Every action still passes `checkPlan` and the bank's rules. A correction whose document is no longer current is ignored.

#### Shadow model (O3, phase 3)
L2-regularised logistic regression (λ = 1, balanced class weights, intercept corrected back to the real share) that predicts P(an officer marks a decision WRONG). It only watches: nothing it returns reaches a decision. Labels are reviews only (WRONG = 1, CORRECT = 0), never unreviewed or stale ones. Train with `npm run train-shadow` (server/); fewer than 20 labels or 5 wrong ones store no model. Decisions are logged only with `SHADOW_MODEL=on` and a stored model. Tables: migration 005.

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| GET | `/api/admin/shadow-model` | admin | none | `ShadowReport` (read only) |

`ShadowReport`: `{ "status": "insufficient_data|trained|migration_pending", "enabled": bool, "trainable": bool, "minimum": { "total": 20, "wrong": 5 }, "labels": { "total": int, "wrong": int }, "trainedAt": string|null, "modelId": string|null, "stats": ShadowStats|null, "topWeights": [{ "feature": string, "weight": number, "plain": string }] (at most 10, largest first; positive = more likely wrong), "recentPredictions": [{ "id": int, "createdAt", "caseId": string|null, "stepId": int|null, "family": "freeze|release|close", "probability": number 0..1, "decision": string }] (at most 20, newest first) }`
`ShadowStats`: `{ "n", "wrong", "correct", "lambda", "families": { "<family>": { "total", "wrong" } }, "evaluation": { "method": "leave-one-out|10-fold", "accuracy", "logLoss" }, "baseline": { "name": "always correct", "accuracy", "logLoss" } }` (`baseline.logLoss` uses the training share of wrong labels as its constant probability).
`trainable` with status `insufficient_data` means enough labels exist but training has not been run. `caseId` and `stepId` of a prediction are null for now: the decision step does not exist yet when the model watches.

### Internal service interfaces (server only, used by the event engine)
- `readPdf(buffer, { runPk?, caseId?, purpose })` → `{ text, fields: { transferRefs, accounts, amounts, dates }, via: "pdf_text_layer" | "tesseract" | "llm", confidence, pages, language, costUsd, cached }` (order: cache → text layer → Tesseract → Gemini; see README) (`server/src/services/pdfText.js`)
- `findRules({ bankId, action?, topic?, runPk? })` → `[RuleCard & { effective, docType, appliesToAll }]` in precedence order (`server/src/services/bankRules.js`)
- `applyRuleChange(runPk, ruleChangeEvent)` → `{ documentId, withdrawn, freezesUnderReview }` (`bankRules.js`)
- `generateJson({ tier, system, parts, schema, jsonSchema, stage, runPk?, caseId? })` → `{ data, usage: { tokensIn, tokensOut, usd, model, latencyMs } }` (data zod-validated, cost logged; `server/src/services/llm.js`)
- **Case pipeline interface** (`server/src/services/pipeline/types.js`, plan `docs/plans/M-case-pipeline.md`): Part A `buildCaseFile(caseId)` → `CaseFile`; Part B `decide(CaseFile)` → `Plan`, `executePlan(CaseFile, Plan)`, `answerMessage(event, ctx, reading)`, `renderTemplate(outcome, language, values)`. Handlers registered in `pipeline/index.js` when `PIPELINE=on`.
- `CaseFile.corrections[]` (additive): `{ id, reason, kind, matchedOn, effect?, documentId?, bankId?, conflict? }`. `Plan` (additive): `corrections?` (the same items, applied by `executePlan`) and `urgent?: true`.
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

### Follow stolen money: `services/investigation.js`
`investigate({ runPk, runId, caseId, callerAccounts, reported, assess })` → the answer of `POST /analyze` (below), plus `notFound` (ids the city doesn't know) and `complete` (`false`: the trail is longer than we followed).
- It does every look-up and adds our own freezes as `holds`. The caller of this function does nothing else.
- If `suggestions` lists more payments that fit the caller's story, call it again with them added to `reported`.
- Theft: `reported: ['TX-...']`. Release request: `assess: ['TX-...']`, the frozen payment. No transfer known: leave both out and read `suggestions`.
- Throws `HttpError` 503 `ML_UNAVAILABLE` when the ML service doesn't answer twice. The failure is recorded (`ml_error`).

### The same, as a case file: `services/investigationFacts.js`
`investigateCase({ runPk, runId, caseId, callerAccounts, reported, claimed, assess })` → `{ stolenTransfers, stolenTotal, holders, cashedOut, hops, releaseFacts, suggestions, notFound, complete, methodVersion }`
- **For Part A:** `traceCase` can save this as `cases.investigation` as it is. `holders`, `stolenTransfers`, `stolenTotal` and `cashedOut` have the `CaseFile` shape. `hops` is what the portal's money trail reads.
- `claimed`: the amounts from the caller's message. Payments the caller didn't name are added only if the total then fits a claimed amount (within 5%).
- `holders[].risk` has every fact of the plan, plus `involvement`, `signsOfInvolvement`, `signsOfInnocence`, `unsureAbout`, `regularIncome` and `shop`. It goes to the judge as it is.
- Honest shops where the thief only spent money are not in `holders`, so they can't be frozen. Wallets come first.
- `releaseFacts`: `{ traceRef, accountId, facts }` for `releaseTarget`, when `assess` names the frozen payment.
- **For Part B (please confirm):** `riskyHolder` counts account age, SIM change, new payers and money that left fast. At the first message most thieves' accounts in `D1` to `D12` show none of these. `risk.involvement === 'likely'` could count as well.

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
| POST | `/analyze` | see below | see below | ML |

### POST /analyze: trace stolen money and weigh the evidence
Plain calculation: no LLM, no cost, nothing stored. Call it again whenever there is new data. It **never decides to freeze**. It gives the judge facts.

Request (send the city's own JSON as it is, extra fields are ignored):
```json
{ "reported": ["TX-7043816"],
  "callerAccounts": ["BC-1029"],
  "accounts": [{ "account": { "...": "getAccount" }, "transfers": [ "...getAccountTransfers" ] }],
  "transfers": [ "...getTransfer" ],
  "holds": [{ "accountId": "NB-4471", "amount": 50000, "freezeId": "FZ-1", "sameTheft": true }],
  "assess": ["TX-2464947"],
  "now": "2027-01-01T23:10:00+06:00" }
```
- `reported`: the stolen transfers. Empty if the caller doesn't know: then only `suggestions` is filled.
- `callerAccounts`: the victim's own accounts, from the login.
- `holds`: freezes we asked for that still count, including pending and unanswered ones. `sameTheft: false` for another case.
- `assess`: payments to judge without a theft report, such as the frozen payment in a release request.
- `now`: city time.

**Loop:** call it with the reported transfers and the caller's account → look up everything in `needAccounts` and `needTransfers` → call again → stop when both are empty (usually 2 to 4 calls).

Response `200`:
```json
{ "methodVersion": "1.1",
  "theft": { "amount": 85000, "cashedOut": 0, "stillTraceable": 85000 },
  "needAccounts": ["NB-4471"], "needTransfers": [],
  "accounts": [{ "accountId": "NB-4471", "bankId": "NEON", "received": 50000, "stolenLeft": 50000,
    "freezeLimit": 50000, "traceRange": { "low": 46017, "high": 50000 }, "traceSure": true,
    "involvement": "likely | unclear | unlikely", "shop": "yes | uncertain | no", "maybeHonest": true,
    "trailEnds": "HELD | MOVED_ON | SHOP | NEEDS_LOOKUP",
    "connected": true, "facts": { "accountAgeDays", "simChangedHoursAgo", "newPayers", "movedOutWithinMinutes", "dealtBefore", "memos", "regularIncome": [{ "amount", "payer", "months", "memo" }] },
    "factorsFor": [{ "code": "NEW_SENDER", "text": "...", "evidenceIds": ["TX-6048556"] }],
    "factorsAgainst": [], "unsureAbout": ["..."], "evidenceIds": ["TX-6048556"] }],
  "assessed": [{ "ref", "accountId", "facts", "involvement", "factorsFor", "factorsAgainst", "unsureAbout" }],
  "suggestions": [{ "ref", "accountId", "to", "amount", "at", "text" }],
  "moneyMap": { "nodes": [{ "id", "bankId", "stolenLeft" }], "edges": [{ "ref", "from", "to", "amount", "stolenAmount", "at" }] },
  "problems": [{ "code": "NOT_CALLERS_ACCOUNT", "ref", "text" }] }
```
- `factorsFor` means reasons to freeze. `factorsAgainst` means reasons not to. Together with `unsureAbout` and `evidenceIds` they fit `recordDecision`.
- Codes in `factorsFor`: `NEW_SENDER`, `UNUSUAL_AMOUNT` or the stronger `VERY_UNUSUAL_AMOUNT`, `SIM_CHANGED`, `PASSED_ON`, `SEVERAL_NEW_SENDERS`, `SPLIT_UP`. In `factorsAgainst`: `KNOWN_SENDER`, `REGULAR_PAYMENT`, `STEADY_SHOP`. More may be added, so show `text` and don't fail on a new code.
- `methodVersion`: save it with the decision, so it can be explained later.
- `needAccounts` has the biggest amounts first. If a theft was split into many small parts it can be long, so look them up in that order.
- `freezeLimit` is the most we may ask for, **not** advice to freeze. Bank limits and required proof are checked by the gate.
- `maybeHonest: true`: nothing seen so far rules out an honest owner whom the thief paid, for example for a used phone. `unsureAbout` says so in words. It is **not** a reason to wait: see the rules below.
- `suggestions`: unusual payments from the caller's account that were not reported.
- `problems`: `TRANSFER_UNKNOWN` (not in the data sent), `NOT_CALLERS_ACCOUNT`.

Errors: `400 VALIDATION`.

### POST /match-case: does a message belong to a case we already have? (F8)
Send every open case of the **same run**. Nothing is stored.
```json
{ "message": { "callerId": "C-7", "kind": "THEFT", "victimName": "নাসিমা সুলতানা", "victimBank": "BCB",
               "victimAccounts": [], "transfers": [], "amounts": [47000], "receivers": [] },
  "cases": [{ "caseId": "uuid", "kind": "THEFT", "callerIds": ["C-1"], "victimName": "Nasima Sultana", "victimBank": "BCB",
              "victimAccounts": ["BC-1"], "transfers": ["TX-1"], "amounts": [47000], "receivers": ["NB-9"] }] }
```
- `victim...` is the person whose money it is. If the caller writes for someone else, give that person's name and bank, and leave `victimAccounts` empty: the caller's own accounts would say "another victim".
- `kind`: as in `cases.kind`. Names may be in Bangla or Latin letters. `receivers`: accounts that the stolen money reached. Leave out what isn't known.

Response: `{ "methodVersion", "decision": "same | maybe | new", "bestCaseId": "uuid" | null, "matches": [{ "caseId", "decision", "bits", "signs": [{ "code", "text", "bits" }] }] }`
- `same`: add the message to `bestCaseId`. `new`: open a case. `maybe`: let the LLM choose from `matches`, or open a new case. Joining can't be undone.
- Belonging to a case gives **no right to hear about it**. Tell a caller who doesn't own the account only what `CN-02` allows.

### POST /similar-corrections: which officer corrections are about a case like this one? (O3)
Request: `{ "current": Fingerprint, "corrections": [{ "id", "fingerprint": Fingerprint }] }`
`Fingerprint`: `{ "decision": "FREEZE", "caseKind": "THEFT", "bankId", "amount", "facts" }`, with `facts` = `holders[].risk`, or `releaseTarget.facts` for a release.
Response: `{ "methodVersion", "matches": [{ "id", "similarity": 0.84, "matchedOn": ["a steady shop", "a similar amount"] }] }`: at most 2, best first.
- Same decision and case kind only. Two cases are alike only if something that stands out is present in **both**. When nothing stands out, no correction is returned.
- **Server side, for Part B:** `services/correctionMatch.js` has `similarCorrections(caseFile, decision)`, with the result of `findSimilarCorrections`, so `pipeline/corrections.js` can simply call it. It also has `fingerprintOf(caseFile, decision, accountId)` to save in `corrections.fingerprint`.
- The officer's reason is never sent to the ML service. The pipeline passes `{ bankId, ids }`, so only corrections of the deciding bank are compared, and uses the answer as a bonus to its own field matching (`pipeline/corrections.js`).

### POST /link-cases: cases with different victims and the same criminal account (O1)
Request: `{ "cases": [{ "caseId", "victimAccounts": [], "accounts": [{ "accountId", "involvement", "shop", "isAgent": false }] }] }`, with `accounts` from `/analyze`.
Response: `{ "links": [{ "caseA", "caseB", "accountId", "reason" }] }`, which fits `case_links`. Honest shops, agents and victims' own accounts never link cases.

**How the decision step should use `/analyze`** (proposed by ML, for the owner of F11 and F12 to confirm)
1. Never freeze more than `freezeLimit`, and never the whole account because of `involvement`.
2. With `maybeHonest`, still act if the evidence and the bank's rule allow it, because waiting can lose the money (`CN-02`). Record the doubt: pass `unsureAbout` to `recordDecision`.
3. With `maybeHonest` at Neon, prefer the temporary freeze. It ends by itself unless we confirm it, so call `/analyze` again before confirming. The other banks' current documents don't offer one.
4. Call `/analyze` again on `TRANSFER_SEEN`, on a new message in the case, and before `CONFIRM_FREEZE`. Watch accounts that are `HELD`.
5. If the owner of a frozen account writes in, ask for `SOURCE_OF_MONEY`, send the frozen payment in `assess`, and compare the two. Release only with the proof that bank asks for. We can't ask people who haven't written to us.

<!-- Template for new endpoints:
### POST /api/<feature>
Request:  { ... }
Response: 200 { ... }
Errors:   400 invalid input, 503 mlserver unavailable
-->
