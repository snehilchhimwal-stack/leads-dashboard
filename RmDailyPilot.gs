// ===== RM daily report - PILOT (2026-12-12, user request) =====
// "I want to create a pilot for RMs directly, starting with a single RM in the Pre Sales team. I want her to get her
// daily report at her email address: starting with Google leads, followed by Meta, Agency, Magnet, Homesfy, SMS, WebEngage, Portal,
// Referral, Telecalling, Databank. Within each, the leads higher in the hierarchy first (Opportunity before Suspect). Also keep an
// eye on Visit Done, Revisit Done, HPOP Done and VC Done." Decided with the owner 2026-12-12:
//   - its own data: a second Coefficient import (sql/rm_daily_pilot_import_v1.sql) into the tab `rm_pilot` - every lead the RM holds
//     now, every source, not just the 7-day window of the `leads` tab - plus the visit / VC events of the last 30 days;
//   - only ACTION-DUE leads are listed (rmPilotDueReasonGs_): follow-up overdue, follow-up today, never called, or no contact for 7+
//     days with no follow-up booked ahead;
//   - the visit section covers the last 30 days;
//   - its own email, To the RM only. Nothing else in any other email changes.
// SAFETY: until the script property RM_PILOT_SEND_TO_RM is 'yes', every report goes to the ops address as a PREVIEW (subject starts
// "[PREVIEW]") - the RM gets nothing. The owner flips the property after approving a preview.
const RM_PILOT_TAB_ = 'rm_pilot';
// Who gets the report: script property RM_PILOT_PEOPLE, names as in RM_Hierarchy, comma-separated (kept out of this public repo). Each
// also needs their CRM user id in the import SQL's `me`. Unset or unreadable = nobody.
const RM_PILOT_PEOPLE_PROP_ = 'RM_PILOT_PEOPLE';
function rmPilotPeopleGs_() {
  try {
    return String(PropertiesService.getScriptProperties().getProperty(RM_PILOT_PEOPLE_PROP_) || '').split(',')
      .map(function (s) { return s.trim(); }).filter(Boolean);
  } catch (e) { return []; }
}
const RM_PILOT_SEND_TO_RM_PROP_ = 'RM_PILOT_SEND_TO_RM';
const RM_PILOT_SOURCE_ORDER_ = ['google', 'meta', 'agency', 'magnet', 'homesfy', 'sms', 'webengage', 'portal', 'referral', 'telecalling', 'databank'];
const RM_PILOT_STAGE_ORDER_ = ['booked', 'gross eoi application', 'opportunity', 'suspect', 'reopen', 'not updated'];
const RM_PILOT_ACTIVITY_ORDER_ = ['Visit Done', 'Revisit Done', 'HPOP Done', 'Video Call Done'];
const RM_PILOT_NO_CONTACT_DAYS_ = 7;
const RM_PILOT_ACTIVITY_DAYS_ = 30;
const EMAIL_LEDGER_JOB_RM_PILOT_ = 'rmPilot';
const RM_PILOT_KIND_ = 'rmpilot'; // once-a-day guard key (wasChReportSentTodayGs_)
const RM_PILOT_HOUR_ = 9;
const RM_PILOT_MINUTE_ = 30;
const RM_PILOT_DAY_MS_ = 24 * 60 * 60 * 1000;

// A sheet cell as a Date: a real Date, or a 'YYYY-MM-DD[ HH:mm[:ss]]' string read as IST. Anything else -> null. Pure.
function rmPilotDateGs_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  const s = String(v === null || v === undefined ? '' : v).trim();
  const m = s.match(/^(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d)(?::(\d\d))?)?/);
  if (!m) return null;
  const d = new Date(m[1] + 'T' + (m[2] || '00:00') + ':' + (m[3] || '00') + '+05:30');
  return isNaN(d.getTime()) ? null : d;
}
function rmPilotIstMidnightGs_(now) { return new Date(istDayKeyGs_(now) + 'T00:00:00+05:30'); }
function rmPilotShortDateGs_(d) { return d ? Utilities.formatDate(d, 'Asia/Kolkata', 'd MMM') : ''; }

