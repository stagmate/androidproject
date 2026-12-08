#!/usr/bin/env python
"""Local chat page for the dashboard data: ask a question, a local LLM answers from the india-rag tools.

    ollama serve & ollama pull qwen2.5:7b
    python server/chat_server.py                  # open http://127.0.0.1:8767

    POST /api/ask  {"question": "...", "mode": "grounded" | "agent" | "planner", "backend": "ollama" | "claude"}
      -> {"answer", "unverified_numbers", "tools", "mode", "draft", "seconds"}

Binds to 127.0.0.1 only. With the Ollama backend the data, the questions and the model all stay on this machine;
the Claude backend (needs ANTHROPIC_API_KEY) sends the question and the tool facts to the Anthropic API.
INDIARAG_BACKEND sets the default backend (ollama).
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_PROGRESS_BARS", "1")
os.environ.setdefault("TRANSFORMERS_VERBOSITY", "error")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import anthropic  # noqa: E402
import uvicorn  # noqa: E402
from fastapi import FastAPI, HTTPException  # noqa: E402
from fastapi.responses import HTMLResponse  # noqa: E402
from pydantic import BaseModel  # noqa: E402

from agent import genai  # noqa: E402
from agent import claude_backend  # noqa: E402
from agent.local_agent import Planner  # noqa: E402
from indiarag.tools import IndiaTools  # noqa: E402

DEFAULT_MODEL = os.environ.get("INDIARAG_MODEL", "qwen2.5:7b")
OLLAMA_HOST = os.environ.get("OLLAMA_HOST_URL", "http://127.0.0.1:11434")
DEFAULT_BACKEND = os.environ.get("INDIARAG_BACKEND", "ollama")

app = FastAPI(title="india-rag chat", version="0.1.0")
_tools: IndiaTools | None = None


def tools() -> IndiaTools:
    global _tools
    if _tools is None:
        _tools = IndiaTools()
    return _tools


class Ask(BaseModel):
    question: str
    model: str | None = None
    mode: str = "grounded"
    backend: str | None = None


@app.post("/api/ask")
def ask(body: Ask):
    q = body.question.strip()
    if not q:
        raise HTTPException(400, "empty question")
    if len(q) > 500:
        raise HTTPException(400, "question too long (500 characters max)")
    t0 = time.perf_counter()
    if body.mode == "planner":
        p = Planner(tools(), quiet=True)
        ans = p.answer(q)
        res = {"answer": ans, "unverified_numbers": [], "mode": "planner", "draft": None,
               "tools": [{"tool": t["tool"], "args": t["args"]} for t in p.trace if not t.get("error")]}
    elif body.mode in ("grounded", "agent") and (body.backend or DEFAULT_BACKEND) == "claude":
        run = claude_backend.grounded_answer_claude if body.mode == "grounded" else claude_backend.agent_answer_claude
        try:
            res = run(tools(), q, body.model, quiet=True)
        except anthropic.AuthenticationError:
            raise HTTPException(503, "Claude: the API key is missing or invalid. Set ANTHROPIC_API_KEY and restart.")
        except TypeError as e:          # the SDK raises this when no credential is configured at all
            raise HTTPException(503, f"Claude: no API credentials ({e}). Set ANTHROPIC_API_KEY and restart.")
        except anthropic.RateLimitError:
            raise HTTPException(429, "Claude: rate limited after retries. Try again shortly.")
        except anthropic.APIStatusError as e:
            raise HTTPException(502, f"Claude API error {e.status_code}: {e.message}")
        except anthropic.APIConnectionError:
            raise HTTPException(503, "Claude: cannot reach the Anthropic API.")
    elif body.mode in ("grounded", "agent"):
        run = genai.grounded_answer if body.mode == "grounded" else genai.agent_answer
        try:
            res = run(tools(), q, body.model or DEFAULT_MODEL, OLLAMA_HOST, quiet=True)
        except OSError as e:
            raise HTTPException(503, f"Ollama is not reachable at {OLLAMA_HOST} ({e}). Start it with `ollama serve`, "
                                     f"or choose 'No AI (planner)'.")
    else:
        raise HTTPException(400, "mode must be grounded, agent or planner")
    return {**res, "seconds": round(time.perf_counter() - t0, 1)}


@app.get("/health")
def health():
    return {"ok": True, "model": DEFAULT_MODEL, "ollama": OLLAMA_HOST, "default_backend": DEFAULT_BACKEND,
            "claude_model": claude_backend.DEFAULT_MODEL, **tools().index_stats()}


@app.get("/", response_class=HTMLResponse)
def page():
    return (PAGE.replace("__MODEL__", DEFAULT_MODEL).replace("__CLAUDE__", claude_backend.DEFAULT_MODEL)
            .replace("__BACKEND__", DEFAULT_BACKEND))


PAGE = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ask India's development data</title>
<style>
:root{--fg:#1d2433;--muted:#5d6678;--line:#dde2ea;--bg:#f6f8fb;--accent:#1b64be;--warn:#9a5b00;--warnbg:#fff6e5}
*{box-sizing:border-box}body{margin:0;font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--fg);background:var(--bg)}
main{max-width:820px;margin:0 auto;padding:24px 16px 48px}h1{font-size:1.5rem;margin:0 0 4px}.muted{color:var(--muted);font-size:.92rem}
form{display:flex;gap:8px;margin:18px 0 8px}input[type=text]{flex:1;padding:12px 14px;border:1px solid var(--line);border-radius:10px;font:inherit;background:#fff}
button{padding:12px 18px;border:0;border-radius:10px;background:var(--accent);color:#fff;font:inherit;cursor:pointer}button:disabled{opacity:.6;cursor:wait}
.opts{display:flex;gap:16px;flex-wrap:wrap;font-size:.9rem;color:var(--muted)}select{font:inherit;padding:2px 4px}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:14px 0 20px}.chip{background:#fff;border:1px solid var(--line);border-radius:999px;padding:5px 11px;font-size:.88rem;cursor:pointer;color:var(--fg)}
.msg{background:#fff;border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:12px 0}.q{font-weight:600;margin-bottom:6px}
.a{white-space:pre-wrap}.warn{background:var(--warnbg);color:var(--warn);border-radius:8px;padding:8px 10px;margin-top:10px;font-size:.92rem}
details{margin-top:10px;font-size:.88rem;color:var(--muted)}code{font-size:.85rem;background:var(--bg);padding:1px 4px;border-radius:4px}
.err{color:#b3261e}
</style></head><body><main>
<h1>Ask India's development data</h1>
<div class="muted">Answers come from the same data as the India Development Pulse dashboards (NFHS-5/NFHS-4, CPCB AQI, SDG and scheme
analyses). Tools compute every number; an AI model writes the answer: <code>__MODEL__</code> on this machine (Ollama), or Claude
(<code>__CLAUDE__</code>, Anthropic API; the question and facts are sent to Anthropic). Numbers the tools did not return are flagged.</div>
<form id="f"><input id="q" type="text" placeholder="e.g. How has stunting changed in Bihar?" autocomplete="off" required maxlength="500">
<button id="b">Ask</button></form>
<div class="opts"><label>Answer with
<select id="mode"><option value="grounded">AI, grounded in the tools (recommended)</option><option value="agent">AI picks the tools (experimental)</option>
<option value="planner">No AI (rule-based planner, instant)</option></select></label>
<label>Model <select id="backend"><option value="ollama">Local (Ollama)</option><option value="claude">Claude (Anthropic API)</option></select></label></div>
<div class="chips" id="chips"></div>
<div id="log"></div>
</main><script>
const EX=["How has stunting changed in Bihar?","Compare Kerala and Uttar Pradesh on stunting and institutional births","Did Ujjwala work?",
"Which cities see the biggest Diwali spike?","Is there a correlation between women's literacy and child stunting?","What is Bihar's SDG score?",
"Which districts are most like Araria?","How bad is air in Delhi in November?"];
const $=id=>document.getElementById(id);
for(const e of EX){const c=document.createElement('button');c.type='button';c.className='chip';c.textContent=e;c.onclick=()=>{$('q').value=e;ask()};$('chips').append(c)}
function esc(s){return s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function md(s){return esc(s).replace(/\\*\\*(.+?)\\*\\*/g,'<b>$1</b>')}
async function ask(){
  const q=$('q').value.trim(); if(!q) return;
  const box=document.createElement('div'); box.className='msg';
  box.innerHTML='<div class="q"></div><div class="a muted">Thinking… (a local model on a CPU can take up to a minute)</div>';
  box.querySelector('.q').textContent=q; $('log').prepend(box); $('b').disabled=true;
  try{
    const r=await fetch('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q,mode:$('mode').value,backend:$('backend').value})});
    const d=await r.json(); const a=box.querySelector('.a'); a.classList.remove('muted');
    if(!r.ok){a.className='a err';a.textContent=d.detail||'Error';return}
    a.innerHTML=md(d.answer);
    if(d.unverified_numbers&&d.unverified_numbers.length){const w=document.createElement('div');w.className='warn';
      w.textContent='Not found in the data the tools returned: '+d.unverified_numbers.join(', ')+'. Treat these numbers as unreliable.';box.append(w)}
    const det=document.createElement('details');
    det.innerHTML='<summary>How this was answered ('+esc(d.mode)+(d.backend?', '+esc(d.backend):'')+', '+d.seconds+' s)</summary>'+
      (d.tools||[]).map(t=>'<div><code>'+esc(t.tool)+'('+esc(JSON.stringify(t.args))+')</code></div>').join('')+
      (d.draft?'<p><b>Facts from the tools</b></p><div class="a">'+md(d.draft)+'</div>':'');
    box.append(det);
  }catch(e){box.querySelector('.a').className='a err';box.querySelector('.a').textContent=String(e)}
  finally{$('b').disabled=false}
}
$('backend').value='__BACKEND__';
$('f').onsubmit=e=>{e.preventDefault();ask()};
</script></body></html>
"""


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8767)
    a = ap.parse_args()
    uvicorn.run(app, host=a.host, port=a.port, log_level="warning")
