# server/: Node + Express API

## Commands
- `npm install`, `npm run dev` (watch mode, port 4000), `npm start`, `npm test`

## Stack
- Node LTS, Express, ES modules (`"type": "module"`), `dotenv` (loads the root `.env` locally).
- Neon Postgres via `pg` (node-postgres) with a single shared `Pool` in `src/db.js`, using `DATABASE_URL` (pooled, SSL).
- Calls mlserver over HTTP at `process.env.ML_SERVER_URL` (default `http://127.0.0.1:8000`, same container).
- Also serves the built client: `express.static(client/dist)` plus an SPA fallback (any non-`/api` GET → `index.html`), mounted **after** the API routes.

## Structure
```
src/
  index.js          starts the server (reads PORT, binds 0.0.0.0)
  app.js            express app: middleware, route mounting, error handler (shared: keep edits small)
  routes/<feature>.js     one router per feature
  services/<feature>.js   business logic, external calls (mlserver, DB, 3rd-party APIs)
  middleware/       shared middleware (auth, validation, errors)
  config.js         reads and validates env vars in one place
  db.js             the one pg Pool + query helper
db/migrations/      numbered SQL migration files (001_init.sql, ...)
```

## Database
- This service is the only one that talks to Neon. Use parameterized queries (`$1, $2`) only.
- Put feature queries in `services/<feature>.js` rather than spreading them across route handlers.
- To change the schema, add a new migration file and never edit an applied one. Announce it before applying it to the shared DB.
- Keep the pool small (`max` ≈ 5). Neon's pooler handles the rest.

## Rules
- One router file per feature, mounted under `/api/<feature>`. Keep handlers thin and put logic in `services/`.
- Validate request bodies at the edge (e.g. `zod`) and return 400 with the standard error shape.
- Use a central error-handling middleware. Wrap async handlers so a rejected promise can't crash the process.
- Calls to mlserver: set a timeout, handle mlserver being down or still loading models (return 503 with a clear message), and never forward raw stack traces to the client. For pure pass-through endpoints a thin proxy handler is fine. Still validate input first.
- `GET /health` stays dependency-free.
- Every endpoint must match `docs/api-contract.md`. Update the contract first.
- Log concisely (method, path, status, duration). Never log secrets or full request bodies containing user data.
- Low latency is very very important. Use indexing and caching to improve performance.
- Avoid heavy tasks (LLM Vision API call) that can be done using an custom engine (TesseractOCR, OpenCV). If you want to create a custom engine, please discuss with the team first. 
- If you are creating a multi agent system or an AI agent or multi step reasoning system, please discuss with the team first, and dont use heavy models for light tasks of the steps. For example if its a routing step, use a Flash-Lite model, not Pro. Gemini tiers per step:

  | Step type | Tier | Model (prefer the alias) |
  |---|---|---|
  | Routing, intent/classification, extraction to JSON, short summaries, query rewriting, validation | Light | `gemini-flash-lite-latest` (currently `gemini-3.5-flash-lite`) |
  | Typical generation, tool calling, RAG answers, moderate multi-step work | Medium | `gemini-flash-latest` (Flash) |
  | Planning, hard multi-step reasoning, final synthesis, code or math | Heavy | `gemini-pro-latest` (currently `gemini-3.1-pro-preview`) |

  - Model IDs live in env vars (`GEMINI_MODEL_LIGHT`, `GEMINI_MODEL_MEDIUM`, `GEMINI_MODEL_HEAVY`), never hard-coded. Swapping a model must not need a code change.
  - Default to Light, and move a step up only when it measurably fails. Keep thinking/reasoning effort low or off for Light steps.
  - Use structured JSON output (response schema) for every intermediate step. Run independent steps in parallel. Cache repeated prompts and results.

- Ensure you rate limit the server routes to avoid abuse. Use a library like `express-rate-limit` or similar. Also ensure the rate limits vary based on convention, for example, `/api/health` should have a higher rate limit than `/api/generate`.

- If we are using AI APIs, ensure that we are using it safely. Always validate the input and output of the AI APIs, and it does not expose any sensitive information.

- If any work can be done by statistical Machine Learning models, we should avoid using LLMs for that. For example, if we are doing sentiment analysis, we should use a statistical model instead of an LLM. Suggest that we use a statistical model for such tasks.