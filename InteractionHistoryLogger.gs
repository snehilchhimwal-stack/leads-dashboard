/**
 * Interaction History Logger — records every open lead's genuinely NEW
 * owner-logged comment (any outcome, not just unmatched ones) into a
 * "Comment_History" sheet tab, going forward from whenever this is synced
 * live. This is the forward-looking capture decision from the To-Do
 * board's "No real interaction-history data exists anywhere" task
 * (2026-09-05): neither the 2-year historical CSV, a comments re-export,
 * nor Movement_Log's own 7-day window can retroactively reconstruct a
 * real interaction timeline — this can only start collecting one from
 * here on.
 *
 * WHY NOT JUST EXTEND MOVEMENT_LOG_RETENTION_DAYS INSTEAD: real measured
 * scale (2026-09-05) is 232,607 Movement_Log rows at the CURRENT 7-day
 * retention (~33,229 rows/day) — because snapshotOpenLeads_ writes a full
 * 24-column row for EVERY open lead on EVERY capture (4x/day),
 * unconditionally, whether or not anything actually changed. Extending
 * retention to even 14 days projects to ~465,000 rows = ~11.16 million
 * cells for Movement_Log ALONE, already past the workbook's hard
 * 10,000,000-cell ceiling before counting any other tab — a ceiling this
 * project has already hit for real once (see pruneMovementLog_'s own
 * comment on the one-time manual recovery that needed). A log that only
 * writes on an ACTUAL comment change scales with real interaction volume
 * instead of clock-ticks x open-lead-count, and stays a small fraction of
 * Movement_Log's write volume.
 *
 * WHY THIS PIGGYBACKS ON snapshotOpenLeads_ (MovementTracker.gs) RATHER
 * THAN ITS OWN TRIGGER — same reasoning as UnmatchedCommentLogger.gs's own
 * header: the natural cadence is "whenever the leads tab has actually
 * refreshed", and the existing 4x/day snapshot trigger is the closest
 * available proxy, already reading the whole tab for Movement_Log capture
 * (so reusing that read costs nothing extra). Wrapped in its own
 * try/catch at the call site, so a problem here can never block the core
 * Movement_Log capture.
 *
 * VOLUME CONTROL: same proven de-dup approach as
 * UnmatchedCommentLogger.gs's scanUnmatchedCommentsGs_ (lead_id + the
 * comment's own timestamp, falling back to the raw comment text when
 * there's no timestamp) — a lead's comment only produces a new row once,
 * the first run that sees it. Built the de-dup read-back to reformat a
 * Date-typed comment_at cell back to the exact string the write side
 * uses BEFORE building the key, from day one — see
 * UnmatchedCommentLogger.gs's own 2026-09-03 incident writeup for exactly
 * why this matters: Sheets silently converts a "yyyy-MM-dd HH:mm"-shaped
 * string into a date-typed cell, so getValues() hands back a JS Date, not
 * the original string, and a naive comparison would silently defeat
 * de-dup and re-log every open lead's comment on every single run.
 *
 * DELIBERATELY NOT filtered to a specific outcome (unlike
 * UnmatchedCommentLogger.gs's "Update"-only filter) — this log's whole
 * purpose is real interaction CADENCE, so every genuinely new
 * owner-logged comment counts, regardless of what it classifies as.
 *
 * PRUNING (added 2026-09-29): this file shipped 2026-09-05 with NO
 * automatic pruning, on the stated assumption that write volume here —
 * bounded by how often RMs actually log a NEW comment, not by a fixed
 * clock cadence — would grow an order of magnitude slower than
 * Movement_Log's. That assumption held on RATE but not on absolute scale:
 * by 2026-09-28 this tab alone was 1,048,164 cells (~10.5% of the whole
 * workbook's 10,000,000-cell ceiling), found by the cell-budget
 * diagnostic (Core.gs). Snehil confirmed pruning should apply (30-day
 * retention) — see pruneCommentHistory_ below, which follows
 * pruneMovementLog_'s own precedent (MovementTracker.gs) exactly as this
 * comment originally anticipated. This does NOT reverse the tab's
 * forward-capture PURPOSE (still every genuinely new comment, still no
 * outcome filter) — only how long a row stays in the live sheet before
 * being archived to Drive (never hard-deleted) and removed from it.
 *
 * Depends on Core.gs (getVal_, isOpenLead_, istDayKeyGs_),
 * FollowupEngine.gs (latestOutcomeGs_), EmailInfra.gs (withRetry_,
 * readLeadsTab_) — same dependencies as UnmatchedCommentLogger.gs, load
 * order between files doesn't matter to Apps Script.
 *
 * ============================== SETUP ==============================
 * Paste this in as its own file, alongside every other file in this
 * project (see Core.gs's own setup note for the full file list). No
 * separate trigger to install — MovementTracker.gs's own
 * setupMovementTracking already covers this, since
 * logInteractionHistoryGs_ is called from inside snapshotOpenLeads_.
 * ================================================================================
 */

