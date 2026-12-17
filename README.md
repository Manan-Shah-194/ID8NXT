# Morning Ops — Service Usage Dashboard

A lightweight, zero-dependency Node.js API and operations dashboard built for an operations lead's 10-minute morning triage across 8 services and 30 days of telemetry (`service-usage.json`).

## Run in One Command

Requires **Node.js 20+** (no `npm install` needed):

```bash
npm start
```

Then open [http://localhost:3000](http://localhost:3000).

## Run Tests

```bash
npm test
```

## What It Includes

- **HTTP API (`src/server.js`)**:
  - `GET /api/usage?service=&from=&to=&search=` — returns cleaned records, KPIs, daily trend, per-service scorecard, automated degradation alerts, and a data quality report.
  - `GET /api/health` — service health check.
- **Morning Triage UI (`public/`)**:
  - **Needs Attention**: Automatically flags degrading services (e.g. `search` error rate jumping from ~0.63% to ~2.70% and p95 latency spiking from ~239 ms to ~1,059 ms) with a one-click **Inspect** button.
  - **4 Decision KPIs**: Error rate, avg/peak p95 latency, total requests, and total spend (plus cost per 1M requests).
  - **Filters**: Service selector, date range (`From` / `To` + `7d` / `14d` / `30d` presets), and text search across service, region, and date.
  - **Interactive 30-Day Trend Chart**: Switch between Error Rate, p95 Latency, Cost, and Requests with hover tooltips.
  - **Service Scorecard & Telemetry Log**: Clickable service rows and a collapsible **Data quality** drawer.

## Data Rough Edges Handled (`src/data.js`)

1. **Exact duplicate**: Removed the duplicate `2026-10-12` `payments-api` record (`requests: 92895, errors: 280`).
2. **Casing mismatch & conflicting duplicate**: Normalized `service` names to lowercase and resolved the `2026-10-19` `Payments-API` conflict against the canonical `payments-api` record, surfacing the dropped row in the Data Quality report.
3. **Negative cost**: Excluded `cost_usd: -130.28` (`search` on `2026-10-09`) from spend totals instead of letting it artificially reduce total cost.
4. **Null latency**: Excluded `p95_ms: null` (`media-resize` on `2026-10-05`, `auth-api` on `2026-10-15`) from latency averages instead of coercing to `0`.
5. **Missing service-day gap**: Flagged `web-gateway` missing `2026-10-19` in the Data Quality report.

## What I'd Change With More Time

- **Investigate the `Payments-API` / `web-gateway` swap**: On `2026-10-19`, the dropped `Payments-API` row (`588k` requests, `46ms` p95, `$147.03`) matches `web-gateway`'s normal traffic profile, while `web-gateway` is missing that exact day. With upstream confirmation, I would add a heuristic/re-mapping rule rather than dropping it.
- **Persistent storage & streaming ingestion**: Move from loading a static JSON file into memory to SQLite/Postgres with scheduled ingestion and per-service SLO thresholds.
