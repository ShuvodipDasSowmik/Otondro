"""Weighs one incoming payment: does the receiving account look involved, or innocent?

One sign proves nothing (City Notice 3), so both sides are always reported.
"""
from dataclasses import dataclass, field
from datetime import timedelta
from statistics import median

from app import settings
from app.models.unusual import Unusual, how_unusual
from app.records import CASH, Transfer
from app.schemas import AccountData, AccountTransfer, Factor, Involvement, ShopStatus


@dataclass
class Judgement:
    involvement: Involvement = "unclear"
    shop: ShopStatus = "no"
    factors_for: list[Factor] = field(default_factory=list)
    factors_against: list[Factor] = field(default_factory=list)
    unsure_about: list[str] = field(default_factory=list)


def taka(amount: float) -> str:
    return f"{amount:,.0f} Tk"


def _past_months(data: AccountData, payment: Transfer) -> list:
    return [m for m in data.account.monthly if m.month < payment.at.strftime("%Y-%m")]


def _is_steady_business(data: AccountData, payment: Transfer) -> bool:
    months = _past_months(data, payment)
    return len(months) >= settings.SHOP_MIN_MONTHS and all(
        m.count >= settings.SHOP_MIN_MONTHLY_TRANSFERS for m in months
    )


def _earlier_from_sender(data: AccountData, payment: Transfer) -> list[AccountTransfer]:
    return [t for t in data.transfers if t.dir == "IN" and t.at < payment.at and t.other == payment.source]


def is_known_sender(data: AccountData, payment: Transfer) -> bool:
    if payment.source == CASH:
        return False
    shown = next((t for t in data.transfers if t.ref == payment.ref), None)
    if shown and shown.dealt_before is not None:
        return shown.dealt_before
    return any(t.other == payment.source and t.at < payment.at for t in data.transfers)


def _how_unusual(data: AccountData, payment: Transfer) -> Unusual | None:
    if data.account.view == "LIMITED":
        months = [m.in_ for m in _past_months(data, payment) if m.in_ > 0]
        return Unusual(payment.amount > settings.UNUSUAL_MONTH_SHARE * median(months)) if months else None
    return how_unusual(payment.amount, [t.amount for t in data.transfers if t.dir == "IN" and t.at < payment.at])


def _regular_payments(payment: Transfer, earlier: list[AccountTransfer]) -> list[AccountTransfer]:
    """Earlier payments of about the same amount from this sender, if they came in enough different months."""
    close = [t for t in earlier if abs(t.amount - payment.amount) <= settings.REGULAR_TOLERANCE * payment.amount]
    months = {(t.at.year, t.at.month) for t in close} - {(payment.at.year, payment.at.month)}
    return close if len(months) >= settings.REGULAR_MONTHS else []


def is_suspicious(data: AccountData, payment: Transfer) -> bool:
    return not is_known_sender(data, payment) and bool(_how_unusual(data, payment))


def judge_payment(data: AccountData, payment: Transfer) -> Judgement:
    account = data.account
    earlier = _earlier_from_sender(data, payment)
    known = is_known_sender(data, payment)
    unusual = _how_unusual(data, payment)
    regular = _regular_payments(payment, earlier)
    suspicious = not known and bool(unusual)
    result = Judgement()

    if account.type == "BUSINESS":
        # A large first payment from a stranger is how a criminal's own business would look too.
        result.shop = "yes" if _is_steady_business(data, payment) and not suspicious else "uncertain"

    if not known:
        result.factors_for.append(Factor(
            code="NEW_SENDER", text="The sender had no earlier dealings with this account.",
            evidence_ids=[payment.ref]))
    if unusual:
        result.factors_for.append(Factor(
            code="VERY_UNUSUAL_AMOUNT" if unusual is Unusual.VERY else "UNUSUAL_AMOUNT",
            text=f"{taka(payment.amount)} is far above what this account usually receives.",
            evidence_ids=[payment.ref, account.account_id]))
    if account.sim_changed and timedelta(0) <= payment.at - account.sim_changed <= timedelta(
        hours=settings.SIM_CHANGE_HOURS
    ):
        result.factors_for.append(Factor(
            code="SIM_CHANGED", text="The SIM was changed in the 72 hours before the payment. Weak on its own.",
            evidence_ids=[account.account_id]))

    if known:
        count = f"{len(earlier)} earlier payments from this sender" if earlier else "Earlier dealings with this sender"
        result.factors_against.append(Factor(
            code="KNOWN_SENDER", text=f"{count}.", evidence_ids=[t.ref for t in earlier[:3]] or [payment.ref]))
    if regular:
        result.factors_against.append(Factor(
            code="REGULAR_PAYMENT", text=f"The same sender paid about {taka(payment.amount)} in earlier months too.",
            evidence_ids=[t.ref for t in regular[:3]]))
    if result.shop == "yes":
        result.factors_against.append(Factor(
            code="STEADY_SHOP", text="A business with steady trade. An honest shop's money can't be frozen (CN-03).",
            evidence_ids=[account.account_id]))

    if result.shop == "uncertain":
        result.unsure_about.append("It is a business account, but this payment doesn't look like its normal trade.")
    if account.type == "AGENT":
        result.unsure_about.append("It is an agent account: many strangers and money in both directions are normal.")
    if account.view == "LIMITED":
        result.unsure_about.append("The bank isn't connected, so we see no owner, balance or earlier transfers.")
    elif sum(t.dir == "IN" and t.at < payment.at for t in data.transfers) < settings.MIN_HISTORY:
        result.unsure_about.append("The account has very few earlier payments to compare with.")

    # A known sender paying far more than usual stays unclear, unless it is a steady shop or a regular payment.
    innocent = bool(regular) or result.shop == "yes" or (known and not unusual)
    result.involvement = "unlikely" if innocent else "likely" if suspicious else "unclear"
    return result
