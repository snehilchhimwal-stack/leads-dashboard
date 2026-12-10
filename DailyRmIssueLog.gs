/**
 * Daily RM Issue Log — a nightly (22:50 IST) snapshot of every OPEN lead
 * currently flagged for one of this dashboard's own 5 Operations SLA
 * checks (computeSlaFlags_/primaryIssueGs_, SlaEngine.gs — the SAME
 * checks Operations' own combined view and AllIssuesEmailer.gs use),
 * written one row per flagged lead: which RM, which issue, which lead.
 * Built specifically to answer "which RMs are REPEAT offenders" — not
 * from any single day's or single check's numbers (which can't tell a
 * persistent pattern from a one-off), but from accumulated day-over-day
 * history across all 5 checks at once.
 *
 * SCOPE, DELIBERATELY: only issues this dashboard already tracks (the 5
 * Operations SLA checks) — per explicit instruction, NOT contact-failure
 * rate, mixed-outcome client pairs, or cluster-head pool performance
 * (those are a separate research thread in a different project).
 *
 * DELIBERATELY NOT DEDUPED BY CUSTOMER: AllIssuesEmailer.gs/
 * OvernightEmailer.gs collapse a customer held by 2 RMs into one copy
 * before emailing (so nobody gets double-notified) — this log's whole
 * point is a lead-wise audit trail, so it keeps every copy exactly as it
 * appears in the source tab. A customer split across 2 RMs shows up as 2
 * rows here, correctly attributing the flagged state to EACH RM's own
 * copy.
 *
 * ============================== SETUP ==============================
 * Paste this in as its own file, alongside every other file in this
 * project (Core.gs, SlaEngine.gs, FollowupEngine.gs, EmailInfra.gs,
 * MovementTracker.gs, OvernightEmailer.gs, AllIssuesEmailer.gs,
 * RmHierarchy.gs, RmHierarchy.private.gs, UnmatchedCommentLogger.gs).
 * Run setupDailyRmIssueLog() once from the function dropdown — installs
 * the 22:50 IST daily trigger and creates the "Daily_RM_Issues" sheet
 * tab. Safe to re-run any time (clears any trigger it previously
 * installed before adding the new one, same pattern as every other
 * setupXxx in this project).
 * ================================================================================
 */

const DAILY_RM_ISSUE_LOG_SHEET_ = 'Daily_RM_Issues';
const DAILY_RM_ISSUE_LOG_COLUMNS_ = [
  'date', 'RM', 'region', 'project', 'lead_id', 'client_id', 'issue_key', 'issue_label', 'captured_at',
  // Added 2026-09-01 for the dashboard's Repeat Offenders section — the
  // browser-side leaderboard needs to honor the SAME top-bar Project/
  // Region/TL/Source/Bucket filters everything else does, and this log
  // never carried TL/source/bucket before now. Appended at the end, not
  // inserted — see ensureDailyRmIssueLogSheet_'s self-healing header
  // below on why order matters (same reasoning as
  // MovementTracker.gs's SNAPSHOT_COLUMNS_).
  'TL', 'group_source', 'source_bucket',
  // Added 2026-09-01: date above is the CAPTURE date, not this — needed
  // to tell "flagged tonight" apart from "assigned today" (a much older
  // lead can still be flagged tonight).
  'lead_assigned_at',
];

// Added 2026-09-07 after a real production incident: captureDailyRmIssues
// crashed with "This action would increase the number of cells in the
// workbook above the limit of 10000000 cells" (thrown from the chunked
// setValues() call below — see pruneDailyRmIssueLog_'s own comment for the
// full mechanism, the exact same one MovementTracker.gs's pruneMovementLog_
// already documents/fixes for Movement_Log). This table had NO retention
// at all since it shipped 2026-09-01 — every night's flagged leads were
// appended forever, unlike every other log tab in this project.
//
// 7 days chosen to MATCH Movement_Log's own MOVEMENT_LOG_RETENTION_DAYS,
// not arbitrarily — and deliberately NOT something longer, based on real
// measured volume: this file's own §9.2 incident history (HANDOVER.md)
// documents a single night's capture producing ~26,660 rows. At this
// table's 13 columns, even just 7 days of that volume is
// ~26,660 x 13 x 7 =~ 2.4M cells — and Movement_Log ALONE already uses
// ~5.6M cells at its own 7-day retention (232,607 rows x 24 columns, per
// InteractionHistoryLogger.gs's own measured-scale comment). Those two
// tables together already account for ~8M of the workbook's 10M-cell
// ceiling, before the leads tab itself or any other log tab is counted —
// which is exactly how the ceiling got hit in the first place. A LONGER
// retention here was seriously considered (this table's whole purpose is
// day-over-day pattern history) but rejected: nothing in this codebase
// actually reads Daily_RM_Issues back programmatically —
// reportRmPerformanceNow deliberately reconstructs from Movement_Log
// instead, specifically because this log is violations-only, not a full
// eligibility denominator (see that function's own comment) — so it
// exists purely as a human audit trail, and 7 days (a full work week) is
// a reasonable amount of raw history for that purpose without gambling
// with the shared cell budget again. Raise only after confirming real
// headroom against ALL sheets in the workbook, not just this one.
const DAILY_RM_ISSUE_LOG_RETENTION_DAYS_ = 7;
// Matches MovementTracker.gs's MOVEMENT_LOG_ROW_HEADROOM_ in spirit, but
// NOTE (2026-09-19 fix, second real incident): this constant alone is NOT
// what protects tonight's write anymore. It used to be — pruneDailyRmIssueLog_
// sized the sheet to kept.length + this fixed headroom, pruning ran BEFORE
// rows.length was known, and a real night's volume (~26,660 rows, see
// above) blew straight past a headroom this small, forcing the write to
// expand the sheet's row grid and pushing the WORKBOOK over its ceiling —
// exactly the "again error" incident. pruneDailyRmIssueLog_ now takes an
// explicit incomingRowCount argument (captureDailyRmIssues_ passes
// rows.length, known before pruning runs) and sizes around THAT, so the
// write below never needs to expand the grid at all. This headroom is now
// only a small smoothing buffer on top of an exact calculation, not the
// thing standing between a normal night and a crash.
const DAILY_RM_ISSUE_LOG_ROW_HEADROOM_ = 5000;

function ensureDailyRmIssueLogSheet_(ss) {
  let sheet = ss.getSheetByName(DAILY_RM_ISSUE_LOG_SHEET_);
  if (!sheet) {
    sheet = ss.insertSheet(DAILY_RM_ISSUE_LOG_SHEET_);
    sheet.getRange(1, 1, 1, DAILY_RM_ISSUE_LOG_COLUMNS_.length).setValues([DAILY_RM_ISSUE_LOG_COLUMNS_]);
    sheet.setFrozenRows(1);
    return sheet;
  }
  // Self-heal, same pattern as ensureMovementLogSheet_/ensureSlaHistorySheet_
  // — append whatever header columns are missing rather than requiring an
  // exact pre-built match, so a sheet created before TL/group_source/
  // source_bucket existed still ends up with every column this script
  // (and the dashboard's own fetch) expects.
  const lastCol = sheet.getLastColumn();
  const existingHeaders = lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  const existingSet = {};
  existingHeaders.forEach(function (h) { existingSet[String(h || '').trim()] = true; });
  const missing = DAILY_RM_ISSUE_LOG_COLUMNS_.filter(function (h) { return !existingSet[h]; });
  if (missing.length) {
    sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
  }
  return sheet;
}

/**
 * Trigger entry point (installed by setupDailyRmIssueLog — same function
 * name the trigger targets, so renaming the real body below needs no
 * trigger re-registration). Same crash-alerts-ops-then-rethrows wrapper
 * as every other unattended entry point in this project
 * (sendAllIssuesEmails, sendOvernightMorningEmails,
 * sendOvernightFollowupEmails) — a silent total failure here would mean
 * a missing night's data with no signal to anyone, and this log's whole
 * value is an unbroken day-over-day series.
 */
function captureDailyRmIssues() {
  try {
    captureDailyRmIssues_();
  } catch (e) {
    // The write is chunked, so a crash can leave PART of tonight written (DR-12, 2026-10-13: this used to say "no rows were
    // written"). A re-run the same night completes it - see DAILY_RM_ISSUE_DONE_PROPERTY_.
    notifyOpsAlertGs_('captureDailyRmIssues crashed — tonight\'s RM issue log was NOT fully captured', [
      'captureDailyRmIssues threw before completing, so tonight\'s rows are missing or only partly written.',
      'Run captureDailyRmIssuesNow() again tonight (IST) to complete it: it appends only the leads not yet written.',
      'Error: ' + (e && e.stack ? e.stack : e),
    ]);
    throw e;
  }
}

// Completion marker (DR-03, 2026-10-13). The guard used to be "any row dated today exists", so a night whose chunked write died
// part-way could never be completed: every re-run saw today's first rows and skipped. Now the LAST step of a capture records today's
// IST day key in this Script Property, and only that marker means "tonight is done". Without it, a re-run appends only the lead_ids
// tonight's partial rows do not already hold (append-only, chosen over "clear today's rows and rewrite": it never deletes a row, so
// it cannot reintroduce the clear-then-write data loss the prunes were rebuilt to avoid, and a rerun that dies too still only adds).
const DAILY_RM_ISSUE_DONE_PROPERTY_ = 'DAILY_RM_ISSUE_DONE';

function dailyRmIssueDoneDayGs_() {
  try {
    if (typeof PropertiesService === 'undefined') return '';
    return String(PropertiesService.getScriptProperties().getProperty(DAILY_RM_ISSUE_DONE_PROPERTY_) || '');
  } catch (e) {
    Logger.log('Could not read ' + DAILY_RM_ISSUE_DONE_PROPERTY_ + ' (' + e + ') - falling back to the per-lead check.');
    return '';
  }
}

function markDailyRmIssueDoneGs_(dayKey) {
  if (typeof PropertiesService === 'undefined') return;
  withRetry_(function () { PropertiesService.getScriptProperties().setProperty(DAILY_RM_ISSUE_DONE_PROPERTY_, dayKey); }, 'record ' + DAILY_RM_ISSUE_DONE_PROPERTY_);
}

// Every row is written by POSITION in DAILY_RM_ISSUE_LOG_COLUMNS_ order, and ensureDailyRmIssueLogSheet_ only ever APPENDS missing
// headers - so a header that was hand-reordered (or a column inserted) would silently put every value under the wrong heading.
// Returns '' when the first DAILY_RM_ISSUE_LOG_COLUMNS_.length headers match exactly, else a description of the first mismatch
// (DR-11, 2026-10-13). Extra columns AFTER ours are allowed (nothing writes there).
function dailyRmIssueHeaderMisalignmentGs_(logSheet) {
  const lastCol = logSheet.getLastColumn();
  const header = lastCol > 0 ? withRetry_(function () { return logSheet.getRange(1, 1, 1, lastCol).getValues()[0]; }, 'read Daily_RM_Issues header for alignment check') : [];
  for (let i = 0; i < DAILY_RM_ISSUE_LOG_COLUMNS_.length; i++) {
    const got = String(header[i] === null || header[i] === undefined ? '' : header[i]).trim();
    if (got !== DAILY_RM_ISSUE_LOG_COLUMNS_[i]) {
      return 'column ' + (i + 1) + ' is "' + got + '", expected "' + DAILY_RM_ISSUE_LOG_COLUMNS_[i] + '" (expected order: ' + DAILY_RM_ISSUE_LOG_COLUMNS_.join(', ') + ')';
    }
  }
  return '';
}

// The manual tools' version of the check above: refuse to write rather than misplace values.
function assertDailyRmIssueHeaderAlignedGs_(logSheet) {
  const problem = dailyRmIssueHeaderMisalignmentGs_(logSheet);
  if (problem) throw new Error('Daily_RM_Issues header is out of order - refusing to write: ' + problem);
}

// lead_id -> true for every row already dated `dayKey` (a partly written night, DR-03). Reads only columns A..E (date..lead_id).
function dailyRmIssueLeadIdsForDayGs_(logSheet, dayKey) {
  const out = { count: 0, ids: {} };
  const lastRow = logSheet.getLastRow();
  if (lastRow < 2) return out;
  const leadIdx = DAILY_RM_ISSUE_LOG_COLUMNS_.indexOf('lead_id');
  withRetry_(function () { return logSheet.getRange(2, 1, lastRow - 1, leadIdx + 1).getValues(); }, 'read Daily_RM_Issues for idempotency check')
    .forEach(function (r) {
      if (dailyRmIssueDateKeyGs_(r[0]) !== dayKey) return;
      out.count++;
      const id = String(r[leadIdx] === null || r[leadIdx] === undefined ? '' : r[leadIdx]).trim();
      if (id) out.ids[id] = true;
    });
  return out;
}

