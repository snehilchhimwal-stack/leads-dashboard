/**
 * CycleReport.gs - the daily 16:30 report (Email Operations System, part EO-8).
 * Plan and decisions: docs/_planning/EMAIL_OPS_SYSTEM_AUDIT.md (section 0: D1 - one report to Snehil at 16:30 covering the whole
 * cycle that started at the previous day's 17:00, sent when everything is fine AND when it is not).
 *
 * WHAT IT SAYS. Built only from the evidence the system keeps (EmailLedger.gs): every bucket email of the cycle by job with its final
 * status, what was left out and why, the incidents raised, what needs attention, and whether the 17:00 send is ready. Nothing is guessed:
 * "accepted" means Gmail took the message; delivery and opens cannot be seen from Apps Script, and bounces/replies/the age of the Leads tab are
 * not tracked yet (the report says so instead of implying all-clear on things it cannot see).
 *
 * THE CYCLE. 16:30 of the previous IST day up to the moment of the report - so a 16:30 run covers yesterday's 17:00 send, today's 10:00 and
 * 13:00 emails and the CH-level reports. A manual run at another time shows the last full cycle plus what has happened since.
 *
 * It keeps a run record like the email jobs (the hourly watchdog alerts when it did not run, emailJobScheduleGs_) but does NOT take the script-wide job lock, so it can never make the 17:00 job skip.
 * It sends ONE email to the ops address only (opsAlertEmailGs_), once per day (a re-fire the same day is skipped; sendEmailCycleReportNow()
 * sends again on purpose).
 */

// Read-only helper FIRST in the file (the editor's Run button has run the previously selected function before - see HANDOVER).
// Logs the report as it would be sent right now. Sends nothing, writes nothing.
function showEmailCycleReportNow() {
  const built = buildEmailCycleReportGs_(SpreadsheetApp.getActiveSpreadsheet(), new Date());
  Logger.log(built.subject);
  Logger.log(built.plainBody);
}

const CYCLE_REPORT_JOB_ = 'sendEmailCycleReport';
const CYCLE_REPORT_HOUR_ = 16;   // IST
const CYCLE_REPORT_MINUTE_ = 30; // IST
const CYCLE_REPORT_SENT_PROPERTY_ = 'EMAIL_CYCLE_REPORT_SENT_DAY';
const CYCLE_REPORT_MAX_ROWS_ = 30; // per table, so a bad day cannot make the report unreadable
// One row per IST day, upserted by the report: the day's numbers (numerators; the report email carries the rates) for tracking over time.
const CYCLE_REPORT_DAILY_SHEET_ = 'Daily_Report';
const CYCLE_REPORT_DAILY_HEADERS_ = ['report_day', 'sent_at', 'window_start', 'window_end', 'planned', 'accepted', 'skipped', 'failed', 'unconfirmed', 'blocked',
  'unfinished', 'leads_sent', 'bounced', 'replied', 'leads_left_out', 'regions_skipped', 'incidents', 'serious_incidents', 'all_clear', 'leads_freshness', 'leads_age_hours'];
const CYCLE_REPORT_DAILY_TEXT_COLUMNS_ = [1]; // report_day kept as plain text
const CYCLE_REPORT_JOB_ORDER_ = ['allIssues17', 'chLevel17', 'morning10', 'chLevel10', 'followup13'];

// 16:30 of the previous IST day -> now. Before today's 16:30 the cycle that just ended is the one before, so the window reaches one day further back.
// CR-1 (audit 2026-10-13): the nearMinute(30) trigger can fire from 16:15, and a run before 16:30 used to take YESTERDAY's 16:30 as its boundary - a ~48 h window and
// the wrong 17:00 day for the follow-up tracker, kept for the day by the once-a-day guard. From CYCLE_REPORT_EARLY_MINUTES_ before 16:30 the run IS today's report, so
// today's 16:30 is the boundary. `boundary` = the 16:30 that ends this cycle (the scheduled run's window stops there - CR-2, buildEmailCycleReportGs_).
const CYCLE_REPORT_EARLY_MINUTES_ = 30;
function cycleReportWindowGs_(now) {
  const dayMs = 24 * 3600 * 1000;
  const todayAt = new Date(istDayKeyGs_(now) + 'T' + pad2Gs_(CYCLE_REPORT_HOUR_) + ':' + pad2Gs_(CYCLE_REPORT_MINUTE_) + ':00+05:30');
  const lastBoundary = now.getTime() >= todayAt.getTime() - CYCLE_REPORT_EARLY_MINUTES_ * 60000 ? todayAt : new Date(todayAt.getTime() - dayMs);
  return { start: new Date(lastBoundary.getTime() - dayMs), end: now, boundary: lastBoundary };
}

// [start, end): start inclusive, end EXCLUSIVE (2026-10-16, observation O1) - with both ends inclusive a row at exactly 16:30:00.000 counted in two consecutive reports.
function cycleReportInWindowGs_(value, win) {
  return value instanceof Date && value.getTime() >= win.start.getTime() && value.getTime() < win.end.getTime();
}

// "6 of 7 (86%)" - the numerator and denominator are always shown.
function cycleRateGs_(n, d) { return d > 0 ? n + ' of ' + d + ' (' + Math.round(100 * n / d) + '%)' : 'n/a'; }

// Pure: the numbers and lists of the report. input = { ledgerRows, exclusionRows, incidentRows, window, configProblems, freshness, jobProblems, audits }
// (jobProblems / audits feed the daily checklist, DailyChecklist.gs - optional; followupLog, the cycle day's AllIssues_Log buckets or null when unreadable, feeds the
// follow-up tracker, FollowupTracker.gs - optional; reroutes, the Email_Reroutes rows, tells which bounces were handled - EmailReroute.gs, optional).
// A bounce is HANDLED when its email was re-sent to the person next in the hierarchy (an ACCEPTED 'RR|<email id>' ledger row) or only a Cc address bounced.
function cycleReportDataGs_(input) {
  const win = input.window;
  const ledger = (input.ledgerRows || []).filter(function (r) { return cycleReportInWindowGs_(r.planned_at, win); });
  const exclusions = (input.exclusionRows || []).filter(function (r) { return cycleReportInWindowGs_(r.recorded_at, win); });
  const incidents = (input.incidentRows || []).filter(function (r) { return cycleReportInWindowGs_(r.detected_at, win); });

  const newCounts = function () { return { planned: 0, accepted: 0, skipped: 0, failed: 0, unconfirmed: 0, blocked: 0, unfinished: 0, leadsSent: 0 }; };
  const byJob = {};
  const totals = newCounts();
  const attention = [];
  // Bounce/reply evidence from the daily sweep (EmailSweep.gs): only for emails Gmail accepted (or may have accepted).
  // checkFailed (CR-3, audit 2026-10-13): the sweep looked but its bounce search failed ('UNKNOWN (...)') - shown apart from "not checked yet", which it is not.
  const sweep = { bounced: 0, rerouted: 0, replied: 0, noBounce: 0, notSwept: 0, checkFailed: 0, lastSweep: null, replies: [] };
  const rerouteRows = input.reroutes || [];
  const rrById = {}, ccOnlyById = {};
  ledger.forEach(function (r) { if (r.job === 'reroute') rrById[r.email_id] = r; });
  rerouteRows.forEach(function (e) { if (/^cc only( \||$)/.test(String(e.note || '')) && e.source_email_id) ccOnlyById[e.source_email_id] = e; });
  ledger.forEach(function (r) {
    const job = String(r.job || '');
    const c = byJob[job] = byJob[job] || newCounts();
    const status = String(r.status || '');
    [c, totals].forEach(function (t) {
      t.planned++;
      if (status === 'ACCEPTED') { t.accepted++; t.leadsSent += Number(r.leads_sent) || 0; }
      else if (status === 'SKIPPED') t.skipped++;
      else if (status === 'FAILED') t.failed++;
      else if (status === 'UNCONFIRMED') t.unconfirmed++;
      else if (status === 'BLOCKED') t.blocked++;
      else t.unfinished++; // PLANNED / ATTEMPTING / anything unexpected: the run ended without a final status
    });
    if (status === 'ACCEPTED' || status === 'UNCONFIRMED') {
      const bs = String(r.bounce_status || ''), rs = String(r.reply_status || '');
      if (/^BOUNCED/.test(bs)) {
        sweep.bounced++;
        const rr = rrById['RR|' + r.email_id];
        const resent = !!(rr && String(rr.status) === 'ACCEPTED');
        if (resent || ccOnlyById[r.email_id]) {
          sweep.rerouted++;
          attention.push({ job: job, region: r.region, bucket: r.bucket_label || r.to, status: 'BOUNCED - RE-ROUTED', reason: (resent
            ? 'a delivery-failure message came back (' + bs + '); the email was re-sent to ' + rr.to
            : 'only a Cc address bounced (' + bs + '); the To recipient received it') + ' - fix the address in Manager_Directory' });
        } else {
          attention.push({ job: job, region: r.region, bucket: r.bucket_label || r.to, status: 'BOUNCED', reason: 'Gmail accepted it but a delivery-failure message came back (' + bs + ') - the recipient did not get it' });
        }
      } else if (bs === 'NO_BOUNCE_SEEN') sweep.noBounce++;
      else if (/^UNKNOWN/.test(bs)) sweep.checkFailed++;
      else sweep.notSwept++;
      if (/^REPLIED/.test(rs)) { sweep.replied++; sweep.replies.push({ job: job, region: r.region, bucket: r.bucket_label || r.to, status: rs }); }
      if (r.swept_at instanceof Date && (!sweep.lastSweep || r.swept_at.getTime() > sweep.lastSweep.getTime())) sweep.lastSweep = r.swept_at;
    }
    if (status !== 'ACCEPTED' && status !== 'SKIPPED') {
      attention.push({ job: job, region: r.region, bucket: r.bucket_label || r.to, status: status || '(blank)', reason: String(r.status_reason || (status === 'PLANNED' || status === 'ATTEMPTING' ? 'the run ended without a final result - the outcome is unknown' : '')) });
    }
  });

  const reasonCounts = {};
  let leadsLeftOut = 0, regionsSkipped = 0;
  exclusions.forEach(function (r) {
    if (r.kind === 'region') regionsSkipped++; else leadsLeftOut++;
    const key = String(r.reason || '(no reason)').replace(/\d+/g, '#').slice(0, 90);
    const e = reasonCounts[key] = reasonCounts[key] || { reason: key, leads: 0, regions: 0 };
    if (r.kind === 'region') e.regions++; else e.leads++;
  });
  const reasons = Object.keys(reasonCounts).map(function (k) { return reasonCounts[k]; }).sort(function (a, b) { return (b.leads + b.regions) - (a.leads + a.regions); });

  const bySeverity = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  incidents.forEach(function (r) { if (bySeverity[r.severity] !== undefined) bySeverity[r.severity]++; });
  const serious = incidents.filter(function (r) { return r.severity !== 'LOW'; });
  const heldNow = (input.incidentRows || []).filter(function (r) { return r.notification === 'HELD'; }).length;

  const fr = input.freshness || null;
  if (fr && (fr.level === 'AMBER' || fr.level === 'RED')) {
    attention.push({ job: '-', region: '-', bucket: 'Leads tab', status: 'LEADS ' + fr.level, reason: fr.text });
  }
  const attemptable = totals.planned - totals.skipped;
  const allClear = totals.planned > 0 && attention.length === 0 && serious.length === 0;
  const data = {
    cycle: win, totals: totals, byJob: byJob, attention: attention, exclusions: { leads: leadsLeftOut, regions: regionsSkipped, reasons: reasons },
    incidents: incidents, bySeverity: bySeverity, seriousIncidents: serious.length, heldNow: heldNow, configProblems: input.configProblems || [],
    attemptable: attemptable, allClear: allClear, empty: totals.planned === 0, sweep: sweep, freshness: fr, checklist: null, followups: null,
    reroutes: rerouteRows.filter(function (e) { return typeof emailRerouteIsActiveGs_ === 'function' && emailRerouteIsActiveGs_(e, win.end.getTime()); }),
  };
  // The follow-up tracker (EO-7) - fail-open like the checklist. Only when the caller supplied the log (undefined = not asked; null = could not be read).
  if (typeof followupTrackerGs_ === 'function' && input.followupLog !== undefined) {
    const cycleDay = istDayKeyGs_(win.start);
    try {
      data.followups = input.followupLog === null ? { cycleDay: cycleDay, rows: [], counts: null, attention: [], unreadable: true }
        : followupTrackerGs_({ cycleDay: cycleDay, logRows: input.followupLog, ledgerRows: ledger, now: win.end });
    } catch (e) { Logger.log('Follow-up tracker not built - the report is NOT affected: ' + e); }
  }
  // The daily checklist A-K (EO-6) - fail-open: a problem in it only means the report has no checklist section.
  if (typeof dailyChecklistGs_ === 'function') {
    try { data.checklist = dailyChecklistGs_({ data: data, jobProblems: input.jobProblems === undefined ? null : input.jobProblems, audits: input.audits || {} }); } catch (e) { Logger.log('Daily checklist not built - the report is NOT affected: ' + e); }
  }
  return data;
}

