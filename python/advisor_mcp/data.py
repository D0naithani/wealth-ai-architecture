"""Loads the shared fictional dataset from /data (the same files the demo site uses).

In production these reads are parameterised queries against Snowflake secure views and the
research index; the tool contracts and policy checks stay the same.
"""
from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path

DATA_DIR = Path(os.environ.get("ADVISOR_MCP_DATA", Path(__file__).resolve().parents[2] / "data"))


@lru_cache(maxsize=None)
def load(name: str) -> dict:
    return json.loads((DATA_DIR / f"{name}.json").read_text(encoding="utf-8"))


def users() -> list[dict]:
    return load("firm")["users"]


def user(user_id: str) -> dict:
    found = next((u for u in users() if u["id"] == user_id), None)
    if not found:
        raise KeyError(f"Unknown user {user_id}")
    return found


def advisors() -> list[dict]:
    return load("distribution")["advisors"]


def research() -> list[dict]:
    return load("distribution")["research"]


def funds() -> list[dict]:
    return load("firm")["funds"]


def ratings() -> list[dict]:
    return load("firm")["thirdPartyRatings"]
