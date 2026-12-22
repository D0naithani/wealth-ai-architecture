"""Entitlement and licensing policy, enforced inside every tool.

The model never decides what it may see. Identity is bound to the session when it is opened
(an OAuth token in production, an environment variable in this prototype); it is never a tool
argument, so a prompt cannot claim to be someone else.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Literal

Purpose = Literal["internal_brief", "external_email"]
COMPLIANCE_ROLES = {"compliance", "compliance_senior"}


class PermissionDenied(Exception):
    """Raised when the bound user may not access a record. Nothing is returned."""


def can_see_advisor(user: dict, advisor: dict) -> bool:
    if user["role"] in COMPLIANCE_ROLES:
        return True
    if user["role"] == "wholesaler":
        return user.get("territory") == advisor["territory"]
    return False


def research_allowed(item: dict, purpose: Purpose) -> bool:
    """Internal-only research may inform an internal brief but never an external message."""
    return item["audience"] == "advisor_use" or purpose == "internal_brief"


def rating_allowed(rating: dict, purpose: Purpose) -> bool:
    """Licensed third-party data follows the vendor licence for the audience."""
    return rating["licence"] == "distribution_permitted" or purpose == "internal_brief"


@dataclass
class AuditEntry:
    at: str
    user_id: str
    tool: str
    args: dict
    decision: Literal["allowed", "denied", "filtered"]
    rows: int
    note: str


@dataclass
class AuditLog:
    """Append-only in this prototype; an immutable store (e.g. object-lock bucket) in production."""
    entries: list[AuditEntry] = field(default_factory=list)

    def record(self, user_id: str, tool: str, args: dict, decision: str, rows: int, note: str) -> None:
        self.entries.append(AuditEntry(datetime.now(timezone.utc).isoformat(), user_id, tool, args, decision, rows, note))  # type: ignore[arg-type]
