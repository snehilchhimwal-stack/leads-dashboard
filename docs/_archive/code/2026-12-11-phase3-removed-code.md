# Cleanup Phase 3 - removed code (backup, 2026-12-11)

Every block of code that cleanup plan Phase 3 (D1-D8, docs/_planning/CODE_CLEANUP_PLAN_2026-12-10.md) removed or changed, copied
from the code as it was just before (git tag `backup/pre-phase3-2026-12-11`, which also matched the live Apps Script project
hash for hash that day). To restore any piece: `git show backup/pre-phase3-2026-12-11:<file>` and copy it back. A personal email
address and name in the removed EmailInfra.gs constants are redacted here; the tag has the originals.

## Where each piece came from and why it went

| Item | Code | Added | Last real caller | Removed because |
|---|---|---|---|---|
| D1 | `DAILY_CHECKLIST_STAGES_` (DailyChecklist.gs) | 2026-10-10 `f475d10` (daily checklist A-K) | none, ever | never read |
| D2 | `historyQuoteRequirementGs_`, `historyQuoteGs_` + JS twins `historyQuoteRequirement`, `historyQuote` | 2026-11-20 `97e6171` | the 13:00 follow-up advice (quoted comments / requirement) | 2026-11-23 `21166fc`: follow-up reads every comment but quotes none |
| D3 | `historyNoReachAdviceGs_` + JS twin `historyNoReachAdvice` | 2026-11-20 `a55f7c6` | the "not reached yet" advice line | 2026-11-25 `23d32c7`: advice rewritten action-first |
| D4 | `allIssuesRecoveryTargetsGs_`, `allIssuesLateCutoffPassedGs_` | 2026-10-09 `ec0948e` | the 17:00 recovery run | 2026-10-09 `654dd51`: one shared recovery engine for 10:00/13:00/17:00 |
| D4 | `chLevelReportRoleGs_` + `CH_REPORT_NO_ROLE_EMAILS_` / `CH_REPORT_NO_ROLE_NAMES_` | 2026-10-17 `ce5c203` | CH-level report subjects | 2026-11-23 `21166fc`: subjects show region, never a role |
| D4 | `cycleFreshnessLevelGs_` | 2026-10-09 `bc39815` | the cycle report | 2026-10-09 `ea5fdc5`: shared `leadsFreshnessLevelGs_` |
| D4 | `emailLedgerSkipGs_` | 2026-10-09 `eaffb47` | tests only, never production | - |
| D4 | `businessMinutesBetweenGs_` | 2026-08-19 `d1961b8` | the first-contact business-minutes SLA rule | 2026-10-19 `4b83dae`: SLA rule rewrite |
| D4 | `countTodayCommentEntries_` | 2026-08-19 `d1961b8` | the old per-RM "calls today" count | 2026-11-02 `d01ff12`: 5 in 24 h / 10 after, per customer |
| D4 | `_latestContentHashByKeyGs_` | 2026-09-11 `641398e` | the Movement_Log capture dedup | 2026-10-15 `2146e13`: `_latestContentHashFromRowsGs_` from rows already read |
| D5 | `computeRmPerformanceGs_` | 2026-09-04 `acfc1f4` | `reportRmPerformanceNow` | 2026-11-16 `abb3a87`: Pre Sales ranked separately (cohorts version) |
| D6 | the weekly checklist's "too early to judge" bucket (`neverObserved`, `FEATURE_USAGE_TRACKING_STARTED_GS_`) | 2026-10-03 | the Monday ops email, first 30 days | switched itself off for good on 2026-11-02 |
| D7 | the `'continueCommentHistoryLog'` trigger-name check in `continueSnapshotLeftovers` | 2026-12-09 `d07dd3d` | clean-up of the first catch-up version's trigger | renamed the same day (`a84ebee`); checked live 2026-12-11: no such trigger or function |
| D7 | (moved, not removed) `COMMENT_HISTORY_SNAPSHOT_HARD_STOP_S_`, `COMMENT_HISTORY_FOLLOWUP_BUDGET_S_` | 2026-12-09 | still used | moved from InteractionHistoryLogger.gs to MovementTracker.gs, the only file that reads them |
| D8 | `TestSL_headings_` (Tests_StaleLeads.gs) | 2026-10-10 `59db11b` | none | test helper no test calls |

