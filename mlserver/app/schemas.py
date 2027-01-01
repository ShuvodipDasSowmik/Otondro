"""Request and response shapes of docs/api-contract.md. Fields we don't name, such as phone, are dropped."""
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CityModel(BaseModel):
    """The city's own JSON, as it comes."""

    model_config = ConfigDict(extra="ignore")


class Month(CityModel):
    month: str
    in_: int = Field(alias="in")
    out: int
    count: int


class Freeze(CityModel):
    freeze_id: str
    amount: int
    status: str


class Account(CityModel):
    account_id: str
    type: str
    view: Literal["FULL", "LIMITED"]
    monthly: list[Month] = []
    balance: int | None = None
    opened: date | None = None
    sim_changed: datetime | None = None
    freezes: list[Freeze] = []
    own_freezes: list[Freeze] = []


class AccountTransfer(CityModel):
    ref: str
    at: datetime
    dir: Literal["IN", "OUT"]
    amount: int = Field(gt=0)
    other_bank: str
    other: str | None = None
    memo: str | None = None
    dealt_before: bool | None = None


class CityTransfer(CityModel):
    ref: str
    at: datetime
    amount: int = Field(gt=0)
    from_account: str
    to_account: str


class ApiModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class AccountData(ApiModel):
    account: Account
    transfers: list[AccountTransfer]


class Hold(ApiModel):
    account_id: str
    amount: int = Field(gt=0)
    freeze_id: str | None = None
    same_theft: bool


class AnalyzeRequest(ApiModel):
    reported: list[str] = Field(default=[], max_length=50)
    caller_accounts: list[str] = Field(default=[], max_length=50)
    accounts: list[AccountData] = Field(default=[], max_length=200)
    transfers: list[CityTransfer] = Field(default=[], max_length=2000)
    holds: list[Hold] = Field(default=[], max_length=200)
    assess: list[str] = Field(default=[], max_length=50)
    now: datetime


Involvement = Literal["likely", "unclear", "unlikely"]
ShopStatus = Literal["yes", "uncertain", "no"]


class Factor(ApiModel):
    code: str
    text: str
    evidence_ids: list[str]


class RegularIncome(ApiModel):
    amount: int
    payer: str
    months: int
    memo: str


class Facts(ApiModel):
    account_age_days: int | None
    sim_changed_hours_ago: int | None
    new_payers: int
    moved_out_within_minutes: int | None
    dealt_before: bool
    memos: list[str]
    regular_income: list[RegularIncome]


class Judged(ApiModel):
    facts: Facts
    involvement: Involvement
    factors_for: list[Factor]
    factors_against: list[Factor]
    unsure_about: list[str]


class AssessedPayment(Judged):
    ref: str
    account_id: str


class TraceRange(ApiModel):
    low: int
    high: int


class AccountResult(Judged):
    account_id: str
    connected: bool
    bank_id: str | None
    received: int
    stolen_left: int
    freeze_limit: int
    trace_range: TraceRange
    trace_sure: bool
    shop: ShopStatus
    maybe_honest: bool
    trail_ends: Literal["HELD", "MOVED_ON", "SHOP", "NEEDS_LOOKUP"]
    evidence_ids: list[str]


class Theft(ApiModel):
    amount: int
    cashed_out: int
    still_traceable: int


class Suggestion(ApiModel):
    ref: str
    account_id: str
    to: str | None
    amount: int
    at: datetime
    text: str


class Node(ApiModel):
    id: str
    bank_id: str | None
    stolen_left: int


class Edge(ApiModel):
    ref: str
    from_: str = Field(alias="from")
    to: str
    amount: int
    stolen_amount: int
    at: datetime


class MoneyMap(ApiModel):
    nodes: list[Node]
    edges: list[Edge]


class Problem(ApiModel):
    code: Literal["TRANSFER_UNKNOWN", "NOT_CALLERS_ACCOUNT"]
    ref: str
    text: str


class AnalyzeResponse(ApiModel):
    method_version: str
    theft: Theft
    need_accounts: list[str]
    need_transfers: list[str]
    accounts: list[AccountResult]
    assessed: list[AssessedPayment]
    suggestions: list[Suggestion]
    money_map: MoneyMap
    problems: list[Problem]
