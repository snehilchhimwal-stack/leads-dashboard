# 2026-12-29 - RM / TL to-do app, Phase 1

**Request (owner):** a dashboard for RMs and TLs with to-do lists, overdue flashes, follow-up comments, reminders and private logins;
double-click a card to copy its lead ID; compartmentalised code. Phases 2 (TL reminders, disputes) and 3 (trends, pivots, learning) are not built.

**Added:** `sales-app/` (a separate Apps Script project), `SalesAppQueue.gs`, `SalesAppKpi.gs`, their tests, `tests/sales-app-harness.html`
and a CI step. **Unchanged:** every existing email, rule, tab and dashboard file.

**Defaults the owner accepted:** the CRM stays the official record (the app never writes to it); a TL sees only their own team; open leads of
every source; private test first (admins only).

**Why a separate project:** `google.script.run` can call every public function of a web app's own project, and the backend's public
functions send emails and change tabs.

**Status:** not live. Steps in `sales-app/README.md`.
