# GS-002 — Core.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `Core.gs` (575 lines) |
| **Owner** | Snehil |
| **Component Status** | Active |
| **Record Status** | Closed + Monitored |
| **Last Verified** | 2026-10-15 against commit `1f51394` - audit 2026-10-13 fixes CO-1/CO-2 (8ef279d): trashed Drive items never reused for archives; lone CR quoted in CSV |

## Purpose / reason to exist

The Apps Script foundation — shared row-parsing / stage-classification
primitives and the **one canonical IST-day helper** (`istDayKeyGs_`).
Every other `.gs` file depends on it. Its stage/funnel config
(`FUNNEL_ORDER_`, `STAGE_ALIASES_`, `CLOSED_STAGE_EXACT_`/`_STEMS_`) is
ported "verbatim" from the client's `CONFIG` (per its own comment), so
the two runtimes classify a lead's stage identically. It exists so the
backend has one place for "what stage is this," "is this lead open,"
and "what IST day is this instant."

## Responsibilities

- `canonicalStage_` / `isOppOrAbove_` / `isClosedStage_` / `isOpenLead_`
  — stage & open/closed classification (the `.gs` twin of `JS-006`'s
  funnel logic).
- `buildColIndex_` / `getVal_` / `resolveTabName_` — header-row column
  mapping.
