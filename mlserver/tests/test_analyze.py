from app.models.unusual import Unusual, how_unusual
from tests.city import City, account, at, client, codes


def theft():
    """40,000 stolen: 25,000 moves on to a second account, and 15,000 is taken as cash."""
    city = City()
    city.open("BC-1", own=60000, history=[30000, 30000, 30000])
    city.open("BC-2", own=2000, history=[5000, 6000, 5500, 7000])
    city.open("NB-3", own=3000, history=[8000, 8200, 7900, 8100])
    ref = city.move("BC-1", "BC-2", 40000, 0)
    city.move("BC-2", "NB-3", 25000, 4)
    city.move("BC-2", "CASH", 15000, 9)
    return city, ref


def test_health():
    assert client.get("/health").json() == {"status": "ok"}


def test_asks_for_the_next_account_until_the_trail_is_complete():
    city, ref = theft()
    assert city.call([ref], look_up=[])["needTransfers"] == [ref]
    assert city.call([ref], look_up=["BC-1"])["needAccounts"] == ["BC-2"]
    assert city.call([ref], look_up=["BC-1", "BC-2"])["needAccounts"] == ["NB-3"]
    done = city.call([ref])
    assert done["needAccounts"] == done["needTransfers"] == done["problems"] == []


def test_shows_where_the_money_is_and_why_the_account_looks_involved():
    city, ref = theft()
    result = city.call([ref])
    assert result["theft"] == {"amount": 40000, "cashedOut": 15000, "stillTraceable": 25000}
    first, second = account(result, "BC-2"), account(result, "NB-3")
    assert (first["stolenLeft"], first["freezeLimit"], first["trailEnds"]) == (0, 0, "MOVED_ON")
    assert "PASSED_ON" in codes(first["factorsFor"])
    assert (second["stolenLeft"], second["freezeLimit"], second["trailEnds"]) == (25000, 25000, "HELD")
    assert second["involvement"] == "likely" and second["bankId"] == "NEON"
    assert codes(second["factorsFor"]) == {"NEW_SENDER", "VERY_UNUSUAL_AMOUNT"}
    assert [(e["from"], e["to"], e["stolenAmount"]) for e in result["moneyMap"]["edges"]] == [
        ("BC-1", "BC-2", 40000), ("BC-2", "NB-3", 25000), ("BC-2", "CASH", 15000)]


def test_a_very_small_payment_does_not_shrink_the_stolen_amount():
    city, ref = theft()
    city.move("NB-3", "BC-8", 300, 6)
    assert account(city.call([ref]), "NB-3")["freezeLimit"] == 25000


def test_later_transfers_are_not_used():
    city, ref = theft()
    assert account(city.call([ref], minute=2), "BC-2")["stolenLeft"] == 40000


def test_holds_lower_the_limit_and_are_counted_once():
    city, ref = theft()
    city.accounts["NB-3"]["freezes"] = [{"freeze_id": "FZ-1", "amount": 10000, "status": "ACTIVE"}]
    hold = {"accountId": "NB-3", "amount": 10000, "freezeId": "FZ-1", "sameTheft": True}
    assert account(city.call([ref], holds=[hold]), "NB-3")["freezeLimit"] == 15000
    other = {"accountId": "NB-3", "amount": 9000, "sameTheft": False}
    assert account(city.call([ref], holds=[hold, other]), "NB-3")["freezeLimit"] == 9000


def _frozen_then_cash(status="ACTIVE", same_theft=True, limited=False):
    """25,000 stolen Taka is frozen in NB-3, and then the owner takes out 2,000."""
    city, ref = theft()
    if limited:
        city.accounts["NB-3"]["limited"] = True
    city.accounts["NB-3"]["freezes"] = [{"freeze_id": "FZ-1", "amount": 25000, "status": status}]
    city.move("NB-3", "CASH", 2000, 30)
    hold = {"accountId": "NB-3", "amount": 25000, "freezeId": "FZ-1", "sameTheft": same_theft}
    return city.call([ref], holds=[hold])


def test_frozen_money_cannot_leave():
    result = _frozen_then_cash()
    assert account(result, "NB-3")["stolenLeft"] == 25000
    assert result["theft"]["cashedOut"] == 15000  # only what was taken before


def test_money_can_still_leave_without_an_active_freeze_of_this_theft():
    for result in (_frozen_then_cash(status="STARTING"), _frozen_then_cash(status="LAPSED"),
                   _frozen_then_cash(same_theft=False)):
        assert account(result, "NB-3")["stolenLeft"] == 23000


def test_frozen_money_cannot_leave_a_bank_that_is_not_connected():
    assert account(_frozen_then_cash(limited=True), "NB-3")["stolenLeft"] == 25000


