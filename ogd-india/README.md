# India Development Pulse: five OGD projects

A Next.js app (deployed on Vercel) with five dashboards built on India's open government data.

| Page | What it does | Data |
|---|---|---|
| `/kisan` **Kisan Price Advisor** | Today's mandi prices for a crop, net price after transport from your district, best mandi, trend and 7-day Holt forecast, anomaly flag. Installable PWA on Android. | data.gov.in API: *Current Daily Price of Various Commodities from Various Markets (Mandi)* (live), *Variety-wise Daily Market Prices* (history) |
| `/air` **Air Quality Inequality Tracker** | Worst/cleanest cities, Lorenz curve & Gini of bad-air days, Indo-Gangetic vs rest, Diwali effect, stubble-season spike, AQI vs NFHS-5 health, live CPCB stations | CPCB daily AQI bulletins 2015–2026 (UrbanEmissions compilation), data.gov.in *Real time Air Quality Index* API (live) |
| `/sdg` **SDG Progress Tracker** | 22 indicators → 9 SDGs, NITI-style distance-to-target scores per state, heatmap, NFHS-4→5 progress | NFHS-5 state factsheets, CPCB AQI |
| `/schemes` **Scheme Effectiveness** | 10 schemes' headline outcomes NFHS-4→5 by state and district, gap closed, catch-up quadrants, optional spending CSV → ₹ cr per point | NFHS-4/5 state & district factsheets |
| `/women` **Women & Child Development Lens** | k-means clusters of 341 districts, PCA map, cluster profiles, similar-district finder | NFHS-5 district factsheets (phase 1, 21 states/UTs) |

## Run locally

```bash
cd ogd-india
npm install
npm run dev            # http://localhost:3000
npm test               # unit tests for stats / forecast / geo / SDG scoring
```

Rebuild the static data (`public/data/`) from the raw sources: `npm run data` (needs Python 3 + pandas).

## Configuration (Vercel → Project → Settings → Environment Variables)

| Variable | Purpose |
|---|---|
| `DATA_GOV_IN_API_KEY` | **Required for the live pages.** Free key from data.gov.in → sign in → *My Account*. Without it the public sample key is used, which returns only 10 records per call. |
| `MANDI_RESOURCE_ID`, `MANDI_HISTORY_RESOURCE_ID`, `AQI_RESOURCE_ID` | Override the data.gov.in resource IDs if a dataset is re-published under a new ID. |

Functions run in the Mumbai region (`bom1`, see `vercel.json`) close to data.gov.in.

## Sources & licences

- NFHS-5 factsheets: MoHFW / IIPS; CSV conversion by [pratapvardhan/NFHS-5](https://github.com/pratapvardhan/NFHS-5) (CC BY 4.0)
- CPCB AQI bulletins: compiled by [urbanemissions-info/AQI_bulletins](https://github.com/urbanemissions-info/AQI_bulletins) (data under GODL)
- District centroids: computed from [geohacker/india](https://github.com/geohacker/india) district boundaries (2011)
- Live data: [data.gov.in](https://data.gov.in) under the Government Open Data License – India

The analysis is exploratory. Before/after comparisons don't prove causation, and the SDG targets are this project's stated assumptions.