function captureDailyRmIssues_() {
  const lap = timingLapGs_('Daily_RM_Issues capture'); // measurement only (M1)
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const todayKey = istDayKeyGs_(now);

  const logSheet = ensureDailyRmIssueLogSheet_(ss);

  // Header order check FIRST (DR-11): a misordered header would put tonight's values under the wrong headings. Alert and stop
  // without writing; returning (not throwing) keeps it to this one alert instead of a second "crashed" one from the wrapper.
  const headerProblem = dailyRmIssueHeaderMisalignmentGs_(logSheet);
  if (headerProblem) {
    notifyOpsAlertGs_('captureDailyRmIssues stopped — Daily_RM_Issues header is out of order', [
      'Tonight\'s RM issue log was NOT captured, because rows are written by column position and the header does not match.',
      headerProblem,
      'Put the header back in that order (move columns, do not rename), then run captureDailyRmIssuesNow().',
    ]);
    Logger.log('Skipping capture - Daily_RM_Issues header is out of order: ' + headerProblem);
    return;
  }

  // Idempotency guard next — needs neither pruning nor tonight's rows, so
  // a double-fire (or a manual re-run the same night) bails out as cheaply
  // as possible instead of paying for a full company scan and a prune pass
  // first. The completion marker decides (DR-03, see DAILY_RM_ISSUE_DONE_PROPERTY_);
  // rows dated today without it are a partly written night, completed below.
  if (dailyRmIssueDoneDayGs_() === todayKey) {
    Logger.log('Skipping capture — tonight (' + todayKey + ') is already fully captured (' + DAILY_RM_ISSUE_DONE_PROPERTY_ + ').');
    return;
  }
  const partial = dailyRmIssueLeadIdsForDayGs_(logSheet, todayKey);
  lap('ensure sheet + header check + done-marker + partial-night ids', partial.count + ' row(s) already written tonight');
  if (partial.count) Logger.log('Daily_RM_Issues already holds ' + partial.count + ' row(s) dated ' + todayKey + ' without a completion marker - completing tonight with the missing leads only.');

  // Free Movement_Log's stale rows/grid BEFORE the scan or any write (2026-09-25, 3rd 10M-cell incident):
  // snapshotOpenLeads_ prunes only AFTER its own write, so once it starts failing nothing ever shrinks it.
  try {
    pruneMovementLog_(ss);
  } catch (e) {
    Logger.log('Up-front Movement_Log prune failed (capture continues): ' + e);
  }
  lap('up-front Movement_Log prune (pruneMovementLog_)');

  const { colIndex, dataRows } = readLeadsTab_(ss);
  const movementMaps = withRetry_(function () { return buildMovementLogMapsGs_(ss, now); }, 'buildMovementLogMapsGs_');
  const baselineMap = movementMaps.baselineMap;
  lap('read leads tab + Movement_Log maps', (dataRows ? dataRows.length : 0) + ' lead rows');

  const captureAtValue = Utilities.formatDate(now, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss');
  const rows = [];
  dataRows.forEach(function (row) {
    const leadId = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!leadId) return;
    const stage = String(getVal_(row, colIndex, 'current_stage') || '').trim();
    const closingReason = getVal_(row, colIndex, 'closing_reason');
    const leadClosingReason = getVal_(row, colIndex, 'lead_closing_reason');
    if (!isOpenLead_(stage, closingReason, leadClosingReason)) return; // closed — no issue to log

    if (partial.ids[leadId]) return; // already written by tonight's earlier, interrupted run (DR-03)

    const flags = computeSlaFlags_(row, colIndex, now, baselineMap);
    const issue = primaryIssueGs_(flags); // same priority order Operations' own combined view uses
    if (!issue) return; // open, in scope, but flagged for nothing right now

    const RM = String(getVal_(row, colIndex, 'RM') || '').trim() || 'Unassigned';
    rows.push([
      todayKey, RM, getVal_(row, colIndex, 'region'), getVal_(row, colIndex, 'project'),
      leadId, getVal_(row, colIndex, 'client_id'), issue.key, issue.label, captureAtValue,
      getVal_(row, colIndex, 'TL'), getVal_(row, colIndex, 'group_source'), getVal_(row, colIndex, 'source_bucket'),
      getVal_(row, colIndex, 'lead_assigned_at'),
    ]);
  });

  // Prune NOW, knowing exactly how many rows tonight needs — the actual
  // fix for the 2026-09-19 recurrence of the "10,000,000 cells" crash.
  // Pruning used to run before rows.length was known and sized the sheet
  // to kept.length + a small fixed HEADROOM alone; a real night's volume
  // (~26,660 rows) blew past that headroom, forcing the write below to
  // expand the sheet's row grid — the exact operation that pushed the
  // WORKBOOK over its ceiling. Passing rows.length lets
  // pruneDailyRmIssueLog_ size the sheet to fit kept + tonight's rows
  // exactly, so the write below never needs to grow the grid at all.
  // Runs on a quiet night too (rows.length 0): returning before it, as this
  // used to, skipped the retention prune on every night with nothing flagged
  // (DR-04, 2026-10-13).
  lap('scan leads + build tonight\'s rows', rows.length + ' row(s)');
  pruneDailyRmIssueLog_(ss, rows.length, { colIndex: colIndex, dataRows: dataRows });
  lap('prune step overall (pruneDailyRmIssueLog_, itemised in its own [timing] lines)');

  if (!rows.length) {
    Logger.log('No ' + (partial.count ? 'further ' : '') + 'open leads currently flagged for any SLA issue — nothing to log tonight.');
    markDailyRmIssueDoneGs_(todayKey);
    lap.total('nothing to write tonight');
    return;
  }

  // Chunked, text-formatted, read-back-verified write - see writeDailyRmIssueRowsGs_. This function scans the whole company every
  // night by design (see this file's own header), so its write is comparably large every single night — a real production incident
  // (2026-09-01: a 475s run wrote zero rows, most likely a single oversized setValues() call failing non-transiently) showed that a
  // one-shot write makes an all-or-nothing failure the norm. Chunking means a failure partway through loses only the rows after the
  // failed chunk, and the completion marker below (DR-03) lets a re-run add exactly those.
  writeDailyRmIssueRowsGs_(logSheet, rows, 'capture-write');
  lap('capture write overall (writeDailyRmIssueRowsGs_, itemised in its own [timing] lines)');
  markDailyRmIssueDoneGs_(todayKey); // only after the last chunk and its read-back
  const rmCount = new Set(rows.map(function (r) { return r[1]; })).size;
  Logger.log('Captured ' + rows.length + ' flagged lead(s) across ' + rmCount + ' RM(s) for ' + todayKey + (partial.count ? ' (completing a partly written night)' : '') + '.');
  lap('mark done');
  lap.total(rows.length + ' row(s) written');
}

// Appends `rows` (DAILY_RM_ISSUE_LOG_COLUMNS_ order) below the sheet's last row. Shared by the nightly capture and both Movement_Log
// backfills (DR-06/DR-07, 2026-10-13: the backfills used to write one unchunked setValues() with plain Date cells and no grid sizing).
//   1. Grows the row grid FIRST when the rows would not fit, so a workbook at its 10M-cell ceiling fails here, before any row is
//      written, instead of mid-write (a no-op for the capture, whose prune already sized the grid).
//   2. Date cells become IST text and the target date columns are formatted as text (email audit P18c).
//   3. BACKFILL_CHUNK_SIZE_ chunks, each with withRetry_.
//   4. The date columns are read back and re-written if blank (reassertDateColumnsGs_, recorded under `phase`).
function writeDailyRmIssueRowsGs_(logSheet, rows, phase) {
  if (!rows.length) return;
  const lap = timingLapGs_('Daily_RM_Issues write (' + phase + ')'); // measurement only (M1)
  const firstWriteRow = logSheet.getLastRow() + 1;
  const neededRows = firstWriteRow - 1 + rows.length;
  const maxRows = logSheet.getMaxRows();
  if (maxRows < neededRows) logSheet.insertRowsAfter(maxRows, neededRows - maxRows);
  lap('grid check (insertRowsAfter only if short)', maxRows < neededRows ? 'grew the grid by ' + (neededRows - maxRows) + ' row(s)' : 'grid already big enough');
  // Date cells go in as text (see dailyRmIssueTextCellGs_): written as dates they were lost for all but the last chunk.
  dailyRmIssueTextRowsGs_(rows);
  setDailyRmIssueTextFormatGs_(logSheet, firstWriteRow, rows.length);
  lap('text-format rows + date columns');
  let startRow = firstWriteRow;
  for (let i = 0; i < rows.length; i += BACKFILL_CHUNK_SIZE_) {
    const chunk = rows.slice(i, i + BACKFILL_CHUNK_SIZE_);
    withRetry_(function () { logSheet.getRange(startRow, 1, chunk.length, chunk[0].length).setValues(chunk); }, 'write Daily_RM_Issues chunk (' + phase + ', rows ' + i + '-' + (i + chunk.length) + ')');
    startRow += chunk.length;
  }
  // Read the date columns back and re-write any cell that came back blank (email audit P18, 2026-10-08): the rows must keep
  // the date they were written with. Nothing is emailed; a repair is recorded in DAILY_RM_ISSUE_DIAG.
  lap('chunked setValues', rows.length + ' row(s)');
  reassertDateColumnsGs_(logSheet, firstWriteRow, rows, DAILY_RM_ISSUE_DATE_COLS_, phase);
  lap('date re-check (reassertDateColumnsGs_)');
  lap.total();
}

function captureDailyRmIssuesNow() { captureDailyRmIssues_(); }

// ==================== Date integrity (email audit P18, 2026-10-08) ====================
// From 2026-10-02 the nightly prune archived ~600 KB of undated rows every night, filed as "unknown-dates": the `date`,
// `captured_at` and `lead_assigned_at` cells of those rows (the three Date-typed columns) read back blank, and the prune treated a
// blank date as "older than the window". Cause not yet identified (the tab holds no undated row during the day), so this is
// defence in depth: (1) after every write the date columns are read back and re-written if a cell came back blank,
// (2) the prune never drops a row for lack of a date - it gives the row one first, and (3) what was seen is recorded in the
// DAILY_RM_ISSUE_DIAG Script Property. showDailyRmIssueDiagNow() prints it.
const DAILY_RM_ISSUE_DATE_COLS_ = [0, 8, 12]; // date, captured_at, lead_assigned_at
const DAILY_RM_ISSUE_DIAG_PROPERTY_ = 'DAILY_RM_ISSUE_DIAG';

// 'yyyy-MM-dd' (IST) for a date cell - a real Date, or a string that starts with that shape - or '' when it cannot be read.
function dailyRmIssueDateKeyGs_(cell) {
  if (cell instanceof Date) return isNaN(cell.getTime()) ? '' : istDayKeyGs_(cell);
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(cell === null || cell === undefined ? '' : cell).trim());
  return m ? m[1] : '';
}

// Gives every row of `values` whose date cell cannot be read a date, in place (row[0] becomes the 'yyyy-MM-dd' string). Order: the
// row's own captured_at; else the nearest FOLLOWING row that has a date (a block of undated rows sits just before the next night's
// rows, and a later date can only keep a row longer, never drop it early); else the nearest PRECEDING one; else todayKey. Returns
// { rows, blank, fromCapturedAt, fromNeighbour, fromToday, blocks: [{row, len}] (first 5), sampleLeadIds, indexes }.
function repairDailyRmIssueDatesGs_(values, todayKey) {
  const capIdx = DAILY_RM_ISSUE_LOG_COLUMNS_.indexOf('captured_at');
  const leadIdx = DAILY_RM_ISSUE_LOG_COLUMNS_.indexOf('lead_id');
  const keys = values.map(function (row) { return dailyRmIssueDateKeyGs_(row[0]); });
  const indexes = [];
  keys.forEach(function (k, i) { if (!k) indexes.push(i); });
  const out = { rows: values.length, blank: indexes.length, fromCapturedAt: 0, fromNeighbour: 0, fromToday: 0, blocks: [], sampleLeadIds: [], indexes: indexes };
  if (!indexes.length) return out;

  indexes.forEach(function (i) {
    const k = dailyRmIssueDateKeyGs_(values[i][capIdx]);
    if (k) { keys[i] = k; out.fromCapturedAt++; }
  });
  const following = new Array(values.length);
  let next = '';
  for (let i = values.length - 1; i >= 0; i--) { if (keys[i]) next = keys[i]; following[i] = next; }
  const preceding = new Array(values.length);
  let prev = '';
  for (let i = 0; i < values.length; i++) { if (keys[i]) prev = keys[i]; preceding[i] = prev; }
  const resolved = keys.slice();
  indexes.forEach(function (i) {
    if (keys[i]) return;
    const k = following[i] || preceding[i];
    if (k) { resolved[i] = k; out.fromNeighbour++; } else { resolved[i] = todayKey; out.fromToday++; }
  });
  indexes.forEach(function (i) { values[i][0] = resolved[i]; });

  let runStart = 0;
  while (runStart < indexes.length && out.blocks.length < 5) {
    let runEnd = runStart;
    while (runEnd + 1 < indexes.length && indexes[runEnd + 1] === indexes[runEnd] + 1) runEnd++;
    out.blocks.push({ row: indexes[runStart] + 2, len: runEnd - runStart + 1 });
    runStart = runEnd + 1;
  }
  indexes.slice(0, 3).forEach(function (i) { out.sampleLeadIds.push(String(values[i][leadIdx])); });
  return out;
}

// Writes one column of the given rows back to the sheet as TEXT, in ONE write spanning the first to the last changed row (the rows in
// between are re-written with their own current value), then re-asserts it. `indexes` are the 0-based indexes in `values` of the
// changed rows, ascending. One write, not one per contiguous run: the first version wrote run by run and a scattered ~10,000-row refill
// took over six minutes (2026-10-08) - the nightly prune would have spent its time there before the capture's own write.
// Used for the repaired date cells (column A) and the refilled lead_assigned_at cells.
function persistDailyRmIssueColumnGs_(logSheet, values, indexes, colIdx, phase) {
  if (!indexes.length) return;
  const first = indexes[0];
  const last = indexes[indexes.length - 1];
  const span = values.slice(first, last + 1);
  span.forEach(function (r) { r[colIdx] = dailyRmIssueTextCellGs_(r[colIdx], colIdx); });
  const range = logSheet.getRange(2 + first, colIdx + 1, span.length, 1);
  if (typeof range.setNumberFormat === 'function') range.setNumberFormat('@');
  withRetry_(function () { range.setValues(span.map(function (r) { return [r[colIdx]]; })); }, 'write repaired Daily_RM_Issues column ' + (colIdx + 1));
  reassertDateColumnsGs_(logSheet, 2 + first, span, [colIdx], phase);
}

// Writes the repaired date cells (column A only) back to the sheet.
function persistRepairedDailyRmIssueDatesGs_(logSheet, values, indexes) {
  persistDailyRmIssueColumnGs_(logSheet, values, indexes, 0, 'prune-repair');
}

// The three Date-typed columns are WRITTEN AS TEXT (email audit P18c, 2026-10-08). Writing them as dates lost them: on 2026-10-08 the
// nightly capture (~10,000 rows, in 5,000-row chunks) kept the date, captured_at and lead_assigned_at of only its last, small chunk (505
// rows) and the rest read back blank, and a single refilled lead_assigned_at written as a Date read back blank too, while the same
// value written as text in a plain-text column stuck every time. So Date cells are converted to IST text before every write
// (dailyRmIssueTextCellGs_) and the target range is formatted as plain text first (setDailyRmIssueTextFormatGs_). Every reader of this
// tab already accepts either shape (dailyRmIssueDateKeyGs_, the capture's idempotency check).
function dailyRmIssueTextCellGs_(v, colIdx) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, 'Asia/Kolkata', colIdx === 0 ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm:ss');
  return v;
}

// Converts the Date cells of columns A, I and M of every row to IST text, in place. Returns the rows.
function dailyRmIssueTextRowsGs_(rows) {
  rows.forEach(function (r) {
    DAILY_RM_ISSUE_DATE_COLS_.forEach(function (ci) { if (r.length > ci) r[ci] = dailyRmIssueTextCellGs_(r[ci], ci); });
  });
  return rows;
}

