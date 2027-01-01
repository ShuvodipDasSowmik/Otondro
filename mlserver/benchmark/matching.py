"""Measures /match-case on made-up evenings. Run: python -m benchmark.matching [evenings] [first seed]"""
import random
import sys
from collections import Counter

from app.match_schemas import MatchRequest
from app.models.matching import match_case

# The same name as people write it. Frequent family names, because that is what makes matching hard.
FIRST = [("Nasima", "Nasheema", "নাসিমা"), ("Kamrul", "Qamrul", "কামরুল"), ("Jahanara", "Zahanara", "জাহানারা"),
         ("Rafiq", "Rofik", "রফিক"), ("Shirin", "Sirin", "শিরিন"), ("Tareq", "Tarek", "তারেক"),
         ("Munni", "Monni", "মুন্নী"), ("Delwar", "Delowar", "দেলোয়ার"), ("Hasina", "Hasena", "হাসিনা"),
         ("Jamal", "Zamal", "জামাল")]
LAST = [("Begum", "Begom", "বেগম"), ("Islam", "Eslam", "ইসলাম"), ("Hossain", "Hosen", "হোসেন"),
        ("Akter", "Akhtar", "আক্তার"), ("Uddin", "Udden", "উদ্দিন")]
BANKS = ["BCB", "DOEL", "NEON", "OHB", "SKY"]
AMOUNTS = [5000, 10000, 15000, 20000, 25000, 30000, 50000, 80000]
CASES = 10


def _write(rng: random.Random, name: tuple) -> str:
    return " ".join(rng.choice(part) for part in name)


def _evening(rng: random.Random):
    cases = [{"caseId": str(i), "kind": "THEFT", "callerIds": [f"C-{i}"], "victimAccounts": [f"BC-{i}"],
              "name": (rng.choice(FIRST), rng.choice(LAST)), "victimBank": rng.choice(BANKS), "transfers": [f"TX-{i}"],
              "amounts": [rng.choice(AMOUNTS)], "receivers": [f"NB-{rng.randint(1, 30)}"]} for i in range(CASES)]
    for case in cases:
        case["victimName"] = case["name"][0][0] + " " + case["name"][1][0]
    return cases


def _messages(rng: random.Random, cases: list[dict]):
    """(story, message, the case it belongs to or None)"""
    case = rng.choice(cases)
    about = {"victimName": _write(rng, case["name"]), "victimBank": case["victimBank"]}
    yield "relative, with the amount", {"callerId": "X", "kind": "THEFT", **about, "amounts": case["amounts"]}, case
    yield "relative, no amount", {"callerId": "X", "kind": "THEFT", **about}, case
    yield "relative, wrong amount", {
        "callerId": "X", "kind": "THEFT", **about, "amounts": [round(case["amounts"][0] * 1.4)]}, case
    yield "victim writes again", {
        "callerId": case["callerIds"][0], "kind": "UNKNOWN", "victimAccounts": case["victimAccounts"]}, case
    yield "new victim", {
        "callerId": "Y", "kind": "THEFT", "victimAccounts": ["DW-1"], "victimBank": rng.choice(BANKS),
        "victimName": _write(rng, (rng.choice(FIRST), rng.choice(LAST))), "transfers": ["TX-99"],
        "amounts": [rng.choice(AMOUNTS)], "receivers": [f"NB-{rng.randint(1, 30)}"]}, None
    yield "relative of a new victim", {
        "callerId": "Y", "kind": "THEFT", "victimBank": rng.choice(BANKS), "amounts": [rng.choice(AMOUNTS)],
        "victimName": _write(rng, (rng.choice(FIRST), rng.choice(LAST)))}, None


def main(evenings: int, first_seed: int) -> None:
    results: dict[str, Counter] = {}
    for seed in range(first_seed, first_seed + evenings):
        rng = random.Random(seed)
        cases = _evening(rng)
        for story, message, truth in _messages(rng, cases):
            answer = match_case(MatchRequest.model_validate({"message": message, "cases": cases}))
            if answer.decision == "same":
                outcome = "right" if truth and answer.best_case_id == truth["caseId"] else "WRONG CASE"
            elif answer.decision == "maybe":
                outcome = "unsure"
            else:
                outcome = "right" if truth is None else "missed"
            results.setdefault(story, Counter())[outcome] += 1
    print(f"{'message':28}{'right':>8}{'unsure':>8}{'missed':>8}{'WRONG CASE':>12}")
    for story, counts in results.items():
        print(f"{story:28}" + "".join(f"{100 * counts[o] / evenings:>{w}.1f}%" for o, w in (
            ("right", 7), ("unsure", 7), ("missed", 7), ("WRONG CASE", 11))))


if __name__ == "__main__":
    numbers = [int(a) for a in sys.argv[1:]]
    main(numbers[0] if numbers else 1000, numbers[1] if len(numbers) > 1 else 0)
