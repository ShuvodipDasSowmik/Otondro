"""Shapes of POST /similar-corrections (docs/api-contract.md)."""

from pydantic import Field

from app.schemas import ApiModel, Involvement, RegularIncome, ShopStatus


class CaseFacts(ApiModel):
    """`risk` of a holder, or `facts` of a release request, as saved with the case. Unknown facts may be missing."""

    account_age_days: int | None = None
    sim_changed_hours_ago: int | None = None
    new_payers: int | None = None
    moved_out_within_minutes: int | None = None
    dealt_before: bool | None = None
    memos: list[str] = []
    regular_income: list[RegularIncome] = []
    involvement: Involvement | None = None
    shop: ShopStatus | None = None


class Fingerprint(ApiModel):
    decision: str
    case_kind: str
    bank_id: str | None = None
    amount: int = Field(gt=0)
    facts: CaseFacts


class StoredCorrection(ApiModel):
    id: str
    fingerprint: Fingerprint


class SimilarRequest(ApiModel):
    current: Fingerprint
    corrections: list[StoredCorrection] = Field(max_length=2000)


class SimilarCorrection(ApiModel):
    id: str
    similarity: float
    matched_on: list[str]


class SimilarResponse(ApiModel):
    method_version: str
    matches: list[SimilarCorrection]