// Formats columns A, I and M of `numRows` rows from `startRow` as plain text, so a value written there stays the literal text. Fail-open.
function setDailyRmIssueTextFormatGs_(sheet, startRow, numRows) {
  if (!numRows) return;
  try {
    DAILY_RM_ISSUE_DATE_COLS_.forEach(function (ci) {
      const range = sheet.getRange(startRow, ci + 1, numRows, 1);
      if (typeof range.setNumberFormat === 'function') range.setNumberFormat('@');
    });
  } catch (e) {
    Logger.log('Could not format the Daily_RM_Issues date columns as text (' + e + ') - the write-back check still applies.');
  }
}

// Reads the given columns of the rows just written (startRow..) back and re-writes any column that came back blank where `rows` had
// a value. If a plain re-write still reads back blank, that column's cells are stored as TEXT (setNumberFormat('@') with an IST
// string), which Sheets cannot mistake for a date. Returns { checked, blankFound, rewrittenCols, escalatedCols }; anything found
// is recorded (recordDailyRmIssueDiagGs_) and nothing is emailed.
function reassertDateColumnsGs_(sheet, startRow, rows, colIdxs, phase) {
  const result = { checked: rows.length, blankFound: 0, rewrittenCols: [], escalatedCols: [] };
  if (!rows.length) return result;
  const isBlank = function (c) { return c === '' || c === null || c === undefined || (c instanceof Date && isNaN(c.getTime())); };
  colIdxs.forEach(function (ci) {
    if (!rows.some(function (r) { return !isBlank(r[ci]); })) return;
    const readBack = function () {
      return withRetry_(function () { return sheet.getRange(startRow, ci + 1, rows.length, 1).getValues(); }, 'read back Daily_RM_Issues column ' + (ci + 1));
    };
    const lostIn = function (actual) {
      let n = 0;
      rows.forEach(function (r, i) { if (!isBlank(r[ci]) && isBlank(actual[i][0])) n++; });
      return n;
    };
    let lost = lostIn(readBack());
    if (!lost) return;
    result.blankFound += lost;
    withRetry_(function () { sheet.getRange(startRow, ci + 1, rows.length, 1).setValues(rows.map(function (r) { return [r[ci]]; })); }, 'rewrite Daily_RM_Issues column ' + (ci + 1));
    result.rewrittenCols.push(ci);
    lost = lostIn(readBack());
    if (!lost) return;
    const range = sheet.getRange(startRow, ci + 1, rows.length, 1);
    if (typeof range.setNumberFormat !== 'function') return;
    range.setNumberFormat('@');
    const asText = function (v) {
      if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Kolkata', ci === 0 ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm:ss');
      return String(v === null || v === undefined ? '' : v);
    };
    withRetry_(function () { range.setValues(rows.map(function (r) { return [asText(r[ci])]; })); }, 'rewrite Daily_RM_Issues column ' + (ci + 1) + ' as text');
    result.escalatedCols.push(ci);
  });
  if (result.blankFound) {
    result.phase = phase || 'write-verify';
    result.startRow = startRow;
    recordDailyRmIssueDiagGs_(result);
  }
  return result;
}

// Keeps the last 4 observations in the DAILY_RM_ISSUE_DIAG Script Property and logs the latest. Fail-open, never emails.
function recordDailyRmIssueDiagGs_(diag) {
  const rec = {};
  Object.keys(diag).forEach(function (k) { if (k !== 'indexes') rec[k] = diag[k]; });
  rec.at = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss') + ' IST';
  Logger.log('[Daily_RM_Issues date integrity] ' + JSON.stringify(rec));
  try {
    if (typeof PropertiesService === 'undefined') return;
    const props = PropertiesService.getScriptProperties();
    let history = [];
    try { history = JSON.parse(props.getProperty(DAILY_RM_ISSUE_DIAG_PROPERTY_) || '[]'); } catch (parseErr) { history = []; }
    if (!Array.isArray(history)) history = [];
    history.push(rec);
    props.setProperty(DAILY_RM_ISSUE_DIAG_PROPERTY_, JSON.stringify(history.slice(-4)));
  } catch (e) {
    Logger.log('Could not store the Daily_RM_Issues date-integrity record: ' + e);
  }
}

// Prints what the date-integrity checks last saw (Run from the editor; log-only).
function showDailyRmIssueDiagNow() {
  const raw = PropertiesService.getScriptProperties().getProperty(DAILY_RM_ISSUE_DIAG_PROPERTY_);
  Logger.log(raw || '(nothing recorded - no undated row and no blank write-back has been seen since this was deployed)');
}

// ==================== lead_assigned_at refill (email audit P18, 2026-10-08) ====================
// On 2026-10-08 only 505 of the 505 rows of the newest night kept their `lead_assigned_at`, against 75 of 674 the night before, 5 of 41
// the night before that and 0 of 2 four nights back - the cell is lost AFTER the row is written (the Leads tab and Movement_Log have it
// for every lead). So after every prune, any row still without it is filled from the lead's own record: the Movement_Log snapshot of
// the row's day (what the lead looked like that night), else the Leads tab today, else the lead's latest Movement_Log snapshot. Fill
// only: a cell that already has a value is never touched, and a lead with no source stays blank.
const DAILY_RM_ISSUE_ASSIGNED_COL_ = 12; // lead_assigned_at (0-based) - one of DAILY_RM_ISSUE_DATE_COLS_

function dailyRmIssueBlankCellGs_(c) {
  return c === '' || c === null || c === undefined || (c instanceof Date && isNaN(c.getTime()));
}

// The sources a refill can use: { leads: {leadId: value}, movementByDay: {'leadId|yyyy-MM-dd': value}, movementLatest: {leadId: value} }.
// `leadsRead` ({colIndex, dataRows}) is the caller's own read of the Leads tab when it has one (the nightly capture does), so it is not
// read twice. Each source is optional: one that cannot be read is logged and skipped.
function buildAssignedAtLookupsGs_(ss, leadsRead) {
  const out = { leads: {}, movementByDay: {}, movementLatest: {}, leadsOk: false, movementOk: false };
  try {
    const lr = leadsRead || readLeadsTab_(ss);
    lr.dataRows.forEach(function (row) {
      const id = String(getVal_(row, lr.colIndex, 'lead_id') || '').trim();
      const v = getVal_(row, lr.colIndex, 'lead_assigned_at');
      if (id && !dailyRmIssueBlankCellGs_(v)) out.leads[id] = v;
    });
    out.leadsOk = true;
  } catch (e) {
    Logger.log('lead_assigned_at refill: the Leads tab could not be read (' + e + ') - using Movement_Log only.');
  }
  try {
    const mlSheet = ss.getSheetByName(MOVEMENT_LOG_SHEET);
    if (mlSheet) {
      const d = _readMovementLogColumnsGs_(mlSheet, ['snapshot_at', 'lead_id', 'lead_assigned_at']);
      if (d.rowCount && d.idx.snapshot_at !== -1 && d.idx.lead_id !== -1 && d.idx.lead_assigned_at !== -1) {
        const dayAtMs = {};
        const latestAtMs = {};
        const dayKeyByMs = {}; // snapshots share a handful of timestamps - format each once, not per row
        for (let i = 0; i < d.rowCount; i++) {
          const ts = d.cols.snapshot_at[i][0];
          if (!(ts instanceof Date)) continue;
          const id = String(d.cols.lead_id[i][0] || '').trim();
          const v = d.cols.lead_assigned_at[i][0];
          if (!id || dailyRmIssueBlankCellGs_(v)) continue;
          const ms = ts.getTime();
          if (dayKeyByMs[ms] === undefined) dayKeyByMs[ms] = istDayKeyGs_(ts);
          const dayKey = id + '|' + dayKeyByMs[ms];
          if (dayAtMs[dayKey] === undefined || ms > dayAtMs[dayKey]) { dayAtMs[dayKey] = ms; out.movementByDay[dayKey] = v; }
          if (latestAtMs[id] === undefined || ms > latestAtMs[id]) { latestAtMs[id] = ms; out.movementLatest[id] = v; }
        }
        out.movementOk = true;
      }
    }
  } catch (e) {
    Logger.log('lead_assigned_at refill: Movement_Log could not be read (' + e + ') - using the Leads tab only.');
  }
  return out;
}

// Fills the blank lead_assigned_at of `values` in place from `lookups` (buildAssignedAtLookupsGs_). Returns
// { rows, blank, filled, fromMovementDay, fromLeads, fromMovementLatest, noSource, indexes } - `blank` counts rows with a lead id and no value.
function refillDailyRmIssueAssignedAtGs_(values, lookups) {
  const leadIdx = DAILY_RM_ISSUE_LOG_COLUMNS_.indexOf('lead_id');
  const asIdx = DAILY_RM_ISSUE_ASSIGNED_COL_;
  const out = { rows: values.length, blank: 0, filled: 0, fromMovementDay: 0, fromLeads: 0, fromMovementLatest: 0, noSource: 0, indexes: [] };
  values.forEach(function (row, i) {
    if (row.length <= asIdx || !dailyRmIssueBlankCellGs_(row[asIdx])) return;
    const id = String(row[leadIdx] === null || row[leadIdx] === undefined ? '' : row[leadIdx]).trim();
    if (!id) return;
    out.blank++;
    let v = lookups.movementByDay[id + '|' + dailyRmIssueDateKeyGs_(row[0])];
    let src = 'day';
    if (dailyRmIssueBlankCellGs_(v)) { v = lookups.leads[id]; src = 'leads'; }
    if (dailyRmIssueBlankCellGs_(v)) { v = lookups.movementLatest[id]; src = 'latest'; }
    if (dailyRmIssueBlankCellGs_(v)) { out.noSource++; return; }
    row[asIdx] = v;
    out.filled++;
    out.indexes.push(i);
    if (src === 'day') out.fromMovementDay++; else if (src === 'leads') out.fromLeads++; else out.fromMovementLatest++;
  });
  return out;
}

// True when at least one row has a lead id and no lead_assigned_at - the cheap in-memory test that decides whether the lookups are built.
function dailyRmIssueNeedsAssignedAtGs_(values) {
  const leadIdx = DAILY_RM_ISSUE_LOG_COLUMNS_.indexOf('lead_id');
  const asIdx = DAILY_RM_ISSUE_ASSIGNED_COL_;
  return values.some(function (row) {
    return row.length > asIdx && dailyRmIssueBlankCellGs_(row[asIdx]) && String(row[leadIdx] === null || row[leadIdx] === undefined ? '' : row[leadIdx]).trim() !== '';
  });
}

// Console-callable (function dropdown -> Run): fills every blank lead_assigned_at in Daily_RM_Issues right now instead of waiting for the
// next prune. Additive - only blank cells are written. Logs the counts and returns them.
function refillDailyRmIssueAssignedAtNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const logSheet = ss.getSheetByName(DAILY_RM_ISSUE_LOG_SHEET_);
  if (!logSheet || logSheet.getLastRow() < 2) { Logger.log('Daily_RM_Issues is empty - nothing to refill.'); return null; }
  const lastCol = logSheet.getLastColumn();
  const values = withRetry_(function () { return logSheet.getRange(2, 1, logSheet.getLastRow() - 1, lastCol).getValues(); }, 'read Daily_RM_Issues for refill');
  if (!dailyRmIssueNeedsAssignedAtGs_(values)) { Logger.log('Every Daily_RM_Issues row already has a lead_assigned_at - nothing to refill.'); return null; }
  const refill = refillDailyRmIssueAssignedAtGs_(values, buildAssignedAtLookupsGs_(ss, null));
  if (refill.filled) persistDailyRmIssueColumnGs_(logSheet, values, refill.indexes, DAILY_RM_ISSUE_ASSIGNED_COL_, 'refill-now');
  Logger.log('lead_assigned_at refill: ' + refill.blank + ' blank, ' + refill.filled + ' filled (' + refill.fromMovementDay + ' from that day\'s Movement_Log snapshot, ' +
    refill.fromLeads + ' from the Leads tab, ' + refill.fromMovementLatest + ' from the latest Movement_Log snapshot), ' + refill.noSource + ' with no source.');
  return refill;
}

