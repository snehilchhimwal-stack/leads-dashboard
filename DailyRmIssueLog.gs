/**
 * RM Performance (the "Repeat Offenders" ranking) - the .gs mirror of js/core-rm-performance.js, plus isPreSalesRmGs_, which the
 * per-project Vir report uses (AllIssuesEmailer.gs). Everything here reads Movement_Log and RM_Hierarchy.
 *
 * RETIRED 2026-12-11 (user decision, cleanup plan Q1): the nightly 22:50 Daily_RM_Issues census that used to fill the top of this
 * file. It was built on 2026-09-01 for the dashboard's Repeat Offenders section; that section moved to Movement_Log on 2026-09-04
 * (commit 7dc47ae removed the dashboard's fetch), and from then on nothing read the tab. It was the biggest nightly job (about
 * 17 min) and caused three 10-million-cell workbook crashes. retireDailyRmIssuesTabNow() below removed its trigger, archived the
 * whole tab to Drive ("Leads Dashboard Archive/Daily_RM_Issues") and deleted the tab. The census code is in git history (the
 * commit before this retirement). The file keeps its old name so the live Apps Script project needs no file rename.
 */

// The old 22:50 trigger's handler. Kept only so a trigger that survived the retirement does nothing and removes itself instead of
// failing every night with "function not found".
function captureDailyRmIssues() {
  let removed = 0;
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      if (t.getHandlerFunction() === 'captureDailyRmIssues') { ScriptApp.deleteTrigger(t); removed++; }
    });
  } catch (e) { Logger.log('captureDailyRmIssues: could not remove its trigger: ' + e); }
  Logger.log('captureDailyRmIssues: the Daily_RM_Issues census was retired on 2026-12-11 - nothing captured; removed ' + removed + ' leftover trigger(s).');
}

const DAILY_RM_ISSUES_RETIRED_SHEET_ = 'Daily_RM_Issues';
const DAILY_RM_ISSUES_RETIRE_CHUNK_ = 5000; // rows per archive CSV, same size the census's own prune used

const DAILY_RM_ISSUES_BACKUP_PROPERTY_ = 'DAILY_RM_ISSUES_BACKUP';

// One-off (function dropdown -> backupDailyRmIssuesTabNow -> Run), 2026-12-11, run BEFORE retireDailyRmIssuesTabNow (owner's request:
// "first make a backup"). Copies the whole Daily_RM_Issues tab, header included, as values into a NEW standalone spreadsheet
// ("Daily_RM_Issues backup <time>", moved into the "Leads Dashboard Archive" Drive folder). A separate file, because a copy inside
// this workbook counts against its 10,000,000-cell limit and sheet.copyTo() has failed on tabs this big (MovementTracker.gs,
// removeEarlyCorruptedMovementLogDataNow). Reads the copy back and throws unless it holds every row; then records { id, rows, cols }
// in the DAILY_RM_ISSUES_BACKUP Script Property, which retireDailyRmIssuesTabNow checks before it deletes anything.
function backupDailyRmIssuesTabNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(DAILY_RM_ISSUES_RETIRED_SHEET_);
  if (!sheet) { Logger.log('backupDailyRmIssuesTabNow: no "' + DAILY_RM_ISSUES_RETIRED_SHEET_ + '" tab - nothing to back up.'); return null; }
  const lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
  if (!lastRow || !lastCol) { Logger.log('backupDailyRmIssuesTabNow: the tab is empty - nothing to back up.'); return null; }
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const copy = SpreadsheetApp.create(DAILY_RM_ISSUES_RETIRED_SHEET_ + ' backup ' + new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', lastRow, lastCol);
  const target = copy.getSheets()[0];
  target.setName(DAILY_RM_ISSUES_RETIRED_SHEET_);
  for (let start = 0; start < values.length; start += DAILY_RM_ISSUES_RETIRE_CHUNK_) {
    const chunk = values.slice(start, start + DAILY_RM_ISSUES_RETIRE_CHUNK_);
    target.getRange(start + 1, 1, chunk.length, lastCol).setValues(chunk);
  }
  SpreadsheetApp.flush();
  const copiedRows = target.getLastRow();
  if (copiedRows !== lastRow) throw new Error('backupDailyRmIssuesTabNow: the backup holds ' + copiedRows + ' of ' + lastRow + ' rows - not recorded; run it again.');
  try { DriveApp.getFileById(copy.getId()).moveTo(archiveRootFolderGs_()); } catch (e) { Logger.log('backupDailyRmIssuesTabNow: backup made, but it could not be moved into the archive folder (it stays in My Drive): ' + e); }
  const rec = { id: copy.getId(), rows: lastRow, cols: lastCol, at: new Date().toISOString() };
  PropertiesService.getScriptProperties().setProperty(DAILY_RM_ISSUES_BACKUP_PROPERTY_, JSON.stringify(rec));
  Logger.log('backupDailyRmIssuesTabNow: copied ' + lastRow + ' row(s) (header included) x ' + lastCol + ' column(s) to "' + copy.getName() + '" ' + copy.getUrl());
  return { id: rec.id, url: copy.getUrl(), rows: lastRow, cols: lastCol };
}

