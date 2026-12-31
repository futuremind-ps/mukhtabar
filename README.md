# Mukhtabar · مختبر

**The Arabic-first medical lab system. Samples, results and reports without the paper chase.**

Mukhtabar is a free, open-source, Arabic-first (RTL) full-stack application by
[FutureMind Technologies](https://futuremind.ps). It covers the test catalog with age/sex reference ranges, panels, orders with insurance splits, barcode-coded samples, result flagging with critical-value escalation, delta checks, Westgard-lite QC, turnaround analytics and a patient result portal.

> Record-keeping only — not diagnosis or medical advice. Flags support lab staff review; critical values require notifying the physician and logging the escalation before validation. Reference ranges must be configured and validated by each lab.

## Features

- Test catalog with per-age/sex reference ranges and critical thresholds
- Panels with discount pricing; orders split between insurance and patient
- Barcode-coded samples with a strict lifecycle (collected → reported / rejected with reason)
- Result entry with automatic flagging, delta check vs previous result, and validation
- Critical-value alerts: validation is blocked until physician notification is acknowledged and logged
- QC with Westgard-lite rules (1-3s, 2-2s, R-4s, 4-1s, 10x, 1-2s warning)
- Turnaround-time analytics: average/median, within-24h %, rejection %, overdue samples
- Patient portal by report code + phone showing validated results only, printable Arabic report with QR
- Dashboard, CSV reports (UTF-8 BOM), notifications log, audit log

## Tech stack

- React 19 + Vite + TypeScript (strict), Arabic-first RTL UI, installable PWA
- Express 4 + TypeScript (strict) API
- SQLite via Node's built-in `node:sqlite` (WAL mode, foreign keys, versioned migrations)
- Auth: scrypt password hashing + HS256 signed tokens; per-tenant data isolation
- Pure, dependency-free domain engine with unit tests + API integration tests
- CSV exports with UTF-8 BOM (Arabic renders correctly in Excel)
- Notifications are a **log-only** channel abstraction — nothing is ever claimed sent
- Audit log for sensitive actions

## Quick start

```bash
npm install
npm run dev        # API on :4000, web on http://localhost:5173
```

Demo account (fictional seeded data): `demo@mukhtabar.app` / `demo1234`
Public page: `/results/mukhtabar-demo`

Production:

```bash
npm run build
JWT_SECRET="$(openssl rand -hex 32)" SEED_DEMO=0 npm start
# or: docker compose up --build
```

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `4000` | API port |
| `DB_PATH` | `data/mukhtabar.db` | SQLite file |
| `JWT_SECRET` | dev default | **Set a long random value in production** |
| `SEED_DEMO` | `1` | `0` disables the fictional demo seed |

## Tests

```bash
npm run typecheck
npm test
npm run build
```

## Honest limitations (v0.1)

- One lab per account; no staff roles/permissions yet (single owner login)
- No analyzer/machine integration (ASTM/HL7) — results are entered manually in v0.1
- Seeded reference ranges are typical textbook values for demo only; each lab must validate its own
- Notifications are log-only; critical alerts are in-app + log, no SMS/call is placed
- Patient portal uses report code + phone (convenience auth, rate-limited), not strong identity verification
- Single SQLite file suits one lab/small chain; tokens in localStorage — serve over HTTPS

## License

MIT — see [LICENSE](LICENSE). Built with care in Palestine 🇵🇸
