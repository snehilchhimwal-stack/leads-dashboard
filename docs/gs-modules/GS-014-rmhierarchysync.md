# GS-014 — RmHierarchySync.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `RmHierarchySync.gs` |
| **Owner** | Snehil |
| **Component Status** | Active (report-only until `enableRmHierarchySyncApplyNow` is run) |
| **Record Status** | Closed + Monitored |
| **Last Verified** | 2027-01-02 against commit `7a65950` - `RMSYNC_REGION_AS_`, standing CH for Dubai, Mayur Panjari's pin; before that 2027-01-02 against `0f603d2` - region, role and intern checks (see the version entry of that date); before that 2026-10-19 against `2b67916` (pinned changes, `RULE-092`) |

## Purpose / reason to exist

Keeps `RM_Hierarchy` (`SHEET-006`) and `Manager_Directory` (`SHEET-007`) in step with the company HR roster sheet
(`16l-0STI31eL4oly0u1jVVHujzqNASmH5K8l83ahstJQ`, first tab) **every night, unattended**. Until 2026-10-08 the only way was
the manual routine: export "HR Live", run `test/refresh-rm-hierarchy.py`, paste `RmHierarchy.gs`, run `rebuildRmHierarchy()`. That
routine lapsed twice (Zoya Fathima missing for ~13 days; three reports routed to a manager who had left 3 months earlier), and a
manager change reaches the emails only when someone remembers to run it. The sync does the unambiguous part of that routine
itself and emails a report of the rest. Design and decisions: `docs/_planning/RM_HIERARCHY_NIGHTLY_SYNC.md`.

## Responsibilities