## The removed and changed lines, file by file

Lines starting `-` were removed, `+` were added in their place (from `git diff -U2 backup/pre-phase3-2026-12-11 -- <file>`).

### `DailyChecklist.gs`

```diff
@@ -25,5 +25,4 @@ const DAILY_CHECKLIST_SHEET_ = 'Daily_Checklist';
 const DAILY_CHECKLIST_HEADERS_ = ['report_day', 'stage', 'check', 'flag', 'evidence', 'evaluated_at'];
 const DAILY_CHECKLIST_TEXT_COLUMNS_ = [1]; // report_day kept as plain text
-const DAILY_CHECKLIST_STAGES_ = 11; // A..K
 const DAILY_CHECKLIST_FLAG_RANK_ = { RED: 3, AMBER: 2, GREEN: 1, GREY: 0 };
 
```

### `FollowupEngine.gs`

```diff
@@ -78,10 +78,4 @@ function latestCommentTimestamp_(internalComments, stageComments) {
 }
 
-function countTodayCommentEntries_(internalComments, stageComments, now) {
-  const todayKey = istDayKeyGs_(now);
-  return parseDatedCommentEntries_(internalComments, stageComments)
-    .filter(function (d) { return istDayKeyGs_(d) === todayKey; }).length;
-}
-
 // ---------------------------------------------------------------------
 // Keyword-based outcome inference.
@@ -821,17 +815,4 @@ function historyShortDateGs_(ts) {
   return m ? (Number(m[3]) + ' ' + HISTORY_MONTHS_GS_[Number(m[2]) - 1]) : '';
 }
-// Quote ~120 chars of a long comment centred on its requirement words (BHK / budget), so a long note does not
-// get cut before the part that matters.
-function historyQuoteRequirementGs_(text) {
-  const t = String(text || '').replace(/\s+/g, ' ').trim();
-  const m = t.match(/\d\s*bhk\b|\b\d+(\.\d+)?\s*(cr|crore|crores|lac|lacs|lakh|lakhs|l)\b/i);
-  if (t.length <= 120 || !m) return historyQuoteGs_(t);
-  const start = Math.max(0, Math.min(m.index - 50, t.length - 117));
-  return (start > 0 ? '...' : '') + t.slice(start, start + 114).trim() + '...';
-}
-function historyQuoteGs_(text) {
-  const t = String(text || '').replace(/\s+/g, ' ').trim();
-  return t.length > 120 ? t.slice(0, 117) + '...' : t;
-}
 // Every dated entry with text, oldest first. Status comments as they are; stage entries only when a note was typed with
 // the stage change ("Stage / note"), and then only the note.
@@ -888,11 +869,4 @@ function historyWhatsAppSentGs_(e) {
     /\b(text|texted|sent|send|msg|msgd|message|messaged|drop|dropped|ping|pinged|shared)\b/.test(t);
 }
-// The not-reached advice for an outcome, minus any "send a WhatsApp" step when one already went out with no reply.
-function historyNoReachAdviceGs_(outcome, whatsAppAlreadySent) {
-  let advice = FOLLOWUP_SUGGESTIONS_GS_[outcome] || 'Retry at a different time of day.';
-  if (!whatsAppAlreadySent) return advice;
-  advice = advice.replace(/;\s*consider a WhatsApp follow-up\.?\s*$/i, '.');
-  return /whatsapp/i.test(advice) ? 'Retry at a different time of day.' : advice;
-}
 // dials / connectedCalls (optional, 2026-11-20): the lead's call_attempts and call_count columns - every CRM click-to-call
 // and phone dial, logged with a status or not. Used only while the customer has never been reached: the logged statuses
```

### `js/core-outcome-engine.js`

