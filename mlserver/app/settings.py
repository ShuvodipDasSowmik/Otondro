"""Every limit the analysis uses, in one place, with its reason."""

# Returned with every answer, so an old decision can be explained with the limits of that day.
# Change it whenever a limit or a rule changes.
METHOD_VERSION = "1.1"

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
# Parts of a theft smaller than this share are shown, but not followed further.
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
