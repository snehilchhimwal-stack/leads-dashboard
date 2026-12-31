/**
 * Email Infra — shared, cross-script email-sending infrastructure: retry
 * wrappers, the leads-tab reader, region-name mapping, ops alerting, and
 * the shared HTML report template. Used by OvernightEmailer.gs's own send
 * path AND by AllIssuesEmailer.gs, which calls essentially all of this
 * directly (readLeadsTab_, withRetry_/withSendRetry_, notifyOpsAlertGs_,
 * notifyLeadSendFailuresGs_, mainRegionForGs_, renderOvernightReportEmailHTML_).
 *
 * Split out of OvernightEmailer.gs (2026-08-28) as part of a full
 * compartmentalization pass — this was genuinely shared infrastructure
 * living in a file named for one specific script, which is what made it
 * easy to miss that AllIssuesEmailer.gs depended on nearly all of it.
 * Function/const names were NOT renamed as part of this move (several
 * still carry "Overnight"-flavored names, e.g. renderOvernightReportEmailHTML_ —
 * a rename is a separate, riskier change requiring every call site to be
 * found and updated) — only their FILE changed. Moving code between .gs
 * files in the SAME Apps Script project has no functional effect (one
 * shared namespace across every file in a project).
 *
 * Depends on Core.gs (esc_, resolveTabName_, buildColIndex_) and
 * RmHierarchy.gs (resolveRecipientBucketsForRms_, ALWAYS_CC_EMAILS_) —
 * load order between files doesn't matter to Apps Script.
 *
 * ============================== SETUP ==============================
 * Paste this in as its own file, alongside every other file in this
 * project. See Core.gs's own setup note for the full file list.
 * ================================================================================
 */

// TEMPORARY TEST OVERRIDE — leave '' for real sends. Set to a single email
// address (e.g. your own) to redirect EVERY resolved
// To/Cc on EVERY email this project sends — real recipients, RM_Hierarchy
// or Region_Recipients fallback alike, and even the always-cc leadership
// addresses — to just that one address, so a manual test run can never
// reach a real TL/RH/CH by accident. Applied in
// resolveRecipientEmailsForRegion_ below, the single choke point every
// send path already goes through (both OvernightEmailer.gs's own sends
// and AllIssuesEmailer.gs's). Blank this out again before trusting the
// daily triggers — while it's set, the real automation is effectively
// disabled. `let`, not `const` — Tests_Mocks.gs reassigns this (and
// restores it) for the duration of a test run so tests never need this
// file hand-edited; nothing in real production code ever reassigns it.
let TEST_MODE_OVERRIDE_EMAIL_ = '';

const REGION_RECIPIENTS_SHEET_ = 'Region_Recipients';

// ---- Corporate addresses are NOT in this public file (email audit P13 / F24) ----
// This repository is public. The ops, CH-level and Futwork-route addresses used to be string literals here (and the two
// leadership Cc addresses in RmHierarchy.gs). They now live ONLY in RmHierarchy.private.gs (git-ignored, pasted into the Apps
// Script project beside RmHierarchy.gs — the same file that already holds every employee's address): this file keeps the NAME
// of the person each role belongs to, and the address is looked up from that private table (lookupEmployeeEmail_,
// RmHierarchy.gs) when it is needed, never at load time (Apps Script does not guarantee file load order — see that function).
//
// The `let` address variables below are OVERRIDES: blank (the real setting) means "look it up by name"; Tests_Mocks.gs assigns
// them test addresses for the duration of a test run and restores them. Nothing in real production code assigns them. Read the
// address through the accessors (opsAlertEmailGs_ / chLevelEmailGs_ / futworkRouteEmailGs_), never the variable.
//
// If the private table is missing or a person has no row, the accessor falls back SAFELY and LOUDLY instead of dropping mail:
// ops -> the Spreadsheet's owner; CH-level and Futwork -> the ops address; leadership Cc -> skipped. The hourly watchdog
// (emailConfigProblemsGs_) alerts ops once a day while any of that is true.
const OPS_ALERT_NAME_ = 'Snehil Chhimwal';
// 2026-12-01 (user request: "remove Ashish Ivlekar from all emails"): the CH-level reports and the "no RM_Hierarchy match" backstop
// now go to the ops person only (chLevelReportRealToGs_ sends to ops alone when both names resolve to the same address).
const CH_LEVEL_NAME_ = 'Snehil Chhimwal';
const FUTWORK_ROUTE_NAME_ = 'Snehil Chhimwal';

// The address from the private employee table for a person's name — lower-cased, or '' when the table or the person is absent.
function resolvedEmailForNameGs_(name) {
  try {
    if (typeof lookupEmployeeEmail_ !== 'function') return '';
    return String(lookupEmployeeEmail_(name) || '').trim().toLowerCase();
  } catch (e) {
    Logger.log('resolvedEmailForNameGs_(' + name + ') failed: ' + e);
    return '';
  }
}
const _emailConfigWarned_ = {};
function warnEmailConfigOnceGs_(key, text) {
  if (_emailConfigWarned_[key]) return;
  _emailConfigWarned_[key] = true;
  Logger.log('EMAIL CONFIG WARNING: ' + text);
}

// Where a script alert goes when a script could NOT get an automated email out at all for some region/RM — no resolvable
// recipient, the send itself failed after retries, or a chain resolved all the way to a CH. These failures are otherwise
// invisible outside the Apps Script Executions log, which nobody watches proactively. `let`: test override, see above.
let OPS_ALERT_EMAIL_ = '';
function opsAlertEmailGs_() {
  if (OPS_ALERT_EMAIL_) return OPS_ALERT_EMAIL_;
  const resolved = resolvedEmailForNameGs_(OPS_ALERT_NAME_);
  if (resolved) return resolved;
  // Last resort: the workbook's owner (needs no extra OAuth scope). Better a possibly-wrong inbox than a silently lost alert.
  try {
    const owner = SpreadsheetApp.getActiveSpreadsheet().getOwner();
    const ownerEmail = owner && owner.getEmail ? String(owner.getEmail() || '').trim().toLowerCase() : '';
    if (ownerEmail) {
      warnEmailConfigOnceGs_('ops', 'no address for "' + OPS_ALERT_NAME_ + '" in the private employee table — ops alerts are going to the workbook owner (' + ownerEmail + ') instead.');
      return ownerEmail;
    }
  } catch (e) { /* no owner available */ }
  warnEmailConfigOnceGs_('ops', 'no address for "' + OPS_ALERT_NAME_ + '" in the private employee table and no workbook owner — ops alerts CANNOT be delivered.');
  return '';
}

// Second recipient specifically for CH-level reports (OvernightEmailer.gs's notifyChLevelLeadsGs_, AllIssuesEmailer.gs's
// notifyChLevelIssuesGs_) — leads held directly by the CEO or a Cluster Head/City Lead, with nobody below them to route through
// automatically, go to the ops address AND this one. Also the last-resort recipient of the "no RM_Hierarchy match" backstop
// bucket. Deliberately separate from the leadership Cc (RmHierarchy.gs alwaysCcEmailsGs_) — that applies to every normal
// per-RM email; this is scoped to CH-level reports only. `let`: test override, see above.
let CH_LEVEL_EMAIL_ = '';
function chLevelEmailGs_() {
  if (CH_LEVEL_EMAIL_) return CH_LEVEL_EMAIL_;
  const resolved = resolvedEmailForNameGs_(CH_LEVEL_NAME_);
  if (resolved) return resolved;
  warnEmailConfigOnceGs_('ch', 'no address for "' + CH_LEVEL_NAME_ + '" in the private employee table — CH-level mail is going to the ops address only.');
  return opsAlertEmailGs_();
}

// Any RM whose name contains "Futwork" (tele-calling vendor agents) is emailed ONLY here — never their manager chain,
// Region_Recipients, the CH backstop, or the leadership Cc. `let`: test override, see above.
let FUTWORK_ROUTE_EMAIL_ = '';
function futworkRouteEmailGs_() {
  if (FUTWORK_ROUTE_EMAIL_) return FUTWORK_ROUTE_EMAIL_;
  const resolved = resolvedEmailForNameGs_(FUTWORK_ROUTE_NAME_);
  if (resolved) return resolved;
  warnEmailConfigOnceGs_('futwork', 'no address for "' + FUTWORK_ROUTE_NAME_ + '" in the private employee table — the Futwork email is going to the ops address instead.');
  return opsAlertEmailGs_();
}

// What is NOT resolvable right now: [{ key, detail }]. Empty = every configured address comes from a real source. Used by the
// hourly watchdog (checkEmailJobsCompletedGs_) and showEmailConfigNow. Overrides count as resolved (a test run is not a problem).
function emailConfigProblemsGs_() {
  const problems = [];
  const need = function (key, override, name, effect) {
    if (!override && !resolvedEmailForNameGs_(name)) problems.push({ key: key, detail: 'no address for "' + name + '" in the private employee table (RmHierarchy.private.gs) — ' + effect });
  };
  need('ops', OPS_ALERT_EMAIL_, OPS_ALERT_NAME_, 'ops alerts fall back to the workbook owner.');
  need('ch', CH_LEVEL_EMAIL_, CH_LEVEL_NAME_, 'CH-level reports and the "no RM_Hierarchy match" backstop go to the ops address only.');
  need('futwork', FUTWORK_ROUTE_EMAIL_, FUTWORK_ROUTE_NAME_, 'the Futwork email goes to the ops address.');
  if (!Array.isArray(ALWAYS_CC_EMAILS_)) {
    LEADERSHIP_NAMES_.forEach(function (name) {
      if (!resolvedEmailForNameGs_(name)) problems.push({ key: 'leadership:' + name.toLowerCase(), detail: 'no address for "' + name + '" in the private employee table — the leadership Cc is being SKIPPED for them on every email.' });
    });
  }
  problems.push.apply(problems, pnlHeadConfigProblemsGs_());
  problems.push.apply(problems, regionRecipientsConfigProblemsGs_());
  return problems;
}

// EI-8 (2026-11-05, user request): a Region_Recipients row is only ever used when its region matches - ignoring case, spacing
// and -/_ (legacyRecipientForRegionGs_) - one of the region keys the emails group by: a main region of REGION_GROUP_MAP_
// ('Pune', never 'Pune East') or 'Futwork'. A typo ("Navi Mumabi") or a sub-region name made that row's address silently unused;
// the watchdog now names such a row once per day. Read-only: the tab is only read when it already exists (never created here),
// and an unreadable tab is logged, not reported.
function regionRecipientsConfigProblemsGs_() {
  let rows;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss || typeof ss.getSheetByName !== 'function') return [];
    const sheet = ss.getSheetByName(REGION_RECIPIENTS_SHEET_);
    if (!sheet) return [];
    const lastRow = sheet.getLastRow();
    rows = lastRow < 2 ? [] : sheet.getRange(2, 1, lastRow - 1, 2).getValues();
  } catch (e) {
    Logger.log('regionRecipientsConfigProblemsGs_: Region_Recipients could not be read - not checked: ' + e);
    return [];
  }
  const known = {};
  Object.keys(REGION_GROUP_MAP_).forEach(function (k) { known[normRegionKeyGs_(REGION_GROUP_MAP_[k])] = REGION_GROUP_MAP_[k]; });
  known[normRegionKeyGs_('Futwork')] = 'Futwork';
  const names = Object.keys(known).map(function (k) { return known[k]; }).sort();
  return rows.filter(function (r) {
    const region = String(r[0] || '').trim();
    return region && String(r[1] || '').trim() && !known[normRegionKeyGs_(region)];
  }).map(function (r) {
    const region = String(r[0]).trim();
    return { key: 'regionRecipients:' + normRegionKeyGs_(region), detail: 'Region_Recipients has a row for "' + region + '", which matches no region the emails use, so its address is never used. Rename it to one of: ' + names.join(', ') + '.' };
  });
}

// EI-11 (audit 2026-10-13): a P&L head's address comes from Manager_Directory, not the private table, so a missing row dropped
// the region's P&L Cc on every run with only a Logger line. Read-only: the sheets are only read when both already exist (never
// created here), and an unreadable directory is logged, not reported (the watchdog must not alert on its own read failure).
function pnlHeadConfigProblemsGs_() {
  const names = {};
  Object.keys(REGION_PNL_HEAD_CC_ || {}).forEach(function (region) {
    const name = String(REGION_PNL_HEAD_CC_[region] || '').trim();
    if (name) (names[name] = names[name] || []).push(region);
  });
  if (!Object.keys(names).length) return [];
  let emails;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss || typeof ss.getSheetByName !== 'function' || !ss.getSheetByName(RM_HIERARCHY_SHEET_) || !ss.getSheetByName(MANAGER_DIRECTORY_SHEET_)) return [];
    emails = managerDirectoryEmailsGs_(ss);
  } catch (e) {
    Logger.log('pnlHeadConfigProblemsGs_: Manager_Directory could not be read — P&L Cc not checked: ' + e);
    return [];
  }
  return Object.keys(names).filter(function (name) { return !String(managerEmailByNameGs_(emails, name) || '').trim(); }).map(function (name) {
    return { key: 'pnl:' + name.toLowerCase(), detail: 'no address for the P&L head "' + name + '" in Manager_Directory — the P&L Cc is being SKIPPED on every email for ' + names[name].join(', ') + '.' };
  });
}

// P4 (2026-12-11): { managerNameLowerCase: email } from Manager_Directory alone - the same rows loadRmHierarchyAndEmails_ (RmHierarchy.gs) reads into
// emailByManagerNameLower, without also reading all of RM_Hierarchy, which the P&L check does not need. Throws when the tab cannot be read.
function managerDirectoryEmailsGs_(ss) {
  const sheet = ss.getSheetByName(MANAGER_DIRECTORY_SHEET_);
  return withRetry_(function () {
    const out = {};
    const last = sheet.getLastRow();
    if (last < 2) return out;
    sheet.getRange(2, 1, last - 1, 4).getValues().forEach(function (row) {
      const name = String(row[0] || '').trim().toLowerCase();
      const email = String(row[3] || '').trim();
      if (name && email) out[name] = email;
    });
    return out;
  }, 'managerDirectoryEmailsGs_');
}

// Logs where each configured address comes from (the Executions log) — for a human checking a deploy.
function showEmailConfigNow() {
  Logger.log('ops alert      : ' + (OPS_ALERT_EMAIL_ ? 'OVERRIDE ' : '') + (opsAlertEmailGs_() || '(none)'));
  Logger.log('CH-level       : ' + (CH_LEVEL_EMAIL_ ? 'OVERRIDE ' : '') + (chLevelEmailGs_() || '(none)'));
  Logger.log('Futwork route  : ' + (FUTWORK_ROUTE_EMAIL_ ? 'OVERRIDE ' : '') + (futworkRouteEmailGs_() || '(none)'));
  Logger.log('leadership Cc  : ' + (Array.isArray(ALWAYS_CC_EMAILS_) ? 'OVERRIDE ' : '') + (alwaysCcEmailsGs_().join(', ') || '(none)'));
  const problems = emailConfigProblemsGs_();
  Logger.log(problems.length ? 'PROBLEMS:\n  ' + problems.map(function (p) { return p.detail; }).join('\n  ') : 'Every configured address resolves.');
}
function isFutworkRmNameGs_(name) { return /futwork/i.test(String(name || '')); }

// P&L head Cc'd on every automatic email for a region (2026-09-26, "add pnl head of Hyderabad and Bangalore in cc";
// 2026-09-30, "also add pnl head in cc for both the region of each email" [Thane, Navi Mumbai]).
// Holds NAMES, not addresses — this repo is public, so the address is looked up at send time from Manager_Directory
// (filled from RmHierarchy.private.gs, which is never committed). Source of the names: the HR export's P&L column.
// Keyed by region; `let` for test-overridability.
let REGION_PNL_HEAD_CC_ = { 'Hyderabad': 'Mukesh Mishra', 'Bangalore': 'Mukesh Mishra', 'Thane': 'Shitij Kaushal', 'Navi Mumbai': 'Shitij Kaushal' };

// The email address of a region's P&L head, or '' when the region has none configured or Manager_Directory has no
// address for that name (logged, never thrown — a missing Cc must not stop an email).
function regionPnlHeadEmailGs_(ss, region, hierarchyData) {
  const key = String(region || '').trim().toLowerCase();
  let name = '';
  Object.keys(REGION_PNL_HEAD_CC_).forEach(function (r) {
    if (r.trim().toLowerCase() === key) name = String(REGION_PNL_HEAD_CC_[r] || '').trim();
  });
  if (!name) return '';
  const data = hierarchyData || loadRmHierarchyAndEmails_(ss);
  const email = String(managerEmailByNameGs_(data.emailByManagerNameLower, name) || '').trim();
  if (!email) Logger.log('No email on record in Manager_Directory for the ' + region + ' P&L head "' + name + '" - so no P&L Cc was added.');
  return email;
}

