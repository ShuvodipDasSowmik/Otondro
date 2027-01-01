"""How unusual an amount is, compared with the same account's own past."""
import math
from enum import IntEnum
from statistics import fmean, median

from app import settings


class Unusual(IntEnum):
    NO = 0
    YES = 1  # far above the usual amount
    VERY = 2  # also on a log scale, which allows for irregular income


def _is_far_above(value: float, earlier: list[float]) -> bool | None:
    """Modified z-score (Iglewicz and Hoaglin). The median ignores one odd payment in the past. None: no spread."""
    usual = median(earlier)
    distances = [abs(e - usual) for e in earlier]
    if spread := median(distances):
        return 0.6745 * (value - usual) / spread > settings.UNUSUAL_SCORE
    if spread := fmean(distances):
        return (value - usual) / (1.253314 * spread) > settings.UNUSUAL_SCORE
    return None


def how_unusual(amount: int, earlier: list[int]) -> Unusual | None:
    """None: no past to compare with."""
    if not earlier:
        return None
    if len(earlier) < settings.MIN_HISTORY:
        return Unusual(amount > max(earlier))
    far_above = _is_far_above(amount, earlier)
    if far_above is None:  # always the same amount
        return Unusual(amount >= settings.UNUSUAL_RATIO * median(earlier))
    if not far_above:
        return Unusual.NO
    return Unusual.VERY if _is_far_above(math.log(amount), [math.log(e) for e in earlier]) else Unusual.YES
