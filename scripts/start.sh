#!/usr/bin/env bash
# Runs mlserver (loopback only) and the Express server in one container.
# If either process dies, the other is stopped and the container exits non-zero, so Render restarts it.
set -u

stopping=0
trap 'stopping=1' TERM INT

(cd /app/mlserver && exec /opt/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000) &
ml=$!
(cd /app/server && exec node src/index.js) &
web=$!

wait -n "$ml" "$web" # returns when one of them exits, or when a stop signal arrives
status=$?

if [ "$stopping" -eq 0 ]; then
  echo "start.sh: a process exited (status $status), stopping the container" >&2
fi

# Graceful stop (the server finishes its current events); force it if that takes too long.
kill -TERM "$ml" "$web" 2>/dev/null
(sleep 15 && kill -KILL "$ml" "$web" 2>/dev/null) &
wait "$ml" "$web" 2>/dev/null

if [ "$stopping" -eq 1 ]; then exit 0; fi
if [ "$status" -eq 0 ]; then exit 1; fi
exit "$status"
