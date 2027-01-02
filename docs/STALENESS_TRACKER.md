# Staleness tracker

The one file to open when the question is "what here is stale, or about to
be?" — so a session reads it (or runs the command below) instead of
re-deriving it from memory.

```bash
python3 test/check-staleness.py                # read the report
python3 test/check-staleness.py --fix-anchors  # auto-fix drifted #Lnn anchors in docs/ records
python3 test/check-staleness.py --write        # refresh the AUTO block at the bottom of this file
```

**Cadence:** the recurring **`[Stale Sweep]`** tasks in the To-Do Dashboard,
firing on the **1st, 11th and 21st** of every month (the same three trigger
days as the Opp Monitor workflow). Each run works this file top to bottom
and appends one line to the sweep log. It sits alongside — not instead of —
`check-catalog.py` (structure), the weekly cloud spot-check
(`_planning/weekly-spot-check-log.md`, prose accuracy) and the 1st-of-month
docs reconciliation task.

## What "stale" means here

| Word | Meaning | Action |
|---|---|---|
| **STALE** | already wrong: a line anchor points at the wrong line, a record's source moved since `Last Verified`, a stated fact in CLAUDE.md / HANDOVER.md no longer matches reality, a `.gs` commit is newer than its confirmed live paste, a watch item is past its TTL | fix it in the sweep |
| **OVERDUE** | a record is older than its TTL (30 days; 14 for a file with 3+ commits in the last 14) — probably still right, but nobody has looked | re-read it against source, bump `Last Verified` with the real sha |
| **AT-RISK** | will go stale within one sweep interval (10 days), or already has an unverified baseline: near-TTL records, uncommitted code with no record edit, an unconfirmed deploy baseline | act before the next sweep if cheap |

## Watch register (curated — edit this table)

Time-based items that no code path notices on its own. `Last done` is a
`YYYY-MM-DD` date, or `auto:` (computed from git / a log by the script). After
doing an item, set its date — that is the whole update.

| Item | How to check | TTL (days) | Last done | Owner |
|---|---|---|---|---|
| Deploy register refreshed from the live editor | read the live Apps Script editor from Chrome (snippet + steps in the deploy-register section below) and run `python3 test/match-live-gs.py "<hashes>" --apply`; needs a Chrome tab signed in as Snehil. Without this the register only knows what someone remembered to record | 10 | auto:deploy-register | Claude |
| Movement_Log dedup health | `Movement_Log_Runs`: `leads_changed` must be a small fraction of `lead_count_seen`; ~100% on consecutive runs means dedup is broken (2026-09-22 to 09-25: ~52k junk rows). Also confirm the `Movement_Log` header ends `opp_at, content_hash`. Method + query in `OPS_CHECKLIST.md` Tier 3 | 7 | 2026-10-19 | Claude |
| RM_HIERARCHY_RAW_ vs the HR Live roster export | needs a fresh export from Snehil, then `python3 test/refresh-rm-hierarchy.py <export.csv>` (dry run, then `--apply`). Proxy date = last `RmHierarchy.gs` commit. Real incident: Zoya Fathima missing ~13 days, 2026-09-22 | 14 | auto:git:RmHierarchy.gs | Snehil + Claude |
| `leads` tab header vs `HEADER_ALIASES` / `HEADER_ALIASES_` | read row 1 through the signed-in dashboard tab's Sheets API session; any header no alias covers is a new CRM column (this is how `opp_at` sat unwired until 2026-09-22) | 10 | 2026-10-19 | Claude |
| Live stage vocabulary vs `STAGE_ALIASES` | from a tab on the production Sheet (signed in), run the F7 re-check snippet in `docs/_planning/LEAD_CHECK_LOGIC_AUDIT_2026-11-13.md` (read-only, grouped values only). `canonicalStage` / `canonicalStage_` match aliases as substrings, so a new CRM stage like "Visit Not Done" or "Not Booked" would read as a later funnel stage and an open lead would silently lose every SLA flag. Known set 2026-11-18: 5 stages (Suspect, Opportunity, Closed, Not Updated, Booked), 34 dispositions, none read as a stage | 30 | 2026-11-18 | Claude |
| HANDOVER.md section 8 incident list + section dates | re-read against recent incidents; also see the G line in the report | 30 | auto:git:HANDOVER.md | Claude |
| Weekly doc spot-check cloud routine still firing | latest `## Cycle N` date in `_planning/weekly-spot-check-log.md` — late means the routine died silently | 8 | auto:log:weekly-spot-check | Claude |
| Claude memory index vs reality | skim `MEMORY.md` against the repo; fix or drop contradicted entries (`consolidate-memory` skill) | 30 | 2026-09-25 | Claude |
| OPS_CHECKLIST.md open items | skim for unactioned items; run its periodic checks. Proxy date = last edit to the file, not a real review | 30 | auto:git:OPS_CHECKLIST.md | Claude |

## Apps Script deploy register (curated)

Git does **not** deploy `.gs` files — the copy running unattended is the one
pasted into the Sheet's Apps Script editor (CLAUDE.md). This table records,
per production `.gs` file, the last commit **confirmed** pasted live. The
script flags any commit to that file newer than the recorded sha as
**PENDING**, and any file with no baseline (`-`) as **UNCONFIRMED**.
`Tests_*.gs` and `RmHierarchy.private.gs` are not tracked here. If a time
trigger changed, the matching `setupXxx()` must also be re-run after the paste.

**Which project is live.** The Apps Script project named "Dashboard Google
Leads" **owned by Sakshi Sonawane** (shared with Snehil; script id
`1zeB_CeckbJnA1sc80eCUbCnY0g87Nlav7putMvbgehoUBuiJwwkCF36C`, open it at
`https://script.google.com/home/projects/<id>/edit`). Identified 2026-09-25 by
content — its files match the 09-24 deploy — not from its trigger list. Two
identically named projects under Snehil's own account (ids starting `1dyTKj…`
and `1PHcBS…`, both last modified 09-12) hold byte-identical **old** copies (e.g.
`OvernightEmailer.gs` from before 09-24) and are **not** live: pasting into
either does nothing.

**Reading what is live (no pasting, no guessing).** Open the live project in
Chrome, then run this in the page and read `window.__h`:

```js
(async()=>{const x=b=>[...new Uint8Array(b)].map(v=>v.toString(16).padStart(2,'0')).join('');const o=[];let i=0;for(const m of monaco.editor.getModels()){i++;const t=m.getValue().replace(/\r\n/g,'\n').replace(/\n+$/,'');o.push(i+':'+m.getValueLength()+':'+x(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t))).slice(0,16));}window.__h=o.join(' ');})();
```

Then `python3 test/match-live-gs.py "<that string>" --apply` matches every file
against every historical local version and rewrites the rows below (only
hashes leave the browser, never source). Do this at each sweep instead of
trusting anyone's memory of what was pasted. After a paste, re-run it to
confirm the paste took.

**Before pasting ANY `.gs` change by hand, run the snippet above and pass its
output to `--push` instead** (added 2026-10-01, after `RmHierarchy.gs` was
pushed and confirmed live while its own `Tests_RmHierarchy.gs` sat 2 commits
behind, unnoticed, because only the one file being edited was checked). `--push`
reports every open file's status exactly like a plain run, AND — for every file
behind HEAD, production or `Tests_*.gs` alike — writes ONE combined,
ready-to-paste `javascript_tool` snippet (path printed; written outside the
repo) that range-edits and SHA-verifies all of them in a single call. Paste it,
confirm every entry reports `match:true`, Ctrl+S each changed tab, then re-run
step 1 (no `--push`) to confirm, and `--apply` to update the table below. The
snippet text itself is the same every time — only the embedded payload changes
— so this never needs a fresh hand-written diff script per file or per session.

| File | Confirmed-live sha | Confirmed on | Basis |
|---|---|---|---|
| `AllIssuesEmailer.gs` | `cfb20f6` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `Core.gs` | `215c958` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `CycleReport.gs` | `94f32d0` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `DailyChecklist.gs` | `7dbe93c` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `DailyRmIssueLog.gs` | `0652fc8` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `EmailInfra.gs` | `a5ed4b8` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `EmailLedger.gs` | `39eabc2` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `EmailReroute.gs` | `39eabc2` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `EmailSweep.gs` | `79ef725` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `FollowupEngine.gs` | `2d8edeb` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `FollowupTracker.gs` | `7ef68d3` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `InteractionHistoryLogger.gs` | `935d5c2` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `LeadFollowupsStaleness.gs` | `2146e13` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `MovementTracker.gs` | `cd9accc` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `OpsAudit.gs` | `cd9accc` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `OpsChecklistRunner.gs` | `7b9c414` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `OvernightEmailer.gs` | `cfb20f6` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `RmDailyPilot.gs` | `94f32d0` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `RmHierarchy.gs` | `7a65950` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `RmHierarchySync.gs` | `7a65950` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `SlaEngine.gs` | `ada2fae` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `SalesAppActivities.gs` | `99a6e97` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `SalesAppHistory.gs` | `cfb20f6` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `SalesAppKpi.gs` | `5ab4b96` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `SalesAppQueue.gs` | `94f32d0` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `StaleLeads.gs` | `e6bdcb0` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |
| `UnmatchedCommentLogger.gs` | `935d5c2` | 2027-01-02 | read directly from the live editor by hash-match (2027-01-02) |

