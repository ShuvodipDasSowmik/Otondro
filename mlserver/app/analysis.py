"""Puts the parts together: trace the money, judge every account it reached, and say what is still missing."""
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from functools import cache

from app import settings
from app.models.facts import account_facts
from app.models.payments import Judgement, judge_payment, taka
from app.models.suggestions import suggest
from app.models.tracing import RULES, Rule, Trace, in_time_order, trace
from app.records import CASH, Records, Transfer, bank_of, is_hidden
from app.schemas import (
    AccountResult,
    AnalyzeRequest,
    AnalyzeResponse,
    AssessedPayment,
    Edge,
    Factor,
    Hold,
    MoneyMap,
    Node,
    Problem,
    Theft,
    TraceRange,
)

HOLDING = {"STARTING", "ACTIVE", "UNDER_REVIEW"}
LOCKED = {"ACTIVE", "UNDER_REVIEW"}  # the money can't leave. While a freeze is only starting, it still can
# An honest person whom the thief paid, for example for a used phone, shows these signs too.
SIGNS_HONEST_PEOPLE_SHARE = {"NEW_SENDER", "UNUSUAL_AMOUNT", "VERY_UNUSUAL_AMOUNT", "SIM_CHANGED"}


def _worth_following(amount: float, total: int) -> bool:
    return amount >= max(1, settings.MIN_FOLLOW_SHARE * total)


@dataclass(frozen=True)
class Flow:
    """Where the stolen money went."""

    transfers: list[Transfer]  # the ones that carried stolen money, in time order
    traces: dict[Rule, Trace]
    total: int
    split: frozenset[str] = frozenset()  # small payments that together split the theft into parts
    reported: frozenset[str] = frozenset()

    @property
    def main(self) -> Trace:
        return self.traces["stolen_first"]

    def into(self, account_id: str) -> list[Transfer]:
        return [t for t in self.transfers if t.target == account_id]

    def received(self, account_id: str) -> float:
        return sum(self.main.carried[t.ref] for t in self.into(account_id))

    def worth_following(self, amount: float) -> bool:
        return _worth_following(amount, self.total)

    def always_counts(self, t: Transfer) -> bool:
        """However small: the victim named it, or it is one part of a split theft."""
        return t.ref in self.reported or t.ref in self.split

    def reaches(self, account_id: str) -> bool:
        """Did enough stolen money arrive here to look at the account?"""
        return self.worth_following(self.received(account_id)) or any(map(self.always_counts, self.into(account_id)))


def _split_payments(records: Records, transfers: list[Transfer], total: int) -> frozenset[str]:
    """Many small payments from one account to people it never paid before."""
    small = [t for t in transfers if t.target != CASH and not _worth_following(t.amount, total)
             and t.source in records.accounts and not records.dealt_before(t)]
    count = Counter(t.source for t in small)
    return frozenset(t.ref for t in small if count[t.source] >= settings.SPLIT_MIN_PAYMENTS)


def _frozen_for_this_theft(records: Records, holds: list[Hold]) -> dict[str, int]:
    """Stolen money that the bank itself shows as frozen."""
    frozen: dict[str, int] = defaultdict(int)
    ours = {h.freeze_id for h in holds if h.same_theft and h.freeze_id}
    for account_id, data in records.accounts.items():
        seen = {f.freeze_id: f for f in [*data.account.freezes, *data.account.own_freezes]}
        for freeze in seen.values():
            if freeze.freeze_id in ours and freeze.status in LOCKED:
                frozen[account_id] += freeze.amount
    return frozen


def _flow(records: Records, reported: list[Transfer], holds: list[Hold]) -> Flow:
    if not reported:
        return Flow([], {rule: Trace() for rule in RULES}, 0)
    start = min(t.at for t in reported)
    refs = {t.ref for t in reported}
    total = sum(t.amount for t in reported)
    ordered = in_time_order(records.since(start))
    split = _split_payments(records, ordered, total)

    @cache
    def is_everyday_payment(t: Transfer) -> bool:
        if t.ref in split:
            return False
        if t.target != CASH and not _worth_following(t.amount, total):
            return True
        data = records.accounts.get(t.target)
        return data is not None and judge_payment(data, t).shop == "yes"

    def opening(account_id: str) -> int:
        return records.opening_balance(account_id, start)

    frozen = _frozen_for_this_theft(records, holds)

    def follow(rule: Rule) -> Trace:
        first = trace(ordered, opening, refs, rule, is_everyday_payment)
        if not frozen:
            return first
        arrived: dict[str, float] = defaultdict(float)
        for t in ordered:
            arrived[t.target] += first.carried.get(t.ref, 0)
        may_leave = {a: max(0, arrived[a] - amount) for a, amount in frozen.items()}
        return trace(ordered, opening, refs, rule, is_everyday_payment, may_leave)

    traces = {rule: follow(rule) for rule in RULES}
    carrying = [t for t in ordered if t.ref in traces["stolen_first"].carried]
    return Flow(carrying, traces, total, split, frozenset(refs))


