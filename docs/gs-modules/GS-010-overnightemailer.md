# GS-010 — OvernightEmailer.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `OvernightEmailer.gs` (2855 lines) |
| **Owner** | Snehil |
| **Component Status** | Active |
| **Record Status** | Closed + Monitored |
| **Last Verified** | 2026-10-19 against commit `94a90c4` - re-read against 6ca53d2/da197cd (email E2E D1-D6), a21a10c/2572f79/f8fe0d0 (consolidated Rajesh Muni / Manisha rathod / Snehil Chhimwal), ce5c203/06a5084 (CH-level no-role) and 4b83dae (SLA label rename); line count corrected 2766 -> 2855; change-note tags fixed (6ca53d2; D5/D6 = da197cd, live) |

## Purpose / reason to exist

The unattended daily overnight-lead email, per region, at 10:00 IST —
plus a 13:00 IST same-thread follow-up showing which of the morning's
flagged leads got resolved. It exists so a regional head starts the day
with the overnight cohort's state even if nobody opened the dashboard,
and gets a mid-day nudge on what's still open. It is the scheduled
counterpart of the Movement tab's on-demand "Generate Region Emails"
cycle (`TAB-007`), and it writes into the same `Lead_Followups` bridge
for human review of the algorithmic follow-up suggestions.

**Since 2026-09-23** (two-checkpoint email lifecycle redesign,
`docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md`, goal
`g-tf-fc7cc3383b`): the 10:00 email is no longer Overnight-only. It's now
a COMBINED send — Section 1 is the Overnight content above, unchanged;
Section 2 is "Checkpoint 1" of yesterday's 17:00 `AllIssues_Log` report
(`GS-001`), comparing that snapshot against the live sheet right now via
`computeAllIssuesCheckpointGs_` (`GS-012`). The new `sendCombinedMorningEmail_`
composed around the old standalone `sendOneOvernightEmail_`, which was
retired on 2026-12-11 (cleanup plan Phase 5, Q3); the combined send is now
the only 10:00 send.

**Step 7/11** (same redesign, same day): the 13:00 follow-up is now
ALSO combined. Section 1 is the existing "still unresolved from this
morning" content, unchanged logic; Section 2 is "Checkpoint 2" —
this morning's own Checkpoint 1 result (`checkpoint1_json`, read back
from `AllIssues_Log`) compared against the live sheet again via the
SAME `computeAllIssuesCheckpointGs_` called a second time, then
filtered down to what's actually news via
`filterAllIssuesCheckpoint2ForEmailGs_` (`GS-012` FN-271). Both
sections reply into the ONE thread `Overnight_Log` already stored that
morning — Checkpoint 2's own bucket set is always a SUBSET of that
thread list (never an independent union the way the 10:00 job needed),
because `sendCombinedMorningEmail_` always logs an `Overnight_Log` row
for any bucket it sets `checkpoint1_json` on, in that same call.
**Not always true in practice (audit OE-02, 2026-10-13):** a 10:00 bucket
skipped as all-resolved, or one whose `Overnight_Log` append failed,
records Checkpoint 1 without a thread row; `alertUnconsumedCheckpoint2Gs_`
(FN-445) reports any such bucket whose leads are unresolved again at 13:00.

**Step 8/11** (same day): a real gap found while auditing idempotency
across all three daily jobs — Section 2 (Checkpoint 2) was already
guarded against a duplicate resend (`AllIssues_Log`'s `checkpoint2_sent_at`,
Step 7), but Section 1 (the unresolved-lead follow-up) had NO per-day
guard at all, so a trigger retry or manual re-run resent a duplicate
reply into the same Gmail thread every time. Fixed by adding
`Overnight_Log`'s own `followup_sent_at` column — the idempotency guard
for the WHOLE combined 13:00 reply. The 10:00 job (Section 1 via the
existing region-level `alreadyLoggedRegionsToday`, Section 2 via
`checkpoint1_sent_at`) and the 17:00 job (region-level
`alreadyLoggedRegionsToday` in `AllIssuesEmailer.gs`, covering both the
email and `issue_snapshot_json`) were both already correctly guarded —
confirmed by direct audit, not assumed — so this step's only real code
change is the one new column and its guard.

## Responsibilities

- `sendOvernightMorningEmails` / `_` — the 10:00 per-region email; now
  orchestrates the UNION of today's Overnight buckets and yesterday's
  pending `AllIssues_Log` buckets (by recipient email, not region alone).
- `sendOvernightFollowupEmails` / `_` — the 13:00 same-thread follow-up;
  now ALSO a combined send (Section 1 unresolved-leads + Section 2
  Checkpoint 2) via `sendCombinedFollowupEmail_`.
- `sendCombinedMorningEmail_` — added 2026-09-23: builds and sends the
  two-section 10:00 email for one union bucket; writes back
  `checkpoint1_json`/`checkpoint1_sent_at` to `AllIssues_Log`. **Since
  2026-09-26 it sends nothing when the bucket has no overnight leads and
  every Checkpoint 1 lead is resolved** (state still written back; no
  `Overnight_Log` row).
- `buildOvernightSectionOptsGs_` — added 2026-09-23: Section 1's opts,
  extracted from the old standalone sender (`sendOneOvernightEmail_`,
  retired 2026-12-11); used by `sendCombinedMorningEmail_`.
- `buildAllIssuesCheckpointSectionOptsGs_` / `renderTwoSectionEmailHTML_` /
  `loadYesterdaysAllIssuesBucketsGs_` — added 2026-09-23: Section 2's opts,
  the two-section HTML composer, and the yesterday's-`AllIssues_Log`
  reader, respectively.
- `sendCombinedFollowupEmail_` — added 2026-09-23 (Step 7): builds and
  sends the two-section 13:00 reply for one bucket; writes back
  `checkpoint2_json`/`checkpoint2_sent_at` to `AllIssues_Log`. **Since
  2026-09-26 it sends nothing when neither section has a still-unresolved
  lead** (Checkpoint 2 is still recorded; `followup_sent_at` stays blank).
- `buildOvernightFollowupSectionOptsGs_` — added 2026-09-23 (Step 7):
  Section 1's opts for the 13:00 reply, extracted from
  `sendOvernightFollowupEmails_`'s own former inline object.
- `loadTodaysCheckpoint1PendingGs_` — added 2026-09-23 (Step 7): reads
  today's Checkpoint-1-done-but-Checkpoint-2-pending `AllIssues_Log`
  rows, keyed by region + recipient (`checkpoint1PendingKeyGs_`, FN-326; since 2026-10-05).
- `ensureOvernightLogSheet_` — extended 2026-09-23 (Step 8): now
  self-heals a missing header column on an existing sheet, same pattern
  `ensureAllIssuesLogSheet_` already used; this sheet had none before.
- `sendThreadedGmailReply_` — a raw Advanced Gmail Service reply (works
  around `GmailThread.reply()` hard-coding the recipient).
- `pushUnresolvedToLeadFollowups_` / `waitForFollowupSuggestions_` — the
  `Lead_Followups` review bridge (polls ~2 min for a human/dashboard
  suggestion before falling back to the keyword engine).
- `overnightWindowGs_` — the overnight window.
- `notifyChLevelLeadsGs_` — the blank-chain CH-level rollup (untouched —
  Section 2 has no equivalent diversion; design doc Part 7).
- `setupOvernightEmailer` — install both triggers (+ calls
  `setupRmHierarchy()`).
- Recovery stand-in matching and the unmatched-target alert (FN-443/444,
  audit OE-01) and the 13:00 "Checkpoint 2 with no thread" alert (FN-445,
  OE-02) — added 2026-10-13.

## Trigger schedule

`setupOvernightEmailer()` (`#L1907`) installs `sendOvernightMorningEmails`
on `atHour(10).nearMinute(0).everyDays(1)` and
`sendOvernightFollowupEmails` on `atHour(13).nearMinute(0).everyDays(1)`
— **both WITHOUT an explicit `.inTimezone('Asia/Kolkata')`**. This is
the **sole outlier** among every trigger installer in the project — it
relies on the Apps Script project's own timezone setting being IST (a
required manual step, per the file's own setup docs) (`LOGIC_AUDIT.md`
Part 1 §5). `setupOvernightEmailer()` also calls `setupRmHierarchy()`
(`GS-011`) as a side effect.

## Requires `setupXxx()` re-run when

Only when a **schedule** changes (either hour). A change to the email
logic, the window, or the follow-up bridge takes effect on the next
fire. **Also re-run if the Apps Script project timezone is ever
changed** — because these two triggers inherit it rather than pinning
their own.

## Significant functions — `FN-XXX` sub-table

