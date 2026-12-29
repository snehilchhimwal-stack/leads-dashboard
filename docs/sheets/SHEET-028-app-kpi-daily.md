# SHEET-028 - App_KPI_Daily

| | |
|---|---|
| **Type** | `SHEET-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | Google Sheet, tab `App_KPI_Daily` |
| **Owner** | Snehil |
| **Component Status** | Built, not live yet |
| **Record Status** | Draft |
| **Last Verified** | 2026-12-29 - local suite |

## Purpose / reason to exist

One KPI row per RM per day, for the app's trends. Written by `GS-025`; no reader yet (Phase 3).

## Columns / fields

`SALES_APP_KPI_HEADERS_` (`SalesAppKpi.gs`). Add new columns at the end only.

## Data Lifecycle

- **Data Type:** historical.
- **Retention Period:** TBD - no clean-up yet; decide in Phase 3.
- **Sensitivity:** RM names and counts.
- **Operational importance:** LOW.

## Relationships

- **Depends On:** `EXT-001`, `GS-025`
- **Used By:** `GS-025`

## Version / change reference

- 2026-12-29 - created (RM / TL app, Phase 1). Change record `docs/changes/2026-12-29-sales-app-phase-1.md`.