// Adds a P&L head's address to a Cc list (comma text in, comma text or undefined out). Never Cc's someone who is
// already the To of this email, and never duplicates an address already present.
function withRegionPnlHeadCcGs_(pnlHeadEmail, to, cc) {
  const list = String(cc || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  const head = String(pnlHeadEmail || '').trim();
  if (head) {
    const taken = {};
    list.concat(String(to || '').split(',')).forEach(function (e) { taken[String(e).trim().toLowerCase()] = true; });
    if (!taken[head.toLowerCase()]) list.push(head);
  }
  return list.join(',') || undefined;
}

// TEST MODE must never write production state (log rows, checkpoint state) — a 2026-09-24 test run's rows
// made the real 17:00 job skip every region and later sent Checkpoint 1 to the tester instead of managers.
function writeUnlessTestModeGs_(fn, label) {
  if (TEST_MODE_OVERRIDE_EMAIL_) { Logger.log('TEST MODE — skipped production write: ' + label); return undefined; }
  // flush() inside the retry: Sheets reports a bad write (e.g. a cell over 50,000 chars) only on the NEXT sheet call,
  // which was outside every caller's try/catch and aborted the whole 2026-09-25 13:00 run.
  return withRetry_(function () { const result = fn(); SpreadsheetApp.flush(); return result; }, label);
}

// Changed 2026-10-05 (email audit P7 / F10). Every log append runs inside a retry wrapper (withRetry_ / writeUnlessTestModeGs_),
// and a timeout can arrive AFTER Sheets already wrote the row — the retry then appended a SECOND identical row, and a duplicate
// Overnight_Log row becomes a duplicate 13:00 reply into the same thread. appendRowOnceGs_ returns the write as a closure to
// hand to those wrappers: its first attempt just appends; any later attempt first looks for THIS row (by its key column —
// the Gmail thread id, unique per sent email) in the last APPEND_ONCE_TAIL_ROWS_ rows and, if it is already there, does
// nothing. No extra Sheets read on the normal, first-attempt path. A blank key cannot be matched, so it appends as before.
const APPEND_ONCE_TAIL_ROWS_ = 100;
function appendRowOnceGs_(sheet, row, keyIndex) {
  const rawKey = row[keyIndex];
  const key = (rawKey === undefined || rawKey === null) ? '' : String(rawKey).trim();
  let attempted = false;
  return function () {
    if (attempted && key) {
      const lastRow = sheet.getLastRow();
      if (lastRow >= 2) {
        const firstRow = Math.max(2, lastRow - APPEND_ONCE_TAIL_ROWS_ + 1);
        const tail = sheet.getRange(firstRow, keyIndex + 1, lastRow - firstRow + 1, 1).getValues();
        for (let i = 0; i < tail.length; i++) {
          if (String(tail[i][0]).trim() === key) return false; // an earlier attempt already landed — do not append a second copy
        }
      }
    }
    attempted = true; // set BEFORE the write: an attempt that throws may still have written
    sheet.appendRow(row);
    return true;
  };
}

// Sheets rejects a cell over 50,000 characters. Serializes entries for one cell, dropping trailing entries (and alerting
// ops) rather than ever attempting an oversize write.
const MAX_CELL_JSON_CHARS_ = 45000;
function jsonForCellGs_(entries, label) {
  let list = entries || [];
  let json = JSON.stringify(list);
  if (json.length <= MAX_CELL_JSON_CHARS_) return json;
  const total = list.length;
  while (list.length > 0 && json.length > MAX_CELL_JSON_CHARS_) {
    list = list.slice(0, Math.floor(list.length * 0.9));
    json = JSON.stringify(list);
  }
  notifyOpsAlertGs_('A log cell was too large and was truncated (' + label + ')', [
    label + ': ' + total + ' entries did not fit in one cell (limit 50,000 characters); kept the first ' + list.length + '.',
    'The email itself was not affected — only the stored copy used by the later follow-up checkpoints is shorter.',
  ]);
  return json;
}

// CH-level reports go to OPS + CH, or only the tester in TEST MODE (both sends used to ignore TEST MODE).
function chLevelReportToGs_() {
  if (TEST_MODE_OVERRIDE_EMAIL_) return TEST_MODE_OVERRIDE_EMAIL_;
  return chLevelReportRealToGs_();
}
// The real (pre-TEST-MODE-override) recipients of a CH-level report.
function chLevelReportRealToGs_() {
  const ops = opsAlertEmailGs_(), ch = chLevelEmailGs_();
  return (ch && ch !== ops) ? ops + ',' + ch : ops; // chLevelEmailGs_ falls back to the ops address: never "a,a"
}

// CH-level reports once per day (email audit P10 / F11). A CH-level report (a CH personally holding leads, or an RM whose chain
// resolves up to a CH) is sent to OPS + the CH-level address, but it was never LOGGED: the region guards of the 10:00 and 17:00
// jobs key off a log row, which a region with ONLY CH-level leads never gets — so every re-run of the job re-sent the same
// report. (A region that also had a normal bucket was protected by that bucket's row.) The record below is one Script
// Property per report type, `EMAIL_CH_REPORTS_<kind>` = `{day, keys: ['<region>|<ch>', ...]}`; it holds only TODAY's keys and
// is replaced when the IST day changes, so it never grows. Same-day only, like the region guards: a re-run is a recovery action,
// not a way to pick up leads that arrived later. Fails OPEN — an unreadable or unwritable record means the report may be sent
// again (annoying), never that it is withheld (harmful). TEST MODE neither reads nor writes it (a test run must not be
// suppressed by, or write into, production state — same rule as the region guards).
const CH_REPORT_KINDS_ = { overnight: 'overnight', allIssues: 'allissues' };
function chReportKeyGs_(region, chName) {
  return String(region || '').trim().toLowerCase() + '|' + String(chName || '').trim().toLowerCase();
}
function chReportPropertyGs_(kind) { return 'EMAIL_CH_REPORTS_' + kind; }
function readChReportsTodayGs_(kind) {
  try {
    if (typeof PropertiesService === 'undefined') return null;
    const raw = PropertiesService.getScriptProperties().getProperty(chReportPropertyGs_(kind));
    const rec = raw ? JSON.parse(raw) : null;
    return (rec && rec.day === istDayKeyGs_(new Date()) && Array.isArray(rec.keys)) ? rec.keys : [];
  } catch (e) {
    Logger.log('CH-level report record (' + kind + ') could not be read — treating it as "not sent yet": ' + e);
    return null;
  }
}
// true when this report type was already sent today for this region + CH.
function wasChReportSentTodayGs_(kind, region, chName) {
  if (TEST_MODE_OVERRIDE_EMAIL_) return false;
  const keys = readChReportsTodayGs_(kind);
  return !!keys && keys.indexOf(chReportKeyGs_(region, chName)) !== -1;
}
// Records a SUCCESSFUL send. Never throws.
function markChReportSentGs_(kind, region, chName) {
  if (TEST_MODE_OVERRIDE_EMAIL_) return false;
  try {
    if (typeof PropertiesService === 'undefined') return false;
    // EI-3 (audit 2026-10-13): a failed READ (the Properties service erred) must not be followed by a write — writing [this key]
    // alone would erase today's earlier marks, and a same-day re-run would re-send those reports. Not marking fails open. A record
    // that was read but cannot be parsed is damaged, not unknown: it is replaced (repaired), as before.
    let raw;
    try {
      raw = PropertiesService.getScriptProperties().getProperty(chReportPropertyGs_(kind));
    } catch (readErr) {
      Logger.log('CH-level report record (' + kind + ') could not be read — not overwriting it; this report may be re-sent by a same-day re-run: ' + readErr);
      return false;
    }
    let rec = null;
    try { rec = raw ? JSON.parse(raw) : null; } catch (parseErr) { rec = null; }
    const keys = (rec && rec.day === istDayKeyGs_(new Date()) && Array.isArray(rec.keys)) ? rec.keys : [];
    const key = chReportKeyGs_(region, chName);
    if (keys.indexOf(key) === -1) keys.push(key);
    PropertiesService.getScriptProperties().setProperty(chReportPropertyGs_(kind), JSON.stringify({ day: istDayKeyGs_(new Date()), keys: keys }));
    return true;
  } catch (e) {
    Logger.log('CH-level report record (' + kind + ') could not be written — this report may be re-sent by a same-day re-run: ' + e);
    return false;
  }
}

// Futwork leads from EVERY region are grouped under this one pseudo-region, so each job (17:00 / 10:00 / 13:00)
// sends ONE Futwork email; each lead keeps its real region (.region) and the email shows them as separate bands.
const FUTWORK_REGION_KEY_ = 'Futwork';
function regionKeyForRmGs_(rmName, region) { return isFutworkRmNameGs_(rmName) ? FUTWORK_REGION_KEY_ : region; }

// 2026-10-16: a person whose 17:00 buckets are combined across regions (ALL_ISSUES_CONSOLIDATED_RECIPIENTS_, AllIssuesEmailer.gs)
// gets ONE email keyed by this pseudo-region, e.g. 'Multi-region: Rajesh Muni'. Like Futwork, each lead keeps its real region,
// and the 10:00 Checkpoint 1 / 13:00 Checkpoint 2 follow that one row as one bucket (isMultiRegionKeyGs_).
// 2026-11-25 (user request: follow-up "more readable to sales team"): a Suggested Follow-up cell shows its first sentence -
// the action ("Call again before 12 pm + send WhatsApp.") - in bold, the reason after it as plain text. Escaped like any cell.
function followupCellHtmlGs_(text) {
  const t = String(text == null ? '' : text);
  const cut = t.indexOf('. ');
  if (cut < 1 || cut > 200) return esc_(t);
  return '<b>' + esc_(t.slice(0, cut + 1)) + '</b>' + esc_(t.slice(cut + 1));
}
// ===== One CH-level (Ops) report per person per run (2026-11-25, user request) =====
// CH-level reports used to go out once per REGION from inside each run's region loop, so a person holding leads in two regions
// got two Ops emails. A run now opens this buffer before its region loop and flushes it after: every person's reports are merged
// into ONE email per run (10:00 overnight, 17:00 issues), leads grouped by region, the regions listed in the subject
// ("Mukesh Mishra Admin (Bangalore, Hyderabad) Google Leads With Issue ..."). A single-region report is exactly what it was.
// Called with no open buffer (tests, a one-off console call), notifyChLevel*Gs_ still sends straight away.
let CH_LEVEL_REPORT_BUFFER_ = null;
function chLevelBufferStartGs_() { CH_LEVEL_REPORT_BUFFER_ = []; }
function chLevelBufferFlushGs_() {
  const buf = CH_LEVEL_REPORT_BUFFER_;
  CH_LEVEL_REPORT_BUFFER_ = null;
  if (!buf || !buf.length) return;
  const groups = {}, order = [];
  buf.forEach(function (item) {
    const byCh = groupChLevelRmsByCh_(item.chLevelRms);
    Object.keys(byCh).forEach(function (chName) {
      const key = item.kind + '|' + chName;
      if (!groups[key]) { groups[key] = { kind: item.kind, chName: chName, chRole: byCh[chName].chRole, extra: item.extra, ledger: item.ledger, parts: [] }; order.push(key); }
      groups[key].parts.push({ region: item.region, rmNames: byCh[chName].rmNames, rmToLeads: item.rmToLeads });
    });
  });
  order.forEach(function (key) {
    const g = groups[key];
    try {
      if (g.kind === 'issues') sendChLevelIssuesReportGs_(g.chName, g.chRole, g.parts, g.extra.win, g.ledger);
      else sendChLevelOvernightReportGs_(g.chName, g.chRole, g.parts, g.extra.dateLabel, g.ledger);
    } catch (e) {
      Logger.log('chLevelBufferFlushGs_: the ' + g.kind + ' CH-level report for ' + g.chName + ' failed: ' + e);
    }
  });
}
// The live parts of one person's report: each region's leads grouped by RM, regions with no leads or already reported today dropped.
function chLevelLivePartsGs_(kind, chName, parts, logTag) {
  const live = [];
  (parts || []).forEach(function (p) {
    const g = groupLeadsByRmAndFlatten_(p.rmNames, p.rmToLeads);
    if (!g.allLeads.length) { Logger.log(logTag + ': no leads for the CH-level RM(s) ' + p.rmNames.join(', ') + ' (' + p.region + ') - not included.'); return; }
    // Once per day per region + CH (email audit P10 / F11) - see wasChReportSentTodayGs_ (EmailInfra.gs).
    if (wasChReportSentTodayGs_(kind, p.region, chName)) { Logger.log(logTag + ': ' + chName + ' (' + p.region + ') was already reported today - not re-sending.'); return; }
    live.push({ region: p.region, rmNames: p.rmNames, g: g });
  });
  return live;
}

const CONSOLIDATED_REGION_KEY_PREFIX_ = 'Multi-region: ';
function consolidatedRegionKeyGs_(personName) { return CONSOLIDATED_REGION_KEY_PREFIX_ + String(personName || '').trim(); }
// True for a pseudo-region whose leads span several real regions (Futwork, or a consolidated person's key).
function isMultiRegionKeyGs_(regionKey) {
  const k = String(regionKey || '');
  return k === FUTWORK_REGION_KEY_ || k.indexOf(CONSOLIDATED_REGION_KEY_PREFIX_) === 0;
}

// Real regions (sorted) + lead counts for items carrying .region, e.g. { regions: ['Pune','Thane'], label: 'Pune (3) · Thane (1)' }.
function regionSummaryGs_(items) {
  const counts = {};
  (items || []).forEach(function (i) { if (i && i.region) counts[i.region] = (counts[i.region] || 0) + 1; });
  const regions = Object.keys(counts).sort();
  return { regions: regions, counts: counts, label: regions.map(function (r) { return r + ' (' + counts[r] + ')'; }).join(' · ') };
}

// Header opts for an email: the region itself, or — for a multi-region pseudo-region (Futwork, consolidated person) — every real region spelled out.
function regionHeaderOptsGs_(regionKey, items) {
  if (!isMultiRegionKeyGs_(regionKey)) return { region: regionKey };
  const s = regionSummaryGs_(items);
  if (!s.regions.length) return { region: regionKey };
  return { region: s.regions.join(', '), regionLabel: (s.regions.length === 1 ? 'Region: ' : 'Regions: ') + s.label };
}

// Splits items by real region (sorted) and lets sectionsForRegion(region, regionItems) build that region's sections;
// the first section of each region carries a region band so regions stay visibly separate inside one email.
function sectionsByRegionGs_(items, sectionsForRegion) {
  const byRegion = {};
  items.forEach(function (i) { const r = i.region || 'Unknown region'; (byRegion[r] = byRegion[r] || []).push(i); });
  const out = [];
  Object.keys(byRegion).sort().forEach(function (region) {
    const secs = sectionsForRegion(region, byRegion[region]);
    if (secs.length) secs[0].regionBand = region + ' — ' + byRegion[region].length + (byRegion[region].length === 1 ? ' lead' : ' leads');
    out.push.apply(out, secs);
  });
  return out;
}

// First occurrence of each lead wins — merged buckets must not repeat a lead. N-2 (audit 2026-11-04): "the same lead" is the
// same lead_id under the same RM (leadRmKeyGs_, SlaEngine.gs); two RMs' copies of a shared customer both stay, per the
// one-copy-per-RM rule. Entries without an RM dedupe on lead_id alone, as before.
function dedupeByLeadIdGs_(entries) {
  const seen = {};
  return (entries || []).filter(function (e) {
    if (!e || e.lead_id === undefined) return false;
    const k = leadRmKeyGs_(e);
    if (seen[k]) return false;
    seen[k] = true;
    return true;
  });
}

// ---- D-1 (audit 2026-11-04): lead selection shared by the 10:00 (OvernightEmailer.gs) and 17:00 (AllIssuesEmailer.gs) jobs ----
// These three steps used to be two hand-kept copies; the jobs' own rules (which SLA issue, which window, what the email shows)
// stay in each job.

// The scope gate for one leads row: a lead id; Google Search / Non-UTM (passesGoogleNonUtmSearchGs_, checked first); assigned
// (a real Date cell) inside [win.from, win.to]; one of the configured regions (mainRegionForGs_); and open (isOpenLead_, which
// also excludes Opportunity+). Returns null when the row is out of scope, else the fields both jobs build on:
// { leadId, main, stage, RM ('Unassigned' when blank), TL, identityKey (one copy per customer PER RM), stageRank }.
function emailCandidateBaseGs_(row, colIndex, win) {
  const leadId = String(getVal_(row, colIndex, 'lead_id') || '').trim();
  if (!leadId) return null;
  if (!passesGoogleNonUtmSearchGs_(getVal_(row, colIndex, 'group_source'), getVal_(row, colIndex, 'source_bucket'))) return null;
  const createdRaw = getVal_(row, colIndex, 'lead_assigned_at');
  const created = createdRaw instanceof Date ? createdRaw : null;
  if (!created || created < win.from || created > win.to) return null;
  const main = mainRegionForGs_(getVal_(row, colIndex, 'region'));
  if (!main) return null;
  const stage = String(getVal_(row, colIndex, 'current_stage') || '').trim();
  if (!isOpenLead_(stage, getVal_(row, colIndex, 'closing_reason'), getVal_(row, colIndex, 'lead_closing_reason'))) return null;
  const RM = String(getVal_(row, colIndex, 'RM') || '').trim() || 'Unassigned';
  const clientId = String(getVal_(row, colIndex, 'client_id') || '').trim();
  return {
    leadId: leadId, main: main, stage: stage, RM: RM,
    TL: String(getVal_(row, colIndex, 'TL') || '').trim(),
    identityKey: (clientId || ('l:' + leadId)) + '|' + RM.toLowerCase(),
    stageRank: FUNNEL_ORDER_.indexOf(canonicalStage_(stage) || ''),
  };
}

// Candidates with the same identityKey collapse to one: the copy furthest in the funnel (higher stageRank; the first seen on a
// tie). Order is first-seen order. Returns { leads, dupedAwayCount }.
function dedupeEmailCandidatesGs_(candidates) {
  const byIdentity = new Map();
  let dupedAwayCount = 0;
  (candidates || []).forEach(function (l) {
    const existing = byIdentity.get(l.identityKey);
    if (!existing) { byIdentity.set(l.identityKey, l); return; }
    dupedAwayCount++;
    if (l.stageRank > existing.stageRank) byIdentity.set(l.identityKey, l);
  });
  return { leads: Array.from(byIdentity.values()), dupedAwayCount: dupedAwayCount };
}

// Region key (regionKeyForRmGs_: Futwork RMs' leads from every region share one key) -> leads, each reduced to `keys` in that
// order (the order is kept because the entries are stored as JSON in AllIssues_Log / Overnight_Log).
function groupEmailLeadsByRegionGs_(leads, keys) {
  const byRegion = {};
  (leads || []).forEach(function (l) {
    const groupKey = regionKeyForRmGs_(l.RM, l.region);
    if (!byRegion[groupKey]) byRegion[groupKey] = [];
    const out = {};
    keys.forEach(function (k) { out[k] = l[k]; });
    byRegion[groupKey].push(out);
  });
  return byRegion;
}

// Best-effort alert for a send that could not happen at all this run —
// wrapped in its own try/catch so a failure to send the ALERT itself can
// never take down the real run it's reporting on. Kept deliberately
// plain-text/no-frills — this is an ops ping, not a report. Always to
// OPS_ALERT_EMAIL_ only, no Cc.
//
// Changed 2026-10-05 (email audit P9 / F21): the alert used to be ONE un-retried GmailApp call, so an alert about a platform
// outage was lost to that same outage (the 2 Oct 13:00 failure left no alert at all). It now tries GmailApp twice (3 s apart),
// then a second path — the Advanced Gmail Service, already authorized for the threaded replies — and only then gives up (logged).
// A retry after an ambiguous timeout can deliver the alert twice; a duplicate alert is harmless, a lost one is not. Returns true
// when some path sent it.
function notifyOpsAlertGs_(subject, bodyLines, opts) {
  // Email Ops EO-2 (plan decision D2): while one of the three email jobs runs, an alert is recorded as an incident at once but SENT only
  // after the job, as one message behind a count of how many emails went out - an error never delays or interrupts the safe work.
  // opts.immediate (a whole-job failure: nothing left to confirm) sends at once; opts.severity / opts.scope override the guess.
  const immediate = !!(opts && opts.immediate);
  const hold = EMAIL_ALERT_HOLD_;
  const held = !!(hold && !immediate);
  let incidentId = '';
  if (typeof incidentRecordGs_ === 'function') {
    try { incidentId = incidentRecordGs_({ subject: subject, bodyLines: bodyLines, job: hold ? hold.job : '', held: held, severity: opts && opts.severity, scope: opts && opts.scope }); } catch (incidentErr) { incidentId = ''; }
  }
  if (held) { hold.items.push({ subject: subject, bodyLines: bodyLines, incidentId: incidentId }); return true; }
  const sent = sendOpsAlertNowGs_(subject, bodyLines);
  if (incidentId && typeof incidentNotifiedGs_ === 'function') incidentNotifiedGs_([incidentId], sent ? 'SENT' : 'SEND-FAILED');
  return sent;
}

// The actual send of an ops alert (the retries and the second path described above). Returns true when some path sent it.
function sendOpsAlertNowGs_(subject, bodyLines) {
  const fullSubject = '[Overnight Emailer] ' + subject;
  const body = bodyLines.join('\n');
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      GmailApp.sendEmail(opsAlertEmailGs_(), fullSubject, body);
      return true;
    } catch (e) {
      Logger.log('notifyOpsAlertGs_: GmailApp send failed (attempt ' + attempt + '/2) for alert "' + subject + '": ' + e);
      if (attempt === 1) Utilities.sleep(3000);
    }
  }
  try {
    sendOpsAlertViaGmailApiGs_(fullSubject, body);
    return true;
  } catch (e2) {
    Logger.log('notifyOpsAlertGs_ failed to send its own alert ("' + subject + '") by every path: ' + e2);
    return false;
  }
}

// Second send path for an ops alert: a plain-text raw MIME message through the Advanced Gmail Service. Non-ASCII subjects
// (the alerts use an em dash) are sent as an RFC 2047 encoded word; a line break can never reach a header.
function sendOpsAlertViaGmailApiGs_(subject, body) {
  if (typeof Gmail === 'undefined' || !Gmail || !Gmail.Users || !Gmail.Users.Messages) throw new Error('the Advanced Gmail Service is not available');
  const cleanSubject = String(subject).replace(/[\r\n]+/g, ' ');
  const encodedSubject = /^[\x20-\x7e]*$/.test(cleanSubject)
    ? cleanSubject
    : '=?UTF-8?B?' + Utilities.base64Encode(Utilities.newBlob(cleanSubject).getBytes()) + '?=';
  // EI-10 (audit 2026-10-13): the body (em dashes, stack traces with long lines) was sent as raw 8-bit text under an implied
  // 7bit encoding. It is now base64 (76-character lines), which is valid for any content.
  const encodedBody = Utilities.base64Encode(Utilities.newBlob(String(body)).getBytes()).replace(/(.{76})/g, '$1\r\n');
  const mime = ['To: ' + opsAlertEmailGs_(), 'Subject: ' + encodedSubject, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', encodedBody].join('\r\n');
  return Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(Utilities.newBlob(mime).getBytes()) }, 'me');
}

