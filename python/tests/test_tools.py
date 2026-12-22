import pytest

from advisor_mcp.policy import AuditLog, PermissionDenied
from advisor_mcp.tools import AdvisorTools


def test_wholesaler_sees_only_their_territory():
    rows = AdvisorTools("u_priya").list_my_advisors()
    assert rows and {r["territory"] for r in rows} == {"Northeast"}


def test_out_of_territory_is_denied_and_audited():
    audit = AuditLog()
    t = AdvisorTools("u_priya", audit)
    with pytest.raises(PermissionDenied):
        t.get_holdings_and_flows("a5")
    assert audit.entries[-1].decision == "denied"
    assert audit.entries[-1].rows == 0


def test_missing_and_unentitled_look_the_same():
    t = AdvisorTools("u_priya")
    with pytest.raises(PermissionDenied) as e1:
        t.get_advisor_profile("a5")
    with pytest.raises(PermissionDenied) as e2:
        t.get_advisor_profile("does-not-exist")
    assert "not found or not in your coverage" in str(e1.value) and "not found or not in your coverage" in str(e2.value)


def test_non_distribution_roles_see_nothing():
    assert AdvisorTools("u_elena").list_my_advisors() == []


def test_external_purpose_filters_internal_research_and_unlicensed_ratings():
    t = AdvisorTools("u_hannah")
    ext = t.search_research(["growth", "income"], "external_email")
    assert all(not r["internal_only"] for r in ext)
    internal = t.search_research(["growth", "income"], "internal_brief")
    assert any(r["internal_only"] for r in internal)
    assert {r["fund_id"] for r in t.get_third_party_ratings(["LCG", "LGO", "LSB"], "external_email")} == {"LSB"}
    assert t.audit.entries[-1].decision == "filtered"


def test_every_record_carries_a_source():
    t = AdvisorTools("u_priya")
    for rec in [t.get_advisor_profile("a1"), t.get_holdings_and_flows("a1"), t.get_engagement("a1"), *t.get_fund_performance(["LCG"])]:
        assert rec["source"]