const COMMENT_HISTORY_SHEET_ = 'Comment_History';
const COMMENT_HISTORY_COLUMNS_ = ['date', 'lead_id', 'client_id', 'RM', 'region', 'project', 'comment', 'comment_at', 'logged_at'];

// Same split-steps-with-a-flush pattern as every other ensure*Sheet_ in
// this project (see EmailInfra.gs's ensureRegionRecipientsSheet_).
function ensureCommentHistorySheet_(ss) {
  const existing = withRetry_(function () { return ss.getSheetByName(COMMENT_HISTORY_SHEET_); }, 'check for existing Comment_History');
  if (existing) return existing;

  const sheet = withRetry_(function () { return ss.insertSheet(COMMENT_HISTORY_SHEET_); }, 'insert Comment_History');
  SpreadsheetApp.flush();
  withRetry_(function () {
    sheet.getRange(1, 1, 1, COMMENT_HISTORY_COLUMNS_.length).setValues([COMMENT_HISTORY_COLUMNS_]);
    sheet.setFrozenRows(1);
  }, 'write Comment_History header');
  return sheet;
}

// Also the key UnmatchedCommentLogger.gs uses (it calls this directly since 2026-11-05, D-3)
// — lead_id + the comment's own timestamp when the structured "Name:
// Comment - yyyy-MM-dd HH:mm" log format gives one, else the raw comment
// text (the last_comment-field fallback path in latestOutcomeGs_, which
// has no timestamp to key off).
//
// The ts is whitespace-normalised first (IH-02, 2026-10-13): latestOutcomeGs_'s
// regex accepts any run of whitespace between date and time, so the same
// comment could key as "2026-10-13  09:05" one run and "2026-10-13 09:05"
// the next, depending on how the CRM sync spaced it.
function commentHistoryDedupKeyGs_(leadId, outcomeEntry) {
  return leadId + '|' + (commentTsNormaliseGs_(outcomeEntry.ts) || outcomeEntry.comment);
}

// "yyyy-MM-dd HH:mm" with every whitespace run collapsed to one space; '' for no ts.
function commentTsNormaliseGs_(ts) {
  return String(ts === null || ts === undefined ? '' : ts).replace(/\s+/g, ' ').trim();
}

// The key a logged row reads back as — the read-side twin of commentHistoryDedupKeyGs_, shared with UnmatchedCommentLogger.gs.
// A comment_at cell Sheets turned into a Date is formatted back in the SPREADSHEET's time zone (IH-02): that is the zone Sheets
// parsed the text in, so it yields the original text even when the spreadsheet is not set to IST. New rows are written as text
// (commentAtTextFormatGs_), so this only matters for rows written before 2026-10-13.
function commentHistoryReadBackKeyGs_(leadId, commentAtRaw, comment, tz) {
  // In IST (the usual case) istFormatGs_ (Core.gs) gives the same string without a service call per row - this runs once per
  // existing log row on every snapshot (2026-10-14 speed fix); any other spreadsheet time zone still uses the service.
  const zone = tz || 'Asia/Kolkata';
  const commentAt = commentAtRaw instanceof Date
    ? (zone === 'Asia/Kolkata' && typeof istFormatGs_ === 'function'
      ? istFormatGs_(commentAtRaw, 'yyyy-MM-dd HH:mm')
      : Utilities.formatDate(commentAtRaw, zone, 'yyyy-MM-dd HH:mm'))
    : commentTsNormaliseGs_(commentAtRaw);
  return leadId + '|' + (commentAt || String(comment === null || comment === undefined ? '' : comment).trim());
}

