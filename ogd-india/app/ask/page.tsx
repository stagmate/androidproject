"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";

type Trace = { tool: string; args: Record<string, unknown>; error: string | null; ms: number };
type Card = { id: string; title: string; text: string };
type Ai = { answer: string; mode: "grounded" | "agent"; model: string; unverified: string[];
  tools: { tool: string; args: Record<string, unknown> }[]; refused?: boolean };
type Result = {
  question: string; answer: string; plannerAnswer: string; ms: number; trace: Trace[]; cards: Card[];
  ai: Ai | null; aiError: string | null;
  plan: { states: string[]; districts: [string, string][]; cities: string[]; schemes: string[]; indicators: string[] };
};

const EXAMPLES: [string, string[]][] = [
  ["Health & nutrition", ["How has stunting changed in Bihar?", "Which districts in Bihar have the worst stunting?",
    "Which states improved most on institutional births?", "Compare Kerala and Uttar Pradesh on stunting and institutional births"]],
  ["SDGs & schemes", ["What is Bihar's SDG score?", "Which states rank top on SDG 3?", "Did Ujjwala work?",
    "Which Bihar districts gained most from Swachh Bharat?"]],
  ["Air quality", ["Most polluted cities in 2024", "How bad is air in Delhi in November?", "Which cities see the biggest Diwali spike?",
    "Is bad air linked to child respiratory infections?"]],
  ["Insights", ["Is there a correlation between women's literacy and child stunting?", "Which districts are most like Araria?",
    "Is air pollution unequal across cities?", "Tell me about Odisha"]],
];

const CITE = /\[((?:method|indicator|sdg|scheme|state|district|city):[^\]]+)\]/g;

