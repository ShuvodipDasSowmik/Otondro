"""Does an officer's lesson reach the right later cases, and only those? Made-up cases with known answers.

Compares /similar-corrections with a simple count of equal buckets. Run: python -m benchmark.corrections [rounds]
"""
import random
import sys

from app.correction_schemas import SimilarRequest
from app.models.similarity import memo_type, similar_corrections

BANKS = ["BCB", "DOEL", "NEON", "OHB", "SKY"]


def _facts(rng: random.Random, **special) -> dict:
    return {"accountAgeDays": rng.randint(200, 3000), "simChangedHoursAgo": None, "newPayers": rng.choice([0, 1, 1, 2]),
            "movedOutWithinMinutes": None, "dealtBefore": False, "memos": [], "regularIncome": [],
            "involvement": "likely", "shop": "no", **special}


# story: what stands out. "nothing" and "honest seller" look the same in the records.
STORIES = {
    "payment to a known shop": lambda r: _facts(
        r, dealtBefore=True, shop="yes", involvement="unlikely", memos=[r.choice(["phone baki", "stock", "bazar"])]),
    "sold account (SIM, fast)": lambda r: _facts(
        r, simChangedHoursAgo=r.randint(1, 70), movedOutWithinMinutes=r.randint(2, 50)),
    "collector (many payers)": lambda r: _facts(r, newPayers=r.randint(3, 9), movedOutWithinMinutes=r.randint(2, 50)),
    "new account": lambda r: _facts(r, accountAgeDays=r.randint(1, 29), movedOutWithinMinutes=r.randint(2, 50)),
    "rent from a tenant": lambda r: _facts(r, dealtBefore=True, memos=["basa bhara"], involvement="unclear"),
    "nothing stands out": lambda r: _facts(r),
}


# Real cases are untidy: a quarter of them also show a trait that has nothing to do with the story.
CHANCE = [{"simChangedHoursAgo": 30}, {"newPayers": 4}, {"movedOutWithinMinutes": 40}, {"memos": ["salary"]}]


def _case(rng: random.Random, story: str) -> dict:
    noise = rng.choice(CHANCE) if rng.random() < 0.25 else {}
    return {"decision": "FREEZE", "caseKind": "THEFT", "bankId": rng.choice(BANKS),
            "amount": rng.choice([8000, 20000, 45000, 90000]), "facts": STORIES[story](rng) | noise}


def _bucket_count(current: dict, earlier: dict) -> float:
    """Every equal bucket counts, also when both cases lack the trait."""
    def buckets(c):
        f, age = c["facts"], c["facts"]["accountAgeDays"]
        sim, moved = f["simChangedHoursAgo"], f["movedOutWithinMinutes"]
        return [(2, 0 if age < 30 else 1 if age < 365 else 2), (2, sim is not None and sim <= 72),
                (2, f["newPayers"] >= 3), (2, moved is not None and moved <= 60), (2, f["dealtBefore"]),
                (2, memo_type(f["memos"])), (1, c["bankId"]),
                (1, sum(c["amount"] >= limit for limit in (10000, 50000, 100000)))]
    pairs = list(zip(buckets(current), buckets(earlier), strict=True))
    return sum(w for (w, a), (_, b) in pairs if a == b) / sum(w for (w, _), _ in pairs)


def _by_buckets(current: dict, stored: list[dict]) -> list[str]:
    scored = sorted(((_bucket_count(current, c["fingerprint"]), c["id"]) for c in stored), reverse=True)
    return [i for s, i in scored if s >= 0.6][:2]


def _by_service(current: dict, stored: list[dict]) -> list[str]:
    request = SimilarRequest.model_validate({"current": current, "corrections": stored})
    return [m.id for m in similar_corrections(request).matches]


def main(rounds: int) -> None:
    print(f"{'':28}{'bucket count':>24}{'service':>24}")
    print(f"{'new case':28}{'right first':>12}{'wrong/case':>12}{'right first':>12}{'wrong/case':>12}")
    for story in STORIES:
        counts = {"buckets": [0, 0], "service": [0, 0]}
        for seed in range(rounds):
            rng = random.Random(f"{story}{seed}")
            stored = [{"id": s, "fingerprint": _case(rng, s)} for s in STORIES]
            current = _case(rng, story)
            for name, find in (("buckets", _by_buckets), ("service", _by_service)):
                found = find(current, stored)
                counts[name][0] += found[:1] == [story]
                counts[name][1] += sum(f != story for f in found)
        b, s = counts["buckets"], counts["service"]
        print(f"{story:28}" + "".join(
            f"{100 * right / rounds:>11.0f}%{wrong / rounds:>12.2f}" for right, wrong in (b, s)))


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 1000)
