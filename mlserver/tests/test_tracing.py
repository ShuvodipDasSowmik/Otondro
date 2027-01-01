import random

import pytest

from app.models.tracing import RULES, in_time_order, trace
from app.records import Transfer
from tests.city import at


def moves(*rows):
    return [Transfer(f"T{i}", at(minute), source, target, amount)
            for i, (minute, source, target, amount) in enumerate(rows, start=1)]


def left(rows, opening, rule="stolen_first", shops=()):
    result = trace(in_time_order(moves(*rows)), lambda a: opening.get(a, 0), {"T1"}, rule, lambda t: t.target in shops)
    return {a: round(v) for a, v in result.left.items() if round(v)}


def test_stolen_money_moves_on_first():
    rows = [(0, "V", "A", 900), (1, "A", "B", 600), (2, "A", "CASH", 300)]
    assert left(rows, {"V": 900, "A": 50}) == {"B": 600, "CASH": 300}


def test_shop_payment_uses_own_money_first():
    rows = [(0, "V", "A", 500), (1, "A", "SHOP", 100)]
    assert left(rows, {"V": 500, "A": 100}, shops={"SHOP"}) == {"A": 500}
    assert left(rows, {"V": 500, "A": 100}) == {"A": 400, "SHOP": 100}


def test_split_money_that_meets_again_is_counted_once():
    rows = [(0, "V", "A", 100), (1, "A", "B", 50), (1, "A", "C", 50), (2, "B", "D", 50), (2, "C", "D", 50),
            (3, "D", "E", 80)]
    assert left(rows, {"V": 100}) == {"D": 20, "E": 80}


def test_money_arrives_before_it_leaves_within_one_minute():
    rows = [(0, "V", "A", 100), (1, "B", "C", 100), (1, "A", "B", 100)]
    assert left(rows, {"V": 100}) == {"C": 100}


def test_money_in_a_circle_ends():
    rows = [(0, "V", "A", 100), (1, "A", "B", 100), (1, "B", "A", 100)]
    assert sum(left(rows, {"V": 100, "B": 100}).values()) == 100


@pytest.mark.parametrize("rule", RULES)
def test_random_cities_never_lose_or_invent_money(rule):
    rng = random.Random(7)
    for _ in range(1500):
        names = "ABCDEF"
        balance = {n: rng.choice([0, 0, rng.randint(1, 500)]) for n in names}
        opening, rows = {"V": 1000, **balance}, [(0, "V", "A", 1000)]
        balance["A"] += 1000
        for minute in range(1, rng.randint(3, 15)):
            source = rng.choice([n for n in names if balance[n] > 0])
            target = rng.choice([n for n in names if n != source] + ["CASH"])
            amount = rng.randint(1, balance[source])
            balance[source] -= amount
            balance[target] = balance.get(target, 0) + amount
            rows.append((minute, source, target, amount))
        shop = rng.choice(names)
        result = trace(moves(*rows), lambda a: opening.get(a, 0), {"T1"}, rule, lambda t: t.target == shop)
        assert sum(result.left.values()) == pytest.approx(1000)
        assert all(result.balance[a] == pytest.approx(balance.get(a, 0), abs=1e-3) for a in result.balance)
        assert all(v <= balance.get(a, 0) + 1e-3 for a, v in result.left.items())
