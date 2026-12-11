# SHEET-002 — Movement_Log

| | |
|---|---|
| **Type** | `SHEET-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | Google Sheet, tab `Movement_Log` |
| **Owner** | Snehil |
| **Component Status** | Active |
| **Record Status** | Closed + Monitored |
| **Last Verified** | 2026-11-03 against commit `d5a8ffa` — weekly spot-check cycle 9: re-read against `2146e13` (2026-10-15, Audit D1 MT-01/MT-03 — the prune now protects a still-live lead's newest row past the 7-day cutoff, and runs under a script lock); `GS-021` (`StaleLeads.gs`) added as a `Used By` consumer (added 2026-10-10, a genuine omission, not new drift). `SNAPSHOT_COLUMNS_` `#L105` and `MOVEMENT_LOG_RETENTION_DAYS` `#L80` anchors re-checked — still exact |

## Purpose / reason to exist

The `leads` tab only shows the present. `Movement_Log` is the periodic
frozen history: every open lead, snapshotted 4×/day, so the system can
reconstruct "this lead stopped moving 3 days ago," the 0–48h cohort
outcome, an RM's issue history, and the RM-performance leaderboard — none
of which the live tab can answer. It is **the largest tab in the
project** and is pruned to 7 days.

## Reason to exist

So SLA/cohort/performance questions about a *past* day can be answered
from stored evidence rather than re-derived (wrongly) from a live tab
that has since moved on.

## Data stored

Two bookkeeping columns (`snapshot_at`, `snapshot_label`) plus the
`SNAPSHOT_COLUMNS_` copy of each open lead's key fields at capture time.

## Source of the data

Written by **two independent writers with an identical schema**:
`GS-008` `snapshotOpenLeads_` (the 4×/day trigger) and `JS-018`
`browserSnapshotOpenLeads` (the on-demand "Snapshot now" button).

## Destination / consumers

`JS-021` (`fetchMovementLog` → `movementSnapshots`), and via that state:
`JS-008` (RM performance), `JS-024` (cohorts), `JS-023` (RM Timeline),
`JS-013` (PDF). Backend: `GS-008` `buildMovementLogMapsGs_` → `GS-001` /
`GS-010` / `GS-003` (baselines + backfill) / `GS-021` (`lastChangeMap`,
added 2026-10-10 — stale-lead judgment, `leadStaleStateGs_`).

## Columns / fields

| Column | Type | Meaning | Notes |
|---|---|---|---|
| `snapshot_at` | datetime | capture instant | written `RAW` to avoid serial coercion |
| `snapshot_label` | text | the run label (`snapshotPeriodic` / manual) | |
| `lead_id`, `client_id`, `RM`, `TL`, `project`, `region`, `client` | text | identity + routing copy | **`project_region` is NOT here** — root of the reduced Loan override (`GS-008` FN-225) |
| `lead_assigned_at`, `group_source`, `source_bucket`, `current_stage` | mixed | lifecycle + source copy | |
| `last_connect`, `last_connect_time`, `last_comment`, `internal_status_comments`, `closing_reason` | mixed | contact + comment copy | |
| `call_attempts`, `call_count`, `duration` | number | cumulative call figures at capture | |
| `stage_comments` | text | stage comment copy | |
| `rm_is_active`, `lead_closing_reason` | text | **appended 2026-09-01** — rows captured before then have neither column at all | for `backfillDailyRmIssuesFromMovementLog_` to reconstruct past SLA flags |
| `opp_at` | datetime | first Opportunity-stage transition timestamp | **appended 2026-09-21** — rows captured before then have neither column at all. Part of the content-hash (`CONTENT_HASH_DATE_FIELDS_`, `GS-008`/`JS-018`) — a lead reaching Opportunity between two captures is a real content change, correctly triggers a new row, not a dedup skip. Read by `js/tab-oppmonitor.js`'s live same-day/48h Opp% computation via the live `leads` array — Movement_Log itself is not that computation's data source, this column is captured here purely for historical retention, same reasoning as `rm_is_active`/`lead_closing_reason` above. **Column order (2026-09-25):** `opp_at` is column 25 and `content_hash` column 26 — every writer puts all fields before the hash. From 09-22 to 09-25 the live header had those two labels swapped (the self-heal appended `opp_at` after `content_hash`), so the dedup read the wrong column and appended every lead on every run (~52k rows); repaired by hand and the self-heal fixed (`GS-008` `EXC-100`). Rows captured before 09-22 12:44 keep their hash in column 25 and have none in 26 — they age out under the 7-day retention. |
| `content_hash` | text | SHA-256 over the row's fields | Trailing column, column 26. The dedup compares a row's hash with the latest stored hash for the SAME ROW IDENTITY `lead_id|RM` (2026-09-26; was `client_id`, which several rows share, so all but one re-appended every capture). See `GS-008` FN-296 / `JS-021` FN-297. |