| ID | Function | Inputs | Outputs | Side effects | Calls | Called by | Reusable or feature-specific |
|---|---|---|---|---|---|---|---|
| FN-231 | `sendOvernightMorningEmails()` / `_()` `#L871/#L883` | `leads` tab, prior `Overnight_Log`, prior `AllIssues_Log` | one combined email per union bucket (10:00) | Gmail sends; `Overnight_Log` rows; `AllIssues_Log` checkpoint writes; calls the `Lead_Followups` bridge | `readLeadsTab_` (`GS-004`), `computeSlaFlags_` (`GS-012`), `overnightWindowGs_` (FN-234), `loadYesterdaysAllIssuesBucketsGs_` (FN-276), `sendCombinedMorningEmail_` (FN-275), `resolveRecipientEmailsForRegion_` (`GS-004`), FN-443/FN-444 (recovery only) | the 10:00 trigger; `sendOvernightMorningEmailsNow()` | specific — scheduled — **2026-10-13 (audit EI-13):** an empty leads tab (zero data rows) raises an ops alert and the run continues (Checkpoint 1 can still go out; EXC-148); **OE-12:** passes the `AllIssues_Log` sheet it already ensured to FN-276; **OE-10:** the "Leads NOT sent" report lists only a failed bucket's still-unresolved Checkpoint 1 leads (`section2Leads`), the whole snapshot only after an unexpected throw |
| FN-232 | `sendOvernightFollowupEmails()` / `_()` `#L1620/#L1632` | prior day's `Overnight_Log` thread ids; today's Checkpoint-1-pending `AllIssues_Log` rows | a same-thread combined reply per bucket (13:00): Section 1 (still unresolved) + Section 2 (Checkpoint 2) | threaded Gmail replies; `Overnight_Log` `followup_sent_at` write-back (via FN-280, Step 8/11); `AllIssues_Log` `checkpoint2_json`/`checkpoint2_sent_at` write-back (via FN-280) | `sendThreadedGmailReply_` (FN-236), `computeSlaFlags_` (`GS-012`), `formatFollowupAgeGs_` (FN-237), `loadTodaysCheckpoint1PendingGs_` (FN-279), `sendCombinedFollowupEmail_` (FN-280), `addMissingLeadFollowupsGs_` (FN-556, since 2026-12-11) | the 13:00 trigger; `sendOvernightFollowupEmailsNow()` | specific — scheduled — **Step 8/11: Pass 1 now skips a row outright when `Overnight_Log`'s own `followup_sent_at` is already set — the idempotency guard a trigger retry needs** **2026-10-13:** after Pass 2 a normal (non-recovery) run calls `alertUnconsumedCheckpoint2Gs_` (FN-445, OE-02); passes the ensured `AllIssues_Log` sheet to FN-279 (OE-12) |
| FN-234 | `overnightWindowGs_(asOf)` / `ensureOvernightLogSheet_(ss)` `#L233/#L287` | as-of date | the overnight window `{start, end}`; ensures `Overnight_Log` | may create the tab; **Step 8/11: now self-heals a missing header column on an EXISTING sheet too**, same pattern `ensureAllIssuesLogSheet_` uses (this sheet had no self-healing before) | `istDayKeyGs_` (`GS-002`) | FN-231, FN-232 | specific |
| FN-235 | `pushUnresolvedToLeadFollowups_(ss, entries)` / `waitForFollowupSuggestions_(ss, leadIds)` `#L1488/#L1576` | flagged-lead entries | upserts `Lead_Followups`; **polls up to ~2 minutes for a human/dashboard-generated follow-up suggestion before falling back to the keyword engine** | Sheets write; polling read | `noCommentFollowUpGs_` / `overnightFollowupHintGs_` (`GS-005`) | FN-231 (10:00, through `pushMorningLeadsToFollowupsGs_`); FN-556 (13:00, `onlyMissing`) | specific — **the backend side of the same `Lead_Followups` bridge the client's Generate cycle writes into** (`JS-016` / `JS-018`); idempotent across runs (upsert by `lead_id`). **Corrected 2026-10-05 (email audit P7 / F17):** the same `lead_id` appearing TWICE within ONE push (e.g. a lead in two `Overnight_Log` rows) used to append two rows, because only rows already on the sheet were indexed; a repeat now updates the pending row (later entry wins). **2026-10-13 (audit OE-06):** column F is never written back - existing rows are rewritten as two ranges (A-E and G-H), so a suggestion typed into F between the read and the write is no longer overwritten. **2026-12-11 (cleanup plan Phase 6, B1):** an existing row that already holds a typed suggestion (column F not blank) keeps its own `updated_at` (column G); only a row with no suggestion is stamped with the push time, so the 13:00 "(typed Xh ago)" caption (FN-237) no longer reads "<1h ago" for an older suggestion |
| FN-236 | `sendThreadedGmailReply_(threadId, to, cc, subject, plainBody, htmlBody)` `#L1656` | a thread id + content | a reply on that Gmail thread | raw **Advanced Gmail Service** call | `mimeSubjectHeaderValueGs_` (FN-442; since 2026-10-13 a non-ASCII Subject header is RFC 2047-encoded, OE-13) | FN-232, FN-280 | specific — uses the raw API because `GmailThread.reply()`/`replyAll()` hard-code the recipient to "sender of the last message" (a real production bug this works around) |
| FN-237 | `formatFollowupAgeGs_(updatedAt, now)` / `overnightStatusLabelGs_` (in `GS-005`) `#L1262` | a timestamp | a human age string | none | — | FN-232 | reusable |
| FN-238 | `notifyChLevelLeadsGs_(region, chLevelRms, rmToLeads, dateLabel)` `#L134` | CH-level RMs + leads | a CH-level rollup email | Gmail send | `groupLeadsByRmAndFlatten_` (`GS-004`) | FN-231 | specific — called from inside `resolveRecipientEmailsForRegion_` (`GS-004` FN-…, `fireAlerts:true`), itself only reached from FN-231's `alreadyLoggedRegionsToday`-guarded branch — confirmed already idempotent during the Step 8/11 audit. **2026-10-13:** holds stale leads at the bottom via `applyStaleSplitGs_` (`GS-021`), which adds a "N of these are stale" tile; **OE-05:** EVERY caught send failure alerts ops (EXC-147) |
| FN-239 | `setupOvernightEmailer()` `#L2628` | — | installs the 10:00 + 13:00 triggers; **also calls `setupRmHierarchy()`** | creates triggers; runs `GS-011` setup | `ScriptApp`, `setupRmHierarchy` (`GS-011`) | Apps Script editor (manual) | specific — its install log line corrected 2026-10-13 (audit OE-15): an RM with no resolvable recipient goes to the CH-level backstop (`CH_LEVEL_EMAIL_`), it is not dropped |
| FN-272 | `buildOvernightSectionOptsGs_(region, leads, dateLabel, win)` `#L318` | a bucket's leads | Section 1's full `renderOvernightReportEmailHTML_` opts | none (pure) | — | FN-275 | reusable — **extracted 2026-09-23 so a standalone overnight email and Section 1 of the combined email share one source of truth** (the standalone sender, FN-233, was retired 2026-12-11) **2026-10-13:** the stale split is `applyStaleSplitGs_` (`GS-021`) on the finished opts, which also adds a stale-count tile after the headline count and sets `opts.staleCount` |
| FN-273 | `buildAllIssuesCheckpointSectionOptsGs_(region, checkpointLabel, originalDateLabel, snapshotEntries, checkpointResults)` `#L418` | the 17:00 snapshot + a checkpoint's comparison results | Section 2's full `renderOvernightReportEmailHTML_` opts, grouped by RM | none (pure) | `allIssuesCheckpointStateLabelGs_` `#L516` (private helper, same file) | FN-275, FN-280 | reusable — **joins `computeAllIssuesCheckpointGs_`'s output (`GS-012` FN-270, no RM/TL) back to the original snapshot entries (which have RM/TL) by `lead_id`; reused UNCHANGED for Checkpoint 2 (Step 7), just a different `checkpointLabel`/`checkpointResults`** **2026-09-26: lists and counts ONLY still-unresolved leads (via `allIssuesCheckpointIsActiveGs_`, `GS-012`) — a resolved / not-found lead is never shown, and the single KPI tile reads "Lead(s) Still Unresolved".** |
| FN-274 | `renderTwoSectionEmailHTML_(section1Opts, section2Opts)` `#L496` | both sections' opts | the combined email HTML — two full `renderOvernightReportEmailHTML_` renders concatenated with a labeled divider | none (pure) | `renderOvernightReportEmailHTML_` (`GS-004`) ×2 | FN-275, FN-280 | reusable — **deliberately does NOT modify `renderOvernightReportEmailHTML_`'s own signature** (design doc Part 8: "wrap, don't modify" — that function also backs every `GS-001` single-section email) |
| FN-275 | `sendCombinedMorningEmail_(ss, overnightLogSheet, allIssuesLogSheet, region, section1, section2, dateLabel, todayKey, now, win, baselineMap, section1SkippedReason)` `#L752` | one union bucket's Section 1/2 inputs | the combined 10:00 email | Gmail send; `Overnight_Log` row (if Section 1 sent); `AllIssues_Log` `checkpoint1_json`/`checkpoint1_sent_at` write-back (if Section 2 present, even on send failure — see its own comment on why that differs from Section 1's choice) | `buildOvernightSectionOptsGs_`/`buildOvernightSectionEmptyStateOptsGs_`/`buildAllIssuesCheckpointSectionOptsGs_`/`buildAllIssuesCheckpointEmptyStateOptsGs_`/`renderTwoSectionEmailHTML_` (all same file), `computeAllIssuesCheckpointGs_` (`GS-012` FN-270), `withSendRetry_`/`notifyOpsAlertGs_` (`GS-004`) | FN-231 | specific **2026-09-26: returns without sending — after still recording Checkpoint 1 — when there are no overnight leads and no still-unresolved Checkpoint 1 lead.** **2026-10-13:** subject from `combinedMorningSubjectGs_` (FN-441); Section 2's stale split via `applyStaleSplitGs_` (`GS-021`) and the plain-text summary names each section's stale count (`staleCountNoteGs_`); a failed `Overnight_Log` append after a successful send now alerts ops (OE-03, EXC-145); a failure return carries `section2Leads` = only the still-unresolved Checkpoint 1 entries, which the failure alert and FN-231's report use (OE-10) |
| FN-276 | `loadYesterdaysAllIssuesBucketsGs_(ss, now, allIssuesLogSheet)` `#L519` | spreadsheet + now | `{region -> [{rowNumber, to, cc, bucketLabel, primaryRole, snapshotEntries}]}` for yesterday's un-checkpointed `AllIssues_Log` rows | reads `AllIssues_Log` (`GS-001`/`SHEET-013`) | `ensureAllIssuesLogSheet_` (`GS-001`), `istDayKeyGs_` (`GS-002`) | FN-231 | specific — **the idempotency check for Section 2 (`checkpoint1_sent_at` blank)**; optional third parameter (audit OE-12, 2026-10-13): the already-ensured sheet, so no second ensure per run |
| FN-277 | `buildOvernightFollowupSectionOptsGs_(region, unresolvedRows)` `#L1784` | this morning's still-unresolved rows | Section 1's full `renderOvernightReportEmailHTML_` opts for the 13:00 reply | none (pure) | — | FN-280 | reusable — **added 2026-09-23 (Step 7), extracted from `sendOvernightFollowupEmails_`'s own former inline object, same pattern as FN-272** **2026-09-26: returns without sending — after still recording Checkpoint 2 — when neither section has a still-unresolved lead; `followup_sent_at` stays blank.** **2026-10-13:** stale split via `applyStaleSplitGs_` (`GS-021`), same as FN-272 **2026-10-13:** stale split + plain-text stale counts as FN-275; a failed `followup_sent_at` write after the reply went out now alerts ops (audit OE-11, EXC-146) - it is not harmless: a same-day re-run or recovery would reply twice |
| FN-278 | `buildOvernightFollowupSectionEmptyStateOptsGs_(region, reasonText)` `#L1810` | a reason string | Section 1's empty-state opts (nothing still unresolved) | none (pure) | — | FN-280 | reusable — same shape/role as its 10:00 sibling `buildOvernightSectionEmptyStateOptsGs_` `#L496` |
| FN-279 | `loadTodaysCheckpoint1PendingGs_(ss, now, allIssuesLogSheet)` `#L1836` | spreadsheet + now | `{regionKey|email -> {rowNumbers, to, cc, bucketLabel, primaryRole, snapshotEntries, checkpoint1Entries}}` for today's Checkpoint-1-done-but-Checkpoint-2-pending `AllIssues_Log` rows | reads `AllIssues_Log` (`GS-001`/`SHEET-013`) | `ensureAllIssuesLogSheet_` (`GS-001`), `istDayKeyGs_` (`GS-002`) | FN-232 | specific — **the idempotency check for Checkpoint 2 (`checkpoint2_sent_at` blank); keyed by REGION + email (`checkpoint1PendingKeyGs_`, FN-326) since 2026-10-05 — it was keyed by email alone on the false assumption that `perRegion` has one entry per recipient, which leaked every region's Checkpoint 2 into each region's reply for a manager covering several regions (F1)**; optional third parameter = the already-ensured sheet (OE-12, 2026-10-13) |
| FN-326 | `checkpoint1PendingKeyGs_(region, to)` `#L1816` | a region key + a recipient address | the lookup key `region|email`, both trimmed and lower-cased | none (pure) | — | `loadTodaysCheckpoint1PendingGs_` (writer, FN-279), `sendOvernightFollowupEmails_` (reader, FN-232; also uses it for its one-use-per-key set) | specific — **added 2026-10-05 (email audit P3)**; one place builds the key so the writer and reader cannot disagree. The Futwork pseudo-region key is `FUTWORK_REGION_KEY_` for both the consolidated row and legacy per-region rows |
| FN-280 | `sendCombinedFollowupEmail_(ss, overnightLogSheet, overnightLogRowNumber, allIssuesLogSheet, region, threadId, sendTo, sendCc, subject, testModeBanner, section1UnresolvedRows, section2Input, now, baselineMap)` `#L1905` | one bucket's Section 1/2 inputs + its `Overnight_Log` row number | the combined 13:00 reply | threaded Gmail reply (with plain-fallback); `Overnight_Log` `followup_sent_at` write-back (**success ONLY** — Step 8/11, so a total failure stays retryable on the next run); `AllIssues_Log` `checkpoint2_json`/`checkpoint2_sent_at` write-back (even on total send failure — same reasoning `GS-012`'s comment on `computeAllIssuesCheckpointGs_` gives, and FN-275's own Checkpoint 1 write, since an un-checkpointed row silently falls out of FN-279's own "today" scope once the day rolls over — a DIFFERENT tradeoff from `followup_sent_at`'s, see this function's own comment on why) | `buildOvernightFollowupSectionOptsGs_`/`buildOvernightFollowupSectionEmptyStateOptsGs_`/`buildAllIssuesCheckpointSectionOptsGs_`/`buildAllIssuesCheckpointEmptyStateOptsGs_`/`renderTwoSectionEmailHTML_` (all same file), `computeAllIssuesCheckpointGs_` (`GS-012` FN-270), `filterAllIssuesCheckpoint2ForEmailGs_` (`GS-012` FN-271), `sendThreadedGmailReply_` (FN-236), `withSendRetry_`/`notifyOpsAlertGs_` (`GS-004`) | FN-232 | specific — **unlike FN-275, no separate "resolve recipient" step — both sections' routing is already frozen (Section 1 from `Overnight_Log`, Section 2 from `AllIssues_Log`), never re-derived here** |
| FN-335 | `writeFollowupResultGs_(logSheet, rowNumber, text, region)` `#L270` | the Overnight_Log sheet, a row number, a one-line outcome, the region | none | writes `Overnight_Log.followup_result` (col J, via `writeUnlessTestModeGs_`; best-effort — never throws; truncated to 500 characters) | `writeUnlessTestModeGs_` (`GS-004` FN-283) | `sendCombinedFollowupEmail_` (FN-280) and `sendOvernightFollowupEmails_` (FN-232) | specific — **added 2026-10-05 (email audit P9 / F12)**; outcomes: `sent (threaded reply)`, `sent (fallback: ...)`, `skipped: nothing unresolved`, `skipped: no stored recipient ...`, `blocked: ...`, `unconfirmed: ...`, `failed: ...` |
| FN-410 | `recoverFailedMorningBuckets_(opts)` / `recoverFailedMorningBucketsNow()` / `recoverFailedMorningBucketsForceNow()`, `recoverFailedFollowupBuckets_(opts)` / `recoverFailedFollowupBucketsNow()` / `recoverFailedFollowupBucketsForceNow()`, `sendOvernightMorningEmails_({ onlyEmailIds, onlyRegions })`, `sendOvernightFollowupEmails_({ onlyEmailIds })` | `{now, force}` | `{targets, cutoff, ran}` | re-runs the 10:00 / 13:00 pipeline for ONLY the targeted emails (see `GS-015` RULE-059); the entry points go through the job lock (jobs `recoverMorningBuckets` / `recoverFollowupBuckets`, alerts held); cutoffs 12:45 and 16:00 IST | `emailRecoverBucketsGs_` (`GS-015` FN-409), `withEmailJobLockGs_` (`GS-004`) | the Apps Script editor (manual) | specific - `GS-015` RULE-058 / RULE-059 **2026-10-13 (audit OE-01):** a targeted id that no longer matches (its address was corrected, so the id changed) is re-sent through a stand-in bucket (FN-443) and closed SKIPPED "re-sent as ..."; one left unmatched while its region still has unsent leads stays as it is and ops are alerted (FN-444) |
| FN-441 | `combinedMorningSubjectGs_(bucketLabel, primaryRole, regionDisplay, dateLabel)` `#L730` | bucket label, role, region display, date label | the 10:00 combined email's subject (`[TEST MODE] ` prefix when on) | none (pure) | — | FN-275 | specific — **added 2026-10-13 (audit OE-08)**: one definition (the backfill tool FN-447 that also used it was retired 2026-12-11) |
| FN-442 | `mimeSubjectHeaderValueGs_(subject)` `#L1651` | a subject | the Subject header value: unchanged when printable ASCII, otherwise one RFC 2047 `=?UTF-8?B?...?=` word; CR/LF collapsed | none (pure) | `Utilities` | FN-236 | specific — **added 2026-10-13 (audit OE-13)**; copied from `sendOpsAlertViaGmailApiGs_` (`GS-004`) rather than shared, so that file stays untouched |
| FN-443 | `recoveryLedgerRowsTodayGs_(ss, dayKey)` `#L2288`, `morningRecoveryStandInForGs_(recoverIds, ledgerToday, meta)` `#L2324`, `followupRecoveryStandInForGs_(recoverIds, ledgerToday, region, subject, leadIds)` `#L2332` (+ private `recoveryLedgerLeadIdsGs_`, `recoveryTargetsInRegionGs_`, `recoveryLeadOverlapTargetGs_`) | today's `Email_Ledger` rows, the targeted ids, a recomputed bucket / `Overnight_Log` row never planned today | today's ledger rows by id (null if unreadable: exact-id matching only); the targeted id a bucket stands in for, or '' | read-only `Email_Ledger` read | `emailLedgerReadRowsGs_` / `emailLedgerIdGs_` (`GS-015`) | FN-231 / FN-232 in recovery mode only | specific — **added 2026-10-13 (audit OE-01)**. Match within the same region: 10:00 = same job/role/bucket label (the id without the address), 13:00 = same stored subject; either = overlapping lead ids (a PLANNED ledger row still holds them) |
| FN-444 | `closeUnmatchedRecoveryTargetsGs_(ledger, recoverIds, recoveredSeen, recoveredAs, ledgerToday, unsentByRegion, label, resolvedReason)` `#L2536` | the recovery's bookkeeping | none | ledger results: SKIPPED "re-sent as <new id>" for a stand-in; SKIPPED with `resolvedReason` when nothing is left; otherwise left as it is + ONE ops alert per region listing the unsent buckets' leads | `emailLedgerResultGs_` (`GS-015`), `notifyOpsAlertGs_` (`GS-004`) | FN-231 / FN-232 (recovery) | specific — **added 2026-10-13 (audit OE-01)**; replaces the old "close every unseen target as SKIPPED" loop, which closed a target whose leads were never sent |
| FN-445 | `alertUnconsumedCheckpoint2Gs_(ss, pendingByKey, consumed, now, baselineMap, leadsData)` `#L2569` | today's Checkpoint-1-pending map (FN-279) and the keys Pass 2 used | none | one ops alert listing each unused bucket's leads that are unresolved again now; best-effort (never throws) | `computeAllIssuesCheckpointGs_` / `filterAllIssuesCheckpoint2ForEmailGs_` (`GS-012`), `allIssuesCheckpointStateLabelGs_`, `notifyOpsAlertGs_` (`GS-004`) | FN-232 (normal runs only) | specific — **added 2026-10-13 (audit OE-02)**: a bucket with a Checkpoint 1 but no `Overnight_Log` thread (10:00 skipped as all-resolved, or its append failed) gets no 13:00 reply; this says so (EXC-149) |
| FN-556 | `addMissingLeadFollowupsGs_(ss, entries)` (added 2026-12-11, cleanup plan Phase 6 B2) | the 13:00 job's lead entries | `true` if it wrote, else `false` | adds to `Lead_Followups` only the leads not already on it (FN-235 with `onlyMissing`); TEST MODE writes nothing and logs `TEST MODE - skipped production write`; a failure is logged, never thrown | `pushUnresolvedToLeadFollowups_` (FN-235) | FN-232 | specific — B2: the 13:00 "add only missing leads" step was an inline call that wrote in TEST MODE; it now skips the write like the 10:00 push (`pushMorningLeadsToFollowupsGs_`) |
| FN-561 | `rehomeBackstopFollowupGs_(ss, now, perRegion, pendingByKey, ledgerSentToday)` (added 2026-12-11, owner decision) | the 13:00 job's Pass-1 buckets and today's Checkpoint-1-pending map | the moves `[{ region, from, to, bucketLabel, leadIds, newEmail }]`; changes the two inputs in place | in every "Unmatched RMs (backstop)" 13:00 reply, takes out the leads (Section 1 and Section 2) whose RM resolves now and hands them to the real manager: into that manager's own 13:00 reply in the same region, else ONE new email (no thread, no `Overnight_Log` row; the ledger row is its record). Skips a manager whose 13:00 email already went today; same filters as the 10:00 re-route; writes nothing itself; fail-soft | `resolveRecipientEmailsForRegion_`, `loadRmHierarchyAndEmails_`, `loadRegionRecipients_`, `combinedMorningSubjectGs_` | FN-232 | specific — an RM fixed between 10:00 and 13:00 left its leads in the backstop's 13:00 reply |

