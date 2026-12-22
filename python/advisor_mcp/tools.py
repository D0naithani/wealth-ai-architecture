"""Tool implementations. Each tool: check entitlement → fetch → filter by licence → audit → return.

Return values are plain dicts so they serialise to MCP structured content, and every record
carries a `source` so drafts can cite it.
"""
from __future__ import annotations

from . import data
from .policy import AuditLog, PermissionDenied, Purpose, can_see_advisor, rating_allowed, research_allowed


class AdvisorTools:
    def __init__(self, user_id: str, audit: AuditLog | None = None):
        self.user = data.user(user_id)  # identity bound once, at session start
        self.audit = audit or AuditLog()

    # -- helpers --
    def _advisor(self, tool: str, advisor_id: str) -> dict:
        adv = next((a for a in data.advisors() if a["id"] == advisor_id), None)
        if adv is None or not can_see_advisor(self.user, adv):
            # Same response for "missing" and "not entitled" so access can't be probed.
            self.audit.record(self.user["id"], tool, {"advisor_id": advisor_id}, "denied", 0, "Not found or not entitled")
            raise PermissionDenied(f"Advisor {advisor_id} not found or not in your coverage.")
        return adv

    # -- tools --
    def list_my_advisors(self) -> list[dict]:
        rows = [{"id": a["id"], "name": a["name"], "firm": a["firm"], "territory": a["territory"]} for a in data.advisors() if can_see_advisor(self.user, a)]
        self.audit.record(self.user["id"], "list_my_advisors", {}, "allowed", len(rows), f"Scoped to {self.user.get('territory') or self.user['role']}")
        return rows

    def get_advisor_profile(self, advisor_id: str) -> dict:
        a = self._advisor("get_advisor_profile", advisor_id)
        self.audit.record(self.user["id"], "get_advisor_profile", {"advisor_id": advisor_id}, "allowed", 1, f"Territory {a['territory']}")
        return {k: a[k] for k in ("id", "name", "firm", "segment", "city", "territory", "interests", "lastMeetingDaysAgo", "notes")} | {"source": "CRM contact & activity"}

    def get_holdings_and_flows(self, advisor_id: str) -> dict:
        a = self._advisor("get_holdings_and_flows", advisor_id)
        self.audit.record(self.user["id"], "get_holdings_and_flows", {"advisor_id": advisor_id}, "allowed", len(a["holdings"]), "Advisor-level aggregates only")
        return {"advisor_id": a["id"], "aum_with_firm_m": a["aumWithLarkspurM"], "net_flows_90d_m": a["flows90dM"], "holdings": a["holdings"], "source": "Sales data warehouse"}

    def get_engagement(self, advisor_id: str) -> dict:
        a = self._advisor("get_engagement", advisor_id)
        self.audit.record(self.user["id"], "get_engagement", {"advisor_id": advisor_id}, "allowed", 1, "Summary metrics only")
        return {"advisor_id": a["id"], "email_opens_30d": a["emailOpens30d"], "webinar_attended": a["webinarAttended"], "source": "Marketing automation"}

    def get_fund_performance(self, fund_ids: list[str]) -> list[dict]:
        rows = [{"fund_id": f["id"], "name": f["name"], "return_1y": f["ret1y"], "return_5y": f["ret5y"], "benchmark_1y": f["benchmark1y"], "benchmark_5y": f["benchmark5y"], "source": "Published fund performance"}
                for f in data.funds() if f["id"] in fund_ids]
        self.audit.record(self.user["id"], "get_fund_performance", {"fund_ids": fund_ids}, "allowed", len(rows), "Published data")
        return rows

    def search_research(self, topics: list[str], purpose: Purpose) -> list[dict]:
        matches = [r for r in data.research() if set(r["topics"]) & set(topics)]
        allowed = [r for r in matches if research_allowed(r, purpose)]
        decision = "filtered" if len(allowed) < len(matches) else "allowed"
        self.audit.record(self.user["id"], "search_research", {"topics": topics, "purpose": purpose}, decision, len(allowed), f"{len(matches) - len(allowed)} withheld for purpose {purpose}")
        return [{"id": r["id"], "title": r["title"], "days_ago": r["daysAgo"], "internal_only": r["audience"] == "internal_only", "source": "Research library"} for r in allowed]

    def get_third_party_ratings(self, fund_ids: list[str], purpose: Purpose) -> list[dict]:
        matches = [r for r in data.ratings() if r["fundId"] in fund_ids]
        allowed = [r for r in matches if rating_allowed(r, purpose)]
        decision = "filtered" if len(allowed) < len(matches) else "allowed"
        self.audit.record(self.user["id"], "get_third_party_ratings", {"fund_ids": fund_ids, "purpose": purpose}, decision, len(allowed), "Vendor licence applied")
        return [{"fund_id": r["fundId"], "rating": r["rating"], "licence": r["licence"], "source": "Licensed ratings feed"} for r in allowed]
