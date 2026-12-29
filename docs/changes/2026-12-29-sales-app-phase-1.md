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

**After the first private test (owner decision):** 42 of the 52 flashing leads already had a CRM follow-up still to come. Such a lead no longer
flashes until that time passes; with no contact for 7 days its card says "Follow-up is on <date>. No contact in the last 7 days." The emails
are unchanged.

**Also asked for by the owner:** the TL can stop the flashing of one RM or one lead (it stays off until a manager turns it on; the leads stay
listed and still count as overdue; the RM sees who stopped it), a "Team leads" tab with every lead of the team, and filters (RM, stage, issue,
CRM follow-up missed / to come, client contact: not connected = called but no call connected, project, source).

**Status:** private test, first deployed 2026-12-29. Steps in `sales-app/README.md`.
