"""HTTP layer only. The work is in analysis.py and models/."""
import asyncio
from collections.abc import Callable

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ValidationError

from app.analysis import analyze
from app.correction_schemas import SimilarRequest
from app.match_schemas import LinkRequest, MatchRequest
from app.models.links import link_cases
from app.models.matching import match_case
from app.models.similarity import similar_corrections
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


async def _answer(request: Request, shape: type[BaseModel], work: Callable[[BaseModel], BaseModel]) -> Response:
    body = await request.body()
    async with _one_at_a_time:
        # In a thread, so /health still answers at once.
        answer = await asyncio.to_thread(lambda: work(shape.model_validate_json(body)).model_dump_json(by_alias=True))
    return Response(answer, media_type="application/json")


@app.post("/analyze")
async def analyze_route(request: Request) -> Response:
    return await _answer(request, AnalyzeRequest, analyze)


@app.post("/match-case")
async def match_case_route(request: Request) -> Response:
    return await _answer(request, MatchRequest, match_case)


@app.post("/link-cases")
async def link_cases_route(request: Request) -> Response:
    return await _answer(request, LinkRequest, link_cases)


@app.post("/similar-corrections")
async def similar_corrections_route(request: Request) -> Response:
    return await _answer(request, SimilarRequest, similar_corrections)
