"""Plain facts about an account, for the judge's fact sheet. No opinion: that is in payments.py."""
from collections import defaultdict
from datetime import datetime, timedelta

from app import settings
from app.models.payments import is_known_sender, is_suspicious
from app.records import Transfer
from app.schemas import AccountData, Facts, RegularIncome


def _new_payers(data: AccountData, now: datetime) -> int:
    """People who never dealt with this account and sent an unusual amount in the last day. Small gifts don't count."""
    own = data.account.account_id
    recent = [Transfer(t.ref, t.at, t.other or t.ref, own, t.amount) for t in data.transfers
              if t.dir == "IN" and now - timedelta(days=1) <= t.at <= now]
    return len({p.source for p in recent if is_suspicious(data, p)})


def _regular_income(data: AccountData, before: datetime) -> list[RegularIncome]:
    """Who pays this account in several months, and how much: what a claimed salary must fit."""
    by_payer = defaultdict(list)
    for t in data.transfers:
        if t.dir == "IN" and t.other and t.at < before:
            by_payer[(t.other, t.amount)].append(t)
    regular = [
        RegularIncome(amount=amount, payer=payer, months=months, memo=rows[0].memo or "")
        for (payer, amount), rows in by_payer.items()
        if (months := len({(t.at.year, t.at.month) for t in rows})) >= settings.REGULAR_MONTHS
    ]
    return sorted(regular, key=lambda r: -r.amount)[: settings.MAX_REGULAR_INCOMES]


def account_facts(data: AccountData, payments: list[Transfer], now: datetime, moved_out: datetime | None) -> Facts:
    """`payments`: the stolen or questioned money that came in. `moved_out`: when most of it had left again."""
    account, first = data.account, min(p.at for p in payments)
    refs = {p.ref for p in payments}
    return Facts(
        account_age_days=(first.date() - account.opened).days if account.opened else None,
        sim_changed_hours_ago=int((now - account.sim_changed).total_seconds() // 3600) if account.sim_changed else None,
        new_payers=_new_payers(data, now),
        moved_out_within_minutes=int((moved_out - first).total_seconds() // 60) if moved_out else None,
        dealt_before=any(is_known_sender(data, p) for p in payments),
        memos=[t.memo[: settings.MAX_MEMO_LENGTH] for t in data.transfers if t.ref in refs and t.memo],
        regular_income=_regular_income(data, first),
    )
