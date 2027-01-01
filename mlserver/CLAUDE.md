# mlserver/: Python ML service

Owned solely by the ML teammate. Other team members interact only through the API defined in `docs/api-contract.md`.

## Commands
- `python -m venv .venv` and activate it, then `pip install -r requirements.txt`
- `uvicorn app.main:app --reload --port 8000` (dev)
- `pytest`

## Stack
- Python 3.11+, FastAPI + Uvicorn (unless the owner chooses otherwise), Pydantic models for every request and response.
- Pin dependency versions in `requirements.txt`.

## Structure
```
app/
  main.py         FastAPI app, routes, /health
  schemas.py      Pydantic request/response models (mirror docs/api-contract.md)
  models/         model loading + inference code (one module per model)
  training/       training / experimentation scripts (not imported by the server)
artifacts/        trained weights (gitignored if large; see below)
notebooks/        exploration only, never imported by app code
```

## Rules
- **Load models once at startup** (lifespan/startup hook), never per request.
- `GET /health` must answer instantly, even while models are still loading. Add `GET /ready` if loading takes a while.
- Inference endpoints validate input with Pydantic and return clear 4xx errors for bad input.
- Keep training code separate from serving code. The Docker image ships only what inference needs.
- **Runs in the same container as Node** and shares its RAM (Render free tier ≈ 512 MB total, slow CPU, no GPU). Prefer small models, CPU builds of libraries (e.g. CPU-only torch wheels), and quantized or exported formats (ONNX, joblib). Check image size and memory before deploying.
- Large weights (>50 MB): don't commit them to git. Download them at build or start time from a URL in an env var, or use Git LFS.
- Bind to **`127.0.0.1:8000`**: internal only, reached by Express. Don't read `$PORT`, which belongs to Express.
- No database access by default. Express sends the data you need in the request.
- When you change a request or response shape, update `docs/api-contract.md` in the same commit and tell the backend devs.