- Read the HR sheet by id (the script owner's account needs link access), check its header cells at fixed positions
  (`parseHrRosterGs_`), and stop if the layout changed or fewer than 250 people are listed.
- Compare it with the live tab and decide (`computeRmHierarchySyncPlanGs_`, pure): new joiners, stale manager fields, possible
  leavers, manager emails.
- Apply only what is unambiguous, only when `RM_HIERARCHY_SYNC_APPLY` is `true`, never more than 25 changes a night, after a Drive
  backup (`applyRmHierarchySyncPlanGs_`); read every change back.
- Email the report (`buildRmHierarchySyncReportGs_`) to Snehil Chhimwal, Sushil Kannojiya and Ashish Ivlekar - new items once, the
  open ones again on Mondays.
- Recognise an RM_Hierarchy name that is not in the HR sheet but is an old spelling of exactly ONE current person (a dropped middle name, an initial, a label like "Pnl" or "S 1 Account", a spelling slip) and list it once, in its own section, instead of as a possible leaver.
- **Never** removes a person, never overwrites a hand-written email, never writes a field it is not sure of.

## Trigger schedule

`setupRmHierarchySync()` installs ONE trigger for `syncRmHierarchyNightly`: `atHour(23).nearMinute(15).everyDays(1)` in
`Asia/Kolkata`. The run goes through `withEmailJobLockGs_` (`GS-004`), so it takes the script lock and leaves a run record, and
`emailJobScheduleGs_` (`GS-004`) lists it so the hourly watchdog alerts when it did not run by 23:30.

## Requires `setupXxx()` re-run when

Only when the run time changes (`RMSYNC_RUN_HOUR_` / `RMSYNC_RUN_MINUTE_`): run `setupRmHierarchySync()` again. First install:
paste the file, run `setupRmHierarchySync()` once, then `syncRmHierarchyNightlyNow()` for a report-only report.

## Significant functions — `FN-XXX` sub-table

| ID | Function | Inputs | Outputs | Side effects | Calls | Called by | Reusable or feature-specific |
|---|---|---|---|---|---|---|---|
| FN-367 | `parseHrRosterGs_(values)` `#L204` | the HR sheet's rows | `{problems, people, count}`; people keyed by normalised name with role, team, email (`@` only), current chain names, exited flag | none (pure) | `normPersonName_` (`GS-011`) | FN-373, FN-375 | specific |
| FN-368 | `classifyRmSyncJoinerGs_(person, roleByKey)` `#L278` | a person, name -> role | `{confidence, fields, notes}`; HIGH only when every chain name resolves, by that name's own role, to a distinct tier | none (pure) | — | FN-369 | specific - the rule `test/refresh-rm-hierarchy.py` `classify_new_joiner` uses |
| FN-369 | `computeRmHierarchySyncPlanGs_(hr, rows, directory)` `#L297` | parsed HR sheet, tab rows, directory rows | `{newJoiners, newJoinersLow, fixes, needsHuman, leavers, emailFills, emailChanges, directoryAdds}` | none (pure) | FN-368 | FN-373, FN-375 | specific - RULE-038..RULE-041 |
| FN-370 | `applyRmHierarchySyncPlanGs_(ss, sheet, rows, directorySheet, directory, plan, day)` `#L694` | the plan and the live tabs | `{problems, backupUrls}` | Drive backup CSVs of both tabs; cell writes (re-checked just before each), appended rows + checkboxes, directory emails/rows; read-back | FN-554 / FN-555 (backups, over `archiveRowsToDriveCsv_`, `GS-002`), `withRetry_` (`GS-004`) | FN-373 | specific |
| FN-371 | `rmSyncAttentionItemsGs_(plan)` / `rmSyncChangeLinesGs_(plan)` `#L565/#L585` | the plan | report lines; attention items with a stable id | none | — | FN-373, FN-374 | specific |
| FN-372 | `buildRmHierarchySyncReportGs_(info)` / `rmSyncRecipientsGs_(hr)` `#L600/#L675` | run facts / the HR sheet | `{subject, body}` / the recipient addresses | none (recipients read the private table by name, then the HR row) | `resolvedEmailForNameGs_`, `opsAlertEmailGs_` (`GS-004`) | FN-373 | specific |
| FN-373 | `runRmHierarchySyncGs_(opts)` `#L776` | `{now}` | the run summary | reads the HR sheet and both tabs; may write them (apply on); emails the report; saves state | all of the above (the tab header check is FN-553) | FN-374 | specific |
| FN-374 | `syncRmHierarchyNightly()` / `syncRmHierarchyNightlyNow()` `#L1370/#L1387` | — | — | the lock + run record; alerts ops and re-throws on a crash | `withEmailJobLockGs_`, `notifyOpsAlertGs_` (`GS-004`) | the trigger / Apps Script editor | specific |
| FN-375 | `setupRmHierarchySync()`, `enable/disableRmHierarchySyncApplyNow()`, `showRmHierarchySyncPlanNow()`, `showRmHierarchySyncStatusNow()` `#L681/#L695/#L699/#L64/#L81` | — | — | trigger install; Script Property switch; read-only logs | FN-367, FN-369 | Apps Script editor (manual) | specific |
| FN-377 | `rmSyncNameTokensGs_`, `rmSyncEditDistanceGs_`, `rmSyncTokenCloseGs_`, `rmSyncNearNameGs_(rowName, person)` `#L97/#L128` | a name; an HR person | `true` when the name is an old spelling of that person | none (pure) | — | FN-369 | specific - RULE-042 |
| FN-376 | `rmHierarchySyncIsActiveGs_()` `#L551` | — | `true` when apply is on or the sync has ever applied | none | — | `rebuildRmHierarchy` (`GS-011`) | specific |
| FN-524 | `removeRmHierarchyLeaversGs_(names, opts)` / `removeRmHierarchyLeaversNow()` / `removeRmHierarchyLeaversForceNow()` (+ `rmSyncOpenLeadsForNamesGs_`, `rmSyncForgetLeaverItemsGs_`) `#L881/#L989/#L991/#L860/#L972` (added 2026-10-16) | names to remove (`RMSYNC_CONFIRMED_LEAVERS_`), `{force, now}` | `{removed, blocked, notFound, wouldRemove, backupUrl, directoryRows, managerRefs, testMode}` | Drive backup CSV of `RM_Hierarchy` (`RM_Hierarchy_sync_backup`, label `before_leaver_removal_<day>`), then deletes the matching rows; drops those people from the sync state. Reads the leads tab and `Manager_Directory` only. TEST MODE writes nothing | FN-553 (header check), FN-554 (backup), `isOpenLead_`, `buildColIndex_` (`GS-002`), `normPersonName_` (`GS-011`), `withRetry_` (`GS-004`) | the Apps Script editor (one-off) | specific |
| FN-531 | `rmSyncEvaluatePinsGs_(pins, pinsDone, hr, rows)` / `rmSyncPinnedOverridesGs_()` / `rmSyncPinIdGs_(pin)` / `applyRmHierarchyReassignmentsGs_(pins, opts)` / `applyRmHierarchyReassignmentsNow()` (added 2026-10-19) | the pinned overrides (`RMSYNC_PINNED_OVERRIDES_`), the remembered `pinsDone`, the parsed HR sheet, the tab rows / `{now}` | `{pending, resolved, protectedKeys, leaverNames}` / `{changed, already, notFound, wouldChange, problems, backupUrl, directoryNotes, testMode}` | evaluation: none (pure). Reassignment: Drive backup `RM_Hierarchy_sync_backup/before_reassignment_<day>` (no backup, no write), writes `tl/tm/rh/ch` + appends a note on exact-name rows not already as pinned, read-back; TEST MODE writes nothing; `Manager_Directory` only reported | `normPersonName_`, FN-553 (header check), FN-554 (backup), `withRetry_` | FN-369, FN-372, FN-373; Apps Script editor (manual) | specific - RULE-092 |
| FN-553 | `rmSyncAssertTabHeaderGs_(sheet, tail, withFound)` (added 2026-12-11, cleanup plan Phase 5 Q6) | the `RM_Hierarchy` sheet, the message ending (e.g. `so nothing was changed.`), whether to quote the header found | nothing; throws `RM_Hierarchy's header row is not "..."` (+ ` (found "...")` when `withFound`) + the ending unless row 1 is `RMSYNC_TAB_HEADER_` | reads row 1 | `rmSyncStr_` | FN-373 (with the header found), FN-524, FN-531 (`applyRmHierarchyReassignmentsGs_`) | specific - one copy of the check that was written 3 times; messages unchanged |
| FN-554 | `rmSyncBackupTabGs_(rows, label)` (added 2026-12-11, cleanup plan Phase 5 Q6) | the `RM_Hierarchy` rows read, a file label (`before_sync_<day>` / `before_leaver_removal_<day>` / `before_reassignment_<day>`) | the Drive file, or a falsy value when the backup failed (each caller then writes nothing) | Drive CSV in `RM_Hierarchy_sync_backup` (no manifest row) | `archiveRowsToDriveCsv_` (`GS-002`) | FN-370, FN-524, FN-531 | specific - one copy of the backup row mapping that was written 3 times |
| FN-555 | `rmSyncBackupDirectoryGs_(directorySheet, label)` (added 2026-12-11, cleanup plan Phase 5 Q6) | the `Manager_Directory` sheet, a file label (`before_sync_<day>` / `before_directory_removal_<day>`) | the Drive file, or a falsy value when the backup failed | Drive CSV of the directory's 6 columns in `Manager_Directory_sync_backup` (no manifest row) | `archiveRowsToDriveCsv_` (`GS-002`) | FN-370, `removeManagerDirectoryRowsGs_` | specific - one copy of the directory backup that was written 2 times |

## Business rules implemented — `RULE-XXX` sub-table

| ID | Rule | Where | Duplicated elsewhere? |
|---|---|---|---|
| RULE-038 | A stale `tl`/`tm`/`rh`/`ch` is auto-fixed when the person's current HR chain holds exactly ONE name and that name's role maps to that field, or (since 2027-01-02, not for `ch`) when every name in it has a known, different rank; otherwise it is reported (with a suggestion when the whole chain resolves) | FN-369 | the Python `test/refresh-rm-hierarchy.py` (Section 3) - same rule, kept in step by hand |
| RULE-039 | A new person is added only when every current-chain name resolves to a distinct tier (HIGH); sales-track roles only; Magnet teams and exited people never | FN-368, FN-369 | `test/refresh-rm-hierarchy.py` `classify_new_joiner`, `SALES_TRACK_ROLES`, `OUT_OF_SCOPE_TEAMS`, `ROLE_TO_FIELD` |
| RULE-040 | A person missing from the HR sheet or with an Exit date is only reported, never removed; reported on first sight, then every Monday while open | FN-369, FN-373 | — |
| RULE-041 | A `Manager_Directory` email is filled only when blank; a different HR email is reported; a row is added only for a manager who is in the HR sheet | FN-369 | — |
| RULE-042 | A row not in the HR sheet by exact name is an OLD SPELLING (not a leaver) only when exactly one current (not exited) HR person is a near match: same words ignoring initials, numbers and "Pnl"/"Account"; or one name's words are all in the other's (a dropped middle name, at least two shared words, at most two extra); or the same number of words each within a small edit distance (1 for 5-6 letters, 2 for 7+; a swap of neighbours counts once); or a label ending "Account" whose single remaining word is another person's first name. Zero, several or only-exited matches stay possible leavers, with the similar HR names listed | FN-377, FN-369 | — |
| RULE-088 | A confirmed leaver is removed from the live tab only by a person running `removeRmHierarchyLeaversNow`: exact name match after case/space normalisation; a person with OPEN leads still assigned is refused (lead ids logged) unless the force variant is run; backup first, no backup no write; re-running is a no-op; `Manager_Directory` and other rows naming them are reported, never changed | FN-524 | - |
| RULE-092 | A PINNED user-confirmed change (`RMSYNC_PINNED_OVERRIDES_`) is never reverted by the sync, in apply mode either: while HR Live disagrees (a manager pin: a pinned value missing from the person's HR chain, or a `was` name still in it; a leaver pin: HR still lists the person as current staff or as any current person's manager) the row gets no fix and no "needs a person" item, and the report lists it EVERY night under "PENDING IN HR LIVE" with HR's value vs ours (never silenced by the "already reported" state; a night with only that still sends). When HR matches, it is listed ONCE under "NOW MATCHES HR", remembered in the state (`pinsDone`), and a manager pin is inert from then on (so it can be deleted from the list, as on 2026-12-11); a leaver pin keeps protecting its name even after it matches, so it stays. A confirmed leaver (pinned, or in `RMSYNC_CONFIRMED_LEAVERS_`) is never re-added as a new joiner, never written as anyone's manager by a fix, never added to `Manager_Directory` | FN-369, FN-372, FN-373, FN-531 | `RM_HIERARCHY_RAW_` (`GS-011`) holds the same values by hand; a test asserts they agree |

## Config constants — `CFG-XXX` sub-table

| ID | Constant | Value | Meaning | Changing it affects |
|---|---|---|---|---|
| CFG-100 | `RMSYNC_HR_SHEET_ID_`, `RMSYNC_RUN_HOUR_`/`MINUTE_` | the HR sheet id, `23` / `15` | where the roster is and when the job runs | which sheet is read; the trigger (re-run `setupRmHierarchySync`) and the watchdog's deadline |
| CFG-101 | `RMSYNC_MIN_PEOPLE_`, `RMSYNC_MAX_CHANGES_` | `250`, `25` | a smaller roster is a broken read; more changes than this in a night are held | the two safety gates |
| CFG-102 | `RMSYNC_HR_COL_*`, `RMSYNC_HR_CHAIN_COLS_`, `RMSYNC_HR_HEADER_EXPECT_` | name 1, role 2, team 15, exit 17, mail 35, chain 6/8/10/12 | the HR layout (0-indexed) and the header labels checked there | a change in the HR sheet's columns stops the run until these are updated |
| CFG-103 | `RMSYNC_APPLY_PROPERTY_`, `RMSYNC_STATE_PROPERTY_` | `RM_HIERARCHY_SYNC_APPLY`, `RM_HIERARCHY_SYNC_STATE` | the apply switch (`true` = write) and the "already told you" memory | report-only vs apply; which items are new tonight |
| CFG-104 | `RMSYNC_REPORT_NAMES_` | Snehil Chhimwal, Sushil Kannojiya, Ashish Ivlekar | who gets the report (addresses resolved by name; the repository is public) | the report recipients |
| CFG-147 | `RMSYNC_PINNED_OVERRIDES_` | since 2026-12-11 (cleanup plan Phase 5, Q6): 14 leaver pins and 1 manager pin still pending in HR Live (names in the code only); the 34 manager / add-row pins the sync had already recorded as "now matches HR" were removed (inert). Leaver pins stay after they match: a leaver pin keeps protecting its name | user-confirmed changes the sync must keep while HR Live lags | what the sync protects and lists nightly; what `applyRmHierarchyReassignmentsNow` writes. Add an entry per future case |

## Exceptions — `EXC-XXX` sub-table

| ID | Condition | Handling | User-visible result |
|---|---|---|---|
| EXC-115 | the HR sheet cannot be opened, its layout changed, or it lists fewer than 250 people | the run throws before changing anything; the job wrapper alerts ops and re-throws | an ops alert; Executions shows Failed; routing keeps using the tab as it was |
| EXC-116 | more than 25 changes would be written in one night | nothing is written; the report is headed HELD with the full list | a report to the three recipients |
| EXC-117 | a cell or email was edited by a person after the sync read it | that single change is skipped and listed under "problems while applying" | the person's edit survives; ops is alerted |
| EXC-118 | the Drive backup fails | the apply step throws before any write (no backup, no write) | an ops alert |

## Data lineage

HR roster sheet (first tab, read only) -> FN-367 -> FN-369 (with `RM_Hierarchy` `SHEET-006` and `Manager_Directory` `SHEET-007`)
-> optional writes to those two tabs (Drive backups first) -> email report. State (what was already reported) lives in the Script
Property `RM_HIERARCHY_SYNC_STATE`; the run record is the same one the email jobs use.

## Sheets touched

| `SHEET-XXX` | Read / Write | Which `FN-XXX` | Notes |
|---|---|---|---|
| `SHEET-006` `RM_Hierarchy` | Read always; write only with apply on | FN-370, FN-373 | fixes a manager cell and appends a note; appends new people with the Excluded checkbox; never deletes |
| `SHEET-007` `Manager_Directory` | Read always; write only with apply on | FN-370 | fills blank emails, appends missing managers |
| the HR roster sheet | Read | FN-373 | outside this workbook; first tab only |

## Failure / error behaviour

A structural problem throws (after the run record says `running`), so Executions shows Failed, the record says `failed`, ops is
alerted by the wrapper and the hourly watchdog; nothing was written. Per-change problems while applying are reported, not thrown.

## Cross-runtime duplication

With `test/refresh-rm-hierarchy.py` (RULE-038, RULE-039): the Python tool stays for the HR-export-by-hand path and for
`RM_HIERARCHY_RAW_`; the two are not machine-compared (they differ in what they write).

## Not live until pasted

Not running until pasted into the Sheet's Apps Script editor together with its `Tests_` file, **`EmailInfra.gs`** (watchdog
schedule) and **`RmHierarchy.gs`** (rebuild guard); then run `setupRmHierarchySync()`. Registrations: `Tests_RunAll.gs` `suites`,
`test/run-gs-tests.js` lists, the live editor.