```diff
@@ -928,17 +928,4 @@ function historyShortDate(ts){
   return m ? (Number(m[3]) + ' ' + HISTORY_MONTHS[Number(m[2]) - 1]) : '';
 }
-// Quote ~120 chars of a long comment centred on its requirement words (BHK / budget), so a long note does not
-// get cut before the part that matters.
-function historyQuoteRequirement(text) {
-  const t = String(text || '').replace(/\s+/g, ' ').trim();
-  const m = t.match(/\d\s*bhk\b|\b\d+(\.\d+)?\s*(cr|crore|crores|lac|lacs|lakh|lakhs|l)\b/i);
-  if (t.length <= 120 || !m) return historyQuote(t);
-  const start = Math.max(0, Math.min(m.index - 50, t.length - 117));
-  return (start > 0 ? '...' : '') + t.slice(start, start + 114).trim() + '...';
-}
-function historyQuote(text){
-  const t = String(text || '').replace(/\s+/g, ' ').trim();
-  return t.length > 120 ? t.slice(0, 117) + '...' : t;
-}
 function historyEntries(internalComments, stageComments){
   const out = [];
@@ -992,11 +979,4 @@ function historyWhatsAppSent(e) {
     /\b(text|texted|sent|send|msg|msgd|message|messaged|drop|dropped|ping|pinged|shared)\b/.test(t);
 }
-// The not-reached advice for an outcome, minus any "send a WhatsApp" step when one already went out with no reply.
-function historyNoReachAdvice(outcome, whatsAppAlreadySent) {
-  let advice = FOLLOWUP_SUGGESTIONS[outcome] || 'Retry at a different time of day.';
-  if (!whatsAppAlreadySent) return advice;
-  advice = advice.replace(/;\s*consider a WhatsApp follow-up\.?\s*$/i, '.');
-  return /whatsapp/i.test(advice) ? 'Retry at a different time of day.' : advice;
-}
 // dials / connectedCalls: twin of FollowupEngine.gs historyDecideGs_'s optional call_attempts / call_count.
 // talkSeconds / createdAt: twin of historyDecideGs_'s optional duration / lead_created_at.
```

### `AllIssuesEmailer.gs`

```diff
@@ -933,13 +933,4 @@ function sendAllIssuesEmailsNow() { sendAllIssuesEmails(); }
 const EMAIL_RECOVERY_JOB_ = 'recoverAllIssuesBuckets';
 
-// Today's recoverable 17:00 buckets from the ledger: [{ emailId, region, bucket, status }] (the shared reader is EmailLedger.gs's).
-function allIssuesRecoveryTargetsGs_(ss, now) {
-  return emailLedgerRecoveryTargetsGs_(ss, now, EMAIL_LEDGER_JOB_ALL_ISSUES_);
-}
-
-function allIssuesLateCutoffPassedGs_(now) {
-  return emailLateCutoffPassedGs_(now, ALL_ISSUES_LATE_CUTOFF_HOUR_, ALL_ISSUES_LATE_CUTOFF_MINUTE_);
-}
-
 // opts.now (tests), opts.force (past the cutoff on purpose). Returns { targets, cutoff, ran }.
 function recoverFailedAllIssuesBuckets_(opts) {
```

### `EmailInfra.gs`

```diff
@@ -333,21 +333,4 @@ function chLevelReportRealToGs_() {
 }
 
-// 2026-10-17: the CH-level reports (10:00 notifyChLevelLeadsGs_, 17:00 notifyChLevelIssuesGs_) show NO role label (e.g.
-// "City Lead") when they go to one of these addresses - matched case-insensitively against the REAL recipients (in TEST MODE,
-// the address the report would have gone to before the override). Display only: the ledger id/primaryRole keep the role.
-// N-6 (audit 2026-11-04): every CH-level report also goes to the ops address (chLevelReportRealToGs_), and the ops person is the
-// no-role name below, so in practice NO CH-level report carries a role label. That matches the request (no role on email to him);
-// a report that did not include him would keep its role. `let`: test override (Tests_Mocks.gs empties it; tests set their own).
-let CH_REPORT_NO_ROLE_EMAILS_ = ['<redacted email>'];
-// 2026-10-19: also by NAME - the address is looked up in the private employee table (corporate addresses never live in this public
-// file), because his CH-level reports actually go to his work address. Same test-override convention as the list above.
-let CH_REPORT_NO_ROLE_NAMES_ = ['<redacted name>'];
-function chLevelReportRoleGs_(role) {
-  const byName = (CH_REPORT_NO_ROLE_NAMES_ || []).map(function (n) { try { return resolvedEmailForNameGs_(n) || ''; } catch (e) { return ''; } });
-  const no = (CH_REPORT_NO_ROLE_EMAILS_ || []).concat(byName).map(function (a) { return String(a || '').trim().toLowerCase(); }).filter(String);
-  const to = String(chLevelReportRealToGs_() || '').split(/[,;]/).map(function (a) { return a.replace(/.*</, '').replace(/>.*/, '').trim().toLowerCase(); });
-  return to.some(function (a) { return a && no.indexOf(a) !== -1; }) ? '' : String(role || '');
-}
-
 // CH-level reports once per day (email audit P10 / F11). A CH-level report (a CH personally holding leads, or an RM whose chain
 // resolves up to a CH) is sent to OPS + the CH-level address, but it was never LOGGED: the region guards of the 10:00 and 17:00
```