// The spreadsheet's own time zone, or IST when it cannot be read (or a test mock has none).
function commentLogSheetTimeZoneGs_(ss) {
  try {
    if (ss && typeof ss.getSpreadsheetTimeZone === 'function') return ss.getSpreadsheetTimeZone() || 'Asia/Kolkata';
  } catch (e) { /* fall through to IST */ }
  return 'Asia/Kolkata';
}

// Formats `numRows` cells of column `col` from `startRow` as plain text before a write, so a "yyyy-MM-dd HH:mm" comment_at stays
// the literal text and is never auto-converted to a Date (IH-02). Fail-open: the read-back handles a Date cell anyway.
function commentAtTextFormatGs_(sheet, startRow, col, numRows) {
  try {
    const range = sheet.getRange(startRow, col, numRows, 1);
    if (typeof range.setNumberFormat === 'function') range.setNumberFormat('@');
  } catch (e) {
    Logger.log('Could not format comment_at as text (' + e + ') - the read-back still handles a Date cell.');
  }
}

// True when a comment's own ts falls on a day the log's retention prune would already have removed (IH-01/UC-01, 2026-10-13).
// The prunes drop a row whose `date` (the day it was LOGGED) is before `now - retentionDays`, and a comment is always logged on or
// after its own day - so a comment whose day is before the same cutoff can only be one whose row is gone (or about to go). Without
// this check the dedup, which only sees the live tab, took such a comment for new and logged it again every 30 days. Same day
// arithmetic as the prunes (parseIstDayKeyOrDateGs_), so the two cannot disagree at the boundary. No ts (the last_comment
// fallback): false - its age is unknown.
function commentBeyondRetentionGs_(ts, now, retentionDays) {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(commentTsNormaliseGs_(ts));
  if (!m) return false;
  const day = parseIstDayKeyOrDateGs_(m[1]);
  return !!day && day < new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
}

// ---- Time limit + follow-up run (2026-12-09) ----
// Real incident: on 9 Dec the 00:18 snapshotPeriodic spent 1,253 s in this step and the 12:44 run was killed inside it at Apps
// Script's 30-minute limit (the run's own budget is only checked BEFORE each phase starts, so one stalled phase took the whole run
// down and the watchdog mailed "snapshotPeriodic did not finish"). Now the step checks a hard deadline while it works: every
// COMMENT_HISTORY_DEADLINE_CHECK_EVERY_ leads and between write chunks. When it runs out of time it writes what it has, stops, and
// schedules ONE short follow-up run (continueCommentHistoryLog, a one-time trigger COMMENT_HISTORY_FOLLOWUP_DELAY_MS_ later) that
// logs the rest. Nothing is lost either way: a comment not yet in the tab is simply found again by the next scan (the de-dup reads
// the tab). Follow-ups chain at most COMMENT_HISTORY_FOLLOWUP_MAX_ times; after that the next scheduled snapshot carries on.
// Only one log may run at a time (COMMENT_HISTORY_LOG_RUNNING_PROP_), so a follow-up and a snapshot never append the same comment twice.
const COMMENT_HISTORY_SNAPSHOT_HARD_STOP_S_ = 1500;      // seconds after the SNAPSHOT started - leaves ~5 min before the 30-min kill
const COMMENT_HISTORY_FOLLOWUP_BUDGET_S_ = 1500;         // a follow-up run's own limit, from its own start
const COMMENT_HISTORY_DEADLINE_CHECK_EVERY_ = 200;       // leads between clock checks
const COMMENT_HISTORY_WRITE_CHUNK_ = 250;                // rows per append (the clock is checked between chunks)
const COMMENT_HISTORY_FOLLOWUP_FN_ = 'continueCommentHistoryLog';
const COMMENT_HISTORY_FOLLOWUP_DELAY_MS_ = 5 * 60 * 1000;
const COMMENT_HISTORY_FOLLOWUP_MAX_ = 3;
const COMMENT_HISTORY_FOLLOWUP_PROP_ = 'COMMENT_HISTORY_FOLLOWUP';     // { since, attempts } while a follow-up chain is open
const COMMENT_HISTORY_LOG_RUNNING_PROP_ = 'COMMENT_HISTORY_LOG_RUNNING'; // ISO start of the log run in progress
const COMMENT_HISTORY_LOG_STALE_MIN_ = 31;               // a "running" mark older than this belongs to a run the platform killed

