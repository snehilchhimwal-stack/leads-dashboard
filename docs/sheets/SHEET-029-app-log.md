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

What people answer to alerts in the RM / TL app, and their reminders. Created and written by the app (`sales-app/FollowupLog.gs`) on the first
save. Rows are only added; a lead's state is worked out from them. The CRM stays the official record and is never written to.

## Columns / fields

`SA_LOG_HEADERS_` (`sales-app/Config.gs`). `kind`: `done` ("Action done", by the RM or a manager above; `comment` = what was done, `issue`, `own_last_at`), `plan_done` ("Activity done"; `ref` = the activity), `dispute` (`comment` = the reason, `facts` = what the alert was based on, as JSON), `dispute_ok` / `dispute_no`
(`ref` = the dispute, `comment` = the manager's, required), `reminder` (`remind_at`, always 1 hour later), `team_reminder` (a manager's message, one row per RM: `comment`, `remind_at` = 3 hours later, `ref` = one id for all RMs, `leads` = lead ids
separated by `|`), `team_reminder_end` (same `ref`), `team_reminder_mail` / `team_reminder_mail_failed` (same `ref`; the backend's email with the progress, `GS-024`), `reminder_done` (`ref` = the reminder), `reminder_seen` (`ref` = the reminder; the RM's own app showed it once due), `cp_yes` / `cp_no` (`comment` = the sign), `note` (older rows),
`important`, `important_off`, `flash`, `flash_end`, `flash_mail`, `flash_mail_failed`, `flash_off`, `flash_on` (until 2027-01-02, no longer read), or `dev_note` (the comment of a screenshot shared with the developer; the picture is only in the email).

## Data Lifecycle

- **Data Type:** historical, append-only.
- **Retention Period:** TBD - no clean-up yet.
- **Sensitivity:** comment text about clients; employee names and emails.
- **Operational importance:** MEDIUM - the only copy of what was logged in the app.

## Relationships

- **Depends On:** `EXT-001`
- **Used By:** the RM / TL app (`sales-app/`)

## Version / change reference

- 2027-01-02 - kinds `team_reminder_mail`, `team_reminder_mail_failed`, written by the backend, which now also reads this tab. "Mark as important" and flashing are gone: their kinds are no longer read.
- 2026-12-29 - columns `leads` (Remind team) and `facts` (disagreements) added at the end; the app adds them to the tab on the next save.
- 2026-12-29 - created (RM / TL app, Phase 1). Change record `docs/changes/2026-12-29-sales-app-phase-1.md`.
