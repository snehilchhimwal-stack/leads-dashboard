/**
 * Wasted leads — the four wasted-lead checks agreed with the owner on 2026-12-22 (Presales Team/WASTED_LEADS_PLAN.md §4),
 * built from the leads tab (leads import v8) into a `Wasted_Leads` tab, every hour.
 *
 * Checks (digital sources, open leads, one row per lead: is_primary_row = Yes):
 *   1a Unassigned CRM lead (row_scope 'Unassigned')            1b Meta form lead never processed (row_scope 'Meta pool')
 *   2  Not Updated for more than 30 min since creation — wait split: creation -> first assignment = TL (A1), after = RM
 *   3a Suspect, newest transcribed call says visit intent AND opportunity intent = Yes
 *   3b Suspect, created more than 72 h ago, nothing logged (comment / status / stage change) for 48 h
 *   4a Opportunity for more than 3 days with no visit status ever — split: a visit mentioned in a comment or call goes on
 *      the separate "4n Visit not logged" list (not wasted, the RM must log the status)
 *   4b Newest visit status is an "Arranged" one and its planned day has ended (flagged from the next morning)
 *
 * Comparison with MySQL (owner, 2026-12-22: "keep history when it was not same as metabase"): the optional Coefficient
 * import `sql/wasted_leads_check_counts_v1.sql` writes the same counts, computed straight from the CRM database, into the
 * `Wasted_Leads_MySQL` tab. Each run compares them; every check whose counts differ gets a row in `Wasted_Leads_History`
 * (both counts, both times). The tab works without that import - the comparison column then says so.
 *
 * Nothing here sends email: the checks go into the 10:00 / 13:00 / 17:00 emails later (reminded weekly by the Ops Checklist
 * email). Output holds ids, region, project, RM / TL names, stage and dates - never customer name, phone or comment text.
 *
 * SETUP: run setupWastedLeadsTrigger once (hourly). Run buildWastedLeadsNow for an immediate rebuild.
 */
const WASTED_LEADS_SHEET_GS_ = 'Wasted_Leads';
const WASTED_LEADS_HISTORY_SHEET_GS_ = 'Wasted_Leads_History';
const WASTED_LEADS_MYSQL_SHEET_GS_ = 'Wasted_Leads_MySQL';
const WASTED_LEADS_HISTORY_COLUMNS_GS_ = ['run_at', 'check', 'check_name', 'sheet_count', 'mysql_count', 'difference', 'mysql_counted_at', 'note'];
const WASTED_NU_MINUTES_GS_ = 30;
const WASTED_SUSPECT_AGE_HOURS_GS_ = 72;
const WASTED_SUSPECT_SILENT_HOURS_GS_ = 48;
const WASTED_OPP_DAYS_GS_ = 3;

// key, name, and whether the MySQL count includes it under another key ('4n' is counted inside MySQL's 4a: SQL can't read
// visit phrases, so the comparison is 4a + 4n against MySQL 4a).
const WASTED_CHECKS_GS_ = [
  { key: '1a', name: 'Unassigned CRM lead' },
  { key: '1b', name: 'Meta form lead not processed' },
  { key: '2', name: 'Not Updated > 30 min' },
  { key: '3a', name: 'Suspect - visit + opp intent heard' },
  { key: '3b', name: 'Suspect going cold (72 h old, 48 h silent)' },
  { key: '4a', name: 'Opportunity > 3 days, no visit' },
  { key: '4n', name: 'Visit in comment / call, not logged' },
  { key: '4b', name: 'Visit day passed, not marked Done' },
];
const WASTED_COMPARE_KEYS_GS_ = ['1a', '1b', '2', '3a', '3b', '4a', '4b'];

// A visit / HPOP / VC planned or done, in free text (a comment entry or a call transcript). Done-type wording reuses the RM
// pilot's reader (RmDailyPilot.gs rmPilotActivityOfTextGs_); planned-type needs a visit word near a planning word. Pure.
function wastedVisitMentionGs_(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return false;
  if (rmPilotActivityOfTextGs_(t)) return true;
  return /\b(site\s*visit|visit|revisit|hpop|vc|video\s*call)\b[^.|]{0,40}\b(plann?ed|arrang\w*|schedul\w*|fix(ed)?|confirm\w*|book\w*|align\w*)\b/.test(t) ||
    /\b(plann?ed|arrang\w*|schedul\w*|fix(ed)?|confirm\w*|book\w*|align\w*)\b[^.|]{0,40}\b(site\s*visit|visit|revisit|hpop|vc|video\s*call)\b/.test(t);
}

