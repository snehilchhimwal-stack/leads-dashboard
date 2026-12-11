# Change record — `Daily_RM_Issues` census retired (2026-12-11)

**Type:** Apps Script change + catalog retirement. **Not live until pasted**; after pasting, run `backupDailyRmIssuesTabNow()` (a full copy of the tab as a new spreadsheet in the Drive archive folder; owner request) and then `retireDailyRmIssuesTabNow()`, once each, from the Apps Script editor. The retire tool refuses to run without a backup that still holds every row.
**Source:** owner decision, `docs/_planning/CODE_CLEANUP_PLAN_2026-12-10.md` Q1. File named `<date>-<slug>` rather than `<date>-<sha>` because the record was written before the commit existed; the commit that lands it is the "Retired In" commit.

## Why

The nightly 22:50 census wrote every open, SLA-flagged lead to the `Daily_RM_Issues` tab. It was built 2026-09-01 for the dashboard's Repeat Offenders section; that section moved to `Movement_Log` on 2026-09-04 and `7dc47ae` removed the dashboard's fetch, so nothing read the tab after that. It was still the biggest nightly job (~17 min, two 30-minute timeouts in October) and caused three 10-million-cell workbook crashes. The `Movement_Log`-based RM Performance ranking (`JS-008` on the dashboard; its `.gs` mirror stays in `GS-003`) replaces it.

## What changed

| Where | What |
|---|---|
| `DailyRmIssueLog.gs` | Everything above the "RM Performance — Phase 4" block deleted: the 22:50 capture (`captureDailyRmIssues_`, `captureDailyRmIssuesNow`), the ensure / prune / grid-size / backfill / repair / refill / diagnostics / date-repair / text-format helpers, `setupDailyRmIssueLog`, and the `DAILY_RM_ISSUE_*` / `BACKFILL_CHUNK_SIZE_` constants. New: a no-op `captureDailyRmIssues()` stub that only removes a leftover trigger, and the one-off `retireDailyRmIssuesTabNow()` (removes the trigger and the `DAILY_RM_ISSUE_DONE` / `DAILY_RM_ISSUE_DIAG` Script Properties, archives every row to Drive "Leads Dashboard Archive/Daily_RM_Issues" in 5,000-row CSV parts, checks the count, then deletes the tab; refuses to delete if an archive fails). The file is now RM Performance only (711 lines). |
| `Core.gs` | `dailyRmIssueDateKeyGs_` moved here unchanged (used by `UnmatchedCommentLogger.gs` and the retire tool). |
| `OpsChecklistRunner.gs` | The cell-usage CRITICAL message no longer names `pruneDailyRmIssueLogNow()`. |
| `Tests_DailyRmIssueLog.gs`, `Tests_MovementTracker.gs` | Census tests removed; the first now covers RM performance + the retire tool only, the second lost its "nightly distillation" check. |

## Catalog

- `SHEET-003` **retired**: `Component Status` / `Record Status` `Retired`, `## Retirement` added (Last Closed + Monitored at `9a7ca62`), moved to `docs/_archive/SHEET-003-daily-rm-issues.md`; `INDEX.md` row kept, Location pointed at the archive, relationships emptied. Coverage counts unchanged.
- `GS-003`: purpose / trigger / setup rewritten. FN-187..FN-189, FN-354..FN-366, FN-503..FN-506, CFG-035/036/097/098/099/139 and EXC-060..062/097/099/112..114/162/163 struck. New FN-538 (`captureDailyRmIssues` stub), FN-539 (`retireDailyRmIssuesTabNow`) and CFG-149. `SHEET-001`, `SHEET-003` dropped from Depends On; `SHEET-003`, `GS-013` from Used By.
- `GS-002`: new FN-540 (`dailyRmIssueDateKeyGs_`, was `GS-003` FN-354).
- `SHEET-003` (and where stale `GS-003`) removed from the relationships of `TAB-004`, `JS-022`, `EXT-001`, `DATA-002`, `SHEET-001`, `SHEET-002`, `GS-013` (record + `INDEX.md` row), with a 2026-12-11 note in each record's change section. Current-state mentions marked retired in `JS-008`, `FLOW-001`, `GS-008`, `GS-009`, `GS-012`, `architecture/apps-script-triggers.md` (trigger 5), `TEAM_CLAUDE_HANDOVER.md`, `EMAIL_OPS_OPERATING_MANUAL.md`, `sheets/README.md`, `validation/README.md` and `_templates/sheet-template.md`. Historical narrative (incidents, audits, `LOGIC_AUDIT.md`, `docs/_planning/`) left as written.
- `test/check-catalog.py` check L also reads `docs/_archive/` sheet records, so a retired tab that the retire tool still names in code counts as declared.

## Deployment

1. Paste the changed `.gs` files into the live Apps Script project.
2. Run `retireDailyRmIssuesTabNow()` once; read the Execution log: triggers removed, rows archived, file names, tab deleted.
3. If it throws, the tab is kept; fix the cause and run it again (identical archive files are reused).

## Closure evidence

- `python3 test/check-catalog.py`: A/B/C/F OK, section P has no `GS-003` notes, RESULT clean (the D drift notes are pre-existing).
- `python3 test/check-gs-registration.py`: exit 0.
