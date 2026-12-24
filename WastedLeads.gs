/**
 * Stale leads (named "wasted leads" until 2026-12-22) — the four stale-lead checks agreed with the owner on 2026-12-22 (Presales Team/WASTED_LEADS_PLAN.md §4),
 * built from the leads tab (leads import v8) into a `Stale_Leads` tab, every hour.
 *
 * Checks (digital sources, open leads, one row per lead: is_primary_row = Yes). Rules redefined with the owner on 2026-12-23 so that
 * only leads really missed are listed (needs the columns of leads import v10 for 3a / 4a / 4b; docs/changes/2026-12-23-stale-checks-redefined.md):
 *   All A lead with no owner that an RM once held (first_assigned_at set) is left out: that RM closed it
 *   1a  Unassigned CRM lead nobody was ever given       1b Meta form lead never processed, repeats within 2 minutes left out
 *   2   Not Updated for more than 30 min since creation and never called by anyone; clones left out
 *   3a  Suspect, ANY call of the last 7 days with visit AND opportunity intent
 *   3b  Suspect over 72 h old that the current RM has worked on, nothing logged for 48 h, follow-up date passed
 *   4a  Opportunity for more than 7 days (3 before 2026-12-24) with no visit status, in one of WASTED_GROUPS_GS_'s four groups
 *   4n  Opportunity for more than 3 days, but a note says the visit was done, or fixed for a day that has passed: the RM must log the status
 *   4b  Visit arranged for a day that has passed: no update for 48 h with the follow-up overdue, or a new day agreed
 *       ("Re-arrange needed"), or the customer says no ("Close the lead")
 *   6   Opportunity whose customer has a visit / HPOP / video call DONE, on this lead or on another one, however long ago, and no visit arranged:
 *       push for a revisit (owner, 2026-12-24: "all visits must be pushed for revisit"). A revisit already done is left out. A customer
 *       with a visit on another lead is in 6, not in 4a / 4n
 *   5   Lead passed to a new RM who has not called it within 30 working minutes (10:30 - 19:00, every day; owner, 2026-12-24). Only leads
 *       passed from WASTED_PASSED_FROM_GS_ on; a lead already in check 2 or in 4a "not started" is not listed twice
 * The CRM keeps EDITING the log entry that holds a visit status, so "last activity" is last_log_updated_at (v9), not its created time.
 *
 * Comparison with MySQL (owner, 2026-12-22: "keep history when it was not same as metabase"): the optional Coefficient
 * import `sql/wasted_leads_check_counts_v1.sql` writes the same counts, computed straight from the CRM database, into the
 * `Stale_Leads_MySQL` tab. Each run compares them; every check whose counts differ gets a row in `Stale_Leads_History`
 * (both counts, both times). The tab works without that import - the comparison column then says so.
 * In use (owner, 2026-12-22): NO such import; a daily 12:00 Claude scheduled task (wasted-leads-mysql-check) runs the same
 * SQL in Metabase and logs the comparison in Presales Team/WASTED_LEADS_HISTORY.md, so the column reads "compared daily at 12:00".
 *
 * Email (since 2026-12-22): ONE email to the owner (Snehil) at 10:00 / 13:00 / 17:00 with all regions - see the email section at
 * the end; region CHs later (reminded weekly by the Ops Checklist email). The Meta forms email to Anirban is the last section. Output holds ids, region, project, RM / TL names, stage and dates - never customer name, phone or comment text.
 *
 * SCHEDULE: rebuilt every hour by emailJobWatchdog (EmailInfra.gs, via wastedLeadsHourlyNow, which also sends the owner email -
 * see the email section at the end) - the project is at Google's 20-trigger limit, so it has no
 * trigger of its own (owner, 2026-12-22). Run buildWastedLeadsNow for an immediate rebuild.
 */
// Renamed 2026-12-22 (owner: "this should be Stale Leads"): the tab is Stale_Leads. The first build after the change renames the
// old Wasted_Leads tab in place (same gid, so links keep working). Code names (wasted*, WASTED_*) are unchanged on purpose.
const WASTED_LEADS_SHEET_GS_ = 'Stale_Leads';
const WASTED_LEADS_OLD_SHEET_GS_ = 'Wasted_Leads';
const WASTED_LEADS_HISTORY_SHEET_GS_ = 'Stale_Leads_History';
const WASTED_LEADS_MYSQL_SHEET_GS_ = 'leads_check_counts'; // leads import v10, part 5: once a day at 12:00 (owner, 2026-12-23)
const WASTED_NOON_PROPERTY_GS_ = 'STALE_LEADS_NOON_CHECK'; // the last comparison: { countedAt, comparedAt, sheet: { key: n }, counts: { key: n } }
const WASTED_NOON_MAX_GAP_MINUTES_GS_ = 90; // an older count is not compared: the leads have moved on
const WASTED_LEADS_HISTORY_COLUMNS_GS_ = ['run_at', 'check', 'check_name', 'sheet_count', 'mysql_count', 'difference', 'mysql_counted_at', 'note'];
const WASTED_NU_MINUTES_GS_ = 30;
const WASTED_SUSPECT_AGE_HOURS_GS_ = 72;
const WASTED_SILENT_HOURS_GS_ = 48;
const WASTED_FALLBACK_OWNER_GS_ = 'Fallback owner (Snehil)'; // owner, 2026-12-22: no region to give a lead to -> Snehil
const WASTED_OPP_DAYS_GS_ = 7;  // 4a (owner, 2026-12-24; 3 before)
const WASTED_NOTE_DAYS_GS_ = 3; // 4n
const WASTED_PASSED_MINUTES_GS_ = 30;
const WASTED_PASSED_FROM_GS_ = '2026-12-25T00:00:00+05:30'; // older passed leads are not listed (owner, 2026-12-24)
const WASTED_WORK_START_GS_ = 10.5 * 60; // 10:30 and 19:00 IST, in minutes of the day
const WASTED_WORK_END_GS_ = 19 * 60;

// What the RM is told for 4a / 4b, in the order they are shown. `sql: false` = decided from the wording of a note, which MySQL
// can't read: those leads are not part of the MySQL comparison (item.sql, wastedCompareCountGs_).
const WASTED_GROUPS_GS_ = {
  notStarted: { check: '4a', name: 'Current RM has not started' , sql: true },
  overdue: { check: '4a', name: 'Follow-up overdue, silent 48 h', sql: true },
  intent: { check: '4a', name: 'Visit intent on a call, none arranged', sql: true },
  saidNo: { check: '4a', name: 'Follow-up overdue, customer said no', sql: false },
  noTalk: { check: '4a', name: 'Follow-up overdue, no real conversation', sql: false },
  rearrange: { check: '4b', name: 'Re-arrange needed', sql: true },
  newDay: { check: '4b', name: 'Re-arrange needed: new day agreed', sql: false },
  close: { check: '4b', name: 'Close the lead: customer says no', sql: false },
  revisitLate: { check: '6', name: 'Push for a revisit, follow-up overdue', sql: false },
  revisitNext: { check: '6', name: 'Push for a revisit on the next follow-up', sql: false },
};

// key and name of each check, in the order shown.
const WASTED_CHECKS_GS_ = [
  { key: '1a', name: 'Unassigned CRM lead' },
  { key: '1b', name: 'Meta form lead not processed' },
  { key: '2', name: 'Not Updated > 30 min, never called' },
  { key: '3a', name: 'Suspect - visit + opp intent heard' },
  { key: '3b', name: 'Suspect going cold (48 h silent, follow-up overdue)' },
  { key: '4a', name: 'Opportunity > 7 days, no visit' },
  { key: '4n', name: 'Visit in RM note, not logged' },
  { key: '4b', name: 'Visit day passed, action needed' },
  { key: '5', name: 'Passed lead, new RM has not called in 30 min' },
  { key: '6', name: 'Visit done, push for a revisit' },
];
const WASTED_COMPARE_KEYS_GS_ = ['1a', '1b', '2', '3a', '3b', '4a', '4b'];