// Pure: { subject, html, plainBody } from the data.
function cycleReportRenderGs_(data, now) {
  const t = data.totals;
  const fmt = function (d) { return Utilities.formatDate(d, 'Asia/Kolkata', 'd MMM HH:mm'); };
  const needs = data.attention.length + data.seriousIncidents;
  const dateLabel = Utilities.formatDate(now, 'Asia/Kolkata', 'd MMM yyyy');
  // 2026-11-26 (user request): an email that was deliberately not sent (SKIPPED - e.g. a 13:00 reply with nothing left unresolved) is
  // not counted against Gmail. "93 of 97 accepted" read as 4 failures; it is now "93 of 93 accepted, 4 had nothing to send".
  const sentPart = t.accepted + ' of ' + data.attemptable + ' emails accepted by Gmail' + (t.skipped ? ', ' + t.skipped + ' had nothing to send' : '');
  const subject = 'Email Ops cycle report ' + dateLabel + ': ' + (data.empty ? 'no emails recorded in this cycle'
    : data.allClear ? 'all clear (' + sentPart + ')'
    : needs + ' need attention (' + sentPart + ')');

  const sections = [];
  const jobRows = CYCLE_REPORT_JOB_ORDER_.concat(Object.keys(data.byJob).filter(function (j) { return CYCLE_REPORT_JOB_ORDER_.indexOf(j) === -1; }))
    .filter(function (j) { return data.byJob[j]; })
    .map(function (j) {
      const c = data.byJob[j];
      return [EMAIL_LEDGER_JOB_LABELS_[j] || j, c.planned, c.accepted, c.skipped, c.failed, c.unconfirmed, c.blocked, c.unfinished, c.leadsSent];
    });
  if (jobRows.length) {
    jobRows.push(['All emails', t.planned, t.accepted, t.skipped, t.failed, t.unconfirmed, t.blocked, t.unfinished, t.leadsSent]);
    sections.push({
      heading: 'What went out', subheading: 'Accepted = Gmail took the message (delivery and opens cannot be seen from here). Skipped = nothing to send. Unfinished = the run ended without a result.',
      columns: ['Email', 'Planned', 'Accepted', 'Skipped', 'Failed', 'Unconfirmed', 'Blocked', 'Unfinished', 'Leads sent'], rows: jobRows,
    });
  }
  if (jobRows.length) {
    const sw = data.sweep;
    sections.push({
      heading: 'Bounces and replies', subheading: sw.lastSweep ? 'Checked by the sweep at ' + fmt(sw.lastSweep) + ' IST. "No bounce found" is NOT proof of delivery.' : 'The bounce/reply sweep has not run for these emails yet.',
      columns: ['What', 'Emails'],
      rows: [['Bounced (accepted by Gmail, then a delivery-failure message came back)', sw.bounced], ['...of which re-routed to the next person in the hierarchy', sw.rerouted], ['Replies received', sw.replied], ['No bounce found', sw.noBounce], ['Check failed (the bounce search failed - looked at again by the next check)', sw.checkFailed], ['Not checked yet', sw.notSwept]],
    });
    if (data.reroutes.length) {
      sections.push({
        heading: 'Re-routed addresses in force (' + data.reroutes.length + ')', accent: { fg: '#b45309', headerBg: '#fef3c7', bg: '#fffbeb' },
        subheading: 'Every email to the address on the left goes to the person on the right until the date shown (then the address is tried again). Fix the address in Manager_Directory to end it sooner.',
        columns: ['Bounced address', 'Now goes to', 'Since (IST)', 'Until', 'Why'],
        rows: data.reroutes.slice(0, CYCLE_REPORT_MAX_ROWS_).map(function (e) {
          const reviewed = (data.rerouteReview || []).filter(function (p) { return p.action !== 'end' && emailRerouteLowerGs_(p.entry.dead_email) === emailRerouteLowerGs_(e.dead_email); })[0];
          return [(e.dead_name ? e.dead_name + ' ' : '') + e.dead_email, (e.new_name ? e.new_name + ' ' : '') + e.new_email + (e.via === 'ops fallback' ? ' (nobody above on record)' : ''), fmt(e.created_at), Utilities.formatDate(reviewed && reviewed.newExpires ? reviewed.newExpires : e.expires_at, 'Asia/Kolkata', 'd MMM'), reviewed ? reviewed.reason : (e.note || e.source_job || '')];
        }),
      });
    }
    const endedToday = data.reroutesEndedToday || (data.rerouteReview || []).filter(function (p) { return p.action === 'end'; });
    if (endedToday.length) {
      const allFromThisReview = endedToday.every(function (p) { return !p.earlier; });
      sections.push({
        heading: 'Re-routes ended today (' + endedToday.length + ')',
        subheading: allFromThisReview ? 'Checked at this report: no open lead is left under the person\u2019s name and nobody reports to them, so nothing is addressed to them any more.'
          : 'Ended today, at this report or earlier by hand. The daily review ends one when no open lead is left under the person\u2019s name and nobody reports to them.',
        columns: ['Bounced address', 'Went to', 'Since (IST)', 'Why ended'],
        rows: endedToday.slice(0, CYCLE_REPORT_MAX_ROWS_).map(function (p) {
          const e = p.entry;
          return [(e.dead_name ? e.dead_name + ' ' : '') + e.dead_email, (e.new_name ? e.new_name + ' ' : '') + e.new_email, fmt(e.created_at), p.reason];
        }),
      });
    }
    if (sw.replies.length) {
      sections.push({
        heading: 'Replies received (' + sw.replied + ')', columns: ['Email', 'Region', 'Bucket / recipient', 'Replies'],
        rows: sw.replies.slice(0, CYCLE_REPORT_MAX_ROWS_).map(function (x) { return [EMAIL_LEDGER_JOB_LABELS_[x.job] || x.job, x.region, x.bucket, x.status]; }),
      });
    }
  }
  if (data.attention.length) {
    sections.push({
      heading: 'Needs attention (' + data.attention.length + ')', accent: { fg: '#dc2626', headerBg: '#fee2e2', bg: '#fef2f2' },
      columns: ['Email', 'Region', 'Bucket / recipient', 'Status', 'Why'],
      rows: data.attention.slice(0, CYCLE_REPORT_MAX_ROWS_).map(function (a) { return [EMAIL_LEDGER_JOB_LABELS_[a.job] || a.job, a.region, a.bucket, a.status, a.reason]; }),
      subheading: data.attention.length > CYCLE_REPORT_MAX_ROWS_ ? 'First ' + CYCLE_REPORT_MAX_ROWS_ + ' of ' + data.attention.length + ' - see Email_Ledger for the rest.' : '',
    });
  }
  if (data.exclusions.reasons.length) {
    sections.push({
      heading: 'Left out of emails', subheading: data.exclusions.leads + ' lead(s) and ' + data.exclusions.regions + ' region run(s) were left out on purpose, each with a reason (Email_Ledger_Exclusions).',
      columns: ['Reason', 'Leads', 'Regions'], rows: data.exclusions.reasons.slice(0, CYCLE_REPORT_MAX_ROWS_).map(function (e) { return [e.reason, e.leads, e.regions]; }),
    });
  }
  if (data.incidents.length) {
    sections.push({
      heading: 'Incidents in this cycle (' + data.incidents.length + ')', subheading: 'CRITICAL ' + data.bySeverity.CRITICAL + ' | HIGH ' + data.bySeverity.HIGH + ' | MEDIUM ' + data.bySeverity.MEDIUM + ' | LOW ' + data.bySeverity.LOW + ' (Incident_Log)',
      columns: ['Time (IST)', 'Severity', 'Job', 'What', 'You were told'],
      rows: data.incidents.slice(0, CYCLE_REPORT_MAX_ROWS_).map(function (i) { return [fmt(i.detected_at), i.severity, i.job || '-', i.subject, i.notification + (i.notified_at instanceof Date ? ' ' + fmt(i.notified_at) : '')]; }),
    });
  }
  if (data.followups && typeof followupTrackerSectionsGs_ === 'function') followupTrackerSectionsGs_(data.followups).forEach(function (sec) { sections.push(sec); });
  if (data.checklist && typeof dailyChecklistSectionGs_ === 'function') sections.push(dailyChecklistSectionGs_(data.checklist));
  sections.push({
    heading: 'Ready for 17:00?', columns: ['Check', 'Result'],
    rows: [
      ['Recipient addresses resolve', data.configProblems.length ? data.configProblems.length + ' problem(s): ' + data.configProblems.map(function (p) { return p.detail; }).join(' | ') : 'OK'],
      ['Alerts waiting to be sent', data.heldNow ? data.heldNow + ' held alert(s) - a job may have been killed; the watchdog releases them' : 'none'],
      ['Leads tab freshness', data.freshness ? data.freshness.text : 'not checked'],
      ['Not tracked yet', (data.sweep.lastSweep ? '' : 'bounces and replies (the 15:30 sweep has not run yet); ') + 'delivery and opens cannot be seen from Apps Script'],
    ],
  });

  const opts = {
    title: 'Email Operations - Daily Cycle Report', regionLabel: 'Whole cycle: ' + fmt(data.cycle.start) + ' to ' + fmt(data.cycle.end) + ' IST',
    subtitle: data.empty ? 'No emails were recorded in this cycle.' : 'Email execution: ' + cycleRateGs_(t.accepted, data.attemptable) + ' accepted by Gmail (accepted / planned minus skipped).',
    kpis: [
      { value: t.planned, label: 'Emails planned', bg: '#dbeafe', fg: '#2563eb' },
      { value: t.accepted, label: 'Accepted by Gmail', bg: '#d1fae5', fg: '#059669' },
      { value: data.attention.length, label: 'Need attention', bg: data.attention.length ? '#fee2e2' : '#f3f4f6', fg: data.attention.length ? '#dc2626' : '#6b7280' },
      { value: data.incidents.length, label: 'Incidents', bg: data.seriousIncidents ? '#fef3c7' : '#f3f4f6', fg: data.seriousIncidents ? '#b45309' : '#6b7280' },
    ],
    action: data.empty ? 'No ledger rows fall in this cycle. If emails were expected, check that the ledger tabs exist and that the jobs ran (showEmailJobRunsNow).'
      : data.allClear ? 'Nothing to do - every planned email reached a final result and no incident needed you.'
      : 'Look at the "Needs attention" and "Incidents" tables below; errors are emailed separately as they happen, after the rest of the run is confirmed sent.',
    sections: sections,
    footerNote: 'Numbers come from Email_Ledger, Email_Ledger_Exclusions and Incident_Log. This report is sent to you only.',
  };
  return { subject: subject, html: renderOvernightReportEmailHTML_(opts), plainBody: plainTextReportGs_(opts) };
}

