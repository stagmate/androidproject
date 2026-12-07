#!/usr/bin/env python
"""MCP (Model Context Protocol) server exposing the india-rag tools to Yankee AI.

Transport is stdio: Yankee AI (or any MCP-capable agent host) launches this process locally, so
there is no listening port. Register it in the agent host's MCP configuration, e.g.

    {
      "mcpServers": {
        "india-development": {
          "command": "/abs/path/to/python",
          "args": ["/abs/path/to/india-rag/server/mcp_server.py"],
          "env": {"DATA_GOV_IN_API_KEY": "optional, enables the two live tools"}
        }
      }
    }
"""
from __future__ import annotations

import inspect
import json
import sys
import typing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from mcp.server.fastmcp import FastMCP  # noqa: E402

from indiarag.tools import TOOL_SCHEMAS, IndiaTools  # noqa: E402

tools = IndiaTools()
mcp = FastMCP("india-development")


def _register(name: str, description: str):
    method = getattr(tools, name)
    sig = inspect.signature(method)
    hints = typing.get_type_hints(method)

    def fn(**kwargs) -> str:
        return json.dumps(tools.call(name, kwargs), ensure_ascii=False)

    fn.__name__ = name
    fn.__signature__ = sig.replace(return_annotation=str)
    fn.__annotations__ = {**{k: v for k, v in hints.items() if k != "return"}, "return": str}
    mcp.add_tool(fn, name=name, description=description)


for t in TOOL_SCHEMAS:
    _register(t["name"], t["description"])

if __name__ == "__main__":
    mcp.run()  # stdio