// Header name (lower case) -> column index, from the leads tab's row 2. Exact names: these are v8 columns no shared alias
// lists. Pure.
function wastedHeaderIndexGs_(headerRow) {
  const h = {};
  (headerRow || []).forEach(function (label, i) {
    const k = String(label || '').trim().toLowerCase();
    if (k && h[k] === undefined) h[k] = i;
  });
  return h;
}

function wastedCellGs_(row, h, key) {
  const i = h[key];
  if (i === undefined) return '';
  return row[i] == null ? '' : row[i];
}
function wastedTextGs_(row, h, key) { return String(wastedCellGs_(row, h, key)).trim(); }
function wastedHoursGs_(from, now) { return from ? (now.getTime() - from.getTime()) / 36e5 : null; }
function wastedHoursTextGs_(hours) {
  if (hours === null || hours === undefined) return '';
  return hours >= 48 ? (hours / 24).toFixed(1) + ' d' : hours.toFixed(1) + ' h';
}

// The wasted leads in the leads tab's rows, at `now`. Returns { items: [{ check, region, id, project, rm, tl, stage,
// createdAt, waitHours, accountable, detail }], skipped } . Pure.
function wastedLeadsFindGs_(rows, h, now) {
  const items = [];
  const seen = {};
  const hasPrimary = h.is_primary_row !== undefined;
  const hasDigital = h.is_digital !== undefined;
  (rows || []).forEach(function (row) {
    const scope = wastedTextGs_(row, h, 'row_scope').toLowerCase();
    const leadId = wastedTextGs_(row, h, 'lead_id');
    if (hasPrimary) {
      if (wastedTextGs_(row, h, 'is_primary_row').toLowerCase() !== 'yes') return;
    } else {
      if (!leadId || seen[leadId]) return;
      seen[leadId] = true;
    }
    if (hasDigital && wastedTextGs_(row, h, 'is_digital').toLowerCase() !== 'yes') return;

    const stage = wastedTextGs_(row, h, 'current_stage');
    const createdAt = parseSlaDateGs_(wastedCellGs_(row, h, 'lead_created_at'));
    const base = {
      region: wastedTextGs_(row, h, 'region') || 'Unassigned',
      id: leadId || ('pool ' + wastedTextGs_(row, h, 'pool_id')),
      project: wastedTextGs_(row, h, 'project'),
      rm: wastedTextGs_(row, h, 'rm'),
      tl: wastedTextGs_(row, h, 'tl'),
      stage: stage,
      createdAt: createdAt,
    };
    const add = function (check, waitHours, accountable, detail) {
      items.push(Object.assign({}, base, { check: check, waitHours: waitHours, accountable: accountable, detail: detail }));
    };

    if (scope === 'meta pool') {
      add('1b', wastedHoursGs_(createdAt, now), 'Fallback owner (region CH later)', wastedTextGs_(row, h, 'pool_status'));
      return;
    }
    const closed = isClosedStage_(stage) || !!wastedTextGs_(row, h, 'lead_closing_reason') || !!wastedTextGs_(row, h, 'closing_reason');
    if (closed) return;
    if (scope === 'unassigned') add('1a', wastedHoursGs_(createdAt, now), 'TL (A1) of the region', 'No owner');

    const st = stage.toLowerCase();
    const firstAt = parseSlaDateGs_(wastedCellGs_(row, h, 'first_assigned_at'));
    if (st === 'not updated' && createdAt && wastedHoursGs_(createdAt, now) * 60 > WASTED_NU_MINUTES_GS_) {
      const tlHours = ((firstAt || now).getTime() - createdAt.getTime()) / 36e5; // creation -> first assignment (or now)
      const rmHours = firstAt ? wastedHoursGs_(firstAt, now) : null;
      add('2', wastedHoursGs_(createdAt, now), firstAt ? 'RM (TL for the time before assignment)' : 'TL (A1) - not assigned yet',
        'Before assignment ' + wastedHoursTextGs_(Math.max(0, tlHours)) + (rmHours === null ? '' : '; with RM ' + wastedHoursTextGs_(Math.max(0, rmHours))));
    }
    if (st === 'suspect') {
      if (wastedTextGs_(row, h, 'last_visit_intent').toLowerCase() === 'yes' && wastedTextGs_(row, h, 'last_opp_intent').toLowerCase() === 'yes') {
        add('3a', wastedHoursGs_(createdAt, now), 'RM', 'Newest call: visit and opportunity intent');
      }
      const touches = [parseSlaDateGs_(wastedCellGs_(row, h, 'last_connect_time')), parseSlaDateGs_(wastedCellGs_(row, h, 'current_stage_at'))]
        .filter(function (d) { return !!d; });
      const lastTouch = touches.length ? new Date(Math.max.apply(null, touches.map(function (d) { return d.getTime(); }))) : null;
      const silent = lastTouch ? wastedHoursGs_(lastTouch, now) : null;
      if (createdAt && wastedHoursGs_(createdAt, now) > WASTED_SUSPECT_AGE_HOURS_GS_ && (silent === null || silent > WASTED_SUSPECT_SILENT_HOURS_GS_)) {
        add('3b', silent, 'RM', silent === null ? 'Nothing logged yet' : 'Nothing logged for ' + wastedHoursTextGs_(silent));
      }
    }
    const stageAt = parseSlaDateGs_(wastedCellGs_(row, h, 'current_stage_at'));
    if (st === 'opportunity' && stageAt && wastedHoursGs_(stageAt, now) > WASTED_OPP_DAYS_GS_ * 24 && !wastedTextGs_(row, h, 'last_visit_status')) {
      const inComment = [wastedCellGs_(row, h, 'internal_status_comments'), wastedCellGs_(row, h, 'stage_comments')].some(function (cell) {
        return String(cell || '').split(' | ').some(wastedVisitMentionGs_);
      });
      const inCall = !inComment && String(wastedCellGs_(row, h, 'call_transcripts') || '').split(' || ').some(wastedVisitMentionGs_);
      if (inComment || inCall) add('4n', wastedHoursGs_(stageAt, now), 'RM', 'Visit mentioned in a ' + (inComment ? 'comment' : 'call') + ' - log the visit status');
      else add('4a', wastedHoursGs_(stageAt, now), 'RM', 'Opportunity for ' + wastedHoursTextGs_(wastedHoursGs_(stageAt, now)) + ', no visit status');
    }
    const vStatus = wastedTextGs_(row, h, 'last_visit_status');
    const vDate = parseSlaDateGs_(wastedCellGs_(row, h, 'last_visit_date'));
    if (/arranged/i.test(vStatus) && vDate && istDayKeyGs_(vDate) < istDayKeyGs_(now)) {
      add('4b', wastedHoursGs_(vDate, now), 'RM', vStatus + ' for ' + istDayKeyGs_(vDate) + ', not marked Done');
    }
  });
  return { items: items };
}

