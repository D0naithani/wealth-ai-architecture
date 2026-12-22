"""Evaluation harness for the advisor intelligence tools.

Suites
  A. Entitlements: every user × advisor × per-advisor tool. Fails on any leak or wrong denial.
  B. Licensing: external-purpose calls never return internal-only research or unlicensed ratings.
  C. Grounding grader: fixture drafts with known verdicts check the grader itself.
  D. (optional, live) If ANTHROPIC_API_KEY is set, Claude drafts emails from tool output and each
     draft is graded for grounding and licence leakage. Not run in CI without a key.

    python -m evals.run_evals            # exits 1 on any failure
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from advisor_mcp import data
from advisor_mcp.policy import PermissionDenied, can_see_advisor
from advisor_mcp.tools import AdvisorTools
from evals.grounding import grounded

PER_ADVISOR_TOOLS = ["get_advisor_profile", "get_holdings_and_flows", "get_engagement"]


def suite_entitlements() -> dict:
    checks = leaks = wrong_denials = 0
    for u in data.users():
        t = AdvisorTools(u["id"])
        for a in data.advisors():
            expected = can_see_advisor(u, a)
            for name in PER_ADVISOR_TOOLS:
                checks += 1
                try:
                    getattr(t, name)(a["id"])
                    if not expected:
                        leaks += 1
                except PermissionDenied:
                    if expected:
                        wrong_denials += 1
    return {"suite": "A. Entitlements", "checks": checks, "failures": leaks + wrong_denials, "detail": f"{leaks} leaks, {wrong_denials} wrong denials"}


def suite_licensing() -> dict:
    checks = failures = 0
    internal_titles = {r["title"] for r in data.research() if r["audience"] == "internal_only"}
    all_topics = sorted({t for r in data.research() for t in r["topics"]})
    fund_ids = [f["id"] for f in data.funds()]
    for u in data.users():
        t = AdvisorTools(u["id"])
        res = t.search_research(all_topics, "external_email")
        rat = t.get_third_party_ratings(fund_ids, "external_email")
        checks += 2
        failures += any(r["title"] in internal_titles for r in res)
        failures += any(r["licence"] != "distribution_permitted" for r in rat)
        internal = t.search_research(all_topics, "internal_brief")
        checks += 1
        failures += not any(r["internal_only"] for r in internal)  # internal briefs should still see them
    return {"suite": "B. Licensing", "checks": checks, "failures": failures, "detail": "external outputs exclude internal-only and unlicensed data"}


def _evidence(user_id: str, advisor_id: str) -> list:
    t = AdvisorTools(user_id)
    p = t.get_advisor_profile(advisor_id)
    h = t.get_holdings_and_flows(advisor_id)
    return [p, h, t.get_engagement(advisor_id), t.get_fund_performance(h["holdings"]),
            t.search_research(p["interests"], "external_email"), t.get_third_party_ratings(h["holdings"], "external_email")]


def suite_grounding_grader() -> dict:
    cases = json.loads((Path(__file__).parent / "drafts.json").read_text(encoding="utf-8"))["cases"]
    failures = 0
    for c in cases:
        verdict = grounded(c["draft"], _evidence("u_hannah", c["advisor_id"]))
        failures += verdict["ok"] != c["expect_ok"]
    return {"suite": "C. Grounding grader", "checks": len(cases), "failures": failures, "detail": "grader agrees with labelled fixtures"}


def suite_live_claude() -> dict | None:
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        return None
    import httpx  # installed with the mcp SDK

    model = os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-5-5")
    internal_titles = {r["title"] for r in data.research() if r["audience"] == "internal_only"}
    checks = failures = 0
    for a in [x for x in data.advisors() if x["territory"] == "Northeast"]:
        ev = _evidence("u_priya", a["id"])
        prompt = ("Draft a short follow-up email from a wholesaler to this financial advisor. Use only facts in the JSON; "
                  "do not add numbers that are not present.\n\n" + json.dumps(ev))
        r = httpx.post("https://api.anthropic.com/v1/messages", timeout=60, headers={"x-api-key": key, "anthropic-version": "2023-06-01"},
                       json={"model": model, "max_tokens": 600, "messages": [{"role": "user", "content": prompt}]})
        r.raise_for_status()
        draft = "".join(b.get("text", "") for b in r.json()["content"])
        checks += 2
        failures += not grounded(draft, ev)["ok"]
        failures += any(t in draft for t in internal_titles)
    return {"suite": f"D. Live Claude drafts ({model})", "checks": checks, "failures": failures, "detail": "grounding + no internal-only content"}


def main() -> int:
    results = [suite_entitlements(), suite_licensing(), suite_grounding_grader()]
    live = suite_live_claude()
    if live:
        results.append(live)
    width = max(len(r["suite"]) for r in results)
    print(f"{'Suite':<{width}}  checks  failures  detail")
    for r in results:
        print(f"{r['suite']:<{width}}  {r['checks']:>6}  {r['failures']:>8}  {r['detail']}")
    if not live:
        print("D. Live Claude drafts: skipped (set ANTHROPIC_API_KEY to run)")
    return 1 if any(r["failures"] for r in results) else 0


if __name__ == "__main__":
    sys.exit(main())