## Config constants — `CFG-XXX` sub-table

| ID | Constant | Value | Meaning | Changing it affects |
|---|---|---|---|---|
| CFG-051 | morning / follow-up hours | `10` / `13` | the two send hours | the trigger schedule — **requires `setupOvernightEmailer()` re-run** |
| CFG-052 | follow-up-suggestion poll budget | ~2 minutes | how long `waitForFollowupSuggestions_` waits for a human/dashboard suggestion before the keyword-engine fallback | overlap window with the client Generate cycle (`LOGIC_AUDIT.md` Part 7 §18 MEDIUM #3) |
| CFG-053 | *(no `.inTimezone()`)* | — | these triggers inherit the Apps Script project timezone | **the sole project outlier** — every other trigger pins `Asia/Kolkata` explicitly (`LOGIC_AUDIT.md` Part 1 §5) |
| CFG-117 | `MORNING_LATE_CUTOFF_HOUR_` / `_MINUTE_`, `FOLLOWUP_LATE_CUTOFF_HOUR_` / `_MINUTE_`, `EMAIL_RECOVERY_MORNING_JOB_`, `EMAIL_RECOVERY_FOLLOWUP_JOB_` | `12`:`45`, `16`:`0`, `recoverMorningBuckets`, `recoverFollowupBuckets` | the latest time a failed 10:00 email (so the 13:00 reply can still thread into it) / 13:00 reply is re-sent; the recovery jobs' names (their alerts are held like the three email jobs') | how late a recovery may send |

## Exceptions — `EXC-XXX` sub-table