// How fresh the Leads tab looks now: { level: GREEN|AMBER|RED|UNKNOWN, ageHours, newest, text }. UNKNOWN (never a guess) when the tab cannot be read.
// P3 (2026-12-11): leadsTab, when given, is the leads tab already read by this run (the re-route review) and is reused. Otherwise only the header row and the
// lead_assigned_at column are read - the only column this needs - instead of the whole tab. Same answer: the copies readLeadsTab_ leaves out are older
// copies of a lead, never its newest assignment.
function cycleLeadsFreshnessGs_(ss, now, leadsTab) {
  try {
    const leads = leadsTab || cycleLeadsAssignedAtColumnGs_(ss);
    const fresh = leadsFreshnessFromRowsGs_(leads.colIndex, leads.dataRows, now);
    const problem = leadsPartsProblemGs_(leadsPartsStatusGs_(ss, now)); // leads import v10: the other tabs of the import
    if (problem) {
      fresh.text += '. Also late or missing: ' + problem;
      if (fresh.level === 'GREEN') fresh.level = 'AMBER';
    }
    return fresh;
  } catch (e) {
    return { level: 'UNKNOWN', ageHours: null, newest: null, text: 'UNKNOWN: the Leads tab could not be read (' + String((e && e.message) || e) + ')' };
  }
}

// { colIndex, dataRows } holding only the lead_assigned_at column of the leads tab (column 0 of each row). Throws when the tab or the column is missing.
function cycleLeadsAssignedAtColumnGs_(ss) {
  const tabName = resolveTabName_(ss);
  const src = ss.getSheetByName(tabName);
  if (!src) throw new Error('Tab "' + tabName + '" not found.');
  return withRetry_(function () {
    const lastRow = src.getLastRow(), lastCol = src.getLastColumn();
    if (lastRow < 3) return { colIndex: {}, dataRows: [] };
    const ci = buildColIndex_(src.getRange(2, 1, 1, lastCol).getValues()[0]);
    const col = ci.lead_assigned_at;
    if (col === undefined) throw new Error('no lead_assigned_at column');
    let rows = src.getRange(3, col + 1, lastRow - 2, 1).getValues();
    // 2026-12-19 (phase A): Pipeline rows (leads import v6/v7) are not counted - the report counts the 7-day rows, as before.
    if (ci.row_scope !== undefined && ci.row_scope !== -1) {
      const scope = src.getRange(3, ci.row_scope + 1, lastRow - 2, 1).getValues();
      // 2026-12-22 (leads import v8): only '7 days' / blank rows - v8's Unassigned and Meta pool rows are not assignments either.
      rows = rows.filter(function (r, i) { const v = String(scope[i][0] == null ? '' : scope[i][0]).trim().toLowerCase(); return v === '' || v === '7 days'; });
    }
    return { colIndex: { lead_assigned_at: 0 }, dataRows: rows };
  }, 'cycleLeadsAssignedAtColumnGs_');
}

// Upserts the day's row in Daily_Report (fail-open: the report email never depends on it). TEST MODE writes nothing.
function cycleReportRecordDailyGs_(ss, data, now) {
  if (TEST_MODE_OVERRIDE_EMAIL_) return;
  try {
    const sheet = emailLedgerEnsureSheetGs_(ss, CYCLE_REPORT_DAILY_SHEET_, CYCLE_REPORT_DAILY_HEADERS_, CYCLE_REPORT_DAILY_TEXT_COLUMNS_);
    const t = data.totals, fr = data.freshness;
    const day = istDayKeyGs_(now);
    const row = [day, now, data.cycle.start, data.cycle.end, t.planned, t.accepted, t.skipped, t.failed, t.unconfirmed, t.blocked, t.unfinished, t.leadsSent,
      data.sweep.bounced, data.sweep.replied, data.exclusions.leads, data.exclusions.regions, data.incidents.length, data.seriousIncidents, data.allClear ? 'yes' : 'no',
      fr ? fr.level : 'not checked', fr && fr.ageHours !== null ? Math.round(fr.ageHours * 10) / 10 : ''];
    const last = sheet.getLastRow();
    if (last >= 2 && emailLedgerDayKeyOfGs_(sheet.getRange(last, 1, 1, 1).getValue()) === day) {
      writeUnlessTestModeGs_(function () { sheet.getRange(last, 1, 1, row.length).setValues([row]); }, 'update the Daily_Report row');
    } else {
      emailLedgerAppendBlockGs_(sheet, [row], function (probe) { return emailLedgerDayKeyOfGs_(probe) === day; }, 'append the Daily_Report row');
    }
  } catch (e) {
    Logger.log('Daily_Report row not written - the report email is NOT affected: ' + e);
  }
}

// The Email_Reroutes rows (EmailReroute.gs), [] when that file is not installed or the tab cannot be read - the report then simply lists no re-routes.
// B3 (2026-12-11): every re-route ENDED today (IST), not only the ones this report's own review ended - a hand run of reviewEmailReroutesNow before
// 16:30, or endAllEmailReroutesNow, ends rows the 16:30 review then never sees. This review's own ends come first, with their reason; a row ended
// earlier today is marked `earlier` and takes its reason from its note's last entry when that entry is today's, else "ended by hand". Pure.
function cycleReportReroutesEndedTodayGs_(review, rows, now) {
  const out = (review || []).filter(function (p) { return p.action === 'end'; }).map(function (p) { return { entry: p.entry, reason: p.reason }; });
  const seen = {};
  out.forEach(function (p) { seen[p.entry.rowNo] = true; });
  const today = istDayKeyGs_(now);
  const stamp = Utilities.formatDate(now, 'Asia/Kolkata', 'd MMM') + ': ';
  (rows || []).forEach(function (e) {
    if (seen[e.rowNo] || String(e.status || '').trim().toUpperCase() !== 'ENDED' || !(e.expires_at instanceof Date) || istDayKeyGs_(e.expires_at) !== today) return;
    const last = String(e.note || '').split(' | ').pop();
    out.push({ entry: e, reason: last.indexOf(stamp) === 0 ? last.slice(stamp.length) : 'ended by hand', earlier: true });
  });
  return out;
}

function cycleReportRerouteRowsGs_(ss) {
  try { return typeof emailRerouteReadEntriesGs_ === 'function' ? emailRerouteReadEntriesGs_(ss) : []; } catch (e) { return []; }
}

// The watchdog's view of today's runs (emailJobProblemsGs_), or null when it cannot be read - the checklist then says so instead of guessing.
function cycleReportJobProblemsGs_(now) {
  try { return emailJobProblemsGs_(now); } catch (e) { return null; }
}

