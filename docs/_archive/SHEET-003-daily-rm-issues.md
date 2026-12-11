# SHEET-003 — Daily_RM_Issues

| | |
|---|---|
| **Type** | `SHEET-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | Google Sheet, tab `Daily_RM_Issues` - retired 2026-12-11: archived to Drive and deleted from the live spreadsheet by `retireDailyRmIssuesTabNow()` |
| **Owner** | Snehil |
| **Component Status** | Retired |
| **Record Status** | Retired |
| **Last Verified** | 2026-12-11 - retired (see `## Retirement`); before that 2026-10-08 against commit `1cd1cfa` - email audit P18c: the real size of the tab; date columns written as text |

> **Retired 2026-12-11.** This tab and the nightly census that filled it no longer exist. The record is kept as history; everything below describes the tab as it was. See `## Retirement` at the end.

## Purpose / reason to exist

The nightly census of every open, SLA-flagged lead — the audit trail
behind the dashboard's Repeat Offenders tab (`TAB-004`). It exists so
"who is a repeat offender" is answered from a stored nightly record that
survives even when nobody opens the dashboard, and so the Repeat
Offenders ranking has a stable, filterable history to aggregate over.

## Reason to exist

`Movement_Log` (`SHEET-002`) is a raw 4×/day snapshot of *everything*;
`Daily_RM_Issues` is the once-a-night, SLA-flagged-only, filter-ready
distillation the Repeat Offenders leaderboard actually reads.

## Data stored

One row per (open lead × SLA issue) captured at 22:50 IST: the lead's
identity, RM/region/project/TL/source/bucket (for filter parity with the
rest of the dashboard), the `issue_key` / `issue_label`, the capture
timestamp, and `lead_assigned_at`.

## Source of the data

`GS-003` `captureDailyRmIssues_` (the 22:50 trigger), in chunked writes
(`BACKFILL_CHUNK_SIZE_ = 5000`). Backfillable from `Movement_Log` via
`backfillDailyRmIssuesFromMovementLog_` (`GS-003`).

## Destination / consumers

`js/tab-repeat-offenders.js` (`JS-022`) reads it for the RM / Region /
A1-TM / RH leaderboards (`TAB-004`).

## Columns / fields

| Column | Type | Meaning | Notes |
|---|---|---|---|
| `date` | date | the **capture** date | not the assignment date |
| `RM`, `region`, `project` | text | routing | |
| `lead_id`, `client_id` | text | identity | |
| `issue_key` / `issue_label` | text | the SLA issue (`isNotUpdated`, `Stuck 48h+`, …) | one row per issue |
| `captured_at` | datetime | capture instant | |
| `TL`, `group_source`, `source_bucket` | text | **appended 2026-09-01** for filter parity with the dashboard's top bar | rows before then lack these |
| `lead_assigned_at` | datetime | **appended 2026-09-01** — to tell "flagged tonight" from "assigned today" | |

Exact list: `DailyRmIssueLog.gs` `DAILY_RM_ISSUE_LOG_COLUMNS_` `#L39`.

## Writers

| Writer | Which `FN-XXX` | Mode |
|---|---|---|
| `GS-003` | `captureDailyRmIssues_` (FN-187) | append (chunked, 22:50) |
| `GS-003` | `backfillDailyRmIssuesFromMovementLog_` (FN-189) | append (recovery) |
| `GS-003` | `pruneDailyRmIssueLog_` (FN-188) | delete rows > 7 days |
| `GS-003` | `repairDailyRmIssuesMissingFieldsNow` (FN-189) | in-place field repair (manual) |

## Readers

| Reader | Which `FN-XXX` | For |
|---|---|---|
| `JS-022` | `fetchRmHierarchyForRollup` context / the tab render | the Repeat Offenders leaderboards |
| `TAB-004` | — | displays the aggregated ranking |

## Automation / triggers touching it

`setupDailyRmIssueLog()`'s `atHour(22).nearMinute(50)` trigger (write +
prune). `GS-003` Trigger Schedule.

## Apps Script functions touching it

Write: `captureDailyRmIssues_`, `backfillDailyRmIssuesFromMovementLog_`,
`backfillOneDayFromMovementLog_`, `pruneDailyRmIssueLog_`,
`ensureDailyRmIssueLogSheet_`, `repairDailyRmIssuesMissingFieldsNow`
(all `GS-003`).

