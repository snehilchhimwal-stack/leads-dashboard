# Change record — cleanup plan Phase 5: owner decisions Q1-Q7 (2026-12-11)

**Type:** Apps Script removal + refactor (production + tests) + catalog update. **No behaviour change: every email stays the same, and routing is unchanged.** Owner-approved 2026-12-11. Not live until the changed `.gs` files are pasted; nothing to run afterwards (no trigger, Script Property or sheet changes).
**Source:** `docs/_planning/CODE_CLEANUP_PLAN_2026-12-10.md` section 7 (Phase 5, Q1..Q7). File named `<date>-<slug>` rather than `<date>-<sha>` because the record was written before the commit existed.
**Backup:** git tag `backup/pre-phase5-2026-12-11` holds the code before the change, including every removed function and pin.

## Why

Phase 5 was the list of questions only the owner could answer: whether to delete finished one-off tools (HANDOVER §18.5 had said to keep them as no-ops), whether to retire the old standalone 10:00 sender, what to do with addresses in public files, and whether to touch the protected RM hierarchy files. Code that has done its job and has no caller still has to be read, pasted and kept in step with the code around it. One of the tools (`debugFollowupStatusNow`) no longer matched what the 13:00 job does, so its answers could mislead.

## Decisions and what changed

| Q | Decision | What changed |
|---|---|---|
| Q1 | Retire the `Daily_RM_Issues` census | Already shipped in `df9e93f` (`2026-12-11-census-retirement.md`). |
| Q2 | Delete the finished one-off tools | See the removed-code table below. `UnmatchedCommentLogger.gs` `dedupeUnmatchedCommentsNow` is **kept on purpose**: it is the repair tool if duplicates come back. The `DailyRmIssueLog.gs` one-offs went with Q1. |
| Q3 | Retire `sendOneOvernightEmail_` | The old per-region 10:00 sender (no production caller since the 2026-09-23 two-checkpoint redesign) is removed. Its two Gmail-failure tests ("operation not allowed", and other errors, both telling ops to check Gmail Drafts) and the OE-07 TEST MODE test now run against `sendCombinedMorningEmail_`; its other test blocks were removed because combined-send twins already existed. |
| Q4 | The 13:00 wait for typed suggestions | Already shipped in `df9e93f` (P1). |
| Q5 | Project-report addresses in `AllIssuesEmailer.gs` | **Left as they are** (owner decision). No change. |
| Q6 | RM hierarchy files (protected) | (a) `RmHierarchySync.gs` `RMSYNC_PINNED_OVERRIDES_`: the 34 manager / add-row pins the live sync state already recorded as "now matches HR" were removed (they were inert: no protection, no listing). All 14 leaver pins stay (a leaver pin keeps protecting its name even after it matches), and so does the 1 manager pin still pending in HR Live. (b) `RmHierarchy.gs`: the 138-line header comment is replaced by a 25-line current one (the live tabs and the nightly sync are the source of truth). (c) `RmHierarchySync.gs`: new shared helpers `rmSyncAssertTabHeaderGs_(sheet, tail, withFound)`, `rmSyncBackupTabGs_(rows, label)` and `rmSyncBackupDirectoryGs_(directorySheet, label)` replace 3 copies of the header check and 5 copies of the backup code; every message and backup file name is unchanged. |
| Q7 | Keep the `typeof X === 'function'` guards | No change. |

### Removed code (Q2, Q3)