// "yyyy-MM-dd HH:mm:ss" in IST for NOW (or the given date) — the stamp every log cell uses. Log stamps are taken at the moment of
// the write, not the job's start time (email audit P9 / F12: the 3 Oct reply went out at 13:12 but was stamped 13:01:49).
function istStampGs_(date) {
  return Utilities.formatDate(date || new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss');
}

// ONE consolidated report, across every region in a run, naming every
// LEAD (not just region/RM) that got no automated email at all — either
// its RM had no resolvable recipient anywhere (not in RM_Hierarchy,
// excluded, no manager email — and no Region_Recipients fallback either)
// or its bucket's real send failed after retries. Per explicit request:
// one row per lead with the RM, the computed To/Cc chain (blank when
// there genuinely was none to compute), and the specific reason. Sent to
// OPS_ALERT_EMAIL_ only — this is a diagnostic audit trail, not a report
// anyone else needs to see. Entries is [{lead_id, RM, to, cc, reason}].
// Called once, at the end of a run, rather than per-region — one
// complete picture of everything that didn't go out, instead of several
// small alerts scattered across the run. Reused directly by
// AllIssuesEmailer.gs — no separate copy needed just because the run
// that produced the entries is different.
// opts (optional; EI-2, audit 2026-10-13 — the 17:00 run used to get the overnight job's wording): { emailLabel: the kind of
// email the leads missed (default 'overnight'), retryNote: what a later run does about them (default: the overnight window
// note), runLabel: a prefix for the subject, e.g. 'Recovery' }.
function notifyLeadSendFailuresGs_(entries, opts) {
  if (!entries.length) return;
  const o = opts || {};
  const emailLabel = o.emailLabel || 'overnight';
  const retryNote = o.retryNote || 'the window is fixed to this morning\'s run, so tomorrow\'s run will NOT retry them.';
  const dateLabel = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'd MMM yyyy');
  const subject = (o.runLabel ? o.runLabel + ': ' : '') + 'Leads NOT sent (' + entries.length + ') - ' + dateLabel;
  const html = renderOvernightReportEmailHTML_({
    title: 'Leads Not Sent',
    region: 'All regions',
    subtitle: entries.length + ' lead(s) got no automated ' + emailLabel + ' email this run',
    kpis: [
      { value: entries.length, label: entries.length === 1 ? 'Lead Not Sent' : 'Leads Not Sent', bg: '#fee2e2', fg: '#dc2626' },
    ],
    action: 'Review each row below and either fix the underlying RM_Hierarchy/Manager_Directory gap, or follow up on these leads manually — ' + retryNote,
    sections: [{
      heading: 'Not Sent', accent: { fg: '#dc2626', headerBg: '#fee2e2', bg: '#fef2f2' },
      columns: ['Lead ID', 'RM', 'To', 'Cc', 'Reason'],
      rows: entries.map(function (e) { return [e.lead_id, e.RM, e.to || '(none)', e.cc || '(none)', e.reason]; }),
    }],
    footerNote: 'This is an internal ops report — not sent to any RM or manager.',
  });
  const plainBody = entries.map(function (e) {
    return 'Lead ' + e.lead_id + ' (RM: ' + e.RM + ') — To: ' + (e.to || '(none)') + ', Cc: ' + (e.cc || '(none)') + ' — ' + e.reason;
  }).join('\n');
  try {
    GmailApp.sendEmail(opsAlertEmailGs_(), subject, plainBody, { htmlBody: html });
  } catch (e) {
    Logger.log('notifyLeadSendFailuresGs_ failed to send its own report: ' + e);
    // EI-1 (audit 2026-10-13): the Gmail trouble that caused these failures most likely also failed this one call, and the
    // report was then lost. Fall back to the ops alert path (incident record, retries, the Advanced Gmail Service) as plain text.
    try {
      notifyOpsAlertGs_(subject, ['The HTML "Leads NOT sent" report could not be sent (' + e + '), so here it is as plain text.', ''].concat(plainBody.split('\n')));
    } catch (e2) {
      Logger.log('notifyLeadSendFailuresGs_: the plain-text fallback failed too: ' + e2);
    }
  }
}

// Mirrors REGION_GROUP_MAP in reports.js — keep the two in sync if either
// changes. Only these 11 main regions get an automated email; a raw region
// value not listed here (or a numbered/directional sub-region not covered by
// the trailing-suffix fallback below) is skipped, same as the dashboard's
// own reportScopeNotice() behavior.
const REGION_GROUP_MAP_ = {
  'Bangalore': 'Bangalore',
  'Bangalore 1': 'Bangalore', 'Bangalore 2': 'Bangalore', 'Bangalore 3': 'Bangalore',
  'Central': 'Central', 'Central Mumbai': 'Central',
  'Commercial': 'Commercial',
  'Harbour': 'Harbour',
  'Hyderabad': 'Hyderabad',
  'Loan': 'Loan',
  'Navi Mumbai': 'Navi Mumbai', 'Navi Mumbai 2': 'Navi Mumbai',
  'Pune': 'Pune',
  'Pune East': 'Pune', 'Pune North': 'Pune', 'Pune South': 'Pune', 'Pune West': 'Pune',
  'SoBo': 'SoBo', 'HNI - SoBo': 'SoBo', 'HNI': 'SoBo',
  'Thane': 'Thane',
  'Western': 'Western', 'Western Mumbai': 'Western',
  'Western 1': 'Western', 'Western 2': 'Western', 'Western 3': 'Western', 'Western 4': 'Western',
};
function normRegionKeyGs_(s) {
  return String(s || '').trim().toLowerCase().replace(/[\s\-_]+/g, ' ');
}
const _REGION_LOOKUP_ = {};
Object.keys(REGION_GROUP_MAP_).forEach(function (k) { _REGION_LOOKUP_[normRegionKeyGs_(k)] = REGION_GROUP_MAP_[k]; });
function mainRegionForGs_(rawRegion) {
  const key = normRegionKeyGs_(rawRegion);
  if (_REGION_LOOKUP_[key]) return _REGION_LOOKUP_[key];
  const base = key.replace(/\s+\d+$/, '');
  if (base !== key && _REGION_LOOKUP_[base]) return _REGION_LOOKUP_[base];
  return null;
}

// Source = google, Sub-source = Non-UTM or Search — the shared definition
// of "Google Non-UTM/Search" scope, checked as the very FIRST gate on
// every row by BOTH OvernightEmailer.gs's sendOvernightMorningEmails AND
// AllIssuesEmailer.gs's sendAllIssuesEmails, so the two scripts can't
// drift apart on what this scope means. Originally defined in
// AllIssuesEmailer.gs (moved here 2026-08-28 once OvernightEmailer.gs
// started depending on it too — a function one script needs from
// another is exactly the kind of thing that belongs in the shared layer,
// not in whichever script happened to need it first).
function passesGoogleNonUtmSearchGs_(groupSourceRaw, sourceBucketRaw) {
  const groupSource = String(groupSourceRaw || '').trim().toLowerCase();
  if (groupSource !== 'google') return false;
  const sourceBucket = String(sourceBucketRaw || '').trim().toLowerCase();
  return sourceBucket === 'non-utm' || sourceBucket === 'search';
}

// "Service Spreadsheets timed out..." (and its siblings — "Service error",
// "Internal error") are Google's own transient infrastructure hiccups, not
// a bug in this script — they happen more often against a large sheet
// (thousands of leads) under load, and they're exactly the kind of thing
// genuinely UNATTENDED automation has to shrug off on its own, since
// there's no human at the trigger to just click retry. Every Spreadsheet-
// service call across this project that reads/writes a real range goes
// through this wrapper. Deliberately narrow on WHICH errors it retries: a
// real bug (bad range, permission denied, a formula error) fails the exact
// same way on every attempt, so retrying it only delays surfacing the
// actual problem by the backoff budget below — not swallow it.
//
// 4 attempts / up to ~12s of total backoff (2s + 4s + 6s), not 3
// attempts / ~6s — real production hit this exact transient class three
// separate times against the same spreadsheet, including on a
// single-row, 6-cell header write, which points at that specific
// spreadsheet needing more headroom to ride out a slow patch than a
// generic "large sheet" assumption accounted for. Still comfortably
// inside Apps Script's own execution-time ceiling even if several
// withRetry_ calls in one run each hit the full budget.
//
// Changed 2026-10-07 (email audit P12 / F22): the platform's OWN wording for a transient failure — "We're sorry, a server
// error occurred. Please wait a bit and try again." — matched none of the patterns, so the first such error from a Sheets call
// aborted the whole job (very likely the 2 Oct 13:00 failure, which ended Failed with exactly that message). It is now in the
// list. Safe to retry: the log appends that run inside this wrapper are once-only (appendRowOnceGs_, P7) and every other
// write here (setValues, header heals) is idempotent. Deliberately NOT the generic "please wait a bit" part of that message:
// a permanent refusal (quota, permission) never says "server error occurred".
const TRANSIENT_ERROR_RE_ = /timed out|service (spreadsheets|gmail|error)|internal error|server error occurred/i;
function withRetry_(fn, label) {
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return fn();
    } catch (e) {
      const msg = String((e && e.message) || e);
      const isTransient = TRANSIENT_ERROR_RE_.test(msg);
      if (!isTransient || attempt === maxAttempts) throw e;
      Logger.log((label || 'Sheets operation') + ' failed transiently (attempt ' + attempt + '/' + maxAttempts + '): ' + msg + ' — retrying in ' + attempt * 2 + 's');
      Utilities.sleep(attempt * 2000);
    }
  }
}

// Narrower cousin of withRetry_, used ONLY for the actual Gmail send
// calls. withRetry_ itself is deliberately NOT used there — a Sheets
// read/write is safe to blindly retry, but retrying a SEND risks
// creating a genuine duplicate email if the original attempt actually
// succeeded and only the confirmation was lost (a "timed out"-class
// error is exactly this kind of ambiguous). Both errors below are
// different: each is Google either explicitly REFUSING the send, or
// (see "not found") a case we've since confirmed the send definitely did
// NOT go through — no ambiguity about whether it already succeeded, so
// retrying either can't produce a duplicate SEND (worst case for "not
// found": one extra harmless unsent draft left behind, never a second
// real send, since createDraft() runs fresh on every attempt).
//   - "Gmail operation not allowed": Google explicitly refusing the send.
//     Real production case this addresses: one run sent 15 emails in ~30
//     seconds and exactly 2 failed with this error, each one surrounded
//     by successful sends immediately before and after — a persistent
//     policy block would have failed every send, not 2 scattered ones,
//     so this reads as a brief, intermittent Gmail-side hiccup (plausibly
//     a soft rate-limit reaction to sending that many emails in quick
//     succession) that a short retry would very likely clear.
//   - "...Not found" (added 2026-08-31): createDraft(...).send() chains
//     two calls — draft creation, then an immediate send lookup BY that
//     draft's ID. Real production case: 9 leads in one region's bucket
//     failed with exactly this error; the user found a real, fully-formed
//     draft sitting in Gmail Drafts and sent it manually without any
//     issue — confirming createDraft() had already succeeded and only the
//     immediately-chained lookup-and-send failed to find it yet. This is
//     a documented Apps Script GmailApp eventual-consistency gap (the
//     freshly-created draft isn't always instantly resolvable by that
//     internal lookup) — exactly the kind of brief, transient condition a
//     short retry clears, not a permission or logic problem.
// EI-5 (2026-11-05): sendGuardedEmailGs_ now deletes the failed attempt's own draft before retrying, so at most ONE is left.
// History (audit 2026-10-13): each attempt created its own draft, so a send that finally failed could leave up to 3 identical drafts.
// They were left because deleting by id after a "not found" race could hit the wrong draft; deleting through the draft object
// this run itself created (never a lookup) has no such risk. withSendRetry_ itself stays draft-agnostic.
function withSendRetry_(fn, label) {
  const maxAttempts = 3;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return fn();
    } catch (e) {
      const msg = String((e && e.message) || e);
      const isNotFoundRace = /not found/i.test(msg);
      const isSafeToRetry = /operation not allowed/i.test(msg) || isNotFoundRace;
      if (!isSafeToRetry || attempt === maxAttempts) throw e;
      // Two different failure modes, two different waits. "Not found" is a
      // millisecond-scale eventual-consistency gap between createDraft()
      // and the immediately-chained send()'s lookup-by-ID (see this
      // function's own header comment) — not load-related, so a short flat
      // wait clears it just as reliably as a longer backoff, without
      // paying for one. "Operation not allowed" is different: a soft
      // rate-limit reaction to sending many emails in quick succession,
      // which genuinely benefits from the longer, increasing wait.
      // Added 2026-09-02: a real run showed the "not found" race is common
      // enough (not rare) that the original 2s/4s backoff — sized for the
      // rate-limit case — was measurably lengthening the whole run once
      // applied to this race too.
      const waitMs = isNotFoundRace ? 400 : attempt * 2000;
      Logger.log((label || 'Gmail send') + ' failed with a known-safe-to-retry error (attempt ' + attempt + '/' + maxAttempts + '): ' + msg + ' — retrying in ' + waitMs + 'ms');
      Utilities.sleep(waitMs);
    }
  }
}

// ============================== OUTGOING EMAIL SAFETY GATE ==============================
// Added 2026-10-05 (email audit P1, docs/_planning/EMAIL_AUDIT.md F3/F4/F14). Before this, every report email was built
// inline at its own call site and handed straight to GmailApp — nothing between "the body was built" and "the provider
// call" checked that the recipient was a real address, that the subject/body had any content, or that the leads the email
// claims to report are actually in the body that goes out. The skip rules at each call site ("nothing unresolved -> don't
// send") are the FIRST line of defence; this is the LAST one, and it works on the exact payload about to be sent, so
// validation and send can never disagree.
//
// A blocked send throws an Error with .blockedByGuard = true BEFORE any draft exists; every caller already turns a thrown
// send error into an ops alert + a "not sent" entry, so a blocked email is recorded, never silent, and nothing is marked
// as sent (the state stays recoverable).

