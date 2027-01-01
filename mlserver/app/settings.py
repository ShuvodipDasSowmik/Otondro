"""Every limit the analysis uses, in one place, with its reason."""

# Returned with every answer, so an old decision can be explained with the limits of that day.
# Change it whenever a limit or a rule changes.
METHOD_VERSION = "1.6"

# How unusual an amount must be (modified z-score). 3.5 is the common textbook cut-off, not tuned by us.
UNUSUAL_SCORE = 3.5
# With fewer earlier payments than this, a median says little.
MIN_HISTORY = 3
# When all earlier amounts are equal there is no spread to measure: compare with the usual amount instead.
UNUSUAL_RATIO = 2.0
# A bank that isn't connected shows only monthly totals: one payment above this share of a usual month is unusual.
UNUSUAL_MONTH_SHARE = 0.5

# "The same amount every month": within 10%, in at least 2 earlier months.
REGULAR_TOLERANCE = 0.10
REGULAR_MONTHS = 2

# A steady shop: a business with at least this many transfers in each past month we can see.
SHOP_MIN_MONTHS = 3
SHOP_MIN_MONTHLY_TRANSFERS = 5

# Unsure if the ways of splitting mixed money differ by more than this share of what the account received.
TRACE_MAX_SPREAD = 0.5
# Parts of a theft smaller than this share are shown, but not followed further. Payments the victim reported always are.
MIN_FOLLOW_SHARE = 0.02
# ... unless one account sends at least this many of them to people it never paid before: it is splitting the theft.
SPLIT_MIN_PAYMENTS = 5

PASS_ON_SHARE = 0.5
PASS_ON_MINUTES = 60
SEVERAL_SENDERS = 2
SIM_CHANGE_HOURS = 72  # City Notice 2, section 4

# Where to look for payments that the caller didn't report.
SUGGEST_MINUTES = 120
SUGGEST_WITHOUT_REPORT_MINUTES = 24 * 60

MAX_REGULAR_INCOMES = 3
MAX_MEMO_LENGTH = 80

# ---------- Does a message belong to a case? ----------
# Evidence is added up in bits (Fellegi and Sunter, the standard method for matching records): how much more often a
# sign appears when two messages are about the same matter than when they are not. The shares are our estimates.
# sign: (share among the same matter, share among different matters)
MATCH_SIGNS = {
    "SAME_TRANSFER": (0.9, 0.001),
    "SAME_VICTIM_ACCOUNT": (0.9, 0.003),
    "SAME_CALLER": (0.5, 0.03),
    "SAME_VICTIM_NAME": (0.8, 0.005),
    "SIMILAR_VICTIM_NAME": (0.15, 0.04),
    "SAME_AMOUNT": (0.8, 0.08),
    "SAME_BANK": (0.9, 0.3),
    "SAME_RECEIVER": (0.6, 0.03),
}
# sign: (share among the same matter, share among different matters), for facts that speak against a match
CONFLICT_SIGNS = {
    "OTHER_TRANSFER": (0.1, 0.9),
    "OTHER_VICTIM": (0.02, 0.95),
    "OTHER_AMOUNT": (0.1, 0.85),
    "OTHER_KIND": (0.05, 0.5),
}
# A message can be in one case only and that can't be undone, so joining needs strong evidence.
# More than a name alone (7.3), because many people share one.
SAME_CASE_BITS = 8.0
MAYBE_BITS = 3.0
# Two cases this close to each other: we can't say which one it is.
TIE_BITS = 1.0
AMOUNT_TOLERANCE = 0.05

# ---------- Which officer corrections are about a case like this one? ----------
# A trait that stands out counts twice as much as the amount, the bank or the level of involvement.
TRAIT_WEIGHT = 2.0
SIMILAR_ENOUGH = 0.6
MAX_CORRECTIONS = 2
AMOUNT_SPAN = 10.0  # amounts this many times apart have nothing in common
NEW_ACCOUNT_DAYS = 30
CORRECTION_NEW_PAYERS = 3
