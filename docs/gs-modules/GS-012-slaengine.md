# GS-012 — SlaEngine.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `SlaEngine.gs` (366 lines) |
| **Owner** | Snehil |
| **Component Status** | Active |
| **Record Status** | Validated |
| **Last Verified** | 2026-11-18 against commit `b7521f4` - audit F6: stale comments fixed (DR-10 note, call-rule note, checkpoint `baselineMap` note) and the dead `MIN_CALLS_PER_DAY_` (CFG-059) removed; no behaviour change; NOT LIVE until pasted |
| **Scoped edit 2026-11-03** | weekly spot-check cycle 9, `GS-004`'s record: `## Relationships → Used By` gained the new `GS-004` reverse dependency (`indexCustomerCallTotalsGs_`, since `d01ff12`/2026-11-02) — scoped to that one field; the rest of this record was not re-verified this pass, hence `Validated` not `Closed + Monitored` |

## Purpose / reason to exist

The 5 Operations SLA rules on the backend — `computeSlaFlags_` is the
`.gs` port of the client's `enrichLead` (`JS-006`), so every scheduled
email and logger judges a lead off-SLA by the *same* rules the dashboard
shows. It also owns `primaryIssueGs_` (the tie-break for a lead's
headline issue) and the shared threshold constants. It exists because
Apps Script can't call the browser's `enrichLead`, and a scheduled email
that disagreed with the dashboard about whether a lead is breaching
would undermine both.

## Responsibilities

- `computeSlaFlags_(row, colIndex, now, baselineMap)` — compute all 5
  SLA flags for one lead.
- `primaryIssueGs_(flags)` — pick the headline issue via the shared
  priority order.