// Throws unless backupDailyRmIssuesTabNow recorded a backup that still opens and holds `lastRow` rows and `lastCol` columns.
function assertDailyRmIssuesBackupGs_(lastRow, lastCol) {
  let rec = null;
  try { rec = JSON.parse(PropertiesService.getScriptProperties().getProperty(DAILY_RM_ISSUES_BACKUP_PROPERTY_) || 'null'); } catch (e) { rec = null; }
  if (!rec || !rec.id) throw new Error('retireDailyRmIssuesTabNow: no backup on record - run backupDailyRmIssuesTabNow() first. Nothing was deleted.');
  const copy = SpreadsheetApp.openById(rec.id).getSheets()[0];
  if (copy.getLastRow() !== lastRow || copy.getLastColumn() < lastCol) {
    throw new Error('retireDailyRmIssuesTabNow: the backup holds ' + copy.getLastRow() + ' row(s), the tab ' + lastRow + ' - run backupDailyRmIssuesTabNow() again. Nothing was deleted.');
  }
  return rec;
}

// One-off (function dropdown -> retireDailyRmIssuesTabNow -> Run), 2026-12-11. Removes the census's 22:50 trigger and its two Script
// Properties, archives EVERY row of the Daily_RM_Issues tab to Drive (CSV files of up to 5,000 rows under "Leads Dashboard Archive/
// Daily_RM_Issues", each logged in archive_log.csv) - but only once backupDailyRmIssuesTabNow has made a full copy that still
// opens with every row (assertDailyRmIssuesBackupGs_) - checks that the files hold every row, and only then deletes the tab. When an
// archive fails, the tab is NOT deleted (run it again: an identical archive file is reused, not duplicated). Safe to re-run: with the
// tab gone it only removes a leftover trigger. Returns { triggersRemoved, rowsArchived, files, tabDeleted }.
function retireDailyRmIssuesTabNow() {
  const out = { triggersRemoved: 0, rowsArchived: 0, files: [], tabDeleted: false };
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'captureDailyRmIssues') { ScriptApp.deleteTrigger(t); out.triggersRemoved++; }
  });
  const props = PropertiesService.getScriptProperties();
  ['DAILY_RM_ISSUE_DONE', 'DAILY_RM_ISSUE_DIAG'].forEach(function (k) { props.deleteProperty(k); });
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(DAILY_RM_ISSUES_RETIRED_SHEET_);
  if (!sheet) {
    Logger.log('retireDailyRmIssuesTabNow: no "' + DAILY_RM_ISSUES_RETIRED_SHEET_ + '" tab (already retired). Triggers removed: ' + out.triggersRemoved + '.');
    return out;
  }
  const lastRow = sheet.getLastRow(), lastCol = sheet.getLastColumn();
  out.backup = assertDailyRmIssuesBackupGs_(lastRow, lastCol).id;
  const header = lastCol ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
  const rows = (lastRow >= 2 && lastCol) ? sheet.getRange(2, 1, lastRow - 1, lastCol).getValues() : [];
  for (let start = 0; start < rows.length; start += DAILY_RM_ISSUES_RETIRE_CHUNK_) {
    const chunk = rows.slice(start, start + DAILY_RM_ISSUES_RETIRE_CHUNK_);
    const first = dailyRmIssueDateKeyGs_(chunk[0][0]) || 'undated', last = dailyRmIssueDateKeyGs_(chunk[chunk.length - 1][0]) || 'undated';
    const file = archiveRowsToDriveCsv_(DAILY_RM_ISSUES_RETIRED_SHEET_, header, chunk, 'retired_' + first + '_to_' + last + '_part' + (start / DAILY_RM_ISSUES_RETIRE_CHUNK_ + 1));
    if (!file) throw new Error('retireDailyRmIssuesTabNow: the archive of rows ' + (start + 2) + '-' + (start + 1 + chunk.length) + ' returned no file - the tab was NOT deleted.');
    out.files.push(file.getName());
    out.rowsArchived += chunk.length;
  }
  if (out.rowsArchived !== rows.length) throw new Error('retireDailyRmIssuesTabNow: archived ' + out.rowsArchived + ' of ' + rows.length + ' rows - the tab was NOT deleted.');
  ss.deleteSheet(sheet);
  out.tabDeleted = true;
  Logger.log('retireDailyRmIssuesTabNow: removed ' + out.triggersRemoved + ' trigger(s); archived ' + out.rowsArchived + ' row(s) to Drive in ' + out.files.length + ' file(s) (' + out.files.join(', ') + '); deleted the "' + DAILY_RM_ISSUES_RETIRED_SHEET_ + '" tab.');
  return out;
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
