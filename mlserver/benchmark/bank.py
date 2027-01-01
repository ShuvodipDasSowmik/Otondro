"""A made-up bank with known answers: who belongs to the crew and who is honest.

The habits below are our assumptions about real customers, not measured bank data. No account, amount or story
comes from the practice problems.
"""
import math
import random
from datetime import datetime, timedelta, timezone

NIGHT = datetime(2027, 3, 5, 21, 0, tzinfo=timezone(timedelta(hours=6)))
MONTHS = 7
PREFIXES = {"BC": "BCB", "DW": "DOEL", "NB": "NEON", "OH": "OHB"}

# type, regular monthly income, other payments a month, their usual size, and how much the sizes vary
HABITS = {
    "salary": ("SALARY", (18000, 30000, 45000), 2, 900, 0.9),
    "student": ("STUDENT", (5000, 8000, 10000), 2, 700, 0.7),
    "freelancer": ("PERSONAL", (), 4, 5500, 0.9),
    "shop": ("BUSINESS", (), 25, 1300, 1.0),
    "agent": ("AGENT", (), 20, 3000, 0.7),
}


class Bank:
    def __init__(self, seed: int):
        self.rng = random.Random(seed)
        self.accounts: dict[str, dict] = {}
        self.moves: list[dict] = []
        self.crew: set[str] = set()

    def open(self, habit: str, crew: bool = False, months: int = MONTHS) -> str:
        rng = self.rng
        kind, incomes, others, size, spread = HABITS[habit]
        account_id = f"{rng.choice(list(PREFIXES))}-{100000 + len(self.accounts)}"
        self.accounts[account_id] = {"type": kind, "own": rng.randint(500, 40000)}
        if crew:
            self.crew.add(account_id)
        income = rng.choice(incomes) if incomes else 0
        regulars = [f"BC-{rng.randint(10000, 99999)}" for _ in range(8)]
        for age in range(months, 0, -1):
            if income:
                self.move(regulars[0], account_id, income, self._past(age))
            for _ in range(others):
                amount = max(10, round(math.exp(rng.gauss(math.log(size), spread))))
                payer = rng.choice(regulars) if rng.random() < 0.5 else f"BC-{rng.randint(100000, 999999)}X"
                self.move(payer, account_id, amount, self._past(age))
                self.move(account_id, rng.choice(regulars), max(10, round(amount * 0.8)), self._past(age))
        return account_id

    def _past(self, age: int) -> float:
        """A random minute in an earlier month."""
        return -(age * 30 - self.rng.randint(1, 28)) * 1440 - self.rng.randint(0, 600)

    def move(self, source: str, target: str, amount: int, minute: float) -> str:
        ref = f"TX-{len(self.moves) + 1}"
        self.moves.append({"ref": ref, "at": NIGHT + timedelta(minutes=minute), "amount": int(amount),
                           "source": source, "target": target})
        return ref

    def records(self, now: datetime) -> dict[str, dict]:
        """What the city's two account look-ups would return at `now`."""
        rows: dict[str, list] = {a: [] for a in self.accounts}
        for m in sorted((m for m in self.moves if m["at"] <= now), key=lambda m: m["at"], reverse=True):
            for own, other, direction in ((m["source"], m["target"], "OUT"), (m["target"], m["source"], "IN")):
                if own in rows:
                    rows[own].append({
                        "ref": m["ref"], "at": m["at"], "dir": direction, "amount": m["amount"], "other": other,
                        "other_bank": "CASH" if other == "CASH" else PREFIXES.get(other[:2], "BCB")})
        return {a: {"account": self._account(a, rows[a]), "transfers": rows[a]} for a in self.accounts}

    def _account(self, account_id: str, rows: list[dict]) -> dict:
        info, months = self.accounts[account_id], {}
        for t in rows:
            month = months.setdefault(t["at"].strftime("%Y-%m"), {"in": 0, "out": 0, "count": 0})
            month["in" if t["dir"] == "IN" else "out"] += t["amount"]
            month["count"] += 1
        tonight = sum(t["amount"] * (1 if t["dir"] == "IN" else -1) for t in rows if t["at"] >= NIGHT)
        return {"account_id": account_id, "type": info["type"], "view": "FULL", "balance": info["own"] + tonight,
                "monthly": [{"month": k, **v} for k, v in sorted(months.items())], "freezes": []}


# ---------- Stories. Each returns the reported transfers and the victim's account ----------
def _theft(bank: Bank) -> tuple[str, str, int]:
    victim, amount = bank.open("salary"), bank.rng.choice([15000, 30000, 60000, 120000])
    bank.accounts[victim]["own"] = 300000
    return victim, bank.open(bank.rng.choice(["salary", "student", "freelancer"]), crew=True), amount


def chain(bank: Bank):
    """The crew splits the money between its own accounts. Some of it leaves as cash later."""
    victim, first, amount = _theft(bank)
    ref = bank.move(victim, first, amount, 0)
    for i, part in enumerate((0.6, 0.4)):
        helper = bank.open(bank.rng.choice(["salary", "student", "freelancer"]), crew=True)
        bank.move(first, helper, amount * part, 3 + i)
        bank.move(helper, "CASH", amount * part, 30 + 20 * i)
    return [ref], victim


def honest_seller(bank: Bank):
    """The crew buys something from an honest private person."""
    victim, first, amount = _theft(bank)
    ref = bank.move(victim, first, amount, 0)
    bank.move(first, bank.open(bank.rng.choice(["salary", "student", "freelancer"])), amount * 0.4, 5)
    return [ref], victim


def honest_shop(bank: Bank):
    """The crew goes shopping in a steady shop."""
    victim, first, amount = _theft(bank)
    ref = bank.move(victim, first, amount, 0)
    bank.move(first, bank.open("shop"), min(amount * 0.2, bank.rng.randint(800, 6000)), 5)
    return [ref], victim


def honest_agent(bank: Bank):
    """The crew cashes out at an agent, who pays cash from his own drawer."""
    victim, first, amount = _theft(bank)
    ref = bank.move(victim, first, amount, 0)
    bank.move(first, bank.open("agent"), min(amount * 0.5, 9000), 5)
    return [ref], victim


def crew_business(bank: Bank):
    """The crew's own company, opened two months ago, receives the money."""
    victim, _, amount = _theft(bank)
    return [bank.move(victim, bank.open("shop", crew=True, months=2), amount, 0)], victim


def crew_shop_with_history(bank: Bank):
    """The crew took over a shop with years of normal trade."""
    victim, _, amount = _theft(bank)
    return [bank.move(victim, bank.open("shop", crew=True), amount, 0)], victim


def small_pieces(bank: Bank):
    """The crew splits the money into 60 parts, each under 2%."""
    victim, first, amount = _theft(bank)
    ref = bank.move(victim, first, amount, 0)
    for i in range(60):
        bank.move(first, bank.open("student", crew=True), amount / 60, 2 + i // 10)
    return [ref], victim


def false_report(bank: Bank):
    """The caller paid somebody they have often paid before, and now calls it theft."""
    victim, seller = bank.open("salary"), bank.open("freelancer")
    bank.accounts[victim]["own"] = 300000
    for age in (5, 3, 2):
        bank.move(victim, seller, bank.rng.randint(4000, 9000), -age * 43200)
    return [bank.move(victim, seller, bank.rng.randint(8000, 20000), 0)], victim


STORIES = (chain, honest_seller, honest_shop, honest_agent, crew_business, crew_shop_with_history, small_pieces,
           false_report)