// ============================== Reading RM notes (owner decisions 2026-12-23) ==============================
// Phrase rules for 4a / 4n / 4b, tuned on the leads read by hand on 2026-12-23. They read notes only to pick a group: no note text
// is ever written to the tab or an email.
const WASTED_VISIT_RE_GS_ = '(?:site\\s*)?(?:re-?\\s?visit|visit|hpop|vc|video\\s*(?:call|presentation))';
const WASTED_WEEKDAYS_GS_ = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WASTED_MONTHS_GS_ = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// "Name: [Status] note - 2026-12-20 12:00 | ..." -> [{ status, text, at }] oldest first. Stage entries lose their "Stage / ". Pure.
function wastedEntriesGs_(cell) {
  const out = [];
  String(cell || '').split(' | ').forEach(function (entry) {
    const m = entry.match(/^\s*[^:]{1,80}:\s*([\s\S]*?)\s-\s(\d{4}-\d\d-\d\d \d\d:\d\d)\s*$/);
    if (!m) return;
    const st = m[1].match(/^\[([^\]]*)\]\s*/);
    out.push({ status: st ? st[1] : '', text: m[1].replace(/^\[[^\]]*\]\s*/, '').replace(/^[A-Z][A-Za-z ]{2,30} \/ /, '').trim(), at: parseSlaDateGs_(m[2]) });
  });
  return out.filter(function (e) { return !!e.at; }).sort(function (a, b) { return a.at - b.at; });
}

// { dow (0 = Sunday), d, mo (0-11), y } of a time, in IST. Pure.
function wastedIstPartsGs_(date) {
  const x = new Date(date.getTime() + IST_OFFSET_MS_);
  return { dow: x.getUTCDay(), d: x.getUTCDate(), mo: x.getUTCMonth(), y: x.getUTCFullYear() };
}
function wastedAddDaysGs_(date, days) { return new Date(date.getTime() + days * 864e5); }

// The LATEST day a note names ("Saturday or Sunday" -> Sunday), counted from `at` (when it was written), or null. Pure.
function wastedDayInTextGs_(text, at) {
  if (!at) return null;
  const t = String(text || '').toLowerCase();
  const days = [];
  const now = wastedIstPartsGs_(at), dow = now.dow;
  if (/\b(today|tonight)\b/.test(t)) days.push(at);
  if (/\bday after tom/.test(t)) days.push(wastedAddDaysGs_(at, 2));
  else if (/\b(tom+or+ow|tmrw|tmwr|tmrow)\b/.test(t)) days.push(wastedAddDaysGs_(at, 1));
  const wk = /\b(next\s+)?(sun|mon|tue|wed|thu|fri|sat)(?:day|s|sday|nesday|rs|rsday|urday|r)?\b/g;
  let m;
  while ((m = wk.exec(t))) days.push(wastedAddDaysGs_(at, (WASTED_WEEKDAYS_GS_.indexOf(m[2]) - dow + 7) % 7 + (m[1] ? 7 : 0)));
  const toSunday = (7 - dow) % 7;
  if (/\bnext\s+week\s*end/.test(t) || /\bnext\s+week\b/.test(t)) days.push(wastedAddDaysGs_(at, toSunday + 7));
  else if (/\bweek\s*ends?\b/.test(t)) days.push(wastedAddDaysGs_(at, toSunday));
  const dm = /\b(\d{1,2})(?:st|nd|rd|th)\b(?:\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))?/g;
  while ((m = dm.exec(t))) {
    const d = Number(m[1]);
    if (d < 1 || d > 31) continue;
    let y = now.y, mo = now.mo;
    const past = d < now.d;
    if (m[2]) { const named = WASTED_MONTHS_GS_.indexOf(m[2]); if (named < mo) y++; mo = named; } else if (past) { mo++; if (mo > 11) { mo = 0; y++; } }
    days.push(new Date(Date.UTC(y, mo, d, 6, 30))); // noon IST
  }
  if (!days.length) return null;
  return days.reduce(function (a, b) { return b > a ? b : a; });
}

// Does one note say a visit / HPOP / VC was DONE? "Cross call done, will visit" is not one. Pure.
function wastedVisitDoneGs_(text) {
  const t = String(text || '').toLowerCase();
  const m = t.match(new RegExp('\\b' + WASTED_VISIT_RE_GS_ + '\\s+(?:is\\s+|was\\s+|has\\s+been\\s+|already\\s+)?(?:done|completed|conducted)\\b')) ||
    t.match(new RegExp('\\b(?:has|have|had|already)\\s+(?:done|completed)\\s+(?:the\\s+|a\\s+|his\\s+|her\\s+)?' + WASTED_VISIT_RE_GS_ + '\\b'));
  if (!m) return false;
  return !/\b(try|trying|will|get|to|not|once|after|if|before|when|until|till)\b[^.]{0,25}$/.test(t.slice(0, m.index));
}