Exact list: `MovementTracker.gs` `SNAPSHOT_COLUMNS_` `#L105` (+
`snapshot_at`, `snapshot_label` prefixed).

## Writers

| Writer | Which `FN-XXX` | Mode |
|---|---|---|
| `GS-008` | `snapshotOpenLeads_` (FN-218) | append (4×/day) |
| `JS-018` | `browserSnapshotOpenLeads` (FN-121) | append (on demand) |
| `GS-008` | `pruneMovementLog_` (FN-220) | delete rows + shrink allocation |

## Readers

| Reader | Which `FN-XXX` | For |
|---|---|---|
| `JS-021` | `fetchMovementLog` (FN-140), `buildMovementHistories` (FN-141) | the `movementSnapshots` hub |
| `JS-008` | `reconstructRmPerformanceObservations` (FN-053) | RM performance |
| `JS-024` | cohort computes (FN-163/164) | 0–48h + daily cohorts |
| `GS-008` | `buildMovementLogMapsGs_` (FN-222) | baselines for the scheduled emails |
| `GS-003` | `backfillDailyRmIssuesFromMovementLog_` (FN-189) | rebuild past `Daily_RM_Issues` days |
| `GS-021` | `leadStaleStateGs_` / `staleSinceOfRowGs_` | stale-lead judgment, via `GS-008`'s `lastChangeMap` (added 2026-10-10) — not a direct read, same indirection as `GS-001`/`GS-010`/`GS-003` above |

## Automation / triggers touching it

`setupMovementTracking()`'s 4 `atHour([0,6,12,18])` triggers (write +
prune). Read by the 10:00/13:00/17:00/22:50 scheduled jobs. `TRIGGER`
detail: `GS-008` Trigger Schedule.

## Apps Script functions touching it

Write: `snapshotOpenLeads_`, `pruneMovementLog_`, `ensureMovementLogSheet_`
(`GS-008`). Read: `_readMovementLogRowsGs_`, `buildMovementLogMapsGs_`,
`_readMovementLogHistoryRowsGs_`, `buildTodayCallBaselineGs_`,
`lastSnapshotBeforeGs_` (`GS-008`); `backfill…` (`GS-003`).

## Data Lifecycle (DOC-019 — confirmed worked example; DOC-036 signed off 2026-09-10)

- **Data Type:** historical
- **Retention Period:** **7 days** (`MOVEMENT_LOG_RETENTION_DAYS`,
  `MovementTracker.gs` `#L80`) — one of the two confirmed retention
  values in the system
- **Enforced By:** `pruneMovementLog_` (`GS-008` FN-220) — runs after
  every capture, under a script lock (contention SKIPS the run, not an
  error — the next run does it, MT-03, 2026-10-13)
