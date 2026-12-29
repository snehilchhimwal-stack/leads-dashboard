# SHEET-029 - App_Log

| | |
|---|---|
| **Type** | `SHEET-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | Google Sheet, tab `App_Log` |
| **Owner** | Snehil |
| **Component Status** | Built, not live yet |
| **Record Status** | Draft |
| **Last Verified** | 2026-12-29 - local suite |

## Purpose / reason to exist

Follow-up comments and reminders people record in the RM / TL app. Created and written by the app (`sales-app/FollowupLog.gs`) on the first
save. Rows are only added; a lead's state is worked out from them. The CRM stays the official record and is never written to.

## Columns / fields

`SA_LOG_HEADERS_` (`sales-app/Config.gs`). `kind`: `note` (maybe with `remind_at`) or `reminder_done` (`ref` = the note's id),
`flash_off` / `flash_on` (a manager; no `lead_id` = every lead of that RM), or `dev_note` (the comment of a screenshot shared with the developer; the picture is only in the email).

## Data Lifecycle

- **Data Type:** historical, append-only.
- **Retention Period:** TBD - no clean-up yet.
- **Sensitivity:** comment text about clients; employee names and emails.
- **Operational importance:** MEDIUM - the only copy of what was logged in the app.

## Relationships

- **Depends On:** `EXT-001`
- **Used By:** the RM / TL app (`sales-app/`)

## Version / change reference

- 2026-12-29 - created (RM / TL app, Phase 1). Change record `docs/changes/2026-12-29-sales-app-phase-1.md`.
