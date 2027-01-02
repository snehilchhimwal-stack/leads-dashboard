# SHEET-027 - App_Queue

| | |
|---|---|
| **Type** | `SHEET-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | Google Sheet, tab `App_Queue` |
| **Owner** | Snehil |
| **Component Status** | Built, not live yet |
| **Record Status** | Draft |
| **Last Verified** | 2026-12-29 - local suite |

## Purpose / reason to exist

The RM / TL app's to-do list. Rewritten by every build of `GS-024`; read by the app (`sales-app/Queue.gs`). Do not edit by hand.

## Columns / fields

`SALES_APP_QUEUE_HEADERS_` (`SalesAppQueue.gs`), read by header name. Rows whose `built_at` differs from the first row's are ignored.
`data_at` = when the CRM data was imported; `issue_since` = since when the issue is listed without a break (carried over from the previous list,
so do not clear this tab by hand); `team_suggestion` and `cp_flag` are for managers only and the app never sends them to an RM. `own_work_at` (last column) = the RM's newest CRM entry or call; it makes a lead of a team reminder count as done.

## Data Lifecycle

- **Data Type:** operational, fully replaced on every build.
- **Retention Period:** until the next build.
- **Sensitivity:** lead IDs, RM names and suggested next steps; names of other RMs (`team_suggestion`, `cp_flag`); no client name, phone or comment text.
- **Operational importance:** MEDIUM - without it the app has no list; nothing else reads it.

## Relationships

- **Depends On:** `EXT-001`, `GS-024`
- **Used By:** `GS-024`

## Version / change reference

- 2026-12-29 - created (RM / TL app, Phase 1). Change record `docs/changes/2026-12-29-sales-app-phase-1.md`.