// Rewrites the whole data range with only rows newer than the retention
// window — same "rewrite, don't delete individual rows out from under a
// shifting range" approach as MovementTracker.gs's pruneMovementLog_, and
// the SAME reason for the deleteRows step below: clearContent() only
// empties cell VALUES, it does not shrink the sheet's actual row
// allocation (getMaxRows()), and the workbook's 10,000,000-cell cap is on
// the declared grid size (rows x columns, summed across every tab in the
// workbook), not on cells that hold real content. Without the deleteRows
// step this sheet's row count only ever grows, ratcheting the whole
// workbook toward that ceiling forever even once the actual DATA here is
// bounded by DAILY_RM_ISSUE_LOG_RETENTION_DAYS_ — this is exactly the gap
// that let captureDailyRmIssues_ crash with "This action would increase
// the number of cells in the workbook above the limit of 10000000 cells"
// (2026-09-06 production incident): this table had no pruning of any kind
// from the day it shipped (2026-09-01) until this fix.
//
// The `date` column here is written as a plain 'yyyy-MM-dd' STRING
// (todayKey), not a Date object — but Sheets can silently auto-convert a
// date-shaped string into a real Date-typed cell on write (the same
// gotcha UnmatchedCommentLogger.gs's dedupeUnmatchedCommentsNow exists to
// recover from for comment_at), so a cell here can read back as EITHER
// type depending on how it happened to be written. The cutoff comparison
// below normalizes both shapes (dailyRmIssueDateKeyGs_), the same way
// captureDailyRmIssues_'s own idempotency check does, rather than assuming one.
function pruneDailyRmIssueLog_(ss, incomingRowCount, leadsRead) {
  incomingRowCount = incomingRowCount || 0;
  const lap = timingLapGs_('Daily_RM_Issues prune'); // measurement only (M1)
  const logSheet = ss.getSheetByName(DAILY_RM_ISSUE_LOG_SHEET_);
  if (!logSheet) return;
  const lastRow = logSheet.getLastRow();
  // An empty tab still gets its grid sized (DR-05, 2026-10-13): returning here skipped the sizing below, so a tab emptied by hand
  // kept its whole old allocation, and the first night after it had to grow the grid inside the write - the 10M-cell failure mode.
  if (lastRow < 2) { sizeDailyRmIssueGridGs_(logSheet, 0, incomingRowCount); lap('grid sizing (empty tab)'); return; }
  const lastCol = logSheet.getLastColumn();
  const values = withRetry_(function () { return logSheet.getRange(2, 1, lastRow - 1, lastCol).getValues(); }, 'read Daily_RM_Issues for pruning');
  lap('read the whole tab', values.length + ' row(s)');
  const cutoffKey = istDayKeyGs_(new Date(Date.now() - DAILY_RM_ISSUE_LOG_RETENTION_DAYS_ * 24 * 60 * 60 * 1000));
  // A row whose date cell could not be read used to compare as '' < cutoffKey, so it was archived and deleted as "old" - on
  // 2026-10-02..07 that threw away the audit trail every night and filed the archive under "unknown-dates". Such a row is now GIVEN a
  // date first (its own captured_at, else a neighbouring row's, else today's) and the repair is written back to the sheet, so
  // nothing is dropped for lack of a date. Nothing is emailed either: the problem is fixed where it is found, and the detail is kept in
  // the DAILY_RM_ISSUE_DIAG Script Property (showDailyRmIssueDiagNow) to find out what blanks them. Email audit P18, 2026-10-08.
  const repair = repairDailyRmIssueDatesGs_(values, istDayKeyGs_(new Date()));
  if (repair.blank) {
    repair.phase = 'prune';
    recordDailyRmIssueDiagGs_(repair);
  }
  lap('date repair (repairDailyRmIssueDatesGs_)', repair.blank + ' blank date(s)');
  // After every prune, whatever rows remain are checked for a missing lead_assigned_at and filled from the lead's own record (see
  // refillDailyRmIssueAssignedAtGs_). `leadsRead` is the capture's own read of the Leads tab, so it is not read twice. Fail-open: a refill
  // problem is logged and never stops the prune.
  let refill = null;
  try {
    if (dailyRmIssueNeedsAssignedAtGs_(values)) {
      refill = refillDailyRmIssueAssignedAtGs_(values, buildAssignedAtLookupsGs_(ss, leadsRead));
      const refillRec = Object.assign({}, refill);
      refillRec.phase = 'prune-refill';
      recordDailyRmIssueDiagGs_(refillRec);
    }
  } catch (refillErr) {
    Logger.log('lead_assigned_at refill skipped: ' + refillErr);
    refill = null;
  }
  lap('lead_assigned_at refill check');
  const isKeptRow_ = function (row) {
    return dailyRmIssueDateKeyGs_(row[0]) >= cutoffKey; // 'yyyy-MM-dd' strings compare correctly lexicographically
  };
  const kept = values.filter(isKeptRow_);
  lap('filter kept rows', kept.length + ' kept of ' + values.length);
  if (kept.length === values.length) {
    // Nothing to prune - still fall through to the row-shrink check below,
    // since a prior run could have written more rows than this one needs
    // (e.g. after DAILY_RM_ISSUE_LOG_RETENTION_DAYS_ was lowered).
    if (repair.blank) persistRepairedDailyRmIssueDatesGs_(logSheet, values, repair.indexes);
    if (refill && refill.filled) persistDailyRmIssueColumnGs_(logSheet, values, refill.indexes, DAILY_RM_ISSUE_ASSIGNED_COL_, 'prune-refill');
    lap('nothing to prune: persist repaired dates / refilled assigned_at');
  } else {
    // Archive what's about to be dropped, before it's gone for good - same
    // zero-cell-cost Drive CSV pattern as pruneMovementLog_ (MovementTracker.gs);
    // see archiveRowsToDriveCsv_'s own comment (Core.gs). The archive is proved
    // and rolled back on failure (archiveChunksVerifiedGs_), and the ledger row
    // is written only after the rows are really gone.
    const dropped = values.filter(function (row) { return !isKeptRow_(row); });
    const header = withRetry_(function () { return logSheet.getRange(1, 1, 1, lastCol).getValues()[0]; }, 'read Daily_RM_Issues header for archiving');
    // Every row has a readable date now (repairDailyRmIssueDatesGs_), so the label is always a real date range.
    const droppedDateKeys = dropped.map(function (row) { return dailyRmIssueDateKeyGs_(row[0]); }).sort();
    const rowDateRangeLabel = droppedDateKeys[0] + '_to_' + droppedDateKeys[droppedDateKeys.length - 1];
    // 5,000-row files (DR-09, 2026-10-13): one file per prune could hit Drive's file-size limit (removeStaleMovementLogBackupTabNow_
    // did, MovementTracker.gs), and a failed archive fails the nightly capture. Same chunk as the comment-log prunes.
    const archive = archiveChunksVerifiedGs_('Daily_RM_Issues', header, dropped, rowDateRangeLabel, DAILY_RM_ISSUE_ARCHIVE_CHUNK_, true);
    lap('archive dropped rows to Drive (archiveChunksVerifiedGs_)', dropped.length + ' row(s)');

    // Write the kept rows to their final position FIRST, then clear only the leftover tail - never clear-then-write, so an
    // interruption cannot land on a sheet whose still-in-retention rows are erased and not yet written back (the same ordering
    // pruneMovementLog_ and the comment prunes already use).
    if (kept.length) {
      dailyRmIssueTextRowsGs_(kept); // after the archive, which keeps the original cell values
      setDailyRmIssueTextFormatGs_(logSheet, 2, kept.length);
      lap('kept rows: text-format');
      withRetry_(function () { logSheet.getRange(2, 1, kept.length, lastCol).setValues(kept); }, 'rewrite pruned Daily_RM_Issues rows');
      lap('kept rows: setValues rewrite', kept.length + ' row(s)');
      reassertDateColumnsGs_(logSheet, 2, kept, DAILY_RM_ISSUE_DATE_COLS_, 'prune-rewrite');
      lap('date re-check (reassertDateColumnsGs_)');
    }
    if (lastRow - 1 > kept.length) {
      withRetry_(function () { logSheet.getRange(2 + kept.length, 1, (lastRow - 1) - kept.length, lastCol).clearContent(); }, 'clear Daily_RM_Issues tail after pruned rewrite');
    }
    lap('clear leftover tail');
    commitArchiveManifestGs_('Daily_RM_Issues', archive);
    lap('commit archive manifest');
  }

  sizeDailyRmIssueGridGs_(logSheet, kept.length, incomingRowCount);
  lap('grid sizing (sizeDailyRmIssueGridGs_: deleteRows / insertRowsAfter)');
  lap.total();
}

const DAILY_RM_ISSUE_ARCHIVE_CHUNK_ = 5000;

// Sizes the row grid to header + keptRows + incomingRowCount + DAILY_RM_ISSUE_LOG_ROW_HEADROOM_, shrinking or growing.
// incomingRowCount is the caller's own about-to-be-written row count —
// captureDailyRmIssues_ passes rows.length (known before the prune
// runs); the manual recovery entry point pruneDailyRmIssueLogNow has no
// pending write, so it defaults to 0. Sizing around it, not just
// DAILY_RM_ISSUE_LOG_ROW_HEADROOM_ alone, is what actually prevents the
// write immediately after the prune from needing to expand the sheet's
// row grid (see captureDailyRmIssues_'s own call-site comment for the
// full incident this fixes).
function sizeDailyRmIssueGridGs_(logSheet, keptRows, incomingRowCount) {
  const neededRows = 1 + keptRows + (incomingRowCount || 0) + DAILY_RM_ISSUE_LOG_ROW_HEADROOM_;
  const maxRows = logSheet.getMaxRows();
  if (maxRows > neededRows) {
    logSheet.deleteRows(neededRows + 1, maxRows - neededRows);
  } else if (maxRows < neededRows) {
    // The gap this closes: a QUIET night (or several) shrinks the sheet
    // down toward a small kept.length + headroom, and then a big-volume
    // night arrives — without an explicit grow here, the allocation stays
    // small and the WRITE right after this call is what has to expand the
    // grid, which is the exact operation that hit the workbook's
    // 10,000,000-cell ceiling in the first place. Growing here instead
    // means that if there genuinely isn't room in the shared workbook
    // budget, it fails HERE (still caught by captureDailyRmIssues_'s own
    // try/catch, still alerts ops the same way) rather than mid-write —
    // and when there IS room, the write below never needs to touch the
    // grid size at all.
    logSheet.insertRowsAfter(maxRows, neededRows - maxRows);
  }
}

// ONE-OFF RECOVERY — run this manually (function dropdown -> Run) if
// captureDailyRmIssues/captureDailyRmIssues_ has started failing with
// "This action would increase the number of cells in the workbook above
// the limit of 10000000 cells." Same reasoning as
// MovementTracker.gs's pruneMovementLogNow: once the sheet is already
// over the edge, the normal nightly trigger can't self-heal on its own
// (its own write throws before it even reaches pruning) — this runs the
// row-shrinking prune directly, without needing a successful capture
// first. Safe to re-run any time.
function pruneDailyRmIssueLogNow() {
  pruneDailyRmIssueLog_(SpreadsheetApp.getActiveSpreadsheet());
}

// Each day's reconstructed lead states, as of that day's cutoff (DR-01, 2026-10-13). Since Movement_Log's content-hash dedup
// (MovementTracker.gs, Phase 6) a snapshot run writes a row ONLY for a lead whose content changed, so the rows stamped with a day's
// last run are no longer "every lead" - an untouched (neglected) lead may have had no row for days. The backfills used to read only
// those rows, so exactly the neglected leads were never back-filled. Now a day's state is, per lead_id, its LATEST row at or before
// the day's cutoff (the day's last snapshot_at), whichever day that row is from; the caller still drops leads that row says are closed.
// Limit: a lead whose last row has aged out of Movement_Log's retention has no row at all and cannot be rebuilt (the earliest
// retained days are therefore the least complete).
// Returns [{ dayKey, asOf: Date, rows: [row] }] ascending by day, one per IST day with at least one Movement_Log row; onlyDayKey
// (optional) restricts the output to that one day.
function dailyRmIssueStatesByDayGs_(allRows, snapAtIdx, colIndex, onlyDayKey) {
  const dated = [];
  const dayKeyByMs = {}; // a run shares one timestamp - format each once, not per row
  allRows.forEach(function (row) {
    const ts = row[snapAtIdx];
    if (!(ts instanceof Date) || isNaN(ts.getTime())) return;
    const leadId = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!leadId) return;
    const ms = ts.getTime();
    if (dayKeyByMs[ms] === undefined) dayKeyByMs[ms] = istDayKeyGs_(ts);
    dated.push({ ms: ms, ts: ts, dayKey: dayKeyByMs[ms], leadId: leadId, row: row });
  });
  dated.sort(function (a, b) { return a.ms - b.ms; }); // stable: equal timestamps keep sheet order, so the later row wins below
  const cutoffByDay = {};
  dated.forEach(function (d) { if (!cutoffByDay[d.dayKey] || d.ms > cutoffByDay[d.dayKey].getTime()) cutoffByDay[d.dayKey] = d.ts; });
  const latestByLead = {};
  const out = [];
  let i = 0;
  Object.keys(cutoffByDay).sort().forEach(function (dayKey) {
    const cutoffMs = cutoffByDay[dayKey].getTime();
    while (i < dated.length && dated[i].ms <= cutoffMs) { latestByLead[dated[i].leadId] = dated[i].row; i++; }
    if (onlyDayKey && dayKey !== onlyDayKey) return;
    out.push({ dayKey: dayKey, asOf: cutoffByDay[dayKey], rows: Object.keys(latestByLead).map(function (id) { return latestByLead[id]; }) });
  });
  return out;
}

// The Daily_RM_Issues rows for one reconstructed day (dailyRmIssueStatesByDayGs_ entry): every lead still open per its own row and
// flagged as of the day's cutoff. Same columns and rules as the nightly capture.
function dailyRmIssueRowsForStateGs_(ss, state, colIndex) {
  const asOf = state.asOf;
  const baselineMap = withRetry_(function () { return buildMovementLogMapsGs_(ss, asOf); }, 'buildMovementLogMapsGs_ (backfill ' + state.dayKey + ')').baselineMap;
  const capturedAtValue = Utilities.formatDate(asOf, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss');
  const out = [];
  if (colIndex) indexCustomerCallTotalsGs_(state.rows, colIndex); // 2026-11-02: cumulative per-customer call rule (SlaEngine.gs)
  state.rows.forEach(function (row) {
    const leadId = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!leadId) return;
    const stage = String(getVal_(row, colIndex, 'current_stage') || '').trim();
    const closingReason = getVal_(row, colIndex, 'closing_reason');
    // Read dynamically via colIndex, same as every other field — for a
    // row captured before 2026-09-01 (predating lead_closing_reason
    // being added to SNAPSHOT_COLUMNS_), colIndex simply won't map it
    // and this reads as ''. See backfillDailyRmIssuesFromMovementLog_'s
    // header note on why that's a known, narrow limitation for OLDER history.
    const leadClosingReason = getVal_(row, colIndex, 'lead_closing_reason');
    if (!isOpenLead_(stage, closingReason, leadClosingReason)) return;

    const flags = computeSlaFlags_(row, colIndex, asOf, baselineMap);
    const issue = primaryIssueGs_(flags);
    if (!issue) return;

    const RM = String(getVal_(row, colIndex, 'RM') || '').trim() || 'Unassigned';
    out.push([
      state.dayKey, RM, getVal_(row, colIndex, 'region'), getVal_(row, colIndex, 'project'),
      leadId, getVal_(row, colIndex, 'client_id'), issue.key, issue.label, capturedAtValue,
      // TL/group_source/source_bucket were part of SNAPSHOT_COLUMNS_ from the very start, so every Movement_Log row carries them.
      getVal_(row, colIndex, 'TL'), getVal_(row, colIndex, 'group_source'), getVal_(row, colIndex, 'source_bucket'),
      getVal_(row, colIndex, 'lead_assigned_at'),
    ]);
  });
  return out;
}

// Movement_Log read shared by both backfills: { header, snapAtIdx, colIndex, allRows } or null (logged) when there is nothing to read.
function readMovementLogForBackfillGs_(ss) {
  const movementSheet = ss.getSheetByName(MOVEMENT_LOG_SHEET);
  if (!movementSheet) { Logger.log('Movement_Log does not exist yet — nothing to backfill.'); return null; }
  const lastRow = movementSheet.getLastRow();
  if (lastRow < 2) { Logger.log('Movement_Log is empty — nothing to backfill.'); return null; }
  const lastCol = movementSheet.getLastColumn();
  const header = withRetry_(function () { return movementSheet.getRange(1, 1, 1, lastCol).getValues()[0]; }, 'read Movement_Log header for backfill');
  const snapAtIdx = header.indexOf('snapshot_at'); // not in HEADER_ALIASES_ — read positionally, same as every other Movement_Log reader
  if (snapAtIdx === -1) { Logger.log('Movement_Log has no snapshot_at column — cannot backfill.'); return null; }
  const allRows = withRetry_(function () { return movementSheet.getRange(2, 1, lastRow - 1, lastCol).getValues(); }, 'read Movement_Log for backfill');
  return { snapAtIdx: snapAtIdx, colIndex: buildColIndex_(header), allRows: allRows };
}

