"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/kisan", "Kisan Price"], ["/air", "Air Quality"], ["/sdg", "SDG Tracker"],
  ["/schemes", "Schemes"], ["/women", "Women & Child"], ["/ask", "Ask"],
];

export default function Nav() {
  const p = usePathname();
  return (
    <header className="top">
      <div className="wrap">
        <Link href="/" className="brand">🇮🇳 Development Pulse</Link>
        <nav>
          {LINKS.map(([h, l]) => (
            <Link key={h} href={h} className={p?.startsWith(h) ? "on" : ""}>{l}</Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
