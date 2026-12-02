# Sales Core

A generic, white-label sales CRM you can "dress" onto any business. One codebase; each business gets
its own database + website, and everything business-specific lives in **one config file** and in the
**Settings screen** — never in code.

* **Database & security** — Supabase (Postgres) with forced row-level security on every table, 2FA,
  permissions by role (never by person), append-only audit log, soft delete through manager approval.
* **App** — one self-contained `index.html` (strict CSP), Hebrew/RTL first, works on phone.
  Screens: dashboard + targets, clients list (mine/all, new leads by month), client card (custom fields,
  timeline, notes, tasks, meetings, deals, messages), pipeline board (drag), team calendar, my tasks,
  public self-booking page, full Settings.
* **Server functions** — invite user, lead intake webhook (dedupes by phone), automation runner,
  send WhatsApp/email from the card. Every automation and integration starts **OFF**, with a test mode.
* **Setup tool** — `tools/new-business.mjs` turns a config file into a running system.

## Quick start

```bash
cd web && npm install && cd ..
# 1. see it with sample data (no server needed)
node web/build.mjs --demo businesses/example-clinic.json --out web/dist/demo && open web/dist/demo/index.html
# 2. check a new business config
node tools/new-business.mjs validate businesses/example-clinic.json
# 3. full local test (needs Postgres + Playwright's Chromium)
./tests/run.sh
# 4. create the real thing (see docs/SETUP.md)
node tools/new-business.mjs deploy businesses/<slug>.json --dry-run
```

## Layout

| Path | What |
|---|---|
| `supabase/migrations/` | schema, security, business logic, helpers |
| `supabase/functions/` | Edge Functions (Deno) |
| `businesses/*.json` | one file per business (no secrets, enforced) |
| `tools/new-business.mjs` | validate / sql / local / deploy |
| `web/` | the app (`build.mjs` → single `index.html` + `_headers`) |
| `tests/` | SQL security tests, config tests, UI smoke test |
| `docs/` | setup guide (Hebrew), what was generalised from the original system |