// IST day keys Daily_RM_Issues already has rows for -> true.
function dailyRmIssueCapturedDaysGs_(logSheet) {
  const out = {};
  const lastRow = logSheet.getLastRow();
  if (lastRow < 2) return out;
  withRetry_(function () { return logSheet.getRange(2, 1, lastRow - 1, 1).getValues(); }, 'read Daily_RM_Issues for backfill idempotency check')
    .forEach(function (r) { const key = dailyRmIssueDateKeyGs_(r[0]); if (key) out[key] = true; });
  return out;
}

/**
 * One-time (or occasional) backfill: reconstructs Daily_RM_Issues for
 * every day Movement_Log still retains a snapshot for, as of each day's
 * LATEST snapshot run — the closest available stand-in for what the real
 * 22:50 IST capture would have recorded, since Movement_Log's 4x-daily
 * captures (00:00/06:00/12:00/18:00 IST) never include a literal 22:50
 * snapshot; 18:00 is the closest one before it lands. Each lead's state
 * is its latest row at or before that run, not only the rows stamped
 * with it (DR-01, 2026-10-13 — see dailyRmIssueStatesByDayGs_). Skips any
 * day Daily_RM_Issues ALREADY has rows for, so this is always safe to
 * re-run and can never duplicate or overwrite a night the real trigger
 * already captured.
 *
 * KNOWN LIMITATION, narrower since 2026-09-01 — rm_is_active and
 * lead_closing_reason were added to SNAPSHOT_COLUMNS_ (MovementTracker.gs)
 * on that date, so any Movement_Log row captured FROM THEN ON carries
 * real values for both, and this function reads them dynamically (via
 * colIndex, same as every other field here) — no special-casing needed.
 * A row captured BEFORE that change has neither column at all, so for
 * any lead whose latest row predates it:
 *   - inactiveRmNewLead can never fire (rm_is_active reads as blank,
 *     which computeSlaFlags_ treats as "not inactive").
 *   - a lead closed ONLY via the sheet's own lead_closing_reason column
 *     (not the RM-entered closing_reason) is still counted open here,
 *     and may show up flagged for something else instead of being
 *     correctly excluded as closed.
 * Every night captureDailyRmIssues_ itself runs live reads the real leads
 * tab and has neither gap.
 *
 * Pure read of Movement_Log + an append to Daily_RM_Issues (through
 * writeDailyRmIssueRowsGs_, the capture's own write path); never touches
 * the real leads tab. Returns
 * {daysBackfilled: [string], daysSkipped: [string], rowsWritten: number}.
 */
function backfillDailyRmIssuesFromMovementLog_(ss) {
  const logSheet = ensureDailyRmIssueLogSheet_(ss);
  assertDailyRmIssueHeaderAlignedGs_(logSheet); // DR-11: rows are written by position
  const ml = readMovementLogForBackfillGs_(ss);
  if (!ml) return { daysBackfilled: [], daysSkipped: [], rowsWritten: 0 };

  const alreadyCaptured = dailyRmIssueCapturedDaysGs_(logSheet);
  const daysBackfilled = [];
  const daysSkipped = [];
  const allNewRows = [];

  dailyRmIssueStatesByDayGs_(ml.allRows, ml.snapAtIdx, ml.colIndex, null).forEach(function (state) {
    if (alreadyCaptured[state.dayKey]) { daysSkipped.push(state.dayKey); return; }
    const dayRows = dailyRmIssueRowsForStateGs_(ss, state, ml.colIndex);
    Array.prototype.push.apply(allNewRows, dayRows);
    daysBackfilled.push(state.dayKey + ' (' + dayRows.length + ' flagged lead(s), as of ' + Utilities.formatDate(state.asOf, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss') + ')');
  });

  writeDailyRmIssueRowsGs_(logSheet, allNewRows, 'backfill-write'); // DR-06/DR-07: chunked, text dates, grid sized first

  Logger.log('Backfilled ' + daysBackfilled.length + ' day(s) (' + allNewRows.length + ' total flagged-lead row(s)): ' + (daysBackfilled.join('; ') || '(none)'));
  if (daysSkipped.length) Logger.log('Skipped ' + daysSkipped.length + ' day(s) Daily_RM_Issues already has rows for: ' + daysSkipped.join(', '));

  return { daysBackfilled: daysBackfilled, daysSkipped: daysSkipped, rowsWritten: allNewRows.length };
}

// Console-callable (function dropdown -> Run).
function backfillDailyRmIssuesFromMovementLogNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  backfillDailyRmIssuesFromMovementLog_(ss);
}

// How many rows go in a single Daily_RM_Issues setValues() call — every
// write to this tab goes through writeDailyRmIssueRowsGs_ in chunks of
// this size (the nightly capture included; DR-12, 2026-10-13: this
// comment used to say the capture wrote its whole night in ONE call). A
// real 2026-09-01 run took ~475s and produced zero rows for that day — a
// single oversized write is the most likely place that failed. If one
// chunk fails, everything before it is already durably saved.
const BACKFILL_CHUNK_SIZE_ = 5000;

/**
 * Backfills Daily_RM_Issues for exactly ONE missed day (real 2026-09-01
 * incident: the 22:50 IST trigger ran for ~475s but wrote zero rows for
 * that night), as of Movement_Log's LATEST retained snapshot on that IST
 * calendar day — same reconstruction (each lead's latest row at or before
 * that snapshot, DR-01) and the same per-day idempotency guard as
 * backfillDailyRmIssuesFromMovementLog_ above (skips and returns
 * {skipped:true} if Daily_RM_Issues already has rows for dayKey).
 *
 * Deliberately narrower than backfillDailyRmIssuesFromMovementLog_: that
 * function writes EVERY day Movement_Log still retains in one combined
 * pass — fine for a one-time historical rebuild, but a higher blast radius
 * than "last night's trigger looks like it missed, catch up just that one
 * night." This only ever writes the ONE day asked for.
 *
 * TIME-SENSITIVE, same as the multi-day version: Movement_Log only
 * retains 7 days, so dayKey needs to still be within that window.
 *
 * Returns {rowsWritten: number, skipped: boolean}.
 */
function backfillOneDayFromMovementLog_(ss, dayKey) {
  const logSheet = ensureDailyRmIssueLogSheet_(ss);
  assertDailyRmIssueHeaderAlignedGs_(logSheet); // DR-11
  if (dailyRmIssueCapturedDaysGs_(logSheet)[dayKey]) {
    Logger.log('Skipping ' + dayKey + ' — Daily_RM_Issues already has rows for that day.');
    return { rowsWritten: 0, skipped: true };
  }

  const ml = readMovementLogForBackfillGs_(ss);
  if (!ml) return { rowsWritten: 0, skipped: false };
  const state = dailyRmIssueStatesByDayGs_(ml.allRows, ml.snapAtIdx, ml.colIndex, dayKey)[0];
  if (!state) {
    Logger.log('No Movement_Log snapshot found for ' + dayKey + ' — it may already have aged out of the 7-day retention window.');
    return { rowsWritten: 0, skipped: false };
  }
  const capturedAtValue = Utilities.formatDate(state.asOf, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss');
  const newRows = dailyRmIssueRowsForStateGs_(ss, state, ml.colIndex);
  if (!newRows.length) {
    Logger.log('No open leads were flagged as of ' + dayKey + '\'s latest Movement_Log snapshot (' + capturedAtValue + ') — nothing to backfill.');
    return { rowsWritten: 0, skipped: false };
  }

  writeDailyRmIssueRowsGs_(logSheet, newRows, 'backfill-one-day-write'); // DR-06/DR-07
  Logger.log('Backfilled ' + dayKey + ': ' + newRows.length + ' flagged lead row(s), as of Movement_Log snapshot ' + capturedAtValue + '.');
  return { rowsWritten: newRows.length, skipped: false };
}

// Console-callable (function dropdown -> Run). Backfills exactly ONE day
// — defaults to YESTERDAY (IST) when called with no argument, the common
// case: "last night's 22:50 trigger looks like it missed, catch up just
// that one night." Pass an explicit "YYYY-MM-DD" (IST) to target any
// other single day Movement_Log still retains (up to 7 days back) — e.g.
// backfillOneDayFromMovementLogNow('2026-08-30'). Safe to re-run: skips
// (per-day idempotency guard) if that day already has rows.
function backfillOneDayFromMovementLogNow(dayKey) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const targetDayKey = dayKey || istDayKeyGs_(new Date(Date.now() - 24 * 3600 * 1000));
  return backfillOneDayFromMovementLog_(ss, targetDayKey);
}

/**
 * ONE-OFF REPAIR (real 2026-09-01 incident): fills in TL/group_source/
 * source_bucket for Daily_RM_Issues rows that were captured or
 * backfilled BEFORE those 3 columns were added to
 * DAILY_RM_ISSUE_LOG_COLUMNS_ — confirmed via a real screenshot of the
 * live sheet showing those 3 columns genuinely blank for the earliest
 * backfilled days, which is exactly why the dashboard's Repeat Offenders
 * section's Source/Sub-source/TL filters were zeroing everything out
 * even with real data present. Re-running
 * backfillDailyRmIssuesFromMovementLogNow() does NOT fix this on its
 * own — its per-day idempotency guard skips any day Daily_RM_Issues
 * already has rows for, which is every day currently affected.
 *
 * This is a targeted UPDATE, not a recompute: for each row with all 3
 * of TL/group_source/source_bucket blank, looks up that SAME lead_id in
 * Movement_Log and copies across just those 3 fields from whichever of
 * that lead's retained snapshots lands closest to the row's own
 * captured_at — date/RM/region/project/lead_id/client_id/issue_key/
 * issue_label/captured_at are never touched. A row with at least one of
 * the 3 already non-blank is left completely alone (treated as already
 * repaired/complete), so this is safe to re-run.
 *
 * TIME-SENSITIVE: Movement_Log only retains 7 days — a row whose lead
 * has no surviving Movement_Log entry at all (already aged out) simply
 * can't be repaired and is left blank, logged separately as
 * unresolvable rather than silently skipped. Run this as soon as
 * possible after noticing incomplete rows, before more history prunes.
 *
 * One write per repaired column, spanning only the first to the last
 * changed row (DR-08, 2026-10-13: it used to rewrite all four columns
 * top to bottom, unchanged rows included), as text with a read-back
 * check (persistDailyRmIssueColumnGs_). Console-callable
 * (function dropdown -> Run).
 */
function repairDailyRmIssuesMissingFieldsNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const logSheet = ss.getSheetByName(DAILY_RM_ISSUE_LOG_SHEET_);
  if (!logSheet) { Logger.log('Daily_RM_Issues does not exist yet — nothing to repair.'); return; }
  const lastRow = logSheet.getLastRow();
  if (lastRow < 2) { Logger.log('Daily_RM_Issues is empty — nothing to repair.'); return; }
  const lastCol = logSheet.getLastColumn();
  const header = withRetry_(function () { return logSheet.getRange(1, 1, 1, lastCol).getValues()[0]; }, 'read Daily_RM_Issues header for repair');
  const colIdx = {};
  DAILY_RM_ISSUE_LOG_COLUMNS_.forEach(function (h) { colIdx[h] = header.indexOf(h); });
  if (colIdx.TL === -1 || colIdx.group_source === -1 || colIdx.source_bucket === -1) {
    Logger.log('Daily_RM_Issues header is missing TL/group_source/source_bucket entirely — run captureDailyRmIssuesNow() or backfillDailyRmIssuesFromMovementLogNow() once first (either self-heals the header via ensureDailyRmIssueLogSheet_), then re-run this.');
    return;
  }
  // lead_assigned_at was added after TL/group_source/source_bucket — an
  // older sheet that hasn't self-healed yet just skips repairing this
  // one field, same as it always could for the other 3.
  const hasLeadAssignedCol = colIdx.lead_assigned_at !== -1;

  const movementSheet = ss.getSheetByName(MOVEMENT_LOG_SHEET);
  if (!movementSheet) { Logger.log('Movement_Log does not exist — cannot look up TL/group_source/source_bucket for repair.'); return; }
  const mLastRow = movementSheet.getLastRow();
  if (mLastRow < 2) { Logger.log('Movement_Log is empty — cannot repair.'); return; }
  const mLastCol = movementSheet.getLastColumn();
  const mHeader = withRetry_(function () { return movementSheet.getRange(1, 1, 1, mLastCol).getValues()[0]; }, 'read Movement_Log header for repair');
  const mColIndex = buildColIndex_(mHeader);
  const mSnapAtIdx = mHeader.indexOf('snapshot_at');
  const mRows = withRetry_(function () { return movementSheet.getRange(2, 1, mLastRow - 1, mLastCol).getValues(); }, 'read Movement_Log for repair');

  // lead_id -> every retained snapshot's {atMs, TL, group_source, source_bucket}.
  const byLeadId = {};
  mRows.forEach(function (row) {
    const leadId = String(getVal_(row, mColIndex, 'lead_id') || '').trim();
    if (!leadId) return;
    const ts = row[mSnapAtIdx];
    if (!(ts instanceof Date)) return;
    if (!byLeadId[leadId]) byLeadId[leadId] = [];
    byLeadId[leadId].push({
      atMs: ts.getTime(),
      TL: getVal_(row, mColIndex, 'TL'),
      group_source: getVal_(row, mColIndex, 'group_source'),
      source_bucket: getVal_(row, mColIndex, 'source_bucket'),
      lead_assigned_at: getVal_(row, mColIndex, 'lead_assigned_at'),
    });
  });

  const values = withRetry_(function () { return logSheet.getRange(2, 1, lastRow - 1, lastCol).getValues(); }, 'read Daily_RM_Issues for repair');
  // Changed row indexes per column (DR-08, 2026-10-13): only the span of rows that really changed is written, through the capture's
  // own text-format + read-back helper (persistDailyRmIssueColumnGs_), instead of rewriting four whole columns.
  const changed = { TL: [], group_source: [], source_bucket: [], lead_assigned_at: [] };
  let repaired = 0, unresolvable = 0, alreadyComplete = 0;

  values.forEach(function (row, rowIdx) {
    const tl = row[colIdx.TL], gs = row[colIdx.group_source], sb = row[colIdx.source_bucket];
    const la = hasLeadAssignedCol ? row[colIdx.lead_assigned_at] : null;
    // Checked independently — a row can have TL/group_source/source_bucket
    // already filled in (an earlier repair run) while STILL missing
    // lead_assigned_at (added later), or vice versa.
    const needsTlGsSb = !(String(tl || '').trim() || String(gs || '').trim() || String(sb || '').trim());
    const needsLa = hasLeadAssignedCol && !(la instanceof Date) && !String(la || '').trim();

    if (!needsTlGsSb && !needsLa) {
      alreadyComplete++;
      return;
    }
    const leadId = String(row[colIdx.lead_id] || '').trim();
    const candidates = byLeadId[leadId];
    if (!candidates || !candidates.length) {
      unresolvable++; // left blank — nothing to repair from
      return;
    }
    const capturedAtRaw = row[colIdx.captured_at];
    let targetMs = null;
    if (capturedAtRaw instanceof Date) {
      targetMs = capturedAtRaw.getTime();
    } else {
      const parsed = new Date(String(capturedAtRaw || '').trim().replace(' ', 'T') + '+05:30');
      if (!isNaN(parsed.getTime())) targetMs = parsed.getTime();
    }
    let best = candidates[0];
    if (targetMs !== null) {
      let bestDiff = Math.abs(candidates[0].atMs - targetMs);
      candidates.forEach(function (c) {
        const diff = Math.abs(c.atMs - targetMs);
        if (diff < bestDiff) { bestDiff = diff; best = c; }
      });
    }
    if (needsTlGsSb) {
      ['TL', 'group_source', 'source_bucket'].forEach(function (f) { row[colIdx[f]] = best[f]; changed[f].push(rowIdx); });
    }
    if (needsLa && !dailyRmIssueBlankCellGs_(best.lead_assigned_at)) {
      row[colIdx.lead_assigned_at] = best.lead_assigned_at;
      changed.lead_assigned_at.push(rowIdx);
    }
    repaired++;
  });

  ['TL', 'group_source', 'source_bucket', 'lead_assigned_at'].forEach(function (f) {
    if (changed[f].length) persistDailyRmIssueColumnGs_(logSheet, values, changed[f], colIdx[f], 'repair-' + f);
  });

  Logger.log(
    'Repair done: ' + repaired + ' row(s) filled in from Movement_Log, ' + alreadyComplete +
    ' already had every field (left untouched), ' + unresolvable +
    ' could not be matched to any Movement_Log lead_id (likely already aged out of the 7-day retention window — permanently unrepairable for those specific rows).' +
    (hasLeadAssignedCol ? '' : ' (lead_assigned_at column not found — header needs to self-heal first, via captureDailyRmIssuesNow() or backfillDailyRmIssuesFromMovementLogNow().)')
  );
}

