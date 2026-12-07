"""End-to-end: start the MCP server over stdio like Yankee AI would, list tools and call two."""
import asyncio
import json
import sys
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

from indiarag.tools import TOOL_SCHEMAS

SERVER = Path(__file__).resolve().parent.parent / "server" / "mcp_server.py"


def test_mcp_stdio_roundtrip():
    async def run():
        params = StdioServerParameters(command=sys.executable, args=[str(SERVER)])
        async with stdio_client(params) as (r, w):
            async with ClientSession(r, w) as s:
                await s.initialize()
                listed = await s.list_tools()
                names = {t.name for t in listed.tools}
                assert names == {t["name"] for t in TOOL_SCHEMAS}
                schema = next(t for t in listed.tools if t.name == "rank_places").inputSchema
                assert "indicator" in schema["required"]
                res = await s.call_tool("get_indicator", {"place": "Kerala", "indicator": "infant mortality"})
                out = json.loads(res.content[0].text)
                assert out["nfhs5"] == 4.4 and out["entity"] == "Kerala"
                res = await s.call_tool("search_development_knowledge", {"query": "how are SDG scores calculated", "k": 3})
                out = json.loads(res.content[0].text)
                assert out["results"][0]["id"] == "method:sdg"
    asyncio.run(run())


def test_http_tool_server():
    from fastapi.testclient import TestClient

    sys.path.insert(0, str(SERVER.parent))
    import http_tool_server

    c = TestClient(http_tool_server.app)
    assert len(c.get("/v1/tools").json()["tools"]) == len(TOOL_SCHEMAS)
    r = c.post("/v1/tools/rank_places", json={"arguments": {"indicator": "stunting", "order": "worst", "n": 3}}).json()
    assert r["results"][0]["name"] == "Meghalaya"
    assert "error" in c.post("/v1/tools/get_indicator", json={"arguments": {"place": "Atlantis", "indicator": "imr"}}).json()
    assert c.get("/health").json()["cards"] == 880


def test_planner_routes_and_cites():
    from agent.local_agent import Planner
    from indiarag.tools import IndiaTools

    p = Planner(IndiaTools(), quiet=True)
    ans = p.answer("Which districts in Bihar have the worst stunting?")
    assert p.trace[-1]["tool"] == "rank_places" and p.trace[-1]["args"]["state"] == "Bihar"
    assert "Sitamarhi" in ans and "Source:" in ans
