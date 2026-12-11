# Change record — cleanup plan Phase 4: duplicates merged (2026-12-11)

**Type:** Apps Script refactor (production + tests) + catalog update. **No behaviour change: every email stays byte-for-byte the same.** Not live until the changed `.gs` files are pasted; nothing to run afterwards (no trigger, Script Property or sheet changes).
**Source:** `docs/_planning/CODE_CLEANUP_PLAN_2026-12-10.md` Phase 4 (items U1..U7). File named `<date>-<slug>` rather than `<date>-<sha>` because the record was written before the commit existed.
**Backup:** git tag `backup/pre-phase4-2026-12-11` holds the code before the merges.

## Why

The same logic was written out several times (a lead list, a banner, a log read, a tab list). A fix made in one copy and missed in another is how the emails start to disagree. Each item below keeps one copy and points the old places at it; the old function names stay where other code calls them.

## What changed

| Item | Where | One copy now | Used by |
|---|---|---|---|
| U1 | `Tests_Mocks.gs` (tests only) | `TestFixture_leadRow_`, `TestFixture_bind_` | the test files that had their own `TestAIE_` / `TestCR_` / `TestEL_` / `TestEFC_` / `TestOE_leadRow_` and `TestCR_` / `TestEL_` / `TestSW_bind_` (removed); `TestRR_bind_` calls `TestFixture_bind_` |
| U3 | `AllIssuesEmailer.gs` | `scopedReportLeadsGs_`, `scopedReportOptsGs_`, `untouchedSinceMorningGs_`, `sendMorningThreadReplyGs_`, `morningRecordSaveGs_`, `morningRecordReadGs_` | the team other-source and project reports (their own function names kept) |
| U4 | `MovementTracker.gs` | `snapshotMaintenanceStepsGs_` (the 4 maintenance steps); `readSnapshotLeadRowsGs_(ss, who)` (now also returns `tabName`) | `snapshotOpenLeads_`, `continueSnapshotLeftovers`; the leads read also by `persistDailyCohortHistoryNow` |
| U5 | `EmailLedger.gs` | `logSpanFromDayGs_`, `logDayStartIndexGs_` | `emailLedgerReadRowsGs_`, `OpsAudit.gs` (`opsAuditReadAllIssuesLogGs_`, `opsAuditReadOvernightLogGs_`), `EmailInfra.gs` (`logTailFromDayGs_`) |
| U7 | `EmailInfra.gs` | `amberBannerHtmlGs_`, `testModeBannerGs_` | `AllIssuesEmailer.gs`, `OvernightEmailer.gs`, `EmailReroute.gs` |
| U7 | `EmailReroute.gs` | `emailRerouteInWindowGs_` | `emailRerouteIsActiveGs_`, `emailRerouteWasInForceGs_` |
| U7 | `InteractionHistoryLogger.gs` | `ensureLogSheetWithHeaderGs_` | `ensureCommentHistorySheet_`, `UnmatchedCommentLogger.gs`'s `ensureUnmatchedCommentsLogSheet_` |
| U7 | `OvernightEmailer.gs` | `buildAllIssuesCheckpointEmptyStateOptsGs_` (existing) | the two other empty-state placeholders |
| U7 | `EmailLedger.gs` | `emailOpsTabSpecsGs_` (one tab list); `emailLedgerReadRowsGs_` (existing) | `precreateEmailOpsTabsNow`, `pruneEmailOpsTabsGs_`; `showEmailLedgerTodayNow` |
| U7 | `OpsChecklistRunner.gs` | `weeklyCheckFailedLineGs_` | the 5 "check FAILED" lines of the weekly summary |
| - | `Tests_*.gs` | tests pointed at the shared helpers | - |

**Not done on purpose** (the copies differ, so merging would change output): U6 (the 10:00 and 17:00 CH-level reports; owner decision, skipped); in U7, the send-failure text, the cell-to-day-key copies, and the `Daily_Report` upsert (`emailLedgerReplaceDayBlockGs_` would change how duplicate rows are handled). U2 was done earlier with S6 (`pruneCommentLogGs_`, 2026-12-10).

## Email check

All 790 emails the test suite builds were captured before and after the change and compared: identical apart from run-to-run noise (timestamps, incident ids, stack-trace line numbers, and one counter that also differs between two runs of the unchanged code).

## Catalog

- New FN rows: `GS-001` FN-544 (`scopedReportLeadsGs_` / `scopedReportOptsGs_`), FN-545 (`morningRecordSaveGs_` / `morningRecordReadGs_` / `untouchedSinceMorningGs_` / `sendMorningThreadReplyGs_`); `GS-004` FN-546 (`amberBannerHtmlGs_` / `testModeBannerGs_`); `GS-006` FN-547 (`ensureLogSheetWithHeaderGs_`); `GS-008` FN-548 (`snapshotMaintenanceStepsGs_` / `readSnapshotLeadRowsGs_`); `GS-009` FN-549 (`weeklyCheckFailedLineGs_`); `GS-015` FN-550 (`logSpanFromDayGs_` / `logDayStartIndexGs_`), FN-551 (`emailOpsTabSpecsGs_`); `GS-022` FN-552 (`emailRerouteInWindowGs_`).
- Edited: `GS-006` FN-214, `GS-013` FN-252, `GS-018` FN-413 (their Calls column names the shared helper).
- A 2026-12-11 change entry was added to `GS-001`, `GS-004`, `GS-006`, `GS-008`, `GS-009`, `GS-010`, `GS-013`, `GS-015`, `GS-018`, `GS-022`.
- No `INDEX.md` or relationship change: every file-to-file use above (`GS-018`, `GS-004` -> `GS-015`; `GS-013` -> `GS-006`; `GS-001`, `GS-010`, `GS-022` -> `GS-004`) was already listed on both sides. The test helpers (U1) have no catalog rows.

## Deployment

1. Paste the changed `.gs` files into the live Apps Script project (the test files are optional; they never run on a trigger). Nothing to run.

## Closure evidence

- Email check: see above (790 emails, before vs after).
- `python3 test/check-catalog.py`: A/B/C/F OK, G and L clean, section P clean, RESULT clean (the D drift notes and the I and J notes are pre-existing).
- `python3 test/check-gs-registration.py`: exit 0.