def _combine(judgements: list[Judgement]) -> Judgement:
    """One result for several payments: the most worrying one sets the level, and no reason is listed twice."""
    def merge(kind: str) -> list[Factor]:
        by_code: dict[str, Factor] = {}
        for factor in (f for j in judgements for f in getattr(j, kind)):
            known = by_code.setdefault(factor.code, factor.model_copy(update={"evidence_ids": []}))
            known.evidence_ids.extend(i for i in factor.evidence_ids if i not in known.evidence_ids)
        return list(by_code.values())

    levels = [j.involvement for j in judgements]
    shops = [j.shop for j in judgements]
    return Judgement(
        involvement=next(level for level in ("likely", "unclear", "unlikely") if level in levels),
        shop=next(status for status in ("uncertain", "no", "yes") if status in shops),
        factors_for=merge("factors_for"),
        factors_against=merge("factors_against"),
        unsure_about=list(dict.fromkeys(text for j in judgements for text in j.unsure_about)),
    )


def _behaviour(flow: Flow, account_id: str, judgements: list[Judgement], payments: list[Transfer]) -> list[Factor]:
    """Signs that need more than one transfer to see."""
    factors = []
    first = payments[0].at
    passed_on = [t for t in flow.transfers
                 if t.source == account_id and t.at - first <= timedelta(minutes=settings.PASS_ON_MINUTES)]
    amount = sum(flow.main.carried[t.ref] for t in passed_on)
    if amount >= settings.PASS_ON_SHARE * flow.received(account_id):
        factors.append(Factor(
            code="PASSED_ON", text=f"{taka(amount)} of the stolen money left again within an hour.",
            evidence_ids=[t.ref for t in passed_on]))
    parts = [t for t in flow.transfers if t.source == account_id and t.ref in flow.split]
    if parts:
        factors.append(Factor(
            code="SPLIT_UP", text=f"Sent {len(parts)} small payments to accounts it never paid before.",
            evidence_ids=[t.ref for t in parts]))
    senders = {p.source: p.ref for p, j in zip(payments, judgements, strict=True) if j.involvement == "likely"}
    if len(senders) >= settings.SEVERAL_SENDERS:
        factors.append(Factor(
            code="SEVERAL_NEW_SENDERS", text=f"{len(senders)} new senders paid traced money into this account.",
            evidence_ids=list(senders.values())))
    return factors


def _moved_out(flow: Flow, account_id: str) -> datetime | None:
    """When most of the stolen money had left the account again."""
    left = 0.0
    for t in flow.transfers:
        if t.source == account_id:
            left += flow.main.carried[t.ref]
            if left >= settings.PASS_ON_SHARE * flow.received(account_id):
                return t.at
    return None


def _freeze_limit(records: Records, flow: Flow, holds: list[Hold], account_id: str) -> int:
    """The most we may ask for: stolen money not yet held, and no more than the balance that is still free."""
    account = records.accounts[account_id].account
    mine = [h for h in holds if h.account_id == account_id]
    limit = int(flow.main.left.get(account_id, 0)) - sum(h.amount for h in mine if h.same_theft)
    if account.balance is not None:
        frozen = {f.freeze_id: f.amount for f in account.freezes if f.status in HOLDING}
        waiting = sum(h.amount for h in mine if h.freeze_id not in frozen)
        limit = min(limit, int(flow.main.balance[account_id]) - sum(frozen.values()) - waiting)
    return max(0, limit)