## Data Lifecycle (DOC-019 — confirmed worked example; DOC-036 signed off 2026-09-10)

- **Data Type:** historical
- **Retention Period:** **7 days** (as of the 2026-09-07 fix)
- **Enforced By:** `pruneDailyRmIssueLog_` (`GS-003` FN-188), added
  2026-09-07 after a real cell-limit incident
- **Archive / Delete Behavior:** old rows deleted in place; row
  allocation shrunk
- **Sensitivity:** operational

*(Complete — this tab is the second confirmed worked example, per
`../_templates/sheet-template.md`.)*

## Sensitivity & operational importance (DOC-038)

- **Operational importance:** **IMPORTANT** — a live flow (dashboard feature or a degradable backend path) depends on it; no hard unattended-job failure.
- **Data sensitivity:** operational — SLA flags + identity, no free text.
- **Reason:** Only the dashboard's Repeat Offenders tab (`JS-022`) reads it; **no unattended job depends on it**. Breaking it degrades `TAB-004`; nothing stops sending or capturing.

## Risks of changing this tab's structure

New columns must be **appended, never inserted** —
`ensureDailyRmIssueLogSheet_` self-heals an older 9-column sheet by
appending the missing headers (same pattern as `Movement_Log`,
`LOGIC_AUDIT.md` Part 6 §6.3; asserted in `Tests_DailyRmIssueLog.gs`).
`JS-022` reads by header name, so a rename breaks the leaderboard's
filter parity.

## Relationships to other tabs

Distilled from `SHEET-001` (`leads`) nightly; backfillable from
`SHEET-002` (`Movement_Log`). Not fed by any other tab.

## Important logic / business rules

`captured_at`/`date` = capture time, not assignment time (why
`lead_assigned_at` was added). Chunked writes after the 2026-09-01
whole-night-silently-failed incident (`GS-003` EXC-060).

## Exceptions & error handling

A capture failure shows as Failed in Executions. The
`repairDailyRmIssuesMissingFieldsNow` function exists to backfill the
2026-09-01-added columns onto older rows.

## Related documentation

`HANDOVER.md` §2, §9; `LOGIC_AUDIT.md` Part 1 §4d, Part 3 §3.6;
`OPS_CHECKLIST.md`.

## Relationships

- **Depends On:** none - retired 2026-12-11 (was `GS-003`, `SHEET-001`
  (`leads`), `SHEET-002` (`Movement_Log`, for backfill), `EXT-001`,
  `DATA-002`)
- **Used By:** none - retired 2026-12-11 (was `TAB-004`, `JS-022`,
  `GS-003`; nothing had read it since 2026-09-04)
- **Related:** `SHEET-002` (`Movement_Log` — the raw source it distilled,
  and the source of the RM Performance ranking that replaced it)

## Source of truth

The live `Daily_RM_Issues` tab; schema `DAILY_RM_ISSUE_LOG_COLUMNS_`
(`DailyRmIssueLog.gs`).

## Validation

- **Method:** column list read from `DAILY_RM_ISSUE_LOG_COLUMNS_` `#L39`
  at `c82ec67`; self-heal + chunked-write behaviour asserted in
  `Tests_DailyRmIssueLog.gs`; retention read from the 2026-09-07 prune.
  The user confirmed `DailyRmIssueLog.gs` ran clean in the Apps Script
  editor this session.
- **Evidence:** `.github/workflows/test.yml` (`Tests_DailyRmIssueLog.gs`,
  last green run); `LOGIC_AUDIT.md` Part 3 §3.6.
- **Status:** Validated 2026-09-10 (**including** lifecycle).

## Version / change reference

Verified at `c82ec67`; record created by `DOC-032`.

**2026-10-08** (`78e47f5`, email audit P18): from 2026-10-02 the nightly prune archived ~600 KB of rows whose `date`, `captured_at` and `lead_assigned_at` read back blank, filed as `unknown-dates` (6 files in the Drive `Daily_RM_Issues` archive folder, 2-7 Oct), and deleted them from the tab. (Corrected the same day, P18c: the Sheets query endpoint sees only the first ~1,200 rows, 4 Oct 2 / 5 Oct 41 / 6 Oct 674 / 7 Oct 505 dated survivors - the tab itself is ~13,900 rows, mostly the blank-dated rows.) `GS-003` now repairs undated rows, re-asserts the date columns after every write, and records what it saw in the `DAILY_RM_ISSUE_DIAG` Script Property (`showDailyRmIssueDiagNow()`). Nothing reads this tab.

