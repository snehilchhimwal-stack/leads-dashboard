# GS-025 - SalesAppKpi.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `SalesAppKpi.gs` |
| **Owner** | Snehil |
| **Component Status** | Built, not live yet |
| **Record Status** | Draft |
| **Last Verified** | 2026-12-29 - local suite |

## Purpose / reason to exist

Saves one KPI row per RM per day (`App_KPI_Daily`), because `Movement_Log` keeps only 7 days. Phase 1 saves; Phase 3 will show trends.

## Responsibilities

`salesAppKpiRowsGs_` counts the facts from `GS-024`; `salesAppWriteKpisGs_` replaces today's block at the bottom of the tab and never
touches earlier days. The Opportunity rate uses 7-day leads only: pipeline rows are Opportunity+ by definition.

## Trigger schedule

None - called by `GS-024`'s hourly build.

## Failure / error behaviour

An error fails the build's run after the list itself was written.

## Not live until pasted

Paste together with `SalesAppQueue.gs`.

## Validation

`Tests_SalesAppKpi.gs`.

## Relationships

- **Depends On:** `GS-002`, `GS-024`, `SHEET-028`
- **Used By:** `GS-024`, `SHEET-028`

## Version / change reference

- 2026-12-29 - created (RM / TL app, Phase 1). Change record `docs/changes/2026-12-29-sales-app-phase-1.md`.