### `CycleReport.gs`

```diff
@@ -273,7 +273,4 @@ function cycleReportRenderGs_(data, now) {
 }
 
-// GREEN / AMBER / RED from the age (hours) of the newest lead assignment (decision D4); the rules live in EmailInfra.gs so every emailer shares them.
-function cycleFreshnessLevelGs_(ageHours) { return leadsFreshnessLevelGs_(ageHours); }
-
 // How fresh the Leads tab looks now: { level: GREEN|AMBER|RED|UNKNOWN, ageHours, newest, text }. UNKNOWN (never a guess) when the tab cannot be read.
 // P3 (2026-12-11): leadsTab, when given, is the leads tab already read by this run (the re-route review) and is reused. Otherwise only the header row and the
```

### `EmailLedger.gs`

```diff
@@ -549,11 +549,4 @@ function emailLedgerFailIfOpenGs_(h, emailId, reason) {
 }
 
-// A planned email that was deliberately not sent (nothing to say). Plans it first if the caller had not.
-function emailLedgerSkipGs_(h, meta, reason) {
-  if (!emailLedgerLiveGs_(h)) return;
-  if (!h.rowById[meta.emailId]) emailLedgerPlanGs_(h, [meta]);
-  emailLedgerResultGs_(h, meta.emailId, { status: EMAIL_LEDGER_STATUS_.SKIPPED, reason: reason, leadIds: [] });
-}
-
 // Runs `sendFn` (which sends ONE email and returns what the send returned) through the ledger: plan (if not yet planned), attempt,
 // then the outcome. The error, if any, is re-thrown unchanged so the caller's own handling is untouched. meta = { emailId, job,
```

### `Core.gs`

```diff
@@ -239,34 +239,4 @@ function parseIstDayKeyOrDateGs_(cell) {
 }
 
-// Same day-by-day working-hours walk as dashboard.html's
-// businessMinutesBetween — day boundaries come from Apps Script's own
-// timezone-aware formatting instead of hand-rolled IST math, which makes
-// this simpler than the browser version, not harder. WORK_START_HOUR_/
-// WORK_END_HOUR_ live in SlaEngine.gs (they're SLA-rule config, read here
-// only because this function needs them).
-function businessMinutesBetweenGs_(start, end) {
-  if (!start || !end || end <= start) return 0;
-  let totalMs = 0;
-  let cursor = new Date(start.getTime());
-
-  // The `guard` cap and the forward-only cursor below were added 2026-10-14: this loop ends only because each pass moves the cursor to the
-  // NEXT IST midnight. If a day key were ever wrong at a day boundary (a formatter bug) the cursor would stay put and this would never
-  // return - a hang, not a failure, in the snapshot and in every email job. 4,000 passes is eleven years of days.
-  for (let guard = 0; cursor < end && guard < 4000; guard++) {
-    const dayKey = istDayKeyGs_(cursor);
-    const dayOpen = new Date(dayKey + 'T' + pad2Gs_(WORK_START_HOUR_) + ':00:00+05:30');
-    const dayClose = new Date(dayKey + 'T' + pad2Gs_(WORK_END_HOUR_) + ':00:00+05:30');
-    const midnight = new Date(dayKey + 'T00:00:00+05:30');
-
-    const segStart = cursor > dayOpen ? cursor : dayOpen;
-    const segEnd = end < dayClose ? end : dayClose;
-    if (segEnd > segStart) totalMs += (segEnd.getTime() - segStart.getTime());
-
-    const nextMidnight = new Date(midnight.getTime() + 24 * 60 * 60 * 1000); // next IST day's midnight — IST has no DST, so a fixed 24h jump is always correct
-    cursor = nextMidnight > cursor ? nextMidnight : new Date(cursor.getTime() + 24 * 60 * 60 * 1000); // forward-only, whatever the day key said
-  }
-  return totalMs / 60000;
-}
-
 function esc_(s) {
   return String(s == null ? '' : s)
@@ -274,9 +244,4 @@ function esc_(s) {
 }
 
-// Single shared parent every archived table's own subfolder lives under —
-// one place in Drive, not tables scattered as separate top-level folders.
-// Lives in whichever Google account owns the nightly trigger (whoever last
-// ran setupMovementTracking()/setupDailyRmIssueLog()), since DriveApp calls
-// from a time-driven trigger execute as that trigger's owner.
 // 'yyyy-MM-dd' (IST) for a date cell - a real Date, or a string that starts with that shape - or '' when it cannot be read. Moved here from
 // DailyRmIssueLog.gs when the Daily_RM_Issues census was retired (2026-12-11); the Unmatched_Comments logger and retireDailyRmIssuesTabNow use it.
@@ -287,4 +252,9 @@ function dailyRmIssueDateKeyGs_(cell) {
 }
 
+// Single shared parent every archived table's own subfolder lives under —
+// one place in Drive, not tables scattered as separate top-level folders.
+// Lives in whichever Google account owns the nightly trigger (whoever last
+// ran setupMovementTracking()/setupDailyRmIssueLog()), since DriveApp calls
+// from a time-driven trigger execute as that trigger's owner.
 const ARCHIVE_ROOT_FOLDER_ = 'Leads Dashboard Archive';
 // One manifest file in ARCHIVE_ROOT_FOLDER_ itself (not per-subfolder) — a
```

