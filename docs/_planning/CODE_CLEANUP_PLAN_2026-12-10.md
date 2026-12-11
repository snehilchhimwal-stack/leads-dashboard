# Apps Script cleanup and speed plan — 10 Dec 2026

**Status (2026-12-11):** all phases done or skipped by owner decision; see the status line under each section and the first measurements in section 11. (Originally a proposal: items were approved by ID, and anything changing an email's content or recipients needed Snehil's explicit OK.)

**How this was built:**
- A static scan of all 50 `.gs` files: 23 production files (20,256 lines) and 27 test files, covering 1,187 definitions and who calls each.
- Six file-by-file reviews.
- The 9–10 Dec Executions logs.

The main claims were re-checked in the code and are marked *(checked)*. Items marked *(review)* come from a reviewer and were not re-checked line by line.

## 1. Where the time goes today

| Job | Time (9–10 Dec) | Main cost |
|---|---|---|
| Snapshot, 4×/day | 137–274 s; **killed at the 30-min limit** on 9 Dec 12:44 and 10 Dec 00:18 | The Comment_History duplicate check reads all ~48,400 logged rows: 26 s → 96 s → 226 s → past the limit |
| Snapshot catch-up (after a kill) | 442 s | The same read again (226 s of it) |
| Nightly census `captureDailyRmIssues`, 22:50 | 1,047 s | ~15 min pass between the prune and "Captured 2595 flagged lead(s)" |
| 13:00 follow-up email | 216 s | Up to 100 s of it is a fixed wait |
| 17:00 / 10:00 emails | 138 s / 112 s | — |
| Watchdog, hourly | 4–22 s × 24 | Re-checks the address setup every hour |
| 16:30 report, sweeps, audits, HR sync | 5–23 s each | Cheap |

A good day uses about 57 min of script time, and a day with a snapshot kill about 107 min. The census alone is about 30% of a good day.

## 2. Phase 0 — measure first (no behaviour change)

**M1.** [DONE 2026-12-10, not yet deployed: watchdog, 22:50 capture, 10:00 and 13:00 jobs] Add `[timing]` log lines to the jobs that have none:
- the 10:00 and 13:00 jobs (OvernightEmailer.gs ~970, ~2013);
- each census step (archive, rewrite, date re-check, grid size, capture write);
- the watchdog (jobs, address check, incidents).

The 17:00 job already logs timings (AllIssuesEmailer.gs ~306, ~338). Several savings below are estimates; one day of these logs settles them. Risk: low.

## 3. Phase 1 — stop the snapshot kills (highest value)

**S1 — [DONE 2026-12-10, 21ee744: 49,089 keys stored in 26 s] Store the duplicate-check key and read only that column.** *(checked: InteractionHistoryLogger.gs:237)*
- **Today:** every run reads 8 columns × all rows only to rebuild each row's key.
- **Change:**
  - The key is already computed when a row is appended (`commentHistoryDedupKeyGs_`). Write it to a new column J and make the check read column J only.
  - Rows with a blank J (older rows) fall back to building the key from B/G/H as today.
  - A hand-run tool fills the existing ~48k rows once, in 5,000-row chunks, and can resume.
- **Missed or double-logged rows:** none. The key is identical, and it is written in the same `setValues` as its row.
- **Expected:** the read drops from 26–226 s (and the kills) to about 5–10 s.
- **Stored data:** **yes** (new column J). Risk: medium.
- **Rejected alternatives:**
  - A per-lead "newest comment" marker misses back-dated comments.
  - Reading only the newest rows fails because a lead's latest comment can be up to 30 days old.
  - CacheService expires after 6 h, so the cold-start worst case stays.

**S2 — [DONE 2026-12-10, 21ee744] Make that read interruptible.**
- Read in 5,000-row chunks and check the deadline between chunks. If time runs out, stop before appending; the next run rescans.
- The read also sits inside `withRetry_`, so a timed-out 48k-row read can be repeated up to 3 more times. That is a likely reason the midnight run went silent for 26 minutes (not proven).
- Risk: low.

