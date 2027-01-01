# Project: Byte City AI Hackathon (final)

6-hour build, web app, team of 2-4. **AI must be the core of the product, not one API call added on.**
**Shipping a working demo beats perfect code.** Prefer the simplest thing that works, and keep `main` deployable at all times.

Read `PROBLEM.md`, `MODULES.md` and `docs/api-contract.md` when they exist. They override assumptions.

## Pipeline
`/read-spec` → team picks one solution → `/split-modules` → M0 (foundation) built and merged
→ for each module: `/plan-module` → user approves → build (`implementer` agent) → `/module-report` → merge

- Never write feature code before the user approves that module's plan.
- Finish one module before starting the next.
- If a decision changes scope, contracts or cost, ask. Otherwise choose the simple option and say which one you chose.

## Architecture

```
client/    React + Vite + Tailwind CSS   dev: 5173      → built to static files, served by server
server/    Node + Express (REST/JSON)    $PORT (public) → serves client, /api/*, DB, calls mlserver
mlserver/  Python ML service             127.0.0.1:8000 → internal only, custom models / inference
docs/      API contract, plans, specs
design/    Design assets, DESIGN.md (impeccable)
```

**One Docker image, one container, one public port** (root `Dockerfile`):
- The client is built at image build time, and Express serves `client/dist` plus `/api/*` on `$PORT`.
- mlserver runs in the same container on `127.0.0.1:8000`. It is never exposed publicly and is reached only by Express.
- A start script launches both processes. If either one dies, the container exits so Render restarts it.
- Request flow: `browser → Express (/api) → mlserver (localhost)`. The extra hop is a loopback call of about 1 ms, which is negligible next to inference time. It keeps validation, auth and DB access in one place and needs only one public port.
- The client calls relative `/api/...` paths: same origin in production, and the Vite dev proxy locally. CORS is not needed.
- Each folder has its own `CLAUDE.md` with service-specific rules. Read it before working there.

## Local Development
Run the three processes separately with hot reload:
- `mlserver`: `uvicorn app.main:app --reload --port 8000`
- `server`: `npm run dev` (port 4000)
- `client`: `npm run dev` (port 5173, proxies `/api` → `http://localhost:4000`)

Use `docker build` / `docker run` on the root image to test the production setup before deploying.

## Database: Neon Postgres
- The connection string is `DATABASE_URL` in the root `.env` (never committed; `.env.example` lists the names). Use Neon's **pooled** connection string (host contains `-pooler`) with `sslmode=require`.
- **Only `server/` talks to the database.** mlserver stays stateless and gets the data it needs in the request. If it truly needs DB access, agree on that first.
- Schema changes go through migration files committed to git (`server/db/migrations/`). One person applies them to the shared DB, and you announce it before running them.
- Prefer a personal **Neon branch** for experiments so the shared/demo database stays clean.
- Use parameterized queries only. Never build SQL by string concatenation.

## Team & Ownership

| Area | Owner | Notes |
|---|---|---|
| `mlserver/` | ML teammate (sole owner) | Others don't edit it. Request changes via the API contract. |
| `client/`, `server/` | Two devs, split **by feature** | Announce which feature you take before starting. |
| `docs/api-contract.md` | Shared | **Source of truth** for every endpoint between services. |

Rules:
- **Split by feature, not by layer.** One person owns a feature end to end (its route, its page, its components).
- **Contract first.** Add or change an endpoint in `docs/api-contract.md` and commit it *before* implementing. Don't break an existing contract silently. Add a new field or endpoint instead.
- Stay inside the files of your own feature. If you must touch shared files (`App.jsx`, router, `server/src/app.js`, root `Dockerfile`, start script, shared components), keep the edit minimal and commit it quickly so others can pull.

## Git Workflow

- Branch per feature: `feat/<short-name>`, `fix/<short-name>`, `ml/<short-name>`.
- Use git worktrees for parallel Claude sessions on one machine, one worktree per feature.
- Commit small, and merge to `main` every 30–60 min. Pull `main` before starting each new feature.
- Commit message format: `<area>: <what>`, e.g. `client: add upload page`, `server: proxy /predict`.
- Never force-push to `main`, and never rewrite shared history.
- Before merging: commit, merge the latest `main` into your branch, run the checks, then ask the user to approve the merge.
- Lockfile conflict: take `main`'s version and run install again. Never hand-edit a lockfile.
- Never discard a teammate's change to resolve a conflict. Show both sides and ask.

## Model Selection (custom agents in `.claude/agents/`)

| Agent | Model | Use for |
|---|---|---|
| `planner` | Opus | Architecture, API contracts, breaking a feature into tasks, plans |
| `implementer` | Sonnet | Building features from a plan or clear spec (the default workhorse) |
| `quick-fixer` | Haiku | Small, mechanical edits: copy, styling tweaks, renames, lint/type errors, boilerplate |

Escalate to Opus (or Fable) after 2 failed attempts at the same bug. Don't keep retrying on a smaller model.

## Conventions (all services)

- Config comes only from environment variables. Commit `.env.example` with every variable name and never commit `.env`.
- Express exposes `GET /health` → `200 {"status":"ok"}` and mlserver exposes its own internal `GET /health`. Both must be cheap: no DB or model calls. The keep-alive cron hits Express's `/health`.
- JSON errors use the shape `{ "error": { "message": string, "code"?: string } }` with a proper HTTP status.
- No secrets in code, logs or the client bundle.
- AI (Gemini) is called from the server only, never from the client. **Validate every AI response with Zod** before using it. On invalid output, retry once, then return a clear error.

## Keys and Services
- Never ask anyone to paste a key in chat, and never print or commit one.
- When something needs a new key, add a blank line for it to `.env.example` with a comment saying where to get it, tell the user to put the value in `.env`, then wait.
- There is one `.env`, at the repo root (Vite's `envDir` points there too).
- Anything starting with `VITE_` is public. Never put a secret there.
- If a key is missing, say so. **Never fake or mock a response to hide a missing key.**
- Check keys with `node scripts/check-env.mjs`. Add `--live` to also check that the Gemini key and model names work.
- Don't add a dependency when a few lines of code will do. Ask before adding anything heavy.

## Deployment (Render + Docker)

- Deploy as **one** Render Web Service built from the root `Dockerfile`. A multi-stage build compiles the client, then the final image holds Python, Node, the server, mlserver and `client/dist`.
- Express binds `0.0.0.0:$PORT` (Render injects `PORT`). mlserver binds `127.0.0.1:8000`, and Express reaches it through `ML_SERVER_URL` (default `http://127.0.0.1:8000`).
- Secrets such as `DATABASE_URL` are set in Render's environment settings, not baked into the image. Add `.env` to `.dockerignore`.
- Render's free tier sleeps after ~15 min idle. An external cron job pings `https://<app>.onrender.com/health` every ~10 min. One service means one ping.
- **Memory:** Node, Python and the loaded model share one instance's RAM (free tier ≈ 512 MB). Watch image size and memory use, and move to a bigger instance if the model needs it.
- Before a deploy: the image builds and runs locally, `/health` returns 200, and one real ML request works end to end.

## Safety

- Never drop or truncate databases, delete collections, or run destructive migrations without explicit human approval.
- Never delete files outside the feature you're working on. Ask before deleting anything that isn't build output.
- Never edit another owner's area (especially `mlserver/`) without asking.
