import pytest

from app.models.names import same_name
from tests.city import client

CASE = {"caseId": "a", "kind": "THEFT", "callerIds": ["C-1"], "victimAccounts": ["BC-1"],
        "victimName": "Nasima Sultana", "victimBank": "BCB", "transfers": ["TX-1"], "amounts": [47000],
        "receivers": ["NB-9"]}


def match(message, *cases):
    response = client.post("/match-case", json={"message": {"callerId": "C-7", "kind": "THEFT", **message},
                                                "cases": list(cases) or [CASE]})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("a, b", [
    ("Nasima Sultana", "নাসিমা সুলতানা"), ("Nasima Sultana", "Nasheema Sultanah"), ("Md. Zahir Uddin", "জহির উদ্দিন"),
    ("Jahanara Chowdhury", "Zahanara Choudhuri"), ("বাড়ৈ কমল", "Komol Baroi"),
])
def test_one_name_in_different_spellings(a, b):
    assert same_name(a, b) == 1


def test_different_people_and_missing_names():
    assert same_name("Nasima Sultana", "Kamrul Islam") == 0
    assert same_name("Nasima Sultana", "Nasima Begum") == 0.5
    assert same_name("", "Nasima Sultana") == same_name("Md.", "Nasima") == 0


def test_a_relative_reports_the_same_theft():
    result = match({"victimName": "নাসিমা সুলতানা", "victimBank": "BCB", "amounts": [47000]})
    assert (result["decision"], result["bestCaseId"]) == ("same", "a")
    assert {s["code"] for s in result["matches"][0]["signs"]} == {"SAME_VICTIM_NAME", "SAME_AMOUNT", "SAME_BANK"}


def test_a_name_alone_is_not_enough():
    assert match({"victimName": "Nasima Sultana"})["decision"] == "maybe"


def test_the_victim_writes_again_without_details():
    assert match({"callerId": "C-1", "victimAccounts": ["BC-1"], "kind": "UNKNOWN"})["decision"] == "same"


def test_the_victim_reports_another_payment():
    result = match({"callerId": "C-1", "victimAccounts": ["BC-1"], "transfers": ["TX-2"]})
    assert result["decision"] == "maybe"


def test_another_victim_of_the_same_criminal_is_a_new_case():
    result = match({"victimAccounts": ["DW-5"], "victimName": "Kamrul Islam", "amounts": [47000],
                    "receivers": ["NB-9"], "victimBank": "BCB"})
    assert result["decision"] != "same"


def test_a_release_request_never_joins_a_theft():
    result = match({"callerId": "C-1", "victimAccounts": ["BC-1"], "transfers": ["TX-1"], "kind": "RELEASE_REQUEST"})
    assert result["decision"] == "maybe"


def test_people_with_the_same_name_but_their_own_accounts():
    result = match({"victimAccounts": ["BC-2"], "victimName": "Nasima Sultana", "transfers": ["TX-8"]})
    assert result["decision"] == "new"


def test_two_equally_good_cases_are_not_guessed():
    message = {"victimName": "Nasima Sultana", "amounts": [47000]}
    assert match(message, CASE, {**CASE, "caseId": "b"})["decision"] == "maybe"


def test_nothing_to_compare_with():
    assert match({})["decision"] == "new"


def test_links_cases_that_share_a_criminal_account():
    def traced(case_id, victim, *accounts):
        return {"caseId": case_id, "victimAccounts": [victim], "accounts": [
            {"accountId": a, "involvement": "likely", "shop": "no", **extra} for a, extra in accounts]}

    links = client.post("/link-cases", json={"cases": [
        traced("a", "BC-1", ("NB-9", {}), ("BC-5", {"shop": "yes"}), ("DW-3", {"isAgent": True})),
        traced("b", "DW-5", ("NB-9", {}), ("BC-5", {"shop": "yes"}), ("DW-3", {"isAgent": True})),
        traced("c", "SK-2", ("OH-4", {}), ("BC-1", {})),
    ]}).json()["links"]
    assert [(link["caseA"], link["caseB"], link["accountId"]) for link in links] == [("a", "b", "NB-9")]
