# GS-024 - SalesAppQueue.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `SalesAppQueue.gs` |
| **Owner** | Snehil |
| **Component Status** | Built, not live yet |
| **Record Status** | Draft |
| **Last Verified** | 2026-12-29 - local suite |

## Purpose / reason to exist

Prepares the RM / TL app's to-do list (`sales-app/README.md`): every open lead of every RM, all sources, why it needs action, and the
emails' own Suggested Follow-up. Runs in the backend because it needs the shared lead rules; the app is a separate project that only reads
the result.

## Responsibilities

- `urgent` in `App_Queue` ignores planned follow-ups; the app removes those on each load (`saPlanned_`). The KPI count already leaves them out.
- `suggestion` is built from the RM's own entries only (`salesAppOwnHistoryGs_`); `team_suggestion` from everybody's.
- `SALES_APP_TLS_`: the managers whose teams are in the app (now Rajkumar Ombase's, with the TL and TM below; `[]` = everyone). Same list as `SA_TLS_` in the app.
- `salesAppBuildQueueGs_`: 7-day rows plus Opportunity+ pipeline rows, one copy per RM and lead (the newest), closed leads left out.
- `salesAppDueReasonGs_`: below Opportunity, the emails' own checks and priority (`computeSlaFlags_`, `primaryIssueGs_`: 5 / 10 calls, not
  the pilot's 2 / 4); Opportunity and above, nothing logged for 24 hours; otherwise the CRM follow-up date has passed. "Urgent" (flashes in
  the app) = any of these except Inactive-RM Lead Added, Behind on Today's Calls and Stuck 48h+.
- `salesAppWriteQueueGs_`: writes `App_Queue`. An empty leads read keeps the last good list.

## Trigger schedule

`setupSalesAppQueueTrigger()`: hourly, does nothing outside 08:00-21:59 IST. Refuses when the project already has 20 triggers. Takes no
script lock, so it can never make an email job skip.

## Failure / error behaviour

An error fails the run (visible in Executions) and leaves the previous list. Suggestions stop after 4 minutes; the leads are still listed.

## Not live until pasted

Paste into the live Apps Script project, then follow `sales-app/README.md`.

## Validation

`Tests_SalesAppQueue.gs`; the contract with the app (columns, name keys) by `tests/sales-app-harness.html`.

## Relationships

- **Depends On:** `GS-001`, `GS-002`, `GS-004`, `GS-005`, `GS-011`, `GS-012`, `GS-023`, `GS-025`, `SHEET-001`, `SHEET-027`
- **Used By:** `GS-025`, `SHEET-027`

## Version / change reference

- 2026-12-29 - created (RM / TL app, Phase 1). Change record `docs/changes/2026-12-29-sales-app-phase-1.md`.