// { key: count } over items. Pure.
function wastedCountsGs_(items) {
  const counts = {};
  WASTED_CHECKS_GS_.forEach(function (c) { counts[c.key] = 0; });
  items.forEach(function (it) { counts[it.check] = (counts[it.check] || 0) + 1; });
  return counts;
}

// The MySQL counts tab (Coefficient import of sql/wasted_leads_check_counts_v1.sql): header on row 1 or 2 with columns
// check, leads, counted_at. Returns { counts: { key: n }, countedAt } or null when the tab is missing or empty.
function readWastedMysqlCountsGs_(ss) {
  const sheet = ss.getSheetByName(WASTED_LEADS_MYSQL_SHEET_GS_);
  if (!sheet || sheet.getLastRow() < 2) return null;
  const values = withRetry_(function () { return sheet.getRange(1, 1, sheet.getLastRow(), Math.max(3, sheet.getLastColumn())).getValues(); }, 'readWastedMysqlCountsGs_');
  let hr = -1;
  for (let i = 0; i < Math.min(3, values.length); i++) {
    if (values[i].some(function (v) { return String(v).trim().toLowerCase() === 'check'; })) { hr = i; break; }
  }
  if (hr === -1) return null;
  const h = wastedHeaderIndexGs_(values[hr]);
  if (h.check === undefined || h.leads === undefined) return null;
  const counts = {};
  let countedAt = null;
  values.slice(hr + 1).forEach(function (r) {
    const k = String(r[h.check] == null ? '' : r[h.check]).trim();
    if (!k) return;
    counts[k] = Number(r[h.leads]) || 0;
    const at = h.counted_at === undefined ? null : parseSlaDateGs_(r[h.counted_at]);
    if (at && (!countedAt || at > countedAt)) countedAt = at;
  });
  return Object.keys(counts).length ? { counts: counts, countedAt: countedAt } : null;
}