- `istDayKeyGs_` / `pad2Gs_` — the canonical IST-day key.
- (`businessMinutesBetweenGs_`, business-hour math, was removed 2026-12-11: no production caller since 2026-10-19. The browser `businessMinutesBetween`, `JS-006`, stays.)
- `esc_` — HTML escaping for the email templates.
- `archiveRowsToDriveCsv_` / `archiveAppendManifestRow_` (added
  2026-09-21) — the shared Drive-CSV archival mechanism `pruneMovementLog_`
  (`GS-008`) and `pruneDailyRmIssueLog_` (`GS-003`, retired 2026-12-11) both call before
  dropping rows from their sheet, so pruned data is archived to Drive (zero
  cost against the workbook's 10,000,000-cell ceiling) instead of lost.
  One shared `ARCHIVE_ROOT_FOLDER_` ("Leads Dashboard Archive") with a
  per-table subfolder, plus one append-only `ARCHIVE_MANIFEST_FILE_`
  (`archive_log.csv`) logging every archive event across both tables.

## Trigger schedule

None — `Core.gs` installs no trigger and is called only from other `.gs`
files.

## Requires `setupXxx()` re-run when

Never — it has no `setupXxx()` and no schedule.

## Significant functions — `FN-XXX` sub-table

| ID | Function | Inputs | Outputs | Side effects | Calls | Called by | Reusable or feature-specific |
|---|---|---|---|---|---|---|---|
| FN-180 | `istDayKeyGs_(date)` `#L254` | a `Date` | `YYYY-MM-DD` IST string - **since 2026-10-14 via `istFormatGs_` (FN-438), no service call** | none | `istFormatGs_` (FN-438), `pad2Gs_` (FN-185) | every `.gs` file with a day boundary | reusable — the canonical backend IST-day key |
| FN-540 | `dailyRmIssueDateKeyGs_(cell)` `#L289` (moved here 2026-12-11 from `DailyRmIssueLog.gs`, where it was `GS-003` FN-354) | a date cell - a `Date`, or a string that starts `yyyy-MM-dd` | `'yyyy-MM-dd'` (IST) or `''` when unreadable | none (pure) | `istDayKeyGs_` (FN-180) | `GS-013` (`readClearedUnmatchedKeysGs_`), `GS-003` `retireDailyRmIssuesTabNow` (FN-539) | reusable - same name and behaviour as before the move; added 2026-10-08 (email audit P18) |
| FN-438 | `istFormatGs_(date, pattern)` (added 2026-10-14) | a `Date` and one of the three patterns this codebase uses (`yyyy-MM-dd`, `yyyy-MM-dd HH:mm`, `yyyy-MM-dd HH:mm:ss`) | the IST string, **byte-identical to `Utilities.formatDate(date, 'Asia/Kolkata', pattern)`**, computed by arithmetic (IST is UTC+05:30 all year) with NO service call; an instant outside 1946-01-01..9999-01-01, an invalid or non-Date value, or another pattern is handed to the real `Utilities.formatDate`, so those cases behave exactly as before | none (pure on the fast path) | `Utilities.formatDate` (fallback only) | `istDayKeyGs_` (FN-180), `_leadContentHashGs_` (`GS-008`), `logInteractionHistoryGs_` (`GS-006`), `scanUnmatchedCommentsGs_` / the Unmatched_Comments_Log dedupe (`GS-013`), `snapshotRunProblemsGs_` (`GS-008` FN-344) | reusable - the snapshot's per-lead loops made ~70,000 `formatDate` service calls per run and ran 3-10x slower when the platform was slow (`HANDOVER.md` section 8, 2026-10-14); `benchmarkSnapshotCostNow()` (`GS-008` FN-440) proves it against the real service |
| FN-181 | `canonicalStage_(stage)` `#L107` | a raw stage string | a `FUNNEL_ORDER_` entry or `null` | none | `STAGE_ALIASES_` | `isOppOrAbove_` (FN-182), `computeSlaFlags_` (`GS-012`), the emailers | reusable — **ported verbatim from `JS-006` `canonicalStage`** |
| FN-182 | `isOppOrAbove_(stage, closingReason, leadClosingReason)` `#L128` | stage + reasons | bool | none | FN-181 | the emailers, `DailyRmIssueLog.gs` | reusable — twin of `JS-006` `isOppOrAbove` |
| FN-183 | `isClosedStage_(stage)` / `isOpenLead_(stage, closingReason, leadClosingReason)` `#L138/#L184` | stage + reasons | bool | none | FN-181 | every emailer + logger (open-lead filter) | reusable — **`isOpenLead_` is the twin of `JS-006` `isLeadClosed`** (`LOGIC_AUDIT.md` Part 1 §4b) |
| FN-184 | `buildColIndex_(headerRow)` / `getVal_(row, colIndex, key)` / `resolveTabName_(ss)` `#L202/#L218/#L196` | a header row / a row + key / a spreadsheet | column-index map / a cell value / the leads tab name | none | `HEADER_ALIASES_` (`GS-004`) | every file that reads a leads row | reusable |
| FN-185 | `pad2Gs_(n)` `#L217` (this row also listed `businessMinutesBetweenGs_` until it was removed 2026-12-11) | a number | a 2-char string | none | — | the IST schedule/cutoff builders in `CycleReport.gs`, `EmailInfra.gs`, `EmailLedger.gs`, `EmailReroute.gs`, `EmailSweep.gs`, `FollowupTracker.gs`, `OpsAudit.gs`, `OvernightEmailer.gs` (not FN-180, which uses `istFormatGs_` since `c590758`); `businessMinutesBetweenGs_` had no production caller from 2026-10-19 (`4b83dae` removed its only use, `computeSlaFlags_`'s never-connected branch, `GS-012` RULE-089) and was removed 2026-12-11 with its `Tests_Core.gs` block; the JS `businessMinutesBetween` (`JS-006`) stays | reusable |
| FN-306 | `parseIstDayKeyOrDateGs_(cell)` `#L274` (added 2026-09-29) | a Sheet cell value | the parsed `Date` (day-level, local midnight), or `null` if unparseable | none (pure) | — | `pruneCommentHistory_` (`GS-006` FN-307), `pruneUnmatchedCommentsLog_` (`GS-013` FN-309) | reusable — handles a cell written by `istDayKeyGs_` (FN-180) coming back as EITHER the original string or a Sheets-auto-converted Date, same coercion class as `EXC-068`/`EXC-089` |
| FN-186 | `esc_(s)` `#L282` | any value | HTML-escaped string | none | — | `renderOvernightReportEmailHTML_` (`GS-004`), all email builders | reusable — the backend `esc` |
| FN-265 | `archiveRowsToDriveCsv_(tableName, header, rows, rowDateRangeLabel)` (added 2026-09-21) | table name + header/rows arrays + a date-range label | the created Drive `File`, or `null` if `rows` is empty | creates/reuses `ARCHIVE_ROOT_FOLDER_`/a per-table subfolder (since 2026-10-15 CO-1: only a non-trashed one, via FN-520), writes a dated CSV (a cell containing `"`, `,`, a line feed or - since CO-2 - a lone `\r` is quoted), appends a manifest row | `archiveAppendManifestRow_` (FN-266) | `pruneMovementLog_` (`GS-008`), `pruneDailyRmIssueLog_` (`GS-003`) | reusable — the shared archive mechanism both prune functions call |
| FN-266 | `archiveAppendManifestRow_(rootFolder, rowValues)` (added 2026-09-21) | the root folder + a row's values | none | reads + rewrites `ARCHIVE_MANIFEST_FILE_`'s whole content (no native Drive append); since 2026-10-15 (CO-1) a trashed ledger is ignored and a fresh one created, and a lone `\r` is quoted (CO-2) | — | FN-265 | reusable |
| FN-301 | `computeWorkbookCellUsageGs_(ss)` `#L529` (added 2026-09-28) | a spreadsheet | `{sheets, totalCells, ceiling, pctUsed}` — every tab's `getMaxRows()*getMaxColumns()` (the DECLARED grid, not data-bearing cells; see `pruneMovementLog_`'s own comment, `GS-008`), largest first | none (reads `ss.getSheets()`) | — | `reportWorkbookCellUsageNow` (FN-303), `buildWeeklyOpsChecklistSummary_` (`GS-009` FN-228) | reusable — the shared computation so the console report and the Monday alert can never disagree |
| FN-302 | `fmtCellsGs_(n)` `#L542` (added 2026-09-28) | a number | `'1,234,567'`-style comma-grouped string | none (pure) | — | FN-301's callers | reusable — no locale dependency, unlike `toLocaleString()` |
| FN-303 | `reportWorkbookCellUsageNow()` `#L549` (added 2026-09-28) | — | none | `Logger.log`s the full per-tab breakdown, largest first | FN-301, FN-302 | Apps Script editor (manual) | specific — the console-callable diagnostic |
| FN-348 | `countCsvRecordsGs_(text)` `#L477` | the text of a CSV written by `archiveRowsToDriveCsv_` | the number of CSV RECORDS (header included): line feeds inside quotes do not start a record; an escaped quote ("") never ends a quoted cell; empty text is 0 | none (pure) | - | `pruneCommentHistory_` (`GS-006`), `pruneUnmatchedCommentsLog_` (`GS-013`) - to prove an archive holds every row before deleting | reusable - **added 2026-10-07 (email audit P17)**; replaces `split('\n').length`, which counted physical lines and made both comment prunes refuse to run |
| FN-350 | `archiveRootFolderGs_()` `#L385` | none | the shared "Leads Dashboard Archive" Drive folder (created on first use); since 2026-10-15 (CO-1) the first NON-trashed folder of that name | creates the folder if missing (or if every match is in the Trash) | `DriveApp` | `archiveRowsToDriveCsv_` (FN-187 family), `commitArchiveManifestGs_` | reusable - **added 2026-10-08 (email audit P18)** |
| FN-351 | `findIdenticalArchiveFileGs_(folder, namePrefix, csv)` `#L405` | a table's archive subfolder, the file-name prefix (table + label), the CSV text about to be written | an existing, non-trashed file with that prefix and byte-identical text, else `null` (the "non-trashed" part is enforced only since 2026-10-15, CO-1) | none (reads only same-prefix files) | `Folder.getFiles()` | `archiveRowsToDriveCsv_` | reusable - **added 2026-10-08**; makes an archive idempotent so a retried prune cannot leave a second copy |
| FN-352 | `archiveChunksVerifiedGs_(tableName, header, rows, labelBase, chunkSize, usePartSuffix)` `#L423` | the rows about to be pruned | `[{file, label, rowCount, reused}]` | writes the archive CSV(s) (or reuses identical ones); on a failed proof or a failed chunk **moves the files this call created to the Drive trash** (never a reused one) and re-throws | `archiveRowsToDriveCsv_`, `countCsvRecordsGs_` (FN-348) | `pruneCommentHistory_` (`GS-006`), `pruneUnmatchedCommentsLog_` (`GS-013`), `pruneDailyRmIssueLog_` (`GS-003`) | reusable - **added 2026-10-08**; EXC-112 |
| FN-353 | `commitArchiveManifestGs_(tableName, entries)` `#L454` | the entries from FN-352 | none | appends the `archive_log.csv` rows for files not already listed (reads only a non-trashed ledger since CO-1); fail-open (a ledger failure never undoes a prune) | `archiveAppendManifestRow_` | the same three prunes, after their rows are gone from the sheet | reusable - **added 2026-10-08** |
| FN-520 | `firstUntrashedDriveItemGs_(iter)` / `isDriveItemTrashedGs_(item)` `#L395/#L392` (added 2026-10-15) | a DriveApp file/folder iterator / one Drive item | the first item of the iterator that is not in the Trash, else `null` / `true` only when the item has `isTrashed()` and it returns `true` (an item without `isTrashed()`, e.g. an older test mock, counts as live) | none (advances the iterator) | `isTrashed()` | `archiveRowsToDriveCsv_` (FN-265), `archiveRootFolderGs_` (FN-350), `findIdenticalArchiveFileGs_` (FN-351), `commitArchiveManifestGs_` (FN-353), `archiveAppendManifestRow_` (FN-266) | reusable - **audit 2026-10-13 CO-1**: DriveApp's by-name and `getFiles()` iterators also return trashed items; a trashed archive folder/file/ledger empties after ~30 days, so rows pruned "into" it would be lost |

## Config constants — `CFG-XXX` sub-table

| ID | Constant | Value | Meaning | Changing it affects |
|---|---|---|---|---|
| CFG-027 | `FUNNEL_ORDER_` | 9-stage list | canonical funnel ordering | every stage classification on the backend; **twin `CONFIG.FUNNEL_ORDER` (`JS-005`)** — ported verbatim |
| CFG-028 | `STAGE_ALIASES_` | alias map | raw stage → canonical | `canonicalStage_`; twin `CONFIG.STAGE_ALIASES` (`JS-005`) |
| CFG-029 | `CLOSED_STAGE_EXACT_` / `CLOSED_STAGE_STEMS_` | `['won','lost','junk','dead','not interested']` / `['cancel','close','reject']` | closed-stage detection | `isClosedStage_`; twins in `JS-005` |
| CFG-030 | IST offset | `+05:30` literal (no DST) | `istDayKeyGs_`'s day boundary | every backend IST computation (`LOGIC_AUDIT.md` Part 4 §4.6 — verified equivalent to the client mechanism) |
| CFG-065 | `ARCHIVE_ROOT_FOLDER_` / `ARCHIVE_MANIFEST_FILE_` (added 2026-09-21) | `'Leads Dashboard Archive'` / `'archive_log.csv'` | the shared Drive folder name and manifest filename `archiveRowsToDriveCsv_` creates/reuses | every archived-row destination; lives in whichever account owns the nightly trigger (`DriveApp` calls execute as the trigger owner) |
| CFG-066 | `HEADER_ALIASES_` `#L37` (added to the catalog 2026-09-21 — the constant itself is original to this file, just never had its own `CFG-XXX` entry before now) | ~24 keys, each an array of accepted header-text variants | maps the `leads` tab's real (tolerant) header text to canonical field keys | `buildColIndex_`/`getVal_` (FN-184) and everything that reads a `leads` row on the backend; **twin `HEADER_ALIASES` (`JS-009` `js/core-sheets-fetch.js`) — must be kept in sync, per `SHEET-001`'s own "Risks of changing this tab's structure"**. `SHEET-001`'s doc previously mis-cited this as `GS-004 CFG-037` — corrected 2026-09-21; `HEADER_ALIASES_` has always lived here (`GS-002`), never in `EmailInfra.gs`. |
| CFG-071 | `WORKBOOK_CELL_CEILING_` / `WORKBOOK_CELL_ALERT_WARN_PCT_` / `WORKBOOK_CELL_ALERT_CRITICAL_PCT_` `#L321` (added 2026-09-28) | `10000000` / `0.70` / `0.85` | the real Sheets 10M-cell-per-workbook ceiling, and the WARN/CRITICAL percentage-of-ceiling thresholds `GS-009`'s Monday alert reads | `computeWorkbookCellUsageGs_` (FN-301, the ceiling); `buildWeeklyOpsChecklistSummary_` (`GS-009` FN-228, the two thresholds) — see `HANDOVER.md` §9.2/9.3 for the three real crashes (09-06/09-19/09-24) this exists to give advance warning of |
| CFG-124 | `IST_OFFSET_MS_` / `IST_FAST_MIN_MS_` / `IST_FAST_MAX_MS_` (added 2026-10-14) | `19800000` (+05:30) / `Date.UTC(1946, 0, 1)` / `Date.UTC(9999, 0, 1)` | the offset and the instant range inside which `istFormatGs_` (FN-438) uses arithmetic instead of the service; Asia/Kolkata is exactly +05:30 from 1945-10-15, and `toISOString` is the plain 4-digit-year form below year 10000 | `istFormatGs_` - widening the range below 1946 would change results for old dates; every lead's content hash depends on the 'yyyy-MM-dd HH:mm:ss' output |

## Exceptions — `EXC-XXX` sub-table

| ID | Condition | Handling | User-visible result |
|---|---|---|---|
| EXC-058 | an unknown stage string | `canonicalStage_` returns `null`; callers treat it as pre-funnel | the lead classifies as "not updated" / earliest stage rather than erroring |
| EXC-059 | a header row missing an expected column | `buildColIndex_` leaves that key unmapped; `getVal_` returns `''` | the dependent flag is skipped, not a crash |
| EXC-165 | the archive root folder, a table's subfolder, an identical archive file or `archive_log.csv` exists only in the Drive Trash (added 2026-10-15, audit CO-1) | `firstUntrashedDriveItemGs_` (FN-520) skips it; a new folder/ledger is created, an archive is written fresh | none directly - the prune proceeds against a live folder; the trashed copy is left alone and expires on Drive's own schedule |

## Retired sub-table rows

Rows for code that no longer exists, moved here out of the live tables above (2026-12-11, owner decision) so those
tables show only current code. Each ID stays reserved and is never reused; the record's change log says why each went.

### Significant functions (retired)

| ID | Function | Inputs | Outputs | Side effects | Calls | Called by | Reusable or feature-specific |
|---|---|---|---|---|---|---|---|
| ~~FN-305~~ (retired 2026-12-11) | `removeOppConversionTrackingTabNow()` `#L552` (added 2026-09-29) | — | none | refuses (throws) if `Opp_Conversion_Tracking` has any data row below its header; deletes the tab outright otherwise (no Drive archive — an empty tab has nothing to archive) | — | Apps Script editor (manual) | specific — one-off cleanup of a dead scratch tab the cell-budget diagnostic (FN-301/303) surfaced 2026-09-28, confirmed zero code references anywhere, authorized for deletion by the owner 2026-09-29 |

### Exceptions (retired)

| ID | Condition | Handling | User-visible result |
|---|---|---|---|
| ~~EXC-103~~ (retired 2026-12-11) | `removeOppConversionTrackingTabNow` finds a data row below `Opp_Conversion_Tracking`'s header (added 2026-09-29) | throws `Error`, tab left untouched | a human sees the error in the Executions log and investigates why a tab confirmed empty/dead on 2026-09-28 now has real data, instead of it being silently deleted |

## Data lineage

Pure primitives — no data flows *through* `Core.gs`. Other `.gs` files
pass it rows/strings/dates and get back classifications. `FUNNEL_ORDER_`
etc. are the backend half of the cross-runtime config pairs audited in
`LOGIC_AUDIT.md` Part 4.

## Sheets touched

| `SHEET-XXX` | Read / Write | Which `FN-XXX` | Notes |
|---|---|---|---|
| — | — | — | `Core.gs` touches no Sheet directly; `resolveTabName_` reads sheet metadata only. `archiveRowsToDriveCsv_`/`archiveAppendManifestRow_` (2026-09-21) write to Drive, not a Sheet — see `CFG-065`. |

## Failure / error behaviour

Pure functions — an unknown stage or missing column degrades to a
sensible default, never a throw. Nothing here shows as Failed in
Executions on its own.

## Cross-runtime duplication

**This file is one half of the biggest config duplication in the
project.** `FUNNEL_ORDER_` / `STAGE_ALIASES_` / `CLOSED_STAGE_*` ↔
`CONFIG.*` (`JS-005`) — ported verbatim. `isOpenLead_` ↔ `isLeadClosed`
(`JS-006`). `istDayKeyGs_` ↔ `istDateKey` (`JS-005`) — different
mechanism, verified equivalent (`LOGIC_AUDIT.md` Part 4 §4.6).
(`businessMinutesBetweenGs_` ↔ `businessMinutesBetween` (`JS-006`) is no longer a pair: the `.gs` side was removed 2026-12-11, unused.) Every
one must be edited on both sides (`HANDOVER.md` §6).

## Not live until pasted

A `.gs` edit here is not running until pasted into the Sheet's Apps
Script editor and saved. No `setupXxx()` re-run needed (no trigger).

## UI relationships

N/A — backend-only.

## Architecture relationship

Apps Script backend foundation. Layer 7 (backend business logic — base)
in `LOGIC_AUDIT.md` Part 1 §1. Every other `GS-XXX` depends on it.

## Related documentation

`HANDOVER.md` §2, §6; `CLAUDE.md` (IST + duplication gotchas);
`LOGIC_AUDIT.md` Part 1 §4d, Part 3 §3.1, Part 4 §4.2/§4.6.

## Relationships

- **Depends On:** `GS-004` (`HEADER_ALIASES_` for `buildColIndex_`),
  `EXT-001` — the only dependency
- **Used By:** `GS-001`, `GS-003`, `GS-004`, `GS-005`, `GS-006`, `GS-024`, `GS-025`, `GS-027`
  `GS-008`, `GS-009`, `GS-010`, `GS-011`, `GS-012`, `GS-013`, `GS-014`, `GS-015`, `GS-016`, `GS-017`, `DATA-002`,
  `DATA-003`, `DATA-004` — every other production `.gs`
- **Related:** `JS-005` (`core-foundation.js`) + `JS-006`
  (`core-lead-model.js`) — the client twins of this file's config and
  classifiers

## Source of truth

`Core.gs` at `HEAD`.

## Validation

- **Method:** full read at `c82ec67`; function list verified by grep;
  the `FUNNEL_ORDER_` / IST-key logic cross-checked against
  `LOGIC_AUDIT.md` Part 3 §3.1 (the reproduced config) + Part 4 §4.6
  (IST equivalence). `Tests_Core.gs` runs in CI. Revalidated 2026-09-21
  (`3a19bdb`): read `archiveRowsToDriveCsv_`/`archiveAppendManifestRow_`
  directly in source; confirmed via that commit's own message that
  `Tests_Core.gs` gained archive assertions and all 778 local tests pass
  (`python3 test/run-gs-tests-headless.py`, reconfirmed clean this session).
- **Evidence:** `.github/workflows/test.yml` (`Tests_Core.gs`, last green
  run); `LOGIC_AUDIT.md` Part 3 §3.1, Part 4 §4.6; commit `3a19bdb`.
- **Status:** Validated 2026-09-21.

## Version / change reference

Verified at `c82ec67`; record created by DOC-029. Revalidated 2026-09-21
(`3a19bdb`) for the `archiveRowsToDriveCsv_`/`archiveAppendManifestRow_`
addition (this record's own catalog-drift note went unresolved for 2
commits before this pass — see `CLAUDE.md`'s drift-discipline rule, added
the same day).

**2026-10-07** (`58ab8e1`, email audit P17): `countCsvRecordsGs_` (`FN-348`) added next to `archiveRowsToDriveCsv_`. Root cause (found 2026-10-07 on the live data - `Comment_History` held 6,369 rows and `Unmatched_Comments_Log` 2,134 rows past their 30-day retention): the prune proved its Drive archive by counting `split('\n')` lines of the CSV, but a comment containing a line break is ONE record on several lines (the writer quotes it). With 102 multi-line comments the count read 6,518 against 6,369 and the prune threw "Drive archive holds ... but ... were expected - refusing to prune"; the throw was only logged, so nobody was told. The fixtures had only single-line comments. Fixed with `countCsvRecordsGs_` (`GS-002` FN-348). `docs/_planning/EMAIL_AUDIT.md` P17. **Not live until pasted.**

**2026-10-08** (`78e47f5`, email audit P18): `archiveRowsToDriveCsv_` takes `opts` (`skipManifest`, `info`) and now reuses an identical existing archive; new `FN-350`..`FN-353`. A prune archives first, proves the archive, then deletes. When the proof (or a later sheet write) failed, the files it had written stayed in Drive and the next run - 4 a day - wrote another identical copy: 14 extra `Comment_History` and 18 extra `Unmatched_Comments_Log` archives sat in Drive from 2026-10-03. Fixed in `Core.gs` (`FN-350`..`FN-353`): an identical archive is reused, a failed proof trashes the files that call created, and the `archive_log.csv` row is written only after the rows are gone. `docs/_planning/EMAIL_AUDIT.md` P18. **Not live until pasted.**

**2026-10-14** (`c590758`): `istFormatGs_` (FN-438, `CFG-124`) added and `istDayKeyGs_` (FN-180) now uses it. Why: the snapshot's per-lead loops (hashing every lead, computing SLA flags) made tens of thousands of `Utilities.formatDate` service calls per run and ran 3-10x slower when the platform was slow (the 14 Oct 06:08 run took 946 s and skipped its maintenance steps; `HANDOVER.md` section 8). The result is byte-identical to the service (asserted in `Tests_Core.gs` and, against the REAL service, by `benchmarkSnapshotCostNow()`), so no lead's content hash changes. Also: `businessMinutesBetweenGs_` (FN-185) now advances its cursor forward-only and stops after 4,000 passes - it ended only because each pass reached the next IST midnight, so a day key that was ever wrong at a day boundary would have frozen it (a hang in the snapshot and every email job, found when the formatter mutations hung the test run instead of failing it). **Not live until pasted.**

**2026-10-15** (`8ef279d`, audit 2026-10-13 CO-1, CO-2): archive reuse now skips anything in the Drive Trash - the root folder, a table's subfolder, an identical archive file and the `archive_log.csv` ledger all go through the new `firstUntrashedDriveItemGs_` (FN-520, EXC-165), since DriveApp iterators return trashed items and a trashed archive empties after ~30 days (rows pruned into it would be lost). Both CSV escapers (`archiveRowsToDriveCsv_`, `archiveAppendManifestRow_`) now also quote a cell holding a lone `\r`, which some CSV readers treat as a record end. Tests in `Tests_Core.gs`. **Not live until pasted.**

**2026-12-11** (`Daily_RM_Issues` census retired, cleanup plan Q1; `../changes/2026-12-11-census-retirement.md`): `dailyRmIssueDateKeyGs_` moved here unchanged from `DailyRmIssueLog.gs` (new FN-540; `GS-003` FN-354 struck) because the census that owned it was deleted and `GS-013` and the retire tool still use it. `pruneDailyRmIssueLog_`, one of the two original callers of the Drive archive, is gone; `archiveRowsToDriveCsv_` is also used once by `retireDailyRmIssuesTabNow()` (`GS-003` FN-539).

**2026-12-11** (cleanup plan Phase 3, dead code, no behaviour change; `../changes/2026-12-11-phase3-dead-code.md`): `businessMinutesBetweenGs_` removed (no production caller since 2026-10-19, `4b83dae`); FN-185 now lists `pad2Gs_` only, and the Responsibilities and Cross-runtime duplication sections say so. Its JS twin `businessMinutesBetween` (`JS-006`) is still used and stays. The `dailyRmIssueDateKeyGs_` block (FN-540) moved a few lines up, above the `ARCHIVE_ROOT_FOLDER_` comment; no change to it. `Tests_Core.gs` lost the removed function's tests.

**2026-12-11** (cleanup plan Phase 5, owner-approved, no behaviour change; `../changes/2026-12-11-phase5-decisions.md`): Q2 - the finished one-off `removeOppConversionTrackingTabNow` (FN-305, run 2026-09-29) was removed with its tests in `Tests_Core.gs`; FN-305 and its exception EXC-103 moved to `## Retired sub-table rows` (a personal name in FN-305 replaced by "the owner"). The `archiveRowsToDriveCsv_` comment no longer names the removed `removeEarlyCorruptedMovementLogDataNow` (`GS-008`). Pre-removal code: git tag `backup/pre-phase5-2026-12-11`.

## Revalidation trigger

Any commit touching `Core.gs` or `Tests_Core.gs`; **any of `FUNNEL_ORDER_`
/ `STAGE_ALIASES_` / `CLOSED_STAGE_*` changes** (requires the `JS-005`
twin to change — `HANDOVER.md` §6); `istDayKeyGs_`'s offset logic
changes; `buildColIndex_` / `HEADER_ALIASES_` mapping changes;
`ARCHIVE_ROOT_FOLDER_`/`ARCHIVE_MANIFEST_FILE_` or the archive CSV shape
changes.

## Handover relationship

`HANDOVER.md` §2 names the file ("Apps Script shared foundation … ported
from `js/core.js`"); §6 lists the config duplication pairs it anchors.
Current as of 2026-09-09. A config change must update `HANDOVER.md` §6
and the `js/` side in the **same commit** (`CLAUDE.md` gotcha).

## Lifecycle / retention

N/A — code.

## Next action

none — Closed + Monitored.

## Closure evidence

Record committed for DOC-029; `docs/INDEX.md` `GS-002` → `Closed +
Monitored`, `Last Verified` 2026-09-10, links recorded; `CFG-027`..`030`
(the backend half of the cross-runtime config pairs), `EXC-058`/`059`
recorded. No `docs/changes/` record (DOC-029).