// Script Properties helpers - all fail-open (a properties outage must never stop the log).
function commentHistoryGetPropGs_(key) {
  try { return (typeof PropertiesService !== 'undefined' && PropertiesService) ? PropertiesService.getScriptProperties().getProperty(key) : null; } catch (e) { return null; }
}
function commentHistoryReadJsonPropGs_(key) {
  const raw = commentHistoryGetPropGs_(key);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}
function commentHistorySetPropGs_(key, value) {
  try {
    if (typeof PropertiesService === 'undefined' || !PropertiesService) return;
    const props = PropertiesService.getScriptProperties();
    if (value === null) props.deleteProperty(key); else props.setProperty(key, typeof value === 'string' ? value : JSON.stringify(value));
  } catch (e) { /* fail-open */ }
}

/**
 * Core scan — takes the SAME dataRows/colIndex the caller already read (no
 * separate leads-tab read of its own), for every OPEN lead with a real
 * owner-logged comment, appends one row UNLESS that exact (lead_id,
 * comment) pair is already logged. Returns the number of new rows
 * actually appended (0 if nothing new).
 *
 * opts (optional): { deadlineMs, nowMs: () => ms, result: {} }. With deadlineMs the scan stops once the clock passes it (checked
 * every COMMENT_HISTORY_DEADLINE_CHECK_EVERY_ leads and between write chunks) and writes what it has; `result` is filled with
 * { complete, appended, skippedBusy }. complete === false means comments were left for a follow-up / the next run.
 */
