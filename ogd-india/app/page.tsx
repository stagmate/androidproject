import Link from "next/link";

const PROJECTS = [
  { href: "/kisan", tag: "Live · data.gov.in API", title: "Kisan Price Advisor",
    body: "Today's mandi prices for any crop, the trend, a 7-day forecast and the best mandi to sell at after transport cost. Installable on Android." },
  { href: "/air", tag: "CPCB bulletins 2015–2026 + live", title: "Air Quality Inequality Tracker",
    body: "Which cities breathe the worst air, how unequal exposure is, the Diwali and stubble-burning effects, and how air links to child health." },
  { href: "/sdg", tag: "NFHS-5 + CPCB", title: "SDG Progress Tracker",
    body: "22 indicators mapped to the SDGs, scored on distance to target for every state, with progress since NFHS-4." },
  { href: "/schemes", tag: "NFHS-4 → NFHS-5", title: "Scheme Effectiveness",
    body: "Did Saubhagya, Swachh Bharat, Ujjwala, PM-JAY, Jan Dhan and Mission Indradhanush move outcomes? Gap closed by state and district; add spending to get cost per point." },
  { href: "/women", tag: "NFHS-5 districts", title: "Women & Child Development Lens",
    body: "Cluster 341 districts on sex ratio, anaemia, schooling, child marriage, institutional births and stunting, and find districts that look alike." },
  { href: "/ask", tag: "All of the above", title: "Ask the data",
    body: "Type a question in plain English. A rule-based planner runs the right analysis over the same data and answers with exact numbers and cited sources." },
];

export default function Home() {
  return (
    <>
      <h1>India Development Pulse</h1>
      <p className="lede">Five projects, and a question box, built on India's open government data (OGD Platform India and the surveys and bulletins it republishes).
        Each page explains its sources and methods and has a table view of every chart.</p>
      <div className="grid g2 hub">
        {PROJECTS.map((p) => (
          <Link key={p.href} href={p.href} className="card">
            <div className="tag">{p.tag}</div>
            <h2 style={{ marginTop: 4 }}>{p.title} →</h2>
            <div className="muted">{p.body}</div>
          </Link>
        ))}
      </div>
    </>
  );
}