// Deliberately simple: one address, no display name, no quotes/brackets/commas/whitespace anywhere. Whitespace and CR/LF are
// excluded on purpose — an address with a line break inside it is a header-injection attempt or a corrupt cell, not mail.
// (Checked 2026-10-05 against every address ever sent to or configured — 7,854 — none is rejected.)
const EMAIL_ADDRESS_RE_ = /^[^\s@<>,;"()\[\]\\]+@[^\s@<>,;"()\[\]\\]+\.[^\s@<>,;"()\[\]\\]+$/;

// Problems with a comma-separated address list ([] = fine). `required` = an empty list is itself a problem (the To field).
function emailAddressListProblemsGs_(list, fieldName, required) {
  const raw = Array.isArray(list) ? list.join(',') : String(list == null ? '' : list);
  const parts = raw.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  if (!parts.length) return required ? [fieldName + ' is empty'] : [];
  const problems = [];
  const allowed = (ALLOWED_RECIPIENT_DOMAINS_ || []).map(function (d) { return String(d).trim().toLowerCase(); }).filter(Boolean);
  parts.forEach(function (a) {
    if (!EMAIL_ADDRESS_RE_.test(a)) { problems.push(fieldName + ' has an invalid address "' + a.replace(/[\r\n]+/g, ' ') + '"'); return; }
    const domain = a.slice(a.lastIndexOf('@') + 1).toLowerCase();
    if (allowed.length && allowed.indexOf(domain) === -1) problems.push(fieldName + ' has an address outside the allowed domain (' + allowed.map(function (d) { return '@' + d; }).join(', ') + '): "' + a + '"');
  });
  return problems;
}

// S-2 (audit 2026-11-04, user decision "only @homesfy.in"): every report email - the 10:00/13:00/17:00 jobs, CH-level reports,
// the cycle report, bounce re-sends, TEST MODE - may go ONLY to these domains (exact match, no subdomains, no exceptions).
// Anything else blocks the whole email at the send gate (BLOCKED in Email_Ledger + the usual ops alert), the same as an invalid
// address: correct the address in Manager_Directory / Region_Recipients / the private table, then run the recovery. Ops alerts
// (notifyOpsAlertGs_) do not pass through the gate and are not affected. `let`: Tests_Mocks.gs turns it off (its synthetic
// addresses are not company addresses); the tests that cover it turn it back on.
let ALLOWED_RECIPIENT_DOMAINS_ = ['homesfy.in'];

// S-3 (audit 2026-11-04): a ceiling on report emails per EXECUTION. A normal run sends well under 100 (about 45 managers across
// 14 regions, plus CH-level and consolidated emails); a run that reaches the cap is almost certainly fanning out by mistake (a
// hierarchy or routing error). The send that would exceed it is BLOCKED instead (recoverable later: the recovery is a new
// execution). There is deliberately NO remaining-daily-quota pre-check: that needs the Mail service, which is not used anywhere else in this
// project, so calling it would add an OAuth scope and the installed triggers could stop until the owner re-authorizes.
// `let`: Tests_Mocks.gs sets null (off); the tests that cover it set their own.
let MAX_REPORT_EMAILS_PER_RUN_ = 150;
let EMAIL_REPORT_SENDS_THIS_RUN_ = 0;
// Throws a send-gate refusal (BLOCKED) when this send would pass the per-run cap; otherwise counts the send. Called by both real
// senders (sendGuardedEmailGs_, sendThreadedGmailReply_) right before Gmail is called.
function emailSendBudgetTakeGs_(label) {
  if (MAX_REPORT_EMAILS_PER_RUN_ && EMAIL_REPORT_SENDS_THIS_RUN_ >= MAX_REPORT_EMAILS_PER_RUN_) {
    throw sendBlockedErrorGs_(label, ['the per-run cap of ' + MAX_REPORT_EMAILS_PER_RUN_ + ' report emails is reached - this run is sending far more than normal, so it was stopped (check the RM hierarchy / recipient routing, then run the recovery)']);
  }
  EMAIL_REPORT_SENDS_THIS_RUN_++;
}

// The text a reader would actually see in an HTML body — style/script/head blocks and tags removed, entities decoded,
// whitespace collapsed. An HTML body that is all markup (empty cells, empty table) has no visible text.
function visibleTextOfHtmlGs_(html) {
  return String(html == null ? '' : html)
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ').trim();
}

// EI-4 (audit 2026-10-13): true when `id` appears in `text` as a whole token — not inside a longer id or word. A plain substring
// check counted lead 123 as present inside 41234, so a body missing a lead could still pass the gate.
function textContainsIdGs_(text, id) {
  const s = String(text == null ? '' : text), needle = String(id);
  if (!needle) return false;
  let from = 0, at;
  while ((at = s.indexOf(needle, from)) !== -1) {
    const before = at > 0 ? s.charAt(at - 1) : '', after = s.charAt(at + needle.length);
    if (!/[A-Za-z0-9_]/.test(before) && !/[A-Za-z0-9_]/.test(after)) return true;
    from = at + 1;
  }
  return false;
}

// Normalizes a message (CR/LF in the subject collapsed — a header can never carry a line break) and returns
// { msg: <the exact payload that will be sent>, problems: [...] }. `msg` = { to, cc, subject, plainBody, htmlBody, leadIds }.
// leadIds (optional) is the list of lead ids this report email CLAIMS to report: when given, it must be non-empty and every
// id must appear in BOTH the visible text of the HTML body and the plain-text body (email audit P2 gave the plain part the
// lead list too) — a report that names no leads, or whose body does not contain the leads it counts, is never sent. Omit
// leadIds for a non-report mail.
function prepareOutgoingEmailGs_(msg) {
  const m = msg || {};
  const to = Array.isArray(m.to) ? m.to.join(',') : String(m.to == null ? '' : m.to).trim();
  const cc = Array.isArray(m.cc) ? m.cc.join(',') : String(m.cc == null ? '' : m.cc).trim();
  const subject = String(m.subject == null ? '' : m.subject).replace(/[\r\n]+/g, ' ').trim();
  const plainBody = m.plainBody == null ? '' : String(m.plainBody);
  const htmlBody = m.htmlBody == null ? undefined : String(m.htmlBody);

  const problems = [];
  let missingLeadIds = []; // the counted leads that are absent from a body (Email Ops EO-1a: lets a caller drop just those leads and resend)
  problems.push.apply(problems, emailAddressListProblemsGs_(to, 'To', true));
  problems.push.apply(problems, emailAddressListProblemsGs_(cc, 'Cc', false));
  if (!subject) problems.push('the subject is empty');
  if (!plainBody.trim()) problems.push('the plain-text body is empty or whitespace-only');
  let visible = '';
  if (htmlBody !== undefined) {
    visible = visibleTextOfHtmlGs_(htmlBody);
    if (!visible) problems.push('the HTML body has no visible text');
  }
  if (m.leadIds !== undefined) {
    const ids = (m.leadIds || []).map(function (id) { return String(id == null ? '' : id).trim(); }).filter(Boolean);
    if (!ids.length) {
      problems.push('the email reports no leads — nothing to send');
    } else {
      const missingPlain = ids.filter(function (id) { return !textContainsIdGs_(plainBody, id); });
      const missingHtml = htmlBody === undefined ? [] : ids.filter(function (id) { return !textContainsIdGs_(visible, id); });
      if (missingPlain.length) problems.push('lead(s) counted but missing from the plain-text body: ' + missingPlain.slice(0, 5).join(', '));
      if (missingHtml.length) problems.push('lead(s) counted but missing from the HTML body: ' + missingHtml.slice(0, 5).join(', '));
      missingLeadIds = ids.filter(function (id) { return missingPlain.indexOf(id) !== -1 || missingHtml.indexOf(id) !== -1; });
    }
  }
  return { msg: { to: to, cc: cc, subject: subject, plainBody: plainBody, htmlBody: htmlBody }, problems: problems, missingLeadIds: missingLeadIds };
}

// A send error after which the message MAY still have been delivered (the request reached Gmail, the answer was lost or Gmail
// failed mid-way) — as opposed to a definitive refusal ("operation not allowed", a bad id, bad arguments, a quota refusal),
// after which nothing was sent. The 13:00 threaded send falls back to a second, plain send when the first one fails (email
// audit P6 / F7); for an ambiguous error that fallback would deliver a DUPLICATE if the first send had in fact gone through.
// Deliberately a short allow-list of "may have happened" wordings; anything else is treated as a definite failure.
function isAmbiguousSendErrorGs_(err) {
  const msg = String((err && err.message) || err || '');
  return /timed out|timeout|deadline|internal error|server error|backend error|service error|service (gmail )?failed|unavailable|empty response|socket|network|temporar|\b50[0234]\b/i.test(msg);
}

function sendBlockedErrorGs_(label, problems, missingLeadIds) {
  const err = new Error('Send blocked by the safety gate (' + (label || 'email') + '): ' + problems.join('; '));
  err.blockedByGuard = true;
  err.guardProblems = problems;
  err.missingLeadIds = missingLeadIds || []; // leads the gate could not find in a body (empty for any other kind of refusal)
  return err;
}

// The amber notice box at the top of an email (one copy since 2026-12-11, cleanup plan U7; was written out 6 times). titleHtml and
// bodyHtml are inserted as they are - escape them first.
function amberBannerHtmlGs_(titleHtml, bodyHtml) {
  return '<div style="background:#fef3c7; border:2px solid #f59e0b; border-radius:8px; padding:12px 16px; margin-bottom:14px; font-family:Arial,Helvetica,sans-serif;">' +
    '<div style="font-weight:700; color:#92400e; font-size:13px;">' + titleHtml + '</div>' +
    '<div style="color:#78350f; font-size:12.5px; margin-top:4px;">' + bodyHtml + '</div></div>';
}

// The TEST MODE banner ({ html, plain }) naming whom the email would really have gone to.
function testModeBannerGs_(realTo, realCc) {
  return {
    html: amberBannerHtmlGs_('TEST MODE — real send suppressed', 'This would really have gone to: <b>' + esc_(realTo) + '</b>' + (realCc ? ' (cc: ' + esc_(realCc) + ')' : ' (no cc)')),
    plain: 'TEST MODE — real send suppressed. This would really have gone to: ' + realTo + (realCc ? ' (cc: ' + realCc + ')' : ' (no cc)') + '\n\n',
  };
}

// THE single sender for every report email: validate the exact payload, then draft+send it with the retry rules in
// withSendRetry_. Throws (never sends) when the payload fails validation.
// The display name every automated email is sent under ("Homesfy Lead Ops <the script account>"). 2026-11-25: one definition, also used
// by the hand-built 13:00 threaded replies (sendThreadedGmailReply_), which showed the account owner's own name instead.
const EMAIL_SENDER_NAME_GS_ = 'Homesfy Lead Ops';
function sendGuardedEmailGs_(msg, label) {
  // Email Ops EO-13 (decision D9, EmailReroute.gs): a recipient whose address bounced is swapped for the person next in the hierarchy (or the ops address) BEFORE the gate,
  // so the gate validates the payload that is really sent. Returns the message untouched when no re-route applies or anything goes wrong.
  const routed = typeof emailRerouteApplyGs_ === 'function' ? emailRerouteApplyGs_(msg) : msg;
  const prepared = prepareOutgoingEmailGs_(routed);
  if (prepared.problems.length) throw sendBlockedErrorGs_(label, prepared.problems, prepared.missingLeadIds);
  emailSendBudgetTakeGs_(label); // S-3: per-run cap
  const m = prepared.msg;
  const options = { name: EMAIL_SENDER_NAME_GS_ };
  if (m.cc) options.cc = m.cc;
  if (m.htmlBody !== undefined) options.htmlBody = m.htmlBody;
  // EI-5 (2026-11-05, user decision): before a retry, the draft the FAILED attempt created is deleted - through the object this
  // run holds, never a lookup, so it cannot be anyone else's draft. A failed delete is ignored (the draft just stays, as before).
  // So a send that finally fails leaves at most ONE draft.
  let pendingDraft = null;
  return withSendRetry_(function () {
    if (pendingDraft) {
      try { pendingDraft.deleteDraft(); } catch (e) { Logger.log((label || 'Gmail send') + ': could not delete the previous attempt\'s draft (' + e + ') - it stays in Drafts.'); }
      pendingDraft = null;
    }
    pendingDraft = GmailApp.createDraft(m.to, m.subject, m.plainBody, options);
    const sent = pendingDraft.send();
    pendingDraft = null;
    return sent;
  }, label);
}

// ---- Held alerts (Email Ops EO-2, plan decision D2) ----
// While one of the three email jobs runs, notifyOpsAlertGs_ holds its alerts (they are already recorded in Incident_Log, status HELD).
// emailAlertHoldFlushGs_ sends them once the job has ended, as ONE message that starts with the ledger's count of how many emails Gmail
// accepted. If the job is killed before it can flush, the hourly watchdog releases them (releaseHeldIncidentsGs_, EmailLedger.gs).
const EMAIL_ALERT_HOLD_JOBS_ = ['sendOvernightMorningEmails', 'sendOvernightFollowupEmails', 'sendAllIssuesEmails', 'recoverAllIssuesBuckets', 'recoverMorningBuckets', 'recoverFollowupBuckets'];
let EMAIL_ALERT_HOLD_ = null; // { job, items: [{ subject, bodyLines, incidentId }] } while a hold-job runs

function emailAlertHoldStartGs_(jobName) {
  EMAIL_ALERT_HOLD_ = { job: jobName, items: [] };
  if (typeof emailLedgerResetActiveGs_ === 'function') emailLedgerResetActiveGs_(); // the count must describe THIS run
}

function emailAlertHoldFlushGs_() {
  const hold = EMAIL_ALERT_HOLD_;
  EMAIL_ALERT_HOLD_ = null;
  if (!hold || !hold.items.length) return;
  try {
    const confirmation = typeof emailLedgerConfirmationLineGs_ === 'function'
      ? emailLedgerConfirmationLineGs_()
      : 'CONFIRMATION UNAVAILABLE: the email ledger is not installed, so the number of emails that went out cannot be stated.';
    const label = (emailJobScheduleGs_()[hold.job] || {}).label || hold.job;
    let subject, lines;
    if (hold.items.length === 1) {
      subject = hold.items[0].subject;
      lines = [confirmation, ''].concat(hold.items[0].bodyLines);
    } else {
      subject = label + ': ' + hold.items.length + ' alerts from this run';
      lines = [confirmation, ''];
      hold.items.forEach(function (it, i) {
        lines.push('--- Alert ' + (i + 1) + ' of ' + hold.items.length + ': ' + it.subject + ' ---');
        Array.prototype.push.apply(lines, it.bodyLines);
        lines.push('');
      });
    }
    const sent = sendOpsAlertNowGs_(subject, lines);
    if (typeof incidentNotifiedGs_ === 'function') {
      incidentNotifiedGs_(hold.items.map(function (it) { return it.incidentId; }), sent ? 'SENT' : 'SEND-FAILED', confirmation);
    }
  } catch (e) {
    Logger.log('emailAlertHoldFlushGs_ failed (' + (hold.items.length) + ' held alert(s)): ' + e);
  }
}

// ---- Overlapping-run lock (email audit P4 / F5) ----
// Every "already sent today?" guard in this project reads a log row that is only WRITTEN after the send, so two runs that
// overlap (a manual run alongside the trigger, a double-fired trigger, a slow run still going when the next one starts) both
// see "nothing sent yet" and both send to everyone. One script-wide lock around each automated-email job makes overlap
// impossible: a second job waits briefly, then SKIPS and tells ops (a skipped job is not retried — run it by hand once the
// other has finished).
//
// FAILS OPEN: only a clear "someone else holds the lock" (tryLock returns false) skips a job. If the lock service itself
// errors (cannot be reached, authorization problem), the job runs WITHOUT the lock and ops are alerted — a broken lock must
// never silently stop all three daily emails, which would be a worse failure than the overlap it guards against.
const EMAIL_JOB_LOCK_WAIT_MS_ = 30000;
function withEmailJobLockGs_(jobName, fn) {
  if (typeof LockService === 'undefined') {
    Logger.log(jobName + ': LockService is unavailable here — running without the overlap lock.');
    runEmailJobTrackedGs_(jobName, fn);
    return true;
  }
  let lock = null;
  let acquired = false;
  let lockError = null;
  try {
    lock = LockService.getScriptLock();
    acquired = lock.tryLock(EMAIL_JOB_LOCK_WAIT_MS_);
  } catch (e) {
    lockError = e;
  }
  if (lockError) {
    Logger.log(jobName + ': the overlap lock could not be used (' + lockError + ') — running WITHOUT it.');
    notifyOpsAlertGs_(jobName + ' ran WITHOUT its overlap lock', [
      jobName + ' ran, but the script lock could not be used: ' + lockError,
      'The job was NOT skipped. Until this is fixed an overlapping run (a manual run during the schedule, a double-fired trigger) is not prevented. Check the Apps Script project\'s authorization/quotas.',
    ]);
    runEmailJobTrackedGs_(jobName, fn);
    return true;
  }
  if (!acquired) {
    Logger.log(jobName + ' SKIPPED: another automated-email job still holds the script lock.');
    notifyOpsAlertGs_(jobName + ' SKIPPED — another email job was still running', [
      jobName + ' did not run: another automated-email job held the script lock for more than ' + (EMAIL_JOB_LOCK_WAIT_MS_ / 1000) + ' seconds.',
      'Running both at once would send duplicate emails, so this run was skipped, not queued. Check the Apps Script Executions list for the other run; if this run is still needed, run it by hand once that one has finished.',
    ]);
    return false;
  }
  try {
    runEmailJobTrackedGs_(jobName, fn);
    return true;
  } finally {
    try { lock.releaseLock(); } catch (relErr) { Logger.log(jobName + ': releaseLock failed: ' + relErr); }
  }
}

// ---- Job run records ("heartbeat") + completion watchdog (email audit P9 / F20 / F21) ----
// 2 Oct 2026: the 13:00 job ended `Failed` with a platform "server error occurred" and NOTHING told anyone — its own crash
// alert never arrived, and no check anywhere asked "did today's jobs run?". Each automated-email job now leaves a run record in
// Script Properties (written by withEmailJobLockGs_ above): `running` when it starts, `completed` or `failed` when it ends. A
// job killed by the platform (timeout, server error) never gets to write the ending, so its record stays `running` — which is
// exactly how the watchdog tells "died mid-run" from "still running" (a run older than the 30-minute execution cap) and from
// "never started" (no record for today). A quiet day — jobs that completed having nothing to send — is a `completed` record, so
// it never raises a false alarm the way "no log rows today" would.
//
// The record is machine state, not a report: it holds only the latest run per job. A broken Properties service never stops a
// job (every call here is wrapped), and a TEST MODE run writes nothing (test runs must not write production state — see
// writeUnlessTestModeGs_).
const EMAIL_JOB_DEADLINE_MINUTES_ = 30; // a job should have STARTED by its scheduled hour + this many minutes
const WATCHDOG_APP_LIST_LATEST_MS_ = 10 * 60000; // emailJobWatchdog does not start the RM / TL app list later than this into its run
const EMAIL_JOB_MAX_RUN_MINUTES_ = 35;  // a run still `running` this long after it started died (Apps Script's cap is 30)
function emailJobScheduleGs_() {
  const schedule = {
    sendOvernightMorningEmails: { hour: 10, label: '10:00 Overnight + Checkpoint 1 emails', manual: 'sendOvernightMorningEmailsNow', recover: 'recoverFailedMorningBucketsNow', waitUntil: [MORNING_LATE_CUTOFF_HOUR_, MORNING_LATE_CUTOFF_MINUTE_] },
    sendOvernightFollowupEmails: { hour: 13, label: '13:00 follow-up replies', manual: 'sendOvernightFollowupEmailsNow', recover: 'recoverFailedFollowupBucketsNow', waitUntil: [FOLLOWUP_LATE_CUTOFF_HOUR_, FOLLOWUP_LATE_CUTOFF_MINUTE_] },
    sendAllIssuesEmails: { hour: ALL_ISSUES_RUN_HOUR_, label: '17:00 All-Issues emails', manual: 'sendAllIssuesEmailsNow', recover: 'recoverFailedAllIssuesBucketsNow', waitUntil: [ALL_ISSUES_LATE_CUTOFF_HOUR_, ALL_ISSUES_LATE_CUTOFF_MINUTE_] },
  };
  // `recover` (2026-10-21): the recovery the watchdog runs by itself when the job died or failed (emailJobAutoRecoverGs_).
  // `manual` (EI-6, audit 2026-10-13): the function a human runs by hand to make up a missed run. The watchdog hint used to say
  // "<job>Now", which does not exist for the sweep checks.
  // RmHierarchySync.gs (2026-10-08): the nightly HR-roster sync. Not an email job, but it shares the lock + run record, and a night
  // it silently does not run is a night the hierarchy keeps drifting. Only watched once that file is part of the project.
  if (typeof RMSYNC_RUN_HOUR_ !== 'undefined') schedule.syncRmHierarchyNightly = { hour: RMSYNC_RUN_HOUR_, label: '23:15 RM hierarchy sync', manual: 'syncRmHierarchyNightlyNow' };
  // CycleReport.gs (Email Ops EO-8): the daily 16:30 report to Snehil. A job with a `minute` is due at hour:minute, so its deadline is that plus
  // EMAIL_JOB_DEADLINE_MINUTES_ (17:00 for this one). Only watched once that file is part of the project.
  // EmailSweep.gs (Email Ops EO-5 / EO-13): the daily 15:30 bounce/reply sweep that feeds the 16:30 report, and the bounce-only checks 30 minutes after each email job (10:30,
  // 13:30, 17:30 - decision D9). Only watched once that file is part of the project.
  if (typeof EMAIL_SWEEP_HOUR_ !== 'undefined') schedule.sweepEmailBouncesAndReplies = { hour: EMAIL_SWEEP_HOUR_, minute: EMAIL_SWEEP_MINUTE_, label: pad2Gs_(EMAIL_SWEEP_HOUR_) + ':' + pad2Gs_(EMAIL_SWEEP_MINUTE_) + ' bounce/reply sweep', manual: 'sweepEmailBouncesAndRepliesNow' };
  if (typeof EMAIL_SWEEP_SLOTS_ !== 'undefined') {
    EMAIL_SWEEP_SLOTS_.forEach(function (slot) { schedule[slot.job] = { hour: slot.hour, minute: slot.minute, label: pad2Gs_(slot.hour) + ':' + pad2Gs_(slot.minute) + ' bounce check (' + slot.after + ')', manual: slot.fn }; });
  }
  if (typeof CYCLE_REPORT_HOUR_ !== 'undefined') schedule.sendEmailCycleReport = { hour: CYCLE_REPORT_HOUR_, minute: CYCLE_REPORT_MINUTE_, label: '16:30 cycle report', manual: 'sendEmailCycleReportNow' };
  // OpsAudit.gs (Email Ops EO-3 / EO-4): the three silent audits that follow each email job (11:15, 14:00, 18:00). A silent job that stops running is invisible by design,
  // so the watchdog watches them like any other. Only watched once that file is part of the project.
  if (typeof OPS_AUDIT_SPECS_ !== 'undefined') {
    Object.keys(OPS_AUDIT_SPECS_).forEach(function (k) {
      const a = OPS_AUDIT_SPECS_[k];
      schedule[a.job] = { hour: a.hour, minute: a.minute, label: pad2Gs_(a.hour) + ':' + pad2Gs_(a.minute) + ' audit of the ' + a.label, manual: a.job + 'Now' };
    });
  }
  return schedule;
}
function emailJobRunKeyGs_(jobName) { return 'EMAIL_JOB_RUN_' + jobName; }
function emailJobAlertedKeyGs_(jobName) { return 'EMAIL_JOB_ALERTED_' + jobName; }

// The latest run record for a job: the parsed object, null when there is none, or { unreadable: '<reason>' } when the Properties
// service itself failed (the watchdog treats that as a problem; it must not read as "never ran").
function readEmailJobRunGs_(jobName) {
  try {
    if (typeof PropertiesService === 'undefined') return { unreadable: 'PropertiesService is unavailable' };
    const raw = PropertiesService.getScriptProperties().getProperty(emailJobRunKeyGs_(jobName));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return { unreadable: String((e && e.message) || e) };
  }
}
function writeEmailJobRunGs_(jobName, record) {
  try {
    if (typeof PropertiesService === 'undefined') return false;
    PropertiesService.getScriptProperties().setProperty(emailJobRunKeyGs_(jobName), JSON.stringify(record));
    return true;
  } catch (e) {
    Logger.log(jobName + ': could not write its run record (' + e + ') — the job is not affected.');
    return false;
  }
}

// Runs the job body and records `running` -> `completed` / `failed`. A failure is re-thrown unchanged (the Executions list must
// still show Failed). In TEST MODE nothing is recorded and ops are told the run was a test run (F20: a left-on test mode silently
// redirects every real email to one address and skips every production log write).
function runEmailJobTrackedGs_(jobName, fn) {
  if (TEST_MODE_OVERRIDE_EMAIL_) {
    notifyOpsAlertGs_(jobName + ' ran in TEST MODE — real recipients suppressed', [
      jobName + ' started with TEST_MODE_OVERRIDE_EMAIL_ set (' + TEST_MODE_OVERRIDE_EMAIL_ + '): every email goes to that address only, and no log rows or run records are written.',
      'If this was a scheduled run, the real recipients got NOTHING and the "already sent today" guards saw nothing — clear TEST_MODE_OVERRIDE_EMAIL_ in EmailInfra.gs and run the job by hand.',
    ]);
    fn();
    return;
  }
  const started = new Date();
  const day = istDayKeyGs_(started);
  writeEmailJobRunGs_(jobName, { day: day, startedAt: started.toISOString(), status: 'running' });
  const holding = EMAIL_ALERT_HOLD_JOBS_.indexOf(jobName) !== -1; // EO-2: the three email jobs hold their alerts until they have ended
  let failure = null;
  let failed = false;
  let result;
  try {
    // EI-12 (audit 2026-10-13): inside the try, so a failure here is recorded as `failed` and re-thrown, never a record left
    // `running` for the watchdog to mistake for a killed run.
    if (holding) emailAlertHoldStartGs_(jobName);
    result = fn();
  } catch (e) {
    failure = e;
    failed = true;
  }
  writeEmailJobRunGs_(jobName, failed
    ? { day: day, startedAt: started.toISOString(), finishedAt: new Date().toISOString(), status: 'failed', error: String((failure && failure.message) || failure).slice(0, 300) }
    : { day: day, startedAt: started.toISOString(), finishedAt: new Date().toISOString(), status: result === EMAIL_JOB_WAITING_ ? 'waiting' : 'completed' });
  if (holding) emailAlertHoldFlushGs_(); // never throws; sends the held alerts as one message behind the delivery count
  if (failed) throw failure; // re-thrown unchanged: the Executions list must still show Failed
}

// What is wrong with today's runs as of `now`? Returns [{ job, kind, detail }] — kind is 'never_started' (no record for today
// and the job's deadline has passed), 'stuck' (still `running` more than EMAIL_JOB_MAX_RUN_MINUTES_ after it started — it died),
// 'failed' (the run ended in an error), or 'unreadable' (the Properties service failed). A job whose deadline has not passed yet
// is never a problem. Pure apart from reading the records.
function emailJobProblemsGs_(now) {
  const day = istDayKeyGs_(now);
  const minutesIntoDay = Number(Utilities.formatDate(now, 'Asia/Kolkata', 'HH')) * 60 + Number(Utilities.formatDate(now, 'Asia/Kolkata', 'mm'));
  const schedule = emailJobScheduleGs_();
  const problems = [];
  Object.keys(schedule).forEach(function (job) {
    const spec = schedule[job];
    const dueAtMinutes = spec.hour * 60 + (spec.minute || 0) + EMAIL_JOB_DEADLINE_MINUTES_; // hour:minute + the grace period
    if (minutesIntoDay < dueAtMinutes) return; // not due yet
    const rec = readEmailJobRunGs_(job);
    if (rec && rec.unreadable) { problems.push({ job: job, kind: 'unreadable', detail: 'the run record could not be read: ' + rec.unreadable }); return; }
    if (!rec || rec.day !== day) {
      problems.push({ job: job, kind: 'never_started', detail: 'No run of ' + spec.label + ' is recorded for today (' + day + '), and it should have started by ' + Math.floor(dueAtMinutes / 60) + ':' + pad2Gs_(dueAtMinutes % 60) + ' IST.' });
      return;
    }
    if (rec.status === 'failed') {
      problems.push({ job: job, kind: 'failed', detail: spec.label + ' ended in an error: ' + (rec.error || '(no message recorded)') });
    } else if (rec.status === 'waiting') {
      // Waiting for the leads import is not a problem until the late-send limit has passed.
      if (spec.waitUntil && emailLateCutoffPassedGs_(now, spec.waitUntil[0], spec.waitUntil[1])) {
        problems.push({ job: job, kind: 'missed', detail: spec.label + ' waited for the leads import until ' + spec.waitUntil[0] + ':' + pad2Gs_(spec.waitUntil[1]) + ' IST and was NOT sent today.',
          hint: 'Check the imports in Coefficient (leads, leads_calls, leads_transcripts, leads_unassigned). The next scheduled email goes out once all four are updated.' });
      }
    } else if (rec.status === 'running') {
      const ageMin = (now.getTime() - new Date(rec.startedAt).getTime()) / 60000;
      if (ageMin > EMAIL_JOB_MAX_RUN_MINUTES_) {
        problems.push({ job: job, kind: 'stuck', detail: spec.label + ' started at ' + Utilities.formatDate(new Date(rec.startedAt), 'Asia/Kolkata', 'HH:mm:ss') + ' IST and never finished (' + Math.round(ageMin) + ' minutes ago) — the platform probably killed it (timeout or "server error occurred").' });
      }
    }
  });
  return problems;
}

// Measurement-only step timer (M1, cleanup plan 2026-12-10): lap = timingLapGs_('job'); lap('step', 'optional detail') logs
// '[timing] job: step in 1.2s (total so far 3.4s)'; lap.total('detail') logs the whole run. Only Date.now() and Logger.log.
function timingLapGs_(job) {
  const t0 = Date.now();
  let last = t0;
  const secs = function (ms) { return (Math.round(ms / 100) / 10).toFixed(1); };
  const lap = function (step, detail) {
    const n = Date.now();
    Logger.log('[timing] ' + job + ': ' + step + ' in ' + secs(n - last) + 's (total so far ' + secs(n - t0) + 's)' + (detail ? ' - ' + detail : ''));
    last = n;
  };
  lap.total = function (detail) { Logger.log('[timing] ' + job + ': TOTAL ' + secs(Date.now() - t0) + 's' + (detail ? ' - ' + detail : '')); };
  return lap;
}

// The watchdog body: alerts ops ONCE per job per day per kind of problem (an hourly trigger would otherwise repeat it) and
// returns the problems it found. 'unreadable' is not de-duplicated — a broken Properties service is exactly when the dedupe
// record cannot be trusted, and being told hourly is the right amount of noise.
function checkEmailJobsCompletedGs_(now) {
  const lap = timingLapGs_('watchdog');
  // The Movement_Log snapshot job (MovementTracker.gs, email audit F23) shares this watchdog: its baselines feed the "Behind on
  // Today's Calls" flag in every email, and it is the job that hit the 30-minute limit. Its problems carry their own `marker`
  // (reported once per RUN, not once per day - it runs four times a day) and `hint`.
  const problems = emailJobProblemsGs_(now).concat(typeof snapshotRunProblemsGs_ === 'function' ? snapshotRunProblemsGs_(now) : []);
  lap('job checks (emailJobProblemsGs_ + snapshotRunProblemsGs_)', problems.length + ' problem(s)');
  const day = istDayKeyGs_(now);
  const schedule = emailJobScheduleGs_();
  problems.forEach(function (p) {
    const alertedKey = emailJobAlertedKeyGs_(p.job);
    const manual = (schedule[p.job] && schedule[p.job].manual) || p.job; // EI-6: the real by-hand function, never a made-up "<job>Now"
    const marker = p.marker || (day + '|' + p.kind);
    const recoverName = schedule[p.job] && schedule[p.job].recover;
    let already = null;
    if (p.kind !== 'unreadable') {
      try { already = PropertiesService.getScriptProperties().getProperty(alertedKey); } catch (e) { already = null; }
      if (already === marker) return;
    }
    const whatByKind = { never_started: 'did not run', stuck: 'did not finish', failed: 'failed', overdue: 'is overdue', degraded: 'skipped work to stay inside its time limit', missed: 'was NOT sent today - the leads import was late (URGENT)' };
    const what = whatByKind[p.kind] || 'cannot be checked';
    // 2026-12-09: a snapshot the platform killed never reached its own end, where it hands leftover work to a catch-up run - so the
    // watchdog schedules that catch-up here, for every catch-up step (MovementTracker.gs, "Catch-up run"; each step is idempotent).
    let catchupLine = null;
    if (p.job === 'snapshotPeriodic' && p.kind === 'stuck' && typeof scheduleSnapshotLeftoversGs_ === 'function') {
      catchupLine = scheduleSnapshotLeftoversGs_(SNAPSHOT_CATCHUP_PHASES_, 1)
        ? 'Automatic catch-up: a one-time run (continueSnapshotLeftovers) was scheduled for about 5 minutes from now to redo the steps after the core capture (' + SNAPSHOT_CATCHUP_PHASES_.join(', ') + '). Its Executions log shows what it did; nothing to do by hand unless it fails.'
        : 'Automatic catch-up could NOT be scheduled (see the watchdog Executions log) - the next scheduled snapshot does those steps.';
    }
    notifyOpsAlertGs_('WATCHDOG: ' + p.job + ' ' + what, [
      p.detail,
    ].concat(catchupLine ? ['', catchupLine] : []).concat([
      '',
      p.hint ? p.hint
        : p.kind === 'never_started' || p.kind === 'stuck'
          // EI-6 (audit 2026-10-13): no longer promises a re-run is "safe" — a run killed mid-send may not have recorded its last email.
          // N-9 (audit 2026-11-04): a plain re-run skips every region already logged today, so a combined (consolidated) email
          // would go out WITHOUT those regions' leads; the recovery re-sends exactly the unfinished emails instead.
          ? 'Check the Apps Script Executions list for ' + p.job + ' and the Triggers page. Once the cause is clear, ' + (p.kind === 'stuck' && recoverName ? 'run ' + recoverName + '() (it re-sends only what is still unsent), not ' + manual + '(): a plain re-run skips the regions already sent today, so a combined email would go out missing their leads. Before you do,' : 'run ' + manual + '() by hand. Before you do,')
          + ' check today\'s Email_Ledger rows for this job: a row left ATTEMPTING or UNCONFIRMED may already have been delivered. The job\'s "already sent today" guards skip what was recorded as sent, but a run that died mid-send may not have recorded its last email.'
          : 'See the Executions list for the full error. This watchdog alerts once per day per job and problem.',
    ]));
    // N-8 (audit 2026-11-04): the marker is written BEFORE the recovery, so a watchdog run killed during a long recovery does not
    // alert and recover again next hour.
    if (p.kind !== 'unreadable') {
      try { PropertiesService.getScriptProperties().setProperty(alertedKey, marker); } catch (e2) { Logger.log('watchdog: could not record its alert for ' + p.job + ': ' + e2); }
    }
    if (p.kind === 'stuck' || p.kind === 'failed') {
      const outcome = emailJobAutoRecoverGs_(p.job, recoverName);
      // N-7: a recovery skipped because another email job held the lock did nothing - put the previous marker back so the next
      // hourly run alerts and tries the recovery again (the recovery keeps its own late-send cutoff).
      if (outcome && outcome.indexOf(EMAIL_AUTO_RECOVER_SKIPPED_) !== -1 && p.kind !== 'unreadable') {
        try {
          const props = PropertiesService.getScriptProperties();
          if (already === null) props.deleteProperty(alertedKey); else props.setProperty(alertedKey, already);
        } catch (e3) { Logger.log('watchdog: could not clear its alert marker for ' + p.job + ' after a skipped recovery: ' + e3); }
      }
    }
  });

  // Address configuration (email audit P13): the corporate addresses are looked up from the private employee table, so a missing
  // table / a person with no row must not go unnoticed. One alert per day for as long as the SAME set of problems persists.
  lap('alerts + auto-recovery for the problems (writes Incident_Log via notifyOpsAlertGs_)');
  // P4 (2026-12-11): the address check runs once per 6-hour slot of the IST day (00-06, 06-12, 12-18, 18-24), not every hour - it alerts at most once a
  // day per set of problems anyway, and skipping it keeps the hourly run short. A problem is still reported within about 6 hours.
  const configSlot = emailConfigCheckSlotGs_(now);
  let lastSlot = null;
  try { lastSlot = PropertiesService.getScriptProperties().getProperty(EMAIL_CONFIG_CHECKED_SLOT_PROPERTY_); } catch (e) { lastSlot = null; }
  const configProblems = lastSlot === configSlot ? [] : emailConfigProblemsGs_();
  if (lastSlot !== configSlot) {
    try { PropertiesService.getScriptProperties().setProperty(EMAIL_CONFIG_CHECKED_SLOT_PROPERTY_, configSlot); } catch (e) { Logger.log('watchdog: could not record its address-check slot: ' + e); }
  }
  lap('address-setup check (emailConfigProblemsGs_)', lastSlot === configSlot ? 'skipped - already checked in slot ' + configSlot : configProblems.length + ' problem(s)');
  if (configProblems.length) {
    const configKey = emailJobAlertedKeyGs_('__config');
    const configMarker = day + '|config|' + configProblems.map(function (p) { return p.key; }).join(',');
    let alreadyAlerted = null;
    try { alreadyAlerted = PropertiesService.getScriptProperties().getProperty(configKey); } catch (e) { alreadyAlerted = null; }
    if (alreadyAlerted !== configMarker) {
      notifyOpsAlertGs_('WATCHDOG: an email address cannot be resolved', configProblems.map(function (p) { return p.detail; }).concat([
        '',
        'The corporate addresses are no longer in the public repository: they come from RmHierarchy.private.gs (the git-ignored employee table pasted beside RmHierarchy.gs). Check that file is present in the Apps Script project and that each person above has a row; run showEmailConfigNow() to see exactly what resolves.',
      ]));
      try { PropertiesService.getScriptProperties().setProperty(configKey, configMarker); } catch (e2) { Logger.log('watchdog: could not record its config alert: ' + e2); }
    }
  }
  // Email Ops EO-2: alerts held by a job that was killed before it could send them are released here (EmailLedger.gs).
  lap('address-setup alert');
  if (typeof releaseHeldIncidentsGs_ === 'function') releaseHeldIncidentsGs_(now);
  lap('release held Incident_Log rows (releaseHeldIncidentsGs_)');
  lap.total();
  return problems;
}

// The 6-hour slot of the IST day the address check last ran in (P4): 'yyyy-MM-dd|0' .. '|3'. Pure.
const EMAIL_CONFIG_CHECKED_SLOT_PROPERTY_ = 'EMAIL_CONFIG_CHECKED_SLOT';
function emailConfigCheckSlotGs_(now) {
  const istHour = Math.floor((((now.getTime() + 19800000) % 86400000) + 86400000) % 86400000 / 3600000); // IST = UTC+5:30, no DST
  return istDayKeyGs_(now) + '|' + Math.floor(istHour / 6);
}

// 2026-10-21: after alerting that an email job died ('stuck') or failed, the watchdog runs that job's recovery itself (once - the
// alert's own once-per-day marker gates this too). The recovery re-sends only never-attempted (PLANNED), FAILED and BLOCKED
// emails, never an ATTEMPTING/UNCONFIRMED one, takes the job lock, and keeps its own late-send cutoff - so it cannot duplicate an
// email or send one late. The hourly watchdog sees a 17:00/10:00/13:00 death at :06 of the next hour, inside each cutoff.
// Never throws: its outcome goes to ops either way.
// N-7 (audit 2026-11-04): the recover*Now wrappers return withEmailJobLockGs_'s result; `false` means another email job held the
// lock and the recovery did NOT run. The outcome then contains EMAIL_AUTO_RECOVER_SKIPPED_, which the watchdog uses to retry next hour.
const EMAIL_AUTO_RECOVER_SKIPPED_ = 'was SKIPPED';
function emailJobAutoRecoverGs_(job, recoverName) {
  if (!recoverName) return null;
  const fn = typeof globalThis !== 'undefined' ? globalThis[recoverName] : null;
  if (typeof fn !== 'function') { Logger.log('watchdog: ' + recoverName + ' is not in this project - no automatic recovery for ' + job); return null; }
  let outcome;
  try {
    const late = leadsImportProblemGs_(SpreadsheetApp.getActiveSpreadsheet(), new Date()) || leadsReadProblemGs_(SpreadsheetApp.getActiveSpreadsheet());
    const ran = late ? null : fn();
    outcome = late
      ? recoverName + '() ' + EMAIL_AUTO_RECOVER_SKIPPED_ + ' - it waits until every leads import is updated (' + late + '). The watchdog will try again next hour.'
      : ran === false
      ? recoverName + '() ' + EMAIL_AUTO_RECOVER_SKIPPED_ + ' - another email job held the lock, so nothing was re-sent. The watchdog will alert and try again next hour.'
      : recoverName + '() ran - it re-sent whatever ' + job + ' left PLANNED, FAILED or BLOCKED today (see its Executions log; past the cutoff it sends nothing).';
  } catch (e) {
    outcome = recoverName + '() failed: ' + e;
  }
  Logger.log('watchdog: automatic recovery for ' + job + ': ' + outcome);
  const skipped = outcome.indexOf(EMAIL_AUTO_RECOVER_SKIPPED_) !== -1;
  notifyOpsAlertGs_('WATCHDOG: automatic recovery ' + (skipped ? 'skipped' : 'ran') + ' for ' + job, [outcome, '', 'An email left ATTEMPTING or UNCONFIRMED is never re-sent automatically: check Gmail Sent for it.']);
  return outcome;
}

// The trigger entry point (installed by setupEmailJobWatchdogTrigger). Never throws into the platform — a watchdog that itself
// fails silently would be the same hole one level up.
function emailJobWatchdog() {
  const startedMs = Date.now();
  try {
    checkEmailJobsCompletedGs_(new Date());
  } catch (e) {
    Logger.log('emailJobWatchdog failed: ' + e);
    notifyOpsAlertGs_('WATCHDOG itself failed', ['emailJobWatchdog threw: ' + (e && e.stack ? e.stack : e)]);
  }
  // 2026-12-22 (owner: "Run with hourly watchdog"): the project is at Google's 20-trigger limit, so the Wasted_Leads tab
  // (WastedLeads.gs) is rebuilt here, AFTER the watchdog's own check and in its own try/catch - a failed rebuild is logged and
  // can never stop or delay the watchdog's alerting. Since 2026-12-22 it also sends the wasted-leads email to the owner at the
  // 10:00 / 13:00 / 17:00 slots (once per slot, see WastedLeads.gs).
  try {
    wastedLeadsHourlyNow();
  } catch (e) {
    Logger.log('emailJobWatchdog: Stale_Leads rebuild failed (watchdog unaffected): ' + e);
  }
  // Last, because a whole email job can take many minutes: the jobs that waited for the leads import (2026-12-23).
  try {
    resumeWaitingEmailJobsGs_(new Date());
    if (typeof rmPilotResumeWaitingGs_ === 'function') rmPilotResumeWaitingGs_(new Date());
  } catch (e) {
    Logger.log('emailJobWatchdog: could not start the waiting emails: ' + e);
    notifyOpsAlertGs_('WATCHDOG could not start the waiting emails', [String((e && e.stack) || e)], { immediate: true });
  }
  // 2026-12-29 (owner: "Add hourly refresh"): the RM / TL app's list, after everything about emails and in its own try/catch, so it can never
  // stop or delay one. Left to the next run when this one has already been long (a waiting email job was sent).
  try {
    if (typeof buildSalesAppQueueScheduled === 'function' && Date.now() - startedMs < WATCHDOG_APP_LIST_LATEST_MS_) buildSalesAppQueueScheduled();
  } catch (e) {
    Logger.log('emailJobWatchdog: the RM / TL app list failed (emails unaffected): ' + e);
  }
}
function emailJobWatchdogNow() { emailJobWatchdog(); }

// One-time setup — ONE trigger every 30 minutes for emailJobWatchdog (hourly until 2026-12-23; owner: "yes we can run every 30 minutes", so that
// a waiting email and the 10:00 Meta forms email start sooner). Safe to re-run: deletes its own earlier trigger first. Every 30 minutes,
// not pinned to a minute: the watchdog only compares the clock with each job's deadline, so loose firing is harmless — it alerts
// at the first run after a job's hh:30 deadline (about an hour of latency at worst). Run this ONCE after pasting this file
// (function dropdown -> setupEmailJobWatchdogTrigger -> Run).
function setupEmailJobWatchdogTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'emailJobWatchdog') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('emailJobWatchdog').timeBased().everyMinutes(30).create();
  Logger.log('Installed one trigger every 30 minutes for emailJobWatchdog. It alerts ' + opsAlertEmailGs_() + ' when an automated email job did not run, did not finish, or failed.');
}

