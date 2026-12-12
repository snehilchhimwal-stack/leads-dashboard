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
 * Since 2026-12-10 each row also stores its key (the last column,
 * `dedup_key`), so the de-dup reads that one short column instead of
 * rebuilding every logged row's key - see "Stored de-dup key" below.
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
const COMMENT_HISTORY_COLUMNS_ = ['date', 'lead_id', 'client_id', 'RM', 'region', 'project', 'comment', 'comment_at', 'logged_at', 'dedup_key'];

// Same split-steps-with-a-flush pattern as every other ensure*Sheet_ in
// this project (see EmailInfra.gs's ensureRegionRecipientsSheet_).
function ensureCommentHistorySheet_(ss) {
  return ensureLogSheetWithHeaderGs_(ss, COMMENT_HISTORY_SHEET_, COMMENT_HISTORY_COLUMNS_);
}

// The named tab, created with a frozen header row (`columns`) if it does not exist yet; each step retried on its own, with a flush()
// right after insertSheet. Shared by Comment_History and Unmatched_Comments_Log since 2026-12-11 (cleanup plan U7); the retry labels
// name the tab as before.
function ensureLogSheetWithHeaderGs_(ss, name, columns) {
  const existing = withRetry_(function () { return ss.getSheetByName(name); }, 'check for existing ' + name);
  if (existing) return existing;
  const sheet = withRetry_(function () { return ss.insertSheet(name); }, 'insert ' + name);
  SpreadsheetApp.flush();
  withRetry_(function () {
    sheet.getRange(1, 1, 1, columns.length).setValues([columns]);
    sheet.setFrozenRows(1);
  }, 'write ' + name + ' header');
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

// ---- Stored de-dup key (2026-12-10) ----
// Both logs used to rebuild EVERY logged row's key from its lead_id / comment / comment_at cells on every run. For Comment_History
// that is ~48,000 rows x 8 columns, long comment text included: 26 s, 96 s and 226 s on three runs, and past the 30-minute limit
// on 9 Dec 12:44 and 10 Dec 00:18 (one big getValues() cannot be interrupted by the time limit). Each new row now also stores its
// key in the tab's last column (`dedup_key`, written in the same setValues as the row), so the de-dup reads that one short column.
// A row with no stored key (logged before 2026-12-10, or added by hand) has its key rebuilt from its cells exactly as before, and
// the rebuilt key is then stored, so the next run reads only the key column. Same keys either way: nothing is missed or logged
// twice. Reads go in chunks with the time limit checked between them; out of time, the caller appends nothing (its de-dup set is
// incomplete) and the catch-up run (MovementTracker.gs) logs those comments.
const COMMENT_LOG_KEY_HEADER_ = 'dedup_key';
const COMMENT_LOG_KEY_READ_CHUNK_ = 10000;   // rows per read of the key column
const COMMENT_LOG_KEY_REBUILD_CHUNK_ = 5000; // rows per read of the full cells, for rows with no stored key

// True when column `keyCol` is the log's key column: headed `dedup_key`, or blank (it is then named). Any other header means
// someone uses that column for something else - it is left alone, and the de-dup rebuilds every key from the rows as before.
function commentLogKeyColumnReadyGs_(sheet, keyCol, name) {
  try {
    // A tab whose grid was trimmed to its data columns gets one more column first (the rewrites read the full width).
    if (typeof sheet.getMaxColumns === 'function' && typeof sheet.insertColumnsAfter === 'function') {
      const maxCols = sheet.getMaxColumns();
      if (maxCols < keyCol) withRetry_(function () { sheet.insertColumnsAfter(maxCols, keyCol - maxCols); }, 'add the ' + name + ' ' + COMMENT_LOG_KEY_HEADER_ + ' column');
    }
    const cell = sheet.getRange(1, keyCol, 1, 1);
    const raw = cell.getValue();
    const head = String(raw === null || raw === undefined ? '' : raw).trim();
    if (head === COMMENT_LOG_KEY_HEADER_) return true;
    if (head) {
      Logger.log(name + ': column ' + keyCol + ' is headed "' + head + '", not "' + COMMENT_LOG_KEY_HEADER_ + '" - left alone; the de-dup rebuilds every key from the rows.');
      return false;
    }
    withRetry_(function () { cell.setValue(COMMENT_LOG_KEY_HEADER_); }, 'name the ' + name + ' ' + COMMENT_LOG_KEY_HEADER_ + ' column');
    return true;
  } catch (e) {
    Logger.log(name + ': could not check the ' + COMMENT_LOG_KEY_HEADER_ + ' column (' + e + ') - the de-dup rebuilds every key from the rows.');
    return false;
  }
}

// The de-dup keys of a comment log. spec: { name, keyCol (0 = no key column), leadIdCol, commentCol, commentAtCol }, 1-based.
// pastDeadline() is checked before every read after the first. Returns { keys, complete, rows, stored, rebuilt, storedNow };
// complete === false means the key set is partial and the caller must append nothing.
function readCommentLogKeysGs_(ss, sheet, spec, pastDeadline) {
  const out = { keys: {}, complete: true, rows: 0, stored: 0, rebuilt: 0, storedNow: 0 };
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return out;
  const n = lastRow - 1;
  out.rows = n;
  const late = pastDeadline || function () { return false; };
  let reads = 0;
  const outOfTime = function () {
    if (reads++ > 0 && late()) { out.complete = false; return true; }
    return false;
  };

  // 1. The stored keys.
  const stored = [];
  if (spec.keyCol) {
    for (let s = 0; s < n; s += COMMENT_LOG_KEY_READ_CHUNK_) {
      if (outOfTime()) return out;
      const len = Math.min(COMMENT_LOG_KEY_READ_CHUNK_, n - s);
      const vals = withRetry_(function () { return sheet.getRange(2 + s, spec.keyCol, len, 1).getValues(); }, 'read ' + spec.name + ' de-dup keys');
      for (let i = 0; i < len; i++) {
        const v = vals[i][0];
        const k = v === null || v === undefined ? '' : String(v).trim();
        stored[s + i] = k;
        if (k) { out.keys[k] = true; out.stored++; }
      }
    }
  }

  // 2. Rows with no stored key: the key is rebuilt from the row's cells as before, then stored (when the tab has the column).
  let first = -1, last = -1;
  for (let i = 0; i < n; i++) {
    if (!stored[i]) { if (first < 0) first = i; last = i; }
  }
  if (first < 0) return out;
  const tz = commentLogSheetTimeZoneGs_(ss);
  const c0 = Math.min(spec.leadIdCol, spec.commentCol, spec.commentAtCol);
  const width = Math.max(spec.leadIdCol, spec.commentCol, spec.commentAtCol) - c0 + 1;
  for (let s = first; s <= last; s += COMMENT_LOG_KEY_REBUILD_CHUNK_) {
    if (outOfTime()) return out;
    const len = Math.min(COMMENT_LOG_KEY_REBUILD_CHUNK_, last - s + 1);
    const vals = withRetry_(function () { return sheet.getRange(2 + s, c0, len, width).getValues(); }, 'read ' + spec.name + ' rows for de-dup');
    const cells = [];
    let added = 0;
    for (let i = 0; i < len; i++) {
      let k = stored[s + i] || '';
      if (!k) {
        const r = vals[i];
        const leadId = String(r[spec.leadIdCol - c0] || '').trim();
        if (leadId) {
          k = commentHistoryReadBackKeyGs_(leadId, r[spec.commentAtCol - c0], r[spec.commentCol - c0], tz);
          out.keys[k] = true;
          out.rebuilt++;
          added++;
        }
      }
      cells.push([k]);
    }
    if (spec.keyCol && added) {
      // Fail-open: the keys are already in this run's set; a failed write only means they are rebuilt again next run.
      try {
        const range = sheet.getRange(2 + s, spec.keyCol, len, 1);
        if (typeof range.setNumberFormat === 'function') range.setNumberFormat('@');
        withRetry_(function () { range.setValues(cells); }, 'store ' + spec.name + ' de-dup keys');
        out.storedNow += added;
      } catch (e) {
        Logger.log(spec.name + ': could not store ' + added + ' rebuilt de-dup key(s) (' + e + ') - they are rebuilt again next run.');
      }
    }
  }
  return out;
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

// ---- Time limit inside the step (2026-12-09) ----
// Real incident: on 9 Dec the 00:18 snapshotPeriodic spent 1,253 s in this step and the 12:44 run was killed inside it at Apps
// Script's 30-minute limit (the run's own budget is only checked BEFORE each phase starts, so one stalled phase took the whole run
// down and the watchdog mailed "snapshotPeriodic did not finish"). Now the step checks a hard deadline while it works: every
// COMMENT_HISTORY_DEADLINE_CHECK_EVERY_ leads and between write chunks. When it runs out of time it writes what it has, stops, and
// says so (result.complete === false); the snapshot then hands the rest to its catch-up run a few minutes later (MovementTracker.gs,
// "Catch-up run", continueSnapshotLeftovers). Nothing is lost either way: a comment not yet in the tab is simply found again by the
// next scan (the de-dup reads the tab). Only one log may run at a time (COMMENT_HISTORY_LOG_RUNNING_PROP_), so a catch-up and a
// snapshot never append the same comment twice. Its two time limits (COMMENT_HISTORY_SNAPSHOT_HARD_STOP_S_ and
// COMMENT_HISTORY_FOLLOWUP_BUDGET_S_) live in MovementTracker.gs, next to the snapshot and catch-up code that reads them.
const COMMENT_HISTORY_DEADLINE_CHECK_EVERY_ = 200;       // leads between clock checks
const COMMENT_HISTORY_WRITE_CHUNK_ = 250;                // rows per append (the clock is checked between chunks)
const COMMENT_HISTORY_LOG_RUNNING_PROP_ = 'COMMENT_HISTORY_LOG_RUNNING'; // ISO start of the log run in progress
const COMMENT_HISTORY_LOG_STALE_MIN_ = 31;               // a "running" mark older than this belongs to a run the platform killed

// Script Properties helpers - all fail-open (a properties outage must never stop the log).
function commentHistoryGetPropGs_(key) {
  try { return (typeof PropertiesService !== 'undefined' && PropertiesService) ? PropertiesService.getScriptProperties().getProperty(key) : null; } catch (e) { return null; }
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
 * between the de-dup key reads - then nothing is written - every COMMENT_HISTORY_DEADLINE_CHECK_EVERY_ leads and between write
 * chunks) and writes what it has; `result` is filled with
 * { complete, appended, skippedBusy }. complete === false means comments were left for the catch-up run / the next run.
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
    // The de-dup keys: the stored key column, plus keys rebuilt (and then stored) for rows that have none - see "Stored de-dup key".
    const colOf = function (name) { return COMMENT_HISTORY_COLUMNS_.indexOf(name) + 1; };
    const keyCol = commentLogKeyColumnReadyGs_(sheet, colOf('dedup_key'), COMMENT_HISTORY_SHEET_) ? colOf('dedup_key') : 0;
    const logged = readCommentLogKeysGs_(ss, sheet, { name: COMMENT_HISTORY_SHEET_, keyCol: keyCol, leadIdCol: colOf('lead_id'), commentCol: colOf('comment'), commentAtCol: colOf('comment_at') }, pastDeadline);
    Logger.log('[timing] Comment_History: de-dup keys for ' + logged.rows + ' logged rows in ' + secs(t0) + 's (' + logged.stored + ' stored, ' + logged.rebuilt + ' rebuilt from the row' + (logged.storedNow ? ', ' + logged.storedNow + ' of them now stored' : '') + ')');
    if (!logged.complete) {
      result.complete = false;
      Logger.log('[timing] Comment_History: time limit reached while reading the de-dup keys - nothing appended this time; the catch-up run logs these comments.');
      return 0;
    }
    const alreadyLogged = logged.keys;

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
        Logger.log('[timing] Comment_History: time limit reached after ' + i + ' of ' + dataRows.length + ' leads - writing what was found, the rest is left for the catch-up run.');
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
      // 2026-12-12 (user request: never read only the latest comment): EVERY comment on the lead is checked, so two comments
      // added between runs are both recorded - before, only the newest was, and the earlier one was never logged.
      const entries = ownerCommentEntriesGs_(row, colIndex);
      const leadMs = Date.now() - tLead;
      if (leadMs > slowest.ms) { slowest.ms = leadMs; slowest.leadId = leadId; } // one pathological comment blob would show here
      if (!entries.length) continue; // no owner-logged comment at all — nothing to record
      openWithComment++;
      entries.forEach(function (entry) {
        // Older than the retention window: its row has been (or is about to be) pruned, so it is not new (IH-01).
        if (commentBeyondRetentionGs_(entry.ts, now, COMMENT_HISTORY_RETENTION_DAYS_)) return;
        const key = commentHistoryDedupKeyGs_(leadId, entry);
        if (alreadyLogged[key]) return; // already logged this exact comment before — see this file's own volume-control note
        alreadyLogged[key] = true;
        const newRow = [
          todayKey, leadId,
          String(getVal_(row, colIndex, 'client_id') || '').trim(),
          String(getVal_(row, colIndex, 'RM') || '').trim() || 'Unassigned',
          String(getVal_(row, colIndex, 'region') || '').trim(),
          String(getVal_(row, colIndex, 'project') || '').trim(),
          entry.comment, commentTsNormaliseGs_(entry.ts), loggedAtValue,
        ];
        if (keyCol) newRow.push(key); // dedup_key: the exact key checked above
        newRows.push(newRow);
      });
    }

    Logger.log('[timing] Comment_History: parsed ' + scanned + ' of ' + dataRows.length + ' leads (' + openWithComment + ' open with a comment, ' + newRows.length + ' new) in ' + secs(tLoop) + 's; slowest lead ' + (slowest.leadId || '-') + ' took ' + slowest.ms + 'ms');

    // Appended in chunks so the clock can be checked between them. Rows not written here are not in the tab, so the next scan
    // (catch-up or snapshot) finds them again.
    let written = 0;
    let fmtSecs = 0, writeSecs = 0;
    while (written < newRows.length) {
      if (written > 0 && pastDeadline()) {
        result.complete = false;
        Logger.log('[timing] Comment_History: time limit reached after writing ' + written + ' of ' + newRows.length + ' new rows - the rest is left for the catch-up run.');
        break;
      }
      const chunk = newRows.slice(written, written + COMMENT_HISTORY_WRITE_CHUNK_);
      const tFmt = Date.now();
      const startRow = sheet.getLastRow() + 1;
      commentLogEnsureRowsGs_(sheet, startRow + chunk.length - 1, COMMENT_HISTORY_SHEET_); // S6: the prune no longer leaves room
      commentAtTextFormatGs_(sheet, startRow, COMMENT_HISTORY_COLUMNS_.indexOf('comment_at') + 1, chunk.length); // IH-02
      if (keyCol) commentAtTextFormatGs_(sheet, startRow, keyCol, chunk.length); // the stored key stays literal text too
      fmtSecs += (Date.now() - tFmt) / 1000;
      const tWrite = Date.now();
      withRetry_(function () {
        sheet.getRange(startRow, 1, chunk.length, chunk[0].length).setValues(chunk);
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
// the one-off Movement_Log backup-tab removal's first live run (retired since,
// 2026-09-28) hit "exceeds the maximum file size" archiving 109,999 rows
// in one Drive file — this tab has never been pruned before, so its
// FIRST run here could face a similarly large backlog in one call.
const COMMENT_HISTORY_ARCHIVE_CHUNK_ = 5000;

// Removes Comment_History rows older than COMMENT_HISTORY_RETENTION_DAYS_, archiving them first (chunked - see
// COMMENT_HISTORY_ARCHIVE_CHUNK_). The work is pruneCommentLogGs_ below, shared with Unmatched_Comments_Log since S6 (2026-12-10).
function pruneCommentHistory_(ss) {
  pruneCommentLogGs_(ss, {
    name: COMMENT_HISTORY_SHEET_,
    columns: COMMENT_HISTORY_COLUMNS_,
    retentionDays: COMMENT_HISTORY_RETENTION_DAYS_,
    headroom: COMMENT_HISTORY_ROW_HEADROOM_,
    archiveChunk: COMMENT_HISTORY_ARCHIVE_CHUNK_,
    checkboxCol: 0,
    note: '',
    width: function (sheet) { return sheet.getLastColumn(); },
    header: function (sheet, width) {
      return withRetry_(function () { return sheet.getRange(1, 1, 1, width).getValues()[0]; }, 'read Comment_History header for archiving');
    },
  });
}

// ---- Comment log prune (S6, 2026-12-10) ----
// pruneCommentHistory_ and pruneUnmatchedCommentsLog_ (UnmatchedCommentLogger.gs) both used to read every column of every row on
// each snapshot run (5-56 s on Comment_History) and, once anything had expired, rewrite every kept row (~46k). Rows are appended
// in date order, so the expired rows sit together at the top. Now the date and lead_id columns are read first; when the rows to
// remove are exactly a top block, only that block is read, archived and removed with one deleteRows. Rows out of order, or any
// doubt about the block, take the old full rewrite. The safety order is the old one (pruneMovementLog_'s, MovementTracker.gs):
// archive first, proved (archiveChunksVerifiedGs_, Core.gs), then remove, then list the archive in the ledger - an interruption
// never loses a kept row, and a retry reuses the same archive. Every sheet call except the deletes goes through withRetry_ (IH-03).
// EMPTY ROWS: a row with no date and no lead_id, and nothing else but the reviewed checkbox, holds no comment. Unmatched_Comments_Log
// had ~2,995 of them on 2026-12-10, most likely left by the old prune clearing its leftover tail: a cleared checkbox reads back as
// FALSE, which getLastRow counts, so every later append went below them. They are removed now (never archived), and the full
// rewrite deletes its cleared tail rows, so it leaves none behind again.
// spec: { name, columns, retentionDays, headroom, archiveChunk, checkboxCol (1-based, 0 = none), note (log text),
//         width(sheet) -> how many columns a row has, header(sheet, width) -> the archive's header row }
function pruneCommentLogGs_(ss, spec) {
  const sheet = ss.getSheetByName(spec.name);
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  const n = lastRow - 1;
  const t0 = Date.now();
  const cutoff = new Date(t0 - spec.retentionDays * 24 * 60 * 60 * 1000);
  const dateCol = spec.columns.indexOf('date') + 1;
  const idCol = spec.columns.indexOf('lead_id') + 1;
  const c0 = Math.min(dateCol, idCol);
  const w = Math.abs(idCol - dateCol) + 1;
  const blank = function (v) { return v === null || v === undefined || String(v).trim() === ''; };
  const cellKey = function (v) { return v instanceof Date ? 'D' + v.getTime() : (blank(v) ? '' : String(v)); };
  // date is written by istDayKeyGs_; parseIstDayKeyOrDateGs_ (Core.gs) reads it back whether the cell is text or a Date. An
  // unparseable date is KEPT, never guessed into pruning.
  const kindOf = function (dateCell, idCell) {
    const d = parseIstDayKeyOrDateGs_(dateCell);
    if (d) return d < cutoff ? 'old' : 'keep';
    return blank(dateCell) && blank(idCell) ? 'empty' : 'keep';
  };
  const isEmptyRow = function (row) {
    return row.every(function (v, j) { return blank(v) || (j === spec.checkboxCol - 1 && typeof v === 'boolean'); });
  };

  // 1. The date and lead_id cells only.
  const narrow = withRetry_(function () { return sheet.getRange(2, c0, n, w).getValues(); }, 'read ' + spec.name + ' dates for pruning');
  const kinds = narrow.map(function (r) { return kindOf(r[dateCol - c0], r[idCol - c0]); });
  let top = 0;
  while (top < n && kinds[top] !== 'keep') top++;
  let below = false;
  for (let i = top; i < n && !below; i++) below = kinds[i] !== 'keep';
  if (!top && !below) return; // nothing old, nothing empty: the sheet is not touched (most runs)

  const width = spec.width(sheet);
  const header = spec.header(sheet, width);
  const sameAsNarrow = function (cells, i, dIdx, iIdx) {
    return cellKey(cells[dIdx]) === cellKey(narrow[i][dateCol - c0]) && cellKey(cells[iIdx]) === cellKey(narrow[i][idCol - c0]);
  };

  // 2. The rows to remove are exactly the top `top` rows: read, archive and delete just those.
  if (top && !below) {
    const block = withRetry_(function () { return sheet.getRange(2, 1, top, width).getValues(); }, 'read the old ' + spec.name + ' rows');
    const oldRows = [];
    let doubt = '';
    block.forEach(function (row, i) {
      if (!sameAsNarrow(row, i, dateCol - 1, idCol - 1)) doubt = 'the top rows changed between two reads';
      else if (kinds[i] === 'old') oldRows.push(row);
      else if (!isEmptyRow(row)) doubt = 'a row with no date and no lead_id still holds something';
    });
    if (!doubt) {
      const archive = oldRows.length
        ? archiveChunksVerifiedGs_(spec.name, header, oldRows, commentLogDateRangeLabelGs_(oldRows, dateCol), spec.archiveChunk, true) : [];
      // Checked once more right before the delete: the top rows must still be the ones just archived.
      const again = withRetry_(function () { return sheet.getRange(2, c0, top, w).getValues(); }, 're-check the old ' + spec.name + ' rows');
      if (again.some(function (r, i) { return !sameAsNarrow(r, i, dateCol - c0, idCol - c0); })) {
        Logger.log(spec.name + ' prune: the top rows changed while they were being archived - nothing removed this run; the next run prunes again.');
        return;
      }
      if (top === n && sheet.getMaxRows() <= lastRow) sheet.insertRowsAfter(lastRow, 1); // Sheets will not delete every row below the header
      sheet.deleteRows(2, top); // NOT through withRetry_: retrying a delete that had in fact worked would remove `top` more rows
      commentLogShrinkGs_(sheet, n - top, spec);
      if (archive.length) commitArchiveManifestGs_(spec.name, archive); // the ledger lists the archive only now that its rows are gone
      commentLogPruneDoneGs_(spec, 'top block, one delete', t0, oldRows.length, top - oldRows.length, n - top, archive);
      return;
    }
    Logger.log(spec.name + ' prune: ' + doubt + ' - using the full rewrite instead.');
  }

  // 3. The full rewrite (the old way): rows out of order, or a doubt above.
  const values = withRetry_(function () { return sheet.getRange(2, 1, n, width).getValues(); }, 'read ' + spec.name + ' for pruning');
  const kept = [];
  const oldRows = [];
  let empties = 0;
  values.forEach(function (row) {
    const d = parseIstDayKeyOrDateGs_(row[dateCol - 1]);
    if (d && d < cutoff) oldRows.push(row);
    else if (!d && isEmptyRow(row)) empties++;
    else kept.push(row);
  });
  if (!oldRows.length && !empties) return;
  const archive = oldRows.length
    ? archiveChunksVerifiedGs_(spec.name, header, oldRows, commentLogDateRangeLabelGs_(oldRows, dateCol), spec.archiveChunk, true) : [];
  // The kept rows go to their final place FIRST, then the leftover tail is cleared - never clear-then-write (pruneMovementLog_'s
  // 2026-09-12 incident). The reviewed checkboxes are put back on the kept rows (a setValues of booleans alone shows no box).
  if (kept.length) {
    withRetry_(function () { sheet.getRange(2, 1, kept.length, width).setValues(kept); }, 'rewrite kept ' + spec.name + ' rows');
    if (spec.checkboxCol) {
      withRetry_(function () { sheet.getRange(2, spec.checkboxCol, kept.length, 1).insertCheckboxes(); }, 'restore ' + spec.name + ' reviewed checkboxes');
    }
  }
  if (n > kept.length) {
    withRetry_(function () { sheet.getRange(2 + kept.length, 1, n - kept.length, width).clearContent(); }, 'clear ' + spec.name + ' tail after pruned rewrite');
    // ...then the cleared rows are deleted, so a cleared checkbox cannot leave them behind as empty rows. They hold nothing now,
    // so a failure here loses nothing.
    try {
      if (!kept.length && sheet.getMaxRows() <= lastRow) sheet.insertRowsAfter(lastRow, 1);
      sheet.deleteRows(2 + kept.length, n - kept.length);
    } catch (e) {
      Logger.log(spec.name + ' prune: the cleared tail rows could not be deleted (' + e + ') - they stay as blank rows.');
    }
  }
  commentLogShrinkGs_(sheet, kept.length, spec);
  if (archive.length) commitArchiveManifestGs_(spec.name, archive); // the ledger lists the archive only now that its rows are gone
  commentLogPruneDoneGs_(spec, 'full rewrite', t0, oldRows.length, empties, kept.length, archive);
}

// The declared rows count against the workbook's 10,000,000-cell ceiling even when empty (pruneMovementLog_'s final step): rows
// past the kept ones plus `headroom` are deleted. Reads the row count inside the retry, so a retried delete never removes more.
function commentLogShrinkGs_(sheet, keptCount, spec) {
  const neededRows = 1 + keptCount + spec.headroom;
  withRetry_(function () {
    const maxRows = sheet.getMaxRows();
    if (maxRows > neededRows) sheet.deleteRows(neededRows + 1, maxRows - neededRows);
  }, 'shrink ' + spec.name + ' row allocation');
}

// 'yyyy-MM-dd_to_yyyy-MM-dd' over the rows' dates - the archive file's label - or 'unknown-dates'.
function commentLogDateRangeLabelGs_(rows, dateCol) {
  let min = null, max = null;
  rows.forEach(function (row) {
    const d = parseIstDayKeyOrDateGs_(row[dateCol - 1]);
    if (!d) return;
    const t = d.getTime();
    if (min === null || t < min) min = t;
    if (max === null || t > max) max = t;
  });
  if (min === null) return 'unknown-dates';
  const day = function (t) { return Utilities.formatDate(new Date(t), 'Asia/Kolkata', 'yyyy-MM-dd'); };
  return day(min) + '_to_' + day(max);
}

function commentLogPruneDoneGs_(spec, how, t0, oldCount, emptyCount, keptCount, archive) {
  Logger.log('[timing] ' + spec.name + ' prune (' + how + ') in ' + Math.round((Date.now() - t0) / 100) / 10 + 's: removed ' + oldCount +
    ' row(s) older than ' + spec.retentionDays + ' days' + spec.note +
    (archive.length ? ', archived to ' + archive.length + ' Drive CSV file(s) starting with ' + archive[0].file.getUrl() : '') +
    (emptyCount ? ', and ' + emptyCount + ' empty row(s)' : '') + '. ' + keptCount + ' row(s) kept.');
}

// setValues cannot write past a sheet's grid (EmailLedger.gs has the same guard). The comment-log prunes used to leave room by
// clearing the rows they dropped; since S6 they delete them, so an append adds exactly the rows it needs - never extra, so no
// blank row is left between the data and the next append. Reads the row count inside the retry, so a retry never adds twice.
function commentLogEnsureRowsGs_(sheet, lastNeededRow, name) {
  if (typeof sheet.getMaxRows !== 'function' || typeof sheet.insertRowsAfter !== 'function') return;
  withRetry_(function () {
    const maxRows = sheet.getMaxRows();
    if (lastNeededRow > maxRows) sheet.insertRowsAfter(maxRows, lastNeededRow - maxRows);
  }, 'add rows to ' + name);
}

// Run manually (function dropdown) to prune right now without waiting
// for the next snapshot trigger.
function pruneCommentHistoryNow() {
  pruneCommentHistory_(SpreadsheetApp.getActiveSpreadsheet());
}