function logInteractionHistoryGs_(ss, dataRows, colIndex, now, opts) {
  const o = opts || {};
  const result = o.result || {};
  const clock = o.nowMs || function () { return Date.now(); };
  const pastDeadline = function () { return o.deadlineMs !== undefined && clock() > o.deadlineMs; };
  result.complete = true; result.appended = 0; result.skippedBusy = false;

  // One log at a time (see the header above). A mark older than COMMENT_HISTORY_LOG_STALE_MIN_ is from a killed run: ignored.
  const runningSince = commentHistoryGetPropGs_(COMMENT_HISTORY_LOG_RUNNING_PROP_);
  if (runningSince) {
    const ageMin = (Date.now() - new Date(runningSince).getTime()) / 60000;
    if (!isNaN(ageMin) && ageMin >= 0 && ageMin < COMMENT_HISTORY_LOG_STALE_MIN_) {
      Logger.log('[timing] Comment_History: another log run started ' + Math.round(ageMin) + ' min ago is still going - skipped here (it logs these comments).');
      result.skippedBusy = true;
      return 0;
    }
  }
  commentHistorySetPropGs_(COMMENT_HISTORY_LOG_RUNNING_PROP_, new Date().toISOString());
  try {
    // 2026-12-09: sub-step timings. The 9 Dec 00:18 run spent 1,253 s in this step and the 12:44 run was killed inside it at the
    // 30-minute limit (68 changed leads took 24 s at 06:08), with nothing logged in between - these lines show which part is slow.
    const t0 = Date.now();
    const secs = function (from) { return Math.round((Date.now() - from) / 100) / 10; };
    const sheet = ensureCommentHistorySheet_(ss);
    const lastRow = sheet.getLastRow();
    const alreadyLogged = {};
    if (lastRow >= 2) {
      // Same Date-vs-string handling as UnmatchedCommentLogger.gs's
      // scanUnmatchedCommentsGs_ — see this file's own header for why this
      // has to be right from day one, not learned the hard way again.
      const tz = commentLogSheetTimeZoneGs_(ss);
      withRetry_(function () { return sheet.getRange(2, 1, lastRow - 1, 8).getValues(); }, 'read Comment_History for de-dup')
        .forEach(function (r) {
          const leadId = String(r[1] || '').trim();
          if (leadId) alreadyLogged[commentHistoryReadBackKeyGs_(leadId, r[7], r[6], tz)] = true;
        });
    }
    Logger.log('[timing] Comment_History: read ' + Math.max(lastRow - 1, 0) + ' logged rows for de-dup in ' + secs(t0) + 's');

    const tLoop = Date.now();
    let openWithComment = 0;
    let scanned = 0;
    const slowest = { ms: 0, leadId: '' };
    const todayKey = istDayKeyGs_(now);
    const loggedAtValue = Utilities.formatDate(now, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss');
    const newRows = [];

    for (let i = 0; i < dataRows.length; i++) {
      if (i > 0 && i % COMMENT_HISTORY_DEADLINE_CHECK_EVERY_ === 0 && pastDeadline()) {
        result.complete = false;
        Logger.log('[timing] Comment_History: time limit reached after ' + i + ' of ' + dataRows.length + ' leads - writing what was found, the rest is left for a follow-up run.');
        break;
      }
      scanned = i + 1;
      const row = dataRows[i];
      const leadId = String(getVal_(row, colIndex, 'lead_id') || '').trim();
      if (!leadId) continue;

      const stage = getVal_(row, colIndex, 'current_stage');
      const closingReason = getVal_(row, colIndex, 'closing_reason');
      const leadClosingReason = getVal_(row, colIndex, 'lead_closing_reason');
      if (!isOpenLead_(stage, closingReason, leadClosingReason)) continue; // closed leads add no more real interaction history

      const tLead = Date.now();
      const latest = latestOutcomeGs_(row, colIndex);
      const leadMs = Date.now() - tLead;
      if (leadMs > slowest.ms) { slowest.ms = leadMs; slowest.leadId = leadId; } // one pathological comment blob would show here
      if (!latest || !latest.comment) continue; // no owner-logged comment at all — nothing to record
      openWithComment++;

      // Older than the retention window: its row has been (or is about to be) pruned, so it is not new (IH-01).
      if (commentBeyondRetentionGs_(latest.ts, now, COMMENT_HISTORY_RETENTION_DAYS_)) continue;

      const key = commentHistoryDedupKeyGs_(leadId, latest);
      if (alreadyLogged[key]) continue; // already logged this exact comment before — see this file's own volume-control note
      alreadyLogged[key] = true; // guard against the SAME lead appearing twice within this one run too (shouldn't normally happen, but stay defensive)

      newRows.push([
        todayKey, leadId,
        String(getVal_(row, colIndex, 'client_id') || '').trim(),
        String(getVal_(row, colIndex, 'RM') || '').trim() || 'Unassigned',
        String(getVal_(row, colIndex, 'region') || '').trim(),
        String(getVal_(row, colIndex, 'project') || '').trim(),
        latest.comment, commentTsNormaliseGs_(latest.ts), loggedAtValue,
      ]);
    }

    Logger.log('[timing] Comment_History: parsed ' + scanned + ' of ' + dataRows.length + ' leads (' + openWithComment + ' open with a comment, ' + newRows.length + ' new) in ' + secs(tLoop) + 's; slowest lead ' + (slowest.leadId || '-') + ' took ' + slowest.ms + 'ms');

    // Appended in chunks so the clock can be checked between them. Rows not written here are not in the tab, so the next scan
    // (follow-up or snapshot) finds them again.
    let written = 0;
    let fmtSecs = 0, writeSecs = 0;
    while (written < newRows.length) {
      if (written > 0 && pastDeadline()) {
        result.complete = false;
        Logger.log('[timing] Comment_History: time limit reached after writing ' + written + ' of ' + newRows.length + ' new rows - the rest is left for a follow-up run.');
        break;
      }
      const chunk = newRows.slice(written, written + COMMENT_HISTORY_WRITE_CHUNK_);
      const tFmt = Date.now();
      const startRow = sheet.getLastRow() + 1;
      commentAtTextFormatGs_(sheet, startRow, COMMENT_HISTORY_COLUMNS_.indexOf('comment_at') + 1, chunk.length); // IH-02
      fmtSecs += (Date.now() - tFmt) / 1000;
      const tWrite = Date.now();
      withRetry_(function () {
        sheet.getRange(startRow, 1, chunk.length, COMMENT_HISTORY_COLUMNS_.length).setValues(chunk);
      }, 'append Comment_History rows');
      writeSecs += (Date.now() - tWrite) / 1000;
      written += chunk.length;
    }
    if (newRows.length) {
      Logger.log('[timing] Comment_History: formatted comment_at in ' + Math.round(fmtSecs * 10) / 10 + 's, appended ' + written + ' of ' + newRows.length + ' rows in ' + Math.round(writeSecs * 10) / 10 + 's');
    }
    result.appended = written;
    return written;
  } finally {
    commentHistorySetPropGs_(COMMENT_HISTORY_LOG_RUNNING_PROP_, null);
  }
}

// Schedules the one-time follow-up run (see the header above). attemptNo: 1 for the first follow-up after a snapshot, +1 for each
// follow-up that itself ran out of time. Returns true when a follow-up is (or already was) scheduled. Never throws: with no free
// trigger slot (Google allows 20 per user per script, 19 are in use) it logs and leaves the rest for the next scheduled snapshot.
function scheduleCommentHistoryFollowupGs_(attemptNo) {
  if (attemptNo > COMMENT_HISTORY_FOLLOWUP_MAX_) {
    Logger.log('[timing] Comment_History: ' + COMMENT_HISTORY_FOLLOWUP_MAX_ + ' follow-up runs already ran out of time - no more; the next scheduled snapshot logs the rest.');
    commentHistorySetPropGs_(COMMENT_HISTORY_FOLLOWUP_PROP_, null);
    return false;
  }
  try {
    const pending = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === COMMENT_HISTORY_FOLLOWUP_FN_; });
    if (!pending) ScriptApp.newTrigger(COMMENT_HISTORY_FOLLOWUP_FN_).timeBased().after(COMMENT_HISTORY_FOLLOWUP_DELAY_MS_).create();
    const prev = commentHistoryReadJsonPropGs_(COMMENT_HISTORY_FOLLOWUP_PROP_);
    commentHistorySetPropGs_(COMMENT_HISTORY_FOLLOWUP_PROP_, { since: (prev && prev.since) || new Date().toISOString(), attempts: attemptNo });
    Logger.log('[timing] Comment_History: follow-up run ' + attemptNo + ' of ' + COMMENT_HISTORY_FOLLOWUP_MAX_ + (pending ? ' was already scheduled.' : ' scheduled in ' + (COMMENT_HISTORY_FOLLOWUP_DELAY_MS_ / 60000) + ' min.'));
    return true;
  } catch (e) {
    Logger.log('[timing] Comment_History: could not schedule a follow-up run (' + String((e && e.message) || e).slice(0, 200) + ') - the next scheduled snapshot logs the rest.');
    return false;
  }
}