def test_money_that_left_before_the_freeze_is_still_followed():
    city, ref = theft()
    city.accounts["BC-2"]["freezes"] = [{"freeze_id": "FZ-2", "amount": 15000, "status": "ACTIVE"}]
    city.moves = [m for m in city.moves if m["to_account"] != "CASH"]
    city.move("BC-2", "CASH", 500, 20)
    result = city.call([ref], holds=[{"accountId": "BC-2", "amount": 15000, "freezeId": "FZ-2", "sameTheft": True}])
    assert (account(result, "BC-2")["stolenLeft"], account(result, "NB-3")["stolenLeft"]) == (15000, 25000)


def test_honest_shop_is_never_offered_for_a_freeze():
    city = City()
    city.open("BC-1", own=60000, history=[30000, 30000, 30000])
    city.open("BC-5", own=90000, type="BUSINESS", month_count=40, history=[4000, 9000, 3000, 5000], sender="BC-1")
    ref = city.move("BC-1", "BC-5", 12000, 0)
    shop = account(city.call([ref]), "BC-5")
    assert (shop["shop"], shop["involvement"], shop["freezeLimit"]) == ("yes", "unlikely", 0)
    assert {"KNOWN_SENDER", "STEADY_SHOP"} <= codes(shop["factorsAgainst"])


def test_business_with_a_huge_first_payment_from_a_stranger_is_not_trusted_as_a_shop():
    city = City()
    city.open("BC-1", own=300000, history=[30000, 30000, 30000])
    city.open("BC-5", own=9000, type="BUSINESS", month_count=40, history=[400, 900, 300, 500])
    ref = city.move("BC-1", "BC-5", 200000, 0)
    business = account(city.call([ref]), "BC-5")
    assert (business["shop"], business["involvement"]) == ("uncertain", "likely")
    assert business["freezeLimit"] == 200000 and business["unsureAbout"]


def test_innocent_landlord_is_marked_unsure():
    city = City()
    city.open("BC-1", own=60000, history=[30000, 30000, 30000])
    city.open("BC-2", own=200000, history=[5000, 6000, 5500])
    city.open("BC-6", own=5000, history=[2000, 2100, 2050])
    ref = city.move("BC-1", "BC-2", 10000, 0)
    city.move("BC-2", "BC-6", 10000, 30)
    result = city.call([ref])
    landlord, tenant = account(result, "BC-6"), account(result, "BC-2")
    assert not landlord["traceSure"] and landlord["traceRange"] == {"low": 0, "high": 10000}
    assert landlord["involvement"] == "unclear"
    assert not tenant["traceSure"]


def test_warns_that_the_receiver_may_be_honest_until_more_signs_appear():
    city, ref = theft()
    result = city.call([ref])
    receiver, passer = account(result, "NB-3"), account(result, "BC-2")
    assert receiver["maybeHonest"] and any("honest person" in text for text in receiver["unsureAbout"])
    assert receiver["involvement"] == "likely" and receiver["freezeLimit"] == 25000
    assert not passer["maybeHonest"] and not any("honest person" in text for text in passer["unsureAbout"])
    city.move("NB-3", "CASH", 20000, 20)
    assert not account(city.call([ref]), "NB-3")["maybeHonest"]


def test_bank_that_is_not_connected():
    city = City()
    city.open("BC-1", own=60000, history=[30000, 30000, 30000])
    city.open("SK-4", limited=True, month_in=12000)
    city.open("DW-7", own=500, history=[3000, 3100, 2900])
    ref = city.move("BC-1", "SK-4", 30000, 0)
    onward = city.move("SK-4", "DW-7", 20000, 5)
    result = city.call([ref], look_up=["BC-1", "SK-4"])
    assert result["needTransfers"] == [onward] and account(result, "SK-4")["trailEnds"] == "NEEDS_LOOKUP"
    shown = next(m for m in city.moves if m["ref"] == onward)
    assert city.call([ref], look_up=["BC-1", "SK-4"], transfers=[shown])["needAccounts"] == ["DW-7"]
    result = city.call([ref], transfers=[shown])
    sky = account(result, "SK-4")
    assert (sky["stolenLeft"], sky["involvement"]) == (10000, "likely")
    assert account(result, "DW-7")["stolenLeft"] == 20000
    assert any("isn't connected" in text for text in sky["unsureAbout"])


def test_release_request_weighs_the_frozen_payment():
    city = City()
    city.open("BC-1", own=10000, history=[6000, 6000, 6000], sender="BC-77")
    regular = city.move("BC-77", "BC-1", 6000, 0)
    strange = city.move("BC-88", "BC-1", 25000, 5)
    good, bad = city.call(assess=[regular, strange])["assessed"]
    assert good["involvement"] == "unlikely" and {"KNOWN_SENDER", "REGULAR_PAYMENT"} <= codes(good["factorsAgainst"])
    assert bad["involvement"] == "likely"


