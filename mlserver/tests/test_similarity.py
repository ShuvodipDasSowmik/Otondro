from tests.city import client

SHOP = {"dealtBefore": True, "shop": "yes", "memos": ["stock payment"], "involvement": "unlikely",
        "accountAgeDays": 900}
PLAIN = {"dealtBefore": False, "shop": "no", "memos": [], "involvement": "likely", "accountAgeDays": 900}


def case(facts, **more):
    return {"decision": "FREEZE", "caseKind": "THEFT", "bankId": "BCB", "amount": 20000, "facts": facts, **more}


def similar(current, *stored):
    response = client.post("/similar-corrections", json={
        "current": current, "corrections": [{"id": str(i), "fingerprint": f} for i, f in enumerate(stored)]})
    assert response.status_code == 200, response.text
    return response.json()["matches"]


def test_finds_the_like_case_and_says_why():
    [match] = similar(case(SHOP), case(SHOP, amount=24000, bankId="NEON"), case(PLAIN))
    assert match["id"] == "0" and match["similarity"] > 0.8
    assert {"a steady shop", "the sender was known", "the payment note is about goods"} <= set(match["matchedOn"])


def test_cases_where_nothing_stands_out_are_not_alike():
    assert similar(case(PLAIN), case(PLAIN)) == []


def test_only_the_same_decision_and_kind():
    assert similar(case(SHOP), case(SHOP, decision="CLOSE"), case(SHOP, caseKind="RELEASE_REQUEST")) == []


def test_at_most_two_the_best_first():
    found = similar(case(SHOP), case(SHOP, amount=60000), case(SHOP), case(SHOP, amount=25000))
    assert [m["id"] for m in found] == ["1", "2"]


def test_facts_may_be_missing():
    assert similar(case({"dealtBefore": True}), case({"dealtBefore": True, "simChangedHoursAgo": None}))


def test_memo_types_in_bangla_and_banglish():
    assert similar(case({"memos": ["বেতন"]}), case({"memos": ["beton"]}))