// The last result of each silent audit (OpsAudit.gs), for the checklist: { morning, followup, allIssues } - each a record or null.
function cycleReportAuditsGs_() {
  const out = {};
  if (typeof OPS_AUDIT_SPECS_ === 'undefined' || typeof opsAuditReadRecordGs_ !== 'function') return out;
  Object.keys(OPS_AUDIT_SPECS_).forEach(function (k) { out[k] = opsAuditReadRecordGs_(OPS_AUDIT_SPECS_[k]); });
  return out;
}

// Reads the three evidence tabs and builds the report for `now`. Pure apart from reading the spreadsheet.
// opts.scheduled (the daily trigger): the window stops at the 16:30 boundary - CR-2 (audit 2026-10-13): a trigger that fires after 16:30 (up to 16:45) overlaps the
// 17:00 job, whose rows planned after 16:30 were counted in today's report AND tomorrow's. A manual run still shows everything up to the moment it runs.
function buildEmailCycleReportGs_(ss, now, opts) {
  const win = cycleReportWindowGs_(now);
  if (opts && opts.scheduled && win.end.getTime() > win.boundary.getTime()) win.end = win.boundary;
  const startKey = istDayKeyGs_(win.start);
  const rerouteRows = cycleReportRerouteRowsGs_(ss);
  const data = cycleReportDataGs_({
    window: win,
    ledgerRows: emailLedgerReadRowsGs_(ss.getSheetByName(EMAIL_LEDGER_SHEET_), EMAIL_LEDGER_HEADERS_, startKey),
    exclusionRows: emailLedgerReadRowsGs_(ss.getSheetByName(EMAIL_LEDGER_EXCLUSIONS_SHEET_), EMAIL_LEDGER_EXCLUSION_HEADERS_, startKey),
    incidentRows: emailLedgerReadRowsGs_(ss.getSheetByName(EMAIL_INCIDENT_LOG_SHEET_), EMAIL_INCIDENT_HEADERS_, startKey),
    configProblems: typeof emailConfigProblemsGs_ === 'function' ? emailConfigProblemsGs_() : [],
    freshness: cycleLeadsFreshnessGs_(ss, now, opts && opts.leadsTab),
    jobProblems: cycleReportJobProblemsGs_(now),
    audits: cycleReportAuditsGs_(),
    followupLog: typeof followupTrackerReadLogGs_ === 'function' ? followupTrackerReadLogGs_(ss, startKey) : undefined,
    reroutes: rerouteRows,
  });
  data.rerouteReview = (opts && opts.rerouteReview) || []; // the daily re-route review that ran just before (EmailReroute.gs) - renewed / kept / ended
  data.reroutesEndedToday = cycleReportReroutesEndedTodayGs_(data.rerouteReview, rerouteRows, now);
  const rendered = cycleReportRenderGs_(data, now);
  rendered.data = data;
  return rendered;
}

// The real run. opts.now (tests), opts.force (skip the once-a-day guard), opts.scheduled (the trigger: the window stops at 16:30 - CR-2).
function sendEmailCycleReport_(opts) {
  const o = opts || {};
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = o.now || new Date();
  const day = istDayKeyGs_(now);
  if (!o.force && !TEST_MODE_OVERRIDE_EMAIL_) {
    let sentDay = '';
    try { sentDay = PropertiesService.getScriptProperties().getProperty(CYCLE_REPORT_SENT_PROPERTY_) || ''; } catch (e) { sentDay = ''; }
    if (sentDay === day) { Logger.log('Cycle report for ' + day + ' was already sent today - not sending again (use sendEmailCycleReportNow to send it on purpose).'); return null; }
  }
  // 2026-12-09: the daily re-route review (EmailReroute.gs) - renews the re-routes of people who still have leads, ends the rest - BEFORE the report is built, so it shows
  // the result. Never throws; in TEST MODE it only reports what it would do.
  // P3 (2026-12-11): the review reads the leads tab only when a re-route is active; the freshness line then reuses that read instead of reading it again.
  let leadsTab = null;
  const readLeadsOnce = function () { if (!leadsTab) leadsTab = readLeadsTab_(ss); return leadsTab; };
  const rerouteReview = typeof emailRerouteDailyReviewGs_ === 'function' ? emailRerouteDailyReviewGs_(ss, now, readLeadsOnce) : [];
  const built = buildEmailCycleReportGs_(ss, now, { scheduled: !!o.scheduled, rerouteReview: rerouteReview, leadsTab: leadsTab });
  const to = TEST_MODE_OVERRIDE_EMAIL_ || opsAlertEmailGs_();
  sendGuardedEmailGs_({ to: to, subject: (TEST_MODE_OVERRIDE_EMAIL_ ? '[TEST MODE] ' : '') + built.subject, plainBody: built.plainBody, htmlBody: built.html }, 'send the 16:30 cycle report');
  if (!TEST_MODE_OVERRIDE_EMAIL_) {
    try { PropertiesService.getScriptProperties().setProperty(CYCLE_REPORT_SENT_PROPERTY_, day); } catch (e2) { Logger.log('Could not record the cycle report as sent (it may be sent twice today): ' + e2); }
  }
  cycleReportRecordDailyGs_(ss, built.data, now);
  if (typeof dailyChecklistRecordGs_ === 'function') dailyChecklistRecordGs_(ss, built.data.checklist, now);
  if (typeof followupTrackerRecordGs_ === 'function') followupTrackerRecordGs_(ss, built.data.followups, now);
  // EL-6 (audit 2026-10-13): retention for Incident_Log, Email_Reroutes and this report's own tabs (EmailLedger.gs) - once a day, after the email; fail-open per tab.
  if (typeof pruneEmailOpsTabsGs_ === 'function') { try { pruneEmailOpsTabsGs_(ss, now); } catch (e3) { Logger.log('Email Ops retention not run - the report is NOT affected: ' + e3); } }
  Logger.log('Cycle report sent: ' + built.subject);
  return built;
}

// Trigger entry point: the run record (so the watchdog sees it) but deliberately NOT the script-wide job lock - a nearMinute(30) trigger can fire from 16:15 to 16:45,
// and holding the lock while the 17:00 job (which can fire from 16:45) starts would make the primary send skip. The report only reads, plus its own Daily_Report row.
// A crash alerts ops before re-throwing - same shape as the email jobs.
function sendEmailCycleReport() {
  runEmailJobTrackedGs_(CYCLE_REPORT_JOB_, function () {
    // 2026-12-11 (backstop plan, part 2): first, before the 17:00 report, warn about any RM whose leads would go to the
    // "Unmatched RMs (backstop)" email. Fail-soft (warnUnmatchedRmsGs_ never throws) - the cycle report goes out either way.
    warnUnmatchedRmsGs_(SpreadsheetApp.getActiveSpreadsheet(), 'before the 17:00 report');
    try {
      sendEmailCycleReport_({ scheduled: true });
    } catch (e) {
      notifyOpsAlertGs_('sendEmailCycleReport crashed - the 16:30 cycle report was NOT sent', ['Error: ' + (e && e.stack ? e.stack : e)], { immediate: true });
      throw e;
    }
  });
}

// Sends the report again on purpose (ignores the once-a-day guard).
function sendEmailCycleReportNow() {
  runEmailJobTrackedGs_(CYCLE_REPORT_JOB_, function () { sendEmailCycleReport_({ force: true }); });
}

// One-time setup - ONE daily trigger near 16:30 IST. Safe to re-run: deletes its own earlier trigger first.
function setupEmailCycleReportTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendEmailCycleReport') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sendEmailCycleReport')
    .timeBased()
    .atHour(CYCLE_REPORT_HOUR_)
    .nearMinute(CYCLE_REPORT_MINUTE_)
    .everyDays(1)
    .inTimezone('Asia/Kolkata')
    .create();
  Logger.log('Email cycle report trigger installed - runs daily near ' + CYCLE_REPORT_HOUR_ + ':' + pad2Gs_(CYCLE_REPORT_MINUTE_) + ' IST.');
}

// =====================================================================================================================================
// LEAD HIGHLIGHT SUMMARY (2026-12-16, user request) - one email to the ops address (opsAlertEmailGs_) at 18:30 IST: how many leads each
// RM had highlighted in yesterday's 17:00 email, today's 10:00 email and today's 13:00 email, region-wise by Cluster Head, then RH, TM,
// A1 and each RM; plus how many leads were CARRIED FORWARD (in yesterday's 17:00 AND today's 10:00 = not moved by 10:00; in 10:00 AND
// 13:00 = not moved by 13:00). Loan and Pre Sales leads are left out (the RM's RM_Hierarchy team). sendLeadHighlightSummaryNow() sends it
// at any time with whatever has been sent so far (a missing email is shown as "not sent yet").
//
// Evidence: the Email_Ledger bucket emails only (jobs allIssues17 / morning10 / followup13, status ACCEPTED = Gmail took it) and their
// lead_ids_json. A lead's RM is read from today's leads tab (a lead held by two RMs counts under each); a lead no longer in the tab is
// counted under "Not in the leads tab now". Totals at each level count distinct leads. Read-only apart from the one email.
// =====================================================================================================================================
const LEAD_HIGHLIGHT_JOB_ = 'sendLeadHighlightSummary';
const LEAD_HIGHLIGHT_HOUR_ = 18;   // IST
const LEAD_HIGHLIGHT_MINUTE_ = 30; // IST
const LEAD_HIGHLIGHT_SENT_PROPERTY_ = 'LEAD_HIGHLIGHT_SUMMARY_SENT_DAY';
const LEAD_HIGHLIGHT_EXCLUDED_TEAMS_ = ['loan', 'pre sales'];
const LEAD_HIGHLIGHT_SLOTS_ = [
  { key: 's17', bit: 1, job: 'allIssues17', label: '17:00 (yesterday)', dayOffset: -1 },
  { key: 's10', bit: 2, job: 'morning10', label: '10:00 (today)', dayOffset: 0 },
  { key: 's13', bit: 4, job: 'followup13', label: '13:00 (today)', dayOffset: 0 },
];
const LEAD_HIGHLIGHT_LEVELS_ = ['CH', 'RH', 'TM', 'A1', 'RM'];