### `MovementTracker.gs`

```diff
@@ -525,39 +525,5 @@ function _lastMovementLogSnapshotByKeyGs_(ss, cutoffMs) {
 }
 
-// Content-hash dedup (Phase 6) — one extra, dedicated read of
-// Movement_Log's key/timestamp/content_hash columns only (not the full
-// row width _readMovementLogHistoryRowsGs_ reads), collapsed to each
-// lead's MOST RECENT hash regardless of retention cutoff — unlike
-// _collapseLatestByKeyGs_ above, dedup must compare against whatever the
-// latest row actually is, not "latest before some boundary". A sheet
-// with no content_hash column yet (not upgraded, or genuinely empty)
-// returns {} — every lead in that case falls through to "no prior hash",
-// so the fresh capture always writes, which is the safe direction to
-// fail in (an extra row, never a wrongly-skipped one).
-function _latestContentHashByKeyGs_(ss) {
-  const map = {};
-  const sheet = ss.getSheetByName(MOVEMENT_LOG_SHEET);
-  if (!sheet) return map;
-  // Only the four columns the lookup needs (email audit F23) - the comment above has always said "key/timestamp/content_hash
-  // columns only", but the code read every column of every row.
-  const data = _readMovementLogColumnsGs_(sheet, ['snapshot_at', 'lead_id', 'RM', CONTENT_HASH_COLUMN_]);
-  if (!data.rowCount || data.idx.snapshot_at === -1 || data.idx[CONTENT_HASH_COLUMN_] === -1) return map; // not upgraded yet
-
-  for (let i = 0; i < data.rowCount; i++) {
-    const ts = data.cols.snapshot_at[i][0];
-    if (!(ts instanceof Date)) continue;
-    const hash = String(data.cols[CONTENT_HASH_COLUMN_][i][0] || '').trim();
-    if (!hash) continue; // a pre-upgrade row has no hash to compare against
-    const key = _dedupKeyGs_(data.idx.lead_id === -1 ? '' : data.cols.lead_id[i][0], data.idx.RM === -1 ? '' : data.cols.RM[i][0]);
-    const cur = map[key];
-    if (!cur || ts.getTime() > cur.atMs) map[key] = { atMs: ts.getTime(), hash: hash };
-  }
-
-  const out = {};
-  Object.keys(map).forEach(function (k) { out[k] = map[k].hash; });
-  return out;
-}
-
-// The same { dedupKey: latest hash } map as _latestContentHashByKeyGs_, from rows _readMovementLogRowsGs_ already read (MT-04,
+// The { dedupKey: latest hash } map (the separate-read _latestContentHashByKeyGs_ was removed 2026-12-11), from rows _readMovementLogRowsGs_ already read (MT-04,
 // 2026-10-13) - so snapshotOpenLeads_ reads Movement_Log once for both the dedup and the SLA baseline. Same rules: rows with
 // no hash are skipped and the first of two equal timestamps wins (_collapseLatestChangeGs_ uses a strict >, like the reader).
@@ -2011,4 +1977,8 @@ const SNAPSHOT_CATCHUP_PROPERTY_ = 'SNAPSHOT_LEFTOVERS'; // { since, attempts, p
 // The order the catch-up runs them in: maintenance first (it keeps the workbook under its cell limit), then the comment steps.
 const SNAPSHOT_CATCHUP_PHASES_ = SNAPSHOT_MAINTENANCE_PHASES_.concat(['Unmatched_Comments_Log scan', 'Comment_History log']);
+// The Comment_History log's time limits (moved here from InteractionHistoryLogger.gs on 2026-12-11: only this file reads them).
+// Both are 1500 s on purpose but mean different things: the first counts from the SNAPSHOT's start, the second from the catch-up's.
+const COMMENT_HISTORY_SNAPSHOT_HARD_STOP_S_ = 1500;      // seconds after the SNAPSHOT started - leaves ~5 min before the 30-min kill
+const COMMENT_HISTORY_FOLLOWUP_BUDGET_S_ = 1500;         // the catch-up run's limit for this step, from the catch-up's own start
 
 function readSnapshotLeftoversGs_() {
@@ -2074,5 +2044,5 @@ function continueSnapshotLeftovers(opts) {
     ScriptApp.getProjectTriggers().forEach(function (t) {
       const fn = t.getHandlerFunction();
-      if (fn === SNAPSHOT_CATCHUP_FN_ || fn === 'continueCommentHistoryLog') ScriptApp.deleteTrigger(t); // the second: the 9 Dec first version's name
+      if (fn === SNAPSHOT_CATCHUP_FN_) ScriptApp.deleteTrigger(t);
     });
   } catch (e) { Logger.log('[catch-up] could not remove its own trigger (' + e + ').'); }
```

