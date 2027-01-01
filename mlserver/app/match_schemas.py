"""Shapes of POST /match-case and POST /link-cases (docs/api-contract.md)."""
from typing import Literal

from pydantic import Field

from app.schemas import ApiModel, Involvement, ShopStatus

Kind = Literal["THEFT", "RELEASE_REQUEST", "QUESTION", "SPAM", "UNKNOWN"]


class _Facts(ApiModel):
    kind: Kind = "UNKNOWN"
    victim_accounts: list[str] = Field(default=[], max_length=50)
    victim_name: str | None = Field(default=None, max_length=200)
    victim_bank: str | None = None
    transfers: list[str] = Field(default=[], max_length=50)
    amounts: list[int] = Field(default=[], max_length=50)
    receivers: list[str] = Field(default=[], max_length=50)


class Claims(_Facts):
    caller_id: str


class CaseFacts(_Facts):
    case_id: str
    caller_ids: list[str] = Field(default=[], max_length=50)


class MatchRequest(ApiModel):
    message: Claims
    cases: list[CaseFacts] = Field(max_length=500)


class Sign(ApiModel):
    code: str
    text: str
    bits: float


class MatchResult(ApiModel):
    case_id: str
    decision: Literal["same", "maybe", "different"]
    bits: float
    signs: list[Sign]


class MatchResponse(ApiModel):
    method_version: str
    best_case_id: str | None
    decision: Literal["same", "maybe", "new"]
    matches: list[MatchResult]


class TracedAccount(ApiModel):
    account_id: str
    involvement: Involvement
    shop: ShopStatus
    is_agent: bool = False


class TracedCase(ApiModel):
    case_id: str
    victim_accounts: list[str] = Field(default=[], max_length=50)
    accounts: list[TracedAccount] = Field(max_length=200)


class LinkRequest(ApiModel):
    cases: list[TracedCase] = Field(max_length=500)


class CaseLink(ApiModel):
    case_a: str
    case_b: str
    account_id: str
    reason: str


class LinkResponse(ApiModel):
    links: list[CaseLink]