// Logs each job's latest run record — for a human checking what the watchdog sees (Executions log).
function showEmailJobRunsNow() {
  const schedule = emailJobScheduleGs_();
  Object.keys(schedule).forEach(function (job) {
    Logger.log(job + ': ' + JSON.stringify(readEmailJobRunGs_(job)));
  });
  Logger.log('snapshotPeriodic: ' + JSON.stringify(readEmailJobRunGs_('snapshotPeriodic')));
}

// ---- Leads-tab freshness (Email Ops EO-10; plan decision D4) ----
// The Leads tab is refreshed about every other hour, at varying times, and carries no "last imported" cell, so its freshness is judged from the newest lead
// assignment time: more than 3 h old = AMBER, more than 5 h = RED. If the refresh process ever writes a timestamp cell, use that instead. It is a WARNING in the 16:30
// report only - it never changes or holds an email. (Not to be confused with a STALE LEAD - one with no activity for more than 24 h - see leadStaleStateGs_, MovementTracker.gs.)
const LEADS_FRESH_AMBER_HOURS_ = 3;
const LEADS_FRESH_RED_HOURS_ = 5;

function leadsFreshnessLevelGs_(ageHours) {
  if (ageHours > LEADS_FRESH_RED_HOURS_) return 'RED';
  if (ageHours > LEADS_FRESH_AMBER_HOURS_) return 'AMBER';
  return 'GREEN';
}

