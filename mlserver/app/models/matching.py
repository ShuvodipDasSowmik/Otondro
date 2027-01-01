"""Does a new message belong to a case we already have? Adds up signs for and against, each with its weight."""
from math import log2

from app import settings
from app.match_schemas import CaseFacts, Claims, MatchRequest, MatchResponse, MatchResult, Sign
from app.models.names import same_name

FULL_NAME = 1.0
PART_OF_NAME = 0.5

_TEXTS = {
    "SAME_TRANSFER": "Both name the same transfer.",
    "SAME_VICTIM_ACCOUNT": "Both are about the same customer's account.",
    "SAME_CALLER": "The same customer wrote both.",
    "SAME_VICTIM_NAME": "Both name the same victim.",
    "SIMILAR_VICTIM_NAME": "The victims' names are partly the same.",
    "SAME_AMOUNT": "The amounts agree.",
    "SAME_BANK": "The victim uses the same bank.",
    "SAME_RECEIVER": "The money went to the same account.",
    "OTHER_TRANSFER": "They name different transfers.",
    "OTHER_VICTIM": "The victims are different people.",
    "OTHER_AMOUNT": "The amounts differ.",
    "OTHER_KIND": "They ask for different things.",
}


def _bits(code: str) -> float:
    same, different = (settings.MATCH_SIGNS | settings.CONFLICT_SIGNS)[code]
    return log2(same / different)


def _amounts_agree(a: list[int], b: list[int]) -> bool:
    return any(abs(x - y) <= settings.AMOUNT_TOLERANCE * max(x, y) for x in a for y in b)


def _victim_sign(message: Claims, case: CaseFacts) -> str | None:
    if set(message.victim_accounts) & set(case.victim_accounts):
        return "SAME_VICTIM_ACCOUNT"
    other_accounts = bool(message.victim_accounts and case.victim_accounts)
    if message.victim_name and case.victim_name:
        likeness = same_name(message.victim_name, case.victim_name)
        if likeness >= FULL_NAME and not other_accounts:
            return "SAME_VICTIM_NAME"
        # Two people can have the same name: with different accounts it says much less.
        return "SIMILAR_VICTIM_NAME" if likeness >= PART_OF_NAME else "OTHER_VICTIM"
    return "OTHER_VICTIM" if other_accounts else None


def _signs(message: Claims, case: CaseFacts) -> list[str]:
    victim = _victim_sign(message, case)
    signs = [victim]
    if message.transfers and case.transfers:
        signs.append("SAME_TRANSFER" if set(message.transfers) & set(case.transfers) else "OTHER_TRANSFER")
    # The same account implies the same bank, and mostly the same caller. Counting those too would count one fact twice.
    same_account = victim == "SAME_VICTIM_ACCOUNT"
    if message.caller_id in case.caller_ids and not same_account:
        signs.append("SAME_CALLER")
    if message.amounts and case.amounts:
        signs.append("SAME_AMOUNT" if _amounts_agree(message.amounts, case.amounts) else "OTHER_AMOUNT")
    if message.victim_bank and message.victim_bank == case.victim_bank and not same_account:
        signs.append("SAME_BANK")
    if set(message.receivers) & set(case.receivers):
        signs.append("SAME_RECEIVER")
    if {message.kind, case.kind} == {"THEFT", "RELEASE_REQUEST"}:
        signs.append("OTHER_KIND")
    return [s for s in signs if s]


def _compare(message: Claims, case: CaseFacts) -> MatchResult:
    signs = [Sign(code=code, text=_TEXTS[code], bits=round(_bits(code), 1)) for code in _signs(message, case)]
    total = round(sum(s.bits for s in signs), 1)
    # Another victim, or a theft and a release request, are two matters even when much else agrees.
    two_matters = any(s.code in ("OTHER_VICTIM", "OTHER_KIND") for s in signs)
    if total >= settings.SAME_CASE_BITS and not two_matters:
        decision = "same"
    else:
        decision = "maybe" if total >= settings.MAYBE_BITS else "different"
    return MatchResult(case_id=case.case_id, decision=decision, bits=total, signs=signs)


def match_case(request: MatchRequest) -> MatchResponse:
    matches = sorted((_compare(request.message, case) for case in request.cases), key=lambda r: -r.bits)
    same = [m for m in matches if m.decision == "same"]
    if same and not (len(same) > 1 and same[0].bits - same[1].bits < settings.TIE_BITS):
        decision, best = "same", same[0]
    elif possible := [m for m in matches if m.decision != "different"]:
        decision, best = "maybe", possible[0]
    else:
        decision, best = "new", None
    return MatchResponse(
        method_version=settings.METHOD_VERSION, decision=decision, best_case_id=best and best.case_id,
        matches=[m for m in matches if m.decision != "different"])