// Pure. input: { today: 'yyyy-MM-dd', yesterday: 'yyyy-MM-dd', ledgerRows: [Email_Ledger rows as objects],
//   rmsByLead: { leadId: [RM name, ...] } (from the leads tab), chainFor: function (rmName) -> { team, role, tl, tm, rh, ch } | undefined }
// Returns { slots: [{ key, label, day, emails, firstAt, lastAt, sent }], nodes (the CH > RH > TM > A1 > RM tree), totals, excluded }.
function leadHighlightDataGs_(input) {
  const slots = LEAD_HIGHLIGHT_SLOTS_.map(function (s) {
    return { key: s.key, bit: s.bit, job: s.job, label: s.label, day: s.dayOffset < 0 ? input.yesterday : input.today, emails: 0, firstAt: null, lastAt: null, ids: {} };
  });
  (input.ledgerRows || []).forEach(function (r) {
    if (String(r.status || '') !== EMAIL_LEDGER_STATUS_.ACCEPTED) return;
    const s = slots.filter(function (x) { return x.job === r.job && x.day === emailLedgerDayKeyOfGs_(r.cycle_day); })[0];
    if (!s) return;
    s.emails++;
    const at = r.finished_at instanceof Date ? r.finished_at : null;
    if (at && (!s.firstAt || at < s.firstAt)) s.firstAt = at;
    if (at && (!s.lastAt || at > s.lastAt)) s.lastAt = at;
    let ids = [];
    try { ids = JSON.parse(String(r.lead_ids_json || '[]')); } catch (e) { ids = []; }
    ids.forEach(function (id) { const k = String(id).trim(); if (k) s.ids[k] = true; });
  });
  // lead -> bitmask of the emails it was in
  const mask = {};
  slots.forEach(function (s) { Object.keys(s.ids).forEach(function (id) { mask[id] = (mask[id] || 0) | s.bit; }); });
  const root = { name: 'All', level: 'ALL', leads: {}, children: {}, order: [] };
  const excluded = { leads: {}, byTeam: {} };
  const child = function (parent, level, name) {
    if (!parent.children[name]) { parent.children[name] = { name: name, level: level, leads: {}, children: {}, order: [] }; parent.order.push(name); }
    return parent.children[name];
  };
  Object.keys(mask).forEach(function (id) {
    const rms = (input.rmsByLead && input.rmsByLead[id]) || [];
    const list = rms.length ? rms : [''];
    list.forEach(function (rm) {
      const c = rm ? (input.chainFor ? input.chainFor(rm) : undefined) : undefined;
      const team = c ? String(c.team || '').trim() : '';
      if (team && LEAD_HIGHLIGHT_EXCLUDED_TEAMS_.indexOf(team.toLowerCase()) !== -1) {
        excluded.leads[id] = true;
        excluded.byTeam[team] = excluded.byTeam[team] || {};
        excluded.byTeam[team][id] = true;
        return;
      }
      const role = c ? String(c.role || '').trim().toUpperCase() : '';
      const rmName = rm || 'Not in the leads tab now';
      // 2026-12-17: a blank CH falls back to their A1's / TM's / RH's own CH (new joiners whose row was added without one).
      const upCh = c && !c.ch && input.chainFor ? [c.tl, c.tm, c.rh].map(function (m) { const mc = m ? input.chainFor(m) : null; return mc ? String(mc.ch || '').trim() : ''; }).filter(Boolean)[0] || '' : '';
      const chName = !rm ? 'Not in the leads tab now' : !c ? 'Not in RM_Hierarchy' : (c.ch || upCh || (role === 'CLUSTER HEAD' ? rm : '')) || '(no CH on file)';
      const path = [
        chName,
        c ? (c.rh || (role === 'RH' ? rm : '')) || '-' : '-',
        c ? (c.tm || (role === 'TM' ? rm : '')) || '-' : '-',
        c ? (c.tl || (role === 'A1' ? rm : '')) || '-' : '-',
        rmName,
      ];
      let node = root;
      root.leads[id] = mask[id];
      path.forEach(function (name, i) { node = child(node, LEAD_HIGHLIGHT_LEVELS_[i], name); node.leads[id] = mask[id]; });
      if (c && team) { const chNode = root.children[chName]; chNode.teams = chNode.teams || {}; chNode.teams[team] = true; }
    });
  });
  // the excluded leads never count in the slot totals either
  const keep = function (s) { return Object.keys(s.ids).filter(function (id) { return !excluded.leads[id] || root.leads[id] !== undefined; }); };
  return {
    slots: slots.map(function (s) { return { key: s.key, label: s.label, day: s.day, emails: s.emails, firstAt: s.firstAt, lastAt: s.lastAt, sent: s.emails > 0, leads: keep(s).length }; }),
    root: root,
    totals: leadHighlightCountsGs_(root.leads),
    excluded: { total: Object.keys(excluded.leads).filter(function (id) { return root.leads[id] === undefined; }).length,
      // per team: only the leads left out altogether (a lead also held by a sales RM is counted under that RM, not here)
      byTeam: Object.keys(excluded.byTeam).sort().map(function (t) { return { team: t, leads: Object.keys(excluded.byTeam[t]).filter(function (id) { return root.leads[id] === undefined; }).length }; })
        .filter(function (x) { return x.leads > 0; }),
      alsoHeldBySales: Object.keys(excluded.leads).filter(function (id) { return root.leads[id] !== undefined; }).length },
  };
}

// Counts for one set of leads (leadId -> bitmask). Pure.
function leadHighlightCountsGs_(leads) {
  const n = { s17: 0, s10: 0, s13: 0, c17to10: 0, c10to13: 0, all3: 0, cleared17: 0, cleared10: 0 };
  Object.keys(leads).forEach(function (id) {
    const m = leads[id];
    if (m & 1) n.s17++;
    if (m & 2) n.s10++;
    if (m & 4) n.s13++;
    if ((m & 3) === 3) n.c17to10++;
    if ((m & 6) === 6) n.c10to13++;
    if (m === 7) n.all3++;
  });
  n.cleared17 = n.s17 - n.c17to10;
  n.cleared10 = n.s10 - n.c10to13;
  return n;
}

// Pure: { subject, plainBody, html } for the data above. now = the time of the report.
function leadHighlightRenderGs_(data, now) {
  const fmtDay = function (k) { const p = String(k).split('-'); return p.length === 3 ? Number(p[2]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(p[1]) - 1] : k; };
  const fmtTime = function (d) { return d ? Utilities.formatDate(d, 'Asia/Kolkata', 'HH:mm') : ''; };
  const t = data.totals;
  const missing = data.slots.filter(function (s) { return !s.sent; }).map(function (s) { return s.label; });
  const today = data.slots[1].day;
  const subject = 'Lead highlight summary - ' + fmtDay(today) + ' (17:00, 10:00, 13:00 emails)' + (missing.length ? ' - partial: ' + missing.join(', ') + ' not sent yet' : '');
  const slotLine = function (s) {
    return s.label + ' - ' + fmtDay(s.day) + ': ' + (s.sent ? s.emails + ' email(s) sent' + (s.firstAt ? ' ' + fmtTime(s.firstAt) + (s.lastAt && fmtTime(s.lastAt) !== fmtTime(s.firstAt) ? '-' + fmtTime(s.lastAt) : '') : '') : 'NOT SENT YET');
  };
  const carry = [
    'Yesterday 17:00: ' + t.s17 + ' lead(s) highlighted.',
    'Today 10:00: ' + t.s10 + ' lead(s) - ' + t.c17to10 + ' carried forward from 17:00 (not moved by 10:00); ' + t.cleared17 + ' of the 17:00 leads were cleared.',
    'Today 13:00: ' + t.s13 + ' lead(s) - ' + t.c10to13 + ' carried forward from 10:00 (not moved by 13:00); ' + t.cleared10 + ' of the 10:00 leads were cleared.',
    'In all three emails: ' + t.all3 + ' lead(s).',
  ];
  const exclLine = (data.excluded.total ? 'Left out: ' + data.excluded.total + ' Loan / Pre Sales lead(s) (' + data.excluded.byTeam.map(function (x) { return x.team + ' ' + x.leads; }).join(', ') + ').' : 'No Loan / Pre Sales-only leads were in these emails.') +
    (data.excluded.alsoHeldBySales ? ' ' + data.excluded.alsoHeldBySales + ' more lead(s) held by both a Pre Sales / Loan person and a sales RM are counted under the sales RM only.' : '');
  // rows of the tree, depth-first, CH by most leads first, then the rest by name
  const rows = [];
  const walk = function (node, depth) {
    const names = node.order.slice().sort(function (a, b) {
      if (depth === 0) { const d = Object.keys(node.children[b].leads).length - Object.keys(node.children[a].leads).length; if (d) return d; }
      return a < b ? -1 : a > b ? 1 : 0;
    });
    names.forEach(function (nm) {
      const ch = node.children[nm];
      const label = depth === 0 && ch.teams ? nm + ' (' + Object.keys(ch.teams).sort().join(', ') + ')' : nm;
      rows.push({ depth: depth, level: ch.level, name: label, n: leadHighlightCountsGs_(ch.leads) });
      walk(ch, depth + 1);
    });
  };
  walk(data.root, 0);
  const cols = ['17:00', '10:00', '13:00', 'Carried 17->10', 'Carried 10->13', 'All 3'];
  const vals = function (n) { return [n.s17, n.s10, n.s13, n.c17to10, n.c10to13, n.all3]; };
  const plain = ['Lead highlight summary - ' + fmtDay(today), ''].concat(data.slots.map(slotLine), [''], carry, [exclLine, ''],
    ['By region (CH) > RH > TM > A1 > RM - ' + cols.join(' | ')],
    rows.map(function (r) { return new Array(r.depth + 1).join('    ') + r.level + ' ' + r.name + ': ' + vals(r.n).join(' | '); }),
    ['', 'Counts are distinct leads. "Carried" = in both emails (not moved in between). Source: Email_Ledger (accepted bucket emails) and today\'s leads tab.']);
  // 2026-12-19 (phases C1/C2): the lead monitor sections go after the highlight table.
  const mon = leadMonitorRenderGs_(data.monitor, fmtDay);
  const html = leadHighlightHtmlGs_(data, now, { fmtDay: fmtDay, slotLine: slotLine, exclLine: exclLine, monitorHtml: mon.html });
  return { subject: subject + (mon.html ? ' + lead monitor' : ''), plainBody: plain.concat(mon.plain).join('\n'), html: html };
}

