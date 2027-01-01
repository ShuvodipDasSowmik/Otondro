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

### Internal service interfaces (server only, used by the event engine)
- `readPdf(buffer, { runPk?, caseId?, purpose })` → `{ text, fields: { transferRefs, accounts, amounts, dates }, via: "pdf_text_layer" | "tesseract" | "llm", confidence, pages, language, costUsd, cached }` (order: cache → text layer → Tesseract → Gemini; see README) (`server/src/services/pdfText.js`)
- `findRules({ bankId, action?, topic?, runPk? })` → `[RuleCard & { effective, docType, appliesToAll }]` in precedence order (`server/src/services/bankRules.js`)
- `applyRuleChange(runPk, ruleChangeEvent)` → `{ documentId, withdrawn, freezesUnderReview }` (`bankRules.js`)
- `generateJson({ tier, system, parts, schema, jsonSchema, stage, runPk?, caseId? })` → `{ data, usage: { tokensIn, tokensOut, usd, model, latencyMs } }` (data zod-validated, cost logged; `server/src/services/llm.js`)
- All city calls go through `cityClient.js`, which throttles to < 10 requests/second (the city answers `SLOW_DOWN` above that).

## Byte City event API (public, not under `/api`)

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| POST | `/events` | `Authorization: Bearer <CITY_KEY>` | any city event (`run_id`, `n`, `kind`, `at`, ...) — see `docs/city/openapi.json` webhook `event` | `200 { "ok": true }` within 5 s, always after the event is stored. Duplicate `(run, n)` → still `200`. Wrong/missing key → `401` |

M0 stores the event (masked) and answers. `BANK_JOINED` is handled in M0 too: store the token, then call `POST {CITY_URL}/v1/runs/{run}/banks/{bank}/connect` with `{ "token" }` **after** replying. Other kinds stay `new` for the event-processing module.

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