- Hold the threshold constants (`LEAD_GRACE_HOURS_` etc.).
- `computeAllIssuesCheckpointGs_(ss, priorEntries, now, baselineMap)` —
  added 2026-09-23: compares a set of prior per-lead entries (a raw
  17:00 `AllIssues_Log` snapshot, or a previous checkpoint's own output)
  against the current live leads tab; the comparison engine for the
  two-checkpoint email lifecycle redesign
  (`docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md`).
- `filterAllIssuesCheckpoint2ForEmailGs_(checkpoint1Entries, checkpoint2Results)` —
  added 2026-09-23: pure filter deciding which of Checkpoint 2's
  results are worth a human seeing again at 13:00. **Since 2026-09-26 it
  keeps only still-unresolved leads** (resolved / not_found are dropped,
  including a lead that resolved since Checkpoint 1).
- `allIssuesCheckpointIsActiveGs_(result)` — added 2026-09-26: the single
  "is this checkpoint result still unresolved" rule (`state` is neither
  `resolved` nor `not_found`) that both checkpoint emails use to decide
  what to list and whether to send at all.

## Trigger schedule

None — called only from other `.gs` files (`MovementTracker.gs`,
`OvernightEmailer.gs`, `AllIssuesEmailer.gs`, `DailyRmIssueLog.gs`).

## Requires `setupXxx()` re-run when

Never — no `setupXxx()`, no schedule. A threshold or rule change takes
effect on the next trigger fire of whatever calls it (`CLAUDE.md`
gotcha).

## Significant functions — `FN-XXX` sub-table

| ID | Function | Inputs | Outputs | Side effects | Calls | Called by | Reusable or feature-specific |
|---|---|---|---|---|---|---|---|
| FN-248 | `computeSlaFlags_(row, colIndex, now, baselineMap)` `#L119` | a leads row + column index + `now` + a `Movement_Log` call-count baseline map | `{isOpenLead, inactiveRmNewLead, isNotUpdated, followupOverdue, underCalledToday, stageStuck48h}` | none (pure) | `canonicalStage_` / `istDayKeyGs_` (`GS-002`), `latestCommentTimestamp_` / `countTodayCommentEntries_` (`GS-005`) | `MovementTracker.gs`, `OvernightEmailer.gs`, `AllIssuesEmailer.gs`, `DailyRmIssueLog.gs` | reusable — **the `.gs` twin of `enrichLead` (`JS-006` FN-034)**; since 2026-10-15 reads `lead_assigned_at` / `last_connect_time` through `parseSlaDateGs_` (FN-523, SE-2). Its open / dated / grace / 48h gates are copied by `computeRmPerfEligibilityGs_` (`GS-003`) - KEEP IN SYNC (DR-10 comment) |
| FN-249 | `primaryIssueGs_(flags)` `#L233` | the SLA flags | the single headline issue key | none | `ISSUE_PRIORITY`-order | the emailers (subject line + sort) | reusable — shares the tie-break order with `CONFIG.ISSUE_PRIORITY` (`JS-005` CFG-012) |
| FN-270 | `computeAllIssuesCheckpointGs_(ss, priorEntries, now, baselineMap, leadsData)` `#L339` | prior per-lead entries (raw snapshot OR a checkpoint's own prior output) + `now` + baseline map + (optional) the `{colIndex, dataRows}` snapshot the calling job already read | `[{lead_id, state, currentIssueLabel, currentStatus}]` — `state` ∈ `not_found`/`resolved`/`still_open`/`category_changed`/`escalated`/`reopened` | reads the `leads` tab (`readLeadsTab_`, `GS-004`) ONLY when no usable `leadsData` was passed — since 2026-10-05 (email audit P8 / F8) the 10:00 and 13:00 jobs pass their own start-of-run read, so a whole run does one whole-sheet read instead of one per bucket | `computeSlaFlags_` (FN-248), `primaryIssueGs_` (FN-249), `isOpenLead_` (`GS-002`), `overnightStatusLabelGs_` (`GS-005`), `allIssuesCheckpointPriorLabel_`/`allIssuesCheckpointPriorWasActive_` `#L250/#L253` (private helpers, same file) | `OvernightEmailer.gs`'s `sendCombinedMorningEmail_` (`GS-010` FN-275, Checkpoint 1, 10:00 job, Step 6/11) AND `sendCombinedFollowupEmail_` (`GS-010` FN-280, Checkpoint 2 — called a SECOND time with Checkpoint 1's own output as `priorEntries`, 13:00 job, Step 7/11) | reusable — **deliberately accepts its own output shape as input, so one function serves both checkpoints** (see its own header comment; now proven by both real call sites, not just design) |
| FN-271 | `filterAllIssuesCheckpoint2ForEmailGs_(checkpoint1Entries, checkpoint2Results)` `#L435` | Checkpoint 1's result array + Checkpoint 2's result array (from a second FN-270 call, priorEntries=Checkpoint 1's output) | the filtered subset of `checkpoint2Results` worth showing at 13:00 | none (pure) | — | `OvernightEmailer.gs`'s `sendCombinedFollowupEmail_` (`GS-010` FN-280, 13:00 job, wired 2026-09-23 Step 7/11) | specific — **2026-09-26: keeps ONLY still-unresolved leads** (via private helper `allIssuesCheckpointIsActiveGs_` `#L305`, also used by `GS-010`'s `buildAllIssuesCheckpointSectionOptsGs_` / `sendCombinedMorningEmail_`); previously it suppressed only a lead closed out at BOTH checkpoints, so a lead that had just resolved was listed once. Its output is what `sendCombinedFollowupEmail_` persists to `checkpoint2_json` (resolved leads stay in `checkpoint1_json`) |
| FN-525 | `canonicalIssueLabelGs_(label)` (added 2026-10-19) | a stored issue label | the current label for it: a renamed label (`LEGACY_ISSUE_LABELS_GS_`, CFG-143) maps to its new text, any other label is returned unchanged | none (pure) | - | `computeAllIssuesCheckpointGs_` (FN-270: the prior label and the priority-rank lookup), `GS-010`'s Checkpoint section rows and the 13:00 Overnight follow-up rows | reusable - keeps rows stored before a rename (AllIssues_Log snapshots, Overnight issue logs) comparable with today's labels (RULE-091) |
| FN-523 | `parseSlaDateGs_(v)` `#L97` (added 2026-10-15) | a `lead_assigned_at` / `last_connect_time` cell | a `Date` or `null`: a valid Date cell as is; a text `YYYY-MM-DD HH:MM[:SS]` (space or T) or bare `YYYY-MM-DD` as IST wall time (+05:30); any other text via `new Date()` (handles an explicit zone); numbers, other types, blanks and unparseable text -> `null` | none (pure) | - | `computeSlaFlags_` (FN-248) | reusable - **audit 2026-10-13 SE-2**: a text date cell used to count as "no date" (no SLA rule could fire) while the dashboard's `parseDate` (`JS-006`) read it |

## Config constants — `CFG-XXX` sub-table

| ID | Constant | Value | Meaning | Changing it affects |
|---|---|---|---|---|
| CFG-057 | `LEAD_GRACE_HOURS_` | `3` | grace before SLA flags apply | `computeSlaFlags_`; **twin `CONFIG.LEAD_GRACE_HOURS` (`JS-005` CFG-006)** |
| CFG-058 | `LEAD_LIFECYCLE_HOURS_` | `48` | stuck-48h boundary | twin `CONFIG.LEAD_LIFECYCLE_HOURS` (`JS-005` CFG-004) |
| CFG-059 | ~~`MIN_CALLS_PER_DAY_`~~ | **removed 2026-11-18** (`b7521f4`, audit F6) - was `3` (`5` until 2026-10-19), the per-RM daily minimum; no reader since the 2026-11-02 cumulative rule (`MIN_CALLS_24H_` / `MIN_CALLS_48H_`) | - | twin `CONFIG.MIN_CALLS_PER_DAY` (`JS-005` CFG-003) removed 2026-11-13 |
| CFG-060 | `FOLLOWUP_REVIEW_HOURS_` | `4` | "No follow up in last 4 hours" window (`followupOverdue`) | twin `CONFIG.FOLLOWUP_REVIEW_HOURS` (`JS-005` CFG-007) |
| CFG-061 | ~~`FIRST_CONTACT_SLA_MINUTES_`~~ | removed 2026-10-19 | only served Not Updated's never-connected branch (RULE-089) | the client's `CONFIG.FIRST_CONTACT_SLA_MINUTES` (`JS-005` CFG-005) stays: the dashboard-only first-contact breach card still uses it |
| CFG-143 | `LEGACY_ISSUE_LABELS_GS_` (added 2026-10-19) | `{'Follow-up Overdue': 'No follow up in last 4 hours'}` | renamed issue labels, old -> new | `canonicalIssueLabelGs_` (FN-525); add an entry whenever an `ISSUE_PRIORITY_GS_` label is renamed |
| CFG-062 | `WORK_START_HOUR_` / `WORK_END_HOUR_` | `9` / `19` | business-hours window | twin `CONFIG.WORK_START_HOUR` / `WORK_END_HOUR` (`JS-005` CFG-008) |

## Business rules implemented — `RULE-XXX` sub-table

| ID | Rule | Where | Duplicated in (`JS-XXX`)? | Notes |
|---|---|---|---|---|
| RULE-033 | The 5 SLA checks (inactive-RM lead added, `isNotUpdated`, `followupOverdue` = "No follow up in last 4 hours", `underCalledToday`, stage-stuck-48h) | FN-248 | **Yes — `enrichLead` (`JS-006` RULE-005)**. Full field-by-field diff: `LOGIC_AUDIT.md` Part 4 §4.2 | the primary cross-runtime seam |
| RULE-034 | `isNotUpdated` deliberately does **not** gate on `isUnder48h` — changed 2026-09-03 so a neglected lead doesn't silently reclassify as "Stuck 48h+" once past 48h | FN-248 | Yes — `JS-006` got the same change 2026-09-03 (`JS-006` RULE-007) | keep the two changes in lockstep |
| RULE-089 | **Not Updated** (2026-10-19) = open lead, at least 3 h past assignment (grace), canonical stage `not updated`. Nothing else: the old grace-exempt "never connected past the 10-business-minute window" branch was removed | FN-248 | **Yes — `enrichLead` (`JS-006` RULE-005)**; eligibility mirrors `computeRmPerfEligibilityGs_` (`GS-003`) and `RM_PERF_RULES` (`JS-008`) are `pastGrace` only | user request 2026-10-19 |
| RULE-090 | **No follow up in last 4 hours** (`followupOverdue`, label was "Follow-up Overdue" until 2026-10-19) = open, under 48 h, past grace, connected, and more than 4 h since the LATER of the last comment and the last call. The leads data has no last-call-attempt timestamp column, so `last_connect_time` is the call time. With neither, the clock runs from assignment | FN-248 | **Yes — `enrichLead` (`JS-006` RULE-005)** | user request 2026-10-19; gates (under 48 h, grace, connected) unchanged |
| RULE-091 | Stored issue labels are read through `canonicalIssueLabelGs_` (FN-525), so a row written before a rename (yesterday's AllIssues_Log snapshot saying "Follow-up Overdue") compares equal to today's label: still `still_open`, ranks still work for `escalated`. Daily_RM_Issues kept its old `issue_label` text (tab retired 2026-12-11); every reader keys on `issue_key` | FN-270, FN-525 | No - email-only (the dashboard keys history on rule keys) | added 2026-10-19 |
| RULE-035 | `primaryIssueGs_` uses the shared `ISSUE_PRIORITY` order for the tie-break | FN-249 | shares the order with `CONFIG.ISSUE_PRIORITY` (`JS-005`) | subject-line + sort consistency |
| RULE-087 | **Retired 2026-11-16 (`3456be8`, audit F5).** Was: a checkpoint move INTO "Behind on Today's Calls" is `category_changed`, never `escalated` - a leftover of the pre-2026-11-02 since-midnight count. Now a move into ANY higher-priority label is `escalated` | FN-270 (`escalated` computation) | No - checkpoint states are email-only | added 2026-10-15, audit 2026-10-13 SE-1 (product decision): the label counts calls since IST midnight against a full-day minimum, so at 10:00 / 13:00 most leads read as behind just because the day has started. `computeSlaFlags_` and the 17:00 flags are unchanged |

## Exceptions — `EXC-XXX` sub-table

| ID | Condition | Handling | User-visible result |
|---|---|---|---|
| EXC-087 | no `Movement_Log` baseline for the lead's id in `baselineMap` (keyed by LEAD id since 2026-10-07, email audit F18) | the under-called-today check falls back to an absolute count | a slightly different `underCalledToday` result until a baseline exists (mirrors `JS-006` EXC-011) |
| EXC-088 | `CONFIG.MIN_CALLS_AFTER_48H` on the **client** is display-only and disagrees with the real threshold used here | this file uses `MIN_CALLS_PER_DAY_` for the actual flag; the client's display text can read differently | `LOGIC_AUDIT.md` Part 4 §4.9 / Part 7 §18 MEDIUM #2 — a display/logic mismatch, maintainer decides which to align |

## Data lineage

A `leads` row (`SHEET-001`, parsed by `readLeadsTab_`, `GS-004`) + a
`Movement_Log` call-count baseline (`SHEET-002`, from
`buildMovementLogMapsGs_`, `GS-008`) → `computeSlaFlags_` (FN-248) →
per-lead SLA flags → consumed by the emailers (`GS-001`, `GS-010`), the
Movement hub's `SLA_History` write (`GS-008`), and the nightly census
(`GS-003`). Full flow: `DATA-002`.

## Sheets touched

| `SHEET-XXX` | Read / Write | Which `FN-XXX` | Notes |
|---|---|---|---|
| `SHEET-001` `leads` | Read | FN-270 (via `readLeadsTab_`, `GS-004`) | added 2026-09-23 — `computeSlaFlags_`/`primaryIssueGs_` (FN-248/249) still only operate on rows/maps passed in, no sheet access of their own |

## Failure / error behaviour

`computeSlaFlags_`/`primaryIssueGs_` (FN-248/249) are pure computation —
a missing baseline degrades one sub-check gracefully (EXC-087), never a
throw. `computeAllIssuesCheckpointGs_` (FN-270, added 2026-09-23) is the
one exception: it calls `readLeadsTab_` (`GS-004`), which CAN throw
after retries are exhausted — same failure mode as any other real
Sheets read in this project, propagated to whichever caller invokes it
(the 10:00/13:00 jobs, once wired).

## Cross-runtime duplication

**The primary SLA-rule seam.** `computeSlaFlags_` ↔ `enrichLead`
(`JS-006`) — full diff in `LOGIC_AUDIT.md` Part 4 §4.2. All six threshold
constants (`CFG-057`..`CFG-062`) are twins of `CONFIG.*` (`JS-005`). Since 2026-10-15 (SE-2) the two date cells are parsed like `parseDate` (`JS-006`) via `parseSlaDateGs_` (FN-523). In-file twin: `computeRmPerfEligibilityGs_` (`DailyRmIssueLog.gs`, `GS-003`) copies the eligibility gates (DR-10) and, per the code comment, still reads those dates as Date cells only. The
`isNotUpdated`-not-gating-on-48h change (RULE-034) was made on both sides
on 2026-09-03. Every rule/threshold change must be made on both sides
(`HANDOVER.md` §6, `CLAUDE.md`).

## Not live until pasted

Not running until pasted into the Sheet's Apps Script editor. No
`setupXxx()` re-run needed (no trigger).

## UI relationships

N/A — backend. The dashboard's Operations tab (`TAB-003`) shows the same
flags via `enrichLead` (`JS-006`).

## Architecture relationship

Apps Script backend. Layer 7 (backend business logic — duplicated by
necessity) in `LOGIC_AUDIT.md` Part 1 §1.

## Related documentation

`HANDOVER.md` §2, §6; `OPS_CHECKLIST.md` (SLA-rule drift);
`LOGIC_AUDIT.md` Part 1 §4d, Part 3 §3.1, Part 4 §4.2/§4.9, Part 7 §18
MEDIUM #2; `CLAUDE.md` (duplication gotcha).

## Relationships

- **Depends On:** `GS-002` (`Core.gs`), `GS-005` (`FollowupEngine.gs` —
  `latestCommentTimestamp_`), `GS-004`
  (`EmailInfra.gs` — `readLeadsTab_`, added 2026-09-23 for FN-270 —
  `computeSlaFlags_`/`primaryIssueGs_` still have no dependency on it)
- **Used By:** `GS-001` (`AllIssuesEmailer.gs`), `GS-003`, `GS-024`, `GS-027`
  (`DailyRmIssueLog.gs`), `GS-004` (`EmailInfra.gs` — `readLeadsTab_` also
  calls `indexCustomerCallTotalsGs_` since 2026-11-02; a file-level
  circular reference alongside FN-270's pre-existing `GS-004` dependency
  above, harmless in Apps Script's single namespace), `GS-008`
  (`MovementTracker.gs`), `GS-010` (`OvernightEmailer.gs`), `DATA-002`,
  `DATA-004`
- **Related:** `JS-006` (`core-lead-model.js` — `enrichLead`, the client
  twin), `JS-005` (`CONFIG` — the client threshold twins)

## Source of truth

`SlaEngine.gs` at `HEAD`.

## Validation

- **Method:** full read at `c82ec67`; the two functions + all six
  threshold constants verified by grep; the `isNotUpdated` /
  `isUnder48h` change and every threshold cross-checked against
  `LOGIC_AUDIT.md` Part 3 §3.1 + Part 4 §4.2 (the field-by-field diff
  against `enrichLead`). `Tests_SlaEngine.gs` runs in CI.
- **Evidence:** `.github/workflows/test.yml` (`Tests_SlaEngine.gs`, last
  green run); `LOGIC_AUDIT.md` Part 4 §4.2.
- **Status:** Validated 2026-09-10.

## Version / change reference

**2026-11-18** (`b7521f4`, `docs/_planning/LEAD_CHECK_LOGIC_AUDIT_2026-11-13.md` F6): comment-only fixes plus one dead constant. The DR-10 note no longer says `DailyRmIssueLog.gs` reads dates as Date cells only (it uses `parseSlaDateGs_` via `rmPerfDateCellGs_` since 2026-10-15); the `computeAllIssuesCheckpointGs_` note no longer describes the retired since-midnight `baselineMap` branch; `MIN_CALLS_PER_DAY_` (CFG-059) removed - nothing read it. Headless 4403/0. **Not live until pasted.**

**2026-11-16** (`3456be8`, `docs/_planning/LEAD_CHECK_LOGIC_AUDIT_2026-11-13.md` F5): the SE-1 exemption in `computeAllIssuesCheckpointGs_` (RULE-087) removed - since 2026-11-02 "Behind on Today's Calls" is cumulative from the customer's first assignment, so a 10:00/13:00 move into it is a real deficit; the only move it could soften (Stuck 48h+ -> Behind) now needs the pooled calls to fall. `Tests_SlaEngine.gs`'s SE-1 case flipped to expect `escalated`; `HANDOVER.md` 4.3.10 restated. **Not live until pasted** (`docs/STALENESS_TRACKER.md` deploy register: confirmed-live `d290405`).

Verified at `c82ec67`; record created by DOC-029.

**Revalidated 2026-09-23** `51eb0ee`: added
`computeAllIssuesCheckpointGs_` (FN-270, `#L215`) — Step 4/11 of the
two-checkpoint email lifecycle redesign
(`docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md` Part 6,
goal `g-tf-fc7cc3383b`). Pure new addition after `primaryIssueGs_` —
`computeSlaFlags_`/`primaryIssueGs_` and all 6 threshold constants are
UNCHANGED (no rule/threshold change, so no `enrichLead`/`CONFIG` twin
update needed — this function itself has no browser-side twin, since
there is no dashboard equivalent of "compare a persisted snapshot to
now"). `Tests_SlaEngine.gs` gained a dedicated block covering all 6
`state` values + the "reused on its own output" case.

**Revalidated 2026-09-23** `efc6137`: added
`filterAllIssuesCheckpoint2ForEmailGs_` (FN-271, `#L296` when added; `#L297` now) — Step 5/11 of
the same redesign. Pure function, no Sheets I/O, no dependency on
FN-270 beyond consuming its output shape. `Tests_SlaEngine.gs` gained a
plain-fixture block (no mock spreadsheet needed) covering all 7 named
cases from the function's own header comment.

**Revalidated 2026-09-23** `c7e22ae`: Step 6/11 — `GS-010`
(`OvernightEmailer.gs`) now actually calls `computeAllIssuesCheckpointGs_`
(FN-270) from `sendCombinedMorningEmail_`, wiring it into the live
10:00 send path for the first time. No change to this file itself;
FN-270's own "Called by" column and the `## Depends On`/`## Used By`
relationship updated to reflect it (`GS-010` was already listed as a
`Used By` before this — that edge existed at the file level already,
this just makes it concrete for FN-270 specifically).

**Revalidated 2026-09-23** `7aa9786`: Step 7/11 — `GS-010`
now ALSO calls `computeAllIssuesCheckpointGs_` (FN-270) a SECOND time
(Checkpoint 2, from the new `sendCombinedFollowupEmail_`, with
Checkpoint 1's own result as `priorEntries` — proving the "accepts its
own output shape" design point for real) and calls
`filterAllIssuesCheckpoint2ForEmailGs_` (FN-271) for the first time
ever, live. No change to this file itself — both functions were
already fully built and tested (Steps 4/5); this revalidation is purely
FN-270/271's own "Called by" columns catching up to reality. No new
`Tests_SlaEngine.gs` assertions needed for the same reason — coverage of
these two functions' own logic is unchanged; the new coverage belongs
to `Tests_OvernightEmailer.gs` (the caller), not here.

**Deployed to the live Apps Script editor 2026-09-24**: pasted as part
of Step 10/11's live verification pass (distinct from the "live" in the
entry above, which meant "in the real code path," not "deployed" — this
file had been fully wired since Step 7 but not yet actually pasted into
the Sheet's Apps Script project until now). See `GS-010`'s own
Version/change reference for the full deployment + verification
narrative. No `Tests_SlaEngine.gs` changes.

**Revalidated 2026-09-26** `87114a3`: user request "no need to send
email for resolved status, only if not resolved then send email".
`filterAllIssuesCheckpoint2ForEmailGs_` (FN-271) now returns only
still-unresolved results and a new pure helper
`allIssuesCheckpointIsActiveGs_` holds the one rule; `GS-010` uses the
same helper for the 10:00 Section 2 and for deciding whether to send at
all. No SLA rule/threshold change, so no `enrichLead`/`CONFIG` twin
update. `Tests_SlaEngine.gs`: a newly-resolved lead is now excluded (result
length 4, not 5) and the helper has its own cases. Not live until pasted
into the Sheet's Apps Script editor.

**Deployed live 2026-09-26** (~13:45 IST) together with `GS-010`'s `OvernightEmailer.gs`: applied as exact diff edits, saved, and the saved file's SHA-256 re-read in a fresh editor tab equals the committed file (`44a6a9f8…`).

**Revalidated 2026-10-01** `20cfec4`: real incident — lead 2245665/Riya
Yadav, Minas Patel's Western team — had a today-dated "Not Reachable"
comment logged in `internal_status_comments`, but `call_attempts` was
identical to its own pre-today `Movement_Log` baseline, so the
delta-vs-baseline check for `underCalledToday` (FN-248, the "Behind on
Today's Calls" rule) read 0 and silently missed a genuine interaction.
Fix: when a baseline exists, `attemptsToday` is now `Math.max(0,
callAttempts - baseline, commentCountToday)` instead of the delta alone
— `commentCountToday` already existed via
`countTodayCommentEntries_` (`GS-005`), just wasn't being compared
against. `enrichLead` (`JS-006` FN-034) got the matching
`Math.max(delta, loggedToday)` change same commit — RULE-033's
cross-runtime parity preserved. `Tests_SlaEngine.gs`: 3 new assertions
(5-comment case clears the minimum, 4-comment case still flags, a
delta-alone sanity case is unaffected) — full suite 1220/1220 via
`run-gs-tests-headless.py`. `tests/frontend-harness.html` section 2i:
matching 3 assertions against `enrichLead` — full suite 156/156. Not
tracked by `test/check-runtime-parity.py` (full function logic, not a
parseable constant — same category as `rmPerfNormalCdf`, kept in parity
by hand). See `HANDOVER.md` §9.8 for the full incident writeup. Not live
until pasted into the Sheet's Apps Script editor.

**2026-10-05** (`83be0fe`, email audit P8 — `docs/_planning/EMAIL_AUDIT.md` F8): `computeAllIssuesCheckpointGs_` (FN-270) gained an optional fifth parameter `leadsData` (the `{colIndex, dataRows}` object `readLeadsTab_` returns). The 10:00 and 13:00 jobs used to cause one whole-sheet read PER BUCKET (~30; the 3 Oct 13:00 run took 663 s) and judged each bucket, and Section 1 vs Section 2 of one email, against a different moment of a re-imported sheet. Supplied (and shaped `{colIndex, dataRows}`), the snapshot is used and the tab is not read; omitted or unusable, behaviour is exactly as before (it reads the tab). +25 lines (anchors re-mapped; the line count above was also stale). `Tests_SlaEngine.gs` gained snapshot-used / snapshot-wins-over-live-sheet / unusable-snapshot-falls-back tests. **Not live until pasted.**

**2026-10-07** (`7799e44`, email audit P15 / F18): `computeSlaFlags_`' `underCalledToday` now reads `baselineMap[lead_id]` instead of `baselineMap[client_id || 'l:' + lead_id]` (a blank lead id never matches). `call_attempts` is a per-lead counter; keyed by client a lead was compared with a sibling lead's snapshot (real data: 37 of 764 open Google Non-UTM leads, 3 wrongly not flagged). Byte-for-byte mirror of `callsTodayFromBaseline` in `js/core-lead-model.js` for a single lead (`JS-006`); the map is built by `GS-008`'s `_readMovementLogRowsGs_`. `Tests_SlaEngine.gs` gained the sibling-lead scenarios (own baseline vs sibling's, client-keyed map ignored, blank lead id). **Not live until pasted.**

**2026-10-15** (`8ef279d`, audit 2026-10-13 SE-1, SE-2, DR-10): `computeSlaFlags_` reads `lead_assigned_at` / `last_connect_time` through the new `parseSlaDateGs_` (FN-523), so a text date cell is parsed (IST wall time for the `YYYY-MM-DD HH:MM[:SS]` and bare-date forms) like the dashboard's `parseDate`, instead of counting as undated (SE-2). `computeAllIssuesCheckpointGs_` no longer reports a move into "Behind on Today's Calls" as `escalated` - it is `category_changed` (RULE-087, SE-1). A KEEP IN SYNC comment now ties `computeSlaFlags_` to `computeRmPerfEligibilityGs_` in `DailyRmIssueLog.gs` (DR-10); that copy still reads the dates as Date cells only (comment only, no behaviour change there). Tests in `Tests_SlaEngine.gs`. **Not live until pasted.**

**2026-10-19** (user request, SLA rule changes): Not Updated is now only "open, past the 3 h grace, stage `not updated`" - the never-connected-past-10-minutes branch and `FIRST_CONTACT_SLA_MINUTES_` are gone (RULE-089). `followupOverdue` is labelled "No follow up in last 4 hours" and counts from the later of the last comment and `last_connect_time` (no call-attempt timestamp column exists) (RULE-090). `MIN_CALLS_PER_DAY_` 5 -> 3 (CFG-059). Stored "Follow-up Overdue" labels are mapped to the new one for the checkpoints (`LEGACY_ISSUE_LABELS_GS_` / `canonicalIssueLabelGs_`, CFG-143 / FN-525, RULE-091). Twins changed in the same commit: `js/core-lead-model.js`, `js/core-foundation.js`, `js/core-rm-performance.js`, `DailyRmIssueLog.gs`. Live since 2026-10-19 ~13:53 IST (runAllTests 4165/0). Current rule reference: HANDOVER §4.3.10.

**2026-11-04** (`5ed90a7`, audit 2026-11-04 Stage 1, N-3/N-4): (N-4, user decision) `indexCustomerCallTotalsGs_` pools only the customer's CURRENT leads - open rows (`isOpenLead_`) assigned no more than `LEAD_LIFECYCLE_HOURS_` (48h) before the customer's newest open assignment; a closed lead or an older enquiry no longer lends its calls or age, and a row left out falls back to its own counter (twin: `JS-006` `indexCustomerCallTotals`). (N-3) New `leadRowFinderGs_` and `leadRmKeyGs_`: `computeAllIssuesCheckpointGs_` re-reads each logged entry on its OWN RM's copy of a shared lead (falls back to the first row of the lead_id), and each result now carries the entry's `RM`.

**2026-11-05** (`d290405`, audit 2026-11-04 Stage 5, user request "13:00 should share the same path", no behaviour change): new `recheckLoggedLeadGs_` - the re-check of a lead an earlier email already reported (stage, RM, Opportunity+, open, current SLA flags) - used by `computeAllIssuesCheckpointGs_` and by the 13:00 job (`GS-010`), which used to keep their own copies. Verified like Stage 4: every email the full suite produces at a pinned 13:00 clock (749) is identical before and after.

**2026-12-11** (`Daily_RM_Issues` census retired, cleanup plan Q1; `../changes/2026-12-11-census-retirement.md`): RULE-091's `Daily_RM_Issues` aside marks the tab retired. `DailyRmIssueLog.gs` (`GS-003`) still calls `computeSlaFlags_` from its RM Performance ranking; only the census call is gone. No code change here.

**2026-12-11** (cleanup plan Phase 3, dead code, no behaviour change; `../changes/2026-12-11-phase3-dead-code.md`): `countTodayCommentEntries_` (`GS-005`) was removed (unused since the 2026-11-02 rule change); Depends On no longer names it and the `SlaEngine.gs` load-order comment was edited to match. Comment only in this file.

## Revalidation trigger

Any commit touching `SlaEngine.gs` or `Tests_SlaEngine.gs`; **any of the
5 SLA rules or 6 thresholds changes** (requires the `enrichLead` /
`CONFIG` twins in `JS-006` / `JS-005` to change — `HANDOVER.md` §6); the
`ISSUE_PRIORITY` order changes; the `CONFIG.MIN_CALLS_AFTER_48H`
display/logic mismatch (Part 4 §4.9) is resolved.

## Handover relationship

`HANDOVER.md` §2 names the file ("The 5 SLA rules, ported from
`enrichLead` in `js/core.js`"); §6 lists it as the anchor of the
SLA-rule duplication pair. Current as of 2026-09-09. A rule/threshold
change must update `HANDOVER.md` §6 and `js/core-lead-model.js` in the
**same commit**, and run `OPS_CHECKLIST.md`'s pre/post items.

## Lifecycle / retention

N/A — code.

## Next action

Resolve the `CONFIG.MIN_CALLS_AFTER_48H` display/logic mismatch
(`LOGIC_AUDIT.md` Part 4 §4.9 / Part 7 §18 MEDIUM #2) — a maintainer
decision on which side to align, tracked via the revalidation trigger.

## Closure evidence

Record committed for DOC-029; `docs/INDEX.md` `GS-012` → `Closed +
Monitored`, `Last Verified` 2026-09-10, links recorded; `CFG-057`..`062`
(the backend half of the SLA-threshold pairs), `RULE-033`..`035`,
`EXC-087`/`088`. No `docs/changes/` record (DOC-029).

**2026-12-30** (owner: only the current RM in the emails; `docs/changes/2026-12-30-current-rm-in-emails.md`): a checkpoint result carries `nowRM` / `nowTL` when the lead is under another RM than the logged one.