// How fresh the rows look: { level: GREEN|AMBER|RED|UNKNOWN, ageHours, newest, text }. UNKNOWN (never a guess) when no row has an assignment time. Times in the
// future (bad data) are ignored. Pure.
function leadsFreshnessFromRowsGs_(colIndex, dataRows, now) {
  let newest = null;
  (dataRows || []).forEach(function (row) {
    const v = getVal_(row, colIndex, 'lead_assigned_at');
    if (v instanceof Date && v.getTime() <= now.getTime() + 3600000 && (!newest || v.getTime() > newest.getTime())) newest = v;
  });
  if (!newest) return { level: 'UNKNOWN', ageHours: null, newest: null, text: 'UNKNOWN: the Leads tab has no lead assignment times to judge by' };
  const ageHours = Math.max(0, (now.getTime() - newest.getTime()) / 3600000);
  const level = leadsFreshnessLevelGs_(ageHours);
  const when = Utilities.formatDate(newest, 'Asia/Kolkata', 'd MMM HH:mm');
  const text = level + ': the newest lead was assigned ' + (Math.round(ageHours * 10) / 10) + ' h ago (' + when + ' IST)' +
    (level === 'GREEN' ? '' : ' - older than ' + (level === 'RED' ? LEADS_FRESH_RED_HOURS_ : LEADS_FRESH_AMBER_HOURS_) + ' h; the Leads tab refresh (about every 2 h) may be late, so the 17:00 emails would describe stale data');
  return { level: level, ageHours: ageHours, newest: newest, text: text };
}

// ---- Plain-text twin of a report email (email audit P2 / F13) ----
// The plain-text part used to be a one-line stub ("... Open this email in Gmail for the full breakdown."), so a text-only
// client or preview showed an email with no leads in it. This renders the SAME opts object the HTML is built from, so the two
// parts can never describe different content.
function plainTextFromReportOptsGs_(opts) {
  const o = opts || {};
  const lines = [];
  lines.push(String(o.title || ''));
  const regionLine = o.regionLabel || (o.region ? 'Region: ' + o.region : '');
  if (regionLine) lines.push(String(regionLine));
  if (o.subtitle) lines.push(String(o.subtitle));
  const kpis = (o.kpis || []).map(function (k) { return k.value + ' ' + k.label; });
  if (kpis.length) lines.push(kpis.join(' | '));
  if (o.action) { lines.push(''); lines.push('Recommended action: ' + o.action); }
  (o.sections || []).forEach(function (sec) {
    lines.push('');
    if (sec.regionBand) lines.push('== ' + sec.regionBand + ' ==');
    lines.push(String(sec.heading || '') + (sec.subheading ? ' - ' + sec.subheading : ''));
    lines.push('  ' + (sec.columns || []).join(' | '));
    (sec.rows || []).forEach(function (row) {
      lines.push('  ' + row.map(function (c) { return c == null ? '' : String(c); }).join(' | '));
    });
  });
  if (o.footerNote) { lines.push(''); lines.push(String(o.footerNote)); }
  return lines.join('\n');
}

// Single-section email: the section text plus the same signature the HTML carries.
function plainTextReportGs_(opts) {
  return plainTextFromReportOptsGs_(opts) + '\n\nRegards,\nHomesfy Lead Ops';
}

// Two-section email (10:00 digest, 13:00 reply): both sections, labelled, then one signature.
function plainTextTwoSectionGs_(section1Opts, section2Opts) {
  return 'Section 1 - ' + section1Opts.title + '\n' + plainTextFromReportOptsGs_(section1Opts) +
    '\n\n----------------------------------------\n\n' +
    'Section 2 - ' + section2Opts.title + '\n' + plainTextFromReportOptsGs_(section2Opts) +
    '\n\nRegards,\nHomesfy Lead Ops';
}

// Split into small independently-retried steps, with a flush() right
// after insertSheet — same reasoning as RmHierarchy.gs's identical
// functions (see ensureRmHierarchySheet_'s comment): one big withRetry_
// around insert+write makes every retry redo the whole thing, and a
// freshly inserted sheet isn't always immediately ready for a write.
function ensureRegionRecipientsSheet_(ss) {
  const existing = withRetry_(function () { return ss.getSheetByName(REGION_RECIPIENTS_SHEET_); }, 'check for existing Region_Recipients');
  if (existing) return existing;

  const sheet = withRetry_(function () { return ss.insertSheet(REGION_RECIPIENTS_SHEET_); }, 'insert Region_Recipients');
  SpreadsheetApp.flush();
  withRetry_(function () {
    sheet.getRange(1, 1, 1, 3).setValues([['region', 'to', 'cc']]);
    sheet.setFrozenRows(1);
  }, 'write Region_Recipients header');
  const regions = Array.from(new Set(Object.keys(REGION_GROUP_MAP_).map(function (k) { return REGION_GROUP_MAP_[k]; }))).sort();
  withRetry_(function () {
    sheet.getRange(2, 1, regions.length, 1).setValues(regions.map(function (r) { return [r]; }));
  }, 'write Region_Recipients region list');
  return sheet;
}

// The bucket label of the company-wide "no RM_Hierarchy match" backstop email (results.push below). 2026-12-11: named, because
// the 10:00 job re-routes yesterday's backstop rows whose RMs resolve by now (rehomeBackstopAllIssuesRowsGs_, OvernightEmailer.gs).
const BACKSTOP_BUCKET_LABEL_ = 'Unmatched RMs (backstop)';


// Per-A1-bucketed recipients for one region's email — see
// resolveRecipientBucketsForRms_'s (RmHierarchy.gs) own comment for the
// bucketing rule (one email per distinct A1, never several combined into
// one To) and for chLevelRms (RMs whose chain resolves all the way to a
// real CH — diverted to a CH-level report by the caller rather than an
// email addressed to the CH). Whichever RMs couldn't be resolved via
// RM_Hierarchy at all (no chain, excluded, or no email on record) fall
// back to ONE combined email via the legacy Region_Recipients entry —
// keeps the automation sending during the gradual rollout instead of
// going silent the moment RM_Hierarchy exists but some emails aren't
// filled in yet. If THAT'S not configured for this region either, they
// fall back a second time to CH_LEVEL_EMAIL_ (a company-wide backstop,
// not region-specific) — see the "no fallback configured" branch below
// for why. Returns an array of { to, cc, rmNames, source, bucketLabel,
// primaryRole } — one entry per email that should actually be sent for
// this region (zero, one, or many).
//
// opts.fireAlerts (default false) gates the CH-level alert this function
// can send — only the real unattended send paths (OvernightEmailer.gs's
// sendOvernightMorningEmails) pass true. Diagnostic/maintenance callers
// that just need to know what a recipient WOULD be
// leave it false, so
// re-running them repeatedly while debugging can't fire the same real
// alert over and over as an unintended side effect. AllIssuesEmailer.gs
// also passes false and fires its OWN CH-level report explicitly instead
// (notifyChLevelIssuesGs_) — it wants the SLA-issue-flavored report, not
// the overnight-flavored one this function would otherwise send.
// opts.rmToLeads (optional, RM name -> array of full lead objects) and
// opts.dateLabel (optional, "d MMM yyyy" string) — only used to pass
// through to the CH-level alert so it can send a full per-lead report,
// not just a bare lead-ID list. Fine to omit both. opts.hierarchyData
// (optional, the object loadRmHierarchyAndEmails_ returns) — pass this
// when a caller already loaded it once for the whole run (see
// resolveRecipientBucketsForRms_'s own comment on why); omitted, this
// falls back to a fresh per-call load exactly as before.
// Returns { results: [...], trulyUnresolved: [{rmName, reason}],
// chLevelRms: [...] }. trulyUnresolved is kept in the return shape for
// callers that already read it, but as of 2026-09-01 it should always be
// empty in practice — see the CH_LEVEL_EMAIL_ backstop below, which now
// covers every case that used to land here. Callers with fireAlerts on
// should still fold anything that DOES show up in it into the per-lead
// "not sent" report (notifyLeadSendFailuresGs_ above) instead of
// alerting here directly, as a belt-and-braces measure. chLevelRms is
// returned so a caller that needs it directly (AllIssuesEmailer.gs's own
// CH-level report) doesn't have to call resolveRecipientBucketsForRms_ a
// second time just to get it — see that call site's own comment.
function resolveRecipientEmailsForRegion_(ss, region, rmNames, legacyRecipients, opts) {
  const fireAlerts = !!(opts && opts.fireAlerts);
  const rmToLeads = (opts && opts.rmToLeads) || {};
  const dateLabel = (opts && opts.dateLabel) || Utilities.formatDate(new Date(), 'Asia/Kolkata', 'd MMM yyyy');
  const hierarchyData = opts && opts.hierarchyData;
  const ledger = opts && opts.ledger; // Email Ops EO-1b: the evidence trail, passed on to the CH-level report
  const futworkRmNames = rmNames.filter(isFutworkRmNameGs_);
  const regularRmNames = rmNames.filter(function (n) { return !isFutworkRmNameGs_(n); });
  const pnlHeadEmail = regionPnlHeadEmailGs_(ss, region, hierarchyData);
  const resolved = withRetry_(function () { return resolveRecipientBucketsForRms_(ss, regularRmNames, hierarchyData); }, 'resolveRecipientBucketsForRms_ (' + region + ')');
  const results = resolved.buckets.map(function (b) {
    return { to: b.primaryEmail, cc: withRegionPnlHeadCcGs_(pnlHeadEmail, b.primaryEmail, b.cc.join(',')), rmNames: b.rmNames, source: 'RM_Hierarchy (' + b.primaryRole + ': ' + b.primaryName + ')', bucketLabel: b.primaryName, primaryRole: b.primaryRole };
  });

  if (fireAlerts) notifyChLevelLeadsGs_(region, resolved.chLevelRms, rmToLeads, dateLabel, ledger);

  let trulyUnresolved = [];
  if (resolved.unresolved.length) {
    const legacy = legacyRecipientForRegionGs_(legacyRecipients, region);
    if (legacy) {
      // ALWAYS_CC_EMAILS_ (RmHierarchy.gs) applies even on the legacy
      // fallback path — it's an unconditional business requirement on every
      // overnight email, not something specific to RM_Hierarchy resolution.
      const ccSet = new Set((legacy.cc || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean));
      alwaysCcEmailsGs_().forEach(function (e) { ccSet.add(e); });
      const unresolvedNames = resolved.unresolved.map(function (u) { return u.rmName; });
      results.push({ to: legacy.to, cc: withRegionPnlHeadCcGs_(pnlHeadEmail, legacy.to, Array.from(ccSet).join(',')), rmNames: unresolvedNames, source: 'Region_Recipients (fallback — RM_Hierarchy could not resolve: ' + unresolvedNames.join(', ') + ')', bucketLabel: 'Unmatched RMs', primaryRole: '' });
    } else {
      // No recipient configured anywhere for these RMs — used to mean
      // their leads got no automated email at all this run (trulyUnresolved
      // below, surfaced only in the ops-only "Leads Not Sent" diagnostic —
      // never actually reaching anyone who could act on the lead itself).
      // As of 2026-09-01: real production case was a departed RM (own row
      // removed from RM_Hierarchy entirely, e.g. Prathamesh A Pande) with
      // one straggler lead still naming them, in a region with no
      // Region_Recipients row filled in either — that lead got silently
      // dropped from all coverage until someone happened to run
      // auditUnresolvedRmsNow() and noticed. Instead of dropping it,
      // route it to CH_LEVEL_EMAIL_ (EmailInfra.gs) — the SAME
      // company-wide backstop already used when a real top-of-org person
      // personally holds a lead (see isTopOfOrgRole_'s branch above in
      // resolveRecipientBucketsForRms_) — so a genuinely broken chain
      // still reaches a real, actionable inbox automatically, with no
      // human needing to notice and configure a fallback first. This does
      // NOT fix the underlying gap (the alias/reassignment still needs
      // doing — auditUnresolvedRmsNow() still surfaces it for that), it
      // just means nothing silently falls through the floor while that's
      // pending. Deliberately NO Cc here (fixed 2026-09-24, real
      // production case — this branch was cc'ing ALWAYS_CC_EMAILS_
      // (Ashish Kukreja + Saurabh Mishra) on a raw "couldn't route this at
      // all" backstop email, inconsistent with the SAME company-wide
      // backstop's other trigger (notifyChLevelLeadsGs_/
      // notifyChLevelIssuesGs_, OvernightEmailer.gs/AllIssuesEmailer.gs),
      // which already deliberately excludes leadership from this specific
      // kind of email — see that function's own comment: "per explicit
      // request, this goes only to OPS_ALERT_EMAIL_ + CH_LEVEL_EMAIL_, not
      // leadership". This branch now matches that same rule.
      const chUnresolvedNames = resolved.unresolved.map(function (u) { return u.rmName; });
      results.push({ to: chLevelEmailGs_(), cc: undefined, rmNames: chUnresolvedNames, source: 'CH-level backstop (no RM_Hierarchy match and no Region_Recipients fallback for ' + region + ': ' + chUnresolvedNames.join(', ') + ')', bucketLabel: BACKSTOP_BUCKET_LABEL_, primaryRole: '' });
    }
  }

  // Changed 2026-10-05 (email audit P7 / F9): two buckets that resolve to the SAME address (e.g. a Region_Recipients fallback
  // equal to an A1's own address) become ONE bucket here, before test mode redirects every address. The 10:00 job keyed its
  // Section 1 buckets by address, so the second bucket REPLACED the first: those leads were never emailed and never
  // reported as "not sent". The Futwork bucket is added AFTER the merge and stays its own bucket — Futwork RMs are keyed to
  // their own pseudo-region (regionKeyForRmGs_), so they never share a call with the regular buckets in a real run.
  const mergedResults = mergeBucketsByAddressGs_(results);

  if (futworkRmNames.length) {
    mergedResults.push({ to: futworkRouteEmailGs_(), cc: undefined, rmNames: futworkRmNames, source: 'Futwork override (RM name contains "Futwork": ' + futworkRmNames.join(', ') + ')', bucketLabel: 'Futwork', primaryRole: '' });
  }

  // Single choke point every path above funnels through — see
  // TEST_MODE_OVERRIDE_EMAIL_'s own comment. Bucketing is preserved even in
  // test mode (each bucket still becomes its own email, just redirected)
  // so a test run can actually verify "does each A1 get their own email"
  // instead of collapsing the very thing being tested into one message.
  // originalTo/originalCc carry the REAL resolved recipients through
  // (rather than discarding them) so the caller's send function can print
  // them visibly inside the test email itself — otherwise the only way
  // to see what a real send would have targeted is digging through the
  // Executions log rather than just reading the email you got.
  if (TEST_MODE_OVERRIDE_EMAIL_) {
    const testResults = mergedResults.map(function (r) {
      return { to: TEST_MODE_OVERRIDE_EMAIL_, cc: undefined, rmNames: r.rmNames, source: r.source + ' [TEST MODE — real recipients suppressed, sent to ' + TEST_MODE_OVERRIDE_EMAIL_ + ' only]', bucketLabel: r.bucketLabel, primaryRole: r.primaryRole, originalTo: r.to, originalCc: r.cc };
    });
    return { results: testResults, trulyUnresolved: trulyUnresolved, chLevelRms: resolved.chLevelRms };
  }

  return { results: mergedResults, trulyUnresolved: trulyUnresolved, chLevelRms: resolved.chLevelRms };
}

// EI-8 (audit 2026-10-13): the Region_Recipients row for a region, matched on normRegionKeyGs_ (case, spacing, -/_) — the exact,
// case-sensitive lookup missed a hand-typed "navi mumbai", so those RMs fell through to the CH backstop. An exact key still wins.
function legacyRecipientForRegionGs_(legacyRecipients, region) {
  const map = legacyRecipients || {};
  if (map[region]) return map[region];
  const want = normRegionKeyGs_(region);
  const keys = Object.keys(map);
  for (let i = 0; i < keys.length; i++) {
    if (normRegionKeyGs_(keys[i]) === want && map[keys[i]]) return map[keys[i]];
  }
  return null;
}

// Merges resolved recipient buckets that share a To address (case-insensitive, trimmed) into one: the first bucket keeps its
// label/role/address, takes the union of the RM names, and the union of the Cc addresses (never the To address itself, never
// a repeat); `source` shows every origin. A bucket with no To address is left alone (the send gate reports it). Pure — the
// input buckets are not modified. Used by resolveRecipientEmailsForRegion_ (email audit P7 / F9).
function mergeBucketsByAddressGs_(buckets) {
  const merged = [];
  const byAddress = {};
  const ccList = function (cc) { return String(cc || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); };
  buckets.forEach(function (b) {
    const key = String(b.to || '').trim().toLowerCase();
    if (!key) { merged.push(b); return; }
    const first = byAddress[key];
    if (!first) {
      const copy = Object.assign({}, b, { rmNames: (b.rmNames || []).slice() });
      byAddress[key] = copy;
      merged.push(copy);
      return;
    }
    (b.rmNames || []).forEach(function (n) { if (first.rmNames.indexOf(n) === -1) first.rmNames.push(n); });
    const seen = {};
    seen[key] = true;
    const ccs = [];
    ccList(first.cc).concat(ccList(b.cc)).forEach(function (addr) {
      const k = addr.toLowerCase();
      if (!seen[k]) { seen[k] = true; ccs.push(addr); }
    });
    first.cc = ccs.join(',') || undefined;
    first.source = first.source + ' + ' + b.source;
  });
  return merged;
}

// EI-9 (audit 2026-10-13): a read path no longer creates the tab — a missing Region_Recipients simply means "no fallback
// configured" ({}). The tab is still created by the one-time setup (setupOvernightEmailer, OvernightEmailer.gs).
function loadRegionRecipients_(ss) {
  const sheet = withRetry_(function () { return ss.getSheetByName(REGION_RECIPIENTS_SHEET_); }, 'check for existing Region_Recipients');
  if (!sheet) return {};
  return withRetry_(function () {
    const lastRow = sheet.getLastRow();
    const map = {};
    if (lastRow < 2) return map;
    sheet.getRange(2, 1, lastRow - 1, 3).getValues().forEach(function (row) {
      const region = String(row[0] || '').trim();
      const to = String(row[1] || '').trim();
      const cc = String(row[2] || '').trim();
      if (region && to) map[region] = { to: to, cc: cc };
    });
    return map;
  }, 'loadRegionRecipients_');
}

// P6 (2026-12-11): Overnight_Log and AllIssues_Log are never pruned, and each job only uses the rows of one or two days. This reads column A (the day) first and
// then only the rows from the first one dated startDayKey or later: { rows, firstRowNo } - rows[i] is sheet row firstRowNo + i. Rows are appended in time order,
// so every row dated startDayKey or later is in the tail; the caller still filters by day exactly as before. A Date cell is read as its IST day, a text cell by
// its first 10 characters ('yyyy-MM-dd'); a blank cell is passed over. Same retry as a full read.
function logTailFromDayGs_(sheet, lastRow, numCols, startDayKey, label) {
  if (lastRow < 2) return { rows: [], firstRowNo: 2 };
  const days = withRetry_(function () { return sheet.getRange(2, 1, lastRow - 1, 1).getValues(); }, label + ' (days)');
  const first = logDayStartIndexGs_(days, startDayKey); // EmailLedger.gs (U5, 2026-12-11)
  if (first === -1) return { rows: [], firstRowNo: lastRow + 1 };
  const rows = withRetry_(function () { return sheet.getRange(first + 2, 1, lastRow - 1 - first, numCols).getValues(); }, label);
  return { rows: rows, firstRowNo: first + 2 };
}

// ============ THE LEADS IMPORT IN PARTS (leads import v10, 2026-12-23) ============
// Owner: "the SQL query v9 is putting too much pressure on metabase, need to break it down". The import is four queries, each with
// its own tab (header in row 2, like `leads`), refreshed every hour. Readers of the leads tab get the other parts' columns added
// to each row by lead_id, so everything after the read works as with the single import.
//   leads_calls        one row per lead: AI summary, intents, call quality       leads_transcripts   the call transcripts
//   leads_unassigned   leads with no owner + Meta forms: read by WastedLeads.gs only
// A column the leads tab itself has always wins, and a part whose columns are all there is not even read. So the old single import
// (v8 / v9) keeps working, before the switch and after a roll-back.
const LEADS_CALLS_TAB_GS_ = 'leads_calls';
const LEADS_TRANSCRIPTS_TAB_GS_ = 'leads_transcripts';
const LEADS_UNASSIGNED_TAB_GS_ = 'leads_unassigned';
const LEADS_PART_LATE_HOURS_GS_ = 1.5; // refreshed hourly: over 90 minutes = a refresh was missed
// A column only that part has: when the leads tab has it, the part is not needed.
const LEADS_PART_MARKER_GS_ = { leads_calls: 'last_call_summary', leads_transcripts: 'call_transcripts', leads_unassigned: 'pool_id' };