### `InteractionHistoryLogger.gs`

```diff
@@ -290,7 +290,6 @@ function commentBeyondRetentionGs_(ts, now, retentionDays) {
 // "Catch-up run", continueSnapshotLeftovers). Nothing is lost either way: a comment not yet in the tab is simply found again by the
 // next scan (the de-dup reads the tab). Only one log may run at a time (COMMENT_HISTORY_LOG_RUNNING_PROP_), so a catch-up and a
-// snapshot never append the same comment twice.
-const COMMENT_HISTORY_SNAPSHOT_HARD_STOP_S_ = 1500;      // seconds after the SNAPSHOT started - leaves ~5 min before the 30-min kill
-const COMMENT_HISTORY_FOLLOWUP_BUDGET_S_ = 1500;         // the catch-up run's limit for this step, from the catch-up's own start
+// snapshot never append the same comment twice. Its two time limits (COMMENT_HISTORY_SNAPSHOT_HARD_STOP_S_ and
+// COMMENT_HISTORY_FOLLOWUP_BUDGET_S_) live in MovementTracker.gs, next to the snapshot and catch-up code that reads them.
 const COMMENT_HISTORY_DEADLINE_CHECK_EVERY_ = 200;       // leads between clock checks
 const COMMENT_HISTORY_WRITE_CHUNK_ = 250;                // rows per append (the clock is checked between chunks)
```

### `DailyRmIssueLog.gs`

```diff
@@ -669,11 +669,4 @@ function classifyRmPerformanceGs_(byGroup) {
 }
 
-// Top-level orchestration.
-function computeRmPerformanceGs_(ss) {
-  const observations = reconstructRmPerformanceObservationsGs_(ss);
-  const byGroup = aggregateRmPerformanceGs_(observations);
-  return classifyRmPerformanceGs_(byGroup);
-}
-
 // 2026-11-16 (user): Pre Sales RMs qualify leads and hand them on, so the call/follow-up rules hit them structurally (90-99% rates)
 // and they topped the sales ranking. They are now ranked SEPARATELY, each cohort against its own peer average. Pre Sales = an
```