/** Inline markdown used by the planner: **bold** and [card:id] citations. */
function Inline({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  const rx = new RegExp(`\\*\\*(.+?)\\*\\*|${CITE.source}`, "g");
  let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = rx.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[1] !== undefined) parts.push(<strong key={k++}>{m[1]}</strong>);
    else { const id = m[2]; parts.push(<a key={k++} className="badge cite" href={`#card-${m[2]}`} title="Show the card this cites"
      onClick={() => document.getElementById(`card-${id}`)?.setAttribute("open", "")}>{m[2]}</a>); }
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

/** Render the planner's answer: paragraphs, bullet and numbered lists, Insight and Source lines. */
function Answer({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}><Inline text={it} /></li>);
    blocks.push(list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>);
    list = null;
  };
  for (const line of text.split("\n")) {
    const bullet = line.match(/^- (.*)$/), num = line.match(/^\d+\. (.*)$/);
    if (bullet || num) {
      const ordered = !!num;
      if (!list || list.ordered !== ordered) { flush(); list = { ordered, items: [] }; }
      list.items.push((bullet || num)![1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    if (line.startsWith("Source: ")) blocks.push(<p key={blocks.length} className="muted small">{line}</p>);
    else if (line.startsWith("Insight: ")) blocks.push(<p key={blocks.length} className="insight"><Inline text={line} /></p>);
    else blocks.push(<p key={blocks.length}><Inline text={line} /></p>);
  }
  flush();
  return <div className="answer">{blocks}</div>;
}

export default function AskPage() {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const ask = useCallback(async (question: string) => {
    const text = question.trim();
    if (!text) return;
    setQ(text);
    setBusy(true);
    setErr(null);
    window.history.replaceState(null, "", `?q=${encodeURIComponent(text)}`);
    try {
      const r = await fetch(`/api/ask?q=${encodeURIComponent(text)}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setRes(j);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setRes(null);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get("q");
    if (initial) ask(initial);
  }, [ask]);

  const plan = res?.plan;
  const detected = plan ? [
    ...plan.states.map((s) => `state: ${s}`), ...plan.districts.map(([d, s]) => `district: ${d}, ${s}`),
    ...plan.cities.map((c) => `city: ${c}`), ...plan.schemes.map((s) => `scheme: ${s}`), ...plan.indicators.map((i) => `indicator: ${i}`),
  ] : [];

  return (
    <>
      <h1>Ask the data</h1>
      <p className="lede">Ask a question about health, nutrition, SDGs, government schemes or air quality in India. Every number is
        computed from the same data as the dashboards (NFHS-5 2019-21, NFHS-4 2015-16, CPCB daily AQI bulletins). A rule-based
        planner picks the analysis and computes the numbers; Claude (an AI model by Anthropic) writes the answer from them, and
        any number the data did not produce is flagged.</p>

      <form className="askbar" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. How has stunting changed in Bihar?"
          aria-label="Your question" maxLength={500} enterKeyHint="search" />
        <button className="primary" type="submit" disabled={busy || !q.trim()}>{busy ? "Thinking…" : "Ask"}</button>
      </form>

      {err && <div className="notice">{err}</div>}

      {res && (
        <div className="card" aria-live="polite">
          <Answer text={res.answer} />
          {res.ai && res.ai.unverified.length > 0 && (
            <div className="notice small">Not found in the data the tools returned: {res.ai.unverified.join(", ")}. Treat these numbers as unreliable.</div>
          )}
          {res.aiError && <div className="notice small">{res.aiError}</div>}
          <p className="muted small" style={{ marginTop: 8 }}>
            {res.ai && !res.ai.refused
              ? <>Written by Claude ({res.ai.model}) {res.ai.mode === "grounded" ? "from the numbers the planner computed" : "using the data tools"}.
                  AI can make mistakes; check the numbers below.</>
              : "Rule-based answer (no AI)."}
          </p>
          <details className="how">
            <summary className="muted small">How this was answered ({(res.ai?.mode === "agent" ? res.ai.tools.length : res.trace.length)} tool call{(res.ai?.mode === "agent" ? res.ai.tools.length : res.trace.length) === 1 ? "" : "s"}{res.ai ? `, ${res.ai.mode}` : `, ${res.ms} ms`})</summary>
            {res.ai?.mode === "agent" && (
              <>
                <p className="small">Claude chose these tools:</p>
                <ul className="small">{res.ai.tools.map((t, i) => <li key={i}><code>{t.tool}</code> <code className="small">{JSON.stringify(t.args)}</code></li>)}</ul>
              </>
            )}
            {detected.length > 0 && <p className="small">Recognised: {detected.map((d) => <span key={d} className="badge" style={{ marginRight: 4 }}>{d}</span>)}</p>}
            <table>
              <thead><tr><th>Tool</th><th>Arguments</th><th className="num">ms</th></tr></thead>
              <tbody>
                {res.trace.map((t, i) => (
                  <tr key={i}>
                    <td><code>{t.tool}</code>{t.error && <div className="muted small">Error: {t.error}</div>}</td>
                    <td><code className="small">{JSON.stringify(t.args)}</code></td>
                    <td className="num">{t.ms}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {res.ai && !res.ai.refused && res.ai.mode === "grounded" && (
              <>
                <p className="small"><strong>The planner&apos;s rule-based answer</strong> (the facts Claude was given):</p>
                <Answer text={res.plannerAnswer} />
              </>
            )}
          </details>
          {res.cards.length > 0 && (
            <div className="cards-cited">
              <h3>Cited cards</h3>
              {res.cards.map((c) => (
                <details key={c.id} id={`card-${c.id}`}>
                  <summary><span className="badge cite">{c.id}</span> {c.title}</summary>
                  <p className="small muted">{c.text}</p>
                </details>
              ))}
            </div>
          )}
        </div>
      )}

      <h2 style={{ marginTop: 24 }}>Try one of these</h2>
      <div className="grid g2 examples">
        {EXAMPLES.map(([group, qs]) => (
          <div key={group} className="card">
            <h3>{group}</h3>
            <div className="chips">
              {qs.map((x) => (
                <button key={x} type="button" onClick={() => { ask(x); window.scrollTo({ top: 0, behavior: "smooth" }); }}>{x}</button>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="card small muted">
        <h3 style={{ color: "var(--text-primary)" }}>What it can and can't do</h3>
        <ul>
          <li>Understands: one indicator for a place, rankings of states or districts, changes since NFHS-4, comparisons,
            correlations, SDG scores and rankings, scheme outcomes, city air quality, Diwali and seasonal effects, similar districts.</li>
          <li>When the planner recognises the question, Claude only rewrites the planner&apos;s numbers. Otherwise Claude chooses
            the analysis tools itself. Either way, open &quot;How this was answered&quot; to check what it did.</li>
          <li>Your question is sent to Anthropic&apos;s API to write the answer. Answers to the same question are cached.</li>
          <li>Data is from NFHS-5 (2019-21). District data covers only the 21 phase-1 states/UTs. Scheme effects are before/after
            comparisons, not proof of cause.</li>
          <li>The same tools, with semantic search, run as a local agent for Yankee AI (india-rag in the project repository).</li>
        </ul>
      </div>
    </>
  );
}