### Known live-vs-repo differences

None open. (Resolved 2026-09-25: the raw NUL hash separator in `MovementTracker.gs` — now the escape `'\u0000'`, hashed identically in both runtimes and pinned by a shared known-answer vector — and the `Movement_Log` header misalignment described in `GS-008` `EXC-100`. Detector H in `check-staleness.py` keeps flagging raw control characters in any `.gs`.)

## Adding to the checks

- A stated fact went stale (a count, an order, a date in CLAUDE.md /
  HANDOVER.md)? Add a row to `FACT_CLAIMS` in `test/check-staleness.py` so
  it can never go stale silently again.
- A new time-based chore appears? Add a row to the watch register above.
- A new production `.gs` file? The report flags it as `NO-ROW` until it has
  a deploy-register row (alongside the three registrations CLAUDE.md lists).

## Sweep log

- 2026-12-13 — **12 Dec follow-up batch found NOT live and restored.** The register said `37f5934` was live (verified 12 Dec ~14:04), but the live editor held the 11 Dec copies of 9 files (FollowupEngine, OvernightEmailer, AllIssuesEmailer, InteractionHistoryLogger, UnmatchedCommentLogger + 4 Tests_*). Most likely cause: a later RM-pilot save that day from an editor tab loaded before that deploy (Save writes the whole project). Owner approved restoring all 9 to HEAD `c830783` (includes the 13 Dec "called but not logged" wording). Pre-check aborted on any other drift; after save + reload all 51 repo files matched live; live runAllTests 5013/0; register refreshed with `match-live-gs.py --apply`. **Rule:** reload the editor right before a paste and hash EVERY file, not just the target.

One line per sweep: date — what was found — what was fixed / left open.