### `OpsChecklistRunner.gs`

```diff
@@ -32,15 +32,4 @@
  * reminder to run both by hand.
  *
- * ROLLOUT NOTE (Part 4) — right after Feature_Usage first starts
- * accumulating rows, every tracked tab reads as "never recorded as used
- * yet," not "stale." That's expected, not a bug: there's no 30 days of
- * history to judge yet. checkStaleComponents_ only promotes a
- * never-observed tab into a real flagged issue once
- * FEATURE_USAGE_TRACKING_STARTED_GS_ itself is more than
- * STALE_COMPONENT_DAYS_GS_ days in the past — see that function's own
- * comment for why. A future reader who sees "9 tab(s) never used" in the
- * first weekly email after shipping this should NOT read that as the
- * checker being broken.
- *
  * ============================== SETUP (one-time) ==============================
  *   1. Same Apps Script project as every other file this project needs —
@@ -72,11 +61,4 @@ const TRACKED_COMPONENT_IDS_GS_ = [
 const STALE_COMPONENT_DAYS_GS_ = 30;
 
-// The date Feature_Usage started accumulating real rows (SHEET-018's own
-// "Version / change reference" date). Used ONLY to decide whether a
-// component with NO row at all is "too early to judge" or "has had a full
-// 30-day window with zero recorded use" — see checkStaleComponents_ below.
-// Months are 0-indexed in the JS Date constructor: 9 = October.
-const FEATURE_USAGE_TRACKING_STARTED_GS_ = new Date(2026, 9, 3);
-
 // Parses a cell written by js/sheets-writeback.js's istDateTimeValue — a
 // literal 'YYYY-MM-DD HH:mm:ss' string, written RAW over the Sheets REST
@@ -96,18 +78,11 @@ function parseFeatureUsageTimestampGs_(cell) {
 
 // Pure(ish) — reads Feature_Usage, writes nothing. Buckets every tracked
-// component into stale (>= STALE_COMPONENT_DAYS_GS_ days since last
-// recorded use, OR never recorded at all once tracking itself has run
-// that long) / neverObserved (no row yet, but tracking hasn't had a full
-// window to judge that absence) / recent. neverObserved and "stale because
-// never used" are kept visually distinct in the email (see
-// buildWeeklyOpsChecklistSummary_'s call site) — "too early to tell" and
-// "had 30 days to show up and didn't" are different findings, and
-// collapsing them would either spam the very first weekly email after
-// rollout or permanently hide a genuinely-unused tab behind "still early."
+// component into stale (more than STALE_COMPONENT_DAYS_GS_ days since its
+// last recorded use, or never recorded at all: neverUsed) / recent.
+// 2026-12-11 (cleanup plan D6): the "too early to judge" bucket
+// (neverObserved) is gone - it applied only in Feature_Usage's first 30
+// days (3 Oct - 2 Nov 2026) and has been empty ever since.
 function checkStaleComponents_(ss, now) {
   const nowMs = (now || new Date()).getTime();
-  const trackingAgeDays = (nowMs - FEATURE_USAGE_TRACKING_STARTED_GS_.getTime()) / 86400000;
-  const neverObservedIsStale = trackingAgeDays > STALE_COMPONENT_DAYS_GS_;
-
   const sheet = ss.getSheetByName(FEATURE_USAGE_SHEET_GS_);
   const lastRow = sheet ? sheet.getLastRow() : 0;
@@ -116,6 +91,5 @@ function checkStaleComponents_(ss, now) {
     return {
       status: sheet ? 'empty' : 'missing',
-      stale: neverObservedIsStale ? never.map(function (id) { return { id: id, neverUsed: true }; }) : [],
-      neverObserved: neverObservedIsStale ? [] : never,
+      stale: never.map(function (id) { return { id: id, neverUsed: true }; }),
       recent: [],
     };
@@ -134,10 +108,9 @@ function checkStaleComponents_(ss, now) {
   });
 
-  const neverObserved = [], stale = [], recent = [];
+  const stale = [], recent = [];
   TRACKED_COMPONENT_IDS_GS_.forEach(function (id) {
     const row = byComponent[id];
     if (!row || !row.lastUsedAt) {
-      if (neverObservedIsStale) stale.push({ id: id, neverUsed: true });
-      else neverObserved.push(id);
+      stale.push({ id: id, neverUsed: true });
       return;
     }
@@ -150,5 +123,5 @@ function checkStaleComponents_(ss, now) {
   });
 
-  return { status: 'ok', neverObserved: neverObserved, stale: stale, recent: recent };
+  return { status: 'ok', stale: stale, recent: recent };
 }
 
@@ -245,6 +218,5 @@ function buildWeeklyOpsChecklistSummary_(ss, now) {
   try {
     // Stale-component check (Part 4, 2026-10-03) — see checkStaleComponents_'s
-    // own header for the neverObserved vs. stale distinction and the
-    // rollout-grace reasoning.
+    // own header.
     const componentUsage = checkStaleComponents_(ss, now);
     if (componentUsage.status === 'missing') {
@@ -258,8 +230,5 @@ function buildWeeklyOpsChecklistSummary_(ss, now) {
         });
       }
-      if (componentUsage.neverObserved.length) {
-        lines.push(componentUsage.neverObserved.length + ' dashboard tab(s) never recorded as used yet: ' + componentUsage.neverObserved.join(', ') + ' — expected for a while right after Feature_Usage tracking started; worth a look if it persists past ' + STALE_COMPONENT_DAYS_GS_ + ' days.');
-      }
-      if (!componentUsage.stale.length && !componentUsage.neverObserved.length) {
+      if (!componentUsage.stale.length) {
         lines.push('Feature usage: all ' + TRACKED_COMPONENT_IDS_GS_.length + ' tracked tab(s) used within the last ' + STALE_COMPONENT_DAYS_GS_ + ' days.');
       }
```