**2026-10-08** (`80a1768`, email audit P18b): `lead_assigned_at` is now refilled after every prune (`GS-003` FN-361). On 2026-10-08 the newest night kept `lead_assigned_at` on 505 of 505 rows, the night before on 75 of 674, 5 Oct on 5 of 41 and 4 Oct on 0 of 2, while the Leads tab (6,680 of 6,680) and every `Movement_Log` snapshot of 1-7 Oct have it for every lead - so the cell is lost after the row is written, not at the source.

**2026-10-08** (`1cd1cfa`, email audit P18c): Found by running the refill live on 2026-10-08: the Sheets query endpoint (gviz) only sees the first ~1,200 rows of this tab, which is why earlier counts ("1,222 rows", "no undated row in the morning") were wrong. `reportWorkbookCellUsageNow()` shows the tab at 13,877 rows: the nightly capture writes ~10,000 rows (in 5,000-row chunks) and kept the date, `captured_at` and `lead_assigned_at` of only its last, small chunk (505 rows for 7 Oct); the rest read back blank - and a single `lead_assigned_at` written as a Date read back blank too - while the same values written as text in a plain-text column stuck every time. The `unknown-dates` archives are those ~5,000-row chunks, dropped the next night because a blank date compared as older than the window. Dates are now written to columns A, I and M as text in a plain-text column. The tab will hold about 7 nights x ~10,000 rows instead of being emptied of its blank-dated rows every night.

**2026-12-11** (cleanup plan Q1, owner decision; `../changes/2026-12-11-census-retirement.md`): **retired.** The census code (capture, prune, backfill, repair, refill, diagnostics, `setupDailyRmIssueLog`) was deleted from `DailyRmIssueLog.gs`; `retireDailyRmIssuesTabNow()` (`GS-003` FN-539) removes the 22:50 trigger and the `DAILY_RM_ISSUE_DONE` / `DAILY_RM_ISSUE_DIAG` Script Properties, archives every row to Drive and deletes the tab. Relationships emptied (`INDEX.md` row kept, `Record Status` `Retired`); record moved to `_archive/`.

## Revalidation trigger

`DAILY_RM_ISSUE_LOG_COLUMNS_` changes (must be appended); the 7-day
retention or the capture schedule changes; `JS-022`'s read expectations
change.

## Handover relationship

`HANDOVER.md` §2 covers the tab; §9 covers its operational quirks.
Current as of 2026-09-09. A schema/retention change must update
`HANDOVER.md` §2/§9.

## Lifecycle / retention

**7 days** (since 2026-09-07), enforced by `pruneDailyRmIssueLog_`
(`GS-003`). Confirmed.

## Next action

none — Retired 2026-12-11 (see `## Retirement`).

## Closure evidence

Record committed for `DOC-032`; `docs/INDEX.md` `SHEET-003` → `Closed +
Monitored`, `Last Verified` 2026-09-10; columns + retention sourced from
`DailyRmIssueLog.gs`, not approximated; Data Lifecycle fully filled
(second confirmed worked example).

## Retirement

- **Retired On:** 2026-12-11
- **Retired In:** the commit that lands this change (2026-12-11) - `../changes/2026-12-11-census-retirement.md`
- **Reason:** nothing has read the tab since the dashboard's Repeat Offenders section moved to `Movement_Log` on 2026-09-04 (`7dc47ae` removed the dashboard fetch), while its 22:50 capture was the biggest nightly job (~17 min) and caused three 10-million-cell workbook crashes. Owner decision, cleanup plan Q1.
- **Replaced By:** `JS-008` (`js/core-rm-performance.js` - the `Movement_Log`-based RM Performance ranking on the dashboard; its `.gs` mirror stays in `GS-003`)
- **Last Closed + Monitored at:** `9a7ca62`
- **Data:** `retireDailyRmIssuesTabNow()` (`GS-003` FN-539) archives every row to Drive "Leads Dashboard Archive/Daily_RM_Issues" in CSV parts of 5,000 rows (each logged in `archive_log.csv`), checks the archived count against the tab, and only then deletes the tab; if an archive fails the tab is kept. Run once when the change is deployed (2026-12-11).
