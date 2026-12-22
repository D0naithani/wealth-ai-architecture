"""Client risk rating & case management (reference logic for the Salesforce design).

In production the weights below live in Salesforce custom metadata (Risk_Factor_Weight__mdt,
Risk_Band_Rule__mdt) and scoring runs in an invocable Apex service; this module is the
executable specification those components are tested against.
"""
from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from typing import Literal, Optional

Band = Literal["Low", "Medium", "High"]
BANDS: list[Band] = ["Low", "Medium", "High"]

CONFIG = {
    "version": "RR-2027.1",
    "country": {"US": 0, "offshore_centre": 20, "high_risk_jurisdiction": 35},
    "pep": 25,
    "occupation": {"low": 0, "medium": 10, "high": 20},
    "sow_unverified": 20,
    "complex_products": 10,
    "per_alert": 5,
    "alert_cap": 20,
    "adverse_media": 25,
    "entity": 5,
    "bands": {"medium": 25, "high": 50},
    "review_cycle_months": {"Low": 36, "Medium": 24, "High": 12},
    "sla_days": {"Low": 30, "Medium": 20, "High": 10},
}


@dataclass
class Rating:
    client_id: str
    score: int
    band: Band
    factors: list[tuple[str, int]]
    floor_applied: Optional[str]
    review_cycle_months: int
    review_due: bool
    days_overdue: int


def _js_round(x: float) -> int:
    """Math.round semantics (half up), to match the reference engine."""
    import math
    return math.floor(x + 0.5)


def rate_client(c: dict, cfg: dict = CONFIG) -> Rating:
    f: list[tuple[str, int]] = []

    def add(code: str, pts: int) -> None:
        if pts:
            f.append((code, pts))

    add("GEO", cfg["country"].get(c["country"], 20))
    add("PEP", cfg["pep"] if c["pep"] else 0)
    add("OCC", cfg["occupation"][c["occupationRisk"]])
    add("SOW", 0 if c["sourceOfWealthVerified"] else cfg["sow_unverified"])
    add("PRD", cfg["complex_products"] if c["productComplexity"] == "complex" else 0)
    add("ALR", min(cfg["alert_cap"], c["alerts90d"] * cfg["per_alert"]))
    add("ADM", cfg["adverse_media"] if c["adverseMedia"] else 0)
    add("ENT", 0 if c["type"] == "individual" else cfg["entity"])

    score = sum(p for _, p in f)
    band: Band = "High" if score >= cfg["bands"]["high"] else "Medium" if score >= cfg["bands"]["medium"] else "Low"
    floor = None
    if c["pep"] and band != "High":
        band, floor = "High", "PEP status sets a High floor"
    elif c["adverseMedia"] and band == "Low":
        band, floor = "Medium", "Adverse media sets a Medium floor"

    cycle = cfg["review_cycle_months"][band]
    cycle_days = _js_round(cycle * 30.4)
    return Rating(c["id"], score, band, f, floor, cycle, c["lastReviewDaysAgo"] > cycle_days, max(0, c["lastReviewDaysAgo"] - cycle_days))


# ---------------- Cases ----------------

CaseType = Literal["EDD", "PERIODIC_REVIEW", "ALERT_REVIEW"]
CaseStatus = Literal["open", "in_review", "pending_approval", "closed"]
PREPARER_ROLES = {"operations", "wealth_advisor"}
APPROVER_ROLES = {"compliance", "compliance_senior"}


@dataclass
class Case:
    id: str
    client_id: str
    type: CaseType
    band: Band
    status: CaseStatus
    opened_at: datetime
    due_at: datetime
    reason: str
    preparer_id: Optional[str] = None
    approver_id: Optional[str] = None
    outcome: Optional[str] = None
    history: list[tuple[str, str, str]] = field(default_factory=list)  # (by, action, note)


def case_triggers(c: dict, r: Rating, open_cases: list[Case]) -> list[CaseType]:
    def has(t: str) -> bool:
        return any(x.client_id == c["id"] and x.type == t and x.status != "closed" for x in open_cases)

    out: list[CaseType] = []
    if r.band == "High" and not has("EDD"):
        out.append("EDD")
    if r.review_due and not has("PERIODIC_REVIEW"):
        out.append("PERIODIC_REVIEW")
    if c["alerts90d"] >= 2 and not has("ALERT_REVIEW"):
        out.append("ALERT_REVIEW")
    return out


def open_case(c: dict, r: Rating, case_type: CaseType, now: datetime, seq: int) -> Case:
    return Case(f"CASE-{seq:04d}", c["id"], case_type, r.band, "open", now, now + timedelta(days=CONFIG["sla_days"][r.band]),
                case_type.replace("_", " ").lower(), history=[("system", "Case opened", "")])


class WorkflowError(Exception):
    pass


def transition(cs: Case, action: str, user: dict, *, note: str = "", outcome: Optional[str] = None) -> Case:
    """Maker-checker workflow. Raises WorkflowError with the reason when an action is not allowed."""
    if action == "start_review":
        if cs.status != "open":
            raise WorkflowError("Only open cases can be picked up.")
        if user["role"] not in PREPARER_ROLES:
            raise WorkflowError(f"{user['title']} cannot prepare cases.")
        return replace(cs, status="in_review", preparer_id=user["id"], history=[*cs.history, (user["name"], "Review started", note)])
    if action == "submit_for_approval":
        if cs.status != "in_review":
            raise WorkflowError("Case must be in review.")
        if user["id"] != cs.preparer_id:
            raise WorkflowError("Only the preparer can submit this case.")
        if not outcome:
            raise WorkflowError("Choose a recommended outcome.")
        if len(note.strip()) < 15:
            raise WorkflowError("Add a rationale of at least 15 characters.")
        return replace(cs, status="pending_approval", outcome=outcome, history=[*cs.history, (user["name"], f"Submitted: recommend {outcome}", note)])
    if action in ("approve", "return"):
        if cs.status != "pending_approval":
            raise WorkflowError("Case is not awaiting approval.")
        if user["role"] not in APPROVER_ROLES:
            raise WorkflowError(f"{user['title']} is not an approver.")
        if user["id"] == cs.preparer_id:
            raise WorkflowError("Maker-checker: the preparer cannot approve their own case.")
        if cs.band == "High" and user["role"] != "compliance_senior":
            raise WorkflowError("High-risk cases need senior compliance approval.")
        if action == "return":
            if len(note.strip()) < 10:
                raise WorkflowError("Say what needs fixing (10+ characters).")
            return replace(cs, status="in_review", history=[*cs.history, (user["name"], "Returned to preparer", note)])
        return replace(cs, status="closed", approver_id=user["id"], history=[*cs.history, (user["name"], f"Approved: {cs.outcome}", note)])
    raise WorkflowError(f"Unknown action {action}")