| ID | Condition | Handling | User-visible result |
|---|---|---|---|
| EXC-079 | Apps Script project timezone not set to IST | **no guard** — the 10:00/13:00 triggers fire at the project's timezone hour, not IST | emails go out at the wrong wall-clock time; the one trigger-config footgun in the project |
| EXC-080 | `GmailThread.reply()` would send to the wrong recipient | `sendThreadedGmailReply_` uses the raw Advanced Gmail Service instead | the 13:00 follow-up reaches the intended region recipients |
| EXC-081 | no human/dashboard follow-up suggestion arrives within ~2 min | `waitForFollowupSuggestions_` falls back to the keyword engine (`GS-005`) | the email uses the algorithmic suggestion, clearly the fallback |
| EXC-082 | client Generate cycle writes `Lead_Followups` at the same time | **not guarded across runtimes** (`LOGIC_AUDIT.md` Part 7 §18 MEDIUM #3) | a possible overlap-window clobber |
| EXC-083 | `RmHierarchy.private.gs` absent → resolved emails `''` | routing degrades to `Region_Recipients` / `CH_LEVEL_EMAIL_` | email still sends, to the fallback (`GS-011`) |
| EXC-145 | the `Overnight_Log` append fails after the 10:00 combined email was sent | logged + ops alert "Overnight_Log row NOT written" with region, recipient, subject, thread id (audit OE-03, 2026-10-13) | ops can add the row by hand before 13:00; otherwise neither section of that bucket gets a 13:00 reply |
| EXC-146 | the `followup_sent_at` write fails after the 13:00 reply went out | logged + ops alert (audit OE-11, 2026-10-13) | ops are told to stamp column I by hand before any re-run, which would otherwise reply a second time |
| EXC-147 | the CH-level overnight report fails to send for any reason | ops alert titled BLOCKED / UNCONFIRMED / FAILED with the lead ids and how to re-send (audit OE-05, 2026-10-13; it used to alert on a gate block only) | the only signal - CH-level reports are not in "Leads NOT sent" and have no recovery job |
| EXC-148 | the leads tab has no data rows at 10:00 | ops alert; the run continues (audit EI-13, 2026-10-13) | an empty tab no longer looks like a quiet night |
| EXC-149 | a Checkpoint 1 bucket has no `Overnight_Log` thread at 13:00 and its leads are unresolved again | `alertUnconsumedCheckpoint2Gs_` (FN-445) alerts ops; nothing is sent (audit OE-02, 2026-10-13) | ops follow the leads up by hand |

## Retired sub-table rows

Rows for code that no longer exists, moved here out of the live tables above (2026-12-11, owner decision) so those
tables show only current code. Each ID stays reserved and is never reused; the record's change log says why each went.

### Significant functions (retired)

| ID | Function | Inputs | Outputs | Side effects | Calls | Called by | Reusable or feature-specific |
|---|---|---|---|---|---|---|---|
| ~~FN-233~~ (retired 2026-12-11) | `sendOneOvernightEmail_(ss, logSheet, region, rec, leads, dateLabel, todayKey, now, win)` `#L437` | one region's data | that region's STANDALONE morning email (still used directly by tests/manual calls) | Gmail send; `Overnight_Log` row | `renderOvernightReportEmailHTML_` (`GS-004`), `buildOvernightSectionOptsGs_` (FN-272), `overnightFollowupHintGs_` (`GS-005`), `withSendRetry_` (`GS-004`) | tests, manual calls — **no longer called by FN-231's own loop**, which now always goes through FN-275 | specific — **DEPRECATED (audit OE-07, 2026-10-13):** its `Overnight_Log` append now goes through `writeUnlessTestModeGs_` (a TEST MODE call writes no production row) inside a try/catch (the email has already gone) |
| ~~FN-446~~ (retired 2026-12-11) | `downloadNoIssueLeadsNow()` `#L2657` / `debugFollowupStatusNow()` `#L2735` | — | diagnostics in the log | none (read-only) | `passesGoogleNonUtmSearchGs_`, `loadTodaysCheckpoint1PendingGs_` (FN-279) | Apps Script editor (manual) | specific — **2026-10-13 (audit OE-04):** `downloadNoIssueLeadsNow` uses the morning email's real scope (Google + Non-UTM/Search, not Google-only); `debugFollowupStatusNow` also reports each row's pending Checkpoint 2 (reads `AllIssues_Log` only if it exists - never creates it) |
| ~~FN-447~~ (retired 2026-12-11) | `backfillTodaysOvernightLogRecipientsNow()` `#L2540` | today's `Overnight_Log` rows without a stored `to` | fills `to`/`cc`/`subject` (cols F-H) | Sheets write via `writeUnlessTestModeGs_` (TEST MODE writes nothing) | `combinedMorningSubjectGs_` (FN-441), `resolveRecipientEmailsForRegion_` (`GS-004`) | Apps Script editor (manual) | specific — **DEPRECATED (audit OE-08, 2026-10-13):** obsolete one-off (every row has stored recipients since the recipient-storing fix); its subject now matches the real 10:00 subject (a Futwork row shows the pseudo-region key) |

## Data lineage

`leads` tab (`SHEET-001`) → `overnightWindowGs_` filter → `computeSlaFlags_`
(`GS-012`) → per-region grouping (`GS-004`) → `renderOvernightReportEmailHTML_`
(`GS-004`) → Gmail (10:00). Flagged leads → `pushUnresolvedToLeadFollowups_`
→ `Lead_Followups` (`SHEET-004`) cols A–E, G–H (F never written, OE-06); a human edits col F in the
sheet or the dashboard's Generate cycle fills it → `waitForFollowupSuggestions_`
picks it up → the email uses it. `Overnight_Log` (`SHEET`, TBD id)
records thread ids for the 13:00 reply. Full flow: `DATA-005` +
`DATA-003`.

## Sheets touched

| `SHEET-XXX` | Read / Write | Which `FN-XXX` | Notes |
|---|---|---|---|
| `SHEET-001` `leads` | Read | FN-231 | source |
| `SHEET-004` `Lead_Followups` | Write (upsert A–E, G–H; col F never written since 2026-10-13, OE-06; G kept on a row that already has a suggestion since 2026-12-11, B1) + poll-read col F | FN-235 | shares the bridge + `_generateCycleOwner`-style contention with the client (`JS-018`) |
| `SHEET-014` `Overnight_Log` | Write (append) + ensure (self-healing header as of Step 8/11) + Read (`followup_sent_at`, col I) | FN-234 / FN-275 (write); FN-232 (read); FN-280 (write `followup_sent_at`, success only, Step 8/11) | thread ids for the 13:00 reply; `followup_sent_at` is the 13:00 job's own per-day idempotency guard, added 2026-09-23 |
| `SHEET-006` `RM_Hierarchy` / `SHEET-007` `Manager_Directory` / `SHEET-012` `Region_Recipients` | Read | FN-231 (via `GS-004` / `GS-011`) | routing |
| `SHEET-013` `AllIssues_Log` | Read (`GS-001`'s own 17:00 rows; also `checkpoint1_json`, col K) + Write (`checkpoint1_json`/`checkpoint1_sent_at` cols K/L; `checkpoint2_json`/`checkpoint2_sent_at` cols M/N) | FN-276 / FN-275 (Checkpoint 1); FN-279 / FN-280 (Checkpoint 2, added 2026-09-23 Step 7) | Checkpoint 1/2's own state; routing (`to`/`cc`) is read from this table's STORED values, never re-resolved (design doc Part 7) |

## Failure / error behaviour

Per-region isolation; `withSendRetry_` absorbs transient send failures;
persistent failures raise + ops-alert. Since 2026-10-13 (audit OE-03/05/11,
EI-13, OE-02) the formerly log-only catches also alert ops (EXC-145..149),
and a recovery never closes a failed email while its region still has
unsent leads (FN-444). The timezone footgun (EXC-079)
and the cross-runtime `Lead_Followups` overlap (EXC-082) are the two
known unguarded risks.

## Cross-runtime duplication

Uses `computeSlaFlags_` (`GS-012`, twin of `enrichLead` `JS-006`),
`mainRegionForGs_` (`GS-004`, twin of `mainRegionFor` `JS-014`), and the
`FollowupEngine.gs` classifier (`GS-005`, twin of `JS-007`). **The
Loan-region `effectiveRegion` override is missing here** — one of the 3
scheduled-email call sites in `LOGIC_AUDIT.md` Part 4 §4.4 / Part 7 §18
HIGH. The `Lead_Followups` review bridge parallels the client's 3-phase
Generate cycle (`JS-016`).

## Not live until pasted

Not running until pasted into the Sheet's Apps Script editor. Re-run
`setupOvernightEmailer()` when a send hour changes **or when the Apps
Script project timezone changes** (these triggers inherit it).

## UI relationships

N/A — backend. `TAB-007`'s "Generate Region Emails" is the on-demand
human counterpart, sharing the `Lead_Followups` bridge.

## Architecture relationship

Apps Script backend. Layer 17 (backend automation) in `LOGIC_AUDIT.md`
Part 1 §1.

## Related documentation

`HANDOVER.md` §2, §4.3, §8; `LEAD_FOLLOWUPS_STALENESS.md`;
`OPS_CHECKLIST.md`; `LOGIC_AUDIT.md` Part 1 §4d/§5, Part 3 §3.9, Part 4
§4.4, Part 7 §18 HIGH / MEDIUM #3; `CLAUDE.md`.

## Relationships

- **Depends On:** `GS-001` (`AllIssuesEmailer.gs` — `ensureAllIssuesLogSheet_`,
  `ALL_ISSUES_LOG_SHEET_`, added 2026-09-23 for Section 2), `GS-002`
  (`Core.gs`), `GS-004` (`EmailInfra.gs`), `GS-005` (`FollowupEngine.gs`),
  `GS-008` (`MovementTracker.gs` maps), `GS-011` (`RmHierarchy.gs` —
  routing + `setupRmHierarchy()` side-call), `GS-012` (`SlaEngine.gs` —
  `computeAllIssuesCheckpointGs_`, added 2026-09-23), `SHEET-001`,
  `SHEET-002`, `SHEET-004`, `SHEET-006`, `SHEET-007`, `SHEET-012`,
  `SHEET-013`, `SHEET-014`, `EXT-002` (incl. Advanced Gmail Service),
  `DATA-002`, `GS-015` (`EmailLedger.gs` - the per-email evidence trail, EO-1b), `SHEET-019`, `SHEET-020`
- **Used By:** `SHEET-004`, `SHEET-013` (added 2026-09-23 — checkpoint write-back), `SHEET-014`, `DATA-003`
- **Related:** `TAB-007` / `JS-016` / `JS-018` (the on-demand
  equivalent, shared `Lead_Followups` bridge), `GS-001`
  (`AllIssuesEmailer.gs` — the other scheduled emailer), `JS-014` (the
  client report builder it parallels)

## Source of truth

`OvernightEmailer.gs` at `HEAD`.

## Validation

- **Method:** full read at `c82ec67`; function list verified by grep;
  the **no-`.inTimezone()` outlier** and the 10:00/13:00 hours read
  directly from `setupOvernightEmailer()` (`#L1222`), cross-checked
  against `LOGIC_AUDIT.md` Part 1 §5. `Tests_OvernightEmailer.gs` runs
  in CI.
- **Evidence:** `.github/workflows/test.yml` (`Tests_OvernightEmailer.gs`,
  last green run); `LOGIC_AUDIT.md` Part 1 §5, Part 3 §3.9.
- **Status:** Validated 2026-09-10.

## Version / change reference

Verified at `c82ec67`; record created by DOC-029. File grew 1374L →
1409L since the 2026-09-05 audit.

**Revalidated 2026-09-23** `c7e22ae`: Step 6/11 of the
two-checkpoint email lifecycle redesign
(`docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md`, goal
`g-tf-fc7cc3383b`) — `sendOvernightMorningEmails_` now unions today's
Overnight buckets with yesterday's pending `AllIssues_Log` buckets (by
recipient email) and sends ONE combined email per bucket via the new
`sendCombinedMorningEmail_` (FN-275), instead of calling
`sendOneOvernightEmail_` (FN-233) directly — that function itself is
UNCHANGED and still works standalone (tests/manual calls only, no
longer in FN-231's own send path). File grew 1409L → 1789L (+380,
8 new functions: FN-272–276 plus 3 unnumbered private helpers — see
each's own docstring for why). Every `#Lnn` citation in this record
re-grepped and corrected against the real current file, not
assumed/offset-guessed given the number and size of insertions.
`Tests_OvernightEmailer.gs` gained a dedicated block: two new union
scenarios (a region whose Section 1 already sent separately today, and
a brand-new region with Section 2 content but zero overnight leads),
the checkpoint1_json/checkpoint1_sent_at write-back, and idempotency
across a third run. 831/831 local .gs tests pass (+17 new).

**Revalidated 2026-09-23** `c8c5976`: follow-up fix, found while
planning Step 7 — `sendCombinedMorningEmail_`'s `Overnight_Log` write
now fires on ANY successful combined send, not just when Section 1 had
real content. The original Step 6 version only logged when `section1`
was truthy, which left a Section-2-only bucket (real Checkpoint 1
content, zero overnight leads that day) with no thread reference at
all — breaking the design's own "one Gmail thread per bucket per day"
principle (Part 7) for Checkpoint 2's 13:00 reply. File grew 1789L →
1800L; every `#Lnn` citation in this record re-grepped and corrected
again (a genuinely tedious but necessary consequence of a growing file
with heavily-referenced line numbers — `test/whatis.py`-style tooling
for this specific pain is worth considering if it recurs much more).
`Tests_OvernightEmailer.gs` gained 1 new assertion confirming the
Harbour (Section-2-only) bucket now gets an `Overnight_Log` row with a
correctly-empty `issueLog`. 833/833 local .gs tests pass (+2 new).

**Revalidated 2026-09-23** `7aa9786`: Step 7/11 — the 13:00
follow-up (`sendOvernightFollowupEmails_`, FN-232) is now ALSO a
combined send, same shape as the 10:00 job: Section 1 (unresolved leads,
unchanged logic) + Section 2 (Checkpoint 2, new). Added
`buildOvernightFollowupSectionOptsGs_`/`buildOvernightFollowupSectionEmptyStateOptsGs_`
(FN-277/278, Section 1's opts, extracted from Pass 2's own former inline
object), `loadTodaysCheckpoint1PendingGs_` (FN-279, today's
Checkpoint-1-pending `AllIssues_Log` rows by recipient email), and
`sendCombinedFollowupEmail_` (FN-280, the actual send + `checkpoint2_json`/
`checkpoint2_sent_at` write-back) — reusing `buildAllIssuesCheckpointSectionOptsGs_`/
`buildAllIssuesCheckpointEmptyStateOptsGs_`/`renderTwoSectionEmailHTML_`
(FN-273/274) UNCHANGED, and `computeAllIssuesCheckpointGs_`/
`filterAllIssuesCheckpoint2ForEmailGs_` (`GS-012` FN-270/271) exactly as
designed for this second checkpoint. Unlike Step 6, Checkpoint 2's own
bucket set never needed an independent union — it's always a SUBSET of
`sendOvernightFollowupEmails_`'s own `perRegion` (every bucket
`sendCombinedMorningEmail_` sets `checkpoint1_json` on ALSO gets an
`Overnight_Log` row for the same recipient, in that same call, per the
Step 6 follow-up fix above) — so Pass 2 just augments its existing loop
with a lookup instead.

A real gap was found and fixed WHILE building this: Pass 1's original
`if (!issueLog.length) return;` skipped pushing a row to `perRegion`
entirely whenever `Overnight_Log`'s own issueLog was empty — exactly the
shape a Section-2-only 10:00 bucket produces (the Harbour case above).
Left as-is, Checkpoint 2 would have had no thread to reply into for any
such bucket, silently losing it every time — the very case the Step 6
follow-up fix was meant to enable. Fixed by removing that early return
(the loop body is already a no-op on an empty `issueLog`, so nothing
else needed to change). File grew 1800L → 1959L (+159, 4 new functions:
FN-277–280). Every `#Lnn` citation in this record re-grepped and
corrected. `Tests_OvernightEmailer.gs` gained 2 new scenarios: a bucket
with real content in BOTH sections (same thread, one combined reply,
`checkpoint2_json` persisted matches what the email showed), and a
dedicated Section-2-only regression test for the `perRegion` fix above
(decodes the threaded reply's raw MIME via a new `TestOE_decodeRawMime_`
helper, since `TestMockGmailAdvanced_` only stores the raw base64
payload, not a separate `htmlBody` field the way drafts/sent do).
847/847 local .gs tests pass (+14 new). Note: a re-run of
`sendOvernightFollowupEmails()` the same day is NOT idempotent for
Section 1 specifically (a still-unresolved lead is resent every run,
by design — no per-day-once guard exists for it) — that gap is real
but explicitly out of this step's scope, tracked as Step 8/11's job.

**Revalidated 2026-09-23** `4df2dd7`: Step 8/11 — idempotency
across all three daily jobs. Direct audit (not assumed) confirmed the
10:00 job (Section 1 via the existing region-level
`alreadyLoggedRegionsToday`, Section 2 via `checkpoint1_sent_at`, both
including their own CH-level diversions — those are called from inside
`resolveRecipientEmailsForRegion_`'s `fireAlerts:true` path, itself only
reached from the SAME guarded branch) and the 17:00 job
(`AllIssuesEmailer.gs`'s own `alreadyLoggedRegionsToday`, covering the
email, `issue_snapshot_json`, and its own CH-level diversion the same
way) were already correctly guarded. `Lead_Followups` (`pushUnresolvedToLeadFollowups_`)
is idempotent by construction — an upsert by `lead_id` can never create
a duplicate row, so a re-run just re-writes the same (or updated) value,
never duplicates.

The one real, confirmed gap: the 13:00 job's own Section 1
(unresolved-lead follow-up) had NO per-day guard at all — a trigger
retry or manual re-run always resent a duplicate reply into the same
Gmail thread for every still-unresolved lead (the exact gap flagged in
Step 7's own revalidation note above). Fixed by adding `Overnight_Log`'s
own `followup_sent_at` column (col I) — `ensureOvernightLogSheet_`
gained a self-healing header (append-missing-columns, mirroring
`ensureAllIssuesLogSheet_`'s pattern; this sheet had none before), Pass
1 (`sendOvernightFollowupEmails_`) now captures each row's real sheet
row number and skips a row outright when `followup_sent_at` is already
set, and `sendCombinedFollowupEmail_` (FN-280) writes it back —
deliberately **success-only**, and since 2026-10-05 (email audit P5) so are
`AllIssues_Log`'s `checkpoint1/2_sent_at` columns (they used to be written
even on failure), so a failed send stays retryable by a same-day re-run
instead of being permanently marked done.

This one new column is a deliberate, documented deviation from
`docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md` Part 5's
original "`Overnight_Log` gets no new columns" statement — refined, not
violated: that statement was about not letting Chain B (checkpoint)
CONTENT leak into `Overnight_Log`, and `followup_sent_at` carries none —
it is a Chain-A-internal idempotency flag Section 1's own classification
logic is entirely unaware of. `Overnight_Log` already gained columns
once before this redesign (`to`/`cc`/`subject`, the recipient-storing
fix) for the exact same kind of Chain-A-only operational reason. Full
reasoning in that doc's own Part 5/Part 9 notes. File grew 1959L →
2032L (+73). Every `#Lnn` citation in this record re-grepped and
corrected. `Tests_OvernightEmailer.gs` gained 12 new assertions:
`ensureOvernightLogSheet_`'s self-healing (fresh sheet has the column;
an existing 8-column sheet gets healed to 9; healing twice doesn't
duplicate); the same-bucket-both-sections scenario now also asserts
`followup_sent_at` gets written and that a genuine re-run sends nothing
new; the Section-2-only scenario gained the same `followup_sent_at`
assertion; and two new scenarios cover a total send failure (both the
threaded reply and the plain fallback fail) leaving `followup_sent_at`
blank, followed by a real retry once Gmail works again. 859/859 local
`.gs` tests pass (+12 new).

**Revalidated 2026-09-23** `e119115`: Step 9/11 — failure and
edge-case audit across the full two-checkpoint cycle. Full reasoning
for every scenario checked (job failures, Gmail unavailable, hierarchy
unresolved, manager changes mid-cycle, a lead crossing 48h, CH-level
diversion, empty populations, duplicate execution) lives in
`docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md` Parts 10/11
— most were already correctly handled by pre-existing or Step 6-8 code,
confirmed by direct audit rather than assumed.

The one real, NEW gap this audit found: the checkpoint/log write-backs
added in Steps 6-8 — `sendCombinedMorningEmail_`'s `Overnight_Log`
append and `checkpoint1_json` write (FN-275), `sendCombinedFollowupEmail_`'s
`checkpoint2_json` and `followup_sent_at` writes (FN-280) — were NOT
wrapped in their own try/catch, unlike the established precedent
`sendOneAllIssuesEmail_` (`GS-001` FN-176) already set for this exact
shape of write. An uncaught failure on any ONE bucket's write (most
plausibly an oversized JSON blob past Sheets' ~50,000-char cell limit
on a very large bucket, but any Sheets error qualifies) would have
propagated out and aborted the caller's per-bucket loop entirely,
silently skipping every OTHER region/bucket still left to process that
run — even though each of those emails had already sent successfully
and had nothing wrong with them. Fixed by wrapping all 4 write sites in
their own try/catch, matching `sendOneAllIssuesEmail_`'s exact pattern:
log and continue, never let a logging/tracking failure take down sends
that already succeeded. File grew 2032L → 2074L (+42). Every `#Lnn`
citation in this record re-grepped and corrected (the historical
`## Validation` citation at `#L1222`, tied to commit `c82ec67`,
deliberately left as-is — a snapshot of what was true then, not a
current-state claim). `Tests_OvernightEmailer.gs` gained 6 new
assertions: direct calls to `sendCombinedMorningEmail_`/
`sendCombinedFollowupEmail_` with a deliberately-throwing
`Overnight_Log` write, confirming the email/reply still sends and the
function returns normally instead of propagating the exception. Also
confirmed (documented, not fixed — a genuine structural redesign, not
an edge case): CH-level-diverted leads (`notifyChLevelIssuesGs_`,
`GS-001`) get no Checkpoint 1/2 follow-up at all, since they never
enter `AllIssues_Log` — see the design doc's own Part 7 note for the
full reasoning on why every CH currently sharing the same fixed `to`
makes this incompatible with the "union by recipient email" pattern
without a real redesign. 865/865 local `.gs` tests pass (+6 new).