### `Tests_StaleLeads.gs`

```diff
@@ -53,5 +53,4 @@ function TestSL_world_(extra) {
 }
 
-function TestSL_headings_(sections) { return sections.map(function (s) { return s.heading; }); }
 function TestSL_ids_(sections) { return [].concat.apply([], sections.filter(function (s) { return s.columns && s.columns[0] === 'Lead ID'; }).map(function (s) { return s.rows.map(function (r) { return r[0]; }); })); }
 
```

### `test/check-followup-single-path.py`

```diff
@@ -26,12 +26,11 @@ ROOT = Path(__file__).resolve().parent.parent
 # Functions allowed to turn an outcome into follow-up text.
 TEXT_BUILDERS = {
-    "FollowupEngine.gs": {"historyDecideGs_", "legacySingleCommentFollowUpGs_", "historyNoReachAdviceGs_"},
-    "js/core-outcome-engine.js": {"historyDecide", "legacySingleCommentFollowUp", "historyNoReachAdvice"},
+    "FollowupEngine.gs": {"historyDecideGs_", "legacySingleCommentFollowUpGs_"},
+    "js/core-outcome-engine.js": {"historyDecide", "legacySingleCommentFollowUp"},
 }
 # Helpers in TEXT_BUILDERS that are only parts of the history decider: each may be called ONLY from there.
-DECIDER_ONLY_HELPERS = {
-    "FollowupEngine.gs": ("historyNoReachAdviceGs_", "historyDecideGs_"),
-    "js/core-outcome-engine.js": ("historyNoReachAdvice", "historyDecide"),
-}
+# Empty since 2026-12-11: its one entry (historyNoReachAdvice / historyNoReachAdviceGs_) was deleted as dead code (cleanup plan
+# D3 - no caller since 2026-11-25). Add a ("file", ("helper", "owner")) entry here if a new decider-only helper appears.
+DECIDER_ONLY_HELPERS = {}
 TEXT_PATTERNS = [r"FOLLOWUP_SUGGESTIONS(?:_GS_)?\[", r"\bunmatchedFollowUp(?:Gs_)?\("]
 
```

## Tests changed with it

Tests that called the removed wrappers now call the real functions (`emailLedgerRecoveryTargetsGs_`, `emailLateCutoffPassedGs_`,
`leadsFreshnessLevelGs_`, `parseDatedCommentEntries_`, `_latestContentHashFromRowsGs_`, the three RM-performance stages).
Tests of `businessMinutesBetweenGs_`, the per-recipient role switch, and the rollout grace were dropped with the code.
See `git diff backup/pre-phase3-2026-12-11 -- 'Tests_*.gs'` for the exact test changes.