- 2026-09-25 — tracker + `check-staleness.py` created (first run). **Fixed:** 93
  drifted `#Lnn` anchors across 7 records (GS-002, GS-008, JS-003, JS-009,
  JS-012, JS-018, JS-021 — many caused by earlier edits that bumped `Last
  Verified` without re-anchoring; `sheets-writeback.js` had drifted +21 lines
  since 09-10); the "position 15 of 23" claim in CLAUDE.md and HANDOVER.md
  (now 16 of 24, registered in `FACT_CLAIMS`); 3 stale memory entries (a wrong
  "no Python" note, a finished CI task, a finished Phase-4 handoff).
  Then read the live editor directly from Chrome and replaced every ASSUMED
  deploy-register baseline with evidence: the earlier "Core.gs / MovementTracker.gs
  / EmailInfra.gs undeployed" assumption was **wrong** — all three are live at
  HEAD (Core, EmailInfra exactly; MovementTracker with the NUL→space
  difference above). **Left open:** PENDING paste — `FollowupEngine.gs` (Do-Not-Disturb
  fix `cba3a82`, 09-04), `UnmatchedCommentLogger.gs` (de-dup fix `cc7910b`, 09-03 — the
  HANDOVER §8 Date-vs-string bug is still live) and `DailyRmIssueLog.gs`
  (`26bf0cf`, 09-25, a peer session's ceiling-crash fix); the NUL finding above;
  live check of the Opp Monitor "Live" figures still needs a signed-in browser.

- 2026-09-25 (later) — pasted `FollowupEngine.gs` (`cba3a82`) and
  `UnmatchedCommentLogger.gs` (`cc7910b`) into the live project on Snehil's
  instruction: fetched each from GitHub at its commit inside the editor page,
  hash-checked against the local file before writing, applied, saved, then
  reloaded and re-read all 29 files — both persisted, the other 27 unchanged.
  `DailyRmIssueLog.gs` (`26bf0cf`) turned out to have been pasted by someone else
  minutes earlier (hash equals HEAD), so it was left alone. No trigger
  changes in any of the three, so no `setupXxx()` re-run. All 13 production
  `.gs` files now match HEAD; **still open:** the `MovementTracker.gs` NUL
  separator (needs a decision on timing) and the `Tests_*.gs` copies in the
  live editor, several of which are older than the repo's.

- 2026-09-25 (evening pass) — **Movement_Log dedup incident + NUL separator.** Reading `Movement_Log_Runs` showed `leads_changed == lead_count_seen` on every run from 09-22 12:44: my `opp_at` change made the header self-heal append `opp_at` after `content_hash`, one column off from the writers, so dedup read the wrong column (~52k junk rows in two days). Repaired the live header by hand (two cells), fixed the self-heal (insert before `content_hash`), added `assertMovementLogHeaderAligned_`, replaced the raw-NUL separator with `'\u0000'`, added regression tests (mutation-checked) and a shared hash vector in both runtimes, and pasted `MovementTracker.gs` (`797302d`) into the live project (hash-verified after reload). **Left open:** every `snapshotPeriodic` since 09-23 12:44 failed or timed out (Executions list), most likely the workbook cell ceiling; the junk rows from 09-22 12:44 to 09-23 12:45 stay until retention removes them (~09-29/30) unless archived and deleted on Snehil's decision; the first capture after this deploy re-appends every open lead once (hash definition changed) and the one after that should append only real changes — verify in `Movement_Log_Runs`.

- 2026-09-25 (16:28 IST) — **junk-row cleanup done.** After the fix was live the 12:44 capture **succeeded** (180 s; `leads_changed` = 12,648 = every open lead, the expected one-time re-append from the hash change; `Movement_Log` 78,050 → 90,698). Then `removeDedupIncidentRowsNow` (new one-off, `GS-008` FN-285; tested; every guard held) archived the 52,060 junk rows of 09-22 12:44 → 09-23 12:45 to a Drive CSV (folder `Leads Dashboard Archive/Movement_Log`, listed in `archive_log.csv`), verified the archive, and deleted them: `Movement_Log` is now 38,638 data rows, header still `…opp_at, content_hash`. **Still to verify:** the ~18:51 IST capture should show `leads_changed` far below `lead_count_seen` (dedup working); ~100% again means the fix failed. **Also noticed, not investigated:** `sendOvernightFollowupEmails` FAILED at 13:01 IST (142 s) — unrelated to this work.

- 2026-09-26 — **dedup identity fixed.** After the 09-25 fixes captures succeeded (09-25 18:51 / 09-26 00:18 / 06:08 appended 8,631 / 6,154 / 5,473 of ~13k) but 44-62% is still far too many: keyed by `client_id`, a customer's several rows could match only one stored hash. In the last batch ~2,000 of 5,473 rows were identical to their previous row, and `lead_id|RM` was unique across all of them. Both runtimes now key by `lead_id|RM` (`_dedupKeyGs_` / `movementDedupKey`, shared test literals); no migration, no burst expected. **Deployed 2026-09-26 ~13:45 IST:** `MovementTracker.gs` (`29b7146`) pasted and re-read after a reload (hash matches); the browser side is live on Pages (`movementDedupKey` served in `tab-movement.js` and `sheets-writeback.js`). **Verify** after the next capture: `leads_changed` should fall well below ~35% of `lead_count_seen`. Also cleaned up: raw NULs my own doc edits had written into this file, `GS-008` and `HANDOVER.md` (detector H now scans `.md` files too). **Open, minor:** a lead with a blank RM or region hashes `Unassigned` in the browser but blank in Apps Script, so the two writers disagree on those rows.

- 2026-09-28 — **cell-budget diagnostic + Monday alert built and deployed** (`Core.gs`/`OpsChecklistRunner.gs`, commit 4c99f7f/543e267), live and re-verified after a reload. First real run: **workbook at 98.2% (9,822,618 / 10,000,000 cells) — CRITICAL.** Found immediately: a leftover `Movement_Log_backup_2026-09-17_1115` tab alone holds 2,860,000 cells (29% of the entire budget) — flagged to Snehil, not deleted (destructive, unclear ownership). Also found: `Comment_History` (1,048,164 cells) and `Unmatched_Comments_Log` (383,058 cells) have no retention at all by original design (`InteractionHistoryLogger.gs`'s own docblock argued they'd stay a small fraction of Movement_Log's volume — no longer true at current scale) — flagged, not changed. Two small unrecognized tabs (`Opp_Conversion_Tracking`, `Debug_NoIssueLeads`, 26,000 cells each) also surfaced, likely scratch/leftover.

- 2026-09-28 (later same day) — **stale backup tab removed, real Drive file-size ceiling hit and fixed along the way.** Snehil authorized deleting `Movement_Log_backup_2026-09-17_1115` specifically (confirmed via git archaeology: created same-day by a bug in `9413f6a`, fixed same-day by `834d7ea` — a leftover artifact, not a real backup), while explicitly leaving the actual Movement_Log backup mechanism untouched and holding `Opp_Conversion_Tracking` for further review (it checked out clean — zero code references anywhere in the repo or live project, genuinely empty — still awaiting explicit go-ahead to delete). Built `removeStaleMovementLogBackupTabNow()` (guarded: header-shape check, archive-then-verify-count-then-delete, re-run-safe) with full test coverage. **First live run failed for real**: `archiveRowsToDriveCsv_` (the shared archive helper every prune function uses) had never been exercised at this tab's actual scale (109,999 rows) and hit Drive's file-size ceiling on the single-CSV write — caught by the guard before any deletion happened, nothing lost. Fixed by chunking the archive into 5,000-row pieces at the call site (`d98efbb`), added a regression test for the chunking itself (mutation-checked), redeployed `MovementTracker.gs` to the live editor and hash-verified after reload (`311afc5f96fa5648`). Re-ran `removeStaleMovementLogBackupTabNow()` live: succeeded in 35s, archived all 109,999 rows to 22 Drive CSVs (`…superseded_backup_part1`…`part22`, first at `https://drive.google.com/file/d/1XBPwuyTk-TiMo2UsSpK8pDQDmHE-anAZ/view`), then deleted the tab. **Verified via `reportWorkbookCellUsageNow()`: workbook cell usage dropped from 98.2% to 69.6% (6,962,618 / 10,000,000)** — `Movement_Log` (the real, current, untouched tab) is now the largest at 2,016,924 cells. One real near-miss during the run: the first attempt actually executed `pruneMovementLogNow` instead (a stray Escape keypress reverted the Apps Script function-picker's pending selection) — harmless (a normal, already-scheduled prune of the live Movement_Log, not the backup), caught immediately by checking the Executions list rather than trusting the in-editor panel's generic "Execution completed" text, and the correct function was re-selected and re-verified by screenshot before running again.

- 2026-09-29 — **the two remaining flagged tabs resolved.** `Opp_Conversion_Tracking` (`Core.gs`'s new `removeOppConversionTrackingTabNow()`, guarded to refuse if it ever finds real data) deleted after Snehil's explicit go-ahead — confirmed empty, zero references, removed cleanly. For `Comment_History`/`Unmatched_Comments_Log`, an initial "prune old rows" request got a clarifying pass first: both tabs turned out to have **real, prior, deliberate design decisions on record** (`InteractionHistoryLogger.gs`'s own "NO AUTOMATIC PRUNING" docblock, `docs/_planning/DB_ARCHITECTURE_REVIEW.md`'s "unbounded by explicit design" / "manually curated" classification, and `Unmatched_Comments_Log`'s pre-existing human-gated `clearReviewedUnmatchedCommentsNow()`) — surfaced to Snehil before building anything, since an automatic prune would have reversed those on the spot. Snehil confirmed: 30-day retention for both, age-based for `Unmatched_Comments_Log` **independent of `reviewed`** (an explicit tradeoff — an unreviewed comment can now age out). Built `pruneCommentHistory_`/`pruneUnmatchedCommentsLog_`, following `pruneMovementLog_`'s crash-safety ordering and the chunked-archive lesson from the day before; caught and fixed a real ordering bug pre-commit (a first draft used clear-then-write despite the doc comment already claiming the safer order). Both wired into `snapshotOpenLeads_`'s existing trigger, deployed live, hash-verified, and run for real: both came back a clean no-op (neither tab has data older than 30 days yet — both started in late Aug/early Sep 2026), confirming the code path works without erroring. Final live cell usage: 69.4% (6,943,430 / 10,000,000), consistent with the prior day's reading. Deploy register refreshed (`c9c0b66` confirmed live for `Core.gs`/`MovementTracker.gs`/`InteractionHistoryLogger.gs`/`UnmatchedCommentLogger.gs`) — 12 `Tests_*.gs` files remain behind their newest commit, pre-existing drift, not part of this change.

- 2026-09-30 — **posterior-confidence flagging deployed.** Pasted
  `DailyRmIssueLog.gs` and `Tests_DailyRmIssueLog.gs` (`5802f35`, the
  small-sample confidence-gate fix, `HANDOVER.md` §9.7.5) into the live
  project on Snehil's instruction. Caught a real corruption risk before
  saving: the first clipboard copy (`Get-Content -Raw | Set-Clipboard` in
  PowerShell) silently mangled every multi-byte UTF-8 character (em-dashes
  etc. — this file's own comments use them constantly) — the pasted
  editor content's normalized hash didn't match the local file's, a
  288-character gap traced to exactly the file's UTF-8 multi-byte
  overhead. Fixed by reading with explicit `-Encoding UTF8` and writing
  the clipboard via `[System.Windows.Forms.Clipboard]::SetText(...,
  UnicodeText)` instead of the PowerShell pipeline default — re-verified
  hash-exact before saving either file. Also caught, same session: the
  second file's first paste attempt silently landed on the sidebar (a
  stray Ctrl+A selected the file list, not the editor) rather than the
  code pane — caught by re-checking the *focused* editor's model hash
  before saving, not just trusting the click sequence completed. Saved
  both, reloaded, re-read all 29 files: both at `5802f35` matching HEAD,
  the other 27 unchanged. `RM_PERF_CONFIDENCE_THRESHOLD_GS_` has no
  trigger dependency, so no `setupXxx()` re-run needed. Deploy register
  refreshed via `match-live-gs.py --apply` — also picked up `RmHierarchy.gs`
  (`d09d51e`) and four files' confirmed-on dates (`InteractionHistoryLogger.gs`/
  `LeadFollowupsStaleness.gs`/`OpsChecklistRunner.gs`/`UnmatchedCommentLogger.gs`,
  all still at their prior sha) that had drifted from a concurrent
  session's own deploy work this same day.

- 2026-10-07 — **email audit P1–P13 deployed (P14).** The six production files
  behind HEAD — `EmailInfra.gs` (`a1a21b4` -> `c416a01`), `OvernightEmailer.gs`
  (`bed9dd2` -> `c416a01`), `AllIssuesEmailer.gs` (`5aafbd4` -> `c416a01`),
  `RmHierarchy.gs` (`ca7802c` -> `c416a01`), `SlaEngine.gs` (`20cfec4` -> `83be0fe`),
  `OpsChecklistRunner.gs` (`a325f00` -> `c416a01`) — are now live. Method, for the
  next session: reading the editor's hashes (the snippet above) worked as ever; the
  `--push` payload (192 KB) was too large to type through a tool call, and routing
  it through a throwaway localhost server was **refused by the permission checker**
  (a Google-origin page reaching localhost). What worked: the repo files were attached
  to a file input injected into the editor tab with the Chrome extension's
  `file_upload` tool, **dry-run** first (each live model still equal to its expected
  old hash AND each uploaded file equal to HEAD's hash), then each model replaced
  with `pushEditOperations` over the full range and re-hashed in the page (all six
  `match:true`). **Saving was refused for the agent as well**, so Snehil pressed
  Ctrl+S on the six tabs; the page was then RELOADED (so the hashes come from the
  server, not the open tab) and all 29 files re-read: the six at HEAD, the other 23
  unchanged. `showEmailConfigNow` and `showEmailJobRunsNow` then ran live — no
  authorization prompt, every configured address resolved from `RmHierarchy.private.gs`,
  Script Properties readable. **Left open on purpose:** (1) `setupEmailJobWatchdogTrigger()`
  is NOT yet run — installed today it would flag the 10:00 and 13:00 jobs as "did not
  run" (they ran before the run records existed); run it between midnight and ~10:00 IST
  so its first checks follow a job that wrote a record; (2) the five changed `Tests_*.gs`
  files are still behind in the live project and `Tests_EmailLifecycleFullCycle.gs` has
  never been in it (so `runAllTests()` fails there with a ReferenceError — true since
  before this work); both optional, files staged in `Downloads\email-audit-P14\`.
  Deploy register refreshed with `match-live-gs.py --apply`.

- 2026-10-07 — **email audit P15 + P16 deployed** (`7799e44` code; the test files at `0f7dadb`). Five production files
  (`OvernightEmailer.gs`, `AllIssuesEmailer.gs`, `EmailInfra.gs`, `MovementTracker.gs`, `SlaEngine.gs`) and seven test files
  (`Tests_Mocks`, `Tests_SlaEngine`, `Tests_OvernightEmailer`, `Tests_MovementTracker`, `Tests_EmailInfra`,
  `Tests_AllIssuesEmailer`, and the never-before-live `Tests_EmailLifecycleFullCycle`) were attached to a file input injected into
  the editor tab (`file_upload`), dry-run checked (each live model still its expected old hash AND each upload equal to HEAD),
  replaced with `pushEditOperations`, saved by Snehil, the page RELOADED, and all 30 files re-read: 29 at HEAD, the private
  employee table unchanged. Two things learned: (1) if the editor tab reports `document.visibilityState` hidden, `find` /
  `read_page` / screenshots time out while `javascript_tool` still works - open a FRESH tab, navigate it to the project and
  close the old one; (2) the first live `runAllTests()` showed 3 suites cut short by `atob is not defined` (a test helper;
  see `HANDOVER.md` §7.1) - fixed and guarded by `test/check-gs-runtime-globals.py`. **Left open:** paste the corrected
  `Tests_OvernightEmailer.gs`; run `setupEmailJobWatchdogTrigger()` after midnight and before ~10:00 IST.
- 2026-10-07 — **email audit P17 deployed** (`58ab8e1`: the comment-prune fix, failure alerting, `phase_s`). Nine files
  (`Core.gs`, `InteractionHistoryLogger.gs`, `UnmatchedCommentLogger.gs`, `MovementTracker.gs` and their `Tests_*.gs`, plus
  `Tests_EmailLifecycleFullCycle.gs`) were staged with `file_upload` + dry run + `pushEditOperations`, saved by Snehil, the
  page reloaded, and all 30 files re-read: 29 at HEAD (the private employee table is the 30th). Live `runAllTests()`:
  1965 passed, 0 failed across 14 files (this also closes the `Tests_OvernightEmailer.gs` item above). **Verify after the
  18:51 IST scheduled `snapshotPeriodic`:** `Movement_Log_Runs` last row (`failed_phases` blank, `phase_s` filled), the
  `Comment_History` / `Unmatched_Comments_Log` backlog gone, no "Movement snapshot ... FAILED" email.
- 2026-10-08 — **email audit P18 deployed** (`78e47f5`: idempotent / verified prune archives; `Daily_RM_Issues` date integrity). Nine files
  (`Core.gs`, `DailyRmIssueLog.gs`, `InteractionHistoryLogger.gs`, `UnmatchedCommentLogger.gs`, `Tests_Core.gs`, `Tests_DailyRmIssueLog.gs`,
  `Tests_InteractionHistoryLogger.gs`, `Tests_Mocks.gs`, `Tests_UnmatchedCommentLogger.gs`) were dry-run checked against both their expected old
  and new hashes, staged with `pushEditOperations`, saved by Snehil, the page reloaded, and all 30 files re-read: 29 at HEAD (the private
  employee table is the 30th). Live `runAllTests()`: 2049 passed, 0 failed across 14 files. **Verify after the 22:53 IST `captureDailyRmIssues`:**
  no `unknown-dates` file in the Drive `Daily_RM_Issues` archive folder, `showDailyRmIssueDiagNow()`, and whether the 7 Oct rows kept their
  `lead_assigned_at` (505 of 505 on 8 Oct morning).
- 2026-10-08 — **email audit P18b + P18c deployed** (`1cd1cfa`: `lead_assigned_at` refill after every prune; the three date columns written
  as text, one write per column). `DailyRmIssueLog.gs` and `Tests_DailyRmIssueLog.gs` re-pasted, saved by Snehil, hash-matched live
  (`df38b3d0ebe993da` / `32d1324393ff4442`), all 30 files re-read (29 at HEAD). Live `runAllTests()`: 2096 passed, 0 failed across 14 files.
  Live runs the same day: `refillDailyRmIssueAssignedAtNow()` was stopped from the Executions page after ~7 minutes (the per-run persist,
  since reworked to one span write); `pruneDailyRmIssueLogNow()` took ~38 s - it gave 4,248 undated rows a date from their neighbours
  (rows 8,876 in all), found 332 rows with no `lead_assigned_at` source anywhere, and logged no `prune-rewrite` entry (the read-back found
  nothing blank). **Verify after the 22:53 IST `captureDailyRmIssues` (the first run on the text writes):** its run time (was 177-1,270 s;
  limit 30 min), `showDailyRmIssueDiagNow()` (a `capture-write` entry means the loss still happens), no `unknown-dates` file in the Drive
  archive folder, and the workbook cell total (5.37M of 10M before; the `Daily_RM_Issues` grid is 13,877 rows x 26 cols).
  **Unintended live run, same day:** at 12:09-12:11 IST an attempt to run `showDailyRmIssueDiagNow()` from the editor executed the
  capture instead (log: "Captured 3512 flagged lead(s) across 206 RM(s) for 2026-10-08", no `capture-write` entry, i.e. the text write-back
  found nothing blank). So `Daily_RM_Issues` already holds a midday 3,512-row set dated 2026-10-08, and the capture's idempotency guard will
  make the 22:53 run skip ("already has rows dated today") unless those rows are removed first - decision with Snehil.
- 2026-10-08 — **nightly RM hierarchy sync deployed** (`d897529`, `70f21c4`; `GS-014`). `RmHierarchySync.gs` + `Tests_RmHierarchySync.gs` are new files in the live project;
  `RmHierarchy.gs` (rebuild guard), `EmailInfra.gs` (watchdog schedule) and `Tests_RunAll.gs` were re-pasted. Staged with `file_upload` + dry run + `pushEditOperations`
  (two new files created through the editor's Add a file menu), saved by Snehil in two rounds, page reloaded, all 32 files re-read and matched with
  `match-live-gs.py --apply`. Live `runAllTests()`: 2240 passed, 0 failed across 15 files (`Tests_RmHierarchySync` 144). `setupRmHierarchySync()` run 17:14 IST (trigger near
  23:15), first report-only `syncRmHierarchyNightlyNow()` 17:15 IST: HR sheet 322 people read, 13 new people, 0 manager changes, 46 items for a person (27 manager fields,
  19 possible leavers incl. Sonam Dubey) - the report email reached Snehil, Sushil and Ashish. **Verify after the first scheduled 23:15 run:** the run record
  (`showRmHierarchySyncStatusNow`), no "syncRmHierarchyNightly never started" watchdog alert after 23:30, report only if something new. **Editor quirk found while deploying:** after
  changing the function dropdown, the FIRST Run click runs the previously selected function - always read the log to see which function actually ran (press Run again if it was
  the old one); the new file therefore lists its read-only helpers first. Apply is OFF: review 2-3 reports, then `enableRmHierarchySyncApplyNow()`.
- 2026-10-09 — **RM hierarchy sync: old-spelling matching deployed** (`3dc9852`). `RmHierarchySync.gs` + `Tests_RmHierarchySync.gs` re-pasted and saved by Snehil, page reloaded, all 32 files
  re-read and matched (`match-live-gs.py --apply`). Live `runAllTests()`: 2260 passed, 0 failed (`Tests_RmHierarchySync` 164). The first scheduled run fired 23:12 IST on 8 Oct
  (report-only, 13 pending changes, no repeated items) and no watchdog alert followed. Live read-only plan after the deploy: 11 old spellings recognised (Atharva P Belose, Akash Ugale,
  Peddapally Shivaji, Sourabh Sareen Pnl, Jay Renavikar, Mamtaben S 1 Account, two Mohmmad Azaz spellings, and by dropped-middle-name Mohammed Khan, Mohd Shaikh,
  Shaikh Wasim Shaikh Harun), 8 leavers left, 27 manager-field items, 13 new people. **Verify:** tonight's report lists the 11 once under "OLD SPELLINGS OF CURRENT STAFF"; the three
  middle-name matches are worth a human glance (could be a different person with the same first and last name).

- 2026-10-10 — **Email Operations System deployed** (`ec19415`; `GS-015`..`GS-022`, `SHEET-019`..`SHEET-025`). 24 files pasted from the working tree into the live project (the user pressed Ctrl+S): 8 existing (`OvernightEmailer.gs`, `AllIssuesEmailer.gs`, `EmailInfra.gs`, `MovementTracker.gs`, `Tests_Mocks.gs`, `Tests_RunAll.gs`, `Tests_EmailInfra.gs` and `Tests_MovementTracker.gs`, whose 2026-10-08 test-only fix had never been pasted) and 16 new (`EmailLedger`, `CycleReport`, `EmailSweep`, `EmailReroute`, `OpsAudit`, `DailyChecklist`, `FollowupTracker`, `StaleLeads` + their `Tests_` files). Dry run first (every upload equalled HEAD, every old live hash still matched), then `pushEditOperations` per model, re-read after a reload: all 48 live files match HEAD (`match-live-gs.py --apply`; the 8 new production files now have register rows). Adding a file in the editor needs the tab in the FOREGROUND (a hidden tab leaves "Adding file..." stuck) and several seconds between additions. Live `runAllTests()` after the Google authorization: 3340 passed, 0 failed across 23 files. The three `setupXxx()` runs (sweep: four triggers, report, audits) follow separately.

- 2026-10-10 17:04 — **first scheduled run on the new code (`sendAllIssuesEmails`) FAILED** after 50 s with `Service Spreadsheets timed out` (HANDOVER section 8): the new tabs were created inside the job and the spreadsheet service stalled; the 17:00 emails were re-sent by hand at 17:12 (28 buckets, 0 failed, 102 s). The three `setupXxx()` runs (four sweep triggers, the 16:30 report, the audits) were NOT run that day - they wait for the user's go-ahead; until then the hourly watchdog flags the new jobs as never started.

- 2026-10-10 17:27 — **follow-up fix deployed and triggers installed** (`000c1e6`; `GS-015` FN-433). 9 files pasted (the user saved), all 47 non-private live files match HEAD (`match-live-gs.py --apply`): the jobs' first log-tab reads are retried and `precreateEmailOpsTabsNow()` (run by the user 17:26, 30 s) created `Email_Reroutes`, `Daily_Report`, `Daily_Checklist`, `Followup_Tracker` (the other three tabs already existed). Then the user ran `setupEmailSweepTrigger()` (four sweep triggers), `setupEmailCycleReportTrigger()` and `setupOpsAuditTriggers()` (all Completed 17:27): the triggers page lists 19 triggers, the 8 new ones being `sweepEmailBouncesAndReplies`, `sweepBouncesAfterMorning` / `Followup` / `AllIssues`, `sendEmailCycleReport` and `auditMorningEmails` / `auditFollowupEmails` / `auditAllIssuesEmails`. The permission classifier blocked the agent from selecting/running a `setupXxx()` function in the live editor ("Production Deploy"), so the user ran the four manual steps. First scheduled runs to check: `sweepBouncesAfterAllIssues` ~17:30 and `auditAllIssuesEmails` ~18:00 today, `sendEmailCycleReport` ~16:30 tomorrow.

- 2026-10-14 - **snapshotPeriodic slowness: fix written, NOT yet pasted.** The 06:08 run took 946 s and skipped its four maintenance steps (analysis in `HANDOVER.md` section 4.3.4 P19: every per-lead step 3-10x slower than its median while the single big reads were normal; the loops make ~70k `Utilities.formatDate` service calls per run). Change (`c590758`): `istFormatGs_` in `Core.gs` (arithmetic IST formatting, byte-identical), used by `istDayKeyGs_`, the content hash and the two comment-log dedup loops; maintenance skipped for budget is owed and done first by the next run; the watchdog is silent on a single maintenance skip; `benchmarkSnapshotCostNow()`. Files to paste: `Core.gs`, `MovementTracker.gs`, `InteractionHistoryLogger.gs`, `UnmatchedCommentLogger.gs`, `Tests_Core.gs`, `Tests_MovementTracker.gs`, `Tests_EmailInfra.gs`, `Tests_EmailLifecycleFullCycle.gs` (no trigger changed). Then run `benchmarkSnapshotCostNow()` once (every mismatch count must be 0) and `runAllTests()`. Also seen in Executions that day: `captureDailyRmIssues` timed out (1,802.9 s) on 2026-10-13 22:53.

- 2026-10-16 - **deploy register: 6ca53d2 confirmed live (recorded by hand).** Production deploys today: `149762b` (audit 2026-10-13 fixes) and `6ca53d2` (email lifecycle fixes D1/D2/D4 + E2E suite). The live project was verified by checksum in the editor on 2026-10-16 (~17:07 IST) to hold exactly the commit `6ca53d2` version of every file, and `runAllTests` passed 3985/0 across 24 test files. No hash string was captured, so the rows were rewritten by hand in `match-live-gs.py --apply`'s format (each row = the newest commit at or before `6ca53d2` that touched the file). **Not yet live:** the D5/D6 fix (10:00/13:00 re-run guards read `Email_Ledger`; `OvernightEmailer.gs`, `EmailLedger.gs`, `Tests_EmailLifecycleMatrix.gs`), committed after this record. **Update ~17:24 IST:** pasted live and verified by checksum in the editor; `runAllTests` 3999/0 across 24 test files - the live project now holds commit `da197cd` (rows above updated by hand).

- 2026-10-19 - **record sweep: 25 DRIFTED + 1 OVERDUE revalidated at `94a90c4`.** All 25 records drifted by 4b83dae (SLA rules), the 10-16..10-19 email commits (6ca53d2, da197cd, a21a10c, 2572f79, f8fe0d0, ce5c203, 06a5084), plus JS-010 (TTL) and JS-009 (due in 2d). Change notes from those commits were already present and matched the code. Corrected: wrong `(N lines)` in 9 Location fields; `(uncommitted` / `not yet live` tags on the 2026-10-16 notes in GS-001/010/015/016/017/019 (now the real shas; D5/D6 are live); GS-001 and GS-004 FN/CFG tables lacked the consolidated-recipient and CH no-role helpers (FN-526..530, CFG-144..146 added); GS-004 lacked the 2026-10-19 by-name no-role note; GS-002 FN-185 still named `computeSlaFlags_` as `businessMinutesBetweenGs_`'s caller (none in production since 4b83dae) and FN-180 as `pad2Gs_`'s. **Left open:** the two live-sheet watch items (Movement_Log dedup health, `leads` header vs aliases) need the signed-in Sheets session and were not done.

- 2026-11-18 - **lead-check audit pastes (all saved by Snehil, read back by hash after a reload).** `SlaEngine.gs` + `Tests_SlaEngine.gs` `3456be8` (F5; live runAllTests 4368/0), `AllIssuesEmailer.gs` + `Tests_StaleLeads.gs` `a2988a3` (F8, stale block reaches days 4-7; live runAllTests 4403/0) and test-only `Tests_EmailLifecycleFullCycle.gs` `abed249` (midnight fixture guard; no register row - test files have none). All three went in from the browser pane as a hash-checked line patch (changed lines only, the live file's old hash checked first, the rebuilt text checked against the commit before any edit) - the `--push` payload was too large to relay through one tool call. Later the same day: `SlaEngine.gs` `b7521f4` (F6 comments, dead constant; register row updated by hand) and comment-only `Tests_AllIssuesEmailer.gs` + `Tests_SlaEngine.gs` `8452852` (F6 leftovers), same method, saved by Snehil and read back by hash. After the last paste every matched live file equals HEAD.

## Current status

<!-- AUTO:BEGIN -->

_Generated by `python3 test/check-staleness.py --write` -- do not edit by hand._

**HEAD `94a90c4`, 2026-10-19 IST -- STALE 2 | OVERDUE records 0 | AT-RISK 13**

```text
A. Line anchors: 697 checked, 695 ok, 0 DRIFTED (78 anchors not machine-checkable: prose / multi-name cells)

B. Records: 0 DRIFTED (source moved since Last Verified), 0 OVERDUE (> TTL), 10 DUE-SOON (<= 10d)
   AT-RISK  GS-002 (Core.gs) goes overdue in 10d (verified 2026-10-15, TTL 14d) [hot]
   AT-RISK  GS-006 (InteractionHistoryLogger.gs) goes overdue in 10d (verified 2026-10-15, TTL 14d) [hot]
   AT-RISK  GS-008 (MovementTracker.gs) goes overdue in 10d (verified 2026-10-15, TTL 14d) [hot]
   AT-RISK  GS-013 (UnmatchedCommentLogger.gs) goes overdue in 10d (verified 2026-10-15, TTL 14d) [hot]
   AT-RISK  GS-020 (FollowupTracker.gs) goes overdue in 10d (verified 2026-10-15, TTL 14d) [hot]
   AT-RISK  GS-021 (StaleLeads.gs) goes overdue in 10d (verified 2026-10-15, TTL 14d) [hot]
   AT-RISK  GS-022 (EmailReroute.gs) goes overdue in 10d (verified 2026-10-15, TTL 14d) [hot]
   AT-RISK  JS-002 (js/core-collation.js) goes overdue in 10d (verified 2026-09-29, TTL 30d)
   AT-RISK  JS-017 (js/rm-performance-worker.js) goes overdue in 10d (verified 2026-09-29, TTL 30d)
   AT-RISK  TAB-006 (js/tab-audit.js) goes overdue in 10d (verified 2026-09-29, TTL 30d)

C. Stated facts: 0 STALE (of 4 registered claims)

D. Apps Script deploy register (git does NOT deploy -- see CLAUDE.md):
   ok       AllIssuesEmailer.gs              OK matches confirmed-live 4b83dae (2026-10-19)
   ok       Core.gs                          OK matches confirmed-live a7d9e12 (2026-10-16)
   ok       CycleReport.gs                   OK matches confirmed-live 6ca53d2 (2026-10-16)
   ok       DailyChecklist.gs                OK matches confirmed-live 6ca53d2 (2026-10-16)
   ok       DailyRmIssueLog.gs               OK matches confirmed-live 4b83dae (2026-10-19)
   ok       EmailInfra.gs                    OK matches confirmed-live 06a5084 (2026-10-19)
   ok       EmailLedger.gs                   OK matches confirmed-live da197cd (2026-10-16)
   ok       EmailReroute.gs                  OK matches confirmed-live 7ef68d3 (2026-10-16)
   ok       EmailSweep.gs                    OK matches confirmed-live 6ca53d2 (2026-10-16)
   ok       FollowupEngine.gs                OK matches confirmed-live 4b83dae (2026-10-19)
   ok       FollowupTracker.gs               OK matches confirmed-live 7ef68d3 (2026-10-16)
   ok       InteractionHistoryLogger.gs      OK matches confirmed-live d94a417 (2026-10-16)
   ok       LeadFollowupsStaleness.gs        OK matches confirmed-live 2146e13 (2026-10-16)
   ok       MovementTracker.gs               OK matches confirmed-live bf4b3c7 (2026-10-16)
   ok       OpsAudit.gs                      OK matches confirmed-live 8ef279d (2026-10-16)
   ok       OpsChecklistRunner.gs            OK matches confirmed-live 8ef279d (2026-10-16)
   ok       OvernightEmailer.gs              OK matches confirmed-live 4b83dae (2026-10-19)
   ok       RmHierarchy.gs                   OK matches confirmed-live 9bd7126 (2026-10-16)
   ok       RmHierarchySync.gs               OK matches confirmed-live 9bd7126 (2026-10-16)
   ok       SlaEngine.gs                     OK matches confirmed-live 4b83dae (2026-10-19)
   ok       StaleLeads.gs                    OK matches confirmed-live 2146e13 (2026-10-16)
   ok       UnmatchedCommentLogger.gs        OK matches confirmed-live 450565a (2026-10-16)

E. Watch register:
   AT-RISK  Deploy register refreshed from the live editor -- last 2026-10-19, due 2026-10-29 (+10d)
   STALE    Movement_Log dedup health -- last 2026-09-25, due 2026-10-02 (-17d)
   ok       RM_HIERARCHY_RAW_ vs the HR Live roster export -- last 2026-10-16, due 2026-10-30 (+11d)
   STALE    `leads` tab header vs `HEADER_ALIASES` / `HEADER_ALIASES_` -- last 2026-09-22, due 2026-10-02 (-17d)
   ok       HANDOVER.md section 8 incident list + section dates -- last 2026-10-19, due 2026-11-18 (+30d)
   AT-RISK  Weekly doc spot-check cloud routine still firing -- last 2026-10-13, due 2026-10-21 (+2d)
   AT-RISK  Claude memory index vs reality -- last 2026-09-25, due 2026-10-25 (+6d)
   ok       OPS_CHECKLIST.md open items -- last 2026-10-15, due 2026-11-14 (+26d)

F. Uncommitted code changes with no matching record edit: 0

G. HANDOVER.md: last changed 94a90c4 (2026-10-19); 0 code commit(s) and 0d since -> OK

H. Raw control characters in .gs sources and .md docs: 0
```

<!-- AUTO:END -->
- 2026-10-16 - **deploy register: a21a10c live (recorded by hand).** 17:00 All-Issues consolidation for Rajesh Muni / Manisha rathod (one email per person, Cc Snehil only) pasted ~18:00 IST and verified by checksum in the editor; `runAllTests` 4035/0 across 24 test files. Today's 17:00 run (before the paste) used the old per-region emails; the first consolidated run is 2026-10-17 17:00.
- 2026-10-16 - **deploy register: 9bd7126 leaver removal live (recorded by hand).** `RmHierarchySync.gs` + `Tests_RmHierarchySync.gs` pasted and verified by checksum; `RmHierarchy.gs` edited in place (3 rows removed) because the live file already differed from the repo. runAllTests 4075/0 (~18:20 IST). `removeRmHierarchyLeaversNow()` ran 18:24 IST: removed Jitendra Phulwaria, Atharva Belose, Atharva P Belose from the live RM_Hierarchy tab (no open leads blocked any of them); backup https://drive.google.com/file/d/1RknPhahkV1J3r3BsN3JFivomnI4NgmQR/view. Open item: reconcile the live `RmHierarchy.gs` drift.
- 2026-10-16 - **RmHierarchy.gs drift reconciled.** The only difference was a missing trailing newline in the live file (pre-existing) and the placement of the 2026-10-16 leaver comment; the live file now matches `9bd7126` exactly (checksum in editor, saved ~18:45 IST). No behaviour change.
- 2026-10-16 - **deploy register: 2572f79 live (recorded by hand).** 10:00/13:00 consolidation for Rajesh Muni / Manisha rathod (one 10:00 email: overnight leads of all regions, then Checkpoint 1; one 13:00 reply in that thread; Cc Snehil only) pasted ~18:46 IST, verified by checksum; runAllTests 4109/0. First consolidated 10:00/13:00: 2026-10-17 (overnight Section 1) and 2026-10-18 (with the first consolidated Checkpoint 1).
- 2026-10-17 - **deploy register: f8fe0d0 live (recorded by hand).** Snehil Chhimwal added to the consolidated recipients: one 17:00/10:00/13:00 email per job, To him, no Cc, no role label (also hidden for Rajesh Muni / Manisha rathod). Verified by checksum in the editor; runAllTests 4134/0.
- 2026-10-17 - **deploy register: ce5c203 live (recorded by hand).** CH-level reports (10:00/17:00) show no role label when sent to snehil.chhimwal@gmail.com. Verified by checksum in the editor; runAllTests 4144/0.
- 2026-10-19 - **deploy register: 06a5084 live (recorded by hand).** CH-level reports hide the role for Snehil Chhimwal by name (his work address, resolved from the private table) - the 2026-10-17 list only had his gmail address, so the 19 Oct 10:00 Thane report still said "City Lead". Verified by checksum; runAllTests 4144/0.
- 2026-10-19 - **deploy register: 4b83dae live (recorded by hand).** SLA rules: Not Updated = stage text only (10-min never-connected branch removed); Follow-up Overdue renamed "No follow up in last 4 hours", measured from the later of last comment and last_connect_time (no call-attempt timestamp exists); Behind on Today's Calls minimum 5 -> 3. Apps Script verified by checksum, runAllTests 4165/0 (~13:53 IST); dashboard via GitHub Pages on push.
- 2026-10-19 - **watch items checked live (signed-in browser, read-only gviz reads of the workbook).** (1) Movement_Log dedup health: OK - the last 12 `Movement_Log_Runs` rows (2026-10-16 18:51 .. 2026-10-19 12:44 IST) show `leads_changed` / `lead_count_seen` of 6%-40% (e.g. 352/5935, 2711/6715), never ~100% on consecutive runs; the `Movement_Log` header ends `opp_at, content_hash`. (2) `leads` header vs `HEADER_ALIASES_` (`Core.gs`): row 2 has 29 named columns; 6 are not covered by any alias - `rm_region`, `project_region`, `rm_role`, `lead_created_at`, `lead_closed_at`, `lead_closing_comment` (read by nothing today; wire one only when a feature needs it). `call_count` / `duration` are covered. Confirmed again: there is no last-call-attempt timestamp column (the 2026-10-19 "No follow up in last 4 hours" rule uses `last_connect_time`). The known `js/core-sheets-fetch.js` vs `Core.gs` alias mismatch was not re-examined.
- 2026-10-19 - **note: an untracked file was pushed by mistake.** Commit `9e3a040` (record sweep) also added `docs/_planning/opp_monitor_no_loan_rows_2026-10-13.csv`; `a793245` untracked it, but it stays in the public history. Checked: 10 rows of per-period aggregates (`period_key, total_leads, same_day_count, h48_count, ...pct, avg_days/hrs_to_opp, source, loan_leads_removed, note`) - no lead ids, names, phones or emails. Decision (user, 2026-10-19): keep it; no history rewrite. Lesson: stage named paths only, never `git add -A` / `.` in this repo (it has untracked working files).
- 2026-10-19 - **deploy register: 9007a85 + 2b67916 live (recorded by hand), runAllTests 4234/0 (~15:32 IST).** (1) Ajay Boharde (Central S1, H6585, under TM Sanket Patil) added to `RM_HIERARCHY_RAW_` - the nightly HR sync had already added him to the live tab. (2) Thane TM Sanket Yadav left (sanket.yadav@ bounced on the 19 Oct 10:00 email; Email_Reroutes sends his mail to Bipin More). `applyRmHierarchyReassignmentsNow()` ran 15:24 IST: Mohit Manwani -> A1 Ganesh Saroj (RH Swapnil Gowalkar, CH Bipin More); Riyan Jamadar and Tisha Valecha -> A1 Mayuresh Jadhav (CH Bipin More); Drive backup https://drive.google.com/file/d/1w_OfNgPHNqVj9tMadq65XkK2ZXhpcWmB/view. (3) Mayuresh Jadhav had no Manager_Directory row: added by the user (TL, Thane, mayuresh.jadhav@homesfy.in from HR Live H6569, 2 reports, manual) and verified in the live sheet. (4) `removeRmHierarchyLeaversNow()` refused Sanket Yadav - 21 open leads (2199773 ... 2237219); user decision: keep him until the CRM reassigns them, then re-run. His Manager_Directory row (row 37) is untouched. (5) The four are pinned (`RMSYNC_PINNED_OVERRIDES_`): the nightly sync never reverts them and lists them under "PENDING IN HR LIVE" every night until HR Live matches, then once as "NOW MATCHES HR". **Open:** Sanket Yadav removal (after the CRM reassigns his 21 leads); HR Live to catch up with the 3 reassignments and his exit.
- 2026-12-22 - **Wasted_Leads live (`500c662`).** `WastedLeads.gs` + `Tests_WastedLeads.gs` added through the editor's Add a file menu; `OpsChecklistRunner.gs`, `Tests_OpsChecklistRunner.gs`, `Tests_RunAll.gs` edited in place (old hash checked first, rebuilt text hash-checked before writing). Saved, reloaded, re-hashed: all repo files match HEAD (`--apply`). Live `runWastedLeadsTestsNow` 23/0; `buildWastedLeadsNow` 13 s, 3,653 rows, no MySQL tab yet. **`setupWastedLeadsTrigger` FAILED: the project is at Google's 20-trigger limit** - no hourly rebuild until a trigger slot is freed or the build is hooked into an existing hourly job. **Fixed same day (`efb5639`, owner: "Run with hourly watchdog"):** `emailJobWatchdog` (EmailInfra.gs) now runs `buildWastedLeadsNow` after its own check, in its own try/catch; `setupWastedLeadsTrigger` removed. `EmailInfra.gs`, `Tests_EmailInfra.gs`, `WastedLeads.gs` edited in place (old hash checked, rebuilt hash checked), saved, reloaded: only those 3 changed, all repo files match HEAD (`--apply`).
- 2026-12-22 - **Wasted_Leads wording live (`7aa8914`).** MySQL column reads "compared daily at 12:00" (no MySQL tab: the comparison runs as a daily Claude scheduled task, history in Presales Team/WASTED_LEADS_HISTORY.md). `WastedLeads.gs`, `Tests_WastedLeads.gs` edited in place (hash-checked), saved, reloaded: only those 2 changed; `buildWastedLeadsNow` rebuilt the tab (3,649 rows).
- 2026-12-22 - **Wasted-leads owner email live (`2e7454b`).** One email to Snehil at 10:00 / 13:00 / 17:00 via `emailJobWatchdog` -> `wastedLeadsHourlyNow`; unowned leads are 'CH of <region>'. 6 files edited in place (hash-checked), saved, reloaded: only those 6 changed (`--apply`). Live `runWastedLeadsTestsNow` 39/0. `wastedLeadsHourlyNow` run by hand at 17:25 IST sent the 17:00 email (3,652 flags on 3,347 leads + 139 Meta pool) and marked the slot sent.
- 2026-12-22 - **Renamed to Stale Leads live (`7b9c414`).** Tab `Wasted_Leads` renamed in place to `Stale_Leads` (same gid 646480819) by `buildWastedLeadsNow` at 18:03 IST (3,651 rows); email subject `[Stale leads]`; Ops Checklist reminder text. Saved through the editor; reload + hash of all 54 files showed only #6, #26, #27, #53, #54 changed, each at `7b9c414`.
- 2026-12-22 - **WastedLeads.gs header comment live (`8bbb9b5`).** Comment only (says Stale leads / `Stale_Leads`). Reload + hash of all 54 files: only #53 changed, at `8bbb9b5`.
- 2026-12-22 - **leads import v8 reader change live (`215c958`).** `Core.gs`, `CycleReport.gs`, `Tests_Core.gs` pushed with `match-live-gs.py --push` after a reload and a bulk hash of all 52 live files (every other file already at HEAD). Gotcha: the live `Core.gs` model uses CRLF line endings, so the payload's character offsets landed the Core.gs edit in the wrong place (sha mismatch, nothing saved); undone with `model.undo()` (back to the old sha) and re-applied with line/column positions computed on the LF-normalised text - sha then matched. Saved (Save project), reloaded, re-hashed: all 51 repo files match HEAD (`--apply`). Live `runCoreTestsNow`: 124 passed, 0 failed. v8 SQL may now go into Coefficient.
- 2026-12-29 - **RM / TL app backend half live (`f7b0c55`).** `SalesAppQueue.gs`, `SalesAppKpi.gs`, their two tests and `Tests_RunAll.gs` saved by Snehil, reloaded, all 58 files hashed (`--apply`). First build: `App_Queue` written, then `Service Spreadsheets timed out` while creating `App_KPI_Daily`; the second run wrote both (95 leads, 3 RMs, 18 s). Both writes now go through `withRetry_` (next paste). No trigger: the project is at 20 of 20.
- 2026-12-29 - **RM / TL app: `SalesAppQueue.gs` + its test live at `e204b5c`.** Saved by Snehil, reloaded, both matched by hash. Rebuild at 12:07: 95 open leads, new columns filled, 9 flashing (was 52). The app's own 19 files are saved too, but its web link still served Version 1 (11:39) at 12:06: a new version must be deployed.
- 2026-12-29 - **RM / TL app: team change (`8b709ac`) saved in both projects, not yet in the web link.** Hashes match after a reload (19 app files, `SalesAppQueue.gs`). Rebuild at 12:27: 656 open leads, 115 flashing. The link serves Version 2 (12:19), made before the team change was loaded (12:21), so it still has the old `SA_TLS_` and shows the team as "Not in RM_Hierarchy": deploy one more new version.
- 2026-12-29 - **RM / TL app: team change live in the web link (`8b709ac`, Version 3).** Checked in the app: Rajkumar Ombase's team is recognised (roles and region shown), 656 open leads; viewed as an RM and as Kumar Babu.
- 2026-12-29 - **RM / TL app: automatic list refresh live (`2f821aa`), Team tab by manager live in the web link (`5a0c7fc`).** Both projects reloaded and matched by hash (19 app files; `EmailInfra.gs`, `SalesAppQueue.gs` and their tests). First automatic build by `emailJobWatchdog` at 12:46:43: 656 open leads, and the start times of known issues were kept.
- 2026-12-29 - **RM / TL app: phone layout live in the web link (`e20bcf7`).** All 19 app files matched by hash after a reload; the served page contains the folded filters and the larger text. Desktop view looked at live; phone view only in the test copy.
- 2026-12-29 - **RM / TL app: Remind team, 1-hour "Remind me", required decision comments and missed-reminder alerts live in the web link (`5e0c9f4`, `0f78700`).** All 22 app files (3 new: `TeamReminders.gs`, `MissedReminders.gs`, `ClientRemind.html`) matched by hash after a reload; the served page contains all four. Nothing sent from the live app yet.
- 2026-12-29 - **RM / TL app: "View as" for managers live in the web link (`4c641b6`).** All 22 app files matched by hash after a reload. Checked in the app as an admin viewing as Kumar Babu and as Sanket Patil: each Team tab has only their own RMs. Not yet seen from a manager's own sign-in.
- 2026-12-29 - **RM / TL app: one person with two spellings shown as one, live in the web link (`ab21dec`).** All 22 app files matched by hash after a reload. The Team tab lists Ajay Boharde only. The new version took a minute or so to reach the link: reload once before calling a deploy missing.
- 2026-12-29 - **RM / TL app: every number in the Team table opens its leads in a new tab, live in the web link (`fbe3a4b`).** All 23 app files matched by hash after a reload. Clicked live: a team's overdue number, all open leads, and all open leads while viewing as Sanket Patil; each new tab had the same count. No new Google permission was needed for the app's own address.
- 2026-12-29 - **RM / TL app: client history live (`83007bc`), both projects.** All 24 app files and all backend files matched by hash after a reload. Checked against the raw leads tab: 684 open leads, 107 with closed history (152 closed entries, none open or of another client), 1,740 own notes (none by another person). Viewed as Kumar Babu, Sanket Patil and one RM on shared leads: no other team's open lead shown. Found live: the call count in the next step is per lead and could include another team's calls; fix `1b05aa1` is loaded in the backend editor, NOT saved yet.
- 2026-12-29 - **RM / TL app: filters that fit together live in the web link (`acf4529`).** All 25 app files matched by hash after a reload. Live: a clashing tab was not opened and the message named the filter; a stage that does not fit the searched lead could not be picked, the fitting one could. Call-count fix (`1b05aa1`) saved in the backend, matched by hash; its effect on the list is checked after the 16:16 build.
- 2026-12-29 - **RM / TL app: pop-up alerts live in the web link (`2a95cb2`).** All 27 app files matched by hash after a reload. Viewed live as admin, Kumar Babu, Sanket Patil and one RM: the numbers equal the Team table, never more than two on the screen, each about their own people only; opening one showed exactly that number with the Overdue filter set. Seen live for overdue leads only; the other kinds had nothing to announce.
- 2026-12-29 - **RM / TL app: call-count fix (`1b05aa1`) checked in the 16:16:37 list build.** 683 open leads, 196 with totals kept from managers. The lead that said "5 calls" no longer does; of the 75 such leads whose advice names a number of calls, 73 differ from the lead-wide total and the two that match are counted from readable notes. All 1,751 own notes are by the RM themselves.
- 2026-12-29 - **RM / TL app: Team table as a block per person on a phone, live in the web link (`be0010c`, `d4a903d`).** All 27 app files matched by hash after a reload. Seen live at phone width in a desktop browser, not on a real phone. The first load after the deploy still showed the old table: reload once.
- 2026-12-29 - **RM / TL app: one save at a time (F10), live in the web link (`2e937d9`), Version 23, 17:53.** All 29 app files matched by hash after a reload; the deployment list shows the version (a server-only change cannot be seen in the page). The app loads; no save was pressed on the live app by the checker.
- 2026-12-29 - **RM / TL app: the nine faults of the test plan fixed, live in the web link (`96d7ea7`).** All 29 app files matched by hash after a reload. Seen live: a pop-up opens the leads it counts, "To do" is the same in the Team table and in the list, the manager wording of "Remind me", typed text kept after a refresh (test note cancelled). Not pressed live: anything that sends or saves. (The first page load after the deploy still showed the old page.)
- 2026-12-29 - **RM / TL app: Team table fits its box on a computer, live in the web link (`8fd48da`).** All 29 app files matched by hash after a reload; seen on the live app with the tick boxes on. (Google strips CSS comments from the served page: look for a rule, not a comment, when checking a deploy.)
- 2026-12-29 - **RM / TL app: important leads (golden), many at once, and filters in the Team tab, live in the web link (`0c75ec7`).** All 29 app files matched by hash after a reload. Checked on real leads: Stage filter 683 -> 405 open leads, two RMs chosen = 83 leads on the button, in the form and in the list. No real lead was marked (it would send pop-ups), so the mark itself is only tested in the harness.
- 2026-12-29 - **RM / TL app: share form's text box on a phone fixed, live in the web link (`73702cd`).** All 27 app files matched by hash after a reload. The owner confirmed on a real phone that typing works; the fault never showed in a simulated phone.
- 2026-12-31 - **RM / TL app: Activities tab and the managers' summary live (`0b9951a`), Version 28.** 59 backend and 32 app files matched by hash after a reload; first list with the new columns 11:46:28. All 18 numbers of the admin's summary equal a count made from `App_Queue`; one number opened exactly its list; viewed as a manager and as an RM (tab, no summary). Version 27 was an earlier deploy: read the version's time, not only its number. Found on real calls: "client did not commit" was read as a proposal; fixed in `b3d5df1`.
- 2026-12-31 - **RM / TL app: Activities by kind, without follow-ups, live (`2f5bbe0`), Version 29.** Both projects matched by hash after a reload. The pop-up's 18 numbers and every kind of "Missed last week" equal a count made from `App_Queue`.
- 2026-12-31 - **RM / TL app: dates on every Activities period, missed last 15 days, last month = last 30 days, live (`a4ca74a`), Version 30.** App project only; 32 of 32 files matched by hash after a reload. All nine period numbers equal a count made from `App_Queue`.
- 2026-12-31 - **RM / TL app: Today only has plans for today, No day fixed, card rows, sticky header and filter bar, live (`ae91364`, `ca5fe21`), Version 31.** App project only; 32 of 32 files matched by hash after a reload; all ten period numbers equal a count made from `App_Queue`. For about a minute after the deploy the new page was still answered by the old server code; a reload cured it.
- 2026-12-31 - **RM / TL app: "+ N no day fixed" on the Today button and in the filter bar, easier closing of the open filters, live (`e40e270`, `33a39b9`), Version 32.** App project only; 32 of 32 files matched by hash after a reload; tried on the real leads.
- 2026-12-31 - **RM / TL app: Pre Sales team and the "View as" list with filters and rank colours, live (`744824f`), Version 33.** App 33 of 33 and backend 59 of 59 files matched by hash after a reload. Still to run by hand: `applyRmHierarchyReassignmentsNow` (Gaurav Lavate, Tanvi Agarwadkar), after the next save of `RmHierarchySync.gs` (an outdated Omkar Ghate pin was taken out first).
- 2026-12-31 - **RM hierarchy correction live and applied (`7b04282`).** Backend 59 of 59 files matched by hash after a reload; in RM_Hierarchy Gaurav Lavate is under Manisha rathod, Tanvi Agarwadkar has Snehil Chhimwal as RH, Omkar Ghate unchanged. Next: the sync and the app treat Snehil Chhimwal as RH (Version 34).
- 2026-12-31 - **RM / TL app: client name on every lead, separate admin entry, Pre Sales leads, live (`9810bb5`), Version 34.** App 33 of 33 and backend 59 of 59 files matched by hash after a reload; the 15:16 list holds 1,113 Pre Sales leads and the names; checked as admin, own screen, one TL and one RM. `applyRmHierarchyReassignmentsNow` run at 15:21: Aarya Sadanam is in Pre Sales (checked in the Sheet).
- 2027-01-02 - **RM / TL app: Close alert and Close activity, live (`99a6e97`).** App 32 of 32 and backend 59 of 59 files in git matched by hash in fresh tabs; the button and the form seen in the live app (nothing sent).
- 2027-01-02 - **RM / TL app: "Action done", flashing by managers and its email, live (`2aa5c6f`).** App 32 of 32 and backend 59 of 59 files in git matched by hash in fresh tabs; the new buttons and the "Flashing" column seen in the live app (nothing sent). "Only overdue" in the Team tab (`f5f9f20`): saved and live the same day, 32 of 32 app files matched by hash, both choices seen in the live app. Later that day: one tool instead of three, "Remind team" (`43abc49`), saved and live; app 30 of 30 and backend 59 of 59 files in git matched by hash in fresh tabs, the new button and the "Reminded" column seen in the live app (nothing sent).
- 2027-01-02 - **RM / TL app: every team in the list, sign-in opened region by region (`305f346`), and a faster load (`c7dad2d`), live as Version 43.** Read from the reloaded editors: all 10 changed app files and the 2 backend files match by hash. Team tab: Pre Sales open, Central partly, 11 teams admins only. An admin load: "work" 3.2-5.3 s before, 0.3 s after; about 4 s in all with 1,853 leads. First list with every team: the 16:46 build, still to be checked.
- 2027-01-02 - **RM / TL app: Home first, one region at a time, "View as" by manager (`068361f`) is live.** Read from the reloaded editor: all 31 app files match by hash. In the live app: Home asks for a region, Central loads alone (787 open, 196 overdue) with its own pop-ups. The editor still holds two retired files that are not in git, `Important.gs` and `ClientImportant.html`; nothing uses them, the owner can delete them.
- 2027-01-02 - **Nightly RM sync on region, role and interns, and the nested "View as" (`0f603d2`), are live (app Version 45).** Read from the reloaded editors: `RmHierarchy.gs`, `RmHierarchySync.gs`, `Tests_RmHierarchySync.gs`, `ClientViewAs.html` and `Config.gs` match by hash; the nesting seen in the live app. `applyRmHierarchyReassignmentsNow` ran 17:02 IST: 5 rows changed (Akash A Ugale in both spellings and Prajwal Shetty to Harbour, Wasim Shaikh in both spellings to Firoj Shaikh); Harbour under Akash seen in the live app. First sync with the new rules: that night, about 23:15.
- 2027-01-02 - **First sync with the region, role and intern rules, and Anmol Sah to Harbour (`baa38d4`), live.** The 3 backend files match by hash in a fresh tab. `applyRmHierarchyReassignmentsNow` ran 17:06 IST, `syncRmHierarchyNightlyNow` 17:09 IST: APPLIED, 1 new person, 10 changes, no open lead without a manager. Live app: Harbour 148 open under Akash A Ugale (8 RMs), Central 776 open (15 RMs); together 924 open leads, the same as before the move.
- 2027-01-02 - **RM / TL app: sign-in decided only by `SALES_APP_TEAMS` (`5652dc5`), live as Version 46.** `Config.gs` and `Access.gs` match by hash in a fresh tab; the property is `Central, Harbour, Pre Sales`. Home in the live app: "Can sign in: Central, Harbour, Pre Sales", 10 regions admins only.
- 2027-01-02 - **RM / TL app: all sales regions open.** At the owner's word `SALES_APP_TEAMS` was set to `Central, Harbour, Pre Sales, Western, Navi Mumbai, Thane, HNI, Pune, Bangalore, Hyderabad, Dubai` (about 18:23). Only Loan stays admins only. Not yet seen with many people at once: watch the load times in the app's executions.
- 2027-01-02 - **RM / TL app: Western open.** `SALES_APP_TEAMS` is `Central, Harbour, Pre Sales, Western`; Home in the live app lists all four under "Can sign in". The side panel (`54e8387`) and the code of the team corrections (`7a65950`) are live as Version 48: 9 app and 3 backend files match by hash; a reload came back to the same tab, region and lead. The two functions that write the corrections to the sheet had not run at 17:48. Found then: the app had kept a half-written list (Harbour 76 open instead of 148); fixed in `5957dbb`, with the region drop-down in the header; the region choice is for admins only since the commit after it. Both are live since about 18:05 on 2027-01-02: 8 app and 5 backend files match by hash in reloaded editors, and Harbour (148 open) and Central (776 open) show all leads again. The two functions for the team corrections ran at 18:08 and 18:09 (1 row, then 5 manager changes). `ClientMain.html` of `24bf036` (a refresh never ends on Team leads) is live since 18:16, by hash and tried in the app. First list with `build_rows`: 18:16 run, 6,241 leads, 244 s instead of about 86 s (no error or retry in its log); the next five runs took 63-114 s. `94f32d0` (follow-up dates, `docs/changes/2027-01-02-follow-up-date-rules.md`) is live since about 19:04: all 60 backend files match by hash. Overdue in the app, 18:36 data against 20:42 data: Pre Sales 646 to 91, Central 153 to 77. The leads import of 2027-01-02 is live: `last_rm_call_at` is the last column, refreshed 17:48, and lead 2290813 has its corrected follow-up date.
