# GS-006 — InteractionHistoryLogger.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `InteractionHistoryLogger.gs` (331 lines) |
| **Owner** | Snehil |
| **Component Status** | Active |
| **Record Status** | Closed + Monitored |
| **Last Verified** | 2026-10-15 against commit `1f51394` - audit 2026-10-13 fixes IH-01..03 (450565a): no re-logging of pruned comments, normalised dedup keys, withRetry_ in the prune |

## Purpose / reason to exist

A forward-looking capture: every time an open lead gets a **genuinely
new** comment (any outcome, not just SLA-relevant ones), one row is
appended to `Comment_History`. Added 2026-09-05. It exists so the
project builds an interaction record it did not previously keep — useful
for later analysis of how RMs actually work a lead. It shipped with **no
pruning** (unlike `Movement_Log`) on the stated assumption that write
volume — comment-triggered, not clock-driven — would stay an order of
magnitude below `Movement_Log`'s. **Update 2026-09-29:** that assumption
held on rate but not on absolute scale — the cell-budget diagnostic
(`GS-002` FN-301) found this tab at 1,048,164 cells 2026-09-28. Snehil
confirmed a 30-day retention policy; `pruneCommentHistory_` now
archives-then-removes anything older, on the same 4×/day trigger. See
Lifecycle / retention below.

## Responsibilities

- `logInteractionHistoryGs_` — detect genuinely-new comments on open
  leads and append them.
- `commentHistoryDedupKeyGs_` — the `(lead_id, comment)` dedup key.
- `ensureCommentHistorySheet_` — create/repair the `Comment_History`
  tab.
- `logInteractionHistoryNow` — a manual trigger for the same.
- `pruneCommentHistory_` / `pruneCommentHistoryNow` (added 2026-09-29) —
  archive-then-remove rows older than
  `COMMENT_HISTORY_RETENTION_DAYS_` (30).

## Trigger schedule

**None of its own.** It piggybacks on `MovementTracker.gs`'s trigger —
`logInteractionHistoryGs_` is invoked from inside `snapshotOpenLeads_`
(`GS-008`), which runs 4×/day (`00:00/06:00/12:00/18:00 IST`, via
`setupMovementTracking()`). So it effectively runs 4×/day, same schedule
as the Movement hub (`LOGIC_AUDIT.md` Part 1 §5).

## Requires `setupXxx()` re-run when

Never — it has no `setupXxx()`. It becomes live purely by being pasted
into the Apps Script editor (so `snapshotOpenLeads_` can call it) — see
"Not live until pasted." A logic change takes effect on the next
Movement hub fire.

## Significant functions — `FN-XXX` sub-table

