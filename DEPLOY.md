# Deploying Golden Hour

One Docker image, one container, one public port. Express serves the client, `/api/*`, `/events` and `/health`;
the Python mlserver runs in the same container on `127.0.0.1:8000`. If either process dies, the container exits
(`scripts/start.sh`) and Render restarts it.

## Build and run locally

```sh
docker build -t golden-hour .
docker run --rm --name golden-hour --env-file .env -e NODE_ENV=production \
  -e CITY_URL=http://host.docker.internal:12027 -p 4000:4000 golden-hour
```

Open http://localhost:4000. Stop with `docker stop golden-hour`.

- `--env-file` takes values literally (no quotes). `localhost` inside the container is the container itself, hence `host.docker.internal` for the Test Runner.
- **Run only one backend per city URL + key.** Stop `npm run dev` (or use another `CITY_KEY`) while the container or Render is handling events, or they compete for the same events in the shared database.

## Database migrations (manual)

Never run automatically on start. Tell the team, then from a laptop whose root `.env` has the production `DATABASE_URL`:

```sh
cd server && npm ci && npm run migrate
```

Admin account (once, same laptop, with `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` set): `npm run seed:admin`.

## Render setup

1. Push the code to GitHub.
2. Render dashboard: **New > Web Service**, connect the repo, pick the branch.
3. Language **Docker**, Dockerfile path `./Dockerfile`, Docker context `.`. No build or start command.
4. Instance type: Free (512 MB).
5. Environment: add the variables below.
6. Advanced > **Health Check Path**: `/health`.
7. Create. Afterwards check `https://<service>.onrender.com/health` returns `{"status":"ok"}`.

The event API URL to register with the city is `https://<service>.onrender.com/events`.

(`render.yaml` does the same as a Blueprint: **New > Blueprint**.)

### Environment variables

| Name | Secret | Value |
|---|---|---|
| `DATABASE_URL` | yes | Neon **pooled** connection string, `sslmode=require` |
| `ACCESS_TOKEN_SECRET` | yes | long random string (min 16 chars) |
| `REFRESH_TOKEN_SECRET` | yes | another long random string |
| `GEMINI_API_KEY` | yes | AI Studio key |
| `GEMINI_API_KEY_BACKUP` | yes | optional second key |
| `GEMINI_MODEL_LIGHT` | no | `gemini-flash-lite-latest` |
| `GEMINI_MODEL_MEDIUM` | no | `gemini-flash-latest` |
| `GEMINI_MODEL_HEAVY` | no | `gemini-pro-latest` |
| `CITY_URL` | no | required, the server will not start without a valid URL |
| `CITY_KEY` | yes | key for that city; empty means `/events` rejects everything |
| `CITY_SOURCE` | no | `test_runner` or `evaluator` |
| `PIPELINE` | no | `on` = the AI handles cases; `off` (default) = events are only recorded |
| `OCR_LOCAL` | no | optional, default `on` |
| `OCR_SCALE` | no | optional, default `2` |
| `OCR_MIN_CONFIDENCE` | no | optional, default `0.8` |

Do not set `PORT` (Render injects it). `NODE_ENV=production` and `ML_SERVER_URL=http://127.0.0.1:8000` are already in the image.
Not needed on Render: `ADMIN_*` (seed script only), `*_OFFICER_*` (submission form only), `GEMINI_EMBEDDING_MODEL`.

## Switching to the Evaluator

1. In Render > Environment set `CITY_URL`, `CITY_KEY` (from the organisers' email) and `CITY_SOURCE=evaluator`, then **Save, rebuild and deploy** (or redeploy).
2. Sign in as admin, open **Settings** and press **Test connection**.
3. Give the Evaluator the event URL `https://<service>.onrender.com/events`.

## Stop, restart, redeploy (for the submission form)

- **Stop:** service > Settings > **Suspend Web Service**.
- **Start again:** **Resume Web Service**.
- **Restart:** Manual Deploy > **Restart service**.
- **Redeploy:** push to the deployed branch (auto-deploy), or Manual Deploy > **Deploy latest commit**.

Events are stored in the database, so a restart loses nothing; the server fetches missed events when it starts.

## Keep-alive

The free tier sleeps after about 15 minutes idle. Set an external cron (for example cron-job.org) to
`GET https://<service>.onrender.com/health` every 10 minutes.

## Memory

Measured in the container with a 512 MB limit: about 70 MB idle, about 280 MB peak while reading a one-page scan.
If Render reports out-of-memory restarts, set `OCR_LOCAL=off` (scans then go to Gemini).