**Revalidated 2026-09-23** `f1a2519`: Step 10/11 (test-coverage
half — the live `TEST_MODE_OVERRIDE_EMAIL_` verification is tracked
separately, see the task's own record). Added
`Tests_EmailLifecycleFullCycle.gs` — a new, dedicated test file
(registered in `Tests_RunAll.gs`'s `suites` array and
`test/run-gs-tests.js`'s `TEST_FILES` list; no matching production
`.gs` file, by design — it tests the INTEGRATION of `GS-001` +
`GS-010`, not a new module) that chains REAL calls to
`sendAllIssuesEmails()` (17:00), `sendOvernightMorningEmails()` (10:00),
and `sendOvernightFollowupEmails()` (13:00) against ONE shared mock
spreadsheet, for the first time letting each job's own real code produce
the state the next job reads, rather than hand-constructing an
`AllIssues_Log`/`Overnight_Log` fixture row the way every earlier
single-file test necessarily did. Proves the real 17:00 writer
(`sendOneAllIssuesEmail_`) and the real 10:00/13:00 readers
(`loadYesterdaysAllIssuesBucketsGs_`/`loadTodaysCheckpoint1PendingGs_`)
actually agree on `AllIssues_Log`'s column shape end to end — including
a full second pass of all 3 real jobs the same day proving every
idempotency guard (`alreadyLoggedRegionsToday` ×2,
`checkpoint1_sent_at`, `checkpoint2_sent_at`, `followup_sent_at`) holds
together, not just individually. 898/898 local `.gs` tests pass (+33
new, all in the one new file).

**Deployed live 2026-09-24**: Step 10/11's own live verification —
pasted into the Sheet's Apps Script editor (full-file replace, verified
byte-for-byte via the editor's own Monaco model length against the
local file before saving — `git`'s own commit history is NOT what runs
live, per this project's own standing gotcha). `TEST_MODE_OVERRIDE_EMAIL_`
set temporarily, then `sendAllIssuesEmails`/`sendOvernightMorningEmails`/
`sendOvernightFollowupEmails` each run for real against the live
spreadsheet and confirmed clean (0 errors across all three; `sendAllIssuesEmails`
sent 28 real bucket emails, correctly redirected). Real production state
at the time meant Section 1 (Overnight) was already sent earlier that
day for every region (confirmed the `alreadyLoggedRegionsToday` skip
path firing correctly on real data) and there was no "yesterday" `AllIssues_Log`
row to exercise Checkpoint 1/2 against live (a separate finding: no
`AllIssues_Log` rows existed dated the day before this deployment at
all — the real 17:00 job does not appear to have run recently; flagged
to the user as its own follow-up, not fixed here). `TEST_MODE_OVERRIDE_EMAIL_`
reverted to `''` and confirmed persisted via a fresh page reload before
ending the session.

**2026-09-25** (`57e5545`): TEST MODE hardening — the `Overnight_Log` append, checkpoint1/2 write-backs and `followup_sent_at` all go through `writeUnlessTestModeGs_`; `sendCombinedMorningEmail_` sends a Section-2-only bucket to the tester (not the stored 17:00 recipient) and tags the subject `[TEST MODE]`; Section 1 buckets are keyed by `originalTo` so TEST MODE keeps the same per-recipient structure as production; the region + `followup_sent_at` guards are bypassed in TEST MODE; `notifyChLevelLeadsGs_` sends to `chLevelReportToGs_()`. +3 lines (2074L → 2077L, anchors re-mapped). Full incident narrative + the helper functions are in `GS-004`'s Version/change reference (`FN-283`/`FN-284`).

**2026-09-25, later** (`684956b`): single Futwork email across regions — the 10:00 grouping and Section 1/Section 2/13:00 builders (`buildOvernightSectionOptsGs_`, `buildAllIssuesCheckpointSectionOptsGs_`, `buildOvernightFollowupSectionOptsGs_`) render the Futwork group region-by-region with bands and every region spelled out; `sendCombinedMorningEmail_`'s subject spells the regions out; `loadYesterdaysAllIssuesBucketsGs_` re-keys legacy per-region Futwork rows into the single group (stamping each entry's real region) and both Section-2 merges (`section2ByEmail`, `loadTodaysCheckpoint1PendingGs_`) are de-duplicated by `lead_id`; the 13:00 unresolved rows carry the lead's real region. Full narrative and the helper functions are in `GS-004`'s Version/change reference (`FN-290`..`FN-294`, `CFG-068`).