// ---- One-time setup — run this once from the editor ----
function setupDailyRmIssueLog() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'captureDailyRmIssues') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('captureDailyRmIssues')
    .timeBased()
    .atHour(22)
    .nearMinute(50)
    .everyDays(1)
    .inTimezone('Asia/Kolkata')
    .create();
  ensureDailyRmIssueLogSheet_(SpreadsheetApp.getActiveSpreadsheet());
  Logger.log('Daily RM Issue Log trigger installed — captures every open, SLA-flagged lead nightly at 22:50 IST into "' + DAILY_RM_ISSUE_LOG_SHEET_ + '".');
}

/**
 * RM Performance — Phase 4 of the redesign (2026-09-04): a .gs mirror of
 * js/core-rm-performance.js's workload-normalized methodology, for a
 * console sanity-check leaderboard. REPLACES computeRepeatOffenderRmsGs_/
 * reportRepeatOffenderRmsNow outright (same "replace, don't keep the old
 * metric alongside" decision as Phases 2-3 on the live tab/PDF) — the old
 * "distinctDays/distinctIssueTypes/totalInstances" ranking had the exact
 * same no-real-denominator problem the whole redesign exists to fix (see
 * HANDOVER.md §9.7's "Why" section), just one level further removed: it
 * read Daily_RM_Issues, which only ever logs a VIOLATION and never a lead
 * that was eligible and passed, so it inherited the missing-denominator
 * problem structurally, the same way the old dashboard tables did.
 *
 * REUSES computeSlaFlags_ (SlaEngine.gs) for every rule's actual pass/fail
 * outcome — no rule logic is reimplemented a third time. The one thing
 * duplicated here is a ~15-line ELIGIBILITY-WINDOW derivation
 * (computeRmPerfEligibilityGs_ below) — pastGrace/isUnder48h/
 * isCreatedThatDay/hasConnected — because
 * computeSlaFlags_ computes these internally but only returns the final
 * violation booleans, not the intermediate eligibility context this
 * engine also needs. This mirrors js/core-rm-performance.js's own design
 * exactly: its RM_PERF_RULES eligibility gates are a thin layer on top of
 * enrichLead's outputs, not a re-derivation of the rules themselves — see
 * that file's own header comment for the same reasoning.
 *
 * SCOPE, DELIBERATELY NARROWER than the live tab: RM-level only, no
 * Region/A1-TM/RH rollups (those already exist, fully verified, on the
 * live dashboard — this console function's whole job is a quick sanity
 * check, not a duplicate delivery surface). Reads Movement_Log directly
 * (same 7-day retention as the browser engine, same reason: it needs the
 * PASS/FAIL denominator, not just Daily_RM_Issues' violations-only log).
 *
 * The constants immediately below MUST stay numerically identical to
 * js/core-rm-performance.js's RM_PERF_* constants — same "keep in sync"
 * discipline already established for SlaEngine.gs vs dashboard.html's
 * enrichLead (see this file's own header comment on that).
 */
const RM_PERF_RULE_WEIGHTS_GS_ = {
  isNotUpdated: 1.5, followupOverdue: 1.2, underCalledToday: 1.0, stageStuck48h: 0.8,
};
const RM_PERF_SCORED_RULE_KEYS_GS_ = Object.keys(RM_PERF_RULE_WEIGHTS_GS_);
const RM_PERF_SHRINKAGE_K_GS_ = 8;
const RM_PERF_MIN_VOLUME_LEADS_GS_ = 5;
const RM_PERF_CHRONIC_STREAK_DAYS_GS_ = 3;
const RM_PERF_FLAG_RATIO_GS_ = 1.25;
const RM_PERF_CONCENTRATION_BREADTH_CEILING_GS_ = 0.25;
// Posterior-confidence flagging threshold — twin of js/core-rm-performance.js's
// RM_PERF_CONFIDENCE_THRESHOLD, added 2026-09-30. That constant's own
// comment has the full derivation, the "must sit below 0.5" property (NOT
// a typo), and the calibration table — read it before touching this
// value. KEEP NUMERICALLY IDENTICAL to the JS side (parity-checked,
// test/check-runtime-parity.py).
const RM_PERF_CONFIDENCE_THRESHOLD_GS_ = 0.40;

// Eligibility gate + display label per rule — ported from
// js/core-rm-performance.js's RM_PERF_RULES (same keys, same conditions,
// see that file for the full per-rule rationale). inactiveRmNewLead is
// included here (for eligibility bookkeeping/routingIssueDays) but stays
// excluded from RM_PERF_SCORED_RULE_KEYS_GS_ above, so it never enters the
// composite score — a routing/assignment failure, not an RM execution one.
const RM_PERF_RULES_GS_ = [
  { key: 'inactiveRmNewLead', label: 'Inactive-RM Lead Added', eligible: function (ctx) { return ctx.isCreatedThatDay; } },
  { key: 'isNotUpdated', label: 'Not Updated', eligible: function (ctx) { return ctx.pastGrace; } }, // 2026-10-19: never-connected branch removed
  { key: 'followupOverdue', label: 'No follow up in last 4 hours', eligible: function (ctx) { return ctx.isUnder48h && ctx.pastGrace && ctx.hasConnected; } },
  { key: 'underCalledToday', label: "Behind on Today's Calls", eligible: function (ctx) { return ctx.pastGrace; } },
  { key: 'stageStuck48h', label: 'Stuck 48h+', eligible: function (ctx) { return ctx.pastGrace; } },
];

// Known name-spelling variants for the SAME real person — 2026-09-09,
// mirrors js/core-rm-performance.js's RM_PERF_NAME_ALIASES (that file's
// own comment has the full reasoning). Without this, the SAME real
// person's Movement_Log rows split across both spellings and can either
// hide a genuine pattern (each half falls under RM_PERF_MIN_VOLUME_LEADS_GS_
// and reads as Insufficient Data) or manufacture a false one (one
// spelling concentrates their bad days while the other absorbs the
// clean ones) — invisible either way, since nothing here flags two rows
// as one person. High stakes: this feeds a real "who needs coaching"
// judgment about real people. KEEP IN SYNC with the JS copy — add a pair
// to both, same commit, whenever a new one is confirmed.
const RM_PERF_NAME_ALIASES_GS_ = {
  'akash ugale': 'Akash A Ugale',
  'peddapally shivaji': 'Peddapally Veera Shivaji',
  'shaikh wasim shaikh harun': 'Wasim Shaikh',
  'mohmmad azaz izhar anasair': 'Mohammad Azaz Izhar Ansari',
  'kavya gowda': 'Kavya B R',
  'shamakuri goud': 'Nikhil Goud',
  'shivani pathak nri': 'Shivani Pathak', // 2026-12-07 (user): same person
};

// Resolves a raw Movement_Log RM name to its canonical spelling via
// RM_PERF_NAME_ALIASES_GS_ above — an unaliased name (the vast majority)
// passes through completely unchanged, trimmed but not otherwise
// altered.
function rmPerfCanonicalRmNameGs_(rawName) {
  const trimmed = String(rawName || '').trim();
  return RM_PERF_NAME_ALIASES_GS_[trimmed.toLowerCase()] || trimmed;
}

// Leadership/manager names with NO resolvable RM_Hierarchy row — mirrors
// js/core-rm-performance.js's RM_PERF_LEADERSHIP_NAME_EXCLUSIONS byte-for-
// byte (that file's own comment has the full per-name reasoning; e.g.
// "Sourabh Sareen" has a real RM_Hierarchy row but role: 'City Lead', not
// 'Cluster Head', so the role-based path below genuinely can't reach him
// without RM_PERF_NON_RM_ROLES_GS_ covering city lead too). KEEP IN SYNC
// with the JS copy — add a name to both, same commit, whenever a new one
// is confirmed.
const RM_PERF_LEADERSHIP_NAME_EXCLUSIONS_GS_ = new Set([
  'Ashish Kukreja',
  'saurabh Mishra',
  'Sourabh Sareen',
  'Sourabh Sareen Pnl',
  'Mukesh Mishra Admin',
]);

// Roles in RM_Hierarchy that are NOT a front-line RM, regardless of name —
// direct port of js/core-rm-performance.js's RM_PERF_NON_RM_ROLES (that
// file's own comment has the full reasoning — a Team Lead/Team Manager CAN
// genuinely personally hold a lead, so this is a superset of
// RmHierarchy.gs's own narrower TOP_OF_ORG_ROLES_, which only covers the
// cluster head/city lead/commercial head tier and would silently miss
// a1/tm/rh here). Matched case-insensitively against RM_Hierarchy's own
// role column. Deliberately does NOT exclude BDM/Executive or S1/S2/S3 —
// only the management/leadership tiers the JS side already excludes.
const RM_PERF_NON_RM_ROLES_GS_ = new Set(['a1', 'tm', 'rh', 'cluster head', 'city lead', 'commercial head']);

// Non-RM identities excluded entirely -- mirrors js/core-rm-performance.js's
// RM_PERF_VENDOR_NAME_PATTERN / RM_PERF_ADMIN_NAME_EXCLUSIONS byte-for-byte
// (that file's own comment has the full reasoning). RM_PERF_VENDOR_NAME_PATTERN_GS_
// is a regex literal, not plain data, so it's NOT one of
// test/check-runtime-parity.py's checked pairs; RM_PERF_ADMIN_NAME_EXCLUSIONS_GS_
// (a plain Set) is. KEEP IN SYNC with the JS copy -- add a name/pattern to
// both, same commit, whenever a new one is confirmed.
const RM_PERF_VENDOR_NAME_PATTERN_GS_ = /futwork/i;
const RM_PERF_ADMIN_NAME_EXCLUSIONS_GS_ = new Set([
  'Snehil Chhimwal',
]);

// Reads the live RM_Hierarchy sheet (RmHierarchy.gs's RM_HIERARCHY_SHEET_)
// into a Map<lowercased name, role> for rmPerfIsLeadershipExcludedGs_
// below — the server-side equivalent of js/tab-repeat-offenders.js's
// fetchRmHierarchyForRollup(), narrowed to just the 'role' column this
// exclusion check actually needs. Returns null (not an empty Map) when the
// sheet is missing/empty/headerless, so the caller degrades gracefully to
// the name-list path only — same "unavailable, not broken" convention
// rmPerfIsLeadershipExcluded's own JS comment documents for a null
// rmHierarchyByNameLower.
function buildRmHierarchyRoleByNameLowerGs_(ss) {
  const sheet = ss.getSheetByName(RM_HIERARCHY_SHEET_);
  if (!sheet) return null;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  const lastCol = sheet.getLastColumn();
  const header = withRetry_(function () { return sheet.getRange(1, 1, 1, lastCol).getValues()[0]; }, 'read RM_Hierarchy header for leadership exclusion');
  const nameIdx = header.indexOf('name');
  const roleIdx = header.indexOf('role');
  if (nameIdx === -1) return null;
  const rows = withRetry_(function () { return sheet.getRange(2, 1, lastRow - 1, lastCol).getValues(); }, 'read RM_Hierarchy rows for leadership exclusion');
  const byNameLower = new Map();
  rows.forEach(function (row) {
    const name = String(row[nameIdx] || '').trim();
    if (!name) return;
    byNameLower.set(name.toLowerCase(), roleIdx === -1 ? '' : String(row[roleIdx] || '').trim());
  });
  return byNameLower.size ? byNameLower : null;
}

