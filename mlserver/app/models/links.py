"""Finds cases whose stolen money reached the same account, although the victims are different."""
from collections import defaultdict
from itertools import combinations

from app.match_schemas import CaseLink, LinkRequest, LinkResponse


def link_cases(request: LinkRequest) -> LinkResponse:
    cases = request.cases
    reached: dict[str, list[str]] = defaultdict(list)
    own = {account for case in cases for account in case.victim_accounts}
    for case in cases:
        for account in case.accounts:
            # Many honest people pay the same shop or agent, and a victim's own account is no criminal's.
            ordinary = account.involvement == "unlikely" or account.shop == "yes" or account.is_agent
            if not ordinary and account.account_id not in own and case.case_id not in reached[account.account_id]:
                reached[account.account_id].append(case.case_id)
    return LinkResponse(links=[
        CaseLink(case_a=a, case_b=b, account_id=account_id,
                 reason=f"Stolen money from both cases reached {account_id}.")
        for account_id, case_ids in reached.items() for a, b in combinations(sorted(case_ids), 2)
    ])