// Sheet count per comparison key (4a includes 4n - see WASTED_CHECKS_GS_). Pure.
function wastedCompareCountGs_(counts, key) {
  return key === '4a' ? (counts['4a'] || 0) + (counts['4n'] || 0) : (counts[key] || 0);
}

// History rows for the checks whose sheet and MySQL counts differ. Pure.
function wastedMismatchRowsGs_(counts, mysql, now) {
  if (!mysql) return [];
  const out = [];
  WASTED_COMPARE_KEYS_GS_.forEach(function (key) {
    if (mysql.counts[key] === undefined) return;
    const sheetN = wastedCompareCountGs_(counts, key);
    const sqlN = mysql.counts[key];
    if (sheetN === sqlN) return;
    const name = WASTED_CHECKS_GS_.filter(function (c) { return c.key === key; })[0].name;
    const gapMin = mysql.countedAt ? Math.round((now.getTime() - mysql.countedAt.getTime()) / 60000) : null;
    out.push([istFormatGs_(now, 'yyyy-MM-dd HH:mm'), key, name + (key === '4a' ? ' (incl. visit not logged)' : ''), sheetN, sqlN, sheetN - sqlN,
      mysql.countedAt ? istFormatGs_(mysql.countedAt, 'yyyy-MM-dd HH:mm') : '',
      gapMin === null ? 'MySQL count has no time' : 'MySQL counted ' + gapMin + ' min before this run; the leads import may be older']);
  });
  return out;
}

// The whole Wasted_Leads tab as one block of rows (summary, region x check, RM x check, the list). Pure.
function wastedLeadsTabRowsGs_(found, mysql, now) {
  const items = found.items;
  const counts = wastedCountsGs_(items);
  const keys = WASTED_CHECKS_GS_.map(function (c) { return c.key; });
  const out = [];
  out.push(['Wasted leads - built ' + istFormatGs_(now, 'yyyy-MM-dd HH:mm') + ' IST from the leads tab (digital, open, one row per lead). Definitions: WASTED_LEADS_PLAN.md section 4.']);
  out.push(['']);
  out.push(['Check', 'Name', 'Leads', 'MySQL count', 'Difference']);
  WASTED_CHECKS_GS_.forEach(function (c) {
    const cmp = WASTED_COMPARE_KEYS_GS_.indexOf(c.key) !== -1;
    const sqlN = mysql && cmp && mysql.counts[c.key] !== undefined ? mysql.counts[c.key] : '';
    out.push([c.key, c.name, counts[c.key], c.key === '4n' ? '(in 4a)' : (sqlN === '' ? (mysql ? 'n/a' : 'no MySQL import yet') : sqlN),
      sqlN === '' ? '' : wastedCompareCountGs_(counts, c.key) - sqlN]);
  });
  out.push(['']);

  const table = function (title, field) {
    const by = {};
    items.forEach(function (it) {
      const k = it[field] || '(none)';
      by[k] = by[k] || { total: 0 };
      by[k][it.check] = (by[k][it.check] || 0) + 1;
      by[k].total++;
    });
    out.push([title].concat(keys).concat(['Total']));
    Object.keys(by).sort(function (a, b) { return by[b].total - by[a].total || (a < b ? -1 : 1); }).forEach(function (k) {
      out.push([k].concat(keys.map(function (c) { return by[k][c] || 0; })).concat([by[k].total]));
    });
    out.push(['']);
  };
  table('Region', 'region');
  table('RM', 'rm');

  out.push(['Check', 'Region', 'Lead / pool id', 'Project', 'RM', 'TL', 'Stage', 'Created', 'Waiting', 'Accountable', 'Detail']);
  const order = {};
  keys.forEach(function (k, i) { order[k] = i; });
  items.slice().sort(function (a, b) {
    return order[a.check] - order[b.check] || (a.region < b.region ? -1 : a.region > b.region ? 1 : 0) || ((b.waitHours || 0) - (a.waitHours || 0));
  }).forEach(function (it) {
    out.push([it.check, it.region, it.id, it.project, it.rm, it.tl, it.stage, it.createdAt ? istFormatGs_(it.createdAt, 'yyyy-MM-dd HH:mm') : '',
      wastedHoursTextGs_(it.waitHours), it.accountable, it.detail]);
  });
  const width = out.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
  return out.map(function (r) { while (r.length < width) r.push(''); return r; });
}

