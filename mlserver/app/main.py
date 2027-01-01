"""HTTP layer only. The work is in analysis.py."""
import asyncio

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app.analysis import analyze
from app.schemas import AnalyzeRequest

app = FastAPI(title="Golden Hour ML service")

# One analysis at a time. It is pure calculation, so running several together saves no time, and a few large ones
# at once would use more memory than the server has. The others wait as plain bytes.
_one_at_a_time = asyncio.Semaphore(1)


@app.exception_handler(ValidationError)
def invalid_request(_: Request, error: ValidationError) -> JSONResponse:
    # Names the field, never its value: the data can hold customer details.
    first = error.errors(include_input=False, include_url=False, include_context=False)[0]
    place = ".".join(str(part) for part in first["loc"])
    return JSONResponse({"error": {"message": f"{place}: {first['msg']}", "code": "VALIDATION"}}, status_code=400)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


def _answer(body: bytes) -> bytes:
    return analyze(AnalyzeRequest.model_validate_json(body)).model_dump_json(by_alias=True).encode()


@app.post("/analyze")
async def analyze_route(request: Request) -> Response:
    body = await request.body()
    async with _one_at_a_time:
        # In a thread, so /health still answers at once.
        answer = await asyncio.to_thread(_answer, body)
    return Response(answer, media_type="application/json")
