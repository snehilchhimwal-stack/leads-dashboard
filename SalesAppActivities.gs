/**
 * SalesAppActivities.gs - the planned activities of each open lead for the RM / TL app (owner, 2026-12-31).
 *
 *   visit     a visit, revisit, video call or HPOP that the CRM has as "Arranged". The import holds the newest one per lead.
 *   proposed  a visit, revisit, video call or meeting with a day that was only mentioned in a comment or in the AI summary of the newest call, with nothing in the CRM
 *             for it. A guess from words, so the app always shows it as something to check.
 * A plain call or follow-up is no activity here (owner, 2026-12-31).
 *
 * own_plans: for the RM. team_plans: for the managers above. Both follow SalesAppHistory.gs: nobody gets what another team's RM did on an open lead.
 * SalesAppQueue.gs calls this while it builds App_Queue; sales-app/Activities.gs works out what is today, this weekend or missed. All pure.
 */
const SALES_APP_PROPOSED_LOOK_BACK_DAYS_ = 90; // notes older than this are not read for a proposal
const SALES_APP_PROPOSED_NEAR_ = 60;           // characters between "visit" and "Saturday", at most
const SALES_APP_WEEKDAYS_ = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const SALES_APP_MONTHS_ = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// The most important first. A call is read only so that its day is not taken for the visit's.
const SALES_APP_PROPOSED_KINDS_ = [
  ['Revisit', /\bre-?\s?visit\b/],
  ['Visit', /\b(site\s*visit|visit|visiting|sv)\b|\bcom(e|ing)\b(?!\s*(back|home|to know|under|with|sat|sun|mon|tue|wed|thu|fri|week))|\b(aayenge|ayenge|aaenge|aayega|aaunga|aayungi)\b/],
  ['Video call', /\b(video\s*(call|presentation)|vc)\b/],
  ['Meeting', /\b(meet|meeting|hpop)\b/],
  ['Call', /\b(call\s*back|callback|call|cb|connect)\b/],
];
const SALES_APP_PROPOSED_NOT_ = /\b(yesterday|visited|cancel\w*|postpon\w*|denied|refused|declined|uncommitted|no\s+(concrete|clear|firm|specific)\s+(next\s+step|commitment|plan|date|day)|was\s+(originally\s+)?(scheduled|planned)\s+for|(visit|sv|meeting|vc|call|hpop)\s+(is\s+|was\s+|already\s+)*(done|completed|over)|(won'?t|can'?t|cannot|didn'?t|not|never)\s+(be\s+)?(able|possible|interested|com(e|ing)|visit(ing)?|going|go|want|willing|planning|meet|commit(ted)?|confirm(ed)?|agree(d)?))\b/;
const SALES_APP_PROPOSED_OVER_ = /\b((visit|sv)\s+(is\s+|was\s+|already\s+)*(done|completed)|visited|not\s+interested|cancel\w*|already\s+(bought|purchased|booked))\b/;

// ---- Days as 'YYYY-MM-DD' text, so that no time zone is involved ----
function salesAppAddDaysGs_(day, n) { return new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
function salesAppWeekdayGs_(day) { return new Date(Date.parse(day + 'T00:00:00Z')).getUTCDay(); } // 0 = Sunday
// The day of a month nearest after `base`, or '' when the words are about the past or the date does not exist.
function salesAppNextDateGs_(base, day, month) {
  const year = Number(base.slice(0, 4)), two = function (n) { return ('0' + n).slice(-2); };
  const all = [];
  for (let i = 0; i < 14; i++) {
    const m = (Number(base.slice(5, 7)) - 1 + i) % 12, y = year + Math.floor((Number(base.slice(5, 7)) - 1 + i) / 12), d = y + '-' + two(m + 1) + '-' + two(day);
    if ((month === null || m === month) && !isNaN(Date.parse(d + 'T00:00:00Z')) && salesAppAddDaysGs_(d, 0) === d && d >= base) all.push(d);
  }
  return all.length && all[0] <= salesAppAddDaysGs_(base, 120) ? all[0] : '';
}
// The n-th week of a month (days 1 to 7, 8 to 14, ...), or null.
function salesAppWeekOfMonthGs_(base, n, month) {
  const from = n >= 1 && n <= 4 ? salesAppNextDateGs_(base, (n - 1) * 7 + 1, SALES_APP_MONTHS_.indexOf(month.slice(0, 3))) : '';
  return from ? [from, salesAppAddDaysGs_(from, 6)] : null;
}
// Every day a text names, counted from the day it was written: [{ from, to, at, end: where in the text }]. `text` is lower case.
function salesAppDaysOfTextGs_(text, base) {
  const wd = salesAppWeekdayGs_(base), saturday = salesAppAddDaysGs_(base, wd === 0 ? -1 : 6 - wd), monday = salesAppAddDaysGs_(base, -((wd + 6) % 7));
  const rules = [
    [/\b([1-4])(?:st|nd|rd|th)\s+week\s+(?:of\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/, function (m) { return salesAppWeekOfMonthGs_(base, Number(m[1]), m[2]); }],
    [/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+([1-4])(?:st|nd|rd|th)\s+week\b/, function (m) { return salesAppWeekOfMonthGs_(base, Number(m[2]), m[1]); }],
    [/\b(20\d\d-[01]\d-[0-3]\d)\b/, function (m) { return m[1] >= base ? [m[1], m[1]] : null; }],
    [/\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/, function (m) { const d = salesAppNextDateGs_(base, Number(m[1]), SALES_APP_MONTHS_.indexOf(m[2].slice(0, 3))); return d ? [d, d] : null; }],
    [/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\b/, function (m) { const d = salesAppNextDateGs_(base, Number(m[2]), SALES_APP_MONTHS_.indexOf(m[1].slice(0, 3))); return d ? [d, d] : null; }],
    [/\bday after tomorrow\b/, function () { const d = salesAppAddDaysGs_(base, 2); return [d, d]; }],
    [/\btomorrow\b/, function () { const d = salesAppAddDaysGs_(base, 1); return [d, d]; }],
    [/\b(weekend|sat(urday)?\s*(or|and|to|&|\/|-|,)\s*sun(day)?)\b/, function (m, before) { const s = /\bnext\s+$/.test(before) ? salesAppAddDaysGs_(saturday, 7) : saturday; return [s, salesAppAddDaysGs_(s, 1)]; }],
    [/\b(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday|rs|s)?\b/, function (m) { const d = salesAppAddDaysGs_(base, (SALES_APP_WEEKDAYS_.indexOf(m[1]) - wd + 6) % 7 + 1); return [d, d]; }],
    [/\bnext week\b/, function () { return [salesAppAddDaysGs_(monday, 7), salesAppAddDaysGs_(monday, 13)]; }],
    [/\b(today|tonight)\b/, function () { return [base, base]; }],
    [/\bthis week\b/, function () { return [base, salesAppAddDaysGs_(monday, 6)]; }],
    [/\b(?:on|by|after)\s+(\d{1,2})(?:st|nd|rd|th)\b(?!\s*(floor|half|visit|week|time|tower|wing))/, function (m) { const d = salesAppNextDateGs_(base, Number(m[1]), null); return d ? [d, d] : null; }],
  ];
  const found = [];
  let left = text; // what was read is blanked, so that "day after tomorrow" is not also "tomorrow"
  rules.forEach(function (rule) {
    for (let m = rule[0].exec(left); m; m = rule[0].exec(left)) {
      const days = rule[1](m, left.slice(0, m.index)), end = m.index + m[0].length;
      if (days) found.push({ from: days[0], to: days[1], at: m.index, end: end });
      left = left.slice(0, m.index) + ' '.repeat(m[0].length) + left.slice(end);
    }
  });
  return found;
}

function salesAppGapGs_(a, b) { return Math.max(0, a.at - b.end, b.at - a.end); }
// At most 160 characters of a sentence, always with the words at `from` to `to` in it.
function salesAppQuoteGs_(text, from, to) {
  if (text.length <= 160) return text;
  const start = to <= 154 ? 0 : Math.max(0, Math.min(from - 20, text.length - 154));
  return (start ? '...' : '') + text.slice(start, start + 154).trim() + (start + 154 < text.length ? '...' : '');
}
// What one note plans: { what, from, to, text: the words it was read from } or null. ts: when it was written.
function salesAppPlanOfNoteGs_(note, ts) {
  const parts = String(note || '').replace(/\\n/g, '\n').split(/[.;!?\n।]+(?=\s|$)|\s+-\s+(?=\*\*)/).map(function (p) { return p.replace(/\*+/g, '').trim(); }).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const t = fixSpellingGs_(parts[i].toLowerCase());
    if (SALES_APP_PROPOSED_NOT_.test(t)) continue;
    const days = salesAppDaysOfTextGs_(t, ts.slice(0, 10));
    if (!days.length) continue;
    const kinds = SALES_APP_PROPOSED_KINDS_.map(function (k) { const m = k[1].exec(t); return m ? { what: k[0], at: m.index, end: m.index + m[0].length } : null; }).filter(Boolean);
    const nearest = function (list, x) { return list.reduce(function (a, b) { return a && salesAppGapGs_(a, x) <= salesAppGapGs_(b, x) ? a : b; }, null); };
    for (let k = 0; k < kinds.length; k++) { // the day next to it, unless something else is nearer to that day: "call on Saturday for the Sunday visit"
      const day = nearest(days, kinds[k]);
      if (salesAppGapGs_(day, kinds[k]) <= SALES_APP_PROPOSED_NEAR_ && nearest(kinds, day) === kinds[k]) return { what: kinds[k].what, from: day.from, to: day.to, text: salesAppQuoteGs_(parts[i], Math.min(day.at, kinds[k].at), Math.max(day.end, kinds[k].end)) };
    }
  }
  return null;
}
// Every written note and the summary of the newest call in a row, newest first: [{ ts, by, text, call }]. The summary has no time of its own; it is
// about the newest transcript, and without one it is left out.
function salesAppPlanNotesGs_(row, colIndex) {
  const out = [];
  ['internal_status_comments', 'stage_comments'].forEach(function (k) {
    String(getVal_(row, colIndex, k) || '').split('|').forEach(function (e) {
      const m = /^\s*([^:]{1,60}):\s*([\s\S]*?)\s*-\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*$/.exec(e);
      if (!m) return;
      const slash = m[2].indexOf(' / ');
      const text = k === 'stage_comments' ? (slash === -1 ? '' : m[2].slice(slash + 3)) : m[2].replace(/^\s*\[[^\]]*\]\s*/, '');
      if (text.trim()) out.push({ ts: m[3], by: m[1].trim(), text: text.trim(), call: false });
    });
  });
  const summary = String(getVal_(row, colIndex, 'last_call_summary') || '').trim();
  const call = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) (?:Phone|Dialer) (.+?)(?: \[quality \d+(?:\.\d+)?\/5\])?: /.exec(String(getVal_(row, colIndex, 'call_transcripts') || ''));
  if (summary && call) out.push({ ts: call[1], by: call[2].trim(), text: summary, call: true });
  return out.sort(function (a, b) { return a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0; });
}
// The newest proposal in the notes of `row`, or null. Not when a later note says it is over, when the CRM got a visit entry after it, or when the CRM
// has something for that day. Kept until the end of the month after its day, for "Missed last month". visit: salesAppVisitGs_.
function salesAppProposedGs_(row, colIndex, visit, now) {
  const today = istDayKeyGs_(now), oldest = salesAppAddDaysGs_(today, -SALES_APP_PROPOSED_LOOK_BACK_DAYS_), notes = salesAppPlanNotesGs_(row, colIndex);
  const lastMonth = salesAppAddDaysGs_(today.slice(0, 8) + '01', -1).slice(0, 8) + '01';
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    if (n.ts.slice(0, 10) < oldest) return null;
    const p = salesAppPlanOfNoteGs_(n.text, n.ts);
    if (!p) { if (!n.call && SALES_APP_PROPOSED_OVER_.test(fixSpellingGs_(n.text.toLowerCase()))) return null; continue; }
    if (p.what === 'Call') continue;
    if (p.to < lastMonth) return null;
    if (visit && (visit.loggedAt >= n.ts || (visit.at.slice(0, 10) >= p.from && visit.at.slice(0, 10) <= p.to))) return null;
    return { k: 'proposed', what: p.what, from: p.from, to: p.to, time: '', by: n.by, said: n.ts, call: n.call, text: p.text };
  }
  return null;
}