def _account_result(records: Records, flow: Flow, holds: list[Hold], account_id: str, looking: bool) -> AccountResult:
    payments = flow.into(account_id)
    judgements = [judge_payment(records.accounts[account_id], p) for p in payments]
    judged = _combine(judgements)
    left = [round(flow.traces[rule].left.get(account_id, 0)) for rule in RULES]
    sure = max(left) - min(left) <= settings.TRACE_MAX_SPREAD * flow.received(account_id)
    if not sure:
        judged.unsure_about.append(
            f"Stolen and own money are mixed: between {taka(min(left))} and {taka(max(left))} could be stolen.")
        if judged.involvement == "likely":
            judged.involvement = "unclear"
    judged.factors_for.extend(_behaviour(flow, account_id, judgements, payments))
    maybe_honest = (judged.involvement != "unlikely"
                    and {f.code for f in judged.factors_for} <= SIGNS_HONEST_PEOPLE_SHARE)
    if maybe_honest:
        judged.unsure_about.append(
            "The owner could be an honest person whom the thief paid. Nothing seen so far rules that out.")

    if looking:
        trail = "NEEDS_LOOKUP"
    elif judged.shop == "yes":
        trail = "SHOP"
    else:
        holds_a_part = left[0] > 0 and any(map(flow.always_counts, payments))
        trail = "HELD" if flow.worth_following(left[0]) or holds_a_part else "MOVED_ON"
    return AccountResult(
        account_id=account_id, bank_id=bank_of(account_id),
        connected=records.accounts[account_id].account.view == "FULL",
        facts=account_facts(records.accounts[account_id], payments, records.now, _moved_out(flow, account_id)),
        received=round(flow.received(account_id)),
        stolen_left=left[0], trace_range=TraceRange(low=min(left), high=max(left)), trace_sure=sure,
        freeze_limit=0 if judged.shop == "yes" else _freeze_limit(records, flow, holds, account_id),
        involvement=judged.involvement, shop=judged.shop, maybe_honest=maybe_honest, trail_ends=trail,
        factors_for=judged.factors_for, factors_against=judged.factors_against, unsure_about=judged.unsure_about,
        evidence_ids=[p.ref for p in payments],
    )


def _money_map(flow: Flow) -> MoneyMap:
    edges = [Edge(ref=t.ref, from_=t.source, to=t.target, amount=t.amount, at=t.at,
                  stolen_amount=round(flow.main.carried[t.ref])) for t in flow.transfers]
    ids = dict.fromkeys(i for t in flow.transfers for i in (t.source, t.target))
    return MoneyMap(edges=edges, nodes=[
        Node(id=i, bank_id=bank_of(i), stolen_left=round(flow.main.left.get(i, 0))) for i in ids])


def _assess(records: Records, refs: list[str]) -> list[AssessedPayment]:
    found = [t for ref in refs if (t := records.find(ref)) and t.target in records.accounts]
    results = []
    for t in found:
        judged = judge_payment(records.accounts[t.target], t)
        results.append(AssessedPayment(
            ref=t.ref, account_id=t.target,
            facts=account_facts(records.accounts[t.target], [t], records.now, moved_out=None),
            involvement=judged.involvement, factors_for=judged.factors_for,
            factors_against=judged.factors_against, unsure_about=judged.unsure_about))
    return results


def analyze(request: AnalyzeRequest) -> AnalyzeResponse:
    records = Records(request)
    refs = list(dict.fromkeys(request.reported))
    reported = [t for ref in refs if (t := records.find(ref))]
    flow = _flow(records, reported, request.holds)

    problems = [Problem(code="TRANSFER_UNKNOWN", ref=ref, text="This transfer is not in the records sent.")
                for ref in dict.fromkeys([*refs, *request.assess]) if records.find(ref) is None]
    problems += [Problem(code="NOT_CALLERS_ACCOUNT", ref=t.ref,
                         text="The money left an account that isn't the caller's. Don't share any details with them.")
                 for t in reported if t.source not in request.caller_accounts]

    received: dict[str, float] = defaultdict(float)
    hidden: dict[str, set[str]] = defaultdict(set)  # account -> its transfers with a hidden other side
    for t in flow.transfers:
        if is_hidden(t.target):
            if flow.worth_following(flow.main.carried[t.ref]) or flow.always_counts(t):
                hidden[t.source].add(t.ref)
        elif t.target != CASH:
            received[t.target] += flow.main.carried[t.ref]
    # The biggest amounts first, so the backend looks those up first.
    reached = sorted((a for a in received if flow.reaches(a)), key=lambda a: -received[a])
    assessed_targets = [t.target for ref in request.assess if (t := records.find(ref)) and t.target != CASH]

    return AnalyzeResponse(
        method_version=settings.METHOD_VERSION,
        theft=Theft(amount=flow.total, cashed_out=round(flow.main.left.get(CASH, 0)),
                    still_traceable=flow.total - round(flow.main.left.get(CASH, 0))),
        need_accounts=[a for a in dict.fromkeys([*reached, *assessed_targets])
                       if a not in records.accounts and not is_hidden(a)],
        need_transfers=list(dict.fromkeys([
            *(p.ref for p in problems if p.code == "TRANSFER_UNKNOWN"),
            *(ref for refs in hidden.values() for ref in refs),
        ])),
        accounts=[_account_result(records, flow, request.holds, a, looking=a in hidden)
                  for a in reached if a in records.accounts],
        assessed=_assess(records, request.assess),
        suggestions=suggest(records, request.caller_accounts, set(refs)),
        money_map=_money_map(flow),
        problems=problems,
    )
