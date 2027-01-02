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
- `SALES_APP_TLS_`: the managers whose teams are in the app (`[]` = every team, since 2027-01-02). Same list as `SA_TLS_` in the app. Who may sign in is decided in the app (`SALES_APP_TEAMS`), not here.
- `salesAppBuildQueueGs_`: 7-day rows plus Opportunity+ pipeline rows, one copy per RM and lead (the newest), closed leads left out.
- `not_read` (queue column): what of the lead was not read yet; such a lead has no issue, advice or activity. If the whole import is not fully read, the last list is kept (`leadsReadStopGs_`, `EmailInfra.gs`).
- `salesAppCurrentRmRowsGs_`: a lead is listed for the RM the CRM has it assigned to (import column `crm_assigned_rm`), whoever claimed it; without the column, as before.
- `salesAppDueReasonGs_`: below Opportunity, the emails' own checks and priority (`computeSlaFlags_`, `primaryIssueGs_`: 5 / 10 calls, not
  the pilot's 2 / 4); Opportunity and above, nothing logged for 24 hours; otherwise the CRM follow-up date has passed. "Urgent" (overdue in
  the app) = any of these except Inactive-RM Lead Added, Behind on Today's Calls and Stuck 48h+.
- `salesAppFlagsGs_` (owner, 2027-01-02): in the app, the 3-hour and 4-hour limits count working hours only (9 AM-7 PM IST, every day) and start again with the
  RM's own call (import column `last_rm_call_at`), even without a comment. The 24-hour and 48-hour limits are unchanged, and the emails keep their own clock.
  A lead nobody is assigned to still shows for every RM who claimed it: by design, until it is a confirmed customer.
- `salesAppReminderMailsGs_` (owner, 2027-01-02): a manager's "Remind team" in the app runs for 3 hours (`App_Log`, kind `team_reminder`). After an automatic build with
  CRM data from after that, the manager gets one email: progress per person, and the lead IDs without a CRM entry or call from the RM since (`own_work_at`) that are still
  open with them. Also when all are done; not when the manager ended it early. Once per reminder (`team_reminder_mail` is written first); after a failed send up to 3 tries
  and an ops alert. Follows `TEST_MODE_OVERRIDE_EMAIL_`. Reminders that end at night are reported after the first build of the morning.
- `salesAppWriteQueueGs_`: writes `App_Queue`. An empty leads read keeps the last good list.

## Trigger schedule

None of its own (the project is at 20 of 20). `buildSalesAppQueueScheduled()` is the last step of every `emailJobWatchdog` run (`GS-004`, every
30 minutes), after everything about emails, in its own try/catch, and not started more than 10 minutes into a run. It does nothing outside
08:00-21:59 IST, and keeps the last list when the import is caught mid-refresh: a leads, calls or transcripts tab is empty, or fewer than half
of the last list's leads are read (for up to 2 hours). Takes no script lock, so it can never make an email job skip.

## Failure / error behaviour

An automatic run that fails is only logged (Executions > `emailJobWatchdog`); by hand, the run fails. Either way the previous list stays. Suggestions stop after 4 minutes; the leads are still listed.

## Not live until pasted

Paste into the live Apps Script project, then follow `sales-app/README.md`.

## Validation

`Tests_SalesAppQueue.gs`; the contract with the app (columns, name keys) by `tests/sales-app-harness.html`.

## Relationships

- **Depends On:** `GS-001`, `GS-002`, `GS-004`, `GS-005`, `GS-011`, `GS-012`, `GS-023`, `GS-025`, `GS-026`, `GS-027`, `SHEET-001`, `SHEET-027`
- **Used By:** `GS-004`, `GS-025`, `GS-026`, `GS-027`, `SHEET-027`

## Version / change reference

- 2027-01-02 - email with the progress of a team reminder (`salesAppRemindersOverGs_`, `salesAppReminderMailGs_`, `salesAppReminderMailsGs_`), in place of the one about flashing leads (live a few hours the same day).
- 2027-01-02 - queue column `own_work_at`.
- 2027-01-02 - working-hours clock and calls without a comment (`salesAppFlagsGs_`, `salesAppWorkHoursGs_`).
- 2026-12-31 - two columns at the end, `own_plans` and `team_plans` (`GS-027`).
- 2026-12-29 - created (RM / TL app, Phase 1). Change record `docs/changes/2026-12-29-sales-app-phase-1.md`.