// The newest visit entry of the lead: { what, arranged, at, loggedAt } ('YYYY-MM-DD HH:mm') or null.
function salesAppVisitGs_(row, colIndex) {
  const status = String(getVal_(row, colIndex, 'last_visit_status') || '').trim(), at = parseSlaDateGs_(getVal_(row, colIndex, 'last_visit_date'));
  if (!status || !at) return null;
  const logged = parseSlaDateGs_(getVal_(row, colIndex, 'last_visit_status_at'));
  return { what: status.replace(/\s*(arranged|done)\s*$/i, ''), arranged: /arranged/i.test(status), at: istFormatGs_(at, 'yyyy-MM-dd HH:mm'), loggedAt: logged ? istFormatGs_(logged, 'yyyy-MM-dd HH:mm') : '' };
}
// Who entered it: the import gives only the time, and the status log has an entry of that same minute. '' when nobody or two people fit.
function salesAppVisitByGs_(row, colIndex, visit) {
  const names = String(getVal_(row, colIndex, 'internal_status_comments') || '').split('|').map(function (e) {
    const m = /^\s*([^:]{1,60}):[\s\S]*-\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*$/.exec(e);
    return m && m[2] === visit.loggedAt ? m[1].trim() : '';
  }).filter(Boolean);
  return names.every(function (n) { return n === names[0]; }) ? names[0] || '' : '';
}

