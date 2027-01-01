# API Contract

Source of truth for every endpoint between services. **Update this file first, commit it, then implement.**
Additive changes are fine. For breaking changes, tell the other owners first.

Error shape (all services): `{ "error": { "message": string, "code"?: string } }`

## server (Express): public, same origin as the client (relative `/api/...`)

| Method | Path | Request | Response | Owner |
|---|---|---|---|---|
| GET | `/health` | none | `{ "status": "ok" }` | shared |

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