function leadsPartHeadsGs_(headerRow) {
  return (headerRow || []).map(function (h) { return String(h == null ? '' : h).trim().toLowerCase(); });
}

// One part: { name, level, refreshedAt, text, heads, rows }. level: NOT_NEEDED (the leads tab has its columns, or is an older import), OK, LATE, or
// MISSING (no tab, no header or no rows - e.g. caught in the middle of a refresh). Never throws; whether emails wait is decided in leadsImportProblemGs_.
function readLeadsPartGs_(ss, name, leadsHeads, now) {
  const part = { name: name, level: 'MISSING', refreshedAt: null, text: '', heads: [], rows: [] };
  if (leadsHeads.indexOf(LEADS_PART_MARKER_GS_[name]) !== -1) { part.level = 'NOT_NEEDED'; return part; }
  try {
    const sh = ss.getSheetByName(name);
    const lastRow = sh ? sh.getLastRow() : 0;
    // Only the v10 leads tab has refreshed_at: an older import without this tab is not missing anything.
    if (!sh && leadsHeads.indexOf('refreshed_at') === -1) { part.level = 'NOT_NEEDED'; return part; }
    if (lastRow < 3) { part.text = name + ': ' + (sh ? 'empty' : 'tab not found'); return part; }
    const values = withRetry_(function () { return sh.getRange(2, 1, lastRow - 1, sh.getLastColumn()).getValues(); }, 'readLeadsPartGs_ ' + name);
    const heads = leadsPartHeadsGs_(values[0]);
    if (heads.indexOf('lead_id') === -1) { part.text = name + ': no lead_id column'; return part; }
    part.heads = heads;
    part.rows = values.slice(1);
    const at = heads.indexOf('refreshed_at');
    part.refreshedAt = at === -1 ? null : parseSlaDateGs_(part.rows[0][at]);
    const hours = part.refreshedAt ? (now.getTime() - part.refreshedAt.getTime()) / 3600000 : null;
    part.level = hours !== null && hours <= LEADS_PART_LATE_HOURS_GS_ ? 'OK' : 'LATE';
    if (part.level === 'LATE') part.text = name + ': ' + (hours === null ? 'no refresh time' : 'last refreshed ' + istFormatGs_(part.refreshedAt, 'yyyy-MM-dd HH:mm'));
  } catch (e) {
    part.level = 'MISSING';
    part.heads = [];
    part.rows = [];
    part.text = name + ': could not be read (' + String((e && e.message) || e).slice(0, 120) + ')';
  }
  return part;
}

// Adds the columns of each named part to `headerRow` and `rows` (as read from the leads tab). A lead a part does not have gets
// blanks, which every reader already takes as "no transcribed call". Returns { headers, rows, parts: [{ name, level, ... }] }.
function joinLeadsPartsGs_(ss, headerRow, rows, names, now) {
  const at = now || new Date();
  const headers = (headerRow || []).slice();
  const width = headers.length;
  const idCol = leadsPartHeadsGs_(headers).indexOf('lead_id');
  const out = (rows || []).map(function (r) { const c = r.slice(); while (c.length < width) c.push(''); return c; });
  const parts = names.map(function (name) {
    const heads = leadsPartHeadsGs_(headers);
    const part = readLeadsPartGs_(ss, name, heads, at);
    if (part.rows.length) {
      const cols = [];
      part.heads.forEach(function (h, i) { if (h && h !== 'refreshed_at' && heads.indexOf(h) === -1) cols.push(i); });
      const partId = part.heads.indexOf('lead_id');
      const byId = {};
      part.rows.forEach(function (r) { const id = String(r[partId] == null ? '' : r[partId]).trim(); if (id) byId[id] = r; });
      cols.forEach(function (i) { headers.push(part.heads[i]); });
      out.forEach(function (row) {
        const hit = byId[String(row[idCol === -1 ? 0 : idCol]).trim()];
        cols.forEach(function (i) { row.push(hit ? hit[i] : ''); });
      });
    }
    if (part.text) Logger.log('Leads import part ' + part.level + ' - ' + part.text);
    return { name: part.name, level: part.level, refreshedAt: part.refreshedAt, text: part.text };
  });
  return { headers: headers, rows: out, parts: parts };
}

// How the leads tab and every part look now, without reading their data: the refresh time comes from the first data row.
// [{ name, level, refreshedAt, text }], [] for an older single import without the split. Level UNKNOWN = the check itself failed. Never throws.
function leadsPartsStatusGs_(ss, now) {
  try {
    const firstRowOnly = { getSheetByName: function (name) {
      const sh = ss.getSheetByName(name);
      return sh && { getLastRow: function () { return Math.min(3, sh.getLastRow()); }, getLastColumn: function () { return sh.getLastColumn(); },
        getRange: function (r, c, n, w) { return sh.getRange(r, c, n, w); } };
    } };
    const brief = function (p) { return { name: p.name, level: p.level, refreshedAt: p.refreshedAt, text: p.text }; };
    const tab = resolveTabName_(ss);
    const src = ss.getSheetByName(tab);
    // An empty leads tab: only an import in parts can be caught like this in the middle of a refresh (the jobs report an empty single import themselves).
    if (!src || src.getLastRow() < 3) return ss.getSheetByName(LEADS_CALLS_TAB_GS_) ? [{ name: 'leads', level: 'MISSING', refreshedAt: null, text: 'leads: empty or not found' }] : [];
    const heads = leadsPartHeadsGs_(src.getRange(2, 1, 1, src.getLastColumn()).getValues()[0]);
    const core = heads.indexOf('refreshed_at') === -1 ? [] : [brief(readLeadsPartGs_(firstRowOnly, tab, [], now))];
    return core.concat([LEADS_CALLS_TAB_GS_, LEADS_TRANSCRIPTS_TAB_GS_, LEADS_UNASSIGNED_TAB_GS_].map(function (name) { return brief(readLeadsPartGs_(firstRowOnly, name, heads, now)); }));
  } catch (e) {
    return [{ name: 'leads', level: 'UNKNOWN', refreshedAt: null, text: 'leads import could not be checked (' + String((e && e.message) || e).slice(0, 120) + ')' }];
  }
}

// "leads_calls: last refreshed ...; ..." for the parts that are late or missing, or ''. Pure.
function leadsPartsProblemGs_(parts) {
  return (parts || []).filter(function (p) { return p.level === 'LATE' || p.level === 'MISSING'; }).map(function (p) { return p.text; }).join('; ');
}

// ---- Every email waits until all four queries are updated (owner, 2026-12-23) ----
// "If a tab is late or missing, email will give me a urgent email, and will wait till all queries are updated." An email job that finds a
// late or missing tab sends nothing, alerts ops at once and records itself as `waiting`; the watchdog starts it again once every tab is
// fresh, up to the job's late-send limit (waitUntil in emailJobScheduleGs_). After that it is not sent that day and ops are told.
// The old single import (no refreshed_at column, no part tabs) never waits.
const EMAIL_JOB_WAITING_ = 'WAITING_FOR_IMPORT'; // returned by a job body that sent nothing because it waits
const LEADS_PARTS_ALERT_PROPERTY_ = 'LEADS_PARTS_ALERTED';
const LEADS_PART_RECHECK_MS_ = 60000;

// The problem that emails must wait for, or ''. An empty tab may only be in the middle of its refresh: it is looked at again after a minute.
function leadsImportProblemGs_(ss, now) {
  let parts = leadsPartsStatusGs_(ss, now);
  if (parts.some(function (p) { return p.level === 'MISSING'; })) {
    Utilities.sleep(LEADS_PART_RECHECK_MS_);
    parts = leadsPartsStatusGs_(ss, now);
  }
  return leadsPartsProblemGs_(parts);
}

// One URGENT email to ops when a tab becomes late or missing (again when the set of tabs changes, on a new day, or after it was fine in
// between). With `held` (the label of an email job that starts waiting now) it is always sent. Returns the problem, or ''.
function leadsPartsAlertGs_(ss, now, held) {
  const problem = leadsImportProblemGs_(ss, now);
  const props = PropertiesService.getScriptProperties();
  const seen = props.getProperty(LEADS_PARTS_ALERT_PROPERTY_);
  if (!problem) {
    if (seen) props.deleteProperty(LEADS_PARTS_ALERT_PROPERTY_);
    return '';
  }
  const marker = istDayKeyGs_(now) + '|' + problem.split('; ').map(function (t) { return t.split(':')[0]; }).join(',');
  if (held || seen !== marker) {
    notifyOpsAlertGs_('URGENT: leads import late or missing - ' + (held ? held + ' WAITING' : 'emails will wait'), [
      'Late or missing: ' + problem,
      '',
      held ? 'Nothing was sent for: ' + held + '.' : 'No email is held yet, but every email will wait until all four queries are updated.',
      'What to do: open Region Wise Leads, refresh that import in Coefficient, and check that its tab fills up.',
      'Waiting emails start by themselves at the next watchdog run after all tabs are updated. An email that is still waiting at its late-send limit is not sent that day, and you are told.',
    ], { immediate: true });
    props.setProperty(LEADS_PARTS_ALERT_PROPERTY_, marker);
  }
  return problem;
}

// First step of an email job: true = a tab is late or missing, or not everything was read; ops have been told, send nothing now. A failed look at the
// refresh times never blocks a job; the job's own reading (readEmailLeadsGs_) stops it when the leads cannot be read or are not fully read.
function emailJobMustWaitGs_(held) {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), now = new Date();
  try { if (leadsPartsAlertGs_(ss, now, held)) return true; }
  catch (e) { Logger.log(held + ': the import check failed (' + e + ') - not waiting.'); }
  return !!leadsReadStopGs_({ problem: leadsReadProblemGs_(ss) }, now, held);
}
// Reads all leads, comments and transcripts and says why nothing may be judged, or ''. The data is handed to the next readEmailLeadsGs_ of the same
// run, so a job still reads the big tabs once. A reading that fails is left to the job: it fails there, sends nothing and alerts as before.
let LEADS_READ_AHEAD_ = null; // { ss, data }
function leadsReadProblemGs_(ss) {
  LEADS_READ_AHEAD_ = null;
  try {
    const data = readLeadsTab_(ss), problem = (data.readCheck || {}).problem || '';
    if (!problem) LEADS_READ_AHEAD_ = { ss: ss, data: data };
    return problem;
  } catch (e) { Logger.log('leadsReadProblemGs_: the leads could not be read (' + e + ') - left to the job itself.'); return ''; }
}
function leadsReadAheadGs_(ss) {
  const ahead = LEADS_READ_AHEAD_;
  LEADS_READ_AHEAD_ = null; // used once
  const id = function (s) { return typeof s.getId === 'function' ? s.getId() : ''; };
  return ahead && (ahead.ss === ss || (!!id(ss) && id(ahead.ss) === id(ss))) ? ahead.data : null;
}

// Watchdog: starts the email jobs that wait, once every tab is fresh. Returns the names started. Never throws.
function resumeWaitingEmailJobsGs_(now) {
  const schedule = emailJobScheduleGs_();
  const waiting = Object.keys(schedule).filter(function (job) {
    const rec = schedule[job].waitUntil && readEmailJobRunGs_(job);
    return rec && rec.status === 'waiting' && rec.day === istDayKeyGs_(now) && !emailLateCutoffPassedGs_(now, schedule[job].waitUntil[0], schedule[job].waitUntil[1]);
  });
  if (!waiting.length || leadsImportProblemGs_(SpreadsheetApp.getActiveSpreadsheet(), now) || leadsReadProblemGs_(SpreadsheetApp.getActiveSpreadsheet())) return [];
  waiting.forEach(function (job) {
    Logger.log('watchdog: all leads imports are updated - starting ' + job + ', which was waiting.');
    try { globalThis[job](); } catch (e) { Logger.log('watchdog: ' + job + ' failed after its wait (it alerted ops itself): ' + e); }
  });
  return waiting;
}

// ============ EVERYTHING READ BEFORE A LEAD IS JUDGED (owner, 2026-12-31) ============
// "Ensure that all comments and all call transcripts are read for each lead, before they are given under overdue or highlighted for anything or
// activity in both app and email ... if not stop the process." The import says how many comments (comments_total) and transcribed calls
// (transcripts_total, calls_transcribed) the CRM has for a lead; the script counts what is in the cells.
//   one lead short      the app lists it as "Not fully read yet" with no alert, advice or activity; the emails leave it out; ops get one alert a day
//   the import has no such counts, or more than LEADS_UNREAD_STOP_SHARE_GS_ of the leads are short      nothing is judged: the emails wait like for a
//                       late import, the app keeps its last list, ops get an URGENT alert
// A single import from before v10 (no refreshed_at column) has neither tabs nor counts and is not checked.
const LEADS_UNREAD_COLUMN_GS_ = 'not_fully_read'; // added to every row by readLeadsTab_: '' = all read, else what is missing
const LEADS_UNREAD_STOP_SHARE_GS_ = 0.05;
const LEADS_READ_ALERT_PROPERTY_ = 'LEADS_READ_ALERTED';
const LEADS_UNREAD_ALERT_PROPERTY_ = 'LEADS_UNREAD_ALERTED';
let LEADS_UNREAD_NOW_ = {}; // lead ids the last readEmailLeadsGs_ of this run left out

// Joins a long transcript text back into one cell and adds the not_fully_read column. Changes headers and rows. Returns { total, unread: [{ id, why }],
// problem: '' or why nothing can be judged }.
function leadsReadCheckGs_(headers, rows) {
  const heads = leadsPartHeadsGs_(headers);
  const at = function (h) { return heads.indexOf(h); };
  const tx = at('call_transcripts'), more = [at('call_transcripts_2'), at('call_transcripts_3')].filter(function (i) { return i !== -1; });
  const idCol = at('lead_id'), comments = at('internal_status_comments'), needed = at('refreshed_at') !== -1;
  const missing = needed ? ['comments_total', 'transcripts_total'].filter(function (h) { return at(h) === -1; }) : [];
  const entries = function (v, sep) { const t = String(v == null ? '' : v); return t.trim() ? t.split(sep).length : 0; };
  // The Sheet can show a count as a date (seen live 2026-12-31: transcripts_total 1 = 31 Dec 1899); the count is then the days since 30 Dec 1899.
  const number = function (row, h) {
    const v = at(h) === -1 ? 0 : row[at(h)];
    return Object.prototype.toString.call(v) === '[object Date]' ? Math.round((v.getTime() - new Date(1899, 11, 30).getTime()) / 864e5) : Number(v) || 0;
  };
  const seen = {}, unread = [];
  let total = 0;
  headers.push(LEADS_UNREAD_COLUMN_GS_);
  rows.forEach(function (row) {
    if (tx !== -1) more.forEach(function (i) { if (row[i]) { row[tx] = String(row[tx]) + row[i]; row[i] = ''; } });
    const why = [];
    if (needed && !missing.length) {
      const c = entries(comments === -1 ? '' : row[comments], ' | '), cAll = number(row, 'comments_total');
      const t = entries(tx === -1 ? '' : row[tx], ' || '), tAll = Math.max(number(row, 'transcripts_total'), number(row, 'calls_transcribed'));
      if (c < cAll) why.push('comments ' + c + ' of ' + cAll);
      if (t < tAll) why.push('call transcripts ' + t + ' of ' + tAll);
    }
    row.push(why.join(', '));
    const id = String(idCol === -1 || row[idCol] == null ? '' : row[idCol]).trim();
    if (!id || seen[id]) return;
    seen[id] = true;
    total++;
    if (why.length) unread.push({ id: id, why: why.join(', ') });
  });
  const problem = missing.length ? 'the import does not say how much there is to read (no column ' + missing.join(', ') + ')'
    : unread.length > total * LEADS_UNREAD_STOP_SHARE_GS_ ? unread.length + ' of ' + total + ' leads are not fully read (for example ' + unread[0].id + ': ' + unread[0].why + ')' : '';
  return { total: total, unread: unread, problem: problem };
}

// The stop: '' = go on, else why nothing may be judged now. One URGENT email to ops a day per reason; with `held` (an email job that starts waiting) always.
function leadsReadStopGs_(check, now, held) {
  const props = PropertiesService.getScriptProperties();
  const problem = (check && check.problem) || '';
  if (!problem) { if (props.getProperty(LEADS_READ_ALERT_PROPERTY_)) props.deleteProperty(LEADS_READ_ALERT_PROPERTY_); return ''; }
  const marker = istDayKeyGs_(now) + '|' + (/no column/.test(problem) ? 'columns' : 'share');
  if (held || props.getProperty(LEADS_READ_ALERT_PROPERTY_) !== marker) {
    notifyOpsAlertGs_('URGENT: comments or call transcripts not fully read - ' + (held ? held + ' WAITING' : 'app and emails stopped'), [
      'Why: ' + problem + '.',
      '',
      'No lead is marked overdue or highlighted until everything is read: the emails wait and the RM / TL app keeps its last list.',
      'What to do: open Region Wise Leads and refresh the imports "leads", "leads_calls" and "leads_transcripts" in Coefficient, in that order.',
      'Everything goes on by itself at the next watchdog run. An email that is still waiting at its late-send limit is not sent that day, and you are told.',
    ], { immediate: true });
    props.setProperty(LEADS_READ_ALERT_PROPERTY_, marker);
  }
  return problem;
}
// Tells ops once a day which leads are left out because they are not fully read. Never throws.
function leadsUnreadAlertGs_(unread, now) {
  try {
    if (!unread.length) return;
    Logger.log(unread.length + ' lead(s) left out, not fully read: ' + unread.slice(0, 20).map(function (u) { return u.id + ' (' + u.why + ')'; }).join('; '));
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty(LEADS_UNREAD_ALERT_PROPERTY_) === istDayKeyGs_(now)) return;
    props.setProperty(LEADS_UNREAD_ALERT_PROPERTY_, istDayKeyGs_(now));
    notifyOpsAlertGs_(unread.length + ' lead(s) not fully read - left out of the emails, no alerts in the app', unread.slice(0, 50).map(function (u) { return u.id + ': ' + u.why; })
      .concat('', 'They are judged again as soon as all their comments and call transcripts are in the Sheet.'));
  } catch (e) { Logger.log('leadsUnreadAlertGs_: ' + e); }
}
// true: this lead is only missing from the emails' leads because it is not fully read - so it is neither resolved nor still open.
function leadNotReadGs_(leadId) { return Object.prototype.hasOwnProperty.call(LEADS_UNREAD_NOW_, String(leadId == null ? '' : leadId).trim()); }
// Leaves out the rows that are not fully read. Changes nothing in `data`.
function fullyReadLeadsGs_(data, now) {
  LEADS_UNREAD_NOW_ = {};
  const unread = (data.readCheck && data.readCheck.unread) || [], at = leadsPartHeadsGs_(data.headers).indexOf(LEADS_UNREAD_COLUMN_GS_);
  if (!unread.length || at === -1) return data;
  unread.forEach(function (u) { LEADS_UNREAD_NOW_[u.id] = true; });
  leadsUnreadAlertGs_(unread, now);
  const read = function (row) { return !row[at]; };
  return Object.assign({}, data, { dataRows: (data.dataRows || []).filter(read), pipelineRows: (data.pipelineRows || []).filter(read) });
}

// ============ CALL QUALITY BY CALLER (owner, 2026-12-23: "Call quality score must go in email, especially highlighting those with poor
// performance") ============
// The AI scores each transcribed call 1-5. A call counts for the person who MADE it (leads_calls.scored_calls_7d), not for the RM who
// has the lead now: on 23 Dec 1,137 of 3,598 scored calls were made by somebody else. Calls of the last 7 days on leads of the import.
const CALL_QUALITY_MIN_CALLS_GS_ = 5;     // fewer scored calls say too little about a person
const CALL_QUALITY_POOR_AVG_GS_ = 2.25;   // poor: an average below this (all callers together: 2.35 on 23 Dec) ...
const CALL_QUALITY_LOW_CALL_GS_ = 2;      // ... or at least a third of the calls below 2
const CALL_QUALITY_LOW_SHARE_GS_ = 1 / 3;
const CALL_QUALITY_AREAS_GS_ = { call_opening_cordiality: 'Opening', client_profiling_pitch: 'Profiling / pitch', objection_handling_subject_knowledge: 'Objection handling',
  client_engagement: 'Engagement', cta_next_step: 'Next step', addressed_requirement: 'Requirement', tone: 'Tone', confidence: 'Confidence', clarity: 'Clarity', client: 'Client' };

