"""Finds payments that left the caller's account and look like theft, but were not reported."""
from datetime import timedelta

from app import settings
from app.models.payments import taka
from app.models.unusual import how_unusual
from app.records import CASH, Records
from app.schemas import AccountData, Suggestion


def _unusual_payments(data: AccountData, start, end, skip: set[str]) -> list[Suggestion]:
    found = []
    for t in data.transfers:
        if t.dir != "OUT" or t.other_bank == CASH or t.ref in skip or not start <= t.at <= end:
            continue
        before = [e for e in data.transfers if e.at < t.at and e.ref not in skip]
        new = not t.dealt_before if t.dealt_before is not None else all(e.other != t.other for e in before)
        if new and how_unusual(t.amount, [e.amount for e in before if e.dir == "OUT"]):
            found.append(Suggestion(
                ref=t.ref, account_id=data.account.account_id, to=t.other, amount=t.amount, at=t.at,
                text=f"{taka(t.amount)} went to an account the caller never paid before, and it is unusually large."))
    return found


def suggest(records: Records, caller_accounts: list[str], reported: set[str]) -> list[Suggestion]:
    times = [t.at for ref in reported if (t := records.find(ref))]
    if times:
        margin = timedelta(minutes=settings.SUGGEST_MINUTES)
        start, end = min(times) - margin, min(max(times) + margin, records.now)
    else:
        start, end = records.now - timedelta(minutes=settings.SUGGEST_WITHOUT_REPORT_MINUTES), records.now
    own = [records.accounts[a] for a in caller_accounts if a in records.accounts]
    return sorted((s for data in own for s in _unusual_payments(data, start, end, reported)), key=lambda s: s.at)