// The day one note FIXED a visit / HPOP / VC for, or null. "Will confirm the visit" fixes nothing. Pure.
function wastedVisitFixedDayGs_(text, at) {
  const V = WASTED_VISIT_RE_GS_;
  const fixed = [
    new RegExp('\\b' + V + '\\s+(?:is\\s+|was\\s+|has\\s+been\\s+|already\\s+)?(?:planned|arranged?|scheduled|fixed|booked|confirmed)\\b'),
    new RegExp('\\b(?:planned|arranged|scheduled|fixed|booked)\\s+(?:a\\s+|the\\s+|his\\s+|her\\s+)?' + V + '\\b'),
    /\b(?:confirmed|confirmation\s+that)\b.{0,40}\b(?:visit|coming)\b/,
    new RegExp('\\bplanned\\b.{0,30}\\bfor\\s+(?:a\\s+|the\\s+)?' + V + '\\b'),
    /\bvisit\b.{0,20}\b\d{1,2}(?:st|nd|rd|th)\b.{0,15}\b\d{1,2}(?::\d\d)?\s*[ap]m\b/,
  ];
  const vague = /\b(will|to|can|could|may|might|would|once|if)\s+(?:\w+\s+)?(?:planned|plan|schedule|arrange|confirm|fix|book)\b|\b(?:not|yet\s+to|didn'?t)\s+(?:yet\s+)?(?:confirm|plan|schedul|fix|decid)/;
  let day = null;
  String(text || '').toLowerCase().split(/\.(?!\d)|\n/).forEach(function (s) {
    if (vague.test(s) || !fixed.some(function (re) { return re.test(s); })) return;
    const d = wastedDayInTextGs_(s, at) || (/\b\d{1,2}(?::\d\d)?\s*[ap]m\b/.test(s) ? at : null);
    if (d && (!day || d > day)) day = d;
  });
  return day;
}

// 'Visit done' | 'Visit was fixed for <day>' | '' - what the RM's notes say about a visit that has no visit status. Pure.
function wastedUnloggedVisitGs_(row, h, now) {
  const entries = wastedEntriesGs_(wastedCellGs_(row, h, 'internal_status_comments')).concat(wastedEntriesGs_(wastedCellGs_(row, h, 'stage_comments')));
  if (entries.some(function (e) { return wastedVisitDoneGs_(e.text); })) return 'Visit noted as done';
  let day = null;
  entries.forEach(function (e) {
    const d = wastedVisitFixedDayGs_(e.text, e.at);
    if (d && (!day || d > day)) day = d;
  });
  return day && istDayKeyGs_(day) < istDayKeyGs_(now) ? 'Visit was fixed for ' + istDayKeyGs_(day) : '';
}

// Does the customer say no in this text (plan dropped, on hold, bought already, too far, not looking)? Pure.
function wastedSaysNoGs_(text) {
  const t = String(text || '').toLowerCase().replace(/’/g, "'");
  return /\bplan\s+(?:is\s+|has\s+been\s+|got\s+)?drop|\bdrop(?:ped)?\s+(?:the\s+|his\s+|her\s+|my\s+)?plan|\bnot\s+(?:looking|interested|required)\b|\bno\s+(?:current\s+)?plans?\b|\bplan\b.{0,40}\bon\s+hold\b|\btoo\s+far\b|\balready\s+(?:bought|purchased|booked)\b|\bexceeds?\s+(?:his\s+|her\s+|their\s+|the\s+)?budget\b|\bbudget\s+(?:is\s+)?(?:not\s+match|mismatch)/.test(t);
}

// The last REAL conversation: { kind: 'no' | 'none' | 'other' }. Reads the newest connected note that says something, else the AI
// summary of the newest call. Pure.
function wastedLastTalkGs_(row, h) {
  const empty = /^(?:wa|whats?\s?'?s?\s?app|text(?:ed)?|message|msg|sent|connected|voice\s?mail)\b[\w\s'.,-]{0,30}$|\bcall\s+(?:declined|cut|not\s+(?:received|picked))\b/i;
  const talks = wastedEntriesGs_(wastedCellGs_(row, h, 'internal_status_comments')).filter(function (e) {
    return /^(?:call connected|connected on whatsapp)$/i.test(e.status) && e.text.length > 12 && !empty.test(e.text);
  });
  if (talks.length) return { kind: wastedSaysNoGs_(talks[talks.length - 1].text) ? 'no' : 'other' };
  const summary = wastedTextGs_(row, h, 'last_call_summary');
  if (!summary || /no real conversation|voicemail/i.test(summary)) return { kind: 'none' };
  return { kind: /intent level\W+not interested/i.test(summary) ? 'no' : 'other' };
}

// 4b: does the visit entry's own note name a NEW day after the arranged one ("coming on Friday")? Pure.
function wastedNewVisitDayGs_(text, at, visitDate) {
  const t = String(text || '').toLowerCase();
  if (!/\b(?:come|coming|visit|postpone[d]?|reschedule[d]?|available|aaunga|aayega)\b/.test(t) || /\b(?:can'?t|cannot|won'?t|not)\s+(?:come|visit|coming)\b/.test(t)) return null;
  const d = wastedDayInTextGs_(t, at);
  return d && visitDate && istDayKeyGs_(d) > istDayKeyGs_(visitDate) ? d : null;
}

// When `minutes` of working time (10:30 - 19:00 IST, every day) after `at` are over: 18:50 + 30 min -> 10:50 the next day. Pure.
function wastedWorkingDueGs_(at, minutes) {
  const ist = at.getTime() + IST_OFFSET_MS_;
  let day = Math.floor(ist / 864e5) * 864e5;
  let start = Math.max((ist - day) / 6e4, WASTED_WORK_START_GS_);
  let left = minutes;
  while (start + left > WASTED_WORK_END_GS_) { // not over today: the rest runs from the next morning
    left -= Math.max(0, WASTED_WORK_END_GS_ - start);
    day += 864e5;
    start = WASTED_WORK_START_GS_;
  }
  return new Date(day + (start + left) * 6e4 - IST_OFFSET_MS_);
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
// createdAt, waitHours, accountable, detail, group, sql }], pool: every Meta pool row (for the Meta forms email) }. Pure.
function wastedLeadsFindGs_(rows, h, now, opts) {
  const passedFrom = new Date(opts && opts.passedFrom || WASTED_PASSED_FROM_GS_); // passedFrom: for previews and tests
  const noCalls = !!(opts && opts.noCalls); // the calls part of the import is missing: 'no real conversation' can't be told
  const items = [];
  const pool = [];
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
    // `sql` false: the MySQL count can't include this row (see WASTED_GROUPS_GS_).
    const add = function (check, waitHours, accountable, detail, group, sql) {
      items.push(Object.assign({}, base, { check: check, waitHours: waitHours, accountable: accountable, detail: detail, group: group || '',
        sql: sql === undefined ? !group || WASTED_GROUPS_GS_[group].sql : sql }));
    };

    if (scope === 'meta pool') {
      const form = Object.assign({}, base, wastedPoolFormGs_(row, h));
      pool.push(form);
      if (!form.repeat) add('1b', wastedHoursGs_(createdAt, now), WASTED_FALLBACK_OWNER_GS_, [form.status, form.reason].filter(Boolean).join(' - '));
      return;
    }
    const closed = isClosedStage_(stage) || !!wastedTextGs_(row, h, 'lead_closing_reason') || !!wastedTextGs_(row, h, 'closing_reason');
    if (closed) return;
    // Owner, 2026-12-22: a lead with no owner (row_scope Unassigned) is the region CH's, for every check it is in.
    const unowned = scope === 'unassigned';
    const chOf = base.region && base.region !== 'Unassigned' ? 'CH of ' + base.region : WASTED_FALLBACK_OWNER_GS_;
    const who = function (owned) { return unowned ? chOf : owned; };
    if (unowned && wastedTextGs_(row, h, 'first_assigned_at')) return; // owner, 2026-12-23: an RM had it once and closed it
    if (unowned) add('1a', wastedHoursGs_(createdAt, now), chOf, 'No owner');

    const st = stage.toLowerCase();
    const firstAt = parseSlaDateGs_(wastedCellGs_(row, h, 'first_assigned_at'));
    const neverCalled = !(Number(wastedCellGs_(row, h, 'call_attempts')) > 0);
    const clone = wastedTextGs_(row, h, 'group_source').toLowerCase() === 'clone';
    let listed = st === 'not updated' && neverCalled && !clone && !!createdAt && wastedHoursGs_(createdAt, now) * 60 > WASTED_NU_MINUTES_GS_;
    if (listed) {
      const tlHours = ((firstAt || now).getTime() - createdAt.getTime()) / 36e5; // creation -> first assignment (or now)
      const rmHours = firstAt ? wastedHoursGs_(firstAt, now) : null;
      add('2', wastedHoursGs_(createdAt, now), who(firstAt ? 'RM (TL for the time before assignment)' : 'TL (A1) - not assigned yet'),
        'Never called. Before assignment ' + wastedHoursTextGs_(Math.max(0, tlHours)) + (rmHours === null ? '' : '; with RM ' + wastedHoursTextGs_(Math.max(0, rmHours))));
    }
    // Activity of the CURRENT RM: a log at or after the lead reached them. The newest log's last edit counts (v9), see the header.
    const latest = function (keys) {
      const ds = keys.map(function (k) { return parseSlaDateGs_(wastedCellGs_(row, h, k)); }).filter(Boolean);
      return ds.length ? new Date(Math.max.apply(null, ds.map(function (d) { return d.getTime(); }))) : null;
    };
    const stageAt = parseSlaDateGs_(wastedCellGs_(row, h, 'current_stage_at'));
    const assignedAt = parseSlaDateGs_(wastedCellGs_(row, h, 'lead_assigned_at'));
    const logAt = latest(['last_connect_time', 'last_log_updated_at']);
    const touchAt = latest(['last_connect_time', 'last_log_updated_at', 'current_stage_at']);
    const started = !!logAt && (!assignedAt || logAt >= assignedAt);
    const silent = touchAt ? wastedHoursGs_(touchAt, now) : null;
    const isSilent = silent === null || silent > WASTED_SILENT_HOURS_GS_;
    const followAt = parseSlaDateGs_(wastedCellGs_(row, h, 'next_followup_at'));
    const overdue = !followAt || followAt < now; // no follow-up date at all is overdue too
    const followText = followAt ? 'follow-up was due ' + istDayKeyGs_(followAt) : 'no follow-up date set';
    const silentText = 'nothing logged for ' + wastedHoursTextGs_(silent);

    if (st === 'suspect') {
      const both = parseSlaDateGs_(wastedCellGs_(row, h, 'both_intents_call_7d'));
      if (both) add('3a', wastedHoursGs_(createdAt, now), who('RM'), 'Visit and opportunity intent on the call of ' + istDayKeyGs_(both));
      if (createdAt && wastedHoursGs_(createdAt, now) > WASTED_SUSPECT_AGE_HOURS_GS_ && started && isSilent && overdue) {
        add('3b', silent, who('RM'), silentText.charAt(0).toUpperCase() + silentText.slice(1) + ', ' + followText);
      }
    }

    const vStatus = wastedTextGs_(row, h, 'last_visit_status');
    if (st === 'opportunity' && stageAt && wastedHoursGs_(stageAt, now) > WASTED_NOTE_DAYS_GS_ * 24 && !vStatus && !wastedTextGs_(row, h, 'other_lead_visit_done_at')) {
      const intentAt = parseSlaDateGs_(wastedCellGs_(row, h, 'visit_intent_call_7d'));
      const since = 'Opportunity for ' + wastedHoursTextGs_(wastedHoursGs_(stageAt, now));
      let group = !started ? 'notStarted' : overdue && isSilent ? 'overdue' : intentAt ? 'intent' : '';
      const old = wastedHoursGs_(stageAt, now) > WASTED_OPP_DAYS_GS_ * 24;
      const countedBySql = !!group && old;
      const visit = wastedUnloggedVisitGs_(row, h, now);
      if (visit) {
        add('4n', wastedHoursGs_(stageAt, now), who('RM'), visit + ' - log the visit status', '', countedBySql);
      } else if (old) {
        if (!group && overdue) {
          const talk = wastedLastTalkGs_(row, h).kind;
          group = talk === 'no' ? 'saidNo' : talk === 'none' && !noCalls ? 'noTalk' : '';
        }
        const detail = {
          notStarted: 'nothing logged by the current RM since ' + (assignedAt ? istDayKeyGs_(assignedAt) : 'assignment'),
          overdue: silentText + ', ' + followText,
          intent: 'visit intent on the call of ' + (intentAt ? istDayKeyGs_(intentAt) : '') + ', no visit arranged',
          saidNo: followText + ', customer said no in the last conversation: close or update the stage',
          noTalk: followText + ', no real conversation on record',
        }[group];
        if (group) add('4a', wastedHoursGs_(stageAt, now), who('RM'), since + ', ' + detail, group);
        if (group === 'notStarted') listed = true;
      }
    }

    // No revisit arranged since the visit: the newest visit status is a Done one (not "Revisit Done"), or there is none and the visit was on another lead.
    const elsewhereAt = parseSlaDateGs_(wastedCellGs_(row, h, 'other_lead_visit_done_at'));
    const doneHere = /done/i.test(vStatus) && !/^revisit/i.test(vStatus);
    if (st === 'opportunity' && (doneHere || (!vStatus && elsewhereAt))) {
      const doneAt = doneHere ? parseSlaDateGs_(wastedCellGs_(row, h, 'last_visit_date')) : elsewhereAt;
      add('6', wastedHoursGs_(doneAt, now), who('RM'), (doneHere ? vStatus : 'Visited on another lead') + (doneAt ? ' on ' + istDayKeyGs_(doneAt) : '') + ', no revisit arranged: push for a revisit' +
        (overdue ? ' (' + followText + ')' : ''), overdue ? 'revisitLate' : 'revisitNext');
    }

    // Without the columns of 2026-12-24 (was_passed, rm_last_call_at) nothing is listed. A call up to 30 min before the pass counts: some RMs call, then claim.
    if (!unowned && !listed && assignedAt && assignedAt >= passedFrom && wastedTextGs_(row, h, 'was_passed').toLowerCase() === 'yes' &&
        ['not updated', 'suspect', 'opportunity'].indexOf(st) !== -1) {
      const callAt = parseSlaDateGs_(wastedCellGs_(row, h, 'rm_last_call_at'));
      const due = wastedWorkingDueGs_(assignedAt, WASTED_PASSED_MINUTES_GS_);
      if (now > due && !(callAt && callAt.getTime() >= assignedAt.getTime() - WASTED_PASSED_MINUTES_GS_ * 6e4)) {
        add('5', wastedHoursGs_(assignedAt, now), 'RM', 'Passed on ' + istFormatGs_(assignedAt, 'd MMM HH:mm') + ', call was due by ' + istFormatGs_(due, 'd MMM HH:mm') + ', no call by the new RM yet');
      }
    }

    const vDate = parseSlaDateGs_(wastedCellGs_(row, h, 'last_visit_date'));
    if (/arranged/i.test(vStatus) && vDate && istDayKeyGs_(vDate) < istDayKeyGs_(now)) {
      const note = wastedTextGs_(row, h, 'last_comment');
      const newDay = wastedNewVisitDayGs_(note, logAt, vDate);
      const group = overdue && logAt && wastedHoursGs_(logAt, now) > WASTED_SILENT_HOURS_GS_ ? 'rearrange' : wastedSaysNoGs_(note) ? 'close' : newDay ? 'newDay' : '';
      const was = vStatus + ' for ' + istDayKeyGs_(vDate);
      const detail = {
        rearrange: 'Re-arrange needed: ' + was + ', nothing updated for ' + wastedHoursTextGs_(wastedHoursGs_(logAt, now)),
        close: 'Close the lead or update its stage: customer says no. ' + was,
        newDay: 'Re-arrange needed: new day agreed' + (newDay ? ' (' + istDayKeyGs_(newDay) + ')' : '') + ', status still says ' + was,
      }[group];
      if (group) add('4b', wastedHoursGs_(vDate, now), who('RM'), detail, group);
    }
  });
  return { items: items, pool: pool };
}

