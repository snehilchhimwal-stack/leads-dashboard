# Change record — cleanup plan Phase 3: dead code removed (2026-12-11)

**Type:** Apps Script + dashboard JS dead-code removal + catalog update. **No behaviour change.** Not live until the changed `.gs` files are pasted; nothing to run afterwards (no trigger, Script Property or sheet changes).
**Source:** `docs/_planning/CODE_CLEANUP_PLAN_2026-12-10.md` Phase 3 (items D1..D8). File named `<date>-<slug>` rather than `<date>-<sha>` because the record was written before the commit existed.
**Backup:** git tag `backup/pre-phase3-2026-12-11` holds the code before the deletions; `docs/_archive/code/2026-12-11-phase3-removed-code.md` holds each removed block.

## Why

Each item below had no caller outside tests: some were replaced by a newer version and never deleted, some lost their only caller when a rule changed, and one was a grace period that ran out on 2026-11-02. Keeping them meant code that looked live but was not, and tests that kept them looking used.

## What changed

| Item | Where | What was removed (or moved) | Why it was dead |
|---|---|---|---|
| D1 | `DailyChecklist.gs` | `const DAILY_CHECKLIST_STAGES_` | never read |
| D2 | `FollowupEngine.gs`, `js/core-outcome-engine.js` | `historyQuoteRequirementGs_` / `historyQuoteGs_` and JS twins `historyQuoteRequirement` / `historyQuote` | no caller since 2026-11-23 ("follow-up reads every comment but quotes none") |
| D3 | `FollowupEngine.gs`, `js/core-outcome-engine.js`, `test/check-followup-single-path.py` | `historyNoReachAdviceGs_` and JS twin `historyNoReachAdvice`; the check script no longer lists them (its decider-only list is now empty) | no caller since 2026-11-25 |
| D4 | `AllIssuesEmailer.gs` | `allIssuesRecoveryTargetsGs_`, `allIssuesLateCutoffPassedGs_` | thin wrappers; the recovery calls `EmailLedger.gs`'s shared reader directly |
| D4 | `EmailInfra.gs` | `chLevelReportRoleGs_`, `CH_REPORT_NO_ROLE_EMAILS_`, `CH_REPORT_NO_ROLE_NAMES_` | CH-level subjects show the region, no role, since 2026-11-23 |
| D4 | `CycleReport.gs` | `cycleFreshnessLevelGs_` | one-line wrapper; use `leadsFreshnessLevelGs_` |
| D4 | `EmailLedger.gs` | `emailLedgerSkipGs_` | never called in production |
| D4 | `Core.gs` | `businessMinutesBetweenGs_` | its SLA rule went 2026-10-19 (`4b83dae`). The JS `businessMinutesBetween` (`js/core-lead-model.js`) is still used and stays |
| D4 | `FollowupEngine.gs` | `countTodayCommentEntries_` | rule changed 2026-11-02 |
| D4 | `MovementTracker.gs` | `_latestContentHashByKeyGs_` | replaced 2026-10-15 by `_latestContentHashFromRowsGs_` |
| D5 | `DailyRmIssueLog.gs` | `computeRmPerformanceGs_` | `reportRmPerformanceNow` uses `computeRmPerformanceCohortsGs_` since 2026-11-16 |
| D6 | `OpsChecklistRunner.gs` | the "too early to judge" (`neverObserved`) bucket of `checkStaleComponents_` and its weekly summary line, `FEATURE_USAGE_TRACKING_STARTED_GS_`, the header ROLLOUT NOTE. `checkStaleComponents_` returns `{status, stale, recent}` | the grace ended 2026-11-02; the bucket was always empty after |
| D7 | `MovementTracker.gs`, `InteractionHistoryLogger.gs` | `continueSnapshotLeftovers` no longer also deletes triggers named `continueCommentHistoryLog` (checked: no such trigger or function exists live). `COMMENT_HISTORY_SNAPSHOT_HARD_STOP_S_` / `COMMENT_HISTORY_FOLLOWUP_BUDGET_S_` **moved** to `MovementTracker.gs` next to `SNAPSHOT_CATCHUP_PHASES_`, values unchanged | the old name was the first version's; only `MovementTracker.gs` reads the constants |
| D8 | `Tests_StaleLeads.gs` | `TestSL_headings_` | unused test helper |
| - | `Core.gs`, `SlaEngine.gs`, `js/tab-movement.js` | the `dailyRmIssueDateKeyGs_` block moved a few lines up (above the `ARCHIVE_ROOT_FOLDER_` comment); comment edits | tidy-up |
| - | `Tests_*.gs` | tests of the removed code removed or pointed at the code that replaced it | - |

## Catalog

- Struck (`~~ID~~ (retired 2026-12-11)`, rows kept): `GS-001` FN-406; `GS-003` FN-190; `GS-004` CFG-145; `GS-009` CFG-084, EXC-108.
- Edited, not struck (the row lists several names and only some were removed; the row says which name it used to list): `GS-002` FN-185 (`pad2Gs_` stays), `GS-004` FN-529 (`chLevelReportRealToGs_` stays), `GS-005` FN-210 (`parseDatedCommentEntries_` / `latestCommentTimestamp_` stay), `GS-015` FN-388, `GS-016` FN-404 (`cycleLeadsFreshnessGs_` stays), `GS-019` CFG-119.
- New: `GS-003` FN-543 (`computeRmPerformanceCohortsGs_` / `splitRmPerformanceCohortsGs_` / `logRmPerformanceRankingGs_`, in the code since 2026-11-16 but never catalogued), replacing FN-190; FN-195 points at it.
- Current-state text fixed: `GS-002` Responsibilities + Cross-runtime duplication; `GS-003` Responsibilities + Cross-runtime duplication; `GS-005` Responsibilities + Used By; `GS-008` FN-296; `GS-009` Responsibilities, FN-322, CFG-083 and `#L` anchors; `GS-012` Depends On; `JS-021` Cross-runtime duplication; `DATA-002` step 4 + Source of truth; `SHEET-018` Destination.
- No CFG rows existed for the moved `COMMENT_HISTORY_*` constants or for D1..D3's other names, so nothing to move or strike for them; `GS-006`, `GS-008` and `JS-007` record the change in their change sections.
- A 2026-12-11 change entry was added to every record above. No `INDEX.md` change (it has no sub-component rows, and no relationship changed). Dated history entries left as written.

## Deployment

1. Paste the changed `.gs` files into the live Apps Script project. Nothing to run.
2. The dashboard JS change ships with the normal site deploy; it removes unused functions only.

## Closure evidence

- `python3 test/check-catalog.py`: A/B/C/F OK, G and L clean, section P has no notes, RESULT clean (the D drift notes and the I and J notes are pre-existing).
- `python3 test/check-gs-registration.py`: exit 0.