**S3 — [DONE 2026-12-10, 21ee744: 2,757 keys stored; ~3,000 Unmatched rows have no lead id, likely checkbox-only rows left by an earlier clean-up, tidy with S6] Same as S1 + S2 for Unmatched_Comments_Log.** *(review)*
- **Today:** it reads 7 columns × all rows with no time limit at all, taking 13–139 s (UnmatchedCommentLogger.gs ~203-240).
- **Change:** the key goes in a new column K. Columns I–J (the human reviewed/note columns) are untouched.
- **Stored data:** **yes**. Risk: medium.

**S4 — [DONE 2026-12-10, not yet deployed: Script Property DAILY_COHORT_EVALUATED_THROUGH; a late-eligible day now waits for the next IST midnight] Daily_Cohort_History: decide before the big read.** *(checked: MovementTracker.gs:1674 vs :1683)*
- **Today:** it reads 8 Movement_Log columns before it checks the small "days already archived" column, though on most runs no new day is due.
- **Change:** check first, and read only when a day is due. This needs a record of days already evaluated, because days with zero leads are never archived.
- **Expected:** 52–70 s drops to about 2 s on roughly 3 of 4 runs. Risk: medium.

**S5 — [DONE 2026-12-10, not yet deployed: plans from the snapshot's read + the rows appended since; same plan as the fresh reads] Movement_Log prune: reuse the rows this run already read.** *(review)*
- **Today:** it re-reads 3 columns, taking 44–47 s (MovementTracker.gs ~1163-1181).
- **Change:** re-check only the expired rows under the lock, and fall back to today's path if anything moved.
- **Expected:** about 30 s saved per run. Risk: medium.

**S6 — [DONE 2026-12-10, not yet deployed: shared pruneCommentLogGs_ (U2 done with it); empty rows removed; appends grow the grid] Comment prunes: delete the expired top block instead of rewriting ~46k kept rows.** *(review)*
- Rows are appended in date order, so the expired rows sit together at the top. Archive that block, then call `deleteRows`. Fall back to today's rewrite if the rows are out of order.
- **Expected:** 5–56 s drops to a few seconds. Risk: low–medium. Pairs with U2.

**Expected after Phase 1:** about 90–130 s per snapshot run, and no more kills. Each kill costs 30 min plus a ~7-min catch-up. These are estimates.

## 4. Phase 2 — other speed wins

**Status 2026-12-11:** P3-P8 built and tested (P7 without the M1 measurement first: one write instead of two per sent reply). P1 (Q4 answer) and the census retirement (Q1 answer) shipped with them in `df9e93f`; P2 is no longer needed (the census is gone).

| ID | Change | Where | Saves | Risk | Email change? |
|---|---|---|---|---|---|
| P1 | 13:00 job: stop polling Lead_Followups once a poll brings nothing new. Today it polls 6 times, 20 s apart, for up to 100 s of sleep *(checked)*. A "Generate" still running keeps adding suggestions, so it is still waited for. | OvernightEmailer.gs:1387-1388, 1482 | up to ~100 s/day | L–M | Rarely: a suggestion typed in the cut window misses the email (see Q4) |
| P2 | Census, **only if kept** (Q1): delete the expired top block instead of rewriting ~18k kept rows every night *(checked: DailyRmIssueLog.gs:714-719)*, and use `istFormatGs_` instead of `Utilities.formatDate` for each date cell (up to ~54k service calls) | DailyRmIssueLog.gs ~426-434, 714-726 | probably most of the 15 min (M1 confirms) | M | No |
| P3 | 16:30 report: when a re-route is active it reads the whole leads tab twice, once in the re-route review (added 9 Dec) and once for the freshness line. Read it once and pass it to both. Freshness needs only one column. | CycleReport.gs ~279-286, 340; EmailReroute.gs ~351-365 | a few s | L | No |
| P4 | Watchdog: check the address setup every 6 h, not hourly; it alerts at most once a day anyway. The P&L-head check should read Manager_Directory only, not the whole hierarchy. Read Incident_Log's status column first, and full rows only if something is held. | EmailInfra.gs ~195, 1311; EmailLedger.gs ~778 | ~2–6 s × 24 runs/day, and less clash with the 23:00 jobs | L | No |
| P5 | 17:00 and 10:00: each sent email fetches its Gmail thread twice; reuse the first fetch. Email_Ledger's date column is read 3 times per run; read it once. | AllIssuesEmailer.gs ~895/902, ~434; OvernightEmailer.gs ~496/881; EmailLedger.gs ~354, ~624 | 1 Gmail call per email, plus 1–2 s per run | L–M | No |
| P6 | Overnight_Log and AllIssues_Log are never pruned, and are read in full to use one day's rows. Start reading at that day's first row, as `emailLedgerReadRowsGs_` already does. | OvernightEmailer.gs ~671, 1125, 1747, 2036; AllIssuesEmailer.gs ~420 | small now, grows daily | L | No |
| P7 | 13:00: about 5 write-then-flush cycles per bucket. Merge the two adjacent writes (columns 9–10). Measure first (M1). | OvernightEmailer.gs ~1953, ~1986; EmailInfra.gs ~253-258 | unknown | L | No |
| P8 | Cache `detectFollowupModifiersGs_` per comment, as `inferOutcomeGs_` already is. The output is identical, and only the GS side changes. | FollowupEngine.gs ~668-679, ~1159-1164 | CPU on the 3 email runs | L | No |

## 5. Phase 3 — delete dead code (no behaviour change)

| ID | What | Where | Also |
|---|---|---|---|
| D1 | `DAILY_CHECKLIST_STAGES_`: no reference anywhere *(checked)* | DailyChecklist.gs:27 | — |
| D2 | `historyQuoteRequirementGs_` + `historyQuoteGs_`: no caller since the 23 Nov "never quote comments" rule *(checked)* | FollowupEngine.gs:813-823 | Their JS twins, also uncalled: js/core-outcome-engine.js:932, 939 |
| D3 | `historyNoReachAdviceGs_`: no caller *(checked)* | FollowupEngine.gs:879-884 | JS twin :995. Edit `test/check-followup-single-path.py:28-34` in the same commit. |
| D4 | Wrappers only tests call (13 Oct audit P3, still open) *(checked)*: `allIssuesRecoveryTargetsGs_`, `allIssuesLateCutoffPassedGs_`, `chLevelReportRoleGs_` and its 2 constants, `cycleFreshnessLevelGs_`, `emailLedgerSkipGs_`, `businessMinutesBetweenGs_`, `countTodayCommentEntries_`, `_latestContentHashByKeyGs_` | AllIssuesEmailer.gs ~934-940; EmailInfra.gs ~318-333; CycleReport.gs ~276; EmailLedger.gs ~546; Core.gs ~247-269; FollowupEngine.gs:80; MovementTracker.gs:530-552 | Point those tests at the real functions |
| D5 | `computeRmPerformanceGs_`: tests only; production uses the cohorts version | DailyRmIssueLog.gs ~1727 | Switch the tests to `computeRmPerformanceCohortsGs_` |
| D6 | The weekly checklist's "rollout grace" branch, always off since 2 Nov | OpsChecklistRunner.gs ~67-79, ~107-153, ~250-266 | Tests_OpsChecklistRunner.gs ~162-206 |
| D7 | 9 Dec leftovers: the old trigger name `continueCommentHistoryLog`, plus 2 constants that equal existing ones | MovementTracker.gs ~1953 | Tests_InteractionHistoryLogger.gs ~430-433 |
| D8 | Dead test helper `TestSL_headings_` | tests | — |
| D9 | *(optional, larger)* `baselineMap`: no longer read (SlaEngine.gs ~203), but still built and passed through ~10 functions in 5 files | 5 files | Many test edits |

D1–D8 remove about 180 production lines plus their test blocks, with no change to any email or tab.

**Status 2026-12-11:** D1-D8 done (backup tag `backup/pre-phase3-2026-12-11`; removed code in `docs/_archive/code/2026-12-11-phase3-removed-code.md`). D7's two constants are still used, so they were moved to MovementTracker.gs, not removed; no `continueCommentHistoryLog` trigger or function existed live. D9 skipped (owner decision).

## 6. Phase 4 — merge duplicates (output must stay byte-for-byte the same)

| ID | What | Where | Saves | Risk |
|---|---|---|---|---|
| U1 | Tests: the same lead-row builder is copied in 7 test files (138 uses), and a bind helper in 3. Move both to `Tests_Mocks.gs`, which already has `TestFixture_*`. | Tests_* | ~80 lines | L |
| U2 | [DONE 2026-12-10 with S6: pruneCommentLogGs_] The two comment prunes are ~64% the same; make one shared helper (do it with S6) | InteractionHistoryLogger.gs ~365-418; UnmatchedCommentLogger.gs ~425-482 | ~60 | M |
| U3 | Team and project reports: the 13:00 follow-ups are ~90% the same (lines ~1279-1290 and ~1473-1484 are identical). The report builders differ only in labels and the row filter. | AllIssuesEmailer.gs ~1116-1319 vs ~1344-1518 | ~160 | M; compare rendered emails before and after |
| U4 | The snapshot phase list is written twice (normal run and catch-up), and the leads-tab read 4 times | MovementTracker.gs ~914-949 vs ~1976-1990 | ~40 | M |
| U5 | "Find the day's first row in a log" is written 4 times | EmailLedger.gs ~174; OpsAudit.gs ~215-248; FollowupTracker.gs ~152-181 | ~60 | M |
| U6 | The 10:00 and 17:00 CH-level reports share ~60%. Lowest value; optional. | OvernightEmailer.gs ~134-229; AllIssuesEmailer.gs ~638-740 | ~60–100 | M |
| U7 | Small repeats, listed below the table | various | ~100 | L |

The small repeats in U7:
- send-failure text, in 3 places;
- amber banner HTML, in 4;
- empty-state options, in 3;
- turning a cell into a day key, in 6;
- the Daily_Report upsert, which re-implements `emailLedgerReplaceDayBlockGs_`;
- `showEmailLedgerTodayNow`, which re-implements the ledger read;
- the Email Ops tab lists, which are kept in 2 places;
- the 2 near-identical re-route "in force" checks;
- 5 copies of the same try/catch in the weekly checklist;
- 2 identical "ensure tab + headers" functions.

**Status 2026-12-11:** U1, U3, U4 and U5 done (backup tag `backup/pre-phase4-2026-12-11`; `docs/changes/2026-12-11-phase4-merge-duplicates.md`). U7 done except the items whose copies differ, so merging them would change output: the send-failure text, the cell-to-day-key copies, and the Daily_Report upsert (`emailLedgerReplaceDayBlockGs_` handles duplicate rows differently). U6 skipped (owner decision). U2 was done earlier with S6. All 790 emails the test suite builds were compared before and after: identical apart from run-to-run noise.

## 7. Phase 5 — decisions for Snehil

**Q1 — Retire the nightly `Daily_RM_Issues` census?**
- **Who reads it:** nothing *(checked)*. No `.gs` outside its own file opens it, and the dashboard's fetch was removed (js/core-fetch-and-render.js:652).
- **Cost:** it is the biggest job, at about 17 min a night. It writes about 2,600 rows a night and has caused three 10-million-cell crashes.
- **If yes:**
  - Archive the tab to Drive (docs/HOW_TO_RETIRE_A_COMPONENT.md).
  - Remove the 22:50 trigger, about 1,100 lines (DailyRmIssueLog.gs up to ~1163), and most of its tests.
  - Keep the RM-performance part (from ~1165) and `isPreSalesRmGs_`, which the Vir report uses.
  - Move `dailyRmIssueDateKeyGs_` to Core.gs, because the Unmatched logger uses it.
- **Not checked:** whether anyone opens the tab by hand.

**Q2 — Delete the finished one-off tools?** HANDOVER §18.5 says to leave them as safe no-ops. Together they come to about 950 lines.
- **MovementTracker.gs:** `removeEarlyCorruptedMovementLogDataNow`, `removeDedupIncidentRowsNow` and `removeStaleMovementLogBackupTabNow` (~215 lines, all recorded as done).
- **OvernightEmailer.gs:**
  - `backfillTodaysOvernightLogRecipientsNow` (74 lines, marked deprecated).
  - `downloadNoIssueLeadsNow` (61 lines).
  - `debugFollowupStatusNow` (121 lines). It no longer matches what the 13:00 job does, so its answers can mislead.
- **DailyRmIssueLog.gs:** `refillDailyRmIssueAssignedAtNow`, the two `backfill…FromMovementLogNow` tools and `repairDailyRmIssuesMissingFieldsNow` (~345 lines). These go anyway if Q1 is yes.
- **AllIssuesEmailer.gs:** `removeTestModeAllIssuesRowsNow` and its constants (~60 lines).
- **Core.gs:** `removeOppConversionTrackingTabNow` (~24 lines).
- **UnmatchedCommentLogger.gs:** `dedupeUnmatchedCommentsNow` (49 lines). Keep it until S3 has run cleanly for a while, because it is the repair tool if duplicates come back.

**Q3 — `sendOneOvernightEmail_`.**
- 114 lines, called only by tests. HANDOVER §18.2 calls this a pending policy decision.
- If retired: first move its two "check Gmail Drafts" failure tests to the combined send, then remove 5 test blocks.

**Q4 — The 13:00 wait for typed suggestions (P1).** The options are to keep the full 100 s, stop when nothing new arrives, or drop the wait. This is email logic, so it needs an explicit OK.

**Q5 — Addresses in the public repo.**
- EmailInfra.gs:48 says the repo is public and that addresses live only in the git-ignored private table. Two sets of addresses are still in public files:
  - 7 corporate addresses in `PROJECT_REPORTS_GS_` (AllIssuesEmailer.gs:1330-1335);
  - 1 personal Gmail address in a constant only tests use (EmailInfra.gs:324, which D4 removes).
- Moving the project-report addresses to names plus the private table changes how recipients are found, so it needs an OK.
- Removing them from the files does not remove them from git history.

**Q6 — RM hierarchy files (protected).** These changes need an OK, and none of them changes routing:
- Drop the manager pins that the nightly report already shows as "now matches HR".
- Shorten the outdated header text (RmHierarchy.gs ~1-138).
- Share the header check and the backup row mapping, each currently written 3 times in RmHierarchySync.gs.

Not recommended: caching the hierarchy load. Each run already reads it only 1–4 times.

**Q7 — The ~25 `typeof X === 'function'` guards in the Email Ops files.** Recommendation: keep them, because they stop a half-pasted project from crashing.

**Status 2026-12-11:** all seven answered (backup tag `backup/pre-phase5-2026-12-11`; `docs/changes/2026-12-11-phase5-decisions.md`). Q1 and Q4 shipped earlier in `df9e93f`. Q2 done: the finished one-offs in MovementTracker.gs, OvernightEmailer.gs, AllIssuesEmailer.gs and Core.gs were deleted with their tests (the DailyRmIssueLog.gs ones went with Q1); `dedupeUnmatchedCommentsNow` kept on purpose as the repair tool. Q3 done: `sendOneOvernightEmail_` retired; its two Gmail-Drafts failure tests and the OE-07 TEST MODE test now run against `sendCombinedMorningEmail_`, the other blocks already had combined-send twins. Q5: the project-report addresses stay as they are (owner decision, no change). Q6 done: the 34 pins already recorded as "now matches HR" removed (all 14 leaver pins and the 1 still-pending manager pin kept), the RmHierarchy.gs header cut from 138 to 25 lines, and one shared header check and two shared backup helpers in RmHierarchySync.gs (messages unchanged). Q7: guards kept. Tests 4,838 passed, 0 failed (normal, `--tz UTC`, `--at 2026-12-12T00:00:20+05:30`); all 787 test-suite emails identical before and after apart from one backup file name's timestamp.

## 8. Phase 6 — bugs and doc gaps found on the way

| ID | Problem | Where | Email change? |
|---|---|---|---|
| B1 | The 13:00 email can show an old typed suggestion as "typed <1h ago". The push rewrites column G (the time) to "now" for every row but keeps the old suggestion in F, so the age shown is always the push time *(checked)*. Open since the 10 Oct audit (C-1). | OvernightEmailer.gs:1429, 1447 | Yes (the age text becomes correct) |
| B2 | A TEST MODE run writes to Lead_Followups, because the push is not behind `writeUnlessTestModeGs_` *(checked at the call)*. 10 Oct audit C-2. | OvernightEmailer.gs:2172 | No |
| B3 | Re-route review (added 9 Dec): if `reviewEmailReroutesNow` is run by hand before 16:30, the report's "Re-routes ended today" list is empty, because it lists only the rows the 16:30 run itself ended. Fix: list every row marked ENDED today. | CycleReport.gs, EmailReroute.gs | Yes (cycle report only) |
| B4 | Docs: `reviewEmailReroutesNow`, `runSnapshotCatchupNow` and `sendProjectReportsNow` are not documented, and HANDOVER §11 says Incident_Log is never pruned, but it is pruned at 90 days | docs | No |

**Status 2026-12-11:** B1-B4 done, owner-approved (backup tag `backup/pre-phase6-2026-12-11`; `docs/changes/2026-12-11-phase6-bugs.md`). B1: a `Lead_Followups` row that already holds a typed suggestion keeps its own `updated_at`, so the 13:00 "(typed Xh ago)" caption is no longer reset by the push (caption text only). B2: the 13:00 "add missing leads" step is `addMissingLeadFollowupsGs_`, which writes nothing in TEST MODE and logs a failure instead of throwing. B3: the 16:30 report's "Re-routes ended today" lists every row ENDED today, its own review's ends first and those ended earlier by hand marked as such (`cycleReportReroutesEndedTodayGs_`). B4: `reviewEmailReroutesNow`, `runSnapshotCatchupNow` and `sendProjectReportsNow` documented (FN-558..FN-560 and both handovers); the team handover now gives the five Email Ops tabs' real retention (90 days, archived to Drive by the 16:30 report). Tests 4,846 passed, 0 failed (normal, `--tz UTC`, `--at 2026-12-12T00:00:20+05:30`); all 787 emails of the pre-Phase-6 tests identical on old and new code apart from timing noise.

## 9. Suggested order

1. M1 together with S1–S3, which stop the kills; then S4–S6. Deploy one item at a time and watch the next snapshot run.
2. Decide Q1 (the census), the biggest single saving.
3. Phase 3 (D1–D8) as one change with no behaviour difference.
4. B1–B4, then P1–P8.
5. Phase 4 merges last, since they need the most care per line saved.

## 10. Ground rules and how each item ships

**Ground rules:**
- `RmHierarchy.gs` and `RmHierarchySync.gs` are protected, and `RmHierarchy.private.gs` is never read.
- The JS↔GS twins are deliberate, so any twin change edits both sides and runs the parity and twin checks.
- `_leadContentHashViaServiceGs_` and `benchmarkSnapshotCostNow` stay.
- Follow-up advice is still decided from the whole comment history.

**How each item ships:**
1. Run the headless test suite (4,964 passing today) and the static checks: registration, catalog, and runtime globals (baseline of 9). Run the runtime-parity and twin-behaviour checks whenever a JS twin is touched.
2. Commit and push only with an OK. Then apply to the live project (`test/match-live-gs.py --push` or the editor patch), confirm the hashes match, and update docs/STALENESS_TRACKER.md.
3. S1 and S3 ship with their one-time fill tool. Check that a second run appends 0 rows.
4. Each retired component gets an `_archive/` record (docs/HOW_TO_RETIRE_A_COMPONENT.md).

## 11. Expected result (estimates; M1 confirms)

| | Today | After Phases 1–2 (census unchanged) | Also with Q1 = retire |
|---|---|---|---|
| Snapshot run | 137–442 s; 2 kills in 2 days | ~90–130 s; no kills | same |
| Script time per day | ~57 min on a good day, ~107 min with a kill | ~45 min | ~25–30 min |

**First measurement, 11 Dec 2026** (Executions page, 7 days of runs; only a few runs since the last changes went live, so re-check after a full week):
- **Snapshot:** 140 s, 57 s and 45 s on 11 Dec, against 129–1,803 s before. The last kill was 10 Dec 00:18; none since S1–S6 went live.
- **Triggered script time, 00:00–16:35:** 16.8 min on 11 Dec, against 21–32 min on 5–8 Dec and 68–70 min on 9–10 Dec (kill days). A full day without the census should land at about 22–25 min, inside the 25–30 min estimate. Confirm on 12 Dec that no 22:50 census run appears.
- **13:00 email:** 182 s, against 214–327 s on 5–10 Dec. **10:00 email:** 135 s, in its usual 112–176 s range (no change expected).
- **Watchdog:** mostly 3–17 s. One run (11 Dec 05:06) took 180 s; its `[timing]` lines show every step slow at once (address check 43 s, usually a few seconds), so it looks like a slow-Sheets moment, not a code problem. Watch for repeats.