// Trigger handler for the one-time follow-up (never put on a schedule by hand). Deletes its own trigger first so no slot is held,
// stands down while a snapshot is running (that run logs comments itself), then logs the rest with its own time limit and, if it
// runs out of time again, schedules the next follow-up (at most COMMENT_HISTORY_FOLLOWUP_MAX_ in a chain).
function continueCommentHistoryLog() {
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === COMMENT_HISTORY_FOLLOWUP_FN_) ScriptApp.deleteTrigger(t);
    });
  } catch (e) { Logger.log('continueCommentHistoryLog: could not remove its own trigger (' + e + ').'); }

  const state = commentHistoryReadJsonPropGs_(COMMENT_HISTORY_FOLLOWUP_PROP_) || { attempts: 1 };
  const snap = typeof readEmailJobRunGs_ === 'function' ? readEmailJobRunGs_('snapshotPeriodic') : null;
  if (snap && snap.status === 'running') {
    const ageMin = (Date.now() - new Date(snap.startedAt).getTime()) / 60000;
    if (!isNaN(ageMin) && ageMin < EMAIL_JOB_MAX_RUN_MINUTES_) {
      Logger.log('continueCommentHistoryLog: a snapshotPeriodic run started ' + Math.round(ageMin) + ' min ago is still going - it logs the comments itself; standing down.');
      commentHistorySetPropGs_(COMMENT_HISTORY_FOLLOWUP_PROP_, null);
      return;
    }
  }

  const startMs = Date.now();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const { colIndex, dataRows } = readLeadsTab_(ss);
  const res = {};
  const count = logInteractionHistoryGs_(ss, dataRows, colIndex, new Date(), { deadlineMs: startMs + COMMENT_HISTORY_FOLLOWUP_BUDGET_S_ * 1000, result: res });
  if (res.skippedBusy) {
    commentHistorySetPropGs_(COMMENT_HISTORY_FOLLOWUP_PROP_, null);
    return;
  }
  if (res.complete) {
    Logger.log('continueCommentHistoryLog: follow-up ' + state.attempts + ' logged ' + count + ' comment(s); Comment_History is up to date.');
    commentHistorySetPropGs_(COMMENT_HISTORY_FOLLOWUP_PROP_, null);
  } else {
    Logger.log('continueCommentHistoryLog: follow-up ' + state.attempts + ' logged ' + count + ' comment(s) and ran out of time again.');
    scheduleCommentHistoryFollowupGs_((Number(state.attempts) || 1) + 1);
  }
}

