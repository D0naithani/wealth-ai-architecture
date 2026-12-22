"""MCP server exposing the advisor tools.

Run over stdio for a desktop client (e.g. Claude Desktop) or any MCP host:

    ADVISOR_MCP_USER=u_priya python -m advisor_mcp.server

In production the server runs behind the firm's MCP gateway, and the user comes from the
verified OAuth token for the session, not from an environment variable.
"""
from __future__ import annotations

import os
from typing import Literal

from mcp.server.mcpserver import MCPServer

from .policy import AuditLog, PermissionDenied
from .tools import AdvisorTools

INSTRUCTIONS = (
    "Tools for preparing wholesaler meetings with financial advisors. Results are already filtered "
    "to the signed-in user's coverage and data licences. Cite the `source` of every fact you use. "
    "Use purpose='external_email' when drafting anything an advisor will read."
)


def build_server(user_id: str, audit: AuditLog | None = None) -> MCPServer:
    tools = AdvisorTools(user_id, audit)
    server = MCPServer(name="larkspur-advisor-intelligence", instructions=INSTRUCTIONS, version="1.0.0")

    def guard(fn, *args):
        try:
            return fn(*args)
        except PermissionDenied as e:
            return {"error": "permission_denied", "message": str(e)}

    @server.tool(description="List the financial advisors in your coverage.")
    def list_my_advisors() -> list[dict]:
        return tools.list_my_advisors()

    @server.tool(description="Profile, interests and last-meeting date for one advisor in your coverage.")
    def get_advisor_profile(advisor_id: str) -> dict:
        return guard(tools.get_advisor_profile, advisor_id)

    @server.tool(description="Assets with the firm, 90-day net flows and funds held, for one advisor in your coverage.")
    def get_holdings_and_flows(advisor_id: str) -> dict:
        return guard(tools.get_holdings_and_flows, advisor_id)

    @server.tool(description="30-day marketing engagement summary for one advisor in your coverage.")
    def get_engagement(advisor_id: str) -> dict:
        return guard(tools.get_engagement, advisor_id)

    @server.tool(description="Published 1-year and 5-year performance for the given fund ids.")
    def get_fund_performance(fund_ids: list[str]) -> list[dict]:
        return tools.get_fund_performance(fund_ids)

    @server.tool(description="Research matching topics. purpose='external_email' excludes internal-only documents.")
    def search_research(topics: list[str], purpose: Literal["internal_brief", "external_email"]) -> list[dict]:
        return tools.search_research(topics, purpose)

    @server.tool(description="Licensed third-party fund ratings, filtered by the vendor licence for the purpose.")
    def get_third_party_ratings(fund_ids: list[str], purpose: Literal["internal_brief", "external_email"]) -> list[dict]:
        return tools.get_third_party_ratings(fund_ids, purpose)

    return server


def main() -> None:
    user_id = os.environ.get("ADVISOR_MCP_USER")
    if not user_id:
        raise SystemExit("Set ADVISOR_MCP_USER (e.g. u_priya). In production identity comes from the session token.")
    build_server(user_id).run()


if __name__ == "__main__":
    main()