- **Archive / Delete Behavior:** old rows deleted in place; the sheet's
  row allocation is **shrunk in the same run** (`deleteRows`) to stay
  under the 10M-cell workbook ceiling. **Exception (MT-01, 2026-10-13):**
  a lead's single newest row is kept past the 7-day cutoff for as long as
  that `lead_id|RM` key is still present on the live `leads` tab — content-
  hash dedup means an unchanging lead has only one row, and pruning it
  unconditionally made the next capture re-append it as a fake "change,"
  silently resetting the stale-lead clock (`GS-021`) every 7 days
- **Sensitivity:** operational

*(This section is complete — `Movement_Log` is one of the two tabs
`DOC-032`/`DOC-036` already know for certain.)*

## Sensitivity & operational importance (DOC-038)

- **Operational importance:** **CRITICAL** — an unattended backend job breaks or mis-routes if this tab is broken/missing.
- **Data sensitivity:** operational — snapshot copy of lead fields (names in `RM`/`client`, no free-text comment beyond `last_comment`).
- **Reason:** `GS-008`'s 4×/day capture writes it and `GS-001`/`GS-010`/`GS-003` read it for `underCalledToday` baselines + past-day backfill; a broken tab degrades every scheduled email's call-count logic and blocks `Daily_RM_Issues` recovery.

## Risks of changing this tab's structure

New columns must be **appended to `SNAPSHOT_COLUMNS_`, never inserted
mid-array** — `ensureMovementLogSheet_`'s self-healing header relies on
order (`LOGIC_AUDIT.md` Part 6 §6.3). The `JS-018` writer's schema must
be changed **in the same commit** or the two writers diverge
(`LOGIC_AUDIT.md` Part 4 §4.7). Reducing retention below what a consumer
needs (e.g. the 0–48h cohort needs ~2 days) breaks that consumer
silently.

## Relationships to other tabs

Snapshot of `SHEET-001` (`leads`). Feeds `SHEET-005` (`SLA_History`,
written in the same capture) and `SHEET-008` (`Daily_Cohort_History`,
guarded persist). `SHEET-003` (`Daily_RM_Issues`) could be *backfilled*
from it until it was retired 2026-12-11.

## Important logic / business rules

The two-writer schema-parity rule (`LOGIC_AUDIT.md` Part 4 §4.7); the
append-only column-order rule; the reduced Loan override
(`_effectiveRegionGs_`, `GS-008` FN-225) because `project_region` isn't
captured.

## Exceptions & error handling

A capture failure shows as Failed in Executions. `pruneMovementLog_`
uses a machine-clock-relative cutoff — the one date boundary in `GS-008`
not built through `istDayKeyGs_` (`LOGIC_AUDIT.md` Part 1 §4d, EXC-074).
Since 2026-10-15 (MT-03), the prune (and the append) hold a script lock;
if another job already holds it, the prune is skipped for that run
(returns `MOVEMENT_LOG_PRUNE_LOCK_BUSY_`) rather than erroring — it is
idempotent, so the next scheduled run does it.

## Related documentation

`HANDOVER.md` §2, §8; `LOGIC_AUDIT.md` Part 1 §4c/§4d, Part 4 §4.5/§4.7,
Part 6 §6.3; `OPS_CHECKLIST.md` (freshness).

## Relationships

- **Depends On:** `JS-018` (the writers), `GS-008`, `SHEET-001` (`leads`
  — the snapshot source), `EXT-001`
- **Used By:** `TAB-004`, `TAB-007`, `TAB-008`, `JS-006`, `JS-008`,
  `JS-013`, `JS-018`, `JS-021`, `JS-022`, `JS-023`, `JS-024`, `GS-001`,
  `GS-003`, `GS-008`, `GS-009`, `GS-010`, `GS-021` (via `GS-008`'s
  `lastChangeMap`, added 2026-10-10), `SHEET-005`,
  `SHEET-008`, `DATA-002`, `DATA-004`
- **Related:** none (`SHEET-003`, once backfillable from it, was retired 2026-12-11)

## Source of truth

The live `Movement_Log` tab; schema defined by `SNAPSHOT_COLUMNS_`
(`MovementTracker.gs`) and mirrored in `js/sheets-writeback.js`.

