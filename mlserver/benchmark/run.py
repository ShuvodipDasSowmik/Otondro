"""Measures /analyze on the made-up bank. Run: python -m benchmark.run [cases per story] [first seed]"""
import sys
import time
from datetime import timedelta

from app.analysis import analyze
from app.schemas import AnalyzeRequest
from benchmark.bank import NIGHT, STORIES, Bank

MINUTES_AFTER_THEFT = 12  # about when the first message comes


def investigate(bank: Bank, reported: list[str], victim: str):
    """The loop the backend runs: look up what is missing, and ask again."""
    now = NIGHT + timedelta(minutes=MINUTES_AFTER_THEFT)
    records, known, calls = bank.records(now), {victim}, 0
    while True:
        calls += 1
        result = analyze(AnalyzeRequest.model_validate({
            "reported": reported, "callerAccounts": [victim], "accounts": [records[a] for a in known], "now": now}))
        missing = [a for a in result.need_accounts if a in records and a not in known]
        if not missing:
            return result, calls
        known.update(missing)


def main(cases: int, first_seed: int) -> None:
    started, slowest = time.perf_counter(), 0.0
    print(f"{'story':24}{'crew money':>11}{'found':>8}{'of it likely':>14} | {'honest people reached':>21}{'likely':>8}"
          f"{'unclear':>9}{'unlikely':>10}{'Tk at risk':>12}{'calls':>7}")
    for story in STORIES:
        held = found = sure = risk = calls = 0
        honest = {"likely": 0, "unclear": 0, "unlikely": 0}
        for seed in range(first_seed, first_seed + cases):
            bank = Bank(seed)
            reported, victim = story(bank)
            begin = time.perf_counter()
            result, used = investigate(bank, reported, victim)
            slowest, calls = max(slowest, time.perf_counter() - begin), max(calls, used)
            stolen = result.theft.amount if story.__name__ != "false_report" else 0
            to_honest = 0
            for a in result.accounts:
                if a.account_id in bank.crew:
                    found += a.freeze_limit if a.involvement != "unlikely" else 0
                    sure += a.freeze_limit if a.involvement == "likely" else 0
                else:
                    honest[a.involvement] += 1
                    to_honest += a.received
                    risk += a.freeze_limit if a.involvement == "likely" else 0
            held += max(0, stolen - to_honest)
        share = f"{100 * found / held:.0f}%" if held else "-"
        likely = f"{100 * sure / found:.0f}%" if found else "-"
        print(f"{story.__name__:24}{held:>11,}{share:>8}{likely:>14} | {sum(honest.values()):>21}{honest['likely']:>8}"
              f"{honest['unclear']:>9}{honest['unlikely']:>10}{risk:>12,}{calls:>7}")
    print(f"\n{cases} cases per story, slowest investigation {slowest * 1000:.0f} ms, "
          f"{time.perf_counter() - started:.0f} s in all")


if __name__ == "__main__":
    numbers = [int(a) for a in sys.argv[1:]]
    main(numbers[0] if numbers else 100, numbers[1] if len(numbers) > 1 else 0)
