"""Finds earlier officer corrections of cases like this one.

Gower's similarity: a weighted average over numbers, categories and yes/no facts. Two cases that both LACK a trait
(no SIM change, no known sender) are not alike because of it: nearly every case lacks it.
"""
import re
from math import log

from app import settings
from app.correction_schemas import Fingerprint, SimilarCorrection, SimilarRequest, SimilarResponse

_MEMO_TYPES = {
    "salary": r"salary|beton|wage|বেতন",
    "tuition": r"tuition|tution|semester|school|coaching|টিউশন|পড়া",
    "rent": r"\brent|bhara|vara|basa|ভাড়া|বাসা",
    "family": r"khoroch|remittance|family|খরচ",
    "goods": r"phone|stock|supplier|sales|bazar|shop|charger|বাজার|দোকান",
}
_TEXTS = {
    "sim_changed": "SIM changed in the last 72 hours",
    "several_new_payers": "several new payers",
    "moved_fast": "money left within an hour",
    "known_sender": "the sender was known",
    "fits_regular_income": "the amount fits a regular payment",
    "new_account": "new account",
}


def memo_type(memos: list[str]) -> str | None:
    text = " ".join(memos).lower()
    return next((kind for kind, words in _MEMO_TYPES.items() if re.search(words, text)), None)


def _within(value: int | None, limit: int) -> bool:
    return value is not None and value <= limit


def _traits(case: Fingerprint) -> dict[str, str]:
    """What stands out in a case. Trait -> words for the officer."""
    f = case.facts
    yes_no = {
        "sim_changed": _within(f.sim_changed_hours_ago, settings.SIM_CHANGE_HOURS),
        "several_new_payers": (f.new_payers or 0) >= settings.CORRECTION_NEW_PAYERS,
        "moved_fast": _within(f.moved_out_within_minutes, settings.PASS_ON_MINUTES),
        "known_sender": bool(f.dealt_before),
        "fits_regular_income": any(
            abs(r.amount - case.amount) <= settings.REGULAR_TOLERANCE * case.amount for r in f.regular_income),
        "new_account": _within(f.account_age_days, settings.NEW_ACCOUNT_DAYS),
    }
    traits = {trait: _TEXTS[trait] for trait, present in yes_no.items() if present}
    if memo := memo_type(f.memos):
        traits[f"memo_{memo}"] = f"the payment note is about {memo}"
    if f.shop in ("yes", "uncertain"):
        traits[f"shop_{f.shop}"] = "a steady shop" if f.shop == "yes" else "a business, but not clearly a steady shop"
    return traits


def _closeness(a: int, b: int, span: float) -> float:
    """1 for equal amounts, 0 when one is `span` times the other. On a log scale."""
    return max(0.0, 1 - abs(log(max(a, 1) / max(b, 1))) / log(span))


def _compare(current: Fingerprint, earlier: Fingerprint) -> tuple[float, list[str]]:
    mine, theirs = _traits(current), _traits(earlier)
    shared = [trait for trait in mine if trait in theirs]
    if not shared:
        return 0.0, []  # nothing special in common, so the lesson says nothing about this case
    score = weight = 0.0
    for trait in mine.keys() | theirs.keys():
        weight += settings.TRAIT_WEIGHT
        score += settings.TRAIT_WEIGHT * (trait in shared)
    amount = _closeness(current.amount, earlier.amount, settings.AMOUNT_SPAN)
    minor = [amount]
    if current.facts.involvement and earlier.facts.involvement:
        minor.append(float(current.facts.involvement == earlier.facts.involvement))
    if current.bank_id and earlier.bank_id:
        minor.append(float(current.bank_id == earlier.bank_id))
    texts = [mine[trait] for trait in shared]
    if amount >= 0.7:
        texts.append("a similar amount")
    if current.bank_id and current.bank_id == earlier.bank_id:
        texts.append("the same bank")
    return (score + sum(minor)) / (weight + len(minor)), texts


def similar_corrections(request: SimilarRequest) -> SimilarResponse:
    current, matches = request.current, []
    for correction in request.corrections:
        earlier = correction.fingerprint
        if (earlier.decision, earlier.case_kind) != (current.decision, current.case_kind):
            continue
        similarity, texts = _compare(current, earlier)
        if similarity >= settings.SIMILAR_ENOUGH:
            matches.append(SimilarCorrection(id=correction.id, similarity=round(similarity, 2), matched_on=texts))
    matches.sort(key=lambda m: -m.similarity)
    return SimilarResponse(method_version=settings.METHOD_VERSION, matches=matches[: settings.MAX_CORRECTIONS])
