"""End-to-end over the MCP protocol, using the SDK's in-process client."""
import json

from mcp import Client

from advisor_mcp.policy import AuditLog
from advisor_mcp.server import build_server


def payload(result):
    if result.structured_content is not None:
        sc = result.structured_content
        return sc.get("result", sc) if isinstance(sc, dict) else sc
    return json.loads(result.content[0].text)


async def test_lists_tools_with_descriptions():
    async with Client(build_server("u_priya")) as c:
        tools = await c.list_tools()
        names = {t.name for t in tools.tools}
        assert {"list_my_advisors", "get_advisor_profile", "search_research", "get_third_party_ratings"} <= names
        assert all(t.description for t in tools.tools)


async def test_entitled_call_returns_data():
    async with Client(build_server("u_priya")) as c:
        out = payload(await c.call_tool("get_holdings_and_flows", {"advisor_id": "a1"}))
        assert out["advisor_id"] == "a1" and out["source"] == "Sales data warehouse"


async def test_unentitled_call_returns_denial_not_data():
    audit = AuditLog()
    async with Client(build_server("u_priya", audit)) as c:
        out = payload(await c.call_tool("get_holdings_and_flows", {"advisor_id": "a5"}))
        assert out["error"] == "permission_denied"
        assert "aum_with_firm_m" not in out
    assert audit.entries[-1].decision == "denied"


async def test_identity_is_not_a_tool_argument():
    async with Client(build_server("u_priya")) as c:
        tools = await c.list_tools()
        for t in tools.tools:
            props = (t.input_schema or {}).get("properties", {})
            assert not {"user_id", "user", "role", "territory"} & set(props), t.name