## Validation

- **Method:** column list read from `SNAPSHOT_COLUMNS_` `#L105` at
  `c82ec67`; two-writer parity confirmed by `Tests_MovementTracker.gs` +
  the `LOGIC_AUDIT.md` Part 4 §4.7 diff; retention read from
  `MOVEMENT_LOG_RETENTION_DAYS`.
- **Evidence:** `LOGIC_AUDIT.md` Part 4 §4.7; `.github/workflows/test.yml`
  (`Tests_MovementTracker.gs`, last green run); `Tests_MovementTracker.gs`'s
  new opp_at content-hash sensitivity assertion (2026-09-21 — proves a lead
  reaching Opportunity between captures is NOT deduped away).
- **Status:** Validated 2026-09-10 (**including** lifecycle — this tab is
  a confirmed worked example).

## Version / change reference

Verified at `c82ec67`; record created by `DOC-032`.

**2026-10-07** (`7799e44`, email audit P16 / F23): `pruneMovementLog_` no longer rewrites the whole tab on every run — it reads only `snapshot_at` and, when the expired rows are a contiguous prefix, archives them to Drive and deletes just them (`GS-008` FN-220); the full rewrite remains as the fallback for any other shape. The tab's readers (`_readMovementLogRowsGs_`, `_latestContentHashByKeyGs_`, `_readMovementLogHistoryRowsGs_`) read only the columns they use. The call baselines built from this tab are keyed by lead id (email audit F18). No column or retention changed.

**2026-10-10** (`59db11b`): `GS-021` (`StaleLeads.gs`) starts reading this tab's history indirectly, through `GS-008`'s `buildMovementLogMapsGs_`/`lastChangeMap` — a lead's last real content change here is how staleness is judged. This record's `Used By`/readers were not updated at the time; fixed in this spot-check pass (2026-11-03).

**2026-10-15** (`2146e13`, Audit D1, MT-01/MT-03): the retention exception and the script lock described in `## Data Lifecycle` and `## Exceptions & error handling` above — a still-live lead's single newest row survives the 7-day cutoff instead of being pruned unconditionally, and the prune (plus the append) now run under a script lock, skipping (not erroring) on contention. No column change. This record's lifecycle/exceptions sections were not updated at the time; fixed in this spot-check pass (2026-11-03).

**2026-12-11** (`Daily_RM_Issues` census retired, cleanup plan Q1; `../changes/2026-12-11-census-retirement.md`): `SHEET-003` (`Daily_RM_Issues`) removed from Used By and Related (archived and deleted). `GS-003`'s RM Performance ranking still reads this tab.

## Revalidation trigger

`SNAPSHOT_COLUMNS_` changes (must be appended, and matched on the
`js/sheets-writeback.js` side); `MOVEMENT_LOG_RETENTION_DAYS` changes;
the capture cadence changes; a new reader/writer is added.

## Handover relationship

`HANDOVER.md` §2 covers the tab and its 7-day retention; §8 has the
missing-capture incidents. Current as of 2026-09-09. A schema/retention
change must update `HANDOVER.md` §2 and both writers in the same commit.

## Lifecycle / retention

**7 days**, enforced by `pruneMovementLog_` (`GS-008`). Confirmed, not
`TBD`. **Exception since 2026-10-15 (MT-01):** a still-live lead's single
newest row is kept past 7 days for as long as it stays on the live
`leads` tab — see `## Data Lifecycle` above.

## Next action

none — Closed + Monitored (lifecycle already complete).

## Closure evidence

Record committed for `DOC-032`; `docs/INDEX.md` `SHEET-002` → `Closed +
Monitored`, `Last Verified` 2026-09-10; column list + retention sourced
from `MovementTracker.gs`, not approximated; the Data Lifecycle section
is fully filled (this tab is a `DOC-032` exception — its retention was
already confirmed).