// Why this open lead needs action today, or null when it does not. Checked in this order (first match wins):
//   0 follow-up overdue (before today), 1 follow-up today, 2 never called, 3 no contact for 7+ days and no follow-up booked from today on.
// lead: { followupAt, callAttempts, lastConnectTime, heldSince }. Pure.
function rmPilotDueReasonGs_(lead, now) {
  const today = rmPilotIstMidnightGs_(now);
  const tomorrow = new Date(today.getTime() + RM_PILOT_DAY_MS_);
  const fu = lead.followupAt;
  if (fu && fu < today) return { rank: 0, label: 'Follow-up overdue (' + rmPilotShortDateGs_(fu) + ')' };
  if (fu && fu < tomorrow) return { rank: 1, label: 'Follow-up today' };
  if (!(Number(lead.callAttempts) > 0)) return { rank: 2, label: 'Not called yet' };
  const last = lead.lastConnectTime || lead.heldSince;
  if (!fu && last) {
    const days = Math.floor((now.getTime() - last.getTime()) / RM_PILOT_DAY_MS_);
    if (days >= RM_PILOT_NO_CONTACT_DAYS_) return { rank: 3, label: 'No contact for ' + days + ' days' };
  }
  return null;
}

// "Google", "Meta", "SMS", "WebEngage"... Pure.
function rmPilotSourceLabelGs_(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'Unknown';
  const k = s.toLowerCase();
  if (k === 'sms') return 'SMS';
  if (k === 'webengage') return 'WebEngage';
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function rmPilotSourceRankGs_(raw) {
  const i = RM_PILOT_SOURCE_ORDER_.indexOf(String(raw || '').trim().toLowerCase());
  return i === -1 ? RM_PILOT_SOURCE_ORDER_.length : i;
}
function rmPilotStageRankGs_(stage) {
  const i = RM_PILOT_STAGE_ORDER_.indexOf(String(stage || '').trim().toLowerCase());
  return i === -1 ? RM_PILOT_STAGE_ORDER_.length : i;
}

// The rm_pilot tab's columns by exact header name (lower case). Its own lookup: buildColIndex_ only knows the leads tab's columns. Pure.
function rmPilotColIndexGs_(headerRow) {
  const idx = {};
  (headerRow || []).forEach(function (h, i) { const k = String(h || '').trim().toLowerCase(); if (k && idx[k] === undefined) idx[k] = i; });
  return idx;
}
function rmPilotValGs_(row, colIndex, key) {
  const i = colIndex[String(key).toLowerCase()];
  if (i === undefined) return '';
  const v = row[i];
  return v === null || v === undefined ? '' : v;
}

// Reads the rm_pilot tab (row 1 Coefficient banner, row 2 headers, data from row 3). Throws when the tab is missing.
function rmPilotReadTabGs_(ss) {
  const sh = ss.getSheetByName(RM_PILOT_TAB_);
  if (!sh) throw new Error('Tab "' + RM_PILOT_TAB_ + '" not found - the RM pilot import (sql/rm_daily_pilot_import_v1.sql) is not set up.');
  return withRetry_(function () {
    const lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
    if (lastRow < 3) return { colIndex: {}, dataRows: [] };
    return { colIndex: rmPilotColIndexGs_(sh.getRange(2, 1, 1, lastCol).getValues()[0]), dataRows: sh.getRange(3, 1, lastRow - 2, lastCol).getValues() };
  }, 'rmPilotReadTabGs_');
}

// One RM's report content from the tab rows. Returns { due: [lead], activities: [event], openCount, counts: {activity name: n} }, the
// due leads sorted by source (owner's order), then stage (highest first), then reason, then follow-up date. Pure.
function rmPilotBuildGs_(rmName, data, now) {
  const me = String(rmName || '').trim().toLowerCase();
  const colIndex = data.colIndex;
  const v = function (row, k) { return rmPilotValGs_(row, colIndex, k); };
  const open = {}, acts = [], seenAct = {};
  const actFrom = new Date(rmPilotIstMidnightGs_(now).getTime() - RM_PILOT_ACTIVITY_DAYS_ * RM_PILOT_DAY_MS_);
  (data.dataRows || []).forEach(function (row) {
    if (String(v(row, 'RM') || '').trim().toLowerCase() !== me) return;
    const leadId = String(v(row, 'lead_id') || '').trim();
    if (!leadId) return;
    const kind = String(v(row, 'row_kind') || '').trim().toLowerCase();
    if (kind === 'open') {
      const stage = String(v(row, 'current_stage') || '').trim();
      if (/^closed$/i.test(stage)) return;
      const lead = {
        lead_id: leadId, heldAs: String(v(row, 'held_as') || '').trim(), sourceRaw: String(v(row, 'group_source') || '').trim(), stage: stage || 'Not Updated',
        project: String(v(row, 'project') || '').trim(), followupAt: rmPilotDateGs_(v(row, 'followup_at')), callAttempts: Number(v(row, 'call_attempts')) || 0,
        lastConnect: String(v(row, 'last_connect') || '').trim(), lastConnectTime: rmPilotDateGs_(v(row, 'last_connect_time')), heldSince: rmPilotDateGs_(v(row, 'held_since')),
      };
      // A lead held twice (should not happen - assigned and own bucket are exclusive in the import): keep the assigned copy.
      if (!open[leadId] || (open[leadId].heldAs !== 'assigned' && lead.heldAs === 'assigned')) open[leadId] = lead;
    } else if (kind === 'activity') {
      const name = String(v(row, 'activity') || '').trim();
      const at = rmPilotDateGs_(v(row, 'activity_at'));
      if (!name || !at || at < actFrom) return;
      const key = leadId + '|' + name + '|' + at.getTime();
      if (seenAct[key]) return;
      seenAct[key] = true;
      acts.push({ lead_id: leadId, activity: name, at: at, by: String(v(row, 'activity_by') || '').trim(), source: rmPilotSourceLabelGs_(v(row, 'group_source')),
        stage: String(v(row, 'current_stage') || '').trim() });
    }
  });
  const due = [];
  Object.keys(open).forEach(function (id) {
    const l = open[id];
    const reason = rmPilotDueReasonGs_(l, now);
    if (!reason) return;
    l.reason = reason.label; l.reasonRank = reason.rank;
    l.source = rmPilotSourceLabelGs_(l.sourceRaw);
    due.push(l);
  });
  const fuTime = function (l) { return l.followupAt ? l.followupAt.getTime() : Infinity; };
  due.sort(function (a, b) {
    return rmPilotSourceRankGs_(a.sourceRaw) - rmPilotSourceRankGs_(b.sourceRaw) || a.source.localeCompare(b.source) ||
      rmPilotStageRankGs_(a.stage) - rmPilotStageRankGs_(b.stage) || a.reasonRank - b.reasonRank || fuTime(a) - fuTime(b) || a.lead_id.localeCompare(b.lead_id);
  });
  acts.sort(function (a, b) { return b.at.getTime() - a.at.getTime() || a.lead_id.localeCompare(b.lead_id); });
  const counts = {};
  RM_PILOT_ACTIVITY_ORDER_.forEach(function (n) { counts[n] = 0; });
  acts.forEach(function (a) { counts[a.activity] = (counts[a.activity] || 0) + 1; });
  return { due: due, activities: acts, openCount: Object.keys(open).length, counts: counts };
}

// "Ringing, 3 Dec" / "Not called". Pure.
function rmPilotLastContactGs_(l) {
  if (!l.callAttempts && !l.lastConnectTime) return 'Not called';
  return [l.lastConnect || 'Updated', rmPilotShortDateGs_(l.lastConnectTime)].filter(Boolean).join(', ');
}

// Email options (renderOvernightReportEmailHTML_ / plainTextReportGs_). Pure.
function rmPilotReportOptsGs_(rmName, built) {
  const due = built.due;
  const bySource = {}, sources = [];
  due.forEach(function (l) { if (!bySource[l.source]) { bySource[l.source] = []; sources.push(l.source); } bySource[l.source].push(l); });
  const overdue = due.filter(function (l) { return l.reasonRank === 0; }).length;
  const visits = (built.counts['Visit Done'] || 0) + (built.counts['Revisit Done'] || 0);
  const virtual = (built.counts['HPOP Done'] || 0) + (built.counts['Video Call Done'] || 0);
  const sections = sources.map(function (src) {
    const ls = bySource[src];
    return {
      heading: src, subheading: ls.length + (ls.length === 1 ? ' lead' : ' leads'),
      columns: ['Lead ID', 'Stage', 'Project', 'Why Today', 'Last Contact'],
      rows: ls.map(function (l) { return [l.lead_id, l.stage, l.project, l.reason, rmPilotLastContactGs_(l)]; }),
    };
  });
  const actSummary = RM_PILOT_ACTIVITY_ORDER_.map(function (n) { return n + ' ' + (built.counts[n] || 0); }).join(' · ');
  sections.push({
    heading: 'Visits, Revisits, HPOP and VC Done - last ' + RM_PILOT_ACTIVITY_DAYS_ + ' days', subheading: actSummary,
    accent: { fg: '#15803d', headerBg: '#dcfce7', bg: '#f0fdf4' },
    columns: ['Lead ID', 'Done', 'Date', 'Source', 'Stage Now', 'Marked By'],
    rows: built.activities.length ? built.activities.map(function (a) { return [a.lead_id, a.activity, rmPilotShortDateGs_(a.at), a.source, a.stage, a.by]; })
      : [['-', 'None in the last ' + RM_PILOT_ACTIVITY_DAYS_ + ' days', '', '', '', '']],
  });
  return {
    title: 'Your Leads To Action Today',
    region: rmName,
    subtitle: 'Every lead source · ' + built.openCount + ' open lead' + (built.openCount === 1 ? '' : 's') + ' held, ' + due.length + ' need action today',
    kpis: [
      { value: due.length, label: due.length === 1 ? 'Lead To Action' : 'Leads To Action', bg: '#dbeafe', fg: '#2563eb' },
      { value: overdue, label: 'Follow-ups Overdue', bg: '#fee2e2', fg: '#b91c1c' },
      { value: visits, label: 'Visits + Revisits (30 days)', bg: '#dcfce7', fg: '#15803d' },
      { value: virtual, label: 'HPOP + VC (30 days)', bg: '#fef3c7', fg: '#b45309' },
    ],
    action: due.length ? 'Work down the list from the top: overdue follow-ups first, then today\'s, then leads not called yet. Log every call outcome and book the next follow-up.'
      : 'Nothing is due today - every open lead has a follow-up booked ahead or was contacted in the last ' + RM_PILOT_NO_CONTACT_DAYS_ + ' days.',
    sections: sections,
    footerNote: 'Sent only to ' + rmName + ' (pilot). Lists the open leads you hold, every source, that need action today: follow-up overdue or due today, not called yet, ' +
      'or no contact for ' + RM_PILOT_NO_CONTACT_DAYS_ + '+ days with no follow-up booked. Sources in the order Google, Meta, Agency, Magnet, Homesfy, SMS, WebEngage, Portal, ' +
      'Referral, Telecalling, Databank; within each, the highest stage first. The visit section counts every lead you have worked, by whoever marked it done.',
  };
}
function rmPilotSubjectGs_(rmName, dateLabel, preview) {
  return (preview ? '[PREVIEW] ' : '') + '(' + rmName + ') Daily Leads To Action - ' + dateLabel;
}

// True once the owner has approved sending to the RM (script property RM_PILOT_SEND_TO_RM = 'yes'). Unreadable = false (preview).
function rmPilotSendsToRmGs_() {
  try { return String(PropertiesService.getScriptProperties().getProperty(RM_PILOT_SEND_TO_RM_PROP_) || '').trim().toLowerCase() === 'yes'; }
  catch (e) { return false; }
}

// Sends one RM's report. ctx: { data, now, hierarchyData, ledger }. Returns a short outcome string. Throws on a send failure.
function rmPilotSendOneGs_(personName, ctx) {
  const toRm = rmPilotSendsToRmGs_();
  const guardRegion = toRm ? 'rm' : 'preview';
  if (wasChReportSentTodayGs_(RM_PILOT_KIND_, guardRegion, personName)) return 'already sent today';
  const me = lookupRmChain_((ctx.hierarchyData && ctx.hierarchyData.byRmNameLower) || {}, personName);
  const realTo = me && String(me.email || '').trim();
  if (toRm && !realTo) throw new Error(personName + ' has no RM_Hierarchy row with an email');
  const built = rmPilotBuildGs_(personName, ctx.data, ctx.now);
  if (!built.openCount && !built.activities.length) return 'no rows for ' + personName + ' in ' + RM_PILOT_TAB_ + ' - nothing sent';
  const opts = rmPilotReportOptsGs_(personName, built);
  const dateLabel = Utilities.formatDate(ctx.now, 'Asia/Kolkata', 'd MMM yyyy');
  const preview = !toRm || !!TEST_MODE_OVERRIDE_EMAIL_;
  const subject = rmPilotSubjectGs_(personName, dateLabel, preview);
  const to = TEST_MODE_OVERRIDE_EMAIL_ || (toRm ? realTo : opsAlertEmailGs_());
  const day = istDayKeyGs_(ctx.now);
  const leadIds = built.due.map(function (l) { return String(l.lead_id); });
  emailLedgerTrackSendGs_(ctx.ledger, {
    emailId: emailLedgerIdGs_(EMAIL_LEDGER_JOB_RM_PILOT_, day, guardRegion, 'RM', personName, to), job: EMAIL_LEDGER_JOB_RM_PILOT_, dayKey: day,
    region: guardRegion, bucketLabel: personName, primaryRole: 'RM', to: to, cc: '', subject: subject, leadIds: leadIds,
  }, function () {
    return sendGuardedEmailGs_({ to: to, subject: subject, plainBody: plainTextReportGs_(opts), htmlBody: renderOvernightReportEmailHTML_(opts), leadIds: leadIds },
      'send RM pilot report (' + personName + ')');
  });
  markChReportSentGs_(RM_PILOT_KIND_, guardRegion, personName);
  return (preview ? 'preview sent' : 'sent to the RM') + ': ' + built.due.length + ' lead(s) to action, ' + built.activities.length + ' visit/VC event(s)';
}

// Trigger entry point (daily near 09:30 IST) and manual run. Never throws: a failure is logged and ops are alerted.
function sendRmDailyPilot() {
  const now = new Date();
  let data, hierarchyData, ledger = null;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  try {
    data = rmPilotReadTabGs_(ss);
    hierarchyData = withRetry_(function () { return loadRmHierarchyAndEmails_(ss); }, 'loadRmHierarchyAndEmails_ (RM pilot)');
    try { ledger = emailLedgerOpenGs_(ss); } catch (ledgerErr) { Logger.log('RM pilot: email ledger unavailable (' + ledgerErr + ') - sending without it.'); }
  } catch (e) {
    Logger.log('RM pilot: could not read its data: ' + e);
    notifyOpsAlertGs_('RM pilot report FAILED - could not read its data', [String((e && e.message) || e)]);
    return;
  }
  const people = rmPilotPeopleGs_();
  if (!people.length) { Logger.log('RM pilot: script property ' + RM_PILOT_PEOPLE_PROP_ + ' is empty - nobody to send to.'); return; }
  people.forEach(function (personName) {
    try {
      Logger.log('RM pilot (' + personName + '): ' + rmPilotSendOneGs_(personName, { data: data, now: now, hierarchyData: hierarchyData, ledger: ledger }));
    } catch (e) {
      Logger.log('RM pilot report for ' + personName + ' failed: ' + e);
      notifyOpsAlertGs_('RM pilot report ' + (e && e.blockedByGuard ? 'BLOCKED' : 'FAILED') + ' - ' + personName, [String((e && e.message) || e)]);
    }
  });
}
function sendRmDailyPilotNow() { sendRmDailyPilot(); }

// One-time setup - one daily trigger near 09:30 IST. Safe to re-run: deletes its own earlier trigger first.
function setupRmDailyPilotTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sendRmDailyPilot') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sendRmDailyPilot').timeBased().atHour(RM_PILOT_HOUR_).nearMinute(RM_PILOT_MINUTE_).everyDays(1).inTimezone('Asia/Kolkata').create();
  Logger.log('RM pilot trigger installed: sendRmDailyPilot runs daily near ' + RM_PILOT_HOUR_ + ':' + pad2Gs_(RM_PILOT_MINUTE_) + ' IST.');
}
// Stops the pilot: removes its trigger. Nothing else to undo.
function removeRmDailyPilotTrigger() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sendRmDailyPilot') { ScriptApp.deleteTrigger(t); n++; } });
  Logger.log('RM pilot: removed ' + n + ' trigger(s).');
}