// A lead id as text. The import tab can carry a date format on a column, and then Sheets hands the number over as a Date: turn it back. Pure.
function wastedLeadIdGs_(row, h, name) {
  const v = h[name] === undefined ? '' : row[h[name]];
  if (Object.prototype.toString.call(v) !== '[object Date]') return wastedTextGs_(row, h, name);
  return isNaN(v.getTime()) ? '' : String(Math.round((v.getTime() + 5.5 * 3600000) / 86400000) + 25569); // IST midnight -> Sheets day number
}

// One Meta pool row as a form: { createdAt etc. come from the caller }. `reason` = why it is probably stuck. Never holds customer data. Pure.
function wastedPoolFormGs_(row, h) {
  const yes = function (k) { return wastedTextGs_(row, h, k).toLowerCase() === 'yes'; };
  const source = wastedTextGs_(row, h, 'group_source');
  const campaignId = wastedTextGs_(row, h, 'pool_campaign_id');
  const reasons = [];
  if (/^(wa|an)$/i.test(source)) reasons.push(source.toLowerCase() + ' form');
  if (h.pool_campaign_id !== undefined && !campaignId) reasons.push('no campaign');
  if (yes('pool_phone_empty')) reasons.push('phone field empty');
  if (!reasons.length && yes('pool_later_processed')) reasons.push('missed: this form was not processed, later forms of its campaign were');
  return { poolId: wastedTextGs_(row, h, 'pool_id'), source: source, campaign: wastedTextGs_(row, h, 'pool_campaign'), campaignId: campaignId,
    status: wastedTextGs_(row, h, 'pool_status'), repeat: yes('pool_repeat_2min'), reason: reasons.join(', '),
    sameProjectLead: wastedLeadIdGs_(row, h, 'pool_same_project_lead'), otherProjectLead: wastedLeadIdGs_(row, h, 'pool_other_project_lead') };
}

// { key: count } over items. Pure.
function wastedCountsGs_(items) {
  const counts = {};
  WASTED_CHECKS_GS_.forEach(function (c) { counts[c.key] = 0; });
  items.forEach(function (it) { counts[it.check] = (counts[it.check] || 0) + 1; });
  return counts;
}

// The MySQL counts tab (Coefficient import of sql/coefficient_leads_import_v10_5_check_counts.sql): header on row 1 or 2 with columns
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

// Leads the MySQL count can be compared with: rows decided from a note's wording are left out, and a 4n lead counts under 4a when it
// is also in one of 4a's groups that MySQL can work out. Pure.
function wastedCompareCountGs_(items, key) {
  return items.filter(function (it) { return it.sql && (it.check === key || (key === '4a' && it.check === '4n')); }).length;
}

// The noon check. A count is compared ONCE, by the first build after it, and kept in a Script Property; later builds show that result
// instead of comparing an ageing count again. Returns { noon: the last comparison or null, fresh: true when it was made now }.
function wastedNoonCheckGs_(items, mysql, now) {
  const props = PropertiesService.getScriptProperties();
  let last = null;
  try { last = JSON.parse(props.getProperty(WASTED_NOON_PROPERTY_GS_) || 'null'); } catch (e) { last = null; }
  if (!mysql || !mysql.countedAt) return { noon: last, fresh: false };
  const gap = (now.getTime() - mysql.countedAt.getTime()) / 60000;
  if ((last && last.countedAt === mysql.countedAt.toISOString()) || gap < -5 || gap > WASTED_NOON_MAX_GAP_MINUTES_GS_) return { noon: last, fresh: false };
  const noon = { countedAt: mysql.countedAt.toISOString(), comparedAt: now.toISOString(), sheet: {}, counts: {} };
  WASTED_COMPARE_KEYS_GS_.forEach(function (key) {
    if (mysql.counts[key] === undefined) return;
    noon.sheet[key] = wastedCompareCountGs_(items, key);
    noon.counts[key] = mysql.counts[key];
  });
  props.setProperty(WASTED_NOON_PROPERTY_GS_, JSON.stringify(noon));
  return { noon: noon, fresh: true };
}

