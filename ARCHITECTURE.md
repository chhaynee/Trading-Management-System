# Architecture

This document describes how the Trading Management System (TMS) is put together: its layers, the end-to-end flows, the data model, and the invariants that keep both storage modes working. Read it before changing code. Most of the project's rules live here, not in the code.

For setup, see [README.md](README.md). For the contribution workflow and checklists, see [CONTRIBUTING.md](CONTRIBUTING.md). AI agents start at [AGENTS.md](AGENTS.md).

---

## High-level overview

TMS is a vanilla-JavaScript **single-page application** with no build step, served by one small Express process or by any static host. The same frontend runs on either of two storage backends:

```
[Server mode]  (normally inside the Docker container — see "Runtime & deployment")
Browser ──► localhost:3000  (Express, server/server.js)
              ├── static      → index.html + css/ + js/ + pages/
              ├── /uploads/*  → screenshot files            (TMS_UPLOADS_DIR)
              ├── /api/data/* → backup export/preview/import (server/data-transfer.js)
              └── /api/:store → CRUD on SQLite via better-sqlite3 (TMS_DB_PATH)

[Browser mode]  (static hosts such as GitHub Pages, or an explicit "browser copy")
Browser ──► static files
              └── IndexedDB "tms-data" inside the browser (records + screenshot Blobs)
```

Frontend layering. Every arrow is a hard boundary:

```
index.html     static shell: sidebar, tab bar, one <section data-page="…"> per page, calculator markup
 └ js/main.js  boot sequence · route table · one global "re-render the current page" subscriber
    ├ router.js       #name/param → shows the matching section, calls its renderer
    ├ page modules    dashboard · accounts · strategies · journal · performance · calendar
    │                 sniper · doctrine · calculator (state/calc/ui)
    │        reads data.*            writes via save*/delete*
    ├ store.js        in-memory `data` cache + subscribe()/notify()
    ├ db.js           adapter facade: timestamps, browser-mode enrichment, screenshot URL resolving
    │   ├ db-http.js  fetch → /api/:store, /api/upload
    │   └ db-idb.js   IndexedDB "tms-data" (+ "screenshots" Blob store, backup snapshot helpers)
    └ data-manager.js + backup.js → /api/data/* (server) or an IndexedDB snapshot (browser)
```

Page modules never know which storage mode is active. They only talk to `store.js`.

---

## Tech choices

