# AGENTS.md

Instructions for AI coding agents working in this repository (Claude Code, Codex, Cursor and others). This is the canonical agent file; `CLAUDE.md` only imports it. Put agent instructions here, not there.

## Read first

1. **This file**: commands, hard rules, and the documentation protocol.
2. **[ARCHITECTURE.md](ARCHITECTURE.md)**: the full technical reference. It covers layers, boot sequences, end-to-end flows, API, schema, browser storage keys, metric definitions, timezones, legacy code and known gaps. Claude Code loads it automatically through `CLAUDE.md`; other agents must read it before changing code.
3. [CONTRIBUTING.md](CONTRIBUTING.md) for the add-a-field checklist, commit conventions and manual test steps. [README.md](README.md) for user-facing setup and features.

Together these are meant to give a complete, current picture of the codebase. Keeping them that way is part of every task (see [Keeping the docs current](#keeping-the-docs-current)).

## What this is

TMS is a single-user trading journal and account manager: accounts, strategies, trade journal with screenshots, performance review, calendar, daily-risk caps, a position-size calculator and a pre-trade checklist. It's vanilla JS with ES modules and **no build step**, served by one Express + SQLite process in Docker. If the server isn't there, the same frontend runs on browser IndexedDB.

## Commands

```bash
make up              # dev stack → http://localhost:3001 (repo bind-mounted: refresh for frontend edits;
                     # server/server.js edits restart the server)
make logs            # follow server output       make shell   # shell in the container
make test            # full test suite in a throwaway Node 22 container
docker compose -f compose.dev.yaml run --rm app node --test --test-name-pattern="<test name>" ../tests/<file>.test.mjs
                     # one test file / one test
make help            # every target; add -prod for the production stack (port 3000)
```

- There is no build, lint or format step. Frontend changes are live after a browser refresh.
- Host `cd server && npm test` fails with `ERR_DLOPEN_FAILED` unless `server/node_modules/better-sqlite3` was built for the host Node version. Use `make test`.
- Tests are `node:test` files in `tests/`. Server tests use `tests/helpers/test-server.mjs`, which boots `server.js` against a temp database.

## Architecture in one screen

```
page modules ──► store.js (data cache + notify) ──► db.js (facade) ──► db-http.js → Express /api → SQLite
                                                                   └─► db-idb.js  → IndexedDB
```

- `js/main.js` boots everything, registers hash routes, and re-renders the current page on every store change. Pages rebuild their whole section from `data`.
- `js/db-detect.js` picks the storage mode on every load. A browser that has used the server before gets an error banner instead of a silent switch to its separate IndexedDB copy.
- `server/server.js` runs schema migrations on every boot and serves generic CRUD for five stores: `accounts`, `strategies`, `journals`, `checks`, `trade_plans`. `MAPPERS` convert camelCase ↔ snake_case. `server/data-transfer.js` handles preview-gated backup and import.
- Pure, tested logic lives in `js/*-model.js`, `js/compute.js` and `js/calc.js`. Keep business rules there, not in renderers.
- Six modules are **legacy and unreachable** (`plans.js`, `grading.js`, `discipline.js`, `sop-checklist.js`, `sop-rules.js`, `migrate.js`). Don't extend them; delete them only when asked.

## Rules that break things if ignored

1. **All data access goes through `store.js`.** Page modules never `fetch` or open IndexedDB. Use the `save*`/`delete*` helpers so `notify()` fires.
2. **Every change must work in both storage modes** (server and browser).
3. **Screenshots:** render `x.screenshotPathUrl || x.screenshotPath`; persist only the canonical path (`/uploads/…` or `idb://…`), never a `blob:` URL. The same goes for `exitScreenshotPath`.
4. **A new persisted field needs all 5 places:** `schema.sql`, the migration shim in `server.js`, `MAPPERS`, `FIELDS` + type sets in `server/data-transfer.js`, and the same in `js/backup.js`. Backup import rejects unlisted fields. Full checklist: CONTRIBUTING.md §2.
5. **A journal save is two writes:** the journal, then the account `capital` adjustment (`journal.js` → `reconcileBalance` → `review-model.balanceAdjustments`). If you change result, amount or account semantics, keep that ledger correct and tested.
6. **Rules duplicated across files change together:** the GMT+7 risk day (`server.js`, `compute.js`, `dashboard.accountRisk`) and the cap-state ladder (the same three files). Three metric engines exist with different definitions (ARCHITECTURE.md → Metric definitions); use the one the page already uses, and don't silently change a definition.
7. **UI primitives:** build DOM with `el()` (never `innerHTML` with user data); confirm destructive actions with `confirmDialog()`; navigate with `go()`, never `location.hash`; use `customSelect` for dropdowns inside modals or cards; open forms with `openFormPanel()`, other modals with `openSheet()` and floating menus with `openPopover()`.
8. **Stay vanilla:** no new dependencies, framework, bundler, TypeScript or telemetry without the user's explicit agreement. ARCHITECTURE.md → Out of scope lists features that won't be accepted.
9. **Style through the design system** (ARCHITECTURE.md → Design system). Colours live only in `css/tokens.css`: no colour literals in other CSS or in JS. Every CSS rule sits inside a cascade layer (`layout`, `components`, `pages`); unlayered CSS would override everything. Use the shared classes from `css/components.css` and `css/forms.css` and don't restyle them from a page stylesheet. Theme and density are attributes on `<html>` (`data-theme`, `data-density`), never classes on `<body>`. `tests/design-tokens.test.mjs` fails when a colour pair drops below WCAG AA, so run `make test` after touching tokens.

## Real data: be careful

- The production stack (`make up-prod`, port 3000) holds the user's real trading records in the Docker volume `tms_data`. Develop and test against the dev stack (port 3001, volume `tms-dev_data`).
- Never run `make destroy*`, `make restore*`, `make import-legacy*`, `make update`, or anything that writes to the prod volume without the user's explicit OK.
- `backups/`, `tms.db*`, `uploads/` and `.env` hold real data or local settings and are gitignored. Never commit them.

## Keeping the docs current

**Goal:** an agent that reads only AGENTS.md and ARCHITECTURE.md (plus CONTRIBUTING.md and README.md when relevant) gets a complete and correct picture of the codebase. Documentation is part of every change, not a follow-up.

Before you report any code change as done:

1. **Update every doc the change affects, in the same change set** (table below).
2. **The code is the truth.** If you notice a doc that contradicts the code, even outside your task, fix the doc and mention it to the user.
3. **Maintain ARCHITECTURE.md → Legacy code & known gaps.** Remove an item when you fix it. Add one when you discover a problem you aren't fixing.
4. **Write durable facts.** Name files, functions, routes, keys and commands, not line numbers. Don't paste large code blocks.
5. **One home per fact.** ARCHITECTURE.md holds the technical detail. AGENTS.md summarizes and links. README.md is for end users. CONTRIBUTING.md is for human contributors. `CLAUDE.md` contains only imports.
6. **Update "Last verified"** at the bottom of this file whenever you re-check the docs against the code.

| When you change… | Update |
|---|---|
| A module, route or page (added, renamed, removed) | ARCHITECTURE: File structure, Routing/Pages. README: Pages table if user-visible. AGENTS: architecture summary if layering changes |
| A persisted field or table | ARCHITECTURE: Data model. CONTRIBUTING §2 if the procedure changes |
| An API endpoint | ARCHITECTURE: API |
| Storage detection, save status, sync or caching behavior | ARCHITECTURE: Boot sequences, Storage layer |
| A localStorage/sessionStorage/IndexedDB key or a window event | ARCHITECTURE: Browser storage keys |
| A metric, formula, cap or risk rule, or timezone handling | ARCHITECTURE: Metric definitions, Daily risk, Time and timezones. README if user-visible |
| The backup format or import rules | ARCHITECTURE: Backup and import. README: Backing up |
| Docker, Makefile, env vars or ports | README: commands and settings. ARCHITECTURE: Runtime. AGENTS: Commands |
| Test commands or test infrastructure | AGENTS: Commands. CONTRIBUTING: Testing. ARCHITECTURE: Testing |
| A user-visible feature | README: feature list and Pages table |
| Design tokens, shared components or the shell (sidebar, tab bar, page toolbar) | ARCHITECTURE: Design system. README if user-visible |
| A workflow rule the user gives you for future sessions | AGENTS.md |

## Commits

Conventional Commits (`feat(journal): …`, `fix(server): …`, `docs: …`); branches `feat/…`, `fix/…`, `refactor/…`, `docs/…` off `main`. Include doc updates in the same commit as the code they describe.

---

Last verified against the code: 2026-12-01, with the native-UI redesign commit (`feat(ui): redesign the front end in an Apple-native style`); tests run that day, 114/114 passing via `make test`.