// Was the visit cancelled in a comment written after it was entered? The CRM itself only has "Arranged" and "Done", so a cancelled visit would be listed as missed for ever.
function salesAppVisitOffGs_(row, colIndex, visit) {
  return salesAppPlanNotesGs_(row, colIndex).some(function (n) {
    const t = n.call || n.ts < visit.loggedAt ? '' : fixSpellingGs_(n.text.toLowerCase());
    return /\bcancel(s|led|ed|ling|ing|lation)?\b/.test(t) && !/\b(not|never|didn'?t|don'?t|won'?t|no)\s+(be\s+|been\s+|to\s+)?cancel/.test(t);
  });
}

// Fills own_plans and team_plans of every open lead. After salesAppAddHistoryGs_ (own, managerRow, hide_totals).
// The visit goes to the RM when they, a manager above them or the presales person who handed the lead over entered it, or when nobody else worked on
// the lead. To the managers when they may read its author; an unknown author only when no other team is on the lead.
function salesAppAddPlansGs_(leads, colIndex, byRmNameLower, knownKeys, now) {
  const above = {};
  Object.keys(byRmNameLower).forEach(function (n) {
    const r = byRmNameLower[n];
    above[normPersonName_(n)] = [r.tl, r.tm, r.rh, r.ch].map(function (m) { return normPersonName_(m || ''); }).filter(Boolean);
  });
  leads.forEach(function (l) {
    const visit = salesAppVisitGs_(l.row, colIndex), own = [], team = [];
    if (visit && visit.arranged) {
      const by = salesAppVisitByGs_(l.row, colIndex, visit), key = by ? salesAppRmKeyGs_(by, knownKeys) : '';
      const plan = { k: 'visit', what: visit.what, from: visit.at.slice(0, 10), to: visit.at.slice(0, 10), time: visit.at.slice(11), by: by };
      if ((!l.own.others || (key && (key === l.rm_key || (above[l.rm_key] || []).indexOf(key) !== -1 || key === l.presales_key))) && !salesAppVisitOffGs_(l.own.row, colIndex, visit)) own.push(plan);
      if ((key ? l.may_read(key) : !l.hide_totals) && !salesAppVisitOffGs_(l.managerRow, colIndex, visit)) team.push(plan);
    }
    const mine = salesAppProposedGs_(l.own.row, colIndex, visit, now), theirs = salesAppProposedGs_(l.managerRow, colIndex, visit, now);
    if (mine) own.push(mine);
    if (theirs) team.push(theirs);
    l.own_plans = own.length ? JSON.stringify(own) : '';
    l.team_plans = team.length ? JSON.stringify(team) : '';
  });
}