// The email section of the noon check: null when there is none for today. A difference of more than 10% (and more than 3 leads) is marked. Pure.
function wastedNoonSectionGs_(noon, now) {
  if (!noon || istDayKeyGs_(new Date(noon.comparedAt)) !== istDayKeyGs_(now)) return null;
  const keys = WASTED_COMPARE_KEYS_GS_.filter(function (k) { return noon.counts[k] !== undefined; });
  const big = function (k) { const d = Math.abs(noon.sheet[k] - noon.counts[k]); return d > 3 && d > 0.1 * noon.counts[k]; };
  const flagged = keys.filter(big);
  return { heading: 'Noon check against MySQL' + (flagged.length ? ' - look at ' + flagged.join(', ') : ' - matches'),
    subheading: 'MySQL counted at ' + istFormatGs_(new Date(noon.countedAt), 'HH:mm') + ', sheet at ' + istFormatGs_(new Date(noon.comparedAt), 'HH:mm') +
      '. Small differences are normal: leads change between the two. Leads found from the wording of a note are not counted here.',
    accent: flagged.length ? { fg: '#b91c1c', headerBg: '#fee2e2', bg: '#fef2f2' } : undefined,
    columns: ['Check', 'What', 'Sheet', 'MySQL', 'Difference'],
    rows: keys.map(function (k) { return [k, WASTED_CHECKS_GS_.filter(function (c) { return c.key === k; })[0].name, noon.sheet[k], noon.counts[k], noon.sheet[k] - noon.counts[k]]; }),
    rowBg: keys.map(function (k) { return big(k) ? '#fecaca' : ''; }) };
}

// History rows for the checks whose sheet and MySQL counts differ. Pure.
function wastedMismatchRowsGs_(items, mysql, now) {
  if (!mysql) return [];
  const out = [];
  WASTED_COMPARE_KEYS_GS_.forEach(function (key) {
    if (mysql.counts[key] === undefined) return;
    const sheetN = wastedCompareCountGs_(items, key);
    const sqlN = mysql.counts[key];
    if (sheetN === sqlN) return;
    const name = WASTED_CHECKS_GS_.filter(function (c) { return c.key === key; })[0].name;
    const gapMin = mysql.countedAt ? Math.round((now.getTime() - mysql.countedAt.getTime()) / 60000) : null;
    out.push([istFormatGs_(now, 'yyyy-MM-dd HH:mm'), key, name, sheetN, sqlN, sheetN - sqlN,
      mysql.countedAt ? istFormatGs_(mysql.countedAt, 'yyyy-MM-dd HH:mm') : '',
      gapMin === null ? 'MySQL count has no time' : 'MySQL counted ' + gapMin + ' min before this run; the leads import may be older']);
  });
  return out;
}

