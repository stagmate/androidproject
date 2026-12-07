import "./globals.css";
import type { Metadata, Viewport } from "next";
import Nav from "@/components/Nav";

export const metadata: Metadata = {
  title: "India Development Pulse — OGD dashboards",
  description: "Five open-data projects on India's development: mandi prices, air quality, SDGs, scheme outcomes and women & child development.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Kisan Price" },
};
export const viewport: Viewport = { themeColor: "#1b64be", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Nav />
        <main className="wrap">{children}</main>
        <footer className="wrap">
          Data: <a href="https://data.gov.in" target="_blank" rel="noreferrer">Open Government Data Platform India</a> (live
          mandi prices &amp; CPCB real-time AQI), NFHS-5 factsheets (MoHFW/IIPS; CSV by pratapvardhan/NFHS-5, CC BY 4.0), CPCB
          daily AQI bulletins (compiled by UrbanEmissions.info, GODL). Analysis is exploratory; check the original sources before relying on it.
        </footer>
      </body>
    </html>
  );
}