// `rows` / `headers` of the leads tab with leads_calls joined. Returns null when the import has no scored_calls_7d, else
// { callers: [{ name, tl, region, calls, avg, low, weakest, poor }] lowest average first, few: callers with too few calls, calls, avg }. Pure.
function callQualityByCallerGs_(headers, rows) {
  const heads = leadsPartHeadsGs_(headers);
  const col = heads.indexOf('scored_calls_7d'), idCol = heads.indexOf('lead_id');
  if (col === -1 || idCol === -1) return null;
  const cell = function (row, name) { const i = heads.indexOf(name); return i === -1 || row[i] == null ? '' : String(row[i]).trim(); };
  const key = function (n) { return String(n).replace(/\s+/g, ' ').trim().toLowerCase(); };
  const top = function (m) { return Object.keys(m).sort(function (a, b) { return m[b] - m[a] || (a < b ? -1 : 1); })[0] || ''; };
  const people = {}, tlOf = {}, seen = {};
  let calls = 0, sum = 0;
  (rows || []).forEach(function (row) {
    const rm = key(cell(row, 'rm'));
    if (rm && cell(row, 'tl')) tlOf[rm] = cell(row, 'tl');
    const id = cell(row, 'lead_id');
    if (!id || seen[id] || !cell(row, 'scored_calls_7d')) return; // a lead held by two RMs has two rows with the same calls
    seen[id] = true;
    let list = [];
    try { list = JSON.parse(cell(row, 'scored_calls_7d')) || []; } catch (e) { list = []; }
    list.forEach(function (c) {
      const name = String(c[0] || '').replace(/\s+/g, ' ').trim(), q = Number(c[1]);
      if (!name || !(q > 0)) return;
      const p = people[key(name)] = people[key(name)] || { name: name, calls: 0, sum: 0, low: 0, weak: {}, regions: {} };
      p.calls++; p.sum += q; calls++; sum += q;
      if (q < CALL_QUALITY_LOW_CALL_GS_) p.low++;
      const area = CALL_QUALITY_AREAS_GS_[c[2]] || '';
      if (area) p.weak[area] = (p.weak[area] || 0) + 1;
      const region = cell(row, 'region');
      if (region) p.regions[region] = (p.regions[region] || 0) + 1;
    });
  });
  const all = Object.keys(people).map(function (k) {
    const p = people[k], avg = p.sum / p.calls;
    return { name: p.name, tl: tlOf[k] || '', region: top(p.regions), calls: p.calls, avg: Math.round(avg * 100) / 100, low: p.low, weakest: top(p.weak),
      poor: avg < CALL_QUALITY_POOR_AVG_GS_ || p.low / p.calls >= CALL_QUALITY_LOW_SHARE_GS_ };
  });
  const enough = all.filter(function (p) { return p.calls >= CALL_QUALITY_MIN_CALLS_GS_; })
    .sort(function (a, b) { return a.avg - b.avg || b.calls - a.calls || (a.name < b.name ? -1 : 1); });
  return { callers: enough, few: all.length - enough.length, calls: calls, avg: calls ? Math.round(sum / calls * 100) / 100 : null };
}

// Reads the leads tab and returns {colIndex, dataRows} — same
// shape MovementTracker.gs's snapshotOpenLeads_ reads, factored out here
// so every send path (OvernightEmailer.gs's morning + follow-up runs,
// AllIssuesEmailer.gs's run) shares one read path. This is the single
// biggest read in any of these scripts (thousands of leads, every
// column) — by far the most likely place a transient Spreadsheets
// timeout actually shows up, hence its own retry wrapper around the
// real reads.
function readLeadsTab_(ss) {
  const tabName = resolveTabName_(ss);
  const src = ss.getSheetByName(tabName);
  if (!src) throw new Error('Tab "' + tabName + '" not found.');
  return withRetry_(function () {
    const lastRow = src.getLastRow();
    const lastCol = src.getLastColumn();
    if (lastRow < 3) return { colIndex: {}, dataRows: [], headers: [] };
    const joined = joinLeadsPartsGs_(ss, src.getRange(2, 1, 1, lastCol).getValues()[0], src.getRange(3, 1, lastRow - 2, lastCol).getValues(),
      [LEADS_CALLS_TAB_GS_, LEADS_TRANSCRIPTS_TAB_GS_]);
    const readCheck = leadsReadCheckGs_(joined.headers, joined.rows); // 2026-12-31: was everything read?
    const headerRow = joined.headers;
    const colIndex = buildColIndex_(headerRow);
    // 2026-12-19 (phase A): Pipeline rows (leads import v6/v7) are kept apart - every existing email reads the 7-day rows only.
    const split = splitPipelineRowsGs_(joined.rows, colIndex);
    const dataRows = dropTransferredLeadRowsGs_(split.rows, colIndex);
    indexCustomerCallTotalsGs_(dataRows, colIndex); // SlaEngine.gs: the cumulative call rule reads it
    // 2026-12-15 (user: "read all transcripts in all emails"): every email's follow-up reads the call transcripts, so the
    // leads import v5 `call_transcripts` column is indexed here (by exact header - not a shared alias; the dashboard has none).
    const txCol = headerRow.map(function (h) { return String(h || '').trim().toLowerCase(); }).indexOf('call_transcripts');
    if (txCol !== -1 && colIndex.call_transcripts === undefined) colIndex.call_transcripts = txCol;
    // 2026-12-19 (phase B2): the AI summary of the newest transcribed call, for the no-keyword fallback (rmPilotRowWithTranscriptsGs_).
    const sumCol = headerRow.map(function (h) { return String(h || '').trim().toLowerCase(); }).indexOf('last_call_summary');
    if (sumCol !== -1 && colIndex.last_call_summary === undefined) colIndex.last_call_summary = sumCol;
    // headers (2026-12-12): the raw header row, so a reader can find a column no shared alias lists (the RM pilot's call_transcripts).
    return { colIndex: colIndex, dataRows: dataRows, headers: headerRow, pipelineRows: split.pipelineRows, parts: joined.parts, readCheck: readCheck };
  }, 'readLeadsTab_');
}

// ============ THE CURRENT RM IN THE EMAILS (owner, 2026-12-30: "show only the current RM in the emails too") ============
// The leads tab has a row for every RM who claimed a lead; its column crm_assigned_rm is who the CRM has it assigned to now. The emails list a
// lead for that RM only, by the same rule as the RM / TL app (salesAppCurrentRmRowsGs_, SalesAppQueue.gs, which says when a lead stays as it is).
// A row made for an RM who has none of their own takes that RM's TL and region from their other leads. The Sheet, the dashboard, the snapshots
// and the re-route review ("does this RM still have open leads?") keep every row: they read readLeadsTab_. Changes nothing in `data`. Pure.
function currentRmLeadsGs_(data) {
  const at = leadsPartHeadsGs_((data && data.headers) || []).indexOf('crm_assigned_rm');
  if (at === -1) return data; // an import without the column: as before
  const ci = Object.assign({}, data.colIndex, { crm_assigned_rm: at });
  const seven = salesAppCurrentRmRowsGs_(data.dataRows || [], ci, {}), pipe = salesAppCurrentRmRowsGs_(data.pipelineRows || [], ci, {});
  const added = seven.added.concat(pipe.added);
  if (added.length) {
    const homeOf = rmHomeFinderGs_((data.dataRows || []).concat(data.pipelineRows || []), ci);
    added.forEach(function (row) { // copies, so the tab's own rows stay as they are
      const home = homeOf(getVal_(row, ci, 'RM'));
      if (!home) return;
      ['TL', 'region'].forEach(function (k) { if (ci[k] !== undefined && ci[k] !== -1 && home[k]) row[ci[k]] = home[k]; });
    });
  }
  const gone = (data.dataRows || []).length + (data.pipelineRows || []).length + added.length - seven.list.length - pipe.list.length;
  if (gone) Logger.log(gone + ' leads-tab row(s) left out: the CRM has the lead assigned to another RM (' + added.length + ' listed under that RM instead).');
  return Object.assign({}, data, { dataRows: seven.list, pipelineRows: pipe.list });
}
// function(rm name) -> { TL, region } of that RM's newest row, or null. Pure.
function rmHomeFinderGs_(rows, colIndex) {
  const home = {};
  rows.forEach(function (row) {
    const key = normPersonName_(getVal_(row, colIndex, 'RM')), at = parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at'));
    if (!key || (home[key] && (!at || (home[key].at && home[key].at >= at)))) return;
    home[key] = { at: at, TL: String(getVal_(row, colIndex, 'TL') || '').trim(), region: String(getVal_(row, colIndex, 'region') || '').trim() };
  });
  return function (rm) { return home[normPersonName_(rm)] || null; };
}
// The leads tab as every email reads it: only leads whose comments and call transcripts were all read, each under its current RM.
function readEmailLeadsGs_(ss) {
  const data = leadsReadAheadGs_(ss) || readLeadsTab_(ss);
  if (data.readCheck && data.readCheck.problem) throw new Error('Leads not fully read: ' + data.readCheck.problem);
  return currentRmLeadsGs_(fullyReadLeadsGs_(data, new Date()));
}

// 2026-11-02 (user request): a lead moved to another RM keeps the SAME lead_id, and the old RM's row stays in the sheet but
// stops updating - it kept showing up in the emails. When one lead_id has rows under two or more RMs, only the rows of the RM
// it was assigned to LAST (latest lead_assigned_at) are kept. A lead_id under one RM, or whose latest assignment cannot be told
// apart (a tie or an undatable row), is left exactly as it is. Pure apart from the log line.
// 2026-11-03 NARROWED (user: a lead under several RMs is mostly being WORKED by all of them, not handed over - the first version
// dropped 3,074 rows on its first run): an older copy is dropped ONLY when its RM is marked inactive on the sheet (rm_is_active
// false/0/no) and a later copy under an active RM exists. Every copy held by an active RM is kept.
function dropTransferredLeadRowsGs_(rows, colIndex) {
  if (colIndex.lead_id === undefined || colIndex.RM === undefined) return rows;
  const byId = {};
  rows.forEach(function (row, i) {
    const id = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (id) (byId[id] = byId[id] || []).push(i);
  });
  const drop = {};
  let dropped = 0;
  Object.keys(byId).forEach(function (id) {
    const idx = byId[id];
    if (idx.length < 2) return;
    const rmOf = function (i) { return String(getVal_(rows[i], colIndex, 'RM') || '').trim().toLowerCase(); };
    if (new Set(idx.map(rmOf)).size < 2) return;
    const at = function (i) { const d = parseSlaDateGs_(getVal_(rows[i], colIndex, 'lead_assigned_at')); return d ? d.getTime() : NaN; };
    if (idx.some(function (i) { return isNaN(at(i)); })) return;
    const latest = Math.max.apply(null, idx.map(at));
    const latestRms = new Set(idx.filter(function (i) { return at(i) === latest; }).map(rmOf));
    if (latestRms.size !== 1) return; // two RMs share the latest time: cannot tell who holds it now
    const inactive = function (i) { return ['false', 'no', 'inactive', '0', 'n'].indexOf(String(getVal_(rows[i], colIndex, 'rm_is_active')).trim().toLowerCase()) !== -1; };
    if (idx.filter(function (i) { return latestRms.has(rmOf(i)); }).some(inactive)) return; // the latest holder is inactive too: keep all
    idx.forEach(function (i) { if (!latestRms.has(rmOf(i)) && inactive(i)) { drop[i] = true; dropped++; } });
  });
  if (dropped) Logger.log(dropped + ' leads-tab row(s) left out: an inactive RM copy of a lead now held by an active RM.');
  return dropped ? rows.filter(function (r, i) { return !drop[i]; }) : rows;
}

// ============ CH-LEVEL REPORT GROUPING (shared) ============
// Extracted from OvernightEmailer.gs's notifyChLevelLeadsGs_ and
// AllIssuesEmailer.gs's notifyChLevelIssuesGs_ — both built the exact
// same three groupings inline, byte-for-byte identical, before diverging
// into their own subject/KPI/section wording (2026-09 modularity
// refactor; pure code motion — the two callers' own logic is unchanged,
// they just call these instead of repeating them).

// Groups a resolveRecipientBucketsForRms_ chLevelRms list by the CH each
// entry routes to — {chName: {chEmail, chRole, rmNames: [...]}}.
function groupChLevelRmsByCh_(chLevelRms) {
  const byCh = {};
  chLevelRms.forEach(function (r) {
    if (!byCh[r.chName]) byCh[r.chName] = { chEmail: r.chEmail, chRole: r.chRole, rmNames: [] };
    byCh[r.chName].rmNames.push(r.rmName);
  });
  return byCh;
}

// Splits one CH-level entry's rmNames into the CH's own self-held leads
// (rmName === chName, case-insensitive) vs. names that genuinely report
// up to the CH — two different situations each caller explains with its
// own note/action wording (a self-held lead has nobody below to route
// through; a reporting-up name is missing a TL/TM/RH in RM_Hierarchy).
function splitSelfAndReportingRmNames_(chName, rmNames) {
  const selfRmNames = rmNames.filter(function (n) { return n.toLowerCase() === chName.toLowerCase(); });
  const reportingRmNames = rmNames.filter(function (n) { return n.toLowerCase() !== chName.toLowerCase(); });
  return { selfRmNames: selfRmNames, reportingRmNames: reportingRmNames };
}

// Groups one CH-level entry's leads by whoever actually holds each one
// (the real RM name, looked up in rmToLeads — the CH's own name for a
// self-held case, per splitSelfAndReportingRmNames_ above), drops any RM
// with zero leads, and flattens into one list sorted by RM name — same
// "who currently holds this" grouping a normal per-RM email already uses.
function groupLeadsByRmAndFlatten_(rmNames, rmToLeads) {
  const byRM = {};
  rmNames.forEach(function (rmName) {
    const leads = (rmToLeads && rmToLeads[rmName]) || [];
    if (leads.length) byRM[rmName] = leads;
  });
  const rmKeys = Object.keys(byRM).sort();
  const allLeads = [];
  rmKeys.forEach(function (rm) { allLeads.push.apply(allLeads, byRM[rm]); });
  return { byRM: byRM, rmKeys: rmKeys, allLeads: allLeads };
}

// Apps Script port of the dashboard's renderReportEmailHTML (js/reports.js)
// — same eyebrow/KPI-card/section visual shell, hand-built here since
// Apps Script is a separate runtime with no access to that browser-side
// function. Shared across every email this project sends: OvernightEmailer.gs's
// morning email, 1pm follow-up reply, and CH-level report; AllIssuesEmailer.gs's
// own per-bucket and CH-level reports; and notifyLeadSendFailuresGs_ above.
// Narrower than the original: no `highlights` param (nothing here uses
// one) and the eyebrow/signature are fixed rather than parameterized,
// since every caller wants the same ones.
function renderOvernightReportEmailHTML_(opts) {
  const FONT = 'font-family:Arial,Helvetica,sans-serif;';
  const kpiCells = opts.kpis.map(function (k) {
    return '<td style="padding:4px;"><div style="background:' + k.bg + '; border-radius:8px; padding:14px 10px; text-align:center;">' +
      '<div style="' + FONT + ' font-size:24px; font-weight:700; color:' + k.fg + '; line-height:1;">' + esc_(String(k.value)) + '</div>' +
      '<div style="' + FONT + ' font-size:10.5px; color:#6b7280; margin-top:5px;">' + esc_(k.label) + '</div>' +
      '</div></td>';
  }).join('');

  const actionBox = opts.action
    ? '<div style="margin-top:12px; border-left:4px solid #10b981; background:#ecfdf5; border-radius:0 8px 8px 0; padding:10px 14px;">' +
      '<div style="' + FONT + ' font-size:10px; text-transform:uppercase; letter-spacing:.04em; font-weight:700; color:#059669;">Recommended Action</div>' +
      '<div style="' + FONT + ' font-size:12.5px; color:#065f46; margin-top:3px;">' + esc_(opts.action) + '</div></div>'
    : '';

  // sec.accent lets a section stand out from the default indigo (e.g. red
  // for "still unresolved", green for "resolved") — same mechanism as the
  // dashboard's own renderReportEmailHTML (js/reports.js) uses for its
  // Stalled Leads section.
  const sectionsHtml = opts.sections.map(function (sec) {
    const accentFg = (sec.accent && sec.accent.fg) || '#4338ca';
    const accentHeaderBg = (sec.accent && sec.accent.headerBg) || '#eef2ff';
    const accentBg = (sec.accent && sec.accent.bg) || '#f5f5ff';
    const headerRow = '<tr style="background:' + accentHeaderBg + ';">' + sec.columns.map(function (c) {
      return '<td style="padding:7px 10px; color:' + accentFg + '; font-size:10px; text-transform:uppercase; letter-spacing:.04em; font-weight:700; ' + FONT + '">' + esc_(c) + '</td>';
    }).join('') + '</tr>';
    const bodyRows = sec.rows.map(function (row, i) {
      // sec.rowBg (optional, one colour or '' per row) highlights single rows; used only by the RM pilot.
      const rowBg = sec.rowBg && sec.rowBg[i] ? 'background:' + sec.rowBg[i] + ';' : '';
      return '<tr style="' + (i > 0 ? 'border-top:1px solid #f0f0f0;' : '') + rowBg + '">' +
        // esc_ already maps null/undefined to '' — String(cell) first turned a missing cell into the literal text "undefined".
        row.map(function (cell, ci) {
          const html = sec.columns && sec.columns[ci] === 'Suggested Follow-up' ? followupCellHtmlGs_(cell) : esc_(cell);
          return '<td style="padding:6px 10px; color:#374151; ' + FONT + '">' + html + '</td>';
        }).join('') +
        '</tr>';
    }).join('');
    const regionBandHtml = sec.regionBand
      ? '<div style="margin-top:22px; background:#1f2937; color:#ffffff; border-radius:6px; padding:8px 14px; font-size:12px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; ' + FONT + '">' + esc_(sec.regionBand) + '</div>'
      : '';
    return regionBandHtml + '<div style="margin-top:' + (sec.regionBand ? '8' : '16') + 'px; border-left:4px solid ' + accentFg + '; background:' + accentBg + '; border-radius:0 8px 8px 0; padding:12px 16px;">' +
      '<div style="' + FONT + ' font-weight:700; font-size:14px; color:#1f2937;">' + esc_(sec.heading) + '</div>' +
      (sec.subheading ? '<div style="' + FONT + ' font-size:11.5px; color:#6b7280; margin-bottom:8px;">' + esc_(sec.subheading) + '</div>' : '') +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff; border-radius:6px; border:1px solid #e5e7eb; font-size:12px; border-collapse:collapse; margin-top:6px;">' +
      headerRow + bodyRows + '</table></div>';
  }).join('');

  return '<div style="' + FONT + ' max-width:640px; margin:0 auto; background:#ffffff; color:#1f2937;">' +
    '<div style="background:#4338ca; padding:22px 26px;">' +
    '<div style="color:#c7d2fe; font-size:11px; letter-spacing:1.4px; text-transform:uppercase; font-weight:700; margin-bottom:6px; ' + FONT + '">Lead Funnel · SLA Monitor</div>' +
    '<div style="color:#ffffff; font-size:21px; font-weight:700; margin-bottom:4px; ' + FONT + '">' + esc_(opts.title) + '</div>' +
    '<div style="color:#ffffff; font-size:13px; font-weight:600; margin-bottom:2px; ' + FONT + '">' + esc_(opts.regionLabel || ('Region: ' + opts.region)) + '</div>' +
    '<div style="color:#e0e7ff; font-size:12.5px; ' + FONT + '">' + esc_(opts.subtitle) + '</div>' +
    '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;"><tr>' + kpiCells + '</tr></table>' +
    actionBox + sectionsHtml +
    (opts.footerNote ? '<div style="margin-top:18px; font-size:11px; color:#9ca3af; ' + FONT + '">' + esc_(opts.footerNote) + '</div>' : '') +
    '<div style="margin-top:16px; font-size:13px; color:#374151; white-space:pre-line; ' + FONT + '">Regards,\nHomesfy Lead Ops</div>' +
    '</div>';
}