// Run manually (function dropdown) to scan right now without waiting for
// the next snapshot trigger — reads the leads tab itself (unlike
// logInteractionHistoryGs_, which reuses an already-read dataRows/
// colIndex when called from snapshotOpenLeads_).
function logInteractionHistoryNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const { colIndex, dataRows } = readLeadsTab_(ss);
  const count = logInteractionHistoryGs_(ss, dataRows, colIndex, new Date());
  Logger.log('logInteractionHistoryNow: logged ' + count + ' new comment(s) to "' + COMMENT_HISTORY_SHEET_ + '".');
}

// 30-day retention, added 2026-09-29 — see this file's own header
// "PRUNING" note for why. Extra rows left allocated beyond what's
// actually needed after a prune, same reasoning as
// MOVEMENT_LOG_ROW_HEADROOM_ (MovementTracker.gs) but smaller, since this
// tab's write volume is a fraction of Movement_Log's.
const COMMENT_HISTORY_RETENTION_DAYS_ = 30;
const COMMENT_HISTORY_ROW_HEADROOM_ = 2000;
// Smaller than MovementTracker.gs's usual 10000-row read/write batches on
// purpose — a Drive file-SIZE ceiling, not a Sheets quota, and this tab's
// rows carry long free-text comment fields that make each row heavier
// than a typical structured row. Real precedent for exactly this failure:
// removeStaleMovementLogBackupTabNow_'s first live run (MovementTracker.gs,
// 2026-09-28) hit "exceeds the maximum file size" archiving 109,999 rows
// in one Drive file — this tab has never been pruned before, so its
// FIRST run here could face a similarly large backlog in one call.
const COMMENT_HISTORY_ARCHIVE_CHUNK_ = 5000;