// The real run: read the leads tab (every row scope), rebuild Wasted_Leads, append mismatches to Wasted_Leads_History.
// Returns { counts, mismatches }.
function buildWastedLeads_(ss, now) {
  const src = ss.getSheetByName(resolveTabName_(ss));
  if (!src) throw new Error('buildWastedLeads_: leads tab "' + resolveTabName_(ss) + '" not found.');
  const lastRow = src.getLastRow(), lastCol = src.getLastColumn();
  const values = lastRow >= 3 ? withRetry_(function () { return src.getRange(2, 1, lastRow - 1, lastCol).getValues(); }, 'buildWastedLeads_: read leads') : [[]];
  const h = wastedHeaderIndexGs_(values[0]);
  const found = wastedLeadsFindGs_(values.slice(1), h, now);
  const mysql = readWastedMysqlCountsGs_(ss);
  const rows = wastedLeadsTabRowsGs_(found, mysql, now);

  const tab = ss.getSheetByName(WASTED_LEADS_SHEET_GS_) || ss.insertSheet(WASTED_LEADS_SHEET_GS_);
  const oldRows = tab.getLastRow(), oldCols = tab.getLastColumn();
  if (oldRows && oldCols) tab.getRange(1, 1, oldRows, oldCols).clearContent();
  withRetry_(function () { tab.getRange(1, 1, rows.length, rows[0].length).setValues(rows); }, 'buildWastedLeads_: write Wasted_Leads');

  const counts = wastedCountsGs_(found.items);
  const mismatches = wastedMismatchRowsGs_(counts, mysql, now);
  if (mismatches.length) {
    let hist = ss.getSheetByName(WASTED_LEADS_HISTORY_SHEET_GS_);
    if (!hist) {
      hist = ss.insertSheet(WASTED_LEADS_HISTORY_SHEET_GS_);
      hist.getRange(1, 1, 1, WASTED_LEADS_HISTORY_COLUMNS_GS_.length).setValues([WASTED_LEADS_HISTORY_COLUMNS_GS_]);
    }
    const start = Math.max(hist.getLastRow(), 1) + 1;
    withRetry_(function () { hist.getRange(start, 1, mismatches.length, mismatches[0].length).setValues(mismatches); }, 'buildWastedLeads_: append history');
  }
  Logger.log('Wasted_Leads rebuilt: ' + found.items.length + ' row(s); ' + (mysql ? mismatches.length + ' check(s) differ from MySQL.' : 'no MySQL counts tab yet.'));
  return { counts: counts, mismatches: mismatches };
}

function buildWastedLeadsNow() { return buildWastedLeads_(SpreadsheetApp.getActiveSpreadsheet(), new Date()); }

// One-time setup: rebuild every hour. Safe to re-run (removes its own earlier trigger first).
function setupWastedLeadsTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'buildWastedLeadsNow') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('buildWastedLeadsNow').timeBased().everyHours(1).create();
  Logger.log('Wasted_Leads trigger installed - rebuilds every hour.');
}
