# 2026-12-22 - Leads import v8 (wasted-lead checks) and the 7-day-only readers

User: "now i have to check for leads that are being wasted" (unassigned, Not Updated > 30 min, not Opportunity yet, not
moving towards a visit), then "can we not have a same sql query for both, with extra columns?" -> "yes merge into v8 and
make the code change". Plan and agreed definitions: `Presales Team/WASTED_LEADS_PLAN.md` (outside this repo).

## sql/coefficient_leads_import_v8.sql = v7 + 7 columns + 2 row scopes (DRAFT, not in Coefficient)
- New `row_scope` values: **Unassigned** (digital CRM lead, last 7 days, open, no assignment / presales RM / active claim;
  RM blank) and **Meta pool** (fb_ad_leads still at is_added 0 or 77 with no CRM lead; lead_id blank, `pool_id` set).
- New columns at the end: `current_stage_at`, `is_digital`, `first_assigned_at`, `is_primary_row`, `pool_id`,
  `pool_status`, `pool_campaign` (73 columns in all).
- Full run in Metabase 22 Dec (all windows as in Coefficient): 44-46 s; 7 days 7,389 rows / 5,107 leads, Pipeline 2,145,
  Unassigned 228, Meta pool 133; one primary row per lead; transcript columns still fill.
- MySQL gotcha found: an `EXISTS` subquery inside the same `CASE` as a `ROW_NUMBER()` returned false for every row; the
  `is_primary_row` check uses a `LEFT JOIN unowned` instead (comment in the SQL).

## Readers: only '7 days' rows (must be LIVE before v8 goes into Coefficient)
Before this change every reader dropped only `row_scope` Pipeline rows, so v8's new rows would have reached the emails
(Not Updated leads with no RM) and the dashboard counts.
- `Core.gs`: new `isSevenDayScopeRowGs_` ('7 days' or blank, or no row_scope column); `splitPipelineRowsGs_` now returns
  `{ rows, pipelineRows, otherRows }` - `rows` = 7-day rows only, `pipelineRows` unchanged, `otherRows` = Unassigned /
  Meta pool. Every email (`readLeadsTab_`) and the movement snapshot go through it.
- `js/core-fetch-and-render.js`: twin - the dashboard keeps only '7 days' / blank rows.
- `CycleReport.gs`: the assignment count keeps only '7 days' / blank rows.
- `Tests_Core.gs`: 7 new assertions. Local headless run: 5,341 passed, 0 failed (5,334 before).
- Nothing reads `otherRows` yet - the wasted-lead tab / email checks are the next phase.

## Deploy order
1. Paste `Core.gs`, `CycleReport.gs`, `Tests_Core.gs` into the live Apps Script project (bulk hash check first -
   `test/match-live-gs.py`); run the Core tests live. Push the dashboard (`js/core-fetch-and-render.js`).
2. Only then paste v8 into the `leads` Coefficient import and refresh; check row counts per `row_scope` and that the
   transcript columns fill.
