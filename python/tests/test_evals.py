from evals.grounding import grounded
from evals.run_evals import suite_entitlements, suite_grounding_grader, suite_licensing


def test_all_offline_suites_pass():
    for r in (suite_entitlements(), suite_licensing(), suite_grounding_grader()):
        assert r["failures"] == 0, r


def test_grounding_flags_invented_numbers():
    ev = [{"return_1y": 14.2, "aum": 42.5}]
    assert grounded("Returned 14.2% on $42.5M", ev)["ok"]
    assert grounded("Returned 18.9%", ev)["ungrounded"] == ["18.9"]
