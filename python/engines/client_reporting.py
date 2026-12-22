"""Institutional client reporting: Brinson-Fachler attribution and a commentary verifier.

Figures are calculated here, never generated. Narrative (Claude in production) is checked by
`verify_commentary` before release: every %, bps figure, sector claim and direction must match.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass


@dataclass
class SectorEffect:
    sector: str
    allocation: float
    selection: float
    interaction: float
    total: float


@dataclass
class Attribution:
    portfolio_return: float
    benchmark_return: float
    active_return: float
    allocation: float
    selection: float
    interaction: float
    sectors: list[SectorEffect]
    top_contributor: SectorEffect
    top_detractor: SectorEffect


def attribute(rows: list[dict]) -> Attribution:
    """Weights and returns in %; effects in % (×100 = bps). Effects sum exactly to active return."""
    rb = sum((x["wb"] / 100) * x["rb"] for x in rows)
    rp = sum((x["wp"] / 100) * x["rp"] for x in rows)
    sectors = []
    for x in rows:
        dw = (x["wp"] - x["wb"]) / 100
        a = dw * (x["rb"] - rb)
        s = (x["wb"] / 100) * (x["rp"] - x["rb"])
        i = dw * (x["rp"] - x["rb"])
        sectors.append(SectorEffect(x["sector"], a, s, i, a + s + i))
    ordered = sorted(sectors, key=lambda e: -e.total)  # stable, like the reference
    return Attribution(rp, rb, rp - rb, sum(e.allocation for e in sectors), sum(e.selection for e in sectors),
                       sum(e.interaction for e in sectors), sectors, ordered[0], ordered[-1])


def _round(x: float) -> int:
    return math.floor(x + 0.5)  # Math.round semantics


def _bps(pct: float) -> int:
    return _round(pct * 100)


def _r2(x: float) -> float:
    return _round(x * 100) / 100


def draft_commentary(a: Attribution, client_name: str, period: str) -> str:
    direction = "outperformed" if a.active_return >= 0 else "underperformed"
    return " ".join([
        f"In {period}, the portfolio returned {_r2(a.portfolio_return):.2f}% against {_r2(a.benchmark_return):.2f}% for the benchmark, and {direction} by {abs(_bps(a.active_return))} bps.",
        f"Stock selection contributed {_bps(a.selection)} bps and sector allocation {_bps(a.allocation)} bps, with {_bps(a.interaction)} bps from interaction.",
        f"The largest contribution came from {a.top_contributor.sector} ({_bps(a.top_contributor.total)} bps), while {a.top_detractor.sector} detracted {abs(_bps(a.top_detractor.total))} bps.",
        f"We will discuss positioning for the coming quarter with {client_name} at the next review.",
    ])


def verify_commentary(text: str, a: Attribution) -> dict:
    """Checks every figure and claim. Unverifiable numbers fail: the default is distrust."""
    claims = []
    pcts = [_r2(v) for v in (a.portfolio_return, a.benchmark_return, abs(a.active_return))]
    bps_facts = {f for v in (a.active_return, a.selection, a.allocation, a.interaction, *(s.total for s in a.sectors)) for f in (_bps(v), abs(_bps(v)))}
    for m in re.finditer(r"(-?\d+(?:\.\d+)?)\s?(%|bps)", text):
        v = float(m[1])
        ok = any(abs(p - v) <= 0.005 for p in pcts) if m[2] == "%" else _round(v) in bps_facts
        claims.append({"text": m[0], "ok": ok})
    if lead := re.search(r"largest contribution came from ([A-Za-z]+)", text, re.I):
        claims.append({"text": f"largest contribution: {lead[1]}", "ok": lead[1].lower() == a.top_contributor.sector.lower()})
    if det := re.search(r"([A-Za-z]+) detracted", text, re.I):
        claims.append({"text": f"{det[1]} detracted", "ok": det[1].lower() == a.top_detractor.sector.lower()})
    if d := re.search(r"\b(outperformed|underperformed)\b", text, re.I):
        claims.append({"text": d[1], "ok": (d[1].lower() == "outperformed") == (a.active_return >= 0)})
    return {"claims": claims, "ok": bool(claims) and all(c["ok"] for c in claims)}
