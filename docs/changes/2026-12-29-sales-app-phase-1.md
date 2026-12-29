# 2026-12-29 - RM / TL to-do app, Phase 1

**Request (owner):** a dashboard for RMs and TLs with to-do lists, overdue flashes, follow-up comments, reminders and private logins;
double-click a card to copy its lead ID; compartmentalised code. Phases 2 (TL reminders, disputes) and 3 (trends, pivots, learning) are not built.

**Added:** `sales-app/` (a separate Apps Script project), `SalesAppQueue.gs`, `SalesAppKpi.gs`, their tests, `tests/sales-app-harness.html`
and a CI step. **Unchanged:** every existing email, rule, tab and dashboard file.

**Defaults the owner accepted:** the CRM stays the official record (the app never writes to it); a TL sees only their own team; open leads of
every source; private test first (admins only).

**Why a separate project:** `google.script.run` can call every public function of a web app's own project, and the backend's public
functions send emails and change tabs.

**Same day, before the first list was built (owner request):** only Yash Sharma (TL) and the RMs of that team, in the list, the KPIs and the
sign-in (`SALES_APP_TLS_` / `SA_TLS_`); and "Share screenshot with dev" - the page takes its own picture, the person adds a comment, and it
is emailed to the developer (new permission: send email as the app's owner; at most 10 a day each, 40 in all).

**Status:** not live. Steps in `sales-app/README.md`.