## UI relationships

N/A - backend.

## Architecture relationship

Apps Script backend; a time-driven job (23:15 IST) sharing the email jobs' lock, run record and watchdog.

## Related documentation

`docs/_planning/RM_HIERARCHY_NIGHTLY_SYNC.md`; `HANDOVER.md` (RM hierarchy section and the rebuild warning); `OPS_CHECKLIST.md`
(the nightly report); `test/refresh-rm-hierarchy.py`.

## Relationships

- **Depends On:** `GS-002` (`Core.gs`), `GS-004` (`EmailInfra.gs`), `GS-011` (`RmHierarchy.gs`), `SHEET-006`, `SHEET-007`
- **Used By:** `GS-004` (the watchdog schedule), `GS-011` (the rebuild guard)
- **Related:** `test/refresh-rm-hierarchy.py`, `check-rm-hierarchy-drift.py`

## Source of truth

`RmHierarchySync.gs` at `HEAD`.

## Validation

- **Method:** `Tests_RmHierarchySync.gs` (in-memory HR sheet, tabs, Drive, Gmail, properties, triggers) in CI and the headless
  runner; deliberate regressions (SM1..SM24, `docs/_planning/EMAIL_AUDIT.md`-style) each caught; first live run is report-only.
- **Evidence:** `.github/workflows/test.yml`; the first report-only email.
- **Status:** Validated 2026-10-08 (locally); live behaviour proven by the first report-only run.

