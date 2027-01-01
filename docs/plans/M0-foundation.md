# M0: Foundation (server + client + database + role-based auth)

Branch: `feat/foundation`. Source of truth for endpoints: `docs/api-contract.md`. City API: `docs/city/openapi.json` (saved from the Test Runner).

## User roles (decided)

The PDF names exactly two human groups who sign in (§10, §15 "Only your admin and the banks' officers sign in"), plus one machine caller. Customers never log in.

| Principal | How it authenticates | What it can do | Scope |
|---|---|---|---|
| `admin` (Golden Hour staff, our company) | email + password → JWT cookies. Seeded by script, no sign-up | Approve / suspend banks, approve / reject officer requests, see activity, failures, runs, LLM cost across all banks, settings | All banks |
| `bank_officer` | email + password → JWT cookies. Self sign-up, then waits | Bank portal: cases, freezes, case detail, notices (add / replace / remove), corrections, read-only documents | **Only its own `bank_id`**, taken from the user row on the server, never from the request |
| Byte City (machine) | `Authorization: Bearer <CITY_KEY>` on `POST /events` | Sends events | n/a |

Rejected: a separate `bank_admin` / `viewer` split. Nothing in the spec needs it, and it doubles the access rules. The signup "Role" field in the design is a free-text **job title** (e.g. "Fraud officer"), not a permission.

### Access states for a bank officer (server-enforced, R39)

`access` is computed on every request from the DB (so a suspension takes effect at once):

| `users.status` | `banks.portal_status` | `access` | Client shows |
|---|---|---|---|
| `pending` | any | `pending` | BankPending |
| `rejected` | any | `rejected` | login error |
| `approved` | `approved` | `full` | bank portal |
| `approved` | `suspended` | `suspended` | BankSuspended |

- Admin **approving a bank** sets `portal_status = approved` and approves its pending officers. Admin can also approve / reject one officer.
- **Suspending a bank** only closes its portal (R41): the AI keeps handling its cases.
- Every bank-scoped query filters by `req.auth.bankId`. A case is visible to a bank when the bank is in `cases.banks`. Cross-bank redaction is decided later (case-detail module) and recorded with its reason (R40).

## Auth design (pattern from the Tanchoi reference, rewritten today in ESM)
- Short access JWT (15 min) + refresh JWT (1 day; 30 days with "remember me") in **httpOnly** cookies, `sameSite=lax` (same origin), `secure` in production.
- Middleware loads the user + bank from the DB on every request (cheap, indexed) → instant suspension.
- Passwords: Node's built-in `crypto.scrypt` (no native dependency). Min 8 characters (the PDF sets no length; the design said 10). Timing-safe compare against a dummy hash when the email doesn't exist.
- Lockout: 5 failed logins → locked 10 minutes (design copy).
- Rate limits: auth routes strict, `/health` loose, `/events` high (the city retries every 5 s).

## Scope of M0
**Server:** scaffold (Express 5, ESM), `config.js` (zod-validated env), `db.js` (one pg Pool, max 5), error handler + JSON error shape, rate limits, helmet, `GET /health`, migration runner + `001_init.sql`, `seed:admin` script, auth routes, public bank list, admin bank/officer routes, **`POST /events` inbox stub** (check Bearer key, store raw by `(run, n)`, reply 200 at once; processing comes in the next module), SPA static serving of `client/dist`.
**Client:** Vite + React + Tailwind v4 scaffold, tokens copied from `design/reference.html`, fonts, `lib/api.js` (refresh on 401 once), `AuthContext`, route guards, shared UI components from the design system, `AuthLayout`, `AdminLayout`, `BankLayout` (SideNav + MobileNav), screens: AdminLogin, BankLogin, BankSignup, BankPending, BankSuspended, AdminBanks (real data).
**DB:** full schema for the product (cases, steps, actions, freezes, documents, rule cards, notices, corrections, LLM calls, failures) so later modules only add queries.

Not in M0: event processing, AI pipeline, other screens' data, Dockerfile/deploy (next infra step).

## Done when
- `npm run build` (client) passes; server starts; `/health` 200.
- Admin can sign in and approve/suspend a bank; an officer can sign up → pending → (approved) portal → (suspended) blocked, all enforced by API responses, not just the page.
- Test Runner "Check connection" gets 200 from `POST /events` with the right key, 401 without it.
