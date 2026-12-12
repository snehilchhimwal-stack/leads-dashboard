# GS-023 - RmDailyPilot.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `RmDailyPilot.gs` |
| **Owner** | Snehil |
| **Component Status** | Pilot |
| **Record Status** | Draft |
| **Last Verified** | 2026-12-12 against the commit that added it - local suite (4 clock variants) and 5 mutations |

## Purpose / reason to exist

Owner request 2026-12-12: a daily report sent **directly to an RM**, starting with one Pre Sales RM. It lists only the
open leads they hold that **need action today**, every lead source, in the owner's source order (Google, Meta, Agency, Magnet, Homesfy,
SMS, WebEngage, Portal, Referral, Telecalling, Databank, then anything else), the highest stage first inside each source. A last section
counts the Visit Done / Revisit Done / HPOP Done / Video Call Done of the last 30 days on any lead they have worked.

The `leads` tab cannot feed it: it holds only one team's leads assigned or claimed in the last 7 days, with no follow-up date and no
visit events. So the pilot has its own Coefficient import, `sql/rm_daily_pilot_import_v1.sql`, into the tab `rm_pilot`.

## Responsibilities

- Read `rm_pilot` (`rmPilotReadTabGs_`; row 1 banner, row 2 headers, data from row 3) with its own header lookup (`rmPilotColIndexGs_`).
- Decide why a lead is due (`rmPilotDueReasonGs_`), first match wins: follow-up before today; follow-up today; never called; no contact
  for 7+ days (last call status, else when the lead was given to the RM) with no follow-up booked.
- Build one RM's list (`rmPilotBuildGs_`): due leads sorted source -> stage (Booked, Gross EOI Application, Opportunity, Suspect, Reopen,
  Not Updated, others) -> reason -> follow-up time; visit events of the last 30 days, newest first, de-duplicated, counted per kind.
- Render (`rmPilotReportOptsGs_`, through the shared `renderOvernightReportEmailHTML_` / `plainTextReportGs_`) and send
  (`rmPilotSendOneGs_`) through `sendGuardedEmailGs_` and the ledger (job `rmPilot`), once a day (`wasChReportSentTodayGs_`, kind `rmpilot`).

## Safety: preview until approved

Until the script property `RM_PILOT_SEND_TO_RM` is `yes`, every report goes to the ops address with a `[PREVIEW]` subject and the RM gets
nothing. With `yes` it goes To the RM's own RM_Hierarchy address only (no Cc); an RM without an address is an error that alerts ops.
`TEST_MODE_OVERRIDE_EMAIL_` overrides both, as everywhere.

## Trigger schedule

`sendRmDailyPilot` daily near 09:30 IST, installed by `setupRmDailyPilotTrigger()`, removed by `removeRmDailyPilotTrigger()`.
Not part of the 17:00 / 10:00 / 13:00 jobs, not watched by the watchdog, no script lock (it only reads two tabs and sends one email).

## Requires `setupXxx()` re-run when

Only if `RM_PILOT_HOUR_` / `RM_PILOT_MINUTE_` change.

## Significant functions - `FN-XXX` sub-table

| ID | Function | Inputs | Outputs | Side effects | Calls | Called by | Reusable or feature-specific |
|---|---|---|---|---|---|---|---|
| FN-562 | `rmPilotDueReasonGs_(lead, now)` | one open lead, the time | `{ rank, label }` or null | none (pure) | `istDayKeyGs_` (`GS-002`) | FN-563 | specific |
| FN-563 | `rmPilotBuildGs_(rmName, data, now)` | RM name, the tab rows | `{ due, activities, openCount, counts }` | none (pure) | FN-562 | FN-565 | specific |
| FN-564 | `rmPilotReportOptsGs_(rmName, built)` | FN-563's result | email options | none (pure) | - | FN-565 | specific |
| FN-565 | `rmPilotSendOneGs_(personName, ctx)` / `sendRmDailyPilot()` | name, rows, hierarchy, ledger | outcome text | one email, ledger row, once-a-day mark; ops alert on failure | `sendGuardedEmailGs_` (`GS-004`), `emailLedgerTrackSendGs_` (`GS-015`), `lookupRmChain_` (`GS-011`) | trigger | specific |

## Config constants

script property `RM_PILOT_PEOPLE` (RM_Hierarchy names, comma-separated, kept out of the repo; each also needs its CRM user id in the SQL's `me`), `RM_PILOT_SOURCE_ORDER_`, `RM_PILOT_STAGE_ORDER_`,
`RM_PILOT_NO_CONTACT_DAYS_` (7), `RM_PILOT_ACTIVITY_DAYS_` (30), `RM_PILOT_HOUR_` / `RM_PILOT_MINUTE_` (09:30).

## Sheets touched

Reads `rm_pilot` and `RM_Hierarchy` / `Manager_Directory`; writes one `Email_Ledger` row per send.

## Failure / error behaviour

Never throws. Missing tab or unreadable data: ops alert, nothing sent. An RM with no rows: logged, nothing sent.

## Not live until pasted

Like every `.gs` file: paste into the Apps Script editor, then run `setupRmDailyPilotTrigger()` once the `rm_pilot` import exists.

## Relationships

Depends on `GS-002`, `GS-004`, `GS-011`, `GS-015`. Used by nothing (own trigger).

## Version / change reference

- 2026-12-12 - created (pilot, one RM). Change record `docs/changes/2026-12-12-rm-daily-pilot.md`.