**2026-09-25, evening** (`b3a58f9`): 13:00 crash hardening — the `lead_ids_json`, `checkpoint1_json` and `checkpoint2_json` cells go through `jsonForCellGs_`; the 10:00 union loop and the 13:00 per-bucket loop catch a per-bucket throw (10:00: reported through the existing "Leads NOT sent" alert; 13:00: one ops alert listing the failed buckets) so one bad bucket can no longer stop the rest. +18 lines, anchors re-mapped. Full narrative in `GS-004`'s Version/change reference (`FN-283`, `FN-295`, `CFG-069`).

**2026-09-26** (`87114a3`): user request "no need to send email for resolved status, only if not resolved then send email". A checkpoint email now lists only leads still unresolved: `buildAllIssuesCheckpointSectionOptsGs_` drops resolved / not_found leads (one KPI tile, "Lead(s) Still Unresolved", replaces the three-tile Total/Active/Resolved row); `sendCombinedMorningEmail_` and `sendCombinedFollowupEmail_` skip the send entirely when nothing is unresolved, and still write `checkpoint1_json`/`checkpoint2_json` (via a shared `writeCheckpointNState_` closure that also replaced the old post-send block) so the rows are not re-checked. A skipped 10:00 writes no `Overnight_Log` row (so a lead resolved at 10:00 that reopens by 13:00 has no thread to reply into and is not reported until the next 17:00 report); a skipped 13:00 leaves `followup_sent_at` blank. The Section 1 (Overnight) paths already excluded resolved leads. +25 lines (2140L → 2165L, anchors re-mapped, including some earlier drift). Tests: `Tests_OvernightEmailer.gs` (Pune lists only its unresolved lead; an all-resolved bucket sends nothing at 10:00 and 13:00 but records state), `Tests_EmailLifecycleFullCycle.gs` (lead resolved before 10:00 / between 10:00 and 13:00 -> no email), `Tests_SlaEngine.gs` (rule + filter). **Deployed live 2026-09-26** (~13:45 IST): `OvernightEmailer.gs` and `SlaEngine.gs` applied to the Sheet's Apps Script editor as exact diff edits and saved; SHA-256 of both saved files re-read in a fresh editor tab equals the committed files (`806e7930…` / `44a6a9f8…`). No trigger re-run needed (no `setupXxx()` change). First real run to watch: tomorrow's 10:00 (a bucket with nothing unresolved should send nothing and still show `checkpoint1_sent_at` set on its `AllIssues_Log` rows).

**2026-10-03** (`bed9dd2`, status clarification, no behavior change): the 2026-10-03 dead-code audit (`docs/_planning/DEAD_CODE_AUDIT_2026-10-03.md`) flagged `sendOneOvernightEmail_` (FN-233) as being in an ambiguous "superseded but still live" state with no explicit status marker on the function itself — this record's own FN-233 row was already accurate ("still used directly by tests/manual calls... no longer called by FN-231's own loop"), but the code had no equivalent comment, unlike this project's other intentionally-retained manual-only functions (e.g. `downloadNoIssueLeadsNow`). Added a status comment directly above `sendOneOvernightEmail_` explaining it's deliberately kept as a standalone, Section-1-only, single-region manual send path (distinct from the combined Section 1+2 email `sendCombinedMorningEmail_` now always sends in production), and that retiring it would mean retiring its 2 dedicated `Tests_OvernightEmailer.gs` Gmail-failure-path blocks too, not just the function. No functional change — comment-only.

**2026-10-05** (`fb17144`, email audit P1 — `docs/_planning/EMAIL_AUDIT.md` F3/F4/F14): `sendOneOvernightEmail_`, `sendCombinedMorningEmail_`, `notifyChLevelLeadsGs_` and the 13:00 plain fallback now send through `sendGuardedEmailGs_` (`GS-004` `FN-324`), each claiming the lead ids it counts. `sendCombinedFollowupEmail_` runs the gate ONCE on the payload both its paths would send; a blocked reply alerts ops, writes no state and is retryable the same day. `sendThreadedGmailReply_` re-validates and collapses CR/LF before building its raw MIME. `sendCombinedMorningEmail_` treats a Section 1 with no leads as no Section 1; `notifyChLevelLeadsGs_` skips silently when it would carry zero leads. Failure alerts name "BLOCKED by the send-safety gate" and the reasons. `Tests_OvernightEmailer.gs` +40 assertions. **Not live until pasted.**

**2026-10-05** (`dbeb7da`, email audit P2 — `docs/_planning/EMAIL_AUDIT.md` F13/F15): `sendOneOvernightEmail_`, `sendCombinedMorningEmail_`, `sendCombinedFollowupEmail_` and `notifyChLevelLeadsGs_` build their plain-text body from the same opts as the HTML (`GS-004` `FN-325`) — each still opens with its one-line count summary, then the full section text — instead of an "Open this email in Gmail" stub. `Tests_OvernightEmailer.gs` gained assertions for the 10:00 and 13:00 plain parts and the CH-level plain part (whole suite 1332 -> 1384). **Not live until pasted.**