## Version / change reference

**2027-01-02** (`7a65950`, user: "correct all"): `RMSYNC_REGION_AS_` maps HR's Sourcing - Pune to Pune and NRI to Dubai, also for rows whose region still equals HR's name; Dubai joins `RMSYNC_STANDING_CH_BY_TEAM_`; Mayur Panjari is pinned under Mukesh Mishra as a standing exception.

**2027-01-02** (`0f603d2`, user: "update nightly sync to all these issues too"): existing rows are also compared on REGION (written when HR's team is one of our regions, intern teams count as their region; else reported) and ROLE (only a higher sales role is written; a lower one is reported unless HR names them as somebody's manager). Interns in one of our regions are added as S1 (S3 in Pre Sales). The row of an old spelling is compared but never written. New pins: Akash A Ugale (both spellings) and Prajwal Shetty to Harbour; Wasim Shaikh (both spellings) to A1 Firoj Shaikh.

**2026-10-08** (`d897529`, reordered `70f21c4`): file created - nightly HR-roster sync, report-only by default; `EmailInfra.gs`
`emailJobScheduleGs_` watches it; `RmHierarchy.gs` `rebuildRmHierarchy` refuses to run once the sync is applying (use
`rebuildRmHierarchyForce`). **Not live until pasted.**

**2026-10-08** (`3dc9852`): the first report listed 19 possible leavers, 9 of them old spellings of people still in the HR sheet (Peddapally Shivaji, Atharva P Belose, Akash Ugale, Kavya Gowda, Sourabh Sareen Pnl, Jay Renavikar, Mamtaben S 1 Account and two Mohmmad Azaz spellings). `computeRmHierarchySyncPlanGs_` now recognises such a row (FN-377, RULE-042) and the report lists it once under "OLD SPELLINGS OF CURRENT STAFF" with the matched person and employee code; it is not counted as work in the subject. Report lines also carry the HR employee code (column A) for new people and manager-field items. **Not live until pasted.**

