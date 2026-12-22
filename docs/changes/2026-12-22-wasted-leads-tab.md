# 2026-12-22 — Wasted_Leads tab, MySQL comparison history, Ops Checklist reminders

Owner decisions (22 Dec): all regions' wasted leads go in ONE email to Snehil first (region CHs later, once he is
confident); Snehil is the fallback owner for leads with no region (all Meta pool leads); build the tab and keep a history
of every time it differs from MySQL; add the "visit not logged" list; do NOT build the email checks yet — remind him weekly
in the [Ops Checklist] email, together with the dashboard card.

- **`WastedLeads.gs` (new):** `buildWastedLeadsNow` rebuilds `Wasted_Leads` from the leads tab (import v8, every row scope):
  summary with the MySQL count beside each check, region × check, RM × check, then one line per wasted lead (ids, region,
  project, RM, TL, stage, dates, who is accountable — never customer name, phone or comment text). Checks 1a, 1b, 2 (TL/RM
  wait split), 3a, 3b, 4a, 4n "visit in comment / call, not logged", 4b — definitions in
  `Presales Team/WASTED_LEADS_PLAN.md` §4. Rebuilt hourly by `emailJobWatchdog` (EmailInfra.gs; its own trigger was refused - 20-trigger limit). Sends no email.
- **`sql/wasted_leads_check_counts_v1.sql` (new):** Coefficient import into `Wasted_Leads_MySQL` (check, leads, counted_at).
  Each run appends a `Wasted_Leads_History` row for every check whose sheet and MySQL counts differ (4a is compared as 4a + 4n).
- **`OpsChecklistRunner.gs`:** `OPS_PENDING_BUILD_REMINDERS_GS_` — "still to build" lines in every weekly email (email
  checks, dashboard card), not counted as issues.
- Tests: `Tests_WastedLeads.gs` (new, 25 assertions incl. no customer name / no comment text in the tab) + 2 in
  `Tests_OpsChecklistRunner.gs`. Full suite 5,366 passed, 0 failed.

Deploy: paste `WastedLeads.gs`, `Tests_WastedLeads.gs`, `OpsChecklistRunner.gs`, `Tests_OpsChecklistRunner.gs`,
`Tests_RunAll.gs` into the live Apps Script project; run `buildWastedLeadsNow` once (the watchdog rebuilds it hourly after that).
Owner: add the Coefficient import of `sql/wasted_leads_check_counts_v1.sql` into a new tab `Wasted_Leads_MySQL`, refreshed
on the same schedule as `leads`.

## Update 2026-12-22 (evening): owner email + CH accountability

- Unowned leads (row_scope Unassigned) are now "CH of <region>" for every check they are in; a lead with no region (Meta pool) is
  "Fallback owner (Snehil)". Owner: "only the CH of region".
- The wasted-leads email is built: ALL regions in ONE email to Snehil (`chLevelEmailGs_`) at the 10:00 / 13:00 / 17:00 slots. No
  trigger of its own (20-trigger limit): `emailJobWatchdog` calls `wastedLeadsHourlyNow`, which rebuilds the tab and sends the
  newest due slot once per day (Script Properties `WASTED_LEADS_EMAIL_SENT_<day>_<hour>`). A slot stays sendable until the next
  one starts. `sendWastedLeadsEmailNow` sends one immediately (test). Region CH emails: later, reminded weekly.