| Concern | Choice | Why |
|---------|--------|-----|
| Frontend framework | None (vanilla JS + ES modules) | No build step, no bundler, no upgrade churn |
| Rendering | Each page clears its root and rebuilds it from `data` with `el()` | Simple; no diffing library |
| State management | In-memory `data` cache + pub/sub in `store.js` | Simpler than Redux at this scale |
| Save/connection feedback | `storage-status.js` (`trackSave`, `updateStorageStatus`) | One source for the "Saving… / All changes saved / Connection lost" indicator |
| Routing | Hand-rolled hash router (`js/router.js`) | Works on static hosts, no server config |
| Charts | Hand-rolled SVG | No chart-library dependency, full styling control |
| Styling | Plain CSS: design tokens in `css/tokens.css` plus cascade layers | One source of colour, type and spacing; a page rule always beats a component rule without specificity fights |
| Server | Express + `better-sqlite3` + `multer` | Synchronous SQLite is fast and simple for single-user use |
| Runtime / packaging | Docker + Compose, driven by a `Makefile` | Identical setup on Windows/macOS/Linux; no host Node.js or C++ toolchain; data isolated in a volume |
| Storage (browser mode) | IndexedDB via `js/db-idb.js` | Survives reloads, holds binary screenshots as Blobs |
| Per-device preferences | `localStorage` (see [Browser storage keys](#browser-storage-keys)) | Preferences and drafts, not trading records |

The project deliberately avoids: TypeScript, React, Vite/Webpack, chart libraries, CSS frameworks, ORMs, telemetry. There is no linter, formatter, or build step.

---

## File structure

```
index.html                  # Frontend shell; pages mount into <section data-page="...">; calculator markup is inline
favicon.svg
pages/                      # Static doctrine documents opened from the dashboard's Reference list (blueprint, risk study).
                            # They link tokens, base, components and doctrine.css and follow the theme through theme.js

server/
  package.json              # express, better-sqlite3, multer, cors; scripts: start, dev, test, test:wsl
  schema.sql                # CREATE TABLE IF NOT EXISTS for all five tables (applied on every boot)
  server.js                 # Boot migrations, field MAPPERS, /api/:store CRUD, /api/upload, cap-state helpers
  data-transfer.js          # /api/data/* router: v2 JSON export, preview, transactional import, recovery snapshots

Dockerfile                  # Multi-stage image: base → deps → app → dev | prod (default)
compose.yaml                # Production stack (project `tms`, port 3000, volume tms_data)
compose.dev.yaml            # Development stack (project `tms-dev`, port 3001, repo bind-mounted at /app)
Makefile                    # `make help`: up/down/build/logs/test/backup/restore/... for either stack
.env.example                # Optional overrides (ENV, ports, bind address, Node version)
docker/backup.sh            # → /usr/local/bin/tms-backup: VACUUM INTO snapshot + uploads/ as .tar.gz on stdout
docker/restore.sh           # → /usr/local/bin/tms-restore: stage, verify SQLite header, then swap in

tests/                      # node:test suites (*.test.mjs) + helpers/test-server.mjs (isolated temp DB)

css/                        # One stylesheet per area; all linked from index.html (see "Design system")
  tokens.css                # Design tokens for light and dark (colour, type, space, radius, shadow, motion)
                            # and the cascade-layer order. The only file with colour values
  base.css                  # Reset, element defaults, focus ring, utilities (.num, .profit, .loss, .sr-only)
  layout.css                # App shell: sidebar, compact-shell tab bar and More sheet, page toolbar
                            # (.page-head), .filter-bar, settings popover, connection banner
  components.css            # Shared components: buttons, segmented control, chips/badges, cards, stats,
                            # meters, lists, tables, banners, sheets, alert, popover, lightbox, toast
  forms.css                 # Fields, inputs, selects, switch/checkbox, slider, stepper, swatches,
                            # image upload, checklist editor, the form sheet
  …                         # One per page: dashboard, daily-cap-band, pnl-chart, accounts, strategies,
                            # journal, performance, calendar, sniper, calculator, data-manager
  doctrine.css              # Reading layout for the static documents in pages/ (not linked from index.html)

js/
  main.js                   # Boot, route registration, sidebar + tab bar wiring, global re-render subscriber
  router.js                 # register(), go(), current(), initRouter()
  workspace.js              # Sidebar account switcher, save/connection status line, settings
                            # (appearance, density), connection banner, 30 s heartbeat, "Open browser copy"
  store.js                  # `data` cache, CRUD helpers that call db.js then notify(), derived lookups
  storage-status.js         # Shared save/connection state + trackSave()
  db.js                     # Adapter facade (see "Storage layer")
  db-detect.js              # Chooses 'http' or 'idb' on every page load
  db-http.js                # fetch()-based adapter
  db-idb.js                 # IndexedDB adapter + raw snapshot/atomic-apply helpers for backups
  compute.js                # Browser-mode equivalents of server helpers: SOP grade, cap state, daily P&L
  account-model.js          # Account status/phase/selectability, filtering and sorting (pure)
  review-model.js           # Journal filtering/sorting, signed P&L/R, date helpers, balance reconciliation (pure)
  performance-model.js      # Performance-page summaries and groupings (pure)
  backup.js                 # Portable v2 backups for both modes (create, preview, import)
  data-manager.js           # "Data & backups" sheet UI
  forms.js                  # openFormPanel() form sheet, drafts, field builders, imageUpload
  utils.js                  # el(), formatting, ACCOUNT_TYPES/STATUSES, constants, icons, customSelect,
                            # openSheet, openPopover, confirmDialog, imageLightbox, toast, sparkline/equityCurve
  dashboard.js              # Dashboard (today's risk, metrics, chart, recent trades, strategies, accounts, mini calendar)
  daily-cap-band.js         # Cap-state wording (capStateInfo) and the warning banner in the dashboard's Today card
  pnl-chart.js              # Cumulative P&L chart widget + full-screen sheet
  accounts.js               # Accounts list/detail/form
  strategies.js             # Strategies list/detail/form (+ per-strategy checklist editor)
  journal.js                # Journal table/gallery, detail sheet, entry form, balance reconciliation
  performance.js            # Performance page
  calendar.js               # P&L calendar page + dashboard mini calendar
  sniper.js                 # Sniper Adaptive Flow checklist (localStorage only)
  doctrine.js               # #doctrine/checklist: global checklist editor
  checklist.js              # Reusable checklist editor used by doctrine.js and strategies.js
  state.js, calc.js, ui.js  # Risk calculator (CFD, futures, perps): state (localStorage), pure sizing math, DOM render
  theme.js                  # Appearance: Auto / Light / Dark, applied as html[data-theme]
  plans.js, grading.js, discipline.js, sop-checklist.js, sop-rules.js, migrate.js
                            # LEGACY: not reachable from main.js (see "Legacy code & known gaps")
```

---

## Runtime & deployment (Docker)

Docker is the primary way to run the server. Every Makefile target is a thin wrapper over `docker compose -f <file>`; `make -n <target>` prints the exact commands.

**Image stages** (`Dockerfile`):

| Stage | Contents |
|-------|----------|
| `base` | `node:22-bookworm-slim`, `PORT=3000`, `TMS_DB_PATH=/data/tms.db`, `TMS_UPLOADS_DIR=/data/uploads`, `/data` owned by `node` |
| `deps` | `npm ci`/`npm install --omit=dev`, with a compiler toolchain only as a fallback (better-sqlite3 normally uses a prebuilt binary for Node 22) |
| `app` | `node_modules` at **`/node_modules`**, code at `/app` (root-owned, read-only to the app), runs as `node`, HEALTHCHECK on `HEAD /api/accounts` |
| `dev` | `app` + `tests/`, `NODE_ENV=development`, `node --watch server.js` |
| `prod` | `app` + `NODE_ENV=production`, `node server.js` (the default build target) |

Dependencies live at `/node_modules`, outside `/app`, so the dev stack can bind-mount the repo over `/app` without hiding them; Node finds them by walking up parent directories. The dev stack also lays an empty tmpfs over `/app/server/node_modules` so a host copy (e.g. a Windows-built `better-sqlite3`) can't shadow the image's.

**Configuration** (read by `server/server.js`):

| Env var | Default (no Docker) | In the image |
|---------|---------------------|--------------|
| `PORT` | `3000` | `3000` (published on the host as `TMS_PORT` / `TMS_DEV_PORT`) |
| `TMS_DB_PATH` | `<repo>/tms.db` | `/data/tms.db` |
| `TMS_UPLOADS_DIR` | `<repo>/uploads` | `/data/uploads` |

`/data` is a named volume per stack (`tms_data`, `tms-dev_data`). Screenshot paths stored in the database stay `/uploads/<file>` URLs in every mode; the server maps them onto `TMS_UPLOADS_DIR`. In-app recovery snapshots go to `<TMS_DB_PATH>.backups/`, and the last in-app backup time to `<TMS_DB_PATH>.data-status.json`.

**Stacks:**

| | dev (`compose.dev.yaml`) | prod (`compose.yaml`) |
|---|---|---|
| Host port | `127.0.0.1:3001` | `127.0.0.1:3000` |
| Code | repo bind-mounted at `/app` (live edits) | baked into the image |
| Hardening | none | `read_only` root FS + tmpfs `/tmp`, `cap_drop: ALL`, `no-new-privileges`, `restart: unless-stopped`, rotated logs |

Both publish on loopback only (`TMS_BIND`, default `127.0.0.1`) because there is no authentication, and Docker's port publishing bypasses host firewalls such as ufw.

**Lifecycle:** `init: true` runs tini as PID 1, and the server closes SQLite on `SIGTERM`/`SIGINT`, so `docker stop` is immediate and the WAL is checkpointed into `tms.db`. Schema migrations run on every boot (see [Database schema](#database-schema)), so `make update` is just backup → `git pull` → rebuild → restart.

**Command-line backups:** `tms-backup` takes a consistent snapshot with `VACUUM INTO` (safe while the app is writing) and streams `tms.db` + `uploads/` as a tarball on stdout. `tms-restore` reads one on stdin, unpacks it beside the live data, checks that it contains a real SQLite `tms.db`, and only then swaps it in. The archive layout matches a non-Docker install, which is how `make import-legacy` migrates an old `tms.db` + `uploads/` folder.

---

## Boot sequences

### Server (`server/server.js`, top to bottom)

1. Open `TMS_DB_PATH` with `journal_mode=WAL` and `foreign_keys=ON`.
2. Legacy rename: a `backtests` table becomes `journals`.
3. Execute `schema.sql` (`CREATE TABLE/INDEX IF NOT EXISTS`).
4. Column shims: for each missing column, `PRAGMA table_info` check → `ALTER TABLE … ADD COLUMN`, plus backfills (e.g. `strategy_ids` from `strategy_id`, `pre_grading`, daily-cap defaults 3.0/5.0).
5. Seed 8 default global `checks` if the table is empty.
6. Expire `trade_plans` with status `planned` older than 7 days.
7. Mount `cors()`, `/api/data` (own 150 MB JSON parser), the 2 MB JSON parser, static `/uploads` and `/`, then the CRUD routes.
8. `listen(PORT)` only when run directly (`require.main === module`). Tests `require()` the module and use the exported `app`/`db`.

### Frontend (`js/main.js` → `boot()`)

0. Before any module runs, an inline script in `index.html` sets `data-theme`, `data-density` and `data-sidebar` on `<html>` from localStorage, so the first paint already has the right theme and layout.
1. `initTheme()`, then `initWorkspace()` renders the sidebar's account switcher, status line and settings controls and subscribes them to `store` and `storage-status`.
2. Calculator state (`loadState`), sidebar and tab-bar wiring, focus handling for the More sheet (the sidebar on the compact shell).
3. `initDb()` → `db-detect.createAdapter()`:
   - If `sessionStorage['tms-browser-choice'] === '1'`: browser mode, no probe.
   - Otherwise `HEAD /api/accounts` with a 2 s abort, **on every page load**. OK → `http`.
   - Not OK → `idb`, **unless** this browser has used the server before (`localStorage['tms-known-server']`) or the page is on port 3000/3001 and the network failed. In that case it throws `SERVER_UNAVAILABLE` instead of silently opening a different database.
   - `sessionStorage['tms-mode']` is written for reference only; nothing reads it.
4. `loadAll()` fetches all five stores in parallel. A failing store keeps its previous cache and makes `loadAll()` throw after rendering what it has. The active account is reconciled (see [Accounts](#accounts-and-the-active-account)).
5. Dispatch `tms-data-ready` (the sidebar status line refreshes its backup status).
6. Subscribe the global re-render (sidebar navigation state, current page renderer).
7. `initRouter()` resolves the current hash and renders the page.

Any boot error goes to `showConnectionError()`: a banner with **Retry connection** (clears `tms-browser-choice` and reloads) and **Open browser copy** (confirms, sets `tms-browser-choice`, reloads).

---

## Storage layer

### `store.js`: the only door to data

- `data` holds `accounts`, `strategies`, `journals`, `plans` (from the `trade_plans` store), `checks`, and `activeAccountId`.
- Write helpers: `saveAccount`/`deleteAccount`, `saveStrategy`/`deleteStrategy`, `savejournal`/`deletejournal` (lower-case j), `savePlan`/`deletePlan`/`skipPlan`/`executePlan`, `saveCheck`/`deleteCheck`, `setActiveAccount`. Each one awaits `db`, updates `data`, then calls `notify()`.
- **What gets cached after a save:** `savejournal` caches the adapter's return value (the server's re-read row, or the resolved IndexedDB record). The other save helpers cache **the object you passed in**, after `db.put` stamped `createdAt`/`updatedAt` onto it. Server-side derived fields therefore only appear after the next `loadAll()`, except for journals.
- `deleteStrategy` also rewrites every account and journal that referenced the strategy (one `put` per record), because `strategy_ids` is JSON, not a foreign key.
- Derived lookups: `accountById`, `strategyById`, `activeAccount`, `journalStrategyIds`, `journalHasStrategy`, `strategyStats`, `accountsUsingStrategy`, `globalChecks`, `strategyChecks`.

### `db.js`: adapter facade

- `put()` stamps `updatedAt` (and `createdAt` if missing) on the passed object, then runs the adapter call inside `trackSave()`.
- Browser mode only:
  - `getAll('accounts')` attaches cap-state fields with `compute.enrichAccount`, mirroring the server.
  - `put('journals')` validates `sopChecks` and computes `grade`/`confluenceCount`/`preGrading`, mirroring the server mapper.
  - Journals get `screenshotPathUrl` / `exitScreenshotPathUrl` resolved to `blob:` URLs.
- `uploadScreenshot(file)` returns the canonical path; `resolveScreenshotUrl(path)` returns something an `<img>` can render.

### Field mapping (server mode)

- **Database columns** are `snake_case` (`screenshot_path`, `strategy_ids`); **JS objects** are `camelCase`.
- `server/server.js` has one `MAPPERS[store]` with `toDb`/`fromDb` per store. Arrays and objects are stored as JSON text. Unknown incoming fields are silently ignored by `toDb`.
- Browser mode stores camelCase objects as-is (no mapping, no schema).

> ⚠️ Adding a field touches up to seven places, including **both backup field lists**. Miss those and every backup containing the field is rejected on import. Follow the checklist in [CONTRIBUTING.md](CONTRIBUTING.md#2-adding-a-new-field-to-any-store).

### Screenshots (subtle; read carefully)

Canonical values (what is persisted on a record) depend on the mode:

| Mode | Canonical value | Where the bytes live |
|------|-----------------|----------------------|
| Server | `/uploads/bt-<ts>-<hex>.<ext>` | `TMS_UPLOADS_DIR`, served by Express |
| Browser | `idb://sc-<ts>-<rand>` | Blob in the IndexedDB `screenshots` store |

Display URLs are resolved on read and attached as **sibling fields**: `screenshotPathUrl` (a `blob:` URL in browser mode; absent in server mode) and `exitScreenshotPathUrl`.

**Two invariants:**

1. **Render with `value.screenshotPathUrl || value.screenshotPath`**, never just `screenshotPath` (an `idb://` URI won't render).
2. **Save only the canonical path.** Never round-trip a `blob:` URL into `screenshotPath`. Blob URLs expire on reload and silently poison the row.

Upload flow (`forms.js` → `imageUpload`): drop, paste (armed only while hovering or focusing the dropzone), or pick a file → local preview via `URL.createObjectURL()` → `uploadScreenshot()` (`POST /api/upload`, image/* only, 10 MB; or an IndexedDB Blob put) → the canonical path goes into a hidden input. The form refuses to submit while an upload is in flight or has failed.

Deletion (server): `DELETE /api/journals/:id` collects the row's screenshot paths inside the transaction, and after commit unlinks each file **only if no other journal or plan row still references it** (`deleteUnusedUpload`, with a path-traversal guard). Browser mode deletes the record's `idb://` Blobs directly.

---

## End-to-end flows

### Render loop

Store write → `notify()` → two subscribers:
- `main.js` refreshes the navigation state and re-renders the current route's page.
- `workspace.js` refreshes the account switcher and the status line.

Renderers rebuild their whole section. Page-local UI state (filters, view mode, chart range) lives in module-level variables (`filters` in `journal.js`, `dashFilters` in `dashboard.js`, `accountFilters` in `accounts.js`, …), so it survives re-renders but not reloads.

### Logging or editing a trade (`journal.js` → `openJournalForm`)

1. `openFormPanel` opens a modal. Edits autosave a draft to `localStorage['tms-draft:journal:<id|new>']`. Reopening restores the form fields only, never ids or timestamps.
2. Screenshots upload immediately (see above).
3. On submit:
   - Validate result, date, account and R.
   - `entryDate` = **local midnight** of the chosen date (`review-model.dayBoundary`). An unchanged date keeps the original timestamp.
   - `amount` = non-negative magnitude or `null` for unknown (`journalAmount`).
   - `rAchieved` = magnitude (`be` → 0).
4. `savejournal(obj)` → `PUT /api/journals` → the server maps, validates `sopChecks`, upserts and re-reads; the store caches that row.
5. **Balance reconciliation (a second write):** account `capital` is a stored running balance, not a sum of journals.
   - The form keeps a ledger, `appliedContributions` (account → signed amount already applied).
   - `review-model.balanceAdjustments()` computes the remaining delta per account (handles changed amount, changed account, or deletion).
   - Each step is `saveAccount({ ...account, capital: capital + delta })`.
   - The ledger makes retries within one open form idempotent. Nothing reconciles across sessions (see [known gaps](#known-gaps)).
6. Deleting from the form: `deletejournal` → `DELETE /api/journals/:id`, then the same reconciliation with a target of 0.

### Daily risk and the cap band (dashboard)

`dashboard.accountRisk(active)` recomputes on every render from `data.journals`:
- **Risk day** = the GMT+7 calendar day.
- Today's closed P&L for the active account (`reviewMetrics`).
- Caps = `startingCapital` (falls back to `capital`) × `personalDailyCapPct` (default 3) and `firmDailyCapPct` (default 5).
- State ladder on personal-cap usage: ≥40% `caution`, ≥70% `warning`, ≥90% `breach_imminent`, ≥100% `personal_breached`; firm usage ≥100% → `firm_breached`.
- `riskSummary` always renders for the active account as the **Today** card: today's closed P&L, a state badge, and two meters that put the used amount next to each cap. `daily-cap-band.js` adds a warning banner inside the card only when the state is not `safe`.

The same ladder exists in `server.js` (`computeCapState`, attached to `GET /api/accounts` rows) and `compute.js` (browser mode). The dashboard ignores those attached fields. The risk calculator's "today" meter does read them (`capState`, `personalCapPctUsed`, `personalCapDollars`), so it only refreshes on `loadAll()`.

### Accounts and the active account

- Selectable = status not `passed`/`blown` (`account-model.canSelectAccount`).
- `reconcileActiveAccount()` runs after load and after every account save/delete. It keeps the preferred id if it's still selectable, otherwise picks the first selectable account or `null`. It persists to `localStorage['tms-active-account']`.
- The active account is the default account for new journal entries and is synced into the calculator. Page filters are independent of it.

### Backup and import (`backup.js` + `data-manager.js` + `server/data-transfer.js`)

- **Format:** `{ version: 2, exportedAt, data: { accounts, strategies, journals, trade_plans, checks }, screenshots: { "<canonical path>": "data:<mime>;base64,…" } }`. It includes every record and every stored image, even unused ones.
- **Export:** server → `POST /api/data/export`. Browser → `readRawSnapshot()` (one IndexedDB transaction over 6 stores), normalized to schema defaults and rewritten to portable `/uploads/import-<sha256>.<ext>` names (`preparePortableBackup`). Derived fields (`DERIVED_FIELDS`: cap state, `*Url`) are stripped.
- **Preview:** validates the envelope, field names and types (**unknown fields are rejected**), required fields, duplicate ids, references (strategies, accounts, plans, journals, screenshots), and screenshot base64. It counts `added / identical / conflicts` per store. **Merge** refuses conflicts; **Replace** shows them. It returns `previewToken` = SHA-256 of mode + payload + current data (+ upload hashes on the server).
- **Import:** recomputes the token and refuses if data changed since the preview → saves a full recovery snapshot → applies everything in one transaction.
  - Server: `db.serialize()` + copy of `uploads/` into `tms.db.backups/before-import-*`. New screenshot files are written with `wx` and hash-verified; each inserted row is re-read and compared. On any failure the transaction rolls back and only newly written files are removed.
  - Browser: snapshot into the separate IndexedDB database `tms-recovery-backups`. `applyBackupAtomic` re-checks the snapshot signature inside the write transaction.
- Existing screenshots are **never overwritten or deleted**, even on Replace.
- `POST /api/data/*` with an `Origin` header that differs from the host is rejected with 403.
- After import, `data-manager.js` calls `loadAll()` and dispatches `tms-backup`. The sheet cannot be dismissed while an import is running.

### Connection health and save status

- `trackSave()` wraps every adapter write. Concurrent writes are batched, so one failure stays visible until the batch drains. It drives the sidebar status line ("Saving… / All changes saved / Save failed — retry").
- In server mode, `workspace.js` sends `HEAD /api/accounts` every 30 s. Failure → "Connection lost" + banner (loaded records stay on screen). Recovery → `loadAll()`.

---

## Routing

- `register(name, fn)` in `main.js`; navigate with `go('accounts')` or `go('accounts/<id>')`. **Never** set `location.hash` directly.
- `parseHash` splits on the first `/`: `#strategies/abc123` → `{ name: 'strategies', param: 'abc123' }`. Unknown names fall back to `dashboard`.
- Registered routes: `dashboard`, `accounts[/<id>]`, `strategies[/<id>]`, `journal`, `performance`, `calendar`, `sniper`, `calculator`, `doctrine/checklist` (any other doctrine param redirects to the dashboard).
- **Data & backups is a sheet** (`openDataManager()` from the sidebar's Data & backups row, or from More on the compact shell), not a route.

### Pages

| Route | Module | What it does |
|-------|--------|--------------|
| `#dashboard` | `dashboard.js` | **Today** card (today's closed P&L and both daily caps for the active account as meters, plus the cap banner), performance figures (account + period filters), cumulative P&L chart (`pnl-chart.js`), latest 12 trades, strategy win rates, accounts (Set active), mini calendar, links to the static doctrine pages |
| `#accounts[/id]` | `accounts.js` | Status scope bar, search, filters and sorting (`account-model.filterAccounts`); cards with balance, max-loss and profit-target meters; form with per-type rule fields; detail page with stats, meters, an equity curve and trade thumbnails |
| `#strategies[/id]` | `strategies.js` | Strategy CRUD; detail with `strategyStats`, linked accounts, a cumulative-R curve, the strategy's checklist (read-only) and trade thumbnails (open the journal detail sheet); the form holds the per-strategy checklist editor |
| `#journal` | `journal.js` | Table/Gallery (`localStorage['tms-journal-view']`), search, filters, periods, sorting (`review-model.reviewTrades`); detail sheet with entry/exit screenshots and lightbox |
| `#performance` | `performance.js` | Account/period filters; comparison by instrument, strategy, direction or weekday (`performance-model`); outcome-mix and data-quality panels |
| `#calendar` | `calendar.js` | Month grid of signed daily P&L by **browser-local** day; days with trades are buttons that open a day sheet listing them |
| `#sniper` | `sniper.js` | Self-contained Adaptive Flow checklist; state in `localStorage['tms-sniper-state']`; killzones in GMT+7; tier: Day done (≥3 trades), A+ setup (phases 1–4 + ≥3 premium), Baseline, Building, Skip. Never touches the database |
| `#calculator` | `state.js`/`calc.js`/`ui.js` | Position sizing for three markets, chosen with a switch in the toolbar. **CFD** (XAU/USD): lot = risk$ ÷ (SL pips × $10). **Futures**: contracts = risk$ ÷ (stop ticks × tick value), rounded down; contract presets in `calc.FUTURES_CONTRACTS` (gold, S&P 500, Nasdaq-100 and crude, each with its micro) plus a custom tick. **Perps** (USD-margined, one unit = $1 per point; markets GC, NQ and ES, each remembering its own entry price, stop and leverage): order size in USD = risk$ × entry ÷ stop points, with the opening and stop-out fees counted into the risk; shown with units, stop and take-profit prices, margin, and an estimated liquidation price (isolated margin, 0.5% maintenance) with a warning when the stop lies beyond it. **Risk rule** (`riskRule`, a segmented control above the risk slider): **Fixed %** uses the slider; **Challenge** uses `calc.challengeRisk`: fail line = starting balance × (1 − max loss %), static (it does not trail gains), target = starting balance × (1 + target %), risk = min((balance − fail line) ÷ losses to fail, (target − balance) ÷ R:R) floored to the cent, so one win never overshoots the target (perps fees are not part of that cap, so with fees one capped win can land just short of the target). The fail line and target are rounded to the cent before comparing. Its percentage feeds the market sizing, except that CFD lots are rounded down to 0.01 and the Risk row and Potential profit show what that lot really risks (`calc.calculate` returns `lotFloor`/`lotFloorRisk`); Fixed % is unchanged. At or below the fail line, at or above the target, or when the risk rounds to $0.00, the hero shows "—". The Account limits rows read Fail line and Target with the room left and the amount to go. On entry, syncs balance, rules and the starting balance (`startingCapital`, falling back to `capital`) from the active account. State in `localStorage['rc-state']` |
| `#doctrine/checklist` | `doctrine.js` | Global checklist editor (writes `checks`). Nothing in the UI links to it |

---

## API (server mode only)

| Method | Path | Behavior |
|--------|------|----------|
| GET/HEAD | `/api/:store` | All rows, `created_at DESC`. `accounts` rows are enriched with today's cap state. `journals?grade=A,B,Pre-grading` filters by legacy grade. HEAD is the liveness probe (detection, heartbeat, Docker healthcheck) |
| GET | `/api/:store/:id` | One row (accounts enriched) or 404 |
| PUT | `/api/:store` | Upsert the full object (`id` required) via `INSERT … ON CONFLICT(id) DO UPDATE`; returns the re-read mapped row (not enriched). Journals: if `sopChecks` is present it must contain `rule_1`…`rule_8` (else 400) |
| DELETE | `/api/:store/:id` | 204. Journals: unlink `trade_plans.journal_id` backlinks; plans: unlink `journals.plan_id`; then delete unreferenced screenshot files |
| POST | `/api/upload` | Multipart field `file`, `image/*` only, ≤10 MB → `{ path: '/uploads/…' }` |
| GET | `/api/data/status` | `{ lastBackupAt }` |
| POST | `/api/data/export` | v2 JSON backup as an attachment; records the backup time |
| POST | `/api/data/preview` | `{ payload, mode }` → `{ counts, screenshots, errors, canImport, previewToken }` |
| POST | `/api/data/import` | `{ payload, mode, previewToken }` → recovery snapshot + transactional import; 409 if stale or invalid |

`:store` ∈ `accounts` | `strategies` | `journals` | `checks` | `trade_plans`. JSON body limit: 2 MB for CRUD, 150 MB for `/api/data/*`.

---

## Data model

### Database schema

`server/schema.sql` creates tables for fresh databases. Columns added later are created by the shims in `server/server.js` (`PRAGMA table_info` → `ALTER TABLE … ADD COLUMN`; SQLite has no `ADD COLUMN IF NOT EXISTS`). Never edit production databases by hand.

```sql
accounts(
  id TEXT PK, name NOT NULL, display_name, type NOT NULL, company, account_number,
  capital REAL,            -- current balance; adjusted by journal saves/deletes (see flows)
  starting_capital REAL,   -- basis for P&L and daily caps
  status, tier, phase, risk_appetite,
  rules TEXT(json),        -- { dailyLossPct, maxLossPct, targetPct, maxRiskPct, payoutSchedule, payoutSplit }
  strategy_ids TEXT(json), ea_name, broker, vps,
  personal_daily_cap_pct REAL DEFAULT 3.0, firm_daily_cap_pct REAL DEFAULT 5.0,
  created_at INTEGER, updated_at INTEGER
)

strategies(
  id TEXT PK, name NOT NULL, color, description,
  entry_methods TEXT(json), timeframes TEXT(json), instruments TEXT(json),
  preferred_rr REAL, max_sl_pips REAL, notes, created_at, updated_at
)

journals(
  id TEXT PK,
  strategy_id  FK→strategies SET NULL,   -- mirrors strategy_ids[0]
  strategy_ids TEXT(json),               -- multi-strategy per trade (source of truth)
  account_id   FK→accounts   SET NULL,
  instrument, timeframe, direction ('long'|'short'),
  entry_date INTEGER,                    -- ms; local midnight of the chosen trade date
  result ('win'|'loss'|'be'),
  r_achieved REAL,                       -- magnitude; sign comes from result
  amount REAL,                           -- $ magnitude or NULL (unknown); sign comes from result
  screenshot_path, exit_screenshot_path, description, tags TEXT(json),
  plan_id,                               -- legacy link to trade_plans (no FK)
  sop_checks TEXT(json), grade, confluence_count, pre_grading INTEGER,  -- legacy SOP grading
  created_at, updated_at
)

checks(
  id TEXT PK, scope ('global'|'strategy'), strategy_id FK→strategies CASCADE,
  label, description, must_pass INTEGER, position INTEGER, created_at, updated_at
)

trade_plans(              -- legacy: its UI was removed; kept for backward compatibility and backups
  id TEXT PK, strategy_ids, account_id FK, instrument, timeframe, direction,
  planned_entry, planned_sl, planned_tp, planned_rr, risk_pct, check_results TEXT(json),
  grade, status, journal_id FK→journals SET NULL, premortem, screenshot_path,
  discipline_violation, created_at, updated_at, executed_at
)
```

Account `type` ∈ `prop-challenge`, `prop-instant`, `own-funds`, `ea-robot`, `backtest`. `status` ∈ `active`, `paused`, `passed`, `funded`, `blown`. `phase` (prop-challenge only) ∈ `phase1`, `phase2`, `funded`.

Every journal saved without `sopChecks` (i.e. every journal the current UI writes) gets `pre_grading = 1`, `grade = NULL`.

### Browser mode

IndexedDB database `tms-data` (version 1) has object stores `accounts`, `strategies`, `journals`, `trade_plans`, `checks` (all keyed by `id`) and `screenshots` (`{ id: 'idb://…', blob, mimeType, createdAt }`). Records are camelCase, unmapped. Changing indexes requires bumping `DB_VERSION` in `db-idb.js`. Records may also carry derived sibling fields (`*Url`, cap state) because whole cached objects are written back; backups strip them.

### Metric definitions

There are three shared metric engines with different rules, plus inline calculations in some views. Pick the one that matches the page you're changing:

| Engine | Used by | Rules |
|--------|---------|-------|
| `review-model.reviewMetrics` | Dashboard KPIs, daily risk, strategy cards (win rate, avg R) | Win rate excludes BE; avg R counts BE as 0R, losses without R as −1R, and skips wins without R; P&L treats an unknown amount as 0 |
| `performance-model.performanceSummary/Groups` | Performance page | Unknown amounts are excluded from cash metrics (never 0); expectancy, profit factor, coverage counts |
| `store.strategyStats` | Strategies pages, dashboard profit factor | Older formula: avg of raw `rAchieved`; loss R defaults to 1; profit factor 99 when there are no losses |

Inline calculations outside these engines: `pnl-chart.computePnlData` (dashboard P&L chart: ATH, max drawdown, average win/loss; unknown amount = 0; profit factor 99 when there are no losses), `accounts.renderAccountDetail` (win rate, and an average R over all trades that counts BE as 0R and a loss without R as 0R), and `calendar.aggregateByDay` (daily P&L, best/worst day; unknown amount = 0).

### Browser storage keys

| Key | Where | Purpose |
|-----|-------|---------|
| `tms-known-server` | localStorage | This browser has used the server; blocks a silent fallback to IndexedDB |
| `tms-browser-choice` | sessionStorage | `'1'` = user explicitly opened the browser copy (forces IndexedDB for this tab session) |
| `tms-mode` | sessionStorage | Written by detection; **not read by anything** |
| `tms-active-account` | localStorage | Active account id |
| `tms-draft:<form>:<id\|new>` | localStorage | Unsaved form drafts (not part of backups) |
| `tms-last-backup:<mode>` | localStorage | Browser-mode last backup time |
| `tms-journal-view`, `tms-sidebar-collapsed`, `tms-compact-mode` | localStorage | View preferences: journal table or gallery; sidebar icon rail (`html[data-sidebar]`); compact density (`html[data-density]`) |
| `rc-theme` | localStorage | Appearance: `light` or `dark`. A missing key means Auto (follow the system) |
| `rc-state` | localStorage | Calculator inputs for all three markets and the chosen market (`mode`); the risk rule (`riskRule`), `startBalance` and `lossesToFail`; perps values per market in `perpMarkets` (older saves with `perpEntry`/`perpStop` are upgraded on load) |
| `tms-sniper-state` | localStorage | Sniper checklist ticks, timeframe, trade count |
| `tms-recovery-backups` | IndexedDB | Browser-mode pre-import recovery snapshots |

Window events: `tms-data-ready` (after the first load), `tms-backup` (after a backup or import), `tms-view-preferences` (density changed), `tms-theme` (the resolved theme changed; detail `{ theme, preference }`).

---

## Time and timezones

- Trade dates are day-granular: `entry_date` = local midnight of the date picked in the browser.
- The **risk day** is fixed to GMT+7: `TRADER_TZ_OFFSET_MINUTES = 420` in `server.js` and `compute.js`, and a literal offset in `dashboard.accountRisk`. Sniper killzones also use GMT+7.
- The calendar, journal date filters, performance weekday grouping and period presets use the **browser's local** day.
- These agree when the browser runs in UTC+7 or any zone west of it. In zones east of UTC+7, a trade's local-midnight timestamp falls on the previous GMT+7 day.

---

## Design system

The look follows Apple's Human Interface style: macOS on desktop, iOS on phones. Three rules shape everything:

1. **Data sits on opaque surfaces.** Glass is only for navigation (sidebar, page toolbar, tab bar) and short-lived overlays (popovers, toasts).
2. **Colour is restrained.** One blue accent for interaction; green and red only mean profit and loss (or success and danger). Colour is never the only signal: it comes with a sign, an icon or a word.
3. **Accessibility is part of the tokens.** Text, control and chart colours meet WCAG 2.2 AA, and `tests/design-tokens.test.mjs` fails when a pair drops below its ratio.

### Tokens (`css/tokens.css`)

The only file with colour values. Light is the base theme; dark applies under `html[data-theme="dark"]`.

| Group | Tokens | Use |
|-------|--------|-----|
| Surfaces | `--bg`, `--surface`, `--surface-2`, `--surface-raised`, `--field` | Window, cards, wells, sheets, inputs. Always opaque |
| Fills | `--fill-1` … `--fill-4` | Translucent greys for controls (buttons, tracks, hover) |
| Text | `--text`, `--text-2`, `--text-3`, `--text-disabled`, `--text-on-accent` | 4.5:1 on `--bg` and `--surface` (`--text-3` only on those two) |
| Lines | `--separator`, `--border`, `--control-border` | Hairlines, decorative card outline, input boundary (3:1) |
| Accent | `--accent` (+ `-hover`, `-press`, `-text`, `-soft`), `--focus`, `--danger-fill` | Filled controls, links, focus ring, destructive buttons |
| System colours | `--blue` … `--gray`, each with a `-text` and a `-soft` variant | Vivid = fills, icons, marks. `-text` = AA text ink. `-soft` = tint |
| Trading | `--profit`, `--loss` (+ `-fill`, `-soft`) | P&L text and fills, always with an explicit sign |
| Charts | `--chart-pos/neg/neutral`, `--chart-pos-soft-1..3`, `--chart-neg-soft-1..3`, `--cat-1..8`, `--status-safe/caution/warning/serious/critical`, `--chart-grid/axis/label/crosshair` | `--cat-*` is a fixed-order categorical palette checked for colour-blind separation. Profit/loss and the status ladder always carry a label as well |
| Glass | `--glass-thin`, `--glass-thick`, `--glass-filter`, `--glass-edge`, `--scrim` | Sidebar, toolbar, tab bar, popovers, toasts, backdrops |
| Type | `--font-sans` (SF on Apple devices, Inter elsewhere), `--fs-caption` … `--fs-large-title` | Touch devices get the larger iOS scale automatically |
| Shape, space, motion | `--radius-xs` … `--radius-pill`, `--sp-1` … `--sp-12`, `--control-h`, `--row-h`, `--hit`, `--shadow-1..3`, `--dur-*`, `--ease-*`, `--z-*` | Concentric radii; only floating layers cast shadows |

Account types take their colour from `ACCOUNT_TYPES[type].tone` (prop challenge orange, prop instant blue, own funds green, EA robot purple, backtest teal). Strategy colours are user data (hex strings stored on the record, presets in `STRATEGY_COLORS`) and are shown as a dot on a neutral chip.

### CSS architecture

- **Cascade layers**, declared in `tokens.css`: `reset, tokens, base, layout, components, pages, overrides`. Every rule lives in one layer: `layout.css` in `layout`, `components.css` and `forms.css` in `components`, each page stylesheet in `pages`. Unlayered CSS would beat every layer, so there is none (not even a `<style>` block in `index.html`).
- **No colour literals outside `tokens.css`**, in CSS or JS. No `!important` (the reduced-motion reset is the one exception). No theme-specific rules outside `tokens.css`: a component that needs a different value per theme needs a token.
- **State lives on `<html>`:** `data-theme="light|dark"` (always set by `theme.js`), `data-density="compact"`, `data-sidebar="collapsed"`. An inline script in `index.html` sets them before first paint. `main.js` also toggles `data-scrolled` while the page is scrolled away from its top.
- **Breakpoints:** `max-width: 860px` = compact shell (tab bar, docked sheets); `max-width: 640px` = phone, one column; `pointer: coarse` = touch sizing (44px targets, iOS type scale). Compact density is a desktop-only preference.
- `prefers-reduced-motion`, `prefers-reduced-transparency` and `prefers-contrast: more` are honoured in `base.css` and `tokens.css`.
- **Stylesheet order in `index.html`:** fonts, `tokens`, `base`, `layout`, `components`, `forms`, then the page files.

### Shell (`index.html`, `css/layout.css`, `js/main.js`, `js/workspace.js`)

- **Desktop:** a floating glass sidebar on the left: app icon and name, the account switcher (avatar, name and type of the active account over its balance and the change since the starting balance; a native `<select>` lies invisibly over the identity row, so a click opens the system menu), **Log trade** (the one global way to log a trade), navigation in three groups, the save/connection status line, **Data & backups**, and a settings popover (Appearance: Auto / Light / Dark; Density: Comfortable / Compact). It collapses to an icon rail.
- **Compact shell (≤ 860px):** a floating glass tab bar (Home, Journal, Checklist, Calculator, More) with a detached round Log-trade button. **More** opens the sidebar as a bottom sheet (`inert` + focus trap + Esc). Routes without a tab highlight More.
- **Page toolbar:** every page starts with a sticky `.page-head` (`.page-title`, an optional one-line `.page-sub`, `.page-actions`), usually followed by a `.filter-bar`. It is clear while the page is at its top, so the title sits on the window like a large title. Once content scrolls under it (`html[data-scrolled]`) it turns to glass that runs the full window width, under the floating sidebar.

### Component patterns

Shared classes live in `css/components.css` and `css/forms.css`. Page stylesheets only lay out page-specific structure and never restyle a shared class.

- **Buttons**: `.btn` (grey), `.btn-primary`, `.btn-tinted`, `.btn-ghost` (text), `.btn-ghost-danger`, `.btn-danger`, sizes `-sm` / `-lg`, `.icon-btn`. Exclusive choices use `.segmented`.
- **Chips and badges**: `.chip` / `.badge` with `data-tone`. Trade results are badges with words (Win, Loss, Breakeven).
- **Cards and figures**: flat `.card`; `.stat-group` puts several `.stat` figures in one card; `.meter` shows a used amount next to its limit (`data-state` picks a `--status-*` colour).
- **Lists and tables**: `.list` / `.list-row`; `.table-wrap > table.data-table` with `.num` cells; `.table-stack` turns rows into cards on phones.
- **Feedback**: `.empty-state`, `.banner[data-tone]`, and toasts (a glass pill, `toast()`).
- **Sheets**: every modal is a `.sheet` inside a `.sheet-overlay`: centred on desktop, docked to the bottom on the compact shell. `openSheet()` in `utils.js` builds one with a focus trap, Esc, backdrop close and focus return. `openFormPanel()` in `forms.js` is the form variant (drafts, a dirty check before discarding, Ctrl/⌘+Enter to submit, a sticky footer **outside** the `<form>` whose submit button calls `form.requestSubmit()`).
- **Confirm dialogs** (`confirmDialog()`): a small `.alert`; `danger` uses a red button and focuses Cancel. They replace native `confirm()` everywhere.
- **Popovers** (`openPopover()`): the native Popover API (light dismiss, Esc), positioned next to their anchor.
- **Image lightbox** (`imageLightbox()`): wheel/+/−/0 zoom, drag-pan when zoomed, Esc closes.
- **Dropdowns** (`customSelect` in `utils.js`): a native `<select class="select native-select">` with a `setValue()` helper; `forms.select()` pairs it with a hidden input for `readForm()`.
- **Icons** (`iconSVG(name, size)` / `icon()`): one stroke-drawn set (24px grid, 1.75 stroke, `currentColor`); an unknown name returns `''`.
- Clickable cards and rows go through `makeCardAccessible()` (role, tabindex, Enter/Space).

---

## Coding conventions

The practical checklist is in [CONTRIBUTING.md](CONTRIBUTING.md).

- No framework, no build step: plain ES module `import`/`export`, loaded directly by the browser.
- Styling follows [Design system](#design-system): colours only from `css/tokens.css`, every rule inside a cascade layer, shared classes from `components.css` / `forms.css` (pages don't restyle them).
- Modals go through `openSheet()` (or `openFormPanel()` for forms); floating menus through `openPopover()`.
- No `innerHTML` with user-provided data. Use `el()` from `utils.js` (static SVG strings via `{ html: … }` are fine).
- Page modules never `fetch` or touch IndexedDB directly; everything goes through `store.js` → `db.js`. Exceptions: the storage layer itself, `backup.js`, and the `workspace.js` heartbeat.
- Treat `data.*` as read-only snapshots in page modules: spread into new objects before saving.
- Every change must work in **both** storage modes.
- Screenshots: render `screenshotPathUrl || screenshotPath`, save only the canonical path.
- Destructive actions go through `confirmDialog()`.
- Aim for files under 400 lines, organized by domain (`server.js`, `utils.js`, `journal.js`, `accounts.js`, `pnl-chart.js` and `sniper.js` already exceed it).
- Comments only when the *why* is non-obvious.

---

## Testing

- `make test` runs `node --test ../tests/*.test.mjs` inside a throwaway dev container (Node 22). Single file or test: `docker compose -f compose.dev.yaml run --rm app node --test --test-name-pattern="<name>" ../tests/<file>.test.mjs`.
- `tests/helpers/test-server.mjs` boots `server.js` against a fresh temp DB (`TMS_DB_PATH`) and returns `{ app, db, cleanup }`.
- Coverage: the server API, schema and migrations, upload retention, the backup/import paths (server and browser model), storage detection, save status, active-account rules, the pure models (`account-model`, `review-model`, `performance-model`, `grading`, cap state), the calculator's sizing math (`calc.test.mjs`), and the design tokens (`design-tokens.test.mjs`: WCAG contrast of every text, control and chart colour pair in both themes). The UI modules and the IndexedDB adapter have no automated tests; check them by hand in both modes.
- Host `npm test` only works if `server/node_modules/better-sqlite3` was built for the host's Node version.

---

## Legacy code & known gaps

Keep this list current: remove an item when it's fixed, and add one when you find it.

### Legacy (unreachable from `main.js`)

- `js/plans.js`, `js/discipline.js`, `js/grading.js` (still unit-tested), `js/sop-checklist.js`, `js/sop-rules.js`, `js/migrate.js`. These are the removed trade-plan / SOP-grading UI and the old server→browser migration. They have no styles any more (their CSS went with the redesign). `migrate.js` would fail anyway: it fetches `/api/plans`, but the store is `trade_plans`.
- The `checks` table is still editable (`#doctrine/checklist`, reachable only by URL, and the strategy form). Strategy checks are shown read-only on the strategy detail page; no live flow reads global checks.
- `journal.js` still has plan-linking code (`planId`, `executePlan`, discipline-violation banner) that only `plans.js` could trigger.
- `GET /api/journals?grade=` and the SOP grading columns are kept for old data; the current UI never sends `sopChecks`.
- `trade_plans` is still loaded, backed up and imported.

### Known gaps

1. **Account balance is a stored running total with two writers.** `capital` is changed by the journal form (a second request after the journal write) and by hand in the account form. If a session ends between the two requests, the balance drifts from the journals, and nothing recalculates it.
2. **Daily-cap percentages have no UI.** `personalDailyCapPct`/`firmDailyCapPct` stay at 3/5. The per-type firm rule entered in the account form (`rules.dailyLossPct`) is not used by the daily risk or cap band.
3. **The cap ladder is implemented three times** (`server.js`, `compute.js`, `dashboard.js`). The dashboard uses its own copy, recalculated on every render; the risk calculator reads the copy attached to account rows, which only refreshes on `loadAll()`, so its "today" meter can lag the dashboard after a trade is logged.
4. **Three metric engines plus inline calculations** with different definitions (see [Metric definitions](#metric-definitions)).
5. **Browser-mode store-name checks use `'plans'`** in `db.js` (screenshot resolving) and `db-idb.js` (`del` backlink cleanup), but callers pass `'trade_plans'`, so those branches never run.
6. **Backtest accounts have no fields of their own.** The form used to show Period start/end, Platform, Risk per trade % and Hypothesis without ever saving them; those inputs were removed. Persisting them would need the full add-a-field checklist.
7. **One static page depends on a CDN chart library.** `pages/risk_approach_comparison.html` loads Chart.js from cdnjs for its simulated equity curve, the only chart library in the project (the app draws its own SVG charts). Offline, that page shows no chart. Its colours are read from the design tokens at run time.
8. **Day boundaries differ:** the risk day is GMT+7, but the calendar, filters and performance pages use the browser's local day (see [Time and timezones](#time-and-timezones)).
9. **`store.js` mutates cached records in place** in `deleteAccount`, `deleteStrategy` and `deletePlan`, contrary to the read-only-snapshot rule for page modules.
10. **Strategy colour presets are hex literals** (`STRATEGY_COLORS` in `utils.js`), the one exception to "no colours outside `tokens.css`": the strings are stored on strategy records. They don't adapt to the theme, and some are faint on a light surface (the name always sits next to the dot).
11. **Some definitions live in `title` tooltips** (dashboard and performance figures), which touch devices can't show.
12. **The redesign was checked in Chromium only.** Safari and Firefox were not tested; the settings popover and `openPopover()` use CSS anchor positioning where available and a scripted fallback elsewhere.

---

## Out of scope (won't accept PRs for)

- Multi-user authentication
- Cloud sync between devices (browser mode is intentionally per-browser)
- Real broker API integration
- Live trade execution
- Payment / subscription features
- Telemetry / analytics