| ID | Function | Inputs | Outputs | Side effects | Calls | Called by | Reusable or feature-specific |
|---|---|---|---|---|---|---|---|
| FN-212 | `logInteractionHistoryGs_(ss, dataRows, colIndex, now)` `#L174` | the open-lead rows + column index + now | appends one `Comment_History` row per genuinely-new comment; **since 2026-10-13 skips a comment whose own day is older than the 30-day retention cutoff (IH-01, FN-508, RULE-083)** - its row was or is about to be pruned, and the live-tab-only dedup used to log it again every 30 days | Sheets append (the `comment_at` cells are formatted as text first and written as the whitespace-normalised ts, IH-02); dedup against existing rows read back through `commentHistoryReadBackKeyGs_` (FN-507) | `latestOutcomeGs_` (`GS-005`), `commentHistoryDedupKeyGs_` (FN-213), FN-507, FN-508 | `snapshotOpenLeads_` (`GS-008`), `logInteractionHistoryNow` (FN-215) | specific |
| FN-213 | `commentHistoryDedupKeyGs_(leadId, outcomeEntry)` `#L110` | lead id + a comment entry | a dedup key `leadId|ts` (ts whitespace-normalised since 2026-10-13, IH-02) or `leadId|comment` when there is no ts | none | `commentTsNormaliseGs_` (FN-507) | FN-212; `unmatchedCommentDedupKeyGs_` (`GS-013`, now delegates here) | specific |
| FN-507 | `commentTsNormaliseGs_(ts)` `#L115` / `commentHistoryReadBackKeyGs_(leadId, commentAtRaw, comment, tz)` `#L123` / `commentLogSheetTimeZoneGs_(ss)` `#L136` / `commentAtTextFormatGs_(sheet, startRow, col, numRows)` `#L145` (added 2026-10-13, IH-02) | a ts / a logged row's cells + the spreadsheet zone / spreadsheet / a target range | the ts with every whitespace run collapsed / the key a logged row reads back as (a Date-coerced `comment_at` is formatted in the SPREADSHEET's zone - `istFormatGs_` when that is IST - else the normalised text) / the spreadsheet's zone, IST on failure / nothing | `commentAtTextFormatGs_` sets the `comment_at` cells to plain text (`@`) before a write; fail-open | `istFormatGs_` (`GS-002`), `Utilities.formatDate` | FN-212; `GS-013` scan, clear and dedupe tools | reusable - shared with `UnmatchedCommentLogger.gs` so write key and read-back key cannot drift |
| FN-508 | `commentBeyondRetentionGs_(ts, now, retentionDays)` `#L160` (added 2026-10-13, IH-01/UC-01) | a comment ts, now, the log's retention days | `true` when the ts's day is before `now - retentionDays` (same day arithmetic as the prunes, `parseIstDayKeyOrDateGs_`); `false` with no ts | none (pure) | `parseIstDayKeyOrDateGs_` (`GS-002`), FN-507 | FN-212; `scanUnmatchedCommentsGs_` (`GS-013`) | reusable - RULE-083 |
| FN-214 | `ensureCommentHistorySheet_(ss)` `#L87` | spreadsheet | ensures `Comment_History` exists with the right header | may create/repair the tab | FN-547 | FN-212 | specific |
| FN-215 | `logInteractionHistoryNow()` `#L238` | — | runs FN-212 once by hand | Sheets append | FN-212 | Apps Script editor (manual) | specific |
| FN-307 | `pruneCommentHistory_(ss)` `#L272` (added 2026-09-29) | a spreadsheet | none | archives (chunked, `COMMENT_HISTORY_ARCHIVE_CHUNK_`) then removes rows older than `COMMENT_HISTORY_RETENTION_DAYS_` (30); no-op if nothing is old enough | `archiveRowsToDriveCsv_` (`GS-002` FN-265), `parseIstDayKeyOrDateGs_` (`GS-002` FN-306); every sheet call through `withRetry_` since 2026-10-13 (IH-03) | `snapshotOpenLeads_` (`GS-008`), `pruneCommentHistoryNow` | specific — follows `pruneMovementLog_`'s crash-safety ordering (`GS-008`) exactly |
| FN-308 | `pruneCommentHistoryNow()` `#L329` (added 2026-09-29) | — | runs FN-307 once by hand | as FN-307 | FN-307 | Apps Script editor (manual) | specific |
| FN-547 | `ensureLogSheetWithHeaderGs_(ss, name, columns)` (added 2026-12-11, cleanup plan U7) | spreadsheet, a tab name, its header row | the tab, created with a frozen header row if missing | may create the tab; each step retried (`withRetry_`, `GS-004`), retry labels name the tab as before | `withRetry_` (`GS-004`) | FN-214, `ensureUnmatchedCommentsLogSheet_` (`GS-013` FN-252) | reusable - shared by `Comment_History` and `Unmatched_Comments_Log` |

## Business rules implemented — `RULE-XXX` sub-table

| ID | Rule | Where | Duplicated elsewhere? |
|---|---|---|---|
| RULE-083 | A comment whose own day (its `yyyy-MM-dd` ts) is older than the log's retention window is never logged as new (2026-10-13, IH-01/UC-01): the prune drops a row by the day it was LOGGED, which is never before the comment's own day, so such a comment's row is gone or about to go. A comment with no ts is not affected (its age is unknown) | FN-508 via FN-212 (`Comment_History`, 30 days) and `GS-013` `scanUnmatchedCommentsGs_` (`Unmatched_Comments_Log`, 30 days) | no (one shared helper) |

## Config constants — `CFG-XXX` sub-table

