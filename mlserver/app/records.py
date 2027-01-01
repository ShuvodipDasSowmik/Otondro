"""Joins the city's records into one list of transfers, each with both sides."""
from dataclasses import dataclass
from datetime import datetime

from app.schemas import AccountData, AnalyzeRequest

CASH = "CASH"
HIDDEN = "?"  # a bank that isn't connected doesn't show the other account
BANKS = {"BC": "BCB", "DW": "DOEL", "NB": "NEON", "OH": "OHB", "SK": "SKY"}


@dataclass(frozen=True)
class Transfer:
    ref: str
    at: datetime
    source: str
    target: str
    amount: int


def bank_of(account_id: str) -> str | None:
    return BANKS.get(account_id.split("-")[0])


def is_hidden(account_id: str) -> bool:
    return account_id.startswith(HIDDEN)


class Records:
    def __init__(self, request: AnalyzeRequest):
        self.now = request.now
        self.accounts: dict[str, AccountData] = {a.account.account_id: a for a in request.accounts}
        self._transfers: dict[str, Transfer] = {}
        for data in request.accounts:
            for t in data.transfers:
                other = CASH if t.other_bank == CASH else t.other or f"{HIDDEN}{t.ref}"
                own = data.account.account_id
                source, target = (own, other) if t.dir == "OUT" else (other, own)
                self._add(Transfer(t.ref, t.at, source, target, t.amount))
        for t in request.transfers:
            self._add(Transfer(t.ref, t.at, t.from_account, t.to_account, t.amount))

    def _add(self, new: Transfer) -> None:
        """Two accounts may show the same transfer, and one of them may hide a side."""
        old = self._transfers.get(new.ref)
        if old:
            source = old.source if is_hidden(new.source) else new.source
            target = old.target if is_hidden(new.target) else new.target
            new = Transfer(new.ref, new.at, source, target, new.amount)
        self._transfers[new.ref] = new

    def find(self, ref: str) -> Transfer | None:
        return self._transfers.get(ref)

    def dealt_before(self, t: Transfer) -> bool:
        """Did the sender deal with this account before, as far as the sender's records show?"""
        rows = self.accounts[t.source].transfers
        shown = next((r for r in rows if r.ref == t.ref), None)
        if shown and shown.dealt_before is not None:
            return shown.dealt_before
        return any(r.at < t.at and r.other == t.target for r in rows)

    def since(self, start: datetime) -> list[Transfer]:
        return [t for t in self._transfers.values() if start <= t.at <= self.now]

    def opening_balance(self, account_id: str, start: datetime) -> int:
        """The account's own money just before `start`. Zero if the bank doesn't show a balance."""
        data = self.accounts.get(account_id)
        if data is None or data.account.balance is None:
            return 0
        change = sum(t.amount if t.dir == "IN" else -t.amount for t in data.transfers if t.at >= start)
        return max(0, data.account.balance - change)
