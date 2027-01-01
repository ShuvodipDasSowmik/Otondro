"""Follows stolen money through mixed accounts.

Every transfer is handled once, in time order, across all accounts. Following one account after another
would count the same money twice where split money meets again.
"""
from collections import defaultdict, deque
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from itertools import groupby
from typing import Literal

from app.records import Transfer

# No record shows which Taka is stolen once money mixes, so each rule is a choice:
#   stolen_first  stolen money leaves first, except in everyday payments (our main rule): to honest shops, or very small
#   fifo          the money that came first leaves first
#   proportional  every payment carries the same share of stolen money as the account
Rule = Literal["stolen_first", "fifo", "proportional"]
RULES: tuple[Rule, ...] = ("stolen_first", "fifo", "proportional")

Lot = tuple[float, bool]  # amount, is it stolen
DUST = 1e-6


@dataclass
class Trace:
    left: dict[str, float] = field(default_factory=dict)  # stolen money still in each account
    balance: dict[str, float] = field(default_factory=dict)  # all money in each account
    carried: dict[str, float] = field(default_factory=dict)  # stolen money in each transfer


def in_time_order(transfers: Iterable[Transfer]) -> list[Transfer]:
    """The city's times are whole minutes. Within one, money arrives in an account before it leaves."""
    ordered: list[Transfer] = []
    for _, same_minute in groupby(sorted(transfers, key=lambda t: t.at), key=lambda t: t.at):
        waiting = list(same_minute)
        while waiting:
            targets = {t.target for t in waiting}
            # Money going round in a circle has no first transfer, so take any.
            first = next((t for t in waiting if t.source not in targets), waiting[0])
            waiting.remove(first)
            ordered.append(first)
    return ordered


def _stolen(lots: Iterable[Lot]) -> float:
    return sum(amount for amount, stolen in lots if stolen)


def _total(lots: Iterable[Lot]) -> float:
    return sum(amount for amount, _ in lots)


def _take(lots: deque[Lot], amount: float) -> list[Lot]:
    """Takes `amount` from the front. Money we can't see (a hidden balance) counts as the account's own."""
    taken: list[Lot] = []
    while amount > DUST and lots:
        available, stolen = lots.popleft()
        used = min(amount, available)
        taken.append((used, stolen))
        amount -= used
        if available - used > DUST:
            lots.appendleft((available - used, stolen))
    if amount > DUST:
        taken.append((amount, False))
    return taken


def _take_share(lots: deque[Lot], amount: float) -> list[Lot]:
    total, stolen = _total(lots), _stolen(lots)
    stolen_part = min(stolen, amount * stolen / total) if total else 0
    own_left = max(0, total - stolen - (amount - stolen_part))
    lots.clear()
    lots.extend([(own_left, False), (stolen - stolen_part, True)])
    return [(amount - stolen_part, False), (stolen_part, True)]


def _keep_frozen(source: deque[Lot], moved: list[Lot], may_leave: float) -> list[Lot]:
    """Frozen stolen money can't leave, so anything above `may_leave` was the account's own money after all."""
    stolen, total = _stolen(moved), _total(moved)
    too_much = stolen - may_leave
    if too_much <= DUST:
        return moved
    own, still_stolen = _total(source) - _stolen(source), _stolen(source) + too_much
    source.clear()
    source.extend([(max(0, own - too_much), False), (still_stolen, True)])
    return [(stolen - too_much, True), (total - stolen + too_much, False)]


def trace(
    ordered: list[Transfer],
    opening: Callable[[str], float],
    reported: set[str],
    rule: Rule,
    is_everyday_payment: Callable[[Transfer], bool],
    may_leave: dict[str, float] | None = None,
) -> Trace:
    """`may_leave`: for accounts where stolen money is frozen, how much stolen money can have left at most."""
    may_leave = dict(may_leave or {})
    accounts: dict[str, deque[Lot]] = {}
    carried: dict[str, float] = defaultdict(float)

    def lots_of(account_id: str) -> deque[Lot]:
        if account_id not in accounts:
            accounts[account_id] = deque([(opening(account_id), False)])
        return accounts[account_id]

    for t in ordered:
        source, target = lots_of(t.source), lots_of(t.target)
        if t.ref in reported:
            _take(source, t.amount)
            moved: list[Lot] = [(t.amount, True)]
        elif rule == "proportional":
            moved = _take_share(source, t.amount)
        else:
            if rule == "stolen_first":
                own_first = is_everyday_payment(t)
                in_order = sorted(source, key=lambda lot: lot[1] == own_first)
                source.clear()
                source.extend(in_order)
            moved = _take(source, t.amount)
        if t.source in may_leave and t.ref not in reported:
            moved = _keep_frozen(source, moved, may_leave[t.source])
            may_leave[t.source] -= _stolen(moved)
        moved = [lot for lot in moved if lot[0] > DUST]
        target.extend(moved)
        carried[t.ref] = _stolen(moved)

    return Trace(
        left={a: _stolen(lots) for a, lots in accounts.items()},
        balance={a: _total(lots) for a, lots in accounts.items()},
        carried={ref: amount for ref, amount in carried.items() if amount > DUST},
    )
