# One image, one container, one public port: Express ($PORT) serves client/dist, /api and /events,
# and calls the Python mlserver on 127.0.0.1:8000. See DEPLOY.md.
# Debian (glibc) on purpose: @napi-rs/canvas (PDF rendering for OCR) ships prebuilt native binaries.
ARG BASE=node:24-bookworm-slim

# --- client build (no .env here: it is in .dockerignore) ---
FROM ${BASE} AS client
WORKDIR /build/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
RUN NODE_ENV=production npm run build

# --- server production dependencies ---
FROM ${BASE} AS server-deps
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# --- mlserver virtualenv (same base, so it works when copied) ---
FROM ${BASE} AS ml-deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv && rm -rf /var/lib/apt/lists/*
COPY mlserver/requirements.txt /tmp/requirements.txt
RUN python3 -m venv /opt/venv \
 && /opt/venv/bin/pip install --no-cache-dir -r /tmp/requirements.txt \
 && /opt/venv/bin/pip uninstall -y pip

# --- runtime ---
FROM ${BASE}
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*

# Defaults only; the host's environment wins. PIPELINE is not set here (the server's default is off).
# MALLOC_ARENA_MAX keeps native memory (OCR, canvas) down on a 512 MB instance.
ENV NODE_ENV=production \
    PORT=4000 \
    ML_SERVER_URL=http://127.0.0.1:8000 \
    PYTHONUNBUFFERED=1 \
    MALLOC_ARENA_MAX=2

WORKDIR /app
COPY --from=ml-deps /opt/venv /opt/venv
COPY --from=server-deps /app/server/node_modules ./server/node_modules
COPY server/package.json ./server/
COPY server/src ./server/src
COPY server/db ./server/db
COPY server/scripts ./server/scripts
COPY mlserver/app ./mlserver/app
COPY --from=client /build/client/dist ./client/dist
COPY scripts/start.sh ./start.sh
# Windows checkouts may give the script CRLF line endings.
RUN sed -i 's/\r$//' start.sh

USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["bash", "/app/start.sh"]