// The whole Wasted_Leads tab as one block of rows (summary, region x check, RM x check, call quality, the list). `noon` = the last noon
// check (wastedNoonCheckGs_) or null. Pure.
function wastedLeadsTabRowsGs_(found, noon, now) {
  const items = found.items;
  const counts = wastedCountsGs_(items);
  const keys = WASTED_CHECKS_GS_.map(function (c) { return c.key; });
  const out = [];
  out.push(['Stale leads - built ' + istFormatGs_(now, 'yyyy-MM-dd HH:mm') + ' IST from the leads tab (digital, open, one row per lead). Definitions: WASTED_LEADS_PLAN.md section 4.']);
  out.push([noon ? 'MySQL counted ' + istFormatGs_(new Date(noon.countedAt), 'yyyy-MM-dd HH:mm') + ', compared with this tab at ' + istFormatGs_(new Date(noon.comparedAt), 'HH:mm') : '']);
  out.push(['Check', 'Name', 'Leads', 'MySQL count', 'Difference', 'Comparable with MySQL']);
  WASTED_CHECKS_GS_.forEach(function (c) {
    const cmp = WASTED_COMPARE_KEYS_GS_.indexOf(c.key) !== -1;
    const sqlN = noon && cmp && noon.counts[c.key] !== undefined ? noon.counts[c.key] : '';
    out.push([c.key, c.name, counts[c.key], !cmp ? 'not compared' : (sqlN === '' ? (noon ? 'n/a' : 'compared daily at 12:00') : sqlN),
      sqlN === '' ? '' : noon.sheet[c.key] - sqlN, cmp ? wastedCompareCountGs_(items, c.key) : '']);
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
  if (found.quality && found.quality.callers.length) {
    out.push(['Call quality by caller (AI score 1-5, calls of the last 7 days, ' + CALL_QUALITY_MIN_CALLS_GS_ + '+ scored calls)']);
    out.push(['Caller', 'TL', 'Region', 'Scored calls', 'Average', 'Calls below ' + CALL_QUALITY_LOW_CALL_GS_, 'Weakest area', 'Needs coaching']);
    found.quality.callers.forEach(function (p) { out.push([p.name, p.tl, p.region, p.calls, p.avg, p.low, p.weakest, p.poor ? 'Yes' : '']); });
    out.push(['']);
  }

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

// The leads tab's rows with the other parts of the import (v10, EmailInfra.gs): leads_calls columns added by lead_id, then the
// leads_unassigned rows (no owner, Meta forms) put under the same headers. An old single import holds all of it already and comes
// back unchanged. noCalls: the calls part is missing, so a blank summary does not mean "no conversation".
// Returns { headers, rows, parts, noCalls, poolRefreshedAt }.
function wastedJoinPartsGs_(ss, headerRow, rows, now) {
  const joined = joinLeadsPartsGs_(ss, headerRow, rows, [LEADS_CALLS_TAB_GS_], now);
  const headers = joined.headers;
  const extra = readLeadsPartGs_(ss, LEADS_UNASSIGNED_TAB_GS_, leadsPartHeadsGs_(headers), now);
  if (extra.rows.length) {
    extra.heads.forEach(function (k) { if (k && k !== 'refreshed_at' && leadsPartHeadsGs_(headers).indexOf(k) === -1) headers.push(k); });
    const from = leadsPartHeadsGs_(headers).map(function (k) { return extra.heads.indexOf(k); });
    joined.rows.forEach(function (r) { while (r.length < headers.length) r.push(''); });
    extra.rows.forEach(function (r) { joined.rows.push(from.map(function (i) { return i === -1 ? '' : r[i]; })); });
  }
  return { headers: headers, rows: joined.rows, parts: joined.parts.concat([extra]), noCalls: joined.parts[0].level === 'MISSING', poolRefreshedAt: extra.refreshedAt };
}

// The real run: read the leads tab (every row scope), rebuild Wasted_Leads, append mismatches to Wasted_Leads_History.
// Returns { counts, mismatches }.
function buildWastedLeads_(ss, now) {
  const src = ss.getSheetByName(resolveTabName_(ss));
  if (!src) throw new Error('buildWastedLeads_: leads tab "' + resolveTabName_(ss) + '" not found.');
  const lastRow = src.getLastRow(), lastCol = src.getLastColumn();
  const values = lastRow >= 3 ? withRetry_(function () { return src.getRange(2, 1, lastRow - 1, lastCol).getValues(); }, 'buildWastedLeads_: read leads') : [[]];
  const read = wastedJoinPartsGs_(ss, values[0], values.slice(1), now);
  const found = wastedLeadsFindGs_(read.rows, wastedHeaderIndexGs_(read.headers), now, { noCalls: read.noCalls });
  found.partsProblem = leadsPartsProblemGs_(read.parts);
  found.poolRefreshedAt = read.poolRefreshedAt;
  found.quality = callQualityByCallerGs_(read.headers, read.rows);
  const mysql = readWastedMysqlCountsGs_(ss);
  const check = wastedNoonCheckGs_(found.items, mysql, now);
  found.noon = check.noon;
  found.noonExpected = !!ss.getSheetByName(WASTED_LEADS_MYSQL_SHEET_GS_);
  const rows = wastedLeadsTabRowsGs_(found, check.noon, now);

  let tab = ss.getSheetByName(WASTED_LEADS_SHEET_GS_);
  if (!tab) {
    tab = ss.getSheetByName(WASTED_LEADS_OLD_SHEET_GS_);
    if (tab) tab.setName(WASTED_LEADS_SHEET_GS_);
    else tab = ss.insertSheet(WASTED_LEADS_SHEET_GS_);
  }
  const oldRows = tab.getLastRow(), oldCols = tab.getLastColumn();
  if (oldRows && oldCols) tab.getRange(1, 1, oldRows, oldCols).clearContent();
  withRetry_(function () { tab.getRange(1, 1, rows.length, rows[0].length).setValues(rows); }, 'buildWastedLeads_: write Stale_Leads');

  const counts = wastedCountsGs_(found.items);
  const mismatches = check.fresh ? wastedMismatchRowsGs_(found.items, mysql, now) : [];
  if (mismatches.length) {
    let hist = ss.getSheetByName(WASTED_LEADS_HISTORY_SHEET_GS_);
    if (!hist) {
      hist = ss.insertSheet(WASTED_LEADS_HISTORY_SHEET_GS_);
      hist.getRange(1, 1, 1, WASTED_LEADS_HISTORY_COLUMNS_GS_.length).setValues([WASTED_LEADS_HISTORY_COLUMNS_GS_]);
    }
    const start = Math.max(hist.getLastRow(), 1) + 1;
    withRetry_(function () { hist.getRange(start, 1, mismatches.length, mismatches[0].length).setValues(mismatches); }, 'buildWastedLeads_: append history');
  }
  Logger.log('Stale_Leads rebuilt: ' + found.items.length + ' row(s); ' + (check.fresh ? 'noon check: ' + mismatches.length + ' check(s) differ from MySQL.' : 'no new MySQL count to compare.'));
  return { counts: counts, mismatches: mismatches, found: found, tabId: tab.getSheetId ? tab.getSheetId() : null };
}

function buildWastedLeadsNow() { return buildWastedLeads_(SpreadsheetApp.getActiveSpreadsheet(), new Date()); }

// ============================== The wasted-leads email (owner, 2026-12-22: "Build the email now") ==============================
// ALL regions in ONE email to the owner (Snehil, CH_LEVEL_NAME_ via chLevelEmailGs_) at 10:00, 13:00 and 17:00 IST. Region CHs
// get their own emails only once the owner is confident (reminded weekly by the Ops Checklist). The project is at Google's
// 20-trigger limit, so there is no trigger of its own: emailJobWatchdog (hourly) calls wastedLeadsHourlyNow, which rebuilds the
// tab and sends the newest slot that is due and not yet sent today. A slot stays sendable until the next one starts (10:00-12:59,
// 13:00-16:59, 17:00-21:59), so a skipped watchdog hour delays the email instead of losing it. One send per slot per day
// (Script Properties). No customer names, phones or comment text: lead ids, project, RM / TL and counts only.
const WASTED_EMAIL_SLOTS_GS_ = [{ hour: 10, until: 13 }, { hour: 13, until: 17 }, { hour: 17, until: 22 }];
const WASTED_EMAIL_PROP_PREFIX_GS_ = 'WASTED_LEADS_EMAIL_SENT_';
const WASTED_EMAIL_OLDEST_PER_CHECK_GS_ = 5;

// The slot hour due at `now` (IST), or null outside every window. Pure.
function wastedEmailSlotGs_(now) {
  const hour = Number(istFormatGs_(now, 'HH'));
  const slot = WASTED_EMAIL_SLOTS_GS_.filter(function (s) { return hour >= s.hour && hour < s.until; })[0];
  return slot ? slot.hour : null;
}

function wastedEscGs_(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// "Thane (12) · Pune (3)", most leads first. Pure.
function wastedRegionLabelGs_(items) {
  const m = {};
  items.forEach(function (it) { const k = it.region || 'Unassigned'; m[k] = (m[k] || 0) + 1; });
  return 'Regions: ' + Object.keys(m).sort(function (a, b) { return m[b] - m[a] || (a < b ? -1 : 1); }).map(function (k) { return k + ' (' + m[k] + ')'; }).join(' · ');
}

// The shared email look (renderOvernightReportEmailHTML_, owner 2026-12-23: "email must look like" the All-Issues follow-up) plus an
// optional link line. Returns { html, text }. Pure.
function wastedRenderEmailGs_(opts, linkUrl, linkText) {
  let html = renderOvernightReportEmailHTML_(opts);
  const text = [opts.title, opts.regionLabel, opts.subtitle, ''].concat(opts.kpis.map(function (k) { return k.value + ' ' + k.label; }), ['', opts.action, '']);
  opts.sections.forEach(function (sec) {
    text.push(sec.heading + (sec.subheading ? ' - ' + sec.subheading : ''), sec.columns.join(' | '));
    sec.rows.forEach(function (row) { text.push(row.join(' | ')); });
    text.push('');
  });
  if (linkUrl) {
    html += '<div style="font-family:Arial,Helvetica,sans-serif; max-width:640px; margin:10px auto 0; font-size:12px;"><a href="' + wastedEscGs_(linkUrl) + '">' + wastedEscGs_(linkText) + '</a></div>';
    text.push(linkText + ': ' + linkUrl);
  }
  return { html: html, text: text.join('\n') };
}

// { subject, text, html } for the one owner email. `found` = wastedLeadsFindGs_'s result; `tabUrl` may be ''. Pure.
function wastedLeadsEmailGs_(found, now, slotHour, tabUrl) {
  const items = found.items;
  const counts = wastedCountsGs_(items);
  const keys = WASTED_CHECKS_GS_.map(function (c) { return c.key; });
  const leads = {};
  items.forEach(function (it) { if (it.check !== '1b') leads[it.id] = true; });
  const leadCount = Object.keys(leads).length;
  const slot = (slotHour < 10 ? '0' : '') + slotHour + ':00';
  const inGroup = function (names) { return items.filter(function (it) { return names.indexOf(it.group) !== -1; }); };
  const by = function (field) {
    const m = {};
    items.forEach(function (it) {
      const k = it[field] || '(none)';
      m[k] = m[k] || { total: 0 };
      m[k][it.check] = (m[k][it.check] || 0) + 1;
      m[k].total++;
    });
    return Object.keys(m).sort(function (a, b) { return m[b].total - m[a].total || (a < b ? -1 : 1); }).map(function (k) { return { key: k, c: m[k] }; });
  };
  const cross = function (list) { return list.map(function (x) { return [x.key].concat(keys.map(function (k) { return x.c[k] || 0; })).concat([x.c.total]); }); };
  const RED = { fg: '#b91c1c', headerBg: '#fee2e2', bg: '#fef2f2' };
  const AMBER = { fg: '#b45309', headerBg: '#fef3c7', bg: '#fffbeb' };
  const sections = [];
  const list = function (heading, all, accent, newestFirst) { // newestFirst: check 6, a visit of last week is worth more than one of 2021
    if (!all.length) return;
    const top = all.slice().sort(function (a, b) { return ((b.waitHours || 0) - (a.waitHours || 0)) * (newestFirst ? -1 : 1); }).slice(0, WASTED_EMAIL_OLDEST_PER_CHECK_GS_);
    sections.push({ heading: heading + ' (' + all.length + ')', subheading: all.length > top.length ? (newestFirst ? 'Most recent ' : 'Longest waiting ') + top.length + ' shown' : '', accent: accent,
      columns: ['Lead', 'Region', 'Project', 'RM', 'What is needed'],
      rows: top.map(function (it) { return [it.id, it.region, it.project, it.rm || it.accountable, it.detail]; }) });
  };

  sections.push({ heading: 'By check', columns: ['Check', 'What', 'Leads'], rows: WASTED_CHECKS_GS_.map(function (c) { return [c.key, c.name, counts[c.key]]; }) });
  list('4b - Re-arrange needed', inGroup(['rearrange', 'newDay']), RED);
  list('4b - Close the lead', inGroup(['close']), RED);
  Object.keys(WASTED_GROUPS_GS_).filter(function (g) { return WASTED_GROUPS_GS_[g].check === '4a'; }).forEach(function (g) {
    list('4a - ' + WASTED_GROUPS_GS_[g].name, inGroup([g]), RED);
  });
  list('6 - ' + WASTED_GROUPS_GS_.revisitLate.name, inGroup(['revisitLate']), RED, true);
  WASTED_CHECKS_GS_.filter(function (c) { return ['4a', '4b', '6'].indexOf(c.key) === -1; }).forEach(function (c) {
    list(c.key + ' - ' + c.name, items.filter(function (it) { return it.check === c.key; }), AMBER);
  });
  list('6 - ' + WASTED_GROUPS_GS_.revisitNext.name, inGroup(['revisitNext']), AMBER, true);
  const q = found.quality;
  const poor = q ? q.callers.filter(function (p) { return p.poor; }) : [];
  if (q && q.callers.length) {
    sections.push({ heading: 'Call quality - needs coaching (' + poor.length + ' of ' + q.callers.length + ' callers)', accent: poor.length ? RED : undefined,
      subheading: 'AI score 1 to 5 for the calls each person made in the last 7 days (' + CALL_QUALITY_MIN_CALLS_GS_ + '+ scored calls). Listed: average below ' + CALL_QUALITY_POOR_AVG_GS_ +
        ', or a third or more of the calls below ' + CALL_QUALITY_LOW_CALL_GS_ + '. Average of all ' + q.calls + ' scored calls: ' + q.avg + '. Everyone is in the Stale_Leads tab.',
      columns: ['Caller', 'TL', 'Region', 'Average', 'Calls below ' + CALL_QUALITY_LOW_CALL_GS_, 'Weakest area'],
      rows: poor.map(function (p) { return [p.name, p.tl || '-', p.region || '-', p.avg, p.low + ' of ' + p.calls, p.weakest || '-']; }),
      rowBg: poor.map(function (p) { return p.avg < CALL_QUALITY_LOW_CALL_GS_ || p.low / p.calls >= 0.5 ? '#fecaca' : ''; }) });
  }
  sections.push({ heading: 'By region', columns: ['Region'].concat(keys).concat(['Total']), rows: cross(by('region')) });
  const noonSection = slotHour >= 13 ? wastedNoonSectionGs_(found.noon, now) : null;
  if (noonSection) sections.push(noonSection);

  const mail = wastedRenderEmailGs_({
    title: 'Stale Leads - ' + slot + ' Check',
    regionLabel: wastedRegionLabelGs_(items),
    subtitle: 'All regions, built ' + istFormatGs_(now, 'HH:mm') + ' IST on ' + istFormatGs_(now, 'd MMM yyyy') +
      (found.partsProblem ? '. Some checks may be incomplete: ' + found.partsProblem : '') +
      (slotHour >= 13 && found.noonExpected && !noonSection ? '. The noon check did not run today: refresh ' + WASTED_LEADS_MYSQL_SHEET_GS_ + ' in Coefficient' : ''),
    kpis: [
      { value: leadCount, label: 'Leads need attention', bg: '#fee2e2', fg: '#b91c1c' },
      { value: inGroup(['rearrange', 'newDay']).length, label: 'Visits to re-arrange', bg: '#fef2f2', fg: '#dc2626' },
      { value: inGroup(['overdue']).length + counts['3b'], label: 'Follow-up overdue, silent 48 h', bg: '#fef2f2', fg: '#dc2626' },
      { value: counts['1b'], label: 'Meta forms not processed', bg: '#fffbeb', fg: '#b45309' },
    ].concat(q && q.callers.length ? [{ value: poor.length, label: 'Callers need coaching (call quality)', bg: '#fef2f2', fg: '#dc2626' }] : []),
    action: 'Start with the visits to re-arrange and the overdue follow-ups. The RM named on each lead should call today and log the outcome.' +
      (poor.length ? ' TLs: listen to a call of each person under "Call quality" and coach the weakest area.' : ''),
    sections: sections,
  }, tabUrl, 'Full list: Stale_Leads tab');
  return { subject: '[Stale leads] ' + slot + ' - ' + leadCount + ' leads + ' + counts['1b'] + ' Meta forms - ' + istFormatGs_(now, 'd MMM yyyy'), text: mail.text, html: mail.html };
}

// Sends the owner email for `slotHour` (no slot / already-sent checks here). Returns the subject.
function sendWastedLeadsEmailGs_(ss, built, now, slotHour) {
  let url = '';
  try { url = ss.getUrl() + (built.tabId !== null && built.tabId !== undefined ? '#gid=' + built.tabId : ''); } catch (e) { url = ''; }
  const mail = wastedLeadsEmailGs_(built.found, now, slotHour, url);
  const to = TEST_MODE_OVERRIDE_EMAIL_ || chLevelEmailGs_();
  withSendRetry_(function () { GmailApp.sendEmail(to, mail.subject, mail.text, { htmlBody: mail.html }); }, 'stale-leads email');
  return mail.subject;
}

// The hourly step (called by emailJobWatchdog): rebuild the tab, then send the due slot's email once. With `problem` (a late or missing
// import) the email waits: the slot stays unsent and the next hourly run tries again. Returns what it did.
function wastedLeadsHourly_(ss, now, problem) {
  const built = buildWastedLeads_(ss, now);
  const slot = wastedEmailSlotGs_(now);
  if (slot === null) return { built: built, sent: null };
  if (problem) { Logger.log('Stale-leads email waits for the leads import: ' + problem); return { built: built, sent: null }; }
  const props = PropertiesService.getScriptProperties();
  const key = WASTED_EMAIL_PROP_PREFIX_GS_ + istDayKeyGs_(now) + '_' + slot;
  if (props.getProperty(key)) return { built: built, sent: null };
  const subject = sendWastedLeadsEmailGs_(ss, built, now, slot);
  props.setProperty(key, new Date().toISOString());
  Logger.log('Stale-leads email sent: ' + subject);
  return { built: built, sent: subject };
}

function wastedLeadsHourlyNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  let problem = '';
  try { problem = leadsPartsAlertGs_(ss, now); } catch (e) { Logger.log('Leads import parts alert failed: ' + e); } // first: a missing leads tab stops the rebuild below
  const r = wastedLeadsHourly_(ss, now, problem);
  try { metaFormsDaily_(r.built.found.pool, now, r.built.found.poolRefreshedAt, problem); } catch (e) { Logger.log('Meta forms email failed (stale leads unaffected): ' + e); }
  return r;
}

// Console: rebuild and send the email NOW (a test send to the owner). Does not mark any slot as sent.
function sendWastedLeadsEmailNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const built = buildWastedLeads_(ss, now);
  const slot = wastedEmailSlotGs_(now);
  Logger.log('Sent: ' + sendWastedLeadsEmailGs_(ss, built, now, slot === null ? Number(istFormatGs_(now, 'HH')) : slot));
}

// ============================== Meta forms not processed: daily 10:00 email (owner, 2026-12-23) ==============================
// To Anirban, at 10:00 (owner, 2026-12-24; 18:30 before, which left the evening's and night's forms waiting a day). Lists the forms received
// up to 09:00 today that are still not processed (09:00: the tab is refreshed about once an hour), starting where the last email stopped, so
// a day without an email loses no form. A form that the same person's form followed within 2 minutes, from any
// source, is left out; the last copy always stays (import v9, pool_repeat_2min). No form, no email.
// No trigger of its own (20-trigger limit): the first emailJobWatchdog run at or after 09:55 sends it, once a day.
// On since 2026-12-23 (owner: "Turn it on"); false stops it. Previews go to the owner only (sendMetaFormsEmailPreviewNow).
const META_FORMS_EMAIL_LIVE_GS_ = true;
const META_FORMS_EMAIL_TO_NAME_GS_ = 'Anirban Shee';
const META_FORMS_CUTOFF_HOUR_GS_ = 9;
const META_FORMS_SEND_FROM_GS_ = '09:55';
const META_FORMS_SEND_UNTIL_GS_ = '13:00';
const META_FORMS_PROP_PREFIX_GS_ = 'META_FORMS_EMAIL_SENT_';
const META_FORMS_COVERED_PROP_GS_ = 'META_FORMS_COVERED_TO'; // end of the period of the last email
// The first 10:00 email, and where it starts: the forms up to 23 Dec 18:00 were sent to Anirban by hand on 24 Dec.
const META_FORMS_FIRST_DAY_GS_ = '2026-12-25';
const META_FORMS_FIRST_FROM_GS_ = '2026-12-23T18:00:00+05:30';

// { from, to } of the email of the day `now` is in: from the end of the last email's period (`covered`) to 09:00 today, IST. Pure.
function metaFormsWindowGs_(now, covered) {
  const to = new Date(istDayKeyGs_(now) + 'T' + pad2Gs_(META_FORMS_CUTOFF_HOUR_GS_) + ':00:00+05:30');
  const from = new Date(covered || META_FORMS_FIRST_FROM_GS_);
  return { from: from < to ? from : new Date(to.getTime() - 864e5), to: to };
}

function metaFormsCoveredGs_() {
  return PropertiesService.getScriptProperties().getProperty(META_FORMS_COVERED_PROP_GS_) || '';
}

// The forms of the period, in the group that decides whether they are listed: { list, sameProject, repeats }. Owner, 2026-12-24: leave out a
// form whose person already has a lead for the SAME project (another project stays). Missed forms (later forms of the campaign went through) stay. Pure.
function metaFormsSplitGs_(pool, win) {
  const out = { list: [], sameProject: [], repeats: [] };
  (pool || []).filter(function (f) { return f.createdAt && f.createdAt >= win.from && f.createdAt < win.to; })
    .sort(function (a, b) { return a.createdAt - b.createdAt; })
    .forEach(function (f) { out[f.repeat ? 'repeats' : f.sameProjectLead ? 'sameProject' : 'list'].push(f); });
  return out;
}

// CSV of the listed forms. Starts with a BOM, so Excel reads it as UTF-8; the 18-digit campaign id stays inside the campaign text, or Excel would
// round it; a cell that starts like a formula gets a quote. Pure.
function metaFormsCsvGs_(forms) {
  const cell = function (v) {
    const t = String(v === null || v === undefined ? '' : v);
    return '"' + (/^[=+\-@\t]/.test(t) ? "'" : '') + t.replace(/"/g, '""') + '"';
  };
  const rows = forms.map(function (f) {
    return [f.poolId, istFormatGs_(f.createdAt, 'yyyy-MM-dd HH:mm'), f.region, f.project, (f.campaign || '') + (f.campaignId ? ' (' + f.campaignId + ')' : ''), f.source, f.status, f.reason, f.otherProjectLead];
  });
  return '\ufeff' + [['Form id', 'Received', 'Region', 'Project', 'Campaign', 'Source', 'Status', 'Likely reason', 'Lead for another project']].concat(rows)
    .map(function (r) { return r.map(cell).join(','); }).join('\r\n');
}

// { subject, text, html, csv, csvName, forms }, or null when no form is left to list. The email holds the summary only, the forms are in the CSV
// (owner, 2026-12-24). `pool` = wastedLeadsFindGs_().pool, `win` = metaFormsWindowGs_(). Pure.
function metaFormsEmailGs_(pool, now, win) {
  const split = metaFormsSplitGs_(pool, win);
  const forms = split.list;
  if (!forms.length) return null;
  const at = function (d) { return istFormatGs_(d, 'yyyy-MM-dd HH:mm'); };
  const day = istFormatGs_(now, 'd MMM yyyy');
  const csvName = 'meta_forms_not_processed_' + istDayKeyGs_(now) + '.csv';
  const tally = function (keyOf) {
    const m = {};
    forms.forEach(function (f) { const k = keyOf(f); m[k] = (m[k] || 0) + 1; });
    return Object.keys(m).sort(function (a, b) { return m[b] - m[a] || (a < b ? -1 : 1); }).map(function (k) { return [k, m[k]]; });
  };
  const queued = forms.filter(function (f) { return /queue/i.test(f.status); }).length;
  const mail = wastedRenderEmailGs_({
    title: 'Meta Forms Not Processed',
    regionLabel: wastedRegionLabelGs_(forms),
    subtitle: 'Forms received ' + at(win.from) + ' to ' + at(win.to) + ' IST',
    kpis: [
      { value: forms.length, label: forms.length === 1 ? 'Form to process' : 'Forms to process', bg: '#fee2e2', fg: '#b91c1c' },
      { value: queued, label: 'in the auto-call queue', bg: '#fffbeb', fg: '#b45309' },
      { value: forms.length - queued, label: 'not picked up at all', bg: '#fef2f2', fg: '#dc2626' },
    ],
    action: 'Process these forms today, so that each one becomes a lead and gets a call. The forms are in the attached file ' + csvName + ' (Form id = id in fb_ad_leads, Metabase).',
    sections: [
      { heading: 'Likely reason', columns: ['Reason', 'Forms'], rows: tally(function (f) { return f.reason || f.status; }) },
      { heading: 'Not in the file', subheading: 'Also not processed in this period, left out on purpose', columns: ['Why', 'Forms'], rows: [
        ['Same person already has a lead for the same project', split.sameProject.length],
        ['Same person sent another form within 2 minutes', split.repeats.length]] },
    ],
  });
  return { subject: '[Meta forms] ' + forms.length + ' not processed - ' + day, text: mail.text, html: mail.html, csv: metaFormsCsvGs_(forms), csvName: csvName, forms: forms.length };
}

function sendMetaFormsEmailGs_(mail, to) {
  const file = Utilities.newBlob(mail.csv, 'text/csv', mail.csvName);
  withSendRetry_(function () { GmailApp.sendEmail(TEST_MODE_OVERRIDE_EMAIL_ || to, mail.subject, mail.text, { htmlBody: mail.html, attachments: [file] }); }, 'meta-forms email');
}

// True while the forms tab was last refreshed before the 09:00 cut-off (the forms up to 09:00 are not all in it yet).
// No refresh time (the old single import) never waits. Pure.
function metaFormsWaitGs_(refreshedAt, now) {
  return !!refreshedAt && refreshedAt < metaFormsWindowGs_(now).to;
}

// The daily step. Returns the subject sent, or null (not live, not due, still waiting for the refresh, sent already, nothing to list).
function metaFormsDaily_(pool, now, refreshedAt, problem) {
  const hhmm = istFormatGs_(now, 'HH:mm');
  if (!META_FORMS_EMAIL_LIVE_GS_ || hhmm < META_FORMS_SEND_FROM_GS_ || istDayKeyGs_(now) < META_FORMS_FIRST_DAY_GS_) return null;
  const props = PropertiesService.getScriptProperties();
  const key = META_FORMS_PROP_PREFIX_GS_ + istDayKeyGs_(now);
  if (props.getProperty(key)) return null;
  if (hhmm >= META_FORMS_SEND_UNTIL_GS_) {
    notifyOpsAlertGs_('URGENT: Meta forms email NOT sent today', ['It waited until ' + META_FORMS_SEND_UNTIL_GS_ + ' for the leads import' + (problem ? ': ' + problem : ' (no refresh of leads_unassigned after 09:00).'), 'Its forms will be in the next email.'], { immediate: true });
    props.setProperty(key, 'missed');
    return null;
  }
  if (problem || metaFormsWaitGs_(refreshedAt, now)) { Logger.log('Meta forms email: waiting for the leads import' + (problem ? ': ' + problem : ' (first refresh of leads_unassigned after 09:00)')); return null; }
  const mail = metaFormsEmailGs_(pool, now, metaFormsWindowGs_(now, metaFormsCoveredGs_()));
  if (mail) {
    const to = resolvedEmailForNameGs_(META_FORMS_EMAIL_TO_NAME_GS_);
    if (!to) throw new Error('no address for ' + META_FORMS_EMAIL_TO_NAME_GS_);
    sendMetaFormsEmailGs_(mail, to);
  }
  props.setProperty(key, new Date().toISOString());
  props.setProperty(META_FORMS_COVERED_PROP_GS_, metaFormsWindowGs_(now).to.toISOString());
  Logger.log('Meta forms email: ' + (mail ? mail.subject : 'nothing to list'));
  return mail ? mail.subject : null;
}

// Console: sends the Meta forms email to the OWNER only, as it stands now. Marks nothing as sent.
function sendMetaFormsEmailPreviewNow() {
  metaFormsPreviewGs_(metaFormsWindowGs_(new Date(), metaFormsCoveredGs_()));
}

// Console: the same preview for the period of the list sent by hand on 24 Dec (22 Dec 18:00 to 23 Dec 18:00), to compare the two.
function sendMetaFormsHandListPreviewNow() {
  metaFormsPreviewGs_({ from: new Date('2026-12-22T18:00:00+05:30'), to: new Date(META_FORMS_FIRST_FROM_GS_) });
}

function metaFormsPreviewGs_(win) {
  const now = new Date();
  const mail = metaFormsEmailGs_(buildWastedLeads_(SpreadsheetApp.getActiveSpreadsheet(), now).found.pool, now, win);
  if (mail) sendMetaFormsEmailGs_(Object.assign({}, mail, { subject: '[Preview] ' + mail.subject }), chLevelEmailGs_());
  Logger.log(mail ? 'Preview sent to the owner: ' + mail.subject : 'Nothing to list.');
}