**2026-10-16** (`9bd7126`): `removeRmHierarchyLeaversNow()` / `removeRmHierarchyLeaversForceNow()` (`FN-524`, `RULE-088`) - the one-off, console-run removal of people the user has confirmed left (first batch: Jitendra Phulwaria, Atharva Belose, Atharva P Belose, also removed from `RM_HIERARCHY_RAW_`, `GS-011`). The nightly sync itself still never removes anyone; once the rows are gone it simply stops listing them, and their remembered report items are dropped. **Not live until pasted.**

**2026-10-19** (`2b67916`): pinned user-confirmed changes (`FN-531`, `RULE-092`, `CFG-147`). Thane TM Sanket Yadav left (address bounced 2026-10-19); the user reassigned his three S1s. `applyRmHierarchyReassignmentsNow()` writes the pins onto the live tab (backup first, exact name, idempotent, TEST MODE writes nothing; `Manager_Directory` only reported); `RMSYNC_CONFIRMED_LEAVERS_` gains Sanket Yadav for `removeRmHierarchyLeaversNow()` (still refused while he has open leads). The nightly sync reads the pins (`computeRmHierarchySyncPlanGs_` gained an `opts` argument; the state reads before the plan and gains `pinsDone`) and adds the PENDING IN HR LIVE / NOW MATCHES HR sections and ", N pending in HR Live" to the subject. Confirmed leavers are also kept out of the new-joiner list (before this, a leaver HR still listed as current could have been re-added in apply mode). Tests: control (no pins = would revert / re-add), pins respected in APPLY mode, pending repeats nightly, "now matches" once then silence, the reassignment function (idempotent, TEST MODE), and the real 2026-10-19 entries vs `RM_HIERARCHY_RAW_`. **Not live until pasted.**