def test_facts_for_the_judge():
    city, ref = theft()
    city.accounts["BC-2"] |= {"opened": "2027-02-23", "sim_changed": at(-120).isoformat()}
    result = city.call([ref])
    facts = account(result, "BC-2")["facts"]
    assert facts["accountAgeDays"] == 10 and facts["simChangedHoursAgo"] == 12
    assert facts["movedOutWithinMinutes"] == 4 and facts["newPayers"] == 1 and facts["dealtBefore"] is False
    assert account(result, "NB-3")["facts"]["movedOutWithinMinutes"] is None


def test_facts_show_a_regular_salary():
    city = City()
    city.open("BC-1", own=10000, history=[16000, 16000, 16000], sender="BC-77")
    ref = city.move("BC-88", "BC-1", 28000, 0)
    facts = city.call(assess=[ref])["assessed"][0]["facts"]
    assert [(r["amount"], r["payer"], r["months"]) for r in facts["regularIncome"]] == [(16000, "BC-77", 3)]
    assert facts["dealtBefore"] is False


def test_suggests_payments_the_caller_did_not_mention():
    city, ref = theft()
    for amount in (900, 1100, 1000):
        city.move("BC-1", "BC-8", amount, -5000 - amount)
    second = city.move("BC-1", "DW-9", 18000, 3)
    city.move("BC-1", "BC-8", 1000, 4)
    assert [s["ref"] for s in city.call([ref])["suggestions"]] == [second]
    assert {s["ref"] for s in city.call()["suggestions"]} == {ref, second}


def test_reports_an_account_that_is_not_the_callers():
    city, _ = theft()
    ref = next(m["ref"] for m in city.moves if m["from_account"] == "BC-2")
    assert city.call([ref])["problems"][0]["code"] == "NOT_CALLERS_ACCOUNT"


def test_bad_request_names_the_field_but_not_its_value():
    city, ref = theft()
    data = city.data("BC-2")
    data["transfers"][0]["amount"] = "secret-value"
    response = client.post("/analyze", json={"reported": [ref], "accounts": [data], "now": at(1).isoformat()})
    assert response.status_code == 400 and response.json()["error"]["code"] == "VALIDATION"
    assert "amount" in response.text and "secret-value" not in response.text


def test_phone_numbers_never_come_back():
    city, ref = theft()
    assert "01XXX" not in str(city.call([ref]))


def test_money_split_into_many_small_parts_is_followed():
    city = City()
    city.open("BC-1", own=90000, history=[30000, 30000, 30000])
    city.open("BC-2", own=100, history=[5000, 6000, 5500])
    ref = city.move("BC-1", "BC-2", 60000, 0)
    parts = [city.open(f"DW-{100 + i}", own=50, history=[900, 1000, 950]) for i in range(60)]
    for i, part in enumerate(parts):
        city.move("BC-2", part, 1000, 2 + i // 10)
    assert set(city.call([ref], look_up=["BC-1", "BC-2"])["needAccounts"]) == set(parts)
    result = city.call([ref])
    assert "SPLIT_UP" in codes(account(result, "BC-2")["factorsFor"])
    assert sum(account(result, p)["freezeLimit"] for p in parts) == 60000


def test_a_small_payment_that_the_victim_reported_counts():
    """A large and a very small theft in one report: the small one can be frozen too, also at a limited bank."""
    for limited in (False, True):
        city, large = theft()
        city.open("SK-5", own=300, history=[400, 500, 450], limited=limited)
        small = city.move("BC-1", "SK-5", 600, 1)
        assert "SK-5" in city.call([large, small], look_up=["BC-1", "BC-2"])["needAccounts"]
        found = account(city.call([large, small]), "SK-5")
        assert (found["freezeLimit"], found["trailEnds"]) == (600, "HELD")


def test_a_few_small_purchases_are_not_a_split():
    city, ref = theft()
    for i in range(4):
        city.move("BC-2", f"BC-7{i}", 100, 1)
    result = city.call([ref])
    assert result["needAccounts"] == [] and "SPLIT_UP" not in codes(account(result, "BC-2")["factorsFor"])


def test_every_answer_names_the_method_version():
    city, ref = theft()
    assert city.call([ref])["methodVersion"]


def test_how_unusual():
    assert how_unusual(5000, []) is None
    assert how_unusual(20000, [5000, 5000]) and not how_unusual(5000, [5000, 5000])
    assert how_unusual(20000, [8000] * 6) and not how_unusual(8100, [8000] * 6)
    assert how_unusual(50000, [900, 1100, 1000, 950]) is Unusual.VERY
    assert not how_unusual(1150, [900, 1100, 1000, 950])
    irregular = [300, 9000, 700, 4000, 1200, 500, 2500]
    assert how_unusual(12000, irregular) is Unusual.YES


def test_broken_json_is_a_bad_request():
    response = client.post("/analyze", content=b"{not json 01XXX-555555")
    assert response.status_code == 400 and response.json()["error"]["code"] == "VALIDATION"
    assert "555555" not in response.text