| File | Removed | Ran / last use |
|---|---|---|
| `MovementTracker.gs` | `removeEarlyCorruptedMovementLogDataNow` | 2026-09-17, the Sep 2026 data-loss/restore cleanup |
| `MovementTracker.gs` | `removeDedupIncidentRowsNow` + `DEDUP_INCIDENT_FROM_` / `DEDUP_INCIDENT_TO_` | 2026-09-25, the `opp_at` header incident's 52,060 junk rows |
| `MovementTracker.gs` | `removeStaleMovementLogBackupTabNow` + `STALE_MOVEMENT_LOG_BACKUP_TAB_` | 2026-09-28, the leftover backup tab |
| `OvernightEmailer.gs` | `backfillTodaysOvernightLogRecipientsNow` | 2026-08-25 one-off (marked deprecated since 2026-10-13) |
| `OvernightEmailer.gs` | `downloadNoIssueLeadsNow`, `debugFollowupStatusNow` | console diagnostics; the second no longer matched the 13:00 job |
| `OvernightEmailer.gs` | `sendOneOvernightEmail_` (Q3) | no production caller since 2026-09-23 |
| `AllIssuesEmailer.gs` | `removeTestModeAllIssuesRowsNow`, `removeAllIssuesLogRowsInWindowGs_`, `testModeRowsRecipientGs_`, `TEST_MODE_ROWS_FROM_` / `_TO_` / `_EXPECTED_` | 2026-09-26, the 2026-09-24 TEST MODE rows |
| `Core.gs` | `removeOppConversionTrackingTabNow` | 2026-09-29, the empty `Opp_Conversion_Tracking` tab |

Their tests were removed too (`Tests_MovementTracker.gs`, `Tests_OvernightEmailer.gs`, `Tests_AllIssuesEmailer.gs`, `Tests_Core.gs`). Comments in `Core.gs`, `DailyRmIssueLog.gs`, `EmailInfra.gs`, `InteractionHistoryLogger.gs`, `MovementTracker.gs`, `OvernightEmailer.gs`, `AllIssuesEmailer.gs` and `RmHierarchy.gs` that named a removed function now describe it as retired or name its replacement; `clearAllRmHierarchyExclusionsNow`'s closing log line no longer tells the user to run the removed backfill.

## Verification

- Tests: 4,838 passed, 0 failed, in all three runs (normal, `--tz UTC`, `--at 2026-12-12T00:00:20+05:30`).
- Email check: all 787 emails the test suite builds were captured with the old and the new production code and compared: identical, apart from a one-second difference in one backup file name's timestamp (known run-to-run noise).
- Registration, name lookups, the 13:00 follow-up single path and the runtime parity checks: OK.

## Catalog

- Retired (moved unchanged, struck, to each record's `## Retired sub-table rows`): `GS-001` FN-299, FN-341; `GS-002` FN-305, EXC-103 (a personal name in FN-305 replaced by "the owner"); `GS-008` FN-285, FN-304, EXC-102; `GS-010` FN-233, FN-446, FN-447. `removeEarlyCorruptedMovementLogDataNow` and the removed constants had no rows of their own. IDs stay reserved.
- New FN rows: `GS-014` FN-553 (`rmSyncAssertTabHeaderGs_`), FN-554 (`rmSyncBackupTabGs_`), FN-555 (`rmSyncBackupDirectoryGs_`).
- Edited: `GS-004` FN-324, FN-325, FN-329, FN-338 (Called by); `GS-010` FN-236, FN-272, FN-279, FN-441 and the Sheets-touched row; `GS-014` FN-370, FN-373, FN-524, FN-531 (Calls), CFG-147 (the pin list now), RULE-092 (why leaver pins stay); `GS-008` Responsibilities; `GS-010` Purpose and Responsibilities; `SHEET-014` writers and function list; `EXT-002` and `DATA-005` (the 10:00 sender).
- A 2026-12-11 change entry was added to `GS-001`, `GS-002`, `GS-004`, `GS-008`, `GS-010`, `GS-011`, `GS-014`, `SHEET-014`, `EXT-002`, `DATA-005`.
- `HANDOVER.md` (§4.3 console utilities, §4.3.1, §8) and `docs/TEAM_CLAUDE_HANDOVER.md` §18.2-18.6, §18.9 and the open-items list updated: the one-offs are no longer kept as no-ops, and the `sendOneOvernightEmail_` decision is made.
- No `INDEX.md` or relationship change: no file-to-file use was added or removed.

## Deployment

1. Paste the changed `.gs` files into the live Apps Script project (the test files are optional; they never run on a trigger). Nothing to run.
2. After pasting, the removed functions disappear from the editor's Run menu; that is expected.

## Closure evidence

- Tests and email check: see Verification.
- `python3 test/check-catalog.py`: A/B/C/F OK, E/G/H/K/L/M/N/O/P clean, RESULT clean (the D drift notes and the I and J notes are pre-existing).