// 2026-12-16 (user: "make the table compact, a different table for each CH, visually appealing"): the same look as the other Lead Funnel
// emails (EmailInfra.gs) - indigo header, number cards, then ONE compact table per CH. Inside a CH's table the RMs are grouped under a
// thin row per RH > TM > A1 (its own distinct-lead totals); a carried count above 0 is a red cell, a 0 is a light dot. Pure.
function leadHighlightHtmlGs_(data, now, h) {
  const FONT = 'font-family:Arial,Helvetica,sans-serif;';
  const t = data.totals;
  const today = data.slots[1].day;
  const num = function (v, carried, strong) {
    if (!v) return '<td style="padding:3px 6px; text-align:center; color:#d1d5db; ' + FONT + '">&middot;</td>';
    const style = carried ? 'background:#fee2e2; color:#b91c1c; font-weight:700;' : 'color:#374151;' + (strong ? ' font-weight:700;' : '');
    return '<td style="padding:3px 6px; text-align:center; ' + style + ' ' + FONT + '">' + v + '</td>';
  };
  const cells = function (n, strong) { return num(n.s17, false, strong) + num(n.s10, false, strong) + num(n.s13, false, strong) + num(n.c17to10, true) + num(n.c10to13, true) + num(n.all3, true); };
  const card = function (value, label, sub, bg, fg) {
    return '<td width="25%" style="padding:4px;"><div style="background:' + bg + '; border-radius:8px; padding:10px 6px; text-align:center; ' + FONT + '">' +
      '<div style="font-size:22px; font-weight:700; color:' + fg + ';">' + value + '</div>' +
      '<div style="font-size:11px; color:#4b5563;">' + esc_(label) + '</div>' +
      (sub ? '<div style="font-size:10.5px; color:#6b7280; margin-top:2px;">' + esc_(sub) + '</div>' : '') + '</div></td>';
  };
  const slotSub = function (s) { return s.sent ? s.emails + (s.emails === 1 ? ' email' : ' emails') + (s.firstAt ? ' · ' + Utilities.formatDate(s.firstAt, 'Asia/Kolkata', 'HH:mm') : '') : 'not sent yet'; };
  const cardsHtml = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;"><tr>' +
    card(t.s17, '5 pm (yesterday)', slotSub(data.slots[0]), '#e0e7ff', '#3730a3') +
    card(t.s10, '10 am', slotSub(data.slots[1]), '#e0e7ff', '#3730a3') +
    card(t.s13, '1 pm', slotSub(data.slots[2]), '#e0e7ff', '#3730a3') +
    card(t.all3, 'In all 3 emails', 'never moved', '#fee2e2', '#b91c1c') + '</tr></table>';
  const flowStep = function (carried, from, cleared) {
    return '<td width="50%" style="padding:4px;"><div style="border-left:4px solid #dc2626; background:#fef2f2; border-radius:0 8px 8px 0; padding:8px 12px; ' + FONT + '">' +
      '<div style="font-size:10.5px; color:#991b1b; font-weight:700; letter-spacing:.05em; text-transform:uppercase;">Carried forward ' + esc_(from) + '</div>' +
      '<div style="font-size:13px; color:#1f2937; margin-top:2px;"><b style="color:#b91c1c; font-size:16px;">' + carried + '</b> not moved &nbsp;·&nbsp; <b style="color:#047857;">' + cleared + '</b> cleared</div></div></td>';
  };
  const flowHtml = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;"><tr>' +
    flowStep(t.c17to10, '5 pm → 10 am', t.cleared17) + flowStep(t.c10to13, '10 am → 1 pm', t.cleared10) + '</tr></table>';
  const headRow = '<tr style="background:#eef2ff;">' + ['RM', '5 pm', '10 am', '1 pm', '5→10', '10→1', 'All 3'].map(function (c, i) {
    return '<td width="' + (i ? '9%' : '46%') + '" style="padding:5px 6px; color:#4338ca; font-size:10px; text-transform:uppercase; letter-spacing:.04em; font-weight:700; text-align:' + (i ? 'center' : 'left') + '; ' + FONT + '">' + c + '</td>';
  }).join('') + '</tr>';
  const byName = function (node) { return node.order.slice().sort(function (a, b) { return a < b ? -1 : a > b ? 1 : 0; }); };
  const chNames = data.root.order.slice().sort(function (a, b) {
    const d = Object.keys(data.root.children[b].leads).length - Object.keys(data.root.children[a].leads).length;
    return d || (a < b ? -1 : a > b ? 1 : 0);
  });
  const chHtml = chNames.map(function (chName) {
    const ch = data.root.children[chName];
    const n = leadHighlightCountsGs_(ch.leads);
    const regions = ch.teams ? Object.keys(ch.teams).sort().join(', ') : '';
    const odd = /^(Not in |\(no CH)/.test(chName);
    let rows = '';
    byName(ch).forEach(function (rhName) {
      const rh = ch.children[rhName];
      byName(rh).forEach(function (tmName) {
        const tm = rh.children[tmName];
        byName(tm).forEach(function (a1Name) {
          const a1 = tm.children[a1Name];
          const path = [['RH', rhName], ['TM', tmName], ['A1', a1Name]].filter(function (x) { return x[1] && x[1] !== '-'; })
            .map(function (x) { return '<span style="color:#9ca3af; font-size:9.5px;">' + x[0] + '</span> ' + esc_(x[1]); }).join(' <span style="color:#c7d2fe;">›</span> ') || '<span style="color:#9ca3af;">No manager on file</span>';
          rows += '<tr style="background:#f8fafc; border-top:1px solid #e5e7eb;"><td style="padding:4px 6px; font-size:11px; font-weight:700; color:#374151; ' + FONT + '">' + path + '</td>' + cells(leadHighlightCountsGs_(a1.leads), true) + '</tr>';
          byName(a1).forEach(function (rmName) {
            rows += '<tr style="border-top:1px solid #f3f4f6;"><td style="padding:3px 6px 3px 16px; color:#1f2937; ' + FONT + '">' + esc_(rmName) + '</td>' + cells(leadHighlightCountsGs_(a1.children[rmName].leads)) + '</tr>';
          });
        });
      });
    });
    return '<div style="margin-top:18px; background:' + (odd ? '#6b7280' : '#1f2937') + '; color:#ffffff; border-radius:6px 6px 0 0; padding:8px 12px; ' + FONT + '">' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
      '<td style="color:#ffffff; font-size:13px; font-weight:700; ' + FONT + '">' + (odd ? '' : '<span style="color:#a5b4fc; font-size:10px; letter-spacing:.06em;">CH</span> ') + esc_(chName) +
      (regions ? '<div style="color:#cbd5e1; font-size:11px; font-weight:400;">' + esc_(regions) + '</div>' : '') + '</td>' +
      '<td style="text-align:right; color:#e5e7eb; font-size:11.5px; white-space:nowrap; ' + FONT + '">5 pm <b>' + n.s17 + '</b> · 10 am <b>' + n.s10 + '</b> · 1 pm <b>' + n.s13 + '</b> &nbsp;|&nbsp; <span style="color:#fca5a5; font-weight:700;">' + n.all3 + ' in all 3</span></td>' +
      '</tr></table></div>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb; border-top:0; border-collapse:collapse; table-layout:fixed; font-size:12px; background:#ffffff;">' + headRow + rows + '</table>';
  }).join('');
  const missing = data.slots.filter(function (s) { return !s.sent; });
  const partial = missing.length ? '<div style="margin-top:10px; background:#fef3c7; color:#92400e; border-radius:6px; padding:8px 12px; font-size:12px; ' + FONT + '">Partial summary - ' +
    esc_(missing.map(function (s) { return s.label; }).join(', ')) + ' not sent yet.</div>' : '';
  return '<div style="' + FONT + ' max-width:680px; margin:0 auto; background:#ffffff; color:#1f2937;">' +
    '<div style="background:#4338ca; padding:20px 24px;">' +
    '<div style="color:#c7d2fe; font-size:11px; letter-spacing:1.4px; text-transform:uppercase; font-weight:700; margin-bottom:6px; ' + FONT + '">Lead Funnel · Daily Highlight Summary</div>' +
    '<div style="color:#ffffff; font-size:21px; font-weight:700; margin-bottom:4px; ' + FONT + '">Leads highlighted - ' + esc_(h.fmtDay(today)) + '</div>' +
    '<div style="color:#e0e7ff; font-size:12.5px; ' + FONT + '">Yesterday 5 pm, today 10 am and 1 pm emails · by CH, RH, TM, A1 and RM · Loan and Pre Sales left out</div>' +
    '</div>' + partial + cardsHtml + flowHtml +
    '<div style="margin-top:6px; font-size:11px; color:#6b7280; ' + FONT + '">' + esc_(h.exclLine) + '</div>' +
    '<div style="margin-top:6px; font-size:11px; color:#6b7280; ' + FONT + '"><b>5→10</b> / <b>10→1</b> = leads still in the next email (not moved in between) · <b>All 3</b> = in every email · grey rows are each A1 group\'s total (distinct leads).</div>' +
    chHtml + (h.monitorHtml || '') +
    '<div style="margin-top:16px; font-size:10.5px; color:#9ca3af; ' + FONT + '">Source: Email_Ledger (bucket emails Gmail accepted) and today\'s leads tab. Built ' + esc_(Utilities.formatDate(now, 'Asia/Kolkata', 'dd MMM HH:mm')) + ' IST.</div>' +
    '<div style="margin-top:14px; font-size:13px; color:#374151; white-space:pre-line; ' + FONT + '">Regards,\nHomesfy Lead Ops</div>' +
    '</div>';
}


// =====================================================================================================================================
// 2026-12-19 (user: "Use all the columns as discussed to improve email, and monitoring" - phases C1 and C2): the LEAD MONITOR sections
// at the end of the 18:30 summary (ops only), from the leads import v6/v7 columns:
//   C1  Pipeline watch - Opportunity+ leads (row_scope Pipeline) with no call for 7+ days, and those whose CRM follow-up date passed
//   C1  Closure review - leads closed in the last 24 hours where the AI heard buying or visit intent on the last recorded call
//   C2  Call quality by RM - average AI call score of the RM's leads, leads with a low-quality call, the most common weakest area
//   C2  Presales handover - handed to sales before vs after the site visit, per presales RM (last 7 days)
//   C2  Reopened / reactivated leads now open - so they are not read as brand-new enquiries
// Only lead ids, RM names, stages, dates, reasons and scores are shown - never the customer or the AI's own words. Pure (the caller passes
// the leads tab as read by readLeadsTab_). Columns are found by their exact header, so an older import simply gives empty sections.
const LEAD_MONITOR_MAX_ROWS_ = 25;
function leadMonitorDataGs_(tab, now) {
  const heads = (tab.headers || []).map(function (h) { return String(h || '').trim().toLowerCase(); });
  const at = function (name) { return heads.indexOf(name); };
  const get = function (row, name) { const i = at(name); return i === -1 || row[i] == null ? '' : row[i]; };
  const today = historyDayKeyGs_(now);
  const daysSince = function (v) { const k = historyDayKeyGs_(v); return k ? historyDaysBetweenGs_(k, today) - 1 : null; };
  const yes = function (v) { return /^(yes|true|1)$/i.test(String(v).trim()); };
  const closedStage = function (s) { s = String(s || '').trim().toLowerCase(); return s === 'closed' || s === 'booked'; };
  const byLead = function (rows) {
    const seen = {}, out = [];
    (rows || []).forEach(function (r) { const id = String(get(r, 'lead_id') || r[0] || '').trim(); if (!id || seen[id]) return; seen[id] = true; out.push(r); });
    return out;
  };
  const rows7 = byLead(tab.dataRows), pipe = byLead(tab.pipelineRows);

  // C1 Pipeline watch
  const pipeOpen = pipe.filter(function (r) { return !closedStage(get(r, 'current_stage')); });
  const followupDay = function (r) { // '' also for a date from before the RM was given the lead, as in the app (salesAppFollowupAtGs_)
    const at = parseSlaDateGs_(get(r, 'next_followup_at')), given = parseSlaDateGs_(get(r, 'lead_assigned_at'));
    return at && given && at < given ? '' : historyDayKeyGs_(get(r, 'next_followup_at'));
  };
  const noCall = pipeOpen.map(function (r) {
    const d = daysSince(get(r, 'last_connect_time'));
    const fu = followupDay(r);
    return { id: String(get(r, 'lead_id')).trim(), rm: String(get(r, 'rm')).trim(), stage: String(get(r, 'current_stage')).trim(), days: d,
      followup: fu, followupOverdue: !!(fu && fu < today) };
  }).filter(function (x) { return x.days === null || x.days >= 7; })
    .sort(function (a, b) { return (b.days === null ? 1e9 : b.days) - (a.days === null ? 1e9 : a.days) || (a.id < b.id ? -1 : 1); });
  const followupOverdue = pipeOpen.filter(function (r) { const fu = followupDay(r); return fu && fu < today; }).length;

  // C1 Closure review (closed in the last 24 hours)
  const dayAgo = now.getTime() - 86400000;
  const closedAt = function (r) { const v = get(r, 'lead_closed_at'); const d = v instanceof Date ? v : parseSlaDateGs_(v); return d ? d.getTime() : NaN; };
  const closure = rows7.filter(function (r) {
    const t = closedAt(r);
    return String(get(r, 'current_stage')).trim().toLowerCase() === 'closed' && t >= dayAgo && t <= now.getTime() && (yes(get(r, 'last_opp_intent')) || yes(get(r, 'last_visit_intent')));
  }).map(function (r) {
    return { id: String(get(r, 'lead_id')).trim(), rm: String(get(r, 'rm')).trim(), reason: String(get(r, 'lead_closing_reason') || get(r, 'closing_reason') || '').trim() || '(no reason)',
      intent: [yes(get(r, 'last_opp_intent')) ? 'buying' : '', yes(get(r, 'last_visit_intent')) ? 'visit' : ''].filter(Boolean).join(' + ') };
  });

  // C2 Call quality by RM (7-day rows with an AI score). Leads import v10 names the caller of each call: that list replaces this one.
  const byCaller = callQualityByCallerGs_(tab.headers, (tab.dataRows || []).concat(tab.pipelineRows || []));
  const q = {};
  rows7.forEach(function (r) {
    const rm = String(get(r, 'rm')).trim();
    const avg = Number(get(r, 'call_quality_avg'));
    if (!rm || !(avg > 0)) return;
    const e = q[rm] = q[rm] || { rm: rm, leads: 0, sum: 0, low: 0, weak: {} };
    e.leads++; e.sum += avg;
    if (Number(get(r, 'low_quality_calls')) > 0) e.low++;
    const w = String(get(r, 'last_call_weakest_area')).trim();
    if (w) e.weak[w] = (e.weak[w] || 0) + 1;
  });
  const quality = Object.keys(q).map(function (k) {
    const e = q[k];
    const weak = Object.keys(e.weak).sort(function (a, b) { return e.weak[b] - e.weak[a] || (a < b ? -1 : 1); })[0] || '';
    return { rm: e.rm, leads: e.leads, avg: Math.round(10 * e.sum / e.leads) / 10, low: e.low, weakest: weak };
  }).filter(function (x) { return x.leads >= 5; }).sort(function (a, b) { return a.avg - b.avg || b.leads - a.leads || (a.rm < b.rm ? -1 : 1); });
  const weakAll = {};
  rows7.forEach(function (r) { const w = String(get(r, 'last_call_weakest_area')).trim(); if (w) weakAll[w] = (weakAll[w] || 0) + 1; });

  // C2 Presales handover (handed over in the last 7 days)
  const hand = {};
  let before = 0, after = 0;
  byLead((tab.dataRows || []).concat(tab.pipelineRows || [])).forEach(function (r) {
    const hv = String(get(r, 'handover_vs_visit')).trim();
    const d = daysSince(get(r, 'sales_handover_at'));
    if (!hv || d === null || d > 7) return;
    const p = String(get(r, 'presale_rm')).trim() || '(not on file)';
    const e = hand[p] = hand[p] || { presale: p, before: 0, after: 0 };
    if (/before/i.test(hv)) { e.before++; before++; } else if (/after/i.test(hv)) { e.after++; after++; }
  });
  const handover = Object.keys(hand).map(function (k) { return hand[k]; }).sort(function (a, b) { return (b.before + b.after) - (a.before + a.after) || (a.presale < b.presale ? -1 : 1); });

  // C2 Reopened / reactivated leads that are open now
  const back = rows7.filter(function (r) {
    const s = String(get(r, 'current_stage')).trim().toLowerCase();
    return (s === 'suspect' || s === 'not updated') && (yes(get(r, 'was_reopened')) || yes(get(r, 'was_reactivated')));
  }).map(function (r) { return { id: String(get(r, 'lead_id')).trim(), rm: String(get(r, 'rm')).trim(), kind: yes(get(r, 'was_reopened')) ? 'reopened' : 'reactivated' }; });

  return { hasColumns: at('row_scope') !== -1, pipelineOpen: pipeOpen.length, noCall: noCall, noCall14: noCall.filter(function (x) { return x.days === null || x.days >= 14; }).length,
    followupOverdue: followupOverdue, closure: closure, byCaller: !!byCaller,
    quality: byCaller ? byCaller.callers.map(function (p) { return { rm: p.name, leads: p.calls, avg: p.avg, low: p.low, weakest: p.weakest, poor: p.poor }; }) : quality, weakAll: weakAll, handover: handover, handoverBefore: before, handoverAfter: after, back: back };
}

// { plain: [lines], html } for the monitor sections. Pure.
function leadMonitorRenderGs_(m, fmtDay) {
  if (!m || !m.hasColumns) return { plain: [], html: '' };
  const FONT = 'font-family:Arial,Helvetica,sans-serif;';
  const N = LEAD_MONITOR_MAX_ROWS_;
  const more = function (list) { return list.length > N ? ' (first ' + N + ' of ' + list.length + ')' : ''; };
  const table = function (head, rows, rowBg) {
    return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb; border-collapse:collapse; font-size:12px; margin-top:6px;">' +
      '<tr style="background:#eef2ff;">' + head.map(function (c) { return '<td style="padding:4px 6px; color:#4338ca; font-size:10px; text-transform:uppercase; font-weight:700; ' + FONT + '">' + esc_(c) + '</td>'; }).join('') + '</tr>' +
      rows.map(function (r, i) { return '<tr style="border-top:1px solid #f3f4f6;' + (rowBg && rowBg[i] ? ' background:' + rowBg[i] + ';' : '') + '">' + r.map(function (c) { return '<td style="padding:3px 6px; color:#1f2937; ' + FONT + '">' + esc_(String(c)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table>';
  };
  const section = function (title, sub, body) {
    return '<div style="margin-top:22px; border-top:2px solid #4338ca; padding-top:8px; ' + FONT + '"><div style="font-size:14px; font-weight:700; color:#1f2937;">' + esc_(title) + '</div>' +
      (sub ? '<div style="font-size:11.5px; color:#6b7280; margin-top:2px;">' + esc_(sub) + '</div>' : '') + body + '</div>';
  };
  const none = function (t) { return '<div style="font-size:12px; color:#6b7280; margin-top:6px; ' + FONT + '">' + esc_(t) + '</div>'; };
  const plain = ['', '=== LEAD MONITOR ==='];
  let html = '';

  const pSub = m.pipelineOpen + ' open Pipeline lead(s) (Opportunity and later). ' + m.noCall.length + ' with no call for 7+ days (' + m.noCall14 + ' for 14+ days); ' +
    m.followupOverdue + ' with the CRM follow-up date passed.';
  plain.push('', 'PIPELINE WATCH - ' + pSub);
  m.noCall.slice(0, N).forEach(function (x) { plain.push('  ' + x.id + ' | ' + x.rm + ' | ' + x.stage + ' | ' + (x.days === null ? 'no call on record' : x.days + ' days since last call') + (x.followupOverdue ? ' | follow-up date passed' : '')); });
  html += section('Pipeline watch' + more(m.noCall), pSub, m.noCall.length ? table(['Lead', 'RM', 'Stage', 'Last call', 'CRM follow-up'],
    m.noCall.slice(0, N).map(function (x) { return [x.id, x.rm, x.stage, x.days === null ? 'none on record' : x.days + ' days ago', x.followup ? fmtDay(x.followup) + (x.followupOverdue ? ' (passed)' : '') : '-']; })) : none('Every open Pipeline lead had a call in the last 7 days.'));

  const cSub = 'Closed in the last 24 hours although the AI heard buying or visit intent on the last recorded call - check the closure is right.';
  plain.push('', 'CLOSURE REVIEW - ' + m.closure.length + ' lead(s). ' + cSub);
  m.closure.slice(0, N).forEach(function (x) { plain.push('  ' + x.id + ' | ' + x.rm + ' | ' + x.reason + ' | AI: ' + x.intent + ' intent'); });
  html += section('Closure review (' + m.closure.length + ')' + more(m.closure), cSub, m.closure.length ? table(['Lead', 'RM', 'Closing reason', 'AI heard'],
    m.closure.slice(0, N).map(function (x) { return [x.id, x.rm, x.reason, x.intent + ' intent']; })) : none('No such closures in the last 24 hours.'));

  const weakTop = Object.keys(m.weakAll).sort(function (a, b) { return m.weakAll[b] - m.weakAll[a]; }).slice(0, 3).map(function (k) { return k + ' (' + m.weakAll[k] + ')'; }).join(', ');
  const unit = m.byCaller ? 'calls' : 'leads';
  const poorN = m.quality.filter(function (x) { return x.poor; }).length;
  const qSub = (m.byCaller
    ? 'AI score 1-5 of the calls each person made in the last 7 days (5+ scored calls), lowest first. ' + poorN + ' need coaching (red): average below ' + CALL_QUALITY_POOR_AVG_GS_ + ', or a third or more of the calls below ' + CALL_QUALITY_LOW_CALL_GS_ + '.'
    : 'AI call score 1-5 over each RM\'s leads from the last 7 days with a scored call (RMs with 5+ such leads), lowest first.') + ' Most common weakest areas: ' + (weakTop || 'none') + '.';
  plain.push('', 'CALL QUALITY BY RM - ' + qSub);
  m.quality.slice(0, N).forEach(function (x) { plain.push('  ' + x.rm + ' | avg ' + x.avg + ' | ' + x.leads + ' ' + unit + ' | ' + x.low + (m.byCaller ? ' below ' + CALL_QUALITY_LOW_CALL_GS_ : ' with a low-quality call') + ' | weakest: ' + (x.weakest || '-') + (x.poor ? ' | NEEDS COACHING' : '')); });
  html += section('Call quality by RM' + more(m.quality), qSub, m.quality.length ? table([m.byCaller ? 'Caller' : 'RM', 'Avg score', 'Scored ' + unit, m.byCaller ? 'Below ' + CALL_QUALITY_LOW_CALL_GS_ : 'Low-quality call', 'Weakest area'],
    m.quality.slice(0, N).map(function (x) { return [x.rm, x.avg, x.leads, x.low, x.weakest || '-']; }), m.quality.slice(0, N).map(function (x) { return x.poor ? '#fecaca' : ''; })) : none('Not enough scored calls yet.'));

  const hSub = 'Leads handed from presales to sales in the last 7 days: ' + m.handoverBefore + ' before the site visit, ' + m.handoverAfter + ' after it.';
  plain.push('', 'PRESALES HANDOVER - ' + hSub);
  m.handover.slice(0, N).forEach(function (x) { plain.push('  ' + x.presale + ' | before visit ' + x.before + ' | after visit ' + x.after); });
  html += section('Presales handover', hSub, m.handover.length ? table(['Presales RM', 'Before visit', 'After visit'],
    m.handover.slice(0, N).map(function (x) { return [x.presale, x.before, x.after]; })) : none('No handovers in the last 7 days.'));

  const bSub = 'Open leads that were reopened or reactivated - not brand-new enquiries; read the earlier history before calling.';
  plain.push('', 'REOPENED / REACTIVATED - ' + m.back.length + ' open lead(s). ' + bSub);
  m.back.slice(0, N).forEach(function (x) { plain.push('  ' + x.id + ' | ' + x.rm + ' | ' + x.kind); });
  html += section('Reopened / reactivated (' + m.back.length + ')' + more(m.back), bSub, m.back.length ? table(['Lead', 'RM', 'Kind'],
    m.back.slice(0, N).map(function (x) { return [x.id, x.rm, x.kind]; })) : none('None open right now.'));
  return { plain: plain, html: html };
}

// Reads the evidence and builds the report. Read-only.
function buildLeadHighlightSummaryGs_(ss, now) {
  const today = istDayKeyGs_(now);
  const yesterday = istDayKeyGs_(new Date(now.getTime() - 86400000));
  const ledger = ss.getSheetByName(EMAIL_LEDGER_SHEET_);
  const ledgerRows = ledger ? emailLedgerReadRowsGs_(ledger, EMAIL_LEDGER_HEADERS_, yesterday) : [];
  const tab = readEmailLeadsGs_(ss); // each lead under its current RM
  const rmsByLead = {};
  tab.dataRows.forEach(function (row) {
    const id = String(getVal_(row, tab.colIndex, 'lead_id')).trim();
    const rm = String(getVal_(row, tab.colIndex, 'RM')).trim();
    if (!id || !rm) return;
    rmsByLead[id] = rmsByLead[id] || [];
    if (rmsByLead[id].indexOf(rm) === -1) rmsByLead[id].push(rm);
  });
  const h = loadRmHierarchyAndEmails_(ss);
  const data = leadHighlightDataGs_({ today: today, yesterday: yesterday, ledgerRows: ledgerRows, rmsByLead: rmsByLead,
    chainFor: function (rm) { return lookupRmChain_(h.byRmNameLower, rm); } });
  // 2026-12-19 (phases C1/C2): the lead monitor sections. A failure here never stops the summary itself.
  try { data.monitor = leadMonitorDataGs_(tab, now); } catch (e) { Logger.log('Lead monitor sections skipped: ' + e); data.monitor = null; }
  const out = leadHighlightRenderGs_(data, now);
  out.data = data;
  return out;
}

// opts.force: send even if already sent today (the Now function). opts.now: tests.
function sendLeadHighlightSummary_(opts) {
  const o = opts || {};
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = o.now || new Date();
  const day = istDayKeyGs_(now);
  if (!o.force && !TEST_MODE_OVERRIDE_EMAIL_) {
    let sentDay = '';
    try { sentDay = PropertiesService.getScriptProperties().getProperty(LEAD_HIGHLIGHT_SENT_PROPERTY_) || ''; } catch (e) { sentDay = ''; }
    if (sentDay === day) { Logger.log('Lead highlight summary for ' + day + ' was already sent - not sending again (use sendLeadHighlightSummaryNow to send it on purpose).'); return null; }
  }
  const built = buildLeadHighlightSummaryGs_(ss, now);
  const to = TEST_MODE_OVERRIDE_EMAIL_ || opsAlertEmailGs_();
  sendGuardedEmailGs_({ to: to, subject: (TEST_MODE_OVERRIDE_EMAIL_ ? '[TEST MODE] ' : '') + built.subject, plainBody: built.plainBody, htmlBody: built.html }, 'send the lead highlight summary');
  if (!TEST_MODE_OVERRIDE_EMAIL_ && !o.force) {
    try { PropertiesService.getScriptProperties().setProperty(LEAD_HIGHLIGHT_SENT_PROPERTY_, day); } catch (e2) { Logger.log('Could not record the lead highlight summary as sent: ' + e2); }
  }
  Logger.log('Lead highlight summary sent: ' + built.subject);
  return built;
}

// Trigger entry point (18:30 IST). A crash alerts ops and re-throws.
function sendLeadHighlightSummary() {
  let crash = null;
  try {
    sendLeadHighlightSummary_({});
  } catch (e) {
    notifyOpsAlertGs_('sendLeadHighlightSummary crashed - the 18:30 lead highlight summary was NOT sent', ['Error: ' + (e && e.stack ? e.stack : e)], { immediate: true });
    crash = e;
  }
  // 2026-12-19: the RM pilot usage email (RmDailyPilot.gs) goes out from the same 18:30 run - no extra trigger. Its own failure is
  // alerted on its own and never stops the summary.
  try {
    if (typeof sendRmPilotUsageReport_ === 'function') sendRmPilotUsageReport_({});
  } catch (e2) {
    notifyOpsAlertGs_('sendRmPilotUsageReport crashed - the 18:30 RM pilot usage email was NOT sent', ['Error: ' + (e2 && e2.stack ? e2.stack : e2)], { immediate: true });
  }
  if (crash) throw crash;
}

// Sends the summary NOW with whatever has been sent so far (a 10:00 / 13:00 email not sent yet is shown as such). Safe at any time.
function sendLeadHighlightSummaryNow() { sendLeadHighlightSummary_({ force: true }); }

// Logs the summary as it would be sent right now. Sends nothing.
function showLeadHighlightSummaryNow() {
  const built = buildLeadHighlightSummaryGs_(SpreadsheetApp.getActiveSpreadsheet(), new Date());
  Logger.log(built.subject);
  Logger.log(built.plainBody);
}

// One-time setup - ONE daily trigger near 18:30 IST. Safe to re-run: deletes its own earlier trigger first.
function setupLeadHighlightSummaryTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === LEAD_HIGHLIGHT_JOB_) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger(LEAD_HIGHLIGHT_JOB_).timeBased().atHour(LEAD_HIGHLIGHT_HOUR_).nearMinute(LEAD_HIGHLIGHT_MINUTE_).everyDays(1).inTimezone('Asia/Kolkata').create();
  Logger.log('Lead highlight summary trigger installed - runs daily near ' + LEAD_HIGHLIGHT_HOUR_ + ':' + pad2Gs_(LEAD_HIGHLIGHT_MINUTE_) + ' IST.');
}