**2026-12-11**: after a successful nightly sync, `syncRmHierarchyNightly` calls `warnUnmatchedRmsGs_` (`GS-011`) - one ops email if any open lead's RM would still go to the backstop email.

**2026-12-11** (cleanup plan Phase 5, owner-approved, no behaviour change; `../changes/2026-12-11-phase5-decisions.md`): Q6 (protected file, owner-approved). (a) `RMSYNC_PINNED_OVERRIDES_` (CFG-147): the 34 manager / add-row pins the live sync state already recorded as "now matches HR" were removed - they were inert (no protection, no listing); all 14 leaver pins stay (a leaver pin keeps protecting its name even after it matches) and so does the 1 manager pin still pending. Routing is unchanged. The removed entries are in git tag `backup/pre-phase5-2026-12-11`. (b) New shared helpers FN-553 `rmSyncAssertTabHeaderGs_` (replaces 3 copies of the `RM_Hierarchy` header check), FN-554 `rmSyncBackupTabGs_` and FN-555 `rmSyncBackupDirectoryGs_` (replace 5 copies of the backup code); every message and backup file name is unchanged. FN-370, FN-373, FN-524 and FN-531 name them in their Calls column; RULE-092 notes why leaver pins stay. `Tests_RmHierarchySync.gs` adjusted.

## Revalidation trigger

Any commit touching `RmHierarchySync.gs` or its `Tests_` file; a change to the HR sheet's columns; `RM_Hierarchy` / `Manager_Directory`
columns; `test/refresh-rm-hierarchy.py`'s rules; `emailJobScheduleGs_`.

## Handover relationship

`HANDOVER.md` RM hierarchy section updated in the same commit: the live tab is the source of truth once apply is on.

## Lifecycle / retention

N/A (the Drive backups `RM_Hierarchy_sync_backup` / `Manager_Directory_sync_backup` are kept; same-day identical reruns reuse the file).

## Next action

Review 2-3 report-only reports, then run `enableRmHierarchySyncApplyNow()`.

## Closure evidence

Record created with the feature; `docs/INDEX.md` `GS-014`.
