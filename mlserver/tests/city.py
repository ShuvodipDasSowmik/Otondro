"""A tiny made-up city. No account, amount or story from the practice problems."""
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
NIGHT = datetime(2027, 3, 5, 21, 0, tzinfo=timezone(timedelta(hours=6)))


def at(minute: int) -> datetime:
    return NIGHT + timedelta(minutes=minute)


class City:
    def __init__(self):
        self.accounts, self.moves, self._n = {}, [], 0

    def open(self, account_id, own=1000, type="PERSONAL", history=(), sender="BC-9001", limited=False, **extra):
        """history: incoming amounts of earlier months, the newest last."""
        self.accounts[account_id] = {"own": own, "type": type, "limited": limited, **extra}
        for age, amount in enumerate(reversed(history), start=1):
            self.move(sender, account_id, amount, -age * 30 * 24 * 60)
        return account_id

    def move(self, source, target, amount, minute, ref=None):
        self._n += 1
        ref = ref or f"TX-{self._n}"
        self.moves.append({"ref": ref, "at": at(minute).isoformat(), "amount": amount,
                           "from_account": source, "to_account": target})
        return ref

    def data(self, account_id):
        info, transfers = self.accounts[account_id], []
        for m in sorted(self.moves, key=lambda m: m["at"], reverse=True):
            if account_id not in (m["from_account"], m["to_account"]):
                continue
            out = m["from_account"] == account_id
            other = m["to_account"] if out else m["from_account"]
            row = {"ref": m["ref"], "at": m["at"], "dir": "OUT" if out else "IN", "amount": m["amount"],
                   "other_bank": "CASH" if other == "CASH" else "BCB"}
            row |= {"dealt_before": False} if info["limited"] else {"other": other, "memo": ""}
            if not info["limited"] or m["at"] >= NIGHT.isoformat():
                transfers.append(row)
        tonight = sum(t["amount"] if t["dir"] == "IN" else -t["amount"]
                      for t in transfers if t["at"] >= NIGHT.isoformat())
        months = [{"month": f"2026-{m:02}", "in": info.get("month_in", 10000), "out": 9000,
                   "count": info.get("month_count", 3)} for m in (9, 10, 11, 12)]
        account = {"account_id": account_id, "type": info["type"], "monthly": months,
                   "view": "LIMITED" if info["limited"] else "FULL", "phone": "01XXX-555555",
                   "own_freezes": info.get("freezes", []) if info["limited"] else []}
        if not info["limited"]:
            account |= {"balance": info["own"] + tonight, "freezes": info.get("freezes", []),
                        "sim_changed": info.get("sim_changed"), "opened": info.get("opened")}
        return {"account": account, "transfers": transfers}

    def call(self, reported=(), look_up=None, minute=600, expect=200, **extra):
        ids = self.accounts if look_up is None else look_up
        response = client.post("/analyze", json={
            "reported": list(reported), "callerAccounts": ["BC-1"], "accounts": [self.data(a) for a in ids],
            "now": at(minute).isoformat(), **extra})
        assert response.status_code == expect, response.text
        return response.json()


def account(result, account_id):
    return next(a for a in result["accounts"] if a["accountId"] == account_id)


def codes(factors):
    return {f["code"] for f in factors}