// Archives (chunked — see COMMENT_HISTORY_ARCHIVE_CHUNK_'s own comment)
// and removes Comment_History rows older than
// COMMENT_HISTORY_RETENTION_DAYS_. Follows pruneMovementLog_'s own
// crash-safety ordering (MovementTracker.gs) exactly: archive BEFORE any
// deletion, write `kept` to its final position FIRST, THEN clear only the
// leftover tail — an interruption at any point never loses data, at
// worst leaves some already-expired rows stale until the next run
// re-prunes them. Skips the whole clear/write/shrink sequence entirely
// when nothing is old enough to prune (the common case on every run
// after the first).
function pruneCommentHistory_(ss) {
  const sheet = ss.getSheetByName(COMMENT_HISTORY_SHEET_);
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const lastCol = sheet.getLastColumn();
  // Every sheet call in this prune goes through withRetry_ (IH-03, 2026-10-13), like the rest of this file: a transient Sheets
  // error used to fail the prune (and log a failure in the snapshot run) on the first try.
  const values = withRetry_(function () { return sheet.getRange(2, 1, lastRow - 1, lastCol).getValues(); }, 'read Comment_History for pruning');
  const cutoff = new Date(Date.now() - COMMENT_HISTORY_RETENTION_DAYS_ * 24 * 60 * 60 * 1000);
  // date (column 0) is written by istDayKeyGs_ — see
  // parseIstDayKeyOrDateGs_'s own comment (Core.gs) for why the cell can
  // come back as either a string or a Date. An unparseable date is KEPT,
  // never guessed into pruning.
  const isKeptRow_ = function (row) {
    const d = parseIstDayKeyOrDateGs_(row[0]);
    return !d || d >= cutoff;
  };
  const kept = values.filter(isKeptRow_);
  if (kept.length === values.length) return; // nothing old enough to prune — don't touch the sheet at all

  const dropped = values.filter(function (row) { return !isKeptRow_(row); });
  const header = withRetry_(function () { return sheet.getRange(1, 1, 1, lastCol).getValues()[0]; }, 'read Comment_History header for archiving');
  const droppedDates = dropped.map(function (row) { return parseIstDayKeyOrDateGs_(row[0]); }).filter(function (d) { return !!d; });
  const rowDateRangeLabel = droppedDates.length
    ? Utilities.formatDate(new Date(Math.min.apply(null, droppedDates.map(function (d) { return d.getTime(); }))), 'Asia/Kolkata', 'yyyy-MM-dd')
      + '_to_' + Utilities.formatDate(new Date(Math.max.apply(null, droppedDates.map(function (d) { return d.getTime(); }))), 'Asia/Kolkata', 'yyyy-MM-dd')
    : 'unknown-dates';

  // Archive-first, proved, and rolled back if the proof fails (archiveChunksVerifiedGs_, Core.gs) - so a failed prune leaves no
  // surplus file behind, and a retry after a later failure reuses the identical archive instead of writing another copy.
  const archive = archiveChunksVerifiedGs_(COMMENT_HISTORY_SHEET_, header, dropped, rowDateRangeLabel, COMMENT_HISTORY_ARCHIVE_CHUNK_, true);

  if (kept.length) {
    withRetry_(function () { sheet.getRange(2, 1, kept.length, lastCol).setValues(kept); }, 'rewrite kept Comment_History rows');
  }
  if (lastRow - 1 > kept.length) {
    withRetry_(function () { sheet.getRange(2 + kept.length, 1, (lastRow - 1) - kept.length, lastCol).clearContent(); }, 'clear Comment_History tail after pruned rewrite');
  }

  // Shrinks the sheet's declared row allocation, same reasoning as
  // pruneMovementLog_'s own final step (MovementTracker.gs) — clearContent
  // above only empties cell VALUES, never the workbook's declared grid
  // size that the 10,000,000-cell ceiling actually counts against.
  const neededRows = 1 + kept.length + COMMENT_HISTORY_ROW_HEADROOM_;
  const maxRows = sheet.getMaxRows();
  if (maxRows > neededRows) {
    withRetry_(function () { sheet.deleteRows(neededRows + 1, maxRows - neededRows); }, 'shrink Comment_History row allocation');
  }

  commitArchiveManifestGs_(COMMENT_HISTORY_SHEET_, archive); // the ledger lists the archive only now that its rows are gone from the sheet
  Logger.log('Pruned ' + dropped.length + ' ' + COMMENT_HISTORY_SHEET_ + ' row(s) older than ' + COMMENT_HISTORY_RETENTION_DAYS_ +
    ' days, archived to ' + archive.length + ' Drive CSV file(s) starting with ' + archive[0].file.getUrl() + '. ' + kept.length + ' row(s) kept.');
}

// Run manually (function dropdown) to prune right now without waiting
// for the next snapshot trigger.
function pruneCommentHistoryNow() {
  pruneCommentHistory_(SpreadsheetApp.getActiveSpreadsheet());
}
