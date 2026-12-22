"""Parity and behaviour tests for the Python risk-rating and client-reporting engines."""
import json
from datetime import datetime, timezone
from pathlib import Path

import pytest

from engines.client_reporting import attribute, draft_commentary, verify_commentary
from engines.risk_rating import WorkflowError, case_triggers, open_case, rate_client, transition

ROOT = Path(__file__).resolve().parents[2]
FIX = ROOT / "fixtures"
DATA = ROOT / "data"
USERS = {u["id"]: u for u in json.loads((DATA / "firm.json").read_text())["users"]}
CLIENTS = {c["id"]: c for c in json.loads((DATA / "wealth.json").read_text())["clients"]}
INSTITUTIONAL = json.loads((DATA / "institutional.json").read_text())["clients"]


def load(name):
    return json.loads((FIX / name).read_text(encoding="utf-8"))["cases"]


@pytest.mark.parametrize("case", load("risk_rating_cases.json"), ids=lambda c: f"{c['clientId']}-{c['variant']}")
def test_risk_rating_matches_reference(case):
    r = rate_client(case["client"])
    assert (r.score, r.band, r.floor_applied, r.review_due, r.days_overdue) == (case["score"], case["band"], case["floorApplied"], case["reviewDue"], case["daysOverdue"])
    assert [list(f) for f in r.factors] == case["factors"]
    assert case_triggers(case["client"], r, []) == case["triggers"]


@pytest.mark.parametrize("case", load("client_reporting_cases.json"), ids=lambda c: c["clientId"])
def test_reporting_matches_reference(case):
    rows = next(c for c in INSTITUTIONAL if c["id"] == case["clientId"])["sectors"]
    a = attribute(rows)
    ref = case["attribution"]
    for k_py, k_ts in [("portfolio_return", "portfolioReturn"), ("benchmark_return", "benchmarkReturn"), ("active_return", "activeReturn"),
                       ("allocation", "allocation"), ("selection", "selection"), ("interaction", "interaction")]:
        assert getattr(a, k_py) == pytest.approx(ref[k_ts], abs=1e-6)
    assert (a.top_contributor.sector, a.top_detractor.sector) == (ref["topContributor"], ref["topDetractor"])
    assert draft_commentary(a, "the client", "Q4") == case["draft"]
    def verdicts(v):  # compare claim text and verdict; the reference also carries human-readable hints
        return v["ok"], [(c["text"], c["ok"]) for c in v["claims"]]
    assert verdicts(verify_commentary(case["draft"], a)) == verdicts(case["verifyDraft"])
    assert verdicts(verify_commentary(case["tampered"], a)) == verdicts(case["verifyTampered"])
    assert case["verifyTampered"]["ok"] is False


def test_effects_sum_to_active_return():
    a = attribute(INSTITUTIONAL[0]["sectors"])
    assert a.allocation + a.selection + a.interaction == pytest.approx(a.active_return, abs=1e-12)


def test_maker_checker_workflow():
    c = CLIENTS["c3"]
    r = rate_client(c)
    cs = open_case(c, r, "EDD", datetime(2027, 1, 15, tzinfo=timezone.utc), 1)
    with pytest.raises(WorkflowError, match="cannot prepare"):
        transition(cs, "start_review", USERS["u_priya"])
    cs = transition(cs, "start_review", USERS["u_sam"])
    cs = transition(cs, "submit_for_approval", USERS["u_sam"], outcome="retain_with_conditions", note="Source of wealth evidence requested.")
    with pytest.raises(WorkflowError, match="not an approver"):
        transition(cs, "approve", USERS["u_sam"])
    with pytest.raises(WorkflowError, match="senior compliance"):
        transition(cs, "approve", USERS["u_hannah"])
    done = transition(cs, "approve", USERS["u_grace"])
    assert done.status == "closed" and done.approver_id == "u_grace"
    assert cs.status == "pending_approval"  # transitions never mutate the previous state