// True when `rmName` (Movement_Log's raw RM field) should be excluded from
// the RM Performance engine ENTIRELY — direct port of
// js/core-rm-performance.js's rmPerfIsLeadershipExcluded (that file's own
// comment has the full reasoning: dropped before any observation is ever
// emitted, not just hidden downstream, so a leadership/manager/vendor/admin
// person's leads can't inflate a peer average either — name kept as-is even
// though it now also covers vendor + admin exclusions, same reasoning as
// the JS side). `roleByNameLower`: a Map<lowercased name, role> from
// buildRmHierarchyRoleByNameLowerGs_ above (or null — degrades to the
// name-list/pattern paths only).
function rmPerfIsLeadershipExcludedGs_(rmName, roleByNameLower) {
  const name = String(rmName || '').trim();
  if (RM_PERF_LEADERSHIP_NAME_EXCLUSIONS_GS_.has(name)) return true;
  if (RM_PERF_ADMIN_NAME_EXCLUSIONS_GS_.has(name)) return true;
  if (RM_PERF_VENDOR_NAME_PATTERN_GS_.test(name)) return true;
  if (roleByNameLower) {
    const role = roleByNameLower.get(name.toLowerCase());
    if (role && RM_PERF_NON_RM_ROLES_GS_.has(role.toLowerCase())) return true;
  }
  return false;
}

// Calendar-day difference between two "YYYY-MM-DD" istDayKeyGs_ strings —
// direct port of js/core-rm-performance.js's _rmPerfDaysBetweenKeys (pure
// Date.UTC arithmetic, noon-anchored to sidestep any DST edge case; no
// browser dependency, so this ports byte-for-byte).
function _rmPerfDaysBetweenKeysGs_(a, b) {
  const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
  const da = Date.UTC(pa[0], pa[1] - 1, pa[2], 12);
  const db = Date.UTC(pb[0], pb[1] - 1, pb[2], 12);
  return Math.round((db - da) / 86400000);
}

// The eligibility-window context computeSlaFlags_ derives internally but
// doesn't expose — see this section's own header comment for why this is
// a deliberate, minimal duplication of DERIVATION (not of rule logic).
// KEEP IN SYNC with computeSlaFlags_ (SlaEngine.gs): pastGrace, isUnder48h,
// the creation-day test and hasConnected must use
// the SAME constants (LEAD_GRACE_HOURS_, LEAD_LIFECYCLE_HOURS_)
// and the SAME conditions it uses. If a rule's
// gate changes there, change it here in the same commit, or the RM
// Performance report counts a lead eligible for a rule it cannot violate
// (or the reverse). Nothing checks this automatically (DR-10, 2026-10-13).
// Returns null for an undatable lead (no lead_assigned_at), same early-out
// computeSlaFlags_ itself uses.
// The date cells are read the SAME way computeSlaFlags_ reads them: through
// SlaEngine.gs's parseSlaDateGs_ when it exists (it also parses the
// 'yyyy-MM-dd HH:mm[:ss]' text cells, as IST), else Date cells only, as before
// — so this stays identical to computeSlaFlags_ on either side of that change.
function rmPerfDateCellGs_(v) {
  if (typeof parseSlaDateGs_ === 'function') return parseSlaDateGs_(v);
  return v instanceof Date ? v : null;
}

function computeRmPerfEligibilityGs_(row, colIndex, now) {
  const created = rmPerfDateCellGs_(getVal_(row, colIndex, 'lead_assigned_at'));
  if (!created) return null;
  const ageHours = (now.getTime() - created.getTime()) / 36e5;
  const pastGrace = ageHours >= LEAD_GRACE_HOURS_;
  const isUnder48h = ageHours <= LEAD_LIFECYCLE_HOURS_;
  const isCreatedThatDay = istDayKeyGs_(created) === istDayKeyGs_(now);
  const connectDate = rmPerfDateCellGs_(getVal_(row, colIndex, 'last_connect_time'));
  const hasConnected = !!connectDate || !!String(getVal_(row, colIndex, 'last_connect') || '').trim();
  return {
    pastGrace: pastGrace, isUnder48h: isUnder48h, isCreatedThatDay: isCreatedThatDay,
    hasConnected: hasConnected,
  };
}

// Forward-fill switch (DR-02, 2026-10-13) — twin of js/core-rm-performance.js's
// RM_PERF_FORWARD_FILL_CAPTURE_DAYS; KEEP IDENTICAL. Since Movement_Log's
// content-hash dedup (MovementTracker.gs, Phase 6) a snapshot run writes a
// row only for a lead whose content CHANGED, so "no row that day" now means
// "unchanged", not "not observed". Without forward-fill an untouched
// (neglected) lead produced no observation on the days it was neglected:
// under-counted exactly where it matters, and its violation streak broke.
// With it ON, a lead with no row on a capture day (a day with at least one
// Movement_Log row) is observed that day from its last known row, as of
// that day's last snapshot. Off = the pre-2026-10-13 behaviour. A constant
// rather than an unconditional change because it moves rates, streaks and
// classifications on the leaderboard; flip both runtimes together.
const RM_PERF_FORWARD_FILL_CAPTURE_DAYS_GS_ = true;

/**
 * Stage 1 — walks every retained Movement_Log row, keeps the LATEST
 * snapshot per (lead_id, calendar day) [equivalent to the browser engine's
 * buildMovementHistories()+splitHistoryByCopy()+"latest that day" combined
 * — grouping by client_id first is a no-op for this purpose, since
 * splitHistoryByCopy immediately re-splits back to lead_id anyway], and
 * emits one {name, leadId, dayKey, rule, violated} record per (lead, day,
 * rule) the lead was actually ELIGIBLE for. Processed day-by-day (not
 * lead-by-lead) so buildMovementLogMapsGs_ — a full Movement_Log rescan —
 * runs once per distinct day, not once per lead, same granularity
 * backfillDailyRmIssuesFromMovementLog_ already uses for the same reason.
 * With RM_PERF_FORWARD_FILL_CAPTURE_DAYS_GS_ on, a capture day on which a
 * lead has NO row at all is filled from the lead's latest earlier row,
 * evaluated as of that day's last snapshot (see the constant's comment);
 * a day on which the lead has rows is never filled, even when those rows
 * are all excluded.
 * Unfiltered — no dashboard top-bar filter concept applies to a console
 * function, same as computeRepeatOffenderRmsGs_ before it.
 */
function reconstructRmPerformanceObservationsGs_(ss) {
  const observations = [];
  const movementSheet = ss.getSheetByName(MOVEMENT_LOG_SHEET);
  if (!movementSheet) return observations;
  const lastRow = movementSheet.getLastRow();
  if (lastRow < 2) return observations;
  const lastCol = movementSheet.getLastColumn();
  const header = withRetry_(function () { return movementSheet.getRange(1, 1, 1, lastCol).getValues()[0]; }, 'read Movement_Log header for RM performance reconstruction');
  const snapAtIdx = header.indexOf('snapshot_at');
  if (snapAtIdx === -1) return observations;
  const colIndex = buildColIndex_(header);
  const allRows = withRetry_(function () { return movementSheet.getRange(2, 1, lastRow - 1, lastCol).getValues(); }, 'read Movement_Log for RM performance reconstruction');

  // Same RM_Hierarchy read js/tab-repeat-offenders.js's fetchRmHierarchyForRollup
  // does for the browser engine, built once per call — see
  // rmPerfIsLeadershipExcludedGs_'s own comment for why this check has to
  // run here, at the raw-record stage, before latestByLeadDay is built.
  const roleByNameLowerGs_ = buildRmHierarchyRoleByNameLowerGs_(ss);

  const latestByLeadDay = {}; // "leadId|dayKey" -> {row, ts, dayKey, leadId}
  const captureDayTs = {}; // dayKey -> that day's latest snapshot_at, over every row (DR-02)
  const anyRowByLead = {}; // leadId -> {dayKey: {row, ts}} latest row of each day, BEFORE the exclusion check (DR-02)
  const dayKeyByMs = {};
  allRows.forEach(function (row) {
    const ts = row[snapAtIdx];
    if (!(ts instanceof Date)) return;
    const leadId = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!leadId) return;
    const ms = ts.getTime();
    if (dayKeyByMs[ms] === undefined) dayKeyByMs[ms] = istDayKeyGs_(ts);
    const anyDayKey = dayKeyByMs[ms];
    if (!captureDayTs[anyDayKey] || ms > captureDayTs[anyDayKey].getTime()) captureDayTs[anyDayKey] = ts;
    if (!anyRowByLead[leadId]) anyRowByLead[leadId] = {};
    const anyCur = anyRowByLead[leadId][anyDayKey];
    if (!anyCur || ms >= anyCur.ts.getTime()) anyRowByLead[leadId][anyDayKey] = { row: row, ts: ts };
    // Leadership (Cluster Head/City Lead/Commercial Head/A1/TM/RH, or a
    // specific known-leadership name with no resolvable RM_Hierarchy row)
    // is excluded ENTIRELY here, before any observation is ever emitted —
    // mirrors js/core-rm-performance.js's reconstructRmPerformanceObservations,
    // which applies this same check on the raw (pre-canonicalization) RM
    // field for the identical reason: their records would otherwise still
    // inflate this report's totals even if their own row were merely
    // hidden downstream.
    if (rmPerfIsLeadershipExcludedGs_(getVal_(row, colIndex, 'RM'), roleByNameLowerGs_)) return;
    const dayKey = anyDayKey;
    const mapKey = leadId + '|' + dayKey;
    if (!latestByLeadDay[mapKey] || ts.getTime() > latestByLeadDay[mapKey].ts.getTime()) {
      latestByLeadDay[mapKey] = { row: row, ts: ts, dayKey: dayKey, leadId: leadId };
    }
  });

  // Forward-fill (DR-02): for every capture day after a lead's first row on which it has no row at all, its latest earlier row
  // stands in, timed at that day's last snapshot. The stand-in row still goes through the exclusion check, like any real row.
  if (RM_PERF_FORWARD_FILL_CAPTURE_DAYS_GS_) {
    const captureDays = Object.keys(captureDayTs).sort();
    Object.keys(anyRowByLead).forEach(function (leadId) {
      const byDay = anyRowByLead[leadId];
      let last = null;
      captureDays.forEach(function (dayKey) {
        if (byDay[dayKey]) { last = byDay[dayKey]; return; }
        if (!last) return; // before this lead's first retained row - nothing known
        if (rmPerfIsLeadershipExcludedGs_(getVal_(last.row, colIndex, 'RM'), roleByNameLowerGs_)) return;
        latestByLeadDay[leadId + '|' + dayKey] = { row: last.row, ts: captureDayTs[dayKey], dayKey: dayKey, leadId: leadId, filled: true };
      });
    });
  }

  const rowsByDay = {};
  Object.keys(latestByLeadDay).forEach(function (mapKey) {
    const entry = latestByLeadDay[mapKey];
    if (!rowsByDay[entry.dayKey]) rowsByDay[entry.dayKey] = [];
    rowsByDay[entry.dayKey].push(entry);
  });

  Object.keys(rowsByDay).sort().forEach(function (dayKey) {
    const entries = rowsByDay[dayKey];
    // buildMovementLogMapsGs_'s baselineMap only depends on istDayKeyGs_(now)
    // (it truncates to that day's start internally) -- any entry's own
    // timestamp is an equally valid anchor for the whole day's baseline.
    const baselineMap = withRetry_(function () { return buildMovementLogMapsGs_(ss, entries[0].ts); }, 'buildMovementLogMapsGs_ (RM performance, ' + dayKey + ')').baselineMap;

    indexCustomerCallTotalsGs_(entries.map(function (e) { return e.row; }), colIndex); // 2026-11-02: cumulative per-customer call rule
    entries.forEach(function (entry) {
      const row = entry.row;
      const stage = getVal_(row, colIndex, 'current_stage');
      const closingReason = getVal_(row, colIndex, 'closing_reason');
      const leadClosingReason = getVal_(row, colIndex, 'lead_closing_reason');
      if (!isOpenLead_(stage, closingReason, leadClosingReason)) return; // closed -- eligible for nothing

      const ctx = computeRmPerfEligibilityGs_(row, colIndex, entry.ts);
      if (!ctx) return; // undatable

      const flags = computeSlaFlags_(row, colIndex, entry.ts, baselineMap);
      const RM = rmPerfCanonicalRmNameGs_(getVal_(row, colIndex, 'RM')) || 'Unassigned';

      RM_PERF_RULES_GS_.forEach(function (rule) {
        if (!rule.eligible(ctx)) return;
        observations.push({ name: RM, leadId: entry.leadId, dayKey: dayKey, rule: rule.key, violated: !!flags[rule.key] });
      });
    });
  });

  return observations;
}

// Stage 2 — rolls Stage 1's observations up to RM x rule: eligible/
// violation lead-day counts, distinct eligible/violated lead counts, and
// the chronic-streak signal (longest run of CONSECUTIVE-CALENDAR-DAY
// violations on any one lead). Direct port of
// js/core-rm-performance.js's aggregateRmPerformance -- same reasoning on
// why confidence for shrinkage (Stage 3) is based on DISTINCT LEADS, not
// lead-days (a lead flagged 5 nights running is 5 correlated
// observations of one problem, not 5 independent trials).
function aggregateRmPerformanceGs_(observations) {
  const byGroup = {};
  observations.forEach(function (o) {
    if (!byGroup[o.name]) byGroup[o.name] = { name: o.name, rules: {} };
    const groupEntry = byGroup[o.name];
    if (!groupEntry.rules[o.rule]) {
      groupEntry.rules[o.rule] = { eligibleDays: 0, violationDays: 0, eligibleLeads: {}, violatedLeads: {}, perLead: {} };
    }
    const r = groupEntry.rules[o.rule];
    r.eligibleDays++;
    r.eligibleLeads[o.leadId] = true;
    if (o.violated) { r.violationDays++; r.violatedLeads[o.leadId] = true; }
    if (!r.perLead[o.leadId]) r.perLead[o.leadId] = [];
    r.perLead[o.leadId].push({ dayKey: o.dayKey, violated: o.violated });
  });

  Object.keys(byGroup).forEach(function (name) {
    const groupEntry = byGroup[name];
    Object.keys(groupEntry.rules).forEach(function (ruleKey) {
      const r = groupEntry.rules[ruleKey];
      r.rate = r.eligibleDays ? r.violationDays / r.eligibleDays : 0;
      r.distinctEligibleLeads = Object.keys(r.eligibleLeads).length;
      r.distinctViolatedLeads = Object.keys(r.violatedLeads).length;

      let maxStreak = 0, chronicLeads = 0;
      Object.keys(r.perLead).forEach(function (leadId) {
        const days = r.perLead[leadId].slice().sort(function (a, b) { return a.dayKey < b.dayKey ? -1 : (a.dayKey > b.dayKey ? 1 : 0); });
        let streak = 0, best = 0, prevDayKey = null;
        days.forEach(function (d) {
          const adjacent = prevDayKey !== null && _rmPerfDaysBetweenKeysGs_(prevDayKey, d.dayKey) === 1;
          streak = d.violated ? (adjacent ? streak + 1 : 1) : 0;
          if (streak > best) best = streak;
          prevDayKey = d.dayKey;
        });
        if (best > maxStreak) maxStreak = best;
        if (best >= RM_PERF_CHRONIC_STREAK_DAYS_GS_) chronicLeads++;
      });
      r.maxStreak = maxStreak;
      r.chronicLeads = chronicLeads;
    });
  });

  return byGroup;
}