**2026-10-05** (`5e57a1d`, email audit P3 — `docs/_planning/EMAIL_AUDIT.md` F1, confirmed in production): `loadTodaysCheckpoint1PendingGs_` (FN-279) is keyed by region + recipient (`checkpoint1PendingKeyGs_`, FN-326) instead of recipient alone, and `sendOvernightFollowupEmails_` (FN-232) looks it up with each Overnight_Log row's own region and uses each key once per run (a duplicate row for the same region + recipient no longer repeats Section 2). Evidence: on 1 Oct 2026 the Central thread's Checkpoint 1 listed 7 leads at 10:05 and its 13:04 reply listed 68; the Thane, SoBo and Central replies to one recipient were 36,125 / 36,121 / 36,133 bytes. Legacy per-region Futwork rows still join the single Futwork group. +14 lines (anchors re-mapped). `Tests_OvernightEmailer.gs` gained a multi-region test (own-region leads only, in HTML and plain text; no reply into a region with nothing of its own or into the duplicate row; each region's `checkpoint2_json` holds only its own lead); 4 deliberate regressions each fail a named test; whole suite 1384 -> 1395. **Not live until pasted.**

**2026-10-05** (`6fc3f3c`, email audit P4 — `docs/_planning/EMAIL_AUDIT.md` F5): `sendOvernightMorningEmails` and `sendOvernightFollowupEmails` (the trigger entry points) run their existing crash-alert wrapper inside `withEmailJobLockGs_` (`GS-004` `FN-327`): a second overlapping job is skipped with an ops alert (not retried); a broken lock service fails open. No `setupXxx()` re-run (the trigger targets are unchanged). `Tests_OvernightEmailer.gs` gained job-level lock tests (contended -> neither job sends and each alerts; normal run takes/releases once; broken lock -> the 10:00 email still goes out and ops are told). **Not live until pasted.**

**2026-10-05** (`f9728cc`, email audit P5 — `docs/_planning/EMAIL_AUDIT.md` F6): `sendCombinedMorningEmail_` (FN-275) writes `checkpoint1_json`/`checkpoint1_sent_at` and `sendCombinedFollowupEmail_` (FN-280) writes `checkpoint2_json`/`checkpoint2_sent_at` ONLY when the email was delivered. They used to be written even when the send failed, so the loaders skipped that row and the same-day re-run the failure alert asks for could never deliver that Section 2 (the 13:00 re-run replied WITHOUT it) — a premature success state. A deliberate "nothing to send" outcome is still recorded. The 13:00 failure alert no longer claims the bucket "will be retried on the next run" (the scheduled job reads only today's rows): it says a same-day `sendOvernightFollowupEmailsNow` retries it, Section 2 included. -10 lines (comments condensed; anchors re-mapped). `Tests_OvernightEmailer.gs` gained failed-send -> blank-stamps -> same-day-re-run-delivers tests for both checkpoints and a check of the alert wording; 4 deliberate regressions each fail a named test; whole suite 1433 -> 1450. **Not live until pasted.**

**2026-10-05** (`d1caf9d`, email audit P6 — `docs/_planning/EMAIL_AUDIT.md` F7): `sendThreadedGmailReply_` tags a send error `sendOutcomeUnknown` when `isAmbiguousSendErrorGs_` (`GS-004` `FN-328`) says the message may have been delivered, and `sendCombinedFollowupEmail_` (FN-280) now tracks an `outcome` of `sent` / `unconfirmed` / `failed`: the plain fallback runs only after a DEFINITE threaded failure; an ambiguous failure (threaded or fallback) sends nothing more, records `Overnight_Log.followup_sent_at` as `unconfirmed <time>` (truthy, so Pass 1 will not auto-resend), records Checkpoint 2, and alerts ops "1pm follow-up UNCONFIRMED for <region>" with how to resolve it (check Gmail Sent; if the reply is missing clear `followup_sent_at` and the row(s)' `checkpoint2_sent_at`, then `sendOvernightFollowupEmailsNow`). +22 lines (anchors re-mapped). `Tests_OvernightEmailer.gs` gained four scenarios (threaded timeout, definite threaded failure with a working fallback, fallback timeout, both refused) and a same-day re-run check; 7 deliberate regressions each fail a named test; whole suite 1450 -> 1479. **Not live until pasted.**

**2026-10-05** (`6acea29`, email audit P7 — `docs/_planning/EMAIL_AUDIT.md` F9/F10/F16/F17): (1) `sendOneOvernightEmail_` (FN-233) and `sendCombinedMorningEmail_` (FN-275) append their `Overnight_Log` row through `appendRowOnceGs_` (`GS-004` FN-329, keyed on the thread id, column C) so a retry after a timeout that landed after the write cannot add a second row (= a second 13:00 reply). (2) `sendOvernightMorningEmails_` (FN-231) now also records, from the same idempotency read (6 columns instead of 2), which region+recipient pairs have a today-dated `Overnight_Log` row; a Section-2-only bucket whose recipient has none no longer gets the label "Already sent separately earlier today" — it gets `section1SkippedReason = 'already_sent_not_to_you'`: "No Overnight email to you is recorded for today… contact Lead Ops" (the region-level skip itself is unchanged and still deliberate). (3) `pushUnresolvedToLeadFollowups_` (FN-235) collapses a repeated `lead_id` within one push to one row. (4) The same-address bucket merge lives in `GS-004` (`FN-330`); the 10:00 job no longer overwrites a bucket. +26 lines (anchors re-mapped). `Tests_OvernightEmailer.gs` gained write-then-timeout, same-address, label (claimed vs unclaimed recipient) and `Lead_Followups` duplicate tests; whole suite 1479 -> 1536. **Not live until pasted.**

**2026-10-05** (`83be0fe`, email audit P8 — `docs/_planning/EMAIL_AUDIT.md` F8): `sendOvernightMorningEmails_` (FN-231) and `sendOvernightFollowupEmails_` (FN-232) keep the `{colIndex, dataRows}` they already read at the start of the run as `leadsData` and pass it, as a new optional last parameter, to `sendCombinedMorningEmail_` (FN-275) and `sendCombinedFollowupEmail_` (FN-280), which hand it to `computeAllIssuesCheckpointGs_` (`GS-012` FN-270). A run now does ONE whole-sheet leads read (it was one per bucket with a Section 2), and Checkpoint 1/2 are judged against the same start-of-run snapshot as Section 1. Behaviour change: Section 2 reflects the sheet as of the start of the run, not as of minutes later. Both parameters are optional, so direct/manual callers are unchanged. +9 lines (anchors re-mapped). `Tests_OvernightEmailer.gs` gained read-count tests (10:00 with three Checkpoint-1 buckets, 13:00 with two Checkpoint-2 buckets: exactly one read) and mid-run re-import tests (a lead closed in the sheet after the job's read is still judged against the snapshot); 6 deliberate regressions each fail a named test; whole suite 1536 -> 1552. **Not live until pasted.**

**2026-10-05** (`fe9b37f`, email audit P9 — `docs/_planning/EMAIL_AUDIT.md` F12/F21): (1) new `Overnight_Log` column `followup_result` (col J, appended to `OVERNIGHT_LOG_HEADERS_`; the sheet heals itself on the next run) — `sendCombinedFollowupEmail_` (FN-280) and the Pass 2 loop of `sendOvernightFollowupEmails_` (FN-232) write what they did with the row via `writeFollowupResultGs_` (FN-335): sent (threaded / fallback), skipped (nothing unresolved / no stored recipient), blocked, unconfirmed, failed. `followup_sent_at` keeps its meaning (the "already sent" guard) and stays blank for a skip; a BLANK result on today's row after 13:30 means the job never reached it. (2) every log stamp (`Overnight_Log.sent_at`, `followup_sent_at`, `AllIssues_Log.checkpoint1_sent_at`/`checkpoint2_sent_at`) is taken at the write via `istStampGs_` (`GS-004` FN-331), not from the job's start time (3 Oct: a reply sent 13:12 was stamped 13:01:49). (3) the job entry points are unchanged — their run records come from `withEmailJobLockGs_` (`GS-004` FN-327/FN-332). +31 lines (anchors re-mapped). `Tests_OvernightEmailer.gs` gained result-note, sentinel-stamp and run-record tests; **Not live until pasted** (the new column is added automatically on the first run after the paste).

**2026-10-05** (`15d74d4`, email audit P10 — `docs/_planning/EMAIL_AUDIT.md` F11): `notifyChLevelLeadsGs_` (FN-238) checks `wasChReportSentTodayGs_` (`GS-004` FN-336) after its zero-leads guard and records `markChReportSentGs_` only after a successful send, so a same-day re-run of the 10:00 job no longer re-sends the CH-level report for a region whose only leads are CH-held (such a region never gets an `Overnight_Log` row, so the region guard never protected it). +6 lines (anchors re-mapped). `Tests_OvernightEmailer.gs` gained once-a-day, failed-send-retried, next-day, TEST-MODE and end-to-end CH-only-region tests. **Not live until pasted.**

**Revalidated 2026-10-07** `c416a01` (email audit P13): `OvernightEmailer.gs` changed by ONE COMMENT (a production-evidence note no longer quotes a colleague's address). No behaviour change. The CH-level report it sends is addressed by `GS-004`'s `chLevelReportToGs_`, which now resolves the ops and CH addresses from the private employee table.

**2026-10-07** (`7799e44`, email audit P15 / F18): the three places that fetch a lead's last Movement_Log snapshot for the "no comment added" follow-up text (the 10:00 morning email, the 13:00 reply's unresolved rows, and the `downloadNoIssueLeadsNow` diagnostic) now use `lastSnapshotMap[lead_id]` instead of `lastSnapshotMap[client_id || 'l:' + lead_id]` — a customer's second lead was told "no new call attempts" or "N more" from a sibling lead's counter. The one-row-per-customer `identityKey` collapse is unchanged (that is about the customer). `Tests_OvernightEmailer.gs` gained an end-to-end 10:00 and 13:00 scenario with two sibling leads. **Not live until pasted.**

**2026-10-09** (`eaffb47`, Email Ops EO-1b): the 10:00 and 13:00 jobs and the CH-level overnight report now record every email in the ledger (`GS-015`). 10:00: the region's buckets are PLANNED in one write (id keyed by recipient), `sendCombinedMorningEmail_` takes an optional `ledgerCtx` and records ATTEMPTING, then ACCEPTED (with the Gmail ids) / FAILED / UNCONFIRMED / BLOCKED, or SKIPPED when there is nothing to say; unroutable RMs and the same-day re-run guard go to `Email_Ledger_Exclusions`. 13:00: a pre-pass plans every reply (a bucket with nothing to send is planned directly as SKIPPED), `sendCombinedFollowupEmail_` records the threaded reply's Gmail API message id, or the plain fallback's own ids, or UNCONFIRMED / BLOCKED / FAILED. `notifyChLevelLeadsGs_` takes an optional `ledger` (passed through `resolveRecipientEmailsForRegion_`'s `opts.ledger`). No behaviour of any email changes; the ledger is fail-open. **Not live until pasted.**

**2026-10-09** (`f46ebc7`, Email Ops EO-2): the whole-job crash alerts of `sendOvernightMorningEmails` and `sendOvernightFollowupEmails` are sent with `{ immediate: true }` - every other alert raised during a run is held until the run has ended (`GS-015` RULE-047). **Not live until pasted.**

**2026-10-09** (`ea5fdc5`, Email Ops, decision D6): `sendOvernightMorningEmails_` and `sendOvernightFollowupEmails_` judge the Leads tab's freshness once per run (`staleLeadsNoticeFromRowsGs_`, `GS-004` FN-408) and, when it is RED, the notice is appended as the last section of Section 2 of the combined 10:00 email and of the 13:00 reply, and as the last section of the CH-level overnight report. It is passed through each bucket's ledger context; nothing is held. `sendOneOvernightEmail_` (the standalone, untriggered path) is deliberately unchanged. **Not live until pasted.**

**2026-10-09** (`f774462`, Email Ops EO-9b): `recoverFailedMorningBucketsNow()` (until 12:45 IST) and `recoverFailedFollowupBucketsNow()` (until 16:00 IST) re-send just the failed, blocked or never-attempted 10:00 emails / 13:00 replies of the day; `sendOvernightMorningEmails_` and `sendOvernightFollowupEmails_` take an optional `{ onlyEmailIds }` (recovery only). With no argument they behave exactly as before. **Not live until pasted.**

**2026-10-10** (`59db11b`, decision D8): the 2026-10-09 tab-level notice above was **withdrawn**. Instead the 10:00 and 13:00 jobs put a `staleSince` date on every lead they list (`GS-021`) and move the stale ones (no update for more than 24 h) into a separate block at the bottom of Section 1 (10:00 overnight leads, 13:00 still-unresolved), of Section 2 (the checkpoint tables) and of the CH-level overnight report; `leadsData.lastChangeMap` carries the Movement_Log history to the checkpoint lookups. The leads stay in the body and in the counts. **Not live until pasted.**

**2026-10-10** (`ec19415`, Email Ops EO-13, decision D9): `sendThreadedGmailReply_` (the 13:00 follow-up) calls `emailRerouteApplyGs_` (`GS-022`) before the safety gate, so the follow-up of a bucket whose address bounced goes to the person next in the hierarchy. The stored recipients (`Overnight_Log`, `AllIssues_Log`) are unchanged. **Not live until pasted.**

**2026-10-10** (`000c1e6`): the jobs' reads of the log tabs' size go through `lastRowRetryGs_` (`GS-015`), so one Sheets timeout no longer ends the 10:00 or 13:00 job (the same fix as the 17:00 job, HANDOVER section 8). **Not live until pasted.**

**2026-10-15** (`e8d33f8`, stale-count tile): every place that held stale leads at the bottom (Section 1 at 10:00 and 13:00, both checkpoint sections, the CH-level report) now calls `applyStaleSplitGs_` (`GS-021`), which also puts a "N of these are stale - listed at the bottom" tile after the headline count; the 10:00/13:00 plain-text summaries add `staleCountNoteGs_` per section. Real case 2026-10-13: an email said 2 leads over a table of 1. The same commit's Checkpoint 2 NOT_NEEDED rule lives in `FollowupTracker.gs` (`GS-020`) and changes no behaviour here; it is the tracker's reading of the 13:00 job recording nothing for a bucket with nothing left after 17:00. **Live** (confirmed in the Apps Script editor 2026-10-14 - `docs/STALENESS_TRACKER.md` deploy register).

**2026-10-15** (`0e9f31d`, audit 2026-10-13 OE-01..08, OE-10..15, EI-13 overnight half): (OE-01) a 10:00/13:00 recovery matches a failed email whose id changed (corrected address) to a stand-in bucket (FN-443) and alerts instead of closing a target whose region still has unsent leads (FN-444). (OE-02) the 13:00 job alerts on Checkpoint 1 buckets with no 10:00 thread whose leads are unresolved again (FN-445). (OE-03/05/11, EI-13) a failed `Overnight_Log` append, any CH-level send failure, a failed `followup_sent_at` write and an empty leads tab now alert ops (EXC-145..148). (OE-04) the diagnostics match production scope and report Checkpoint 2 (FN-446). (OE-06) `Lead_Followups` column F is never written. (OE-07/08) `sendOneOvernightEmail_` and `backfillTodaysOvernightLogRecipientsNow` are marked deprecated, write nothing in TEST MODE, and the backfill uses the real subject (FN-441, FN-447). (OE-10) a morning failure reports only still-unresolved Checkpoint 1 leads. (OE-12) the loaders reuse the ensured `AllIssues_Log` sheet. (OE-13) the threaded reply's Subject is RFC 2047-encoded when non-ASCII (FN-442). (OE-14/15) stale comment and setup log text corrected. OE-09 (dead `trulyUnresolved` loops) was not changed. Regression tests added in `Tests_OvernightEmailer.gs`. **Not live until pasted.**

**2026-10-16** (`6ca53d2`; email E2E defects D4/O3, `docs/_planning/EMAIL_E2E_COVERAGE_2026-10-16.md`): the 10:00 plan records each bucket's subject (`combinedMorningSubjectGs_` over the same region display `sendCombinedMorningEmail_` uses), so a late bounce of a 10:00 email is attributed; the 13:00 row still stores the 10:00 subject (FN-443's stand-in match relies on it) and the sweep reads it as `Re: <subject>`. An UNCONFIRMED 10:00 email or 13:00 reply keeps its lead ids in the ledger. New fault matrix for both jobs in `Tests_EmailLifecycleMatrix.gs` M12/M13; it pins two OPEN defects: a same-day manual re-run of the 10:00 job re-sends an UNCONFIRMED/ATTEMPTING bucket (D5) and of the 13:00 job an ATTEMPTING reply (D6). **Not live until pasted.**

**2026-10-16** (`da197cd`, email E2E defects D5/D6, `docs/_planning/EMAIL_E2E_COVERAGE_2026-10-16.md`; live — deploy register: OvernightEmailer.gs confirmed at 4b83dae on 2026-10-19): a normal (non-recovery) 10:00 run reads today's `morning10` ledger rows once (`emailLedgerSentOrMaybeSentTodayGs_`, `GS-015` FN-487) and leaves out of `unionToSend` every bucket whose id is ATTEMPTING or UNCONFIRMED, and an ACCEPTED one unless it now carries a lead its sent email did not (so the documented later Section-2-only send still goes); a normal 13:00 run skips such a reply in Pass 1 (any of the three statuses), exactly like a set `followup_sent_at`, and writes the exclusions once the ledger is open. Each skip is logged and recorded in `Email_Ledger_Exclusions` (kind `region`, with the email id); the ledger row, `Overnight_Log` and the checkpoint columns are not touched. FAILED/PLANNED buckets are still sent by a re-run; recoveries are unchanged; TEST MODE or an unreadable ledger skips nothing. Tests: `Tests_EmailLifecycleMatrix.gs` M12a/M12d/M13d (flipped), M12f, M12g, M13f.

**2026-10-16** (consolidated 17:00 recipients, `GS-001`): the Futwork-only checks in `buildOvernightSectionOptsGs_`, `buildAllIssuesCheckpointSectionOptsGs_`, `buildOvernightFollowupSectionOptsGs_` and the 13:00 lead-region line now use `isMultiRegionKeyGs_`, so a consolidated AllIssues_Log row (region `Multi-region: <name>`) gives ONE 10:00 Checkpoint 1 email (Section 2 only; its stored To/Cc) and ONE 13:00 Checkpoint 2 reply in that thread, with region bands. (Superseded the same day for Section 1 - see the next entry.)

**2026-10-16** (consolidated 10:00/13:00, user request): `sendOvernightMorningEmails_` now builds Section 1 in two passes. Pass 1 resolves each real region's overnight buckets as before (`section1ByRegion`), but sets aside any bucket whose label is in `ALL_ISSUES_CONSOLIDATED_RECIPIENTS_` (`isAllIssuesConsolidatedRecipientGs_`, `GS-001`; never inside the Futwork email). Each such person then gets ONE Section 1 bucket under `consolidatedRegionKeyGs_(name)` - their overnight leads from every region, deduped, each keeping its real region (region bands) - with the recipient from `consolidatedAllIssuesRecGs_` (`GS-001`: To = the person, Cc = ONLY `allIssuesConsolidatedCcGs_()`; TEST MODE keeps `originalTo`). Pass 2 (the per-region union/plan/send loop, unchanged) sees the pseudo-region like any region, so it unions with that person's consolidated AllIssues_Log row: ONE combined 10:00 email (Section 1 first, then Checkpoint 1), ONE `Overnight_Log` row (region = the key; thread, To, Cc, subject), ONE `morning10` ledger id with its subject (D4), and the D5 / `alreadyLoggedRegionsToday` guards on that key. The 13:00 job needed no routing change: that one row gives ONE threaded reply (Section 1 follow-up, then Checkpoint 2) whose Lead_Followups push uses each lead's real region; its plain-text summary line now names the real regions instead of the key. Recovery: a consolidated target's ledger region is the key, so when `onlyRegions` holds a consolidated key every real region is re-resolved to rebuild Section 1 (only targeted ids are sent). The old "Overnight leads come in this morning's separate per-region emails" Section 1 text is removed. Same known limit as 17:00: a real region skipped by the same-day re-run guard contributes no leads to a not-yet-sent consolidated email. Tests: `Tests_EmailLifecycleFullCycle.gs` (consolidated block: 3-region 10:00 + 13:00, re-runs), `Tests_EmailLedger.gs` (consolidated 10:00 recovery + 13:00).

**2026-10-17** (Snehil Chhimwal consolidated, `GS-001`): the role shown in the 10:00 subject and plain body comes from `emailRoleLabelGs_` (AllIssuesEmailer.gs) in `combinedMorningSubjectGs_`, `sendCombinedMorningEmail_` and `sendOneOvernightEmail_`: '' for anyone in `ALL_ISSUES_CONSOLIDATED_RECIPIENTS_`, so e.g. "(Snehil Chhimwal) Pune, Thane ... Digest", never "- City Lead". The 13:00 reply reuses the stored subject. Ledger ids still use the stored role.

**2026-10-17** (CH-level no-role, `GS-004`): `notifyChLevelLeadsGs_`'s subject drops ` - <role>` when `chLevelReportRoleGs_` returns '' (a real recipient is in `CH_REPORT_NO_ROLE_EMAILS_`). Body unchanged (never carried the role); ledger keeps the role.

**2026-10-19** (user request, SLA rule changes - see `GS-012` 2026-10-19): `OvernightEmailer.gs`: the Checkpoint 1/2 section rows and the 13:00 Overnight follow-up rows show a stored issue label through `canonicalIssueLabelGs_` (`GS-012` FN-525), so a log row written before the rename shows "No follow up in last 4 hours" instead of "Follow-up Overdue". Matching is still by `issueKey` / the checkpoint state.

**2026-11-04** (`5ed90a7`, audit 2026-11-04 N-3): `buildAllIssuesCheckpointSectionOptsGs_` matches checkpoint results to snapshot entries by lead_id + RM (a stored result without an RM still matches by lead_id); the 13:00 job finds each Overnight_Log `issueLog` entry's row with `leadRowFinderGs_`, and new `issueLog` entries record the `RM`.

**2026-11-04** (`952e975`, audit 2026-11-04 Stage 4, D-1, no behaviour change): `sendOvernightMorningEmails_` builds its candidates with the shared `emailCandidateBaseGs_` / `dedupeEmailCandidatesGs_` / `groupEmailLeadsByRegionGs_` (`GS-004`); its separate Opportunity+ check was redundant (`isOpenLead_` already excludes Opportunity+).

**2026-11-05** (`d290405`, audit 2026-11-04 Stage 5, no behaviour change): the 13:00 job (`sendOvernightFollowupEmails_`) re-checks each logged lead with the shared `recheckLoggedLeadGs_` (`GS-012`), the same path the 17:00 checkpoints use, after finding its row with `leadRowFinderGs_`.

**2026-12-10** (cleanup plan M1): `sendOvernightMorningEmailsBody_` (the 10:00 job and its recovery run), `sendOvernightMorningEmails_` and `sendOvernightFollowupEmails_` (the 13:00 job and its recovery run) log `[timing]` laps through `timingLapGs_` (`GS-004`), and `waitForFollowupSuggestions_` logs each wait attempt. Log lines only; no change to what is sent, to whom, or when.

**2026-12-11** (backstop plan, part 1): `rehomeBackstopAllIssuesRowsGs_` runs at the start of the 10:00 job (not in a recovery run), before `loadYesterdaysAllIssuesBucketsGs_`. For each of yesterday's `AllIssues_Log` rows labelled `BACKSTOP_BUCKET_LABEL_` (`GS-004`) whose Checkpoint 1 is not done, the leads' RMs are resolved again with today's RM_Hierarchy; leads that now reach a manager move to a new `AllIssues_Log` row per recipient (bucket/role/to/cc as a 17:00 bucket, `sent_at` blank, `thread_id` `moved-from-backstop:<origin>:<to>` - idempotent), so both follow-ups send them to that manager. The backstop row keeps its still-unresolved leads, or, when all moved, keeps its snapshot and gets `checkpoint1_sent_at` stamped (no backstop follow-up, no morning-audit gap). Never moved into a consolidated, Futwork or other `Unmatched RMs` bucket, nor for a CH-level RM; fail-soft per row; TEST MODE writes nothing. Why: the 11 Dec 10:00 Bangalore digest still went to the backstop for a lead whose RM had been fixed after the 10 Dec 17:00 report.

**2026-12-11** (cleanup plan Phase 2, P5-P7, no change to what is sent): the combined 10:00 email reuses the Gmail thread id the ledger already fetched (one Gmail call per email, fetched again only if that failed); its ledger guard reuses the day column read at open. AllIssues_Log and Overnight_Log are read from the needed day on (`logTailFromDayGs_`, `GS-004`) in the 10:00 loaders (yesterday on), the backstop re-route, the 13:00 Checkpoint 2 loader (the day before yesterday on) and the 10:00 / 13:00 Overnight_Log reads (today). At 13:00 a sent or unconfirmed reply writes `followup_sent_at` and `followup_result` (columns I-J) in one write; a definite failure writes only the note, and a failed stamp still writes the note on its own.

**2026-12-11** (cleanup plan P1, owner-approved email change): the 10:00 job now pushes each issue lead it emailed into `Lead_Followups` right after the morning emails (`pushMorningLeadsToFollowupsGs_`: the RM's own row's collated comments, column F left blank for a human, existing rows kept; skipped in TEST MODE; fail-soft). The 13:00 job no longer waits for typed suggestions: it adds any missing leads (`pushUnresolvedToLeadFollowups_` with `onlyMissing`), reads the tab once (`waitForFollowupSuggestions_(…, 1)`) and always sends. After the replies, one ops email lists the leads that went out without a typed suggestion, grouped by region (`followupSuggestionsPendingLinesGs_`, sent with `sendOpsAlertNowGs_`; not in a recovery run, not for buckets that threw). Tests: `Tests_OvernightEmailer.gs` P1 block.

**2026-12-11** (cleanup plan Phase 4, U7, output byte-for-byte the same; `../changes/2026-12-11-phase4-merge-duplicates.md`): the CH-level note banner and both TEST MODE banners (10:00, 13:00) come from `GS-004` FN-546; `buildOvernightSectionEmptyStateOptsGs_` and `buildOvernightFollowupSectionEmptyStateOptsGs_` (FN-278) now return `buildAllIssuesCheckpointEmptyStateOptsGs_` with their own title (the same shape).

**2026-12-11** (cleanup plan Phase 5, owner-approved, no behaviour change; `../changes/2026-12-11-phase5-decisions.md`): Q3 - `sendOneOvernightEmail_` (FN-233), the pre-2026-09-23 standalone per-region 10:00 sender with no production caller, was retired. Its two Gmail-failure tests ("operation not allowed" and other errors, both pointing at Gmail Drafts) and the OE-07 TEST MODE test now run against `sendCombinedMorningEmail_` (FN-275) in `Tests_OvernightEmailer.gs`; its other test blocks were removed because combined-send twins already existed. Q2 - the finished one-off / diagnostic tools `backfillTodaysOvernightLogRecipientsNow` (FN-447), `downloadNoIssueLeadsNow` and `debugFollowupStatusNow` (FN-446) were removed with their tests. FN-233, FN-446 and FN-447 moved to `## Retired sub-table rows`; FN-236, FN-272, FN-279 and FN-441 and the Sheets-touched row no longer name them; comments that named them now say "the old standalone overnight sender" / "a since-retired backfill tool". Pre-removal code: git tag `backup/pre-phase5-2026-12-11`.

**2026-12-11** (cleanup plan Phase 6, owner-approved; `../changes/2026-12-11-phase6-bugs.md`): B1 - `pushUnresolvedToLeadFollowups_` (FN-235) keeps the existing `updated_at` (column G) of a `Lead_Followups` row that already holds a typed suggestion (column F not blank), so the 13:00 reply's "(typed Xh ago)" caption (FN-237) shows when the suggestion's row was last written rather than the time of the 10:00 push; a row with no suggestion is stamped with the push time as before. This changes the caption text only. B2 - new FN-556 `addMissingLeadFollowupsGs_`, the 13:00 "add only missing leads" step, called by `sendOvernightFollowupEmails_` (FN-232) in place of its inline call: TEST MODE now writes nothing to `Lead_Followups` (it logs instead), a failure is logged, never thrown, and it returns whether it wrote. Tests: `Tests_OvernightEmailer.gs` (B1, B2). Pre-change code: git tag `backup/pre-phase6-2026-12-11`.

**2026-12-11** (backstop plan, part 3; owner decisions the same day: a lead's manager is the one its 17:00 email went to, also at 10:00 and 13:00; the backstop is the one exception; no new warnings): `rehomeBackstopFollowupGs_` (FN-561) runs in the 13:00 job after Pass 1 and the Checkpoint-1-pending load, before the ledger plan (not in a recovery run). Backstop leads whose RM resolves by 13:00 leave the backstop reply and go to the real manager; a backstop left with nothing sends no reply (Checkpoint 2 recorded as empty). `sendCombinedFollowupEmail_` sends a bucket with no thread as one new email (no "Re:"), and writes no `Overnight_Log` cells for it (`writeFollowupResultGs_` skips a missing row). Known limit: such a new email that FAILS is alerted to ops (send by hand); `recoverFailedFollowupBucketsNow` cannot re-send it, as it has no `Overnight_Log` row. Change record `../changes/2026-12-11-backstop-1300-reroute.md`.

## Revalidation trigger

Any commit touching `OvernightEmailer.gs` or `Tests_OvernightEmailer.gs`;
either send hour changes (needs the setup re-run); **the Apps Script
project timezone changes** (needs the setup re-run — these triggers
inherit it); the `Lead_Followups` bridge contract changes (update
`LEAD_FOLLOWUPS_STALENESS.md`); `computeSlaFlags_` (`GS-012`) changes;
the Loan-region HIGH finding is addressed here.

## Handover relationship

`HANDOVER.md` §2 names the file ("10:00 IST daily region email … + 13:00
IST same-thread follow-up"); §4.3 covers the trigger setup; §8 has
email-timing incidents. Current as of 2026-09-09. A schedule/timezone or
bridge change must update `HANDOVER.md` §2/§4.3 and
`LEAD_FOLLOWUPS_STALENESS.md`, and run `OPS_CHECKLIST.md`'s email items.

## Lifecycle / retention

N/A — code. `Overnight_Log` retention: `TBD` (DOC-036).

## Next action

The no-`.inTimezone()` outlier (EXC-079) and the Loan-region HIGH
finding are known — tracked via the revalidation trigger, not this
record's to fix.

## Closure evidence

Record committed for DOC-029; `docs/INDEX.md` `GS-010` → `Closed +
Monitored`, `Last Verified` 2026-09-10, links + the two-trigger schedule
(and the timezone outlier) recorded; `CFG-051`..`053`, `EXC-079`..`083`.
No `docs/changes/` record (DOC-029).

**2026-12-30** (owner: only the current RM in the emails; `docs/changes/2026-12-30-current-rm-in-emails.md`): the 10:00 and 13:00 jobs read through `readEmailLeadsGs_`; a follow-up on a lead that moved is shown once, under the RM who has it now.
