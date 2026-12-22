"""Grounding check for model drafts: every figure in a draft must come from tool output.

A "figure" is a number presented as a fact: a percentage, a money amount, a decimal value or
basis points. Incidental numbers ("20 minutes", "next 2 weeks") are not graded.
"""
from __future__ import annotations

import json
import re

FIGURE = re.compile(r"\$\s?(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s?(?:%|bps|[MB]\b|bn\b|million|billion)|(\d+\.\d+)")
ANY_NUM = re.compile(r"-?\d+(?:\.\d+)?")


def _norm(n: str) -> str:
    n = n.lstrip("-")
    return n.rstrip("0").rstrip(".") if "." in n else n


def figures_in(text: str) -> set[str]:
    return {_norm(next(g for g in m.groups() if g)) for m in FIGURE.finditer(text)}


def grounded(draft: str, tool_outputs: list) -> dict:
    """Returns {'ok': bool, 'ungrounded': [...]}: figures in the draft that no tool returned."""
    known = {_norm(n) for n in ANY_NUM.findall(json.dumps(tool_outputs))}
    ungrounded = sorted(f for f in figures_in(draft) if f not in known)
    return {"ok": not ungrounded, "ungrounded": ungrounded}