| ID | Constant | Value | Meaning | Changing it affects |
|---|---|---|---|---|
| CFG-072 | `COMMENT_HISTORY_RETENTION_DAYS_` / `COMMENT_HISTORY_ROW_HEADROOM_` / `COMMENT_HISTORY_ARCHIVE_CHUNK_` (added 2026-09-29) | `30` / `2000` / `5000` | how far back `Comment_History` keeps live rows; extra allocated-row buffer after a prune; max rows archived per Drive CSV (file-size ceiling, not a Sheets quota — see `EXC-102`, `GS-008`) | `pruneCommentHistory_` (FN-307); a smaller retention shrinks the tab faster but loses more recent history for future analysis (Snehil's call, 2026-09-29) |

## Exceptions — `EXC-XXX` sub-table

| ID | Condition | Handling | User-visible result |
|---|---|---|---|
| EXC-068 | a comment's `comment_at` is Sheets-coerced from string to Date (defeating string-equality dedup) | the dedup key is comment-text-based, not purely timestamp-based; since 2026-10-13 (IH-02) new `comment_at` cells are written as text, and a Date-coerced old cell is read back in the spreadsheet's own zone (FN-507) | reduced exposure to the coercion class that bit `UnmatchedCommentLogger.gs` (`GS-013`) |
| EXC-069 | `Comment_History` grows large (updated 2026-09-29 — see Purpose) | **pruned automatically since 2026-09-29** — `pruneCommentHistory_` (FN-307) archives-then-removes rows older than 30 days on the same 4×/day trigger | the live tab stays bounded; nothing is lost — everything pruned is archived to Drive first |
| EXC-104 | the archive's own row count doesn't match the number of rows about to be dropped (added 2026-09-29) | `pruneCommentHistory_` throws, refuses to touch the sheet | a human sees the error in Executions rather than silently losing rows — same discipline as `EXC-102` (`GS-008`) |

## Data lineage

Open-lead rows (from `leads`, `SHEET-001`, passed in by
`snapshotOpenLeads_`) → `latestOutcomeGs_` (`GS-005`) classifies the
latest comment → if genuinely new (dedup miss) → one row appended to
`Comment_History` (`SHEET-009`). Never re-derived. Since 2026-09-29, a
row older than 30 days is archived to a Drive CSV (`GS-002`'s
`ARCHIVE_ROOT_FOLDER_` / `Comment_History` subfolder) then removed from
the live tab — see Lifecycle / retention. Full flow: `DATA-003` (a
downstream sink).

## Sheets touched

| `SHEET-XXX` | Read / Write | Which `FN-XXX` | Notes |
|---|---|---|---|
| `SHEET-001` `leads` | Read (indirect — rows passed in) | FN-212 | via `snapshotOpenLeads_` |
| `SHEET-009` `Comment_History` | Write (append) + ensure + prune (added 2026-09-29) | FN-212 / FN-214 / FN-307 | 30-day retention since 2026-09-29; pruned rows archived to Drive first, never hard-lost |

## Failure / error behaviour

`snapshotOpenLeads_` wraps each piggyback logger in its own try/catch, so
a failure here **never blocks the core `Movement_Log` capture** (`GS-008`).
A failure shows in Executions attributed to the Movement trigger run.

## Cross-runtime duplication

None — there is no client counterpart to this logger. It reuses
`latestOutcomeGs_` (`GS-005`), which carries the comment-classification
duplication transitively, but this file adds no new duplicated logic.

## Not live until pasted

Not running until pasted into the Sheet's Apps Script editor **and**
`snapshotOpenLeads_` (`GS-008`) actually calls it. Per `CLAUDE.md`:
adding a new `.gs` file needs THREE registrations — `Tests_RunAll.gs`'s
`suites` array, `test/run-gs-tests.js`'s file lists, and the live editor
paste. No `setupXxx()` re-run (it has none).

## UI relationships

N/A — backend. `Comment_History` is not yet surfaced in the dashboard.

## Architecture relationship

Apps Script backend. Layer 17 (backend automation — a piggyback on the
Movement hub) in `LOGIC_AUDIT.md` Part 1 §1.

## Related documentation

`HANDOVER.md` §2, §9; `LOGIC_AUDIT.md` Part 1 §4d (measured rates:
~33,229 `Movement_Log` rows/day vs this file's comment-triggered rate);
`CLAUDE.md` (the three-registration rule).

## Relationships

- **Depends On:** `GS-002` (`Core.gs`), `GS-004` (`EmailInfra.gs`),
  `GS-005` (`FollowupEngine.gs` — `latestOutcomeGs_`), `SHEET-001`,
  `SHEET-009`
- **Used By:** `GS-008` (`MovementTracker.gs` — `snapshotOpenLeads_`
  invokes it, same piggyback pattern as UnmatchedCommentLogger),
  `SHEET-009`, `DATA-003`
- **Related:** `GS-013` (`UnmatchedCommentLogger.gs` — the other
  piggyback logger), `SHEET-009` (`Comment_History` — its output)

## Source of truth

`InteractionHistoryLogger.gs` at `HEAD`.

## Validation

- **Method:** full read at `c82ec67`; function list verified by grep;
  the "no own trigger, piggybacks on `snapshotOpenLeads_`" claim
  cross-checked against `LOGIC_AUDIT.md` Part 1 §4d/§5.
  `Tests_InteractionHistoryLogger.gs` runs in CI.
- **Evidence:** `.github/workflows/test.yml`
  (`Tests_InteractionHistoryLogger.gs`, last green run); `LOGIC_AUDIT.md`
  Part 1 §4d.
- **Status:** Validated 2026-09-10.

## Version / change reference

Verified at `c82ec67`; record created by DOC-029. Added 2026-09-05 — the
newest scheduled subsystem at the time of the 2026-09-07 audit.

**2026-10-07** (`58ab8e1`, email audit P17): `pruneCommentHistory_`'s archive check now counts records with `countCsvRecordsGs_` (`GS-002` FN-348) instead of `split('\n')` lines. Root cause (found 2026-10-07 on the live data - `Comment_History` held 6,369 rows and `Unmatched_Comments_Log` 2,134 rows past their 30-day retention): the prune proved its Drive archive by counting `split('\n')` lines of the CSV, but a comment containing a line break is ONE record on several lines (the writer quotes it). With 102 multi-line comments the count read 6,518 against 6,369 and the prune threw "Drive archive holds ... but ... were expected - refusing to prune"; the throw was only logged, so nobody was told. The fixtures had only single-line comments. Fixed with `countCsvRecordsGs_` (`GS-002` FN-348). `docs/_planning/EMAIL_AUDIT.md` P17. Its failure is now also emailed to ops by `GS-008`'s `alertSnapshotPhaseFailuresGs_` (FN-349). **Not live until pasted.**

**2026-10-08** (`78e47f5`, email audit P18): `pruneCommentHistory_` archives through `archiveChunksVerifiedGs_` (`GS-002` FN-352): a failed proof trashes the files it wrote, a retry reuses the identical archive, and the `archive_log.csv` row is written only after the rows are gone. A prune archives first, proves the archive, then deletes. When the proof (or a later sheet write) failed, the files it had written stayed in Drive and the next run - 4 a day - wrote another identical copy: 14 extra `Comment_History` and 18 extra `Unmatched_Comments_Log` archives sat in Drive from 2026-10-03. Fixed in `Core.gs` (`FN-350`..`FN-353`): an identical archive is reused, a failed proof trashes the files that call created, and the `archive_log.csv` row is written only after the rows are gone. `docs/_planning/EMAIL_AUDIT.md` P18. **Not live until pasted.**

**2026-10-14** (`c590758`): `logInteractionHistoryGs_`'s dedup read (one pass over every existing Comment_History row, every snapshot run) formats a Date-typed `comment_at` with `istFormatGs_` (`GS-002` FN-438) instead of one `Utilities.formatDate` service call per row; the key string is identical. On 14 Oct 06:08 this step took 360 s against a 61 s median while the platform was slow (`GS-008` change note). **Not live until pasted.**

**2026-10-15** (`450565a`, audit 2026-10-13 IH-01, IH-02, IH-03): **IH-01** - a comment older than the 30-day retention window is no longer re-logged as a new interaction every 30 days after its row was pruned (FN-508, RULE-083). **IH-02** - the dedup key normalises whitespace in the ts, new `comment_at` cells are written as text, and the read-back key is built by one shared helper (FN-507, also used by `GS-013`) that formats a Date-coerced cell in the spreadsheet's own zone. **IH-03** - every sheet call in `pruneCommentHistory_` goes through `withRetry_`. **Not live until pasted.**

**2026-12-10** (cleanup plan S6): `pruneCommentHistory_` (FN-307) and `pruneUnmatchedCommentsLog_` (`GS-013` FN-309) are now thin wrappers over one shared `pruneCommentLogGs_(ss, spec)`. It reads only the date and lead_id columns first; most runs end there (nothing old). Rows are appended in date order, so when the rows to remove are exactly a top block, only that block is read at full width, archived (`archiveChunksVerifiedGs_`, unchanged), re-checked against the first read and removed with ONE `deleteRows` - not through `withRetry_`, since retrying a delete that had in fact worked would remove more rows. Then the allocation shrink (`commentLogShrinkGs_`) and the `archive_log.csv` commit, in the old order. Rows out of order take the old full rewrite, whose cleared tail rows are now deleted too. Rows with no date, no lead_id and nothing else but an unchecked box are removed and never archived (`Unmatched_Comments_Log` had about 3,000 on 2026-12-10, most likely left by the old prune's cleared tail: a cleared checkbox reads back FALSE, which `getLastRow` counts). Because the prune no longer leaves cleared rows as room, both appends first grow the grid by exactly the rows they write (`commentLogEnsureRowsGs_`). Other helpers: `commentLogDateRangeLabelGs_` (the archive label) and `commentLogPruneDoneGs_` (one `[timing]` line per prune).

**2026-12-11** (cleanup plan Phase 3, dead code, no behaviour change; `../changes/2026-12-11-phase3-dead-code.md`): the two Comment_History time limits `COMMENT_HISTORY_SNAPSHOT_HARD_STOP_S_` and `COMMENT_HISTORY_FOLLOWUP_BUDGET_S_` (both 1500 s, unchanged) moved from this file to `MovementTracker.gs` (`GS-008`), next to the snapshot and catch-up code that reads them; a comment here says where they are. Neither had a CFG row, so no row moves. `Tests_InteractionHistoryLogger.gs` adjusted.

**2026-12-11** (cleanup plan Phase 4, U7, no behaviour change; `../changes/2026-12-11-phase4-merge-duplicates.md`): `ensureCommentHistorySheet_` (FN-214) and `GS-013`'s `ensureUnmatchedCommentsLogSheet_` share the new FN-547 (`ensureLogSheetWithHeaderGs_`). `GS-013` already listed this file under Depends On.

## Revalidation trigger

Any commit touching `InteractionHistoryLogger.gs` or its `Tests_` file;
the dedup-key logic changes; the retention window (`COMMENT_HISTORY_RETENTION_DAYS_`)
changes; `latestOutcomeGs_` (`GS-005`) changes; `Comment_History`
(`SHEET-009`) columns change; `snapshotOpenLeads_` (`GS-008`) stops
calling it.

## Handover relationship

`HANDOVER.md` §2 and its sheet-lifecycle table (§4-area) both updated in
the SAME commit as this record and the pruning code itself (2026-09-29),
per `CLAUDE.md`'s own "real architectural change" rule.

## Lifecycle / retention

`Comment_History` (`SHEET-009`): shipped 2026-09-05 with **no retention
limit — append-only by design**. **Changed 2026-09-29** — Snehil
confirmed 30-day retention (`COMMENT_HISTORY_RETENTION_DAYS_`) after the
cell-budget diagnostic found this tab at 1,048,164 cells (2026-09-28).
`pruneCommentHistory_` (FN-307) archives every row past the window to
Drive, then removes it, on the same 4×/day trigger `logInteractionHistoryGs_`
already runs on. Confirmed policy, not `TBD` — see `docs/_planning/DB_ARCHITECTURE_REVIEW.md`'s
own "comment_history" section for the pre-2026-09-29 reasoning this
supersedes.

## Next action

none — Closed + Monitored.

## Closure evidence

Record committed for DOC-029; `docs/INDEX.md` `GS-006` → `Closed +
Monitored`, `Last Verified` 2026-09-10, links + "piggyback trigger"
recorded; `EXC-068`/`069`. No `docs/changes/` record (DOC-029).