// Standard normal CDF, Abramowitz & Stegun 7.1.26 erf approximation — BYTE-
// FOR-BYTE port of js/core-rm-performance.js's rmPerfNormalCdf, added
// 2026-09-30 for posterior-confidence flagging (RM_PERF_CONFIDENCE_THRESHOLD_GS_
// above). Being a function, not a plain-data literal, it's invisible to
// test/check-runtime-parity.py's parser — kept in parity by hand, backed
// by identical reference-value assertions on both sides (Tests_DailyRmIssueLog.gs
// / tests/frontend-harness.html) instead.
function rmPerfNormalCdfGs_(z) {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741,
    a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const t = 1 / (1 + p * x);
  const erf = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

// The Beta-posterior VARIANCE behind an empirical-Bayes shrunk rate —
// direct port of js/core-rm-performance.js's rmPerfBetaPosteriorVariance,
// added 2026-09-30. Returns 0 (degenerate) when alpha+beta is 0; callers
// must guard before dividing by it.
function rmPerfBetaPosteriorVarianceGs_(peer, raw, n, K) {
  const alpha = K * peer + n * raw;
  const beta = K * (1 - peer) + n * (1 - raw);
  const total = alpha + beta;
  if (total <= 0) return 0;
  return (alpha * beta) / (total * total * (total + 1));
}

// Company-wide (every group currently in byGroup) violation rate per rule,
// weighted by lead-days. Direct port of computeRmPerfPeerAverages.
function computeRmPerfPeerAveragesGs_(byGroup) {
  const totals = {};
  Object.keys(byGroup).forEach(function (name) {
    const groupEntry = byGroup[name];
    Object.keys(groupEntry.rules).forEach(function (ruleKey) {
      const r = groupEntry.rules[ruleKey];
      if (!totals[ruleKey]) totals[ruleKey] = { violationDays: 0, eligibleDays: 0 };
      totals[ruleKey].violationDays += r.violationDays;
      totals[ruleKey].eligibleDays += r.eligibleDays;
    });
  });
  const peerAvg = {};
  Object.keys(totals).forEach(function (ruleKey) {
    peerAvg[ruleKey] = totals[ruleKey].eligibleDays ? totals[ruleKey].violationDays / totals[ruleKey].eligibleDays : 0;
  });
  return peerAvg;
}

// Stage 3+4 — shrinks each RM's per-rule rate toward the peer average
// (weighted by distinct-lead confidence), combines into one
// severity-weighted composite, and classifies. Direct port of
// classifyRmPerformance — same 4 classification branches (Insufficient
// Data / On Track / Watch — concentrated / Below Expectations), same
// thresholds (RM_PERF_*_GS_ above). Returns an array sorted by raw
// composite, most-concerning first — same as the browser engine, callers
// wanting classification-tier-first ordering should sort further (see
// sortRmPerformanceByPriorityGs_ below).
function classifyRmPerformanceGs_(byGroup) {
  const peerAvg = computeRmPerfPeerAveragesGs_(byGroup);
  let peerComposite = 0;
  RM_PERF_SCORED_RULE_KEYS_GS_.forEach(function (k) { peerComposite += RM_PERF_RULE_WEIGHTS_GS_[k] * (peerAvg[k] || 0); });

  const results = [];
  Object.keys(byGroup).forEach(function (name) {
    const groupEntry = byGroup[name];
    let composite = 0;
    let compositeVariance = 0; // added 2026-09-30 — see RM_PERF_CONFIDENCE_THRESHOLD_GS_'s comment
    const allEligibleLeads = {};
    let anyConcentrated = false;
    const perRuleOut = {};

    RM_PERF_SCORED_RULE_KEYS_GS_.forEach(function (ruleKey) {
      const r = groupEntry.rules[ruleKey];
      const eligibleDays = r ? r.eligibleDays : 0;
      const violationDays = r ? r.violationDays : 0;
      const distinctEligibleLeads = r ? r.distinctEligibleLeads : 0;
      const distinctViolatedLeads = r ? r.distinctViolatedLeads : 0;
      const rawRate = eligibleDays ? violationDays / eligibleDays : 0;
      const shrunkRate = (distinctEligibleLeads / (distinctEligibleLeads + RM_PERF_SHRINKAGE_K_GS_)) * rawRate
        + (RM_PERF_SHRINKAGE_K_GS_ / (distinctEligibleLeads + RM_PERF_SHRINKAGE_K_GS_)) * (peerAvg[ruleKey] || 0);
      const chronicLeads = r ? r.chronicLeads : 0;
      const concentrated = chronicLeads > 0 && distinctEligibleLeads > 0
        && (distinctViolatedLeads / distinctEligibleLeads) <= RM_PERF_CONCENTRATION_BREADTH_CEILING_GS_;

      composite += RM_PERF_RULE_WEIGHTS_GS_[ruleKey] * shrunkRate;
      // Independence-across-rules approximation — anti-conservative, see
      // js/core-rm-performance.js's classifyRmPerformance comment (byte-
      // for-byte reasoning applies here too).
      const ruleVariance = rmPerfBetaPosteriorVarianceGs_(peerAvg[ruleKey] || 0, rawRate, distinctEligibleLeads, RM_PERF_SHRINKAGE_K_GS_);
      compositeVariance += RM_PERF_RULE_WEIGHTS_GS_[ruleKey] * RM_PERF_RULE_WEIGHTS_GS_[ruleKey] * ruleVariance;
      if (r) Object.keys(r.eligibleLeads).forEach(function (id) { allEligibleLeads[id] = true; });
      if (concentrated) anyConcentrated = true;

      perRuleOut[ruleKey] = {
        eligibleDays: eligibleDays, violationDays: violationDays, distinctEligibleLeads: distinctEligibleLeads,
        distinctViolatedLeads: distinctViolatedLeads, rawRate: rawRate, shrunkRate: shrunkRate,
        maxStreak: r ? r.maxStreak : 0, chronicLeads: chronicLeads, concentrated: concentrated,
      };
    });

    const inactiveRmRule = groupEntry.rules.inactiveRmNewLead;
    const nLeads = Object.keys(allEligibleLeads).length;

    // Posterior-confidence decision rule — direct port of
    // js/core-rm-performance.js's classifyRmPerformance, added 2026-09-30.
    // See RM_PERF_CONFIDENCE_THRESHOLD_GS_'s comment for the full
    // derivation and the degenerate-fallback reasoning.
    let classification;
    let confidence = null;
    if (nLeads < RM_PERF_MIN_VOLUME_LEADS_GS_) {
      classification = 'Insufficient Data';
    } else if (compositeVariance > 0 && isFinite(compositeVariance)) {
      confidence = rmPerfNormalCdfGs_((composite - peerComposite * RM_PERF_FLAG_RATIO_GS_) / Math.sqrt(compositeVariance));
      if (confidence < RM_PERF_CONFIDENCE_THRESHOLD_GS_) classification = 'On Track';
      else if (anyConcentrated) classification = 'Watch — concentrated';
      else classification = 'Below Expectations';
    } else if (composite <= peerComposite * RM_PERF_FLAG_RATIO_GS_) {
      classification = 'On Track';
    } else if (anyConcentrated) {
      classification = 'Watch — concentrated';
    } else {
      classification = 'Below Expectations';
    }

    results.push({
      name: name, distinctLeads: nLeads, composite: composite, peerComposite: peerComposite,
      rules: perRuleOut, routingIssueDays: inactiveRmRule ? inactiveRmRule.violationDays : 0,
      classification: classification, confidence: confidence, compositeVariance: compositeVariance,
    });
  });

  return results.sort(function (a, b) { return b.composite - a.composite; });
}

// Top-level orchestration.
function computeRmPerformanceGs_(ss) {
  const observations = reconstructRmPerformanceObservationsGs_(ss);
  const byGroup = aggregateRmPerformanceGs_(observations);
  return classifyRmPerformanceGs_(byGroup);
}

// 2026-11-16 (user): Pre Sales RMs qualify leads and hand them on, so the call/follow-up rules hit them structurally (90-99% rates)
// and they topped the sales ranking. They are now ranked SEPARATELY, each cohort against its own peer average. Pre Sales = an
// RM_Hierarchy row whose team is "Pre Sales", or whose TL/TM/RH/CH is a Pre Sales-team person (e.g. Aarya Sadanam, Commercial,
// reports to Manisha rathod). An RM with no RM_Hierarchy row stays in the sales cohort.
const RM_PERF_PRESALES_TEAM_GS_ = 'pre sales';
function isPreSalesRmGs_(byRmNameLower, rmName) {
  const entry = lookupRmChain_(byRmNameLower || {}, rmName);
  if (!entry) return false;
  const isTeam = function (e) { return !!e && String(e.team || '').trim().toLowerCase() === RM_PERF_PRESALES_TEAM_GS_; };
  if (isTeam(entry)) return true;
  return ['tl', 'tm', 'rh', 'ch'].some(function (f) { return entry[f] && isTeam(lookupRmChain_(byRmNameLower, entry[f])); });
}
function splitRmPerformanceCohortsGs_(byGroup, byRmNameLower) {
  const out = { sales: {}, preSales: {} };
  Object.keys(byGroup).forEach(function (name) { (isPreSalesRmGs_(byRmNameLower, name) ? out.preSales : out.sales)[name] = byGroup[name]; });
  return out;
}
// byRmNameLower: optional (tests pass their own); otherwise RM_Hierarchy is read once.
function computeRmPerformanceCohortsGs_(ss, byRmNameLower) {
  const byGroup = aggregateRmPerformanceGs_(reconstructRmPerformanceObservationsGs_(ss));
  const cohorts = splitRmPerformanceCohortsGs_(byGroup, byRmNameLower || loadRmHierarchyAndEmails_(ss).byRmNameLower);
  return { sales: classifyRmPerformanceGs_(cohorts.sales), preSales: classifyRmPerformanceGs_(cohorts.preSales) };
}

// The 1-2 scored rules actually pushing a classified result's score up,
// worst first, filtered to rules with a REAL violation (not merely a
// nonzero shrunkRate, which shrinkage gives every rule even at zero real
// violations). Direct port of rmPerformanceDrivenBy.
function rmPerformanceDrivenByGs_(r) {
  if (r.classification !== 'Below Expectations' && r.classification !== 'Watch — concentrated') return [];
  return RM_PERF_SCORED_RULE_KEYS_GS_
    .map(function (k) {
      const rule = RM_PERF_RULES_GS_.filter(function (rr) { return rr.key === k; })[0];
      return Object.assign({ key: k, weight: RM_PERF_RULE_WEIGHTS_GS_[k], label: rule ? rule.label : k }, r.rules[k]);
    })
    .filter(function (x) { return x.violationDays > 0; })
    .sort(function (a, b) { return (b.weight * b.shrunkRate) - (a.weight * a.shrunkRate); })
    .slice(0, 2);
}

// Classification tier first, composite within each tier -- direct port of
// sortRmPerformanceByPriority (classifyRmPerformanceGs_'s own return is
// only sorted by raw composite, which a shrinkage-inflated Insufficient
// Data row could otherwise outrank a real finding under).
function sortRmPerformanceByPriorityGs_(list) {
  function rank(c) { return c === 'Below Expectations' ? 0 : c === 'Watch — concentrated' ? 1 : c === 'On Track' ? 2 : 3; }
  return list.slice().sort(function (a, b) { return (rank(a.classification) - rank(b.classification)) || (b.composite - a.composite); });
}

// Console-callable (function dropdown -> Run) — the RM Performance
// leaderboard, same workload-normalized methodology as the dashboard's
// Repeat Offenders section (HANDOVER.md §9.7). Needs at least one retained
// Movement_Log snapshot day; Movement_Log's 7-day retention caps how far
// back this can ever see, same limitation totalLeadsByKey/the browser
// engine already have.
function reportRmPerformanceNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cohorts = computeRmPerformanceCohortsGs_(ss);
  if (!cohorts.sales.length && !cohorts.preSales.length) {
    Logger.log('No Movement_Log data to compute from — needs at least one retained snapshot (Movement_Log keeps at most 7 days). Nothing to report yet.');
    return;
  }
  [['SALES RMs (Pre Sales excluded)', cohorts.sales], ['PRE SALES RMs (ranked only against each other)', cohorts.preSales]].forEach(function (c) { logRmPerformanceRankingGs_(c[0], c[1]); });
  Logger.log('Same workload-normalized methodology as the dashboard\'s Repeat Offenders section (see HANDOVER.md §9.7) — Score is a severity-weighted, small-sample-adjusted composite vs. the peer average OF THAT RANKING (sales and Pre Sales each have their own), not a raw violation count. "Insufficient Data" means fewer than ' + RM_PERF_MIN_VOLUME_LEADS_GS_ + ' distinct eligible leads — not enough evidence either way. RM-level only (no Region/A1-TM/RH rollups here — see those on the live dashboard).');
}

function logRmPerformanceRankingGs_(title, results) {
  if (!results.length) { Logger.log(title + ': no RM with eligible lead-days.'); return; }
  const sorted = sortRmPerformanceByPriorityGs_(results);
  Logger.log(title + ': ' + sorted.length + ' RM(s) with at least one eligible lead-day in the retained Movement_Log history (up to 7 days), worst first:');
  sorted.slice(0, 40).forEach(function (r) {
    const drivenBy = rmPerformanceDrivenByGs_(r).map(function (d) {
      return d.label + ' (rate ' + Math.round(d.rawRate * 100) + '%, ' + d.distinctViolatedLeads + '/' + d.distinctEligibleLeads + ' lead(s)' + (d.concentrated ? ', concentrated' : '') + ')';
    }).join('; ');
    Logger.log('  ' + r.name + ' — ' + r.classification + ' — workload ' + r.distinctLeads + ' lead(s), score ' + r.composite.toFixed(2) + ' vs peer ' + r.peerComposite.toFixed(2) +
      (r.confidence != null ? ', ' + Math.round(r.confidence * 100) + '% confidence' : '') +
      (r.routingIssueDays ? ', ' + r.routingIssueDays + ' inactive-RM routing day(s) (not scored)' : '') +
      (drivenBy ? ' — driven by: ' + drivenBy : ''));
  });
}
