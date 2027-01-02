/**
 * Tests: CycleReport.gs - the daily 16:30 cycle report (Email Ops EO-8). Run runCycleReportTestsNow() from the function dropdown, or via
 * runAllTests() (Tests_RunAll.gs). Everything is in-memory (sheets, Gmail, Properties, triggers are fakes - see Tests_Mocks.gs).
 */

function TestCR_world_(leadRowsFn) {
  const header = TestFixture_leadsHeader_();
  const banner = header.map(function () { return ''; });
  const now = new Date();
  const win = allIssuesWindowGs_(now);
  const midWindow = new Date((win.from.getTime() + win.to.getTime()) / 2);
  const ss = TestMockSpreadsheet_({
    'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
    'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
  });
  ss._sheets['leads'] = TestMockSheet_('leads', [banner, header].concat(leadRowsFn ? leadRowsFn(header, now, midWindow) : []));
  return ss;
}

function TestCR_standardLeads_(header, now, midWindow) {
  return [
    TestFixture_leadRow_(header, { lead_id: 'L-INACTIVE', client_id: 'C-INACTIVE', RM: 'Test RM One', lead_assigned_at: now, rm_is_active: false }),
    TestFixture_leadRow_(header, { lead_id: 'L-NOTUPDATED', client_id: 'C-NOTUPDATED', RM: 'Test RM Two', lead_assigned_at: midWindow, current_stage: 'Not Updated' }), // 2026-10-19: stage text is now the only Not Updated test
  ];
}

function runCycleReportTests_() {
  TestEnv_setUp_('Tests_CycleReport', TestMockSpreadsheet_({}));
  try {
    // ================= the cycle window =================
    const afterReport = cycleReportWindowGs_(new Date('2026-10-09T16:35:00+05:30'));
    TestAssertEqual_(afterReport.start.toISOString(), '2026-10-08T11:00:00.000Z', 'window: a run after 16:30 starts at 16:30 IST the previous day');
    TestAssertEqual_(afterReport.end.toISOString(), '2026-10-09T11:05:00.000Z', 'window: …and ends at the moment of the report');
    const morning = cycleReportWindowGs_(new Date('2026-10-09T10:00:00+05:30'));
    TestAssertEqual_(morning.start.toISOString(), '2026-10-07T11:00:00.000Z', 'window: a manual run before 16:30 reaches one cycle further back (the cycle that just ended plus today so far)');
    const atBoundary = cycleReportWindowGs_(new Date('2026-10-09T16:30:00+05:30'));
    TestAssertEqual_(atBoundary.start.toISOString(), '2026-10-08T11:00:00.000Z', 'window: exactly 16:30 counts as the new boundary');
    // CR-1 (audit 2026-10-13): the nearMinute(30) trigger can fire from 16:15 - from 16:00 the run is today's report (yesterday 16:30 -> now), never a ~48 h window
    ['16:15', '16:20', '16:29', '16:30', '16:45'].forEach(function (hhmm) {
      const w = cycleReportWindowGs_(new Date('2026-10-09T' + hhmm + ':00+05:30'));
      TestAssertEqual_(w.start.toISOString() + ' ' + w.boundary.toISOString(), '2026-10-08T11:00:00.000Z 2026-10-09T11:00:00.000Z', 'CR-1: a run at ' + hhmm + ' starts at yesterday 16:30 and its cycle ends today 16:30');
    });
    TestAssertEqual_(cycleReportWindowGs_(new Date('2026-10-09T15:59:00+05:30')).start.toISOString(), '2026-10-07T11:00:00.000Z', 'CR-1: a manual run before 16:00 still shows the cycle that ended yesterday plus today so far');
    TestAssertEqual_(cycleRateGs_(6, 7) + ',' + cycleRateGs_(0, 0) + ',' + cycleRateGs_(3, 3), '6 of 7 (86%),n/a,3 of 3 (100%)', 'rate: numerator and denominator are always shown; no denominator reads n/a');

    // ================= the numbers (pure) =================
    const win = { start: new Date('2026-10-08T11:00:00.000Z'), end: new Date('2026-10-09T11:05:00.000Z') };
    const inWin = function (h) { return new Date(win.start.getTime() + h * 3600000); };
    const L = function (job, status, extra) { return Object.assign({ job: job, status: status, region: 'Pune', bucket_label: 'B', to: 'a@b.co', status_reason: '', leads_sent: 0, planned_at: inWin(1) }, extra || {}); };
    const ledgerRows = [
      L('allIssues17', 'ACCEPTED', { leads_sent: 5 }), L('allIssues17', 'ACCEPTED', { leads_sent: 3 }), L('allIssues17', 'FAILED', { status_reason: 'Gmail send blocked' }),
      L('morning10', 'SKIPPED'), L('morning10', 'ACCEPTED', { leads_sent: 2 }), L('morning10', 'PLANNED'),
      L('followup13', 'UNCONFIRMED', { status_reason: 'timeout' }), L('followup13', 'BLOCKED', { status_reason: 'gate' }),
      L('allIssues17', 'FAILED', { planned_at: new Date(win.start.getTime() - 3600000) }), // before the window: ignored
    ];
    const X = function (kind, reason) { return { kind: kind, reason: reason, recorded_at: inWin(2) }; };
    const exclusionRows = [X('lead', 'no recipient could be resolved: x'), X('lead', 'no recipient could be resolved: x'), X('lead', 'duplicate lead id - the first copy was sent'),
      X('region', 'already sent today - the re-run guard skipped 12 lead(s)'), X('region', 'already sent today - the re-run guard skipped 7 lead(s)')];
    const I = function (sev, notification, extra) { return Object.assign({ severity: sev, notification: notification, detected_at: inWin(3), subject: 'S ' + sev, job: 'sendAllIssuesEmails' }, extra || {}); };
    const incidentRows = [I('MEDIUM', 'SENT'), I('LOW', 'SENT'), I('CRITICAL', 'HELD'), I('HIGH', 'SENT', { detected_at: new Date(win.start.getTime() - 86400000) })];
    const data = cycleReportDataGs_({ window: win, ledgerRows: ledgerRows, exclusionRows: exclusionRows, incidentRows: incidentRows, configProblems: [{ key: 'ops', detail: 'ops address missing' }] });
    TestAssertEqual_(JSON.stringify(data.totals), JSON.stringify({ planned: 8, accepted: 3, skipped: 1, failed: 1, unconfirmed: 1, blocked: 1, unfinished: 1, leadsSent: 10 }), 'data: totals count each status once; the row outside the window is ignored; an open PLANNED row is "unfinished"');
    TestAssertEqual_(data.attemptable, 7, 'data: attemptable = planned minus skipped');
    TestAssertEqual_(JSON.stringify(data.byJob.allIssues17), JSON.stringify({ planned: 3, accepted: 2, skipped: 0, failed: 1, unconfirmed: 0, blocked: 0, unfinished: 0, leadsSent: 8 }), 'data: counts per job');
    TestAssertEqual_(data.attention.map(function (a) { return a.status; }).sort().join(','), 'BLOCKED,FAILED,PLANNED,UNCONFIRMED', 'data: every email that did not end ACCEPTED/SKIPPED needs attention');
    TestAssertContains_(data.attention.filter(function (a) { return a.status === 'PLANNED'; })[0].reason, 'outcome is unknown', 'data: an unfinished email says its outcome is unknown instead of a blank reason');
    TestAssertEqual_(data.exclusions.leads + ',' + data.exclusions.regions, '3,2', 'data: lead and region exclusions are counted separately');
    TestAssert_(data.exclusions.reasons.some(function (r) { return r.reason === 'already sent today - the re-run guard skipped # lead(s)' && r.regions === 2; }), 'data: reasons that differ only by a number are grouped');
    TestAssertEqual_(JSON.stringify(data.bySeverity), JSON.stringify({ CRITICAL: 1, HIGH: 0, MEDIUM: 1, LOW: 1 }), 'data: incidents outside the window are not counted');
    TestAssertEqual_(data.seriousIncidents + ',' + data.heldNow, '2,1', 'data: serious = not LOW; held-now counts HELD incidents');
    TestAssertEqual_(data.allClear + ',' + data.empty, 'false,false', 'data: failures and a serious incident mean "not all clear"');

    const clean = cycleReportDataGs_({ window: win, ledgerRows: [L('allIssues17', 'ACCEPTED', { leads_sent: 4 }), L('morning10', 'SKIPPED')], exclusionRows: [], incidentRows: [I('LOW', 'SENT')], configProblems: [] });
    TestAssertEqual_(clean.allClear, true, 'data: accepted + skipped emails and only a LOW incident is all clear');
    TestAssertEqual_(cycleReportDataGs_({ window: win, ledgerRows: [L('allIssues17', 'ACCEPTED')], incidentRows: [I('MEDIUM', 'SENT')] }).allClear, false, 'data: a MEDIUM incident in the cycle is not all clear, even if every email went out');
    const empty = cycleReportDataGs_({ window: win, ledgerRows: [], exclusionRows: [], incidentRows: [] });
    TestAssertEqual_(empty.empty + ',' + empty.allClear, 'true,false', 'data: nothing recorded is "empty", never "all clear"');

    // ================= the rendering (pure) =================
    const now = new Date('2026-10-09T16:35:00+05:30');
    const bad = cycleReportRenderGs_(data, now);
    TestAssertEqual_(bad.subject, 'Email Ops cycle report 9 Oct 2026: 6 need attention (3 of 7 emails accepted by Gmail, 1 had nothing to send)', 'render: the subject counts the attention items plus serious incidents and states accepted of (planned minus skipped)');
    TestAssertContains_(bad.plainBody, 'Needs attention (4)', 'render: the attention table is present');
    TestAssertContains_(bad.plainBody, 'Incidents in this cycle (3)', 'render: the incident table is present');
    TestAssertContains_(bad.plainBody, 'Left out of emails', 'render: the exclusions table is present');
    TestAssertContains_(bad.plainBody, 'ops address missing', 'render: a recipient-address problem is shown under "Ready for 17:00?"');
    TestAssertContains_(bad.plainBody, '1 held alert(s)', 'render: held alerts are shown');
    TestAssertContains_(bad.plainBody, 'bounces and replies (the 15:30 sweep has not run yet); delivery and opens cannot be seen from Apps Script', 'render: what is NOT tracked yet is stated, not hidden');
    TestAssertEqual_(data.sweep.notSwept + ',' + data.sweep.bounced + ',' + data.sweep.replied, '4,0,0', 'data: with no sweep evidence the four accepted/unconfirmed emails are "not checked yet"');
    TestAssertContains_(bad.plainBody, 'The bounce/reply sweep has not run for these emails yet.', 'render: the bounces section says the sweep has not run');

    // ---- bounce / reply evidence from the daily sweep ----
    {
      const swept = new Date(win.start.getTime() + 20 * 3600000);
      const S = function (extra) { return L('allIssues17', 'ACCEPTED', Object.assign({ leads_sent: 2, swept_at: swept, bounce_status: 'NO_BOUNCE_SEEN', reply_status: 'NO_REPLY_SEEN' }, extra || {})); };
      const sd = cycleReportDataGs_({ window: win, ledgerRows: [
        S(), S({ bounce_status: 'BOUNCED 2026-10-08 17:03', bucket_label: 'Bouncy' }), S({ reply_status: 'REPLIED 2 (latest 2026-10-08 18:30)', bucket_label: 'Chatty' }),
        L('allIssues17', 'FAILED', { bounce_status: 'BOUNCED x' }), // a failed email's bounce text is not counted: it never went out
      ], exclusionRows: [], incidentRows: [], configProblems: [] });
      TestAssertEqual_(sd.sweep.bounced + ',' + sd.sweep.replied + ',' + sd.sweep.noBounce + ',' + sd.sweep.notSwept, '1,1,2,0', 'sweep data: bounced / replied / no-bounce-found / not-checked counts (a FAILED email is not counted)');
      TestAssertEqual_(sd.sweep.lastSweep.getTime(), swept.getTime(), 'sweep data: the time of the latest sweep is kept');
      TestAssertEqual_(sd.attention.filter(function (a) { return a.status === 'BOUNCED'; }).length, 1, 'sweep data: a bounced email needs attention even though Gmail accepted it');
      TestAssertEqual_(sd.allClear, false, 'sweep data: a bounce means not all clear');
      TestAssertEqual_(sd.totals.accepted, 3, 'sweep data: the bounced email still counts as accepted by Gmail (it was) - the bounce is reported separately');
      const sr = cycleReportRenderGs_(sd, now);
      TestAssertContains_(sr.plainBody, 'Bounces and replies', 'sweep render: the section is present');
      TestAssertContains_(sr.plainBody, 'Checked by the sweep at', 'sweep render: it states when the sweep ran');
      TestAssertContains_(sr.plainBody, '"No bounce found" is NOT proof of delivery.', 'sweep render: it never implies delivery');
      TestAssertContains_(sr.plainBody, 'Replies received (1)', 'sweep render: replies are listed');
      TestAssertContains_(sr.plainBody, 'Chatty', 'sweep render: …by bucket');
      TestAssertContains_(sr.plainBody, 'BOUNCED', 'sweep render: the bounce is in the attention table');
      TestAssert_(sr.plainBody.indexOf('the 15:30 sweep has not run yet') === -1, 'sweep render: once swept, the "not run yet" note is gone');
      TestAssertContains_(sr.plainBody, 'delivery and opens cannot be seen from Apps Script', 'sweep render: …but what Apps Script can never see is still stated');
      TestAssertContains_(sr.plainBody, 'Leads tab freshness | not checked', 'sweep render: with no freshness check supplied the row says not checked');
    }
    {
      // CR-3 (audit 2026-10-13): a failed bounce search is "check failed", not "not checked yet"; checklist J says so
      const cf = cycleReportDataGs_({ window: win, ledgerRows: [L('allIssues17', 'ACCEPTED', { swept_at: inWin(2), bounce_status: 'UNKNOWN (the bounce search failed)', reply_status: 'NO_REPLY_SEEN' })], exclusionRows: [], incidentRows: [] });
      TestAssertEqual_(cf.sweep.checkFailed + ',' + cf.sweep.notSwept, '1,0', 'CR-3: an UNKNOWN bounce status counts as "check failed"');
      const j = cf.checklist.filter(function (r) { return r.stage === 'J'; })[0];
      TestAssertEqual_(j.flag + ',' + (j.evidence.indexOf('bounce search failed') !== -1), 'AMBER,true', 'CR-3: checklist J is AMBER and names the failed search');
      TestAssertContains_(cycleReportRenderGs_(cf, new Date('2026-10-09T16:35:00+05:30')).plainBody, 'Check failed', 'CR-3: the bounces table has the row');
    }
    TestAssertContains_(bad.plainBody, '3 of 7 (43%) accepted by Gmail', 'render: the execution rate shows numerator and denominator');
    TestAssertContains_(bad.html, 'Daily Cycle Report', 'render: the HTML carries the title');
    const good = cycleReportRenderGs_(clean, now);
    TestAssertEqual_(good.subject, 'Email Ops cycle report 9 Oct 2026: all clear (1 of 1 emails accepted by Gmail, 1 had nothing to send)', 'render: an all-clear subject says so and notes skipped emails');
    TestAssert_(good.plainBody.indexOf('Needs attention') === -1, 'render: no attention table when there is nothing to attend to');
    const none = cycleReportRenderGs_(empty, now);
    TestAssertEqual_(none.subject, 'Email Ops cycle report 9 Oct 2026: no emails recorded in this cycle', 'render: an empty cycle is never called all clear');
    const many = [];
    for (let i = 0; i < 40; i++) many.push(L('allIssues17', 'FAILED', { bucket_label: 'Bucket ' + i }));
    const big = cycleReportRenderGs_(cycleReportDataGs_({ window: win, ledgerRows: many, exclusionRows: [], incidentRows: [] }), now);
    TestAssertContains_(big.plainBody, 'First 30 of 40', 'render: a long attention list is cut at 30 rows and says so');
    TestAssert_(big.plainBody.indexOf('Bucket 29') !== -1 && big.plainBody.indexOf('Bucket 30') === -1, 'render: …and rows 31 onwards really are left out');

    // ================= end to end: a real cycle, then the report =================
    const reportNow = function () { return new Date(Date.now() + 60000); };
    {
      const ss = TestCR_world_(TestCR_standardLeads_);
      TestFixture_bind_(ss);
      sendAllIssuesEmails();
      TestGmailLog_.sent.length = 0;
      const draftsAfter17 = TestGmailLog_.drafts.length;
      const built = sendEmailCycleReport_({ now: reportNow() });
      TestAssertEqual_(TestGmailLog_.drafts.length, draftsAfter17 + 1, 'report: exactly one email is sent besides the 17:00 email');
      const mail = TestGmailLog_.drafts[TestGmailLog_.drafts.length - 1];
      TestAssertEqual_(mail.to, TEST_EMAIL_PRIMARY_, 'report: it goes to the ops address only');
      TestAssertEqual_(mail.cc, '', 'report: …with no Cc');
      TestAssertContains_(mail.subject, 'all clear (1 of 1 emails accepted by Gmail)', 'report: a clean cycle is all clear');
      TestAssertContains_(mail.body, '17:00 All-Issues', 'report: the plain part names the 17:00 job');
      TestAssertContains_(mail.htmlBody, '17:00 All-Issues', 'report: the HTML names the 17:00 job');
      TestAssert_(built && built.data.allClear, 'report: the returned data says all clear');
      // once a day
      const draftsBefore = TestGmailLog_.drafts.length;
      TestAssertEqual_(sendEmailCycleReport_({ now: reportNow() }), null, 'report: a second run the same day sends nothing');
      TestAssertEqual_(TestGmailLog_.drafts.length, draftsBefore, 'report: …no second email');
      sendEmailCycleReport_({ now: reportNow(), force: true });
      TestAssertEqual_(TestGmailLog_.drafts.length, draftsBefore + 1, 'report: force sends it again on purpose');
    }
    {
      // an error cycle: one bucket's send is refused
      const ss = TestCR_world_(TestCR_standardLeads_);
      TestFixture_bind_(ss);
      GmailApp.createDraft = function () { return { send: function () { throw new Error('Gmail operation not allowed for this user'); } }; };
      sendAllIssuesEmails();
      GmailApp = TestMockGmailApp_({});
      TestGmailLog_.sent.length = 0;
      sendEmailCycleReport_({ now: reportNow() });
      const mail = TestGmailLog_.drafts[TestGmailLog_.drafts.length - 1];
      TestAssertContains_(mail.subject, 'need attention (0 of 1 emails accepted by Gmail)', 'report (error cycle): the subject counts what needs attention');
      TestAssertContains_(mail.body, 'Needs attention (1)', 'report (error cycle): the failed email is listed');
      TestAssertContains_(mail.body, 'FAILED', 'report (error cycle): …with its status');
      TestAssertContains_(mail.body, 'Incidents in this cycle', 'report (error cycle): the incident the failure raised is listed');
      TestAssertContains_(mail.body, 'SENT', 'report (error cycle): …with the fact that you were told');
    }
    {
      // nothing recorded at all
      TestFixture_bind_(TestCR_world_(null));
      sendEmailCycleReport_({ now: reportNow() });
      TestAssertContains_(TestGmailLog_.drafts[0].subject, 'no emails recorded in this cycle', 'report (no data): an empty cycle says so');
    }
    {
      // test mode
      const ss = TestCR_world_(TestCR_standardLeads_);
      TestFixture_bind_(ss);
      TEST_MODE_OVERRIDE_EMAIL_ = TEST_EMAIL_PRIMARY_;
      try {
        sendEmailCycleReport_({ now: reportNow() });
        sendEmailCycleReport_({ now: reportNow() });
      } finally { TEST_MODE_OVERRIDE_EMAIL_ = ''; }
      TestAssertEqual_(TestGmailLog_.drafts.length, 2, 'report (test mode): the once-a-day guard is not consumed or honoured');
      TestAssertContains_(TestGmailLog_.drafts[0].subject, '[TEST MODE]', 'report (test mode): the subject says so');
      TestAssertEqual_(PropertiesService.getScriptProperties().getProperty(CYCLE_REPORT_SENT_PROPERTY_), null, 'report (test mode): nothing is recorded as sent');
    }

    {
      // CR-2 (audit 2026-10-13): the scheduled run stops at 16:30, so 17:00 rows planned after it are counted tomorrow only; a manual run still shows them
      const ss = TestCR_world_(null);
      TestFixture_bind_(ss);
      const h = emailLedgerOpenGs_(ss);
      const plan = function (id, day) { return { emailId: id, job: 'allIssues17', dayKey: day, region: 'Pune', bucketLabel: id, primaryRole: 'A1', to: TEST_EMAIL_PRIMARY_, leadIds: ['1'], initialStatus: 'SKIPPED' }; };
      emailLedgerPlanGs_(h, [plan('YDAY', '2026-10-08'), plan('TODAY', '2026-10-09')]);
      const sh = ss.getSheetByName(EMAIL_LEDGER_SHEET_);
      sh.getRange(h.rowById.YDAY, emailLedgerCol_('planned_at'), 1, 1).setValues([[new Date('2026-10-08T17:01:00+05:30')]]);
      sh.getRange(h.rowById.TODAY, emailLedgerCol_('planned_at'), 1, 1).setValues([[new Date('2026-10-09T16:46:00+05:30')]]);
      const at = new Date('2026-10-09T16:50:00+05:30');
      const sched = buildEmailCycleReportGs_(ss, at, { scheduled: true }), manual = buildEmailCycleReportGs_(ss, at);
      TestAssertEqual_(sched.data.totals.planned + ',' + sched.data.cycle.end.toISOString() + ',' + manual.data.totals.planned, '1,2026-10-09T11:00:00.000Z,2', 'CR-2: the scheduled report ends at 16:30 and leaves today\'s 17:00 rows to tomorrow; a manual run still counts them');
      const realBuild = buildEmailCycleReportGs_;
      let seen = null;
      buildEmailCycleReportGs_ = function (s2, n, o) { seen = o; return realBuild(s2, n, o); };
      try { sendEmailCycleReport(); } finally { buildEmailCycleReportGs_ = realBuild; }
      TestAssertEqual_(!!(seen && seen.scheduled), true, 'CR-2: the trigger entry point builds the scheduled report');
    }

    // ================= Leads-tab freshness (decision D4) =================
    TestAssertEqual_([0, 3, 3.01, 5, 5.01, 30].map(function (h) { return leadsFreshnessLevelGs_(h); }).join(','), 'GREEN,GREEN,AMBER,AMBER,RED,RED', 'freshness level: up to 3 h is GREEN, over 3 h AMBER, over 5 h RED');
    {
      const fresh = function (level, text) { return { level: level, ageHours: level === 'UNKNOWN' ? null : 4, newest: null, text: text || level + ': text' }; };
      const mk = function (fr) { return cycleReportDataGs_({ window: win, ledgerRows: [L('allIssues17', 'ACCEPTED', { leads_sent: 2 })], exclusionRows: [], incidentRows: [], configProblems: [], freshness: fr }); };
      TestAssertEqual_(mk(fresh('GREEN')).allClear, true, 'freshness data: GREEN does not change anything');
      const amber = mk(fresh('AMBER', 'AMBER: the newest lead was assigned 4 h ago'));
      TestAssertEqual_(amber.allClear + ',' + amber.attention.length + ',' + amber.attention[0].status, 'false,1,LEADS AMBER', 'freshness data: AMBER is an attention item and means not all clear');
      TestAssertEqual_(mk(fresh('RED')).attention[0].status, 'LEADS RED', 'freshness data: RED too');
      TestAssertEqual_(mk(fresh('UNKNOWN')).allClear, true, 'freshness data: UNKNOWN (cannot be judged) is shown but never raised as a problem it cannot prove');
      TestAssertContains_(cycleReportRenderGs_(amber, now).plainBody, 'Leads tab freshness | AMBER: the newest lead was assigned 4 h ago', 'freshness render: the readiness table shows the text');
      TestAssertContains_(cycleReportRenderGs_(amber, now).plainBody, 'LEADS AMBER', 'freshness render: and the attention table lists it');
    }
    {
      const freshOf = function (rowsFn) { return cycleLeadsFreshnessGs_(TestCR_world_(rowsFn), new Date()); };
      const hoursAgo = function (h) { return new Date(Date.now() - h * 3600000); };
      const withLead = function (when) { return function (header) { return [TestFixture_leadRow_(header, { lead_id: 'L-F', client_id: 'C-F', lead_assigned_at: when })]; }; };
      const g = freshOf(withLead(hoursAgo(1)));
      TestAssertEqual_(g.level + ',' + Math.round(g.ageHours), 'GREEN,1', 'freshness: a lead assigned an hour ago is GREEN');
      TestAssertEqual_(freshOf(withLead(hoursAgo(4))).level, 'AMBER', 'freshness: 4 hours is AMBER');
      TestAssertEqual_(freshOf(withLead(hoursAgo(6))).level, 'RED', 'freshness: 6 hours is RED');
      TestAssertContains_(freshOf(withLead(hoursAgo(6))).text, 'would describe stale data', 'freshness: RED says why it matters');
      const mixed = freshOf(function (header) {
        return [TestFixture_leadRow_(header, { lead_id: 'L-1', client_id: 'C-1', lead_assigned_at: hoursAgo(6) }), TestFixture_leadRow_(header, { lead_id: 'L-2', client_id: 'C-2', lead_assigned_at: new Date(Date.now() + 5 * 3600000) })];
      });
      TestAssertEqual_(mixed.level, 'RED', 'freshness: an assignment time in the future is ignored (bad data cannot make a stale tab look fresh)');
      const two = freshOf(function (header) { return [TestFixture_leadRow_(header, { lead_id: 'L-1', client_id: 'C-1', lead_assigned_at: hoursAgo(30) }), TestFixture_leadRow_(header, { lead_id: 'L-2', client_id: 'C-2', lead_assigned_at: hoursAgo(2) })]; });
      TestAssertEqual_(two.level, 'GREEN', 'freshness: the NEWEST lead decides, not the oldest');
      TestAssertContains_(freshOf(withLead(hoursAgo(6))).text, 'older than 5 h', 'freshness: RED names the 5 h line');
      TestAssertContains_(freshOf(withLead(hoursAgo(4))).text, 'older than 3 h', 'freshness: AMBER names the 3 h line');
      TestAssertEqual_(freshOf(null).level, 'UNKNOWN', 'freshness: a Leads tab with no leads is UNKNOWN');
      TestAssertEqual_(cycleLeadsFreshnessGs_(TestMockSpreadsheet_({}), new Date()).level, 'UNKNOWN', 'freshness: an unreadable Leads tab is UNKNOWN, not a crash');
      // P3 (2026-12-11): a leads tab this run already read is reused (no sheet read at all); otherwise only the lead_assigned_at column is read.
      TestAssertEqual_(cycleLeadsFreshnessGs_(TestMockSpreadsheet_({}), new Date(), { colIndex: { lead_assigned_at: 0 }, dataRows: [[hoursAgo(1)]] }).level, 'GREEN', 'P3 freshness: the leads tab already read by the re-route review is reused');
      const ssCol = TestCR_world_(withLead(hoursAgo(4)));
      const colRead = cycleLeadsAssignedAtColumnGs_(ssCol);
      TestAssertEqual_(Object.keys(colRead.colIndex).join(',') + '|' + colRead.dataRows.length + '|' + colRead.dataRows[0].length, 'lead_assigned_at|1|1', 'P3 freshness: on its own it reads just the lead_assigned_at column');
      let sharedReads = 0;
      const sharedTab = readLeadsTab_(ssCol);
      const readOnce = function () { sharedReads++; return sharedTab; };
      TestAssertEqual_(JSON.stringify(emailRerouteOpenLeadsByNameGs_(ssCol, readOnce)) === JSON.stringify(emailRerouteOpenLeadsByNameGs_(ssCol)) && sharedReads === 1, true, 'P3 re-route review: counts open leads from the read it is handed, same answer as reading itself');
      // end to end: a stale tab shows in the report that goes to Snehil
      const ssS = TestCR_world_(function (header) { return [TestFixture_leadRow_(header, { lead_id: 'L-STALE', client_id: 'C-STALE', lead_assigned_at: hoursAgo(6) })]; });
      TestFixture_bind_(ssS);
      sendAllIssuesEmails();
      const built = sendEmailCycleReport_({ now: new Date(Date.now() + 60000) });
      TestAssert_(built.data.freshness.level === 'RED' && built.data.allClear === false, 'freshness report: a RED Leads tab means the report is not all clear');
      TestAssertContains_(built.plainBody, 'LEADS RED', 'freshness report: and says so');
    }

    // ================= the Daily_Report row =================
    {
      const ssD = TestCR_world_(TestCR_standardLeads_);
      TestFixture_bind_(ssD);
      sendAllIssuesEmails();
      const dailyNow = new Date(Date.now() + 60000); // the report time; its IST day is the row's day (a run just before midnight crosses into the next day)
      const day = istDayKeyGs_(dailyNow);
      sendEmailCycleReport_({ now: dailyNow });
      const daily = function () { return TestEL_objects_(ssD.getSheetByName(CYCLE_REPORT_DAILY_SHEET_), CYCLE_REPORT_DAILY_HEADERS_); };
      TestAssertEqual_(daily().length, 1, 'daily row: one row is written');
      const d = daily()[0];
      TestAssertEqual_([d.report_day, d.planned, d.accepted, d.failed, d.leads_sent, d.all_clear, d.leads_freshness].join(','), day + ',1,1,0,2,yes,GREEN', 'daily row: the day, the counts, all-clear and the freshness level');
      TestAssert_(d.sent_at instanceof Date && d.window_start instanceof Date && d.window_end instanceof Date, 'daily row: the send time and the cycle window are stored');
      sendEmailCycleReport_({ now: dailyNow, force: true });
      TestAssertEqual_(daily().length, 1, 'daily row: a forced re-send the same day UPDATES the row instead of adding a second');
      const other = cycleReportDataGs_({ window: win, ledgerRows: [], exclusionRows: [], incidentRows: [] });
      cycleReportRecordDailyGs_(ssD, other, new Date(Date.now() + 30 * 3600000));
      TestAssertEqual_(daily().length + ',' + daily()[1].planned, '2,0', 'daily row: a different day gets its own row');
      const failing = cycleReportDataGs_({ window: win, ledgerRows: [L('allIssues17', 'FAILED')], exclusionRows: [], incidentRows: [] });
      cycleReportRecordDailyGs_(ssD, failing, new Date(Date.now() + 54 * 3600000));
      TestAssertEqual_(daily().length + ',' + daily()[2].failed + ',' + daily()[2].all_clear, '3,1,no', 'daily row: a day with a failed email is recorded as NOT all clear');
      // a broken Daily_Report sheet never stops the report
      const ssB = TestCR_world_(TestCR_standardLeads_);
      ssB._sheets['Daily_Report'] = TestMockSheet_('Daily_Report', [['wrong', 'header']]);
      TestFixture_bind_(ssB);
      sendAllIssuesEmails();
      const draftsBefore = TestGmailLog_.drafts.length;
      sendEmailCycleReport_({ now: new Date(Date.now() + 60000) });
      TestAssertEqual_(TestGmailLog_.drafts.length, draftsBefore + 1, 'daily row: a broken Daily_Report sheet does not stop the report email');
      TestAssertEqual_(ssB.getSheetByName('Daily_Report').getLastRow(), 1, 'daily row: and nothing is written into the unrecognised sheet');
      // test mode
      const ssT = TestCR_world_(TestCR_standardLeads_);
      TestFixture_bind_(ssT);
      TEST_MODE_OVERRIDE_EMAIL_ = TEST_EMAIL_PRIMARY_;
      try { sendEmailCycleReport_({ now: new Date(Date.now() + 60000) }); } finally { TEST_MODE_OVERRIDE_EMAIL_ = ''; }
      TestAssert_(!ssT.getSheetByName(CYCLE_REPORT_DAILY_SHEET_), 'daily row: test mode writes nothing');
    }

    // ================= the trigger entry points =================
    {
      const ss = TestCR_world_(TestCR_standardLeads_);
      TestFixture_bind_(ss);
      sendEmailCycleReport();
      TestAssertEqual_(readEmailJobRunGs_(CYCLE_REPORT_JOB_).status, 'completed', 'trigger: the run is recorded (so the watchdog can see it)');
      TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'trigger: one report is sent');
      // a crash alerts at once and is re-thrown
      TestFixture_bind_(ss);
      const realBuild = buildEmailCycleReportGs_;
      buildEmailCycleReportGs_ = function () { throw new Error('simulated report failure'); };
      try { TestAssertThrows_(function () { sendEmailCycleReport(); }, 'trigger: a crash is re-thrown (Executions shows Failed)'); } finally { buildEmailCycleReportGs_ = realBuild; }
      const crash = TestGmailLog_.sent.filter(function (e) { return /sendEmailCycleReport crashed/.test(e.subject); });
      TestAssertEqual_(crash.length, 1, 'trigger: a crash raises one alert');
      TestAssertEqual_(readEmailJobRunGs_(CYCLE_REPORT_JOB_).status, 'failed', 'trigger: …and the run record says failed');
      // the forced re-send
      TestFixture_bind_(ss);
      sendEmailCycleReport();
      sendEmailCycleReportNow();
      TestAssertEqual_(TestGmailLog_.drafts.length, 2, 'trigger: sendEmailCycleReportNow sends again even though today\'s report went out');
    }
    {
      // The report must never take the script-wide job lock: a nearMinute(30) trigger can still be running when the 17:00 job fires (from 16:45), and a lock held
      // then would make the PRIMARY send skip. It also must not be skipped itself because an email job holds the lock.
      const ss = TestCR_world_(TestCR_standardLeads_);
      TestFixture_bind_(ss);
      LockService = TestMockLockService_({ denyLock: true }); // pretend another job holds the lock
      sendEmailCycleReport();
      TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'no lock: the report is sent even while another job holds the script lock');
      TestAssertEqual_(LockService._state.tryLockCalls + ',' + LockService._state.getCalls, '0,0', 'no lock: it never even asks for the script lock, so it can never make the 17:00 job skip');
      TestAssert_(!TestGmailLog_.sent.some(function (e) { return /SKIPPED/.test(e.subject); }), 'no lock: nothing is raised as skipped');
      TestAssertEqual_(readEmailJobRunGs_(CYCLE_REPORT_JOB_).status, 'completed', 'no lock: the run is still recorded for the watchdog');
      sendEmailCycleReportNow();
      TestAssertEqual_(TestGmailLog_.drafts.length + ',' + LockService._state.tryLockCalls, '2,0', 'no lock: the deliberate re-send does not take the script lock either');
      LockService = TestMockLockService_();
    }
    {
      // setup installs ONE trigger near 16:30 IST and replaces its own earlier one
      ScriptApp = TestMockScriptApp_(['sendEmailCycleReport', 'someOtherJob']);
      setupEmailCycleReportTrigger();
      TestAssertEqual_(ScriptApp._state.created.length, 1, 'setup: exactly one trigger is created');
      const spec = ScriptApp._state.created[0];
      TestAssertEqual_(spec.fnName + ',' + spec.hour + ',' + spec.minute + ',' + spec.days + ',' + spec.tz, 'sendEmailCycleReport,16,30,1,Asia/Kolkata', 'setup: daily, near 16:30, in IST');
      TestAssertEqual_(ScriptApp._state.deleted.join(','), 'sendEmailCycleReport', 'setup: only its own earlier trigger is deleted');
    }

    // ================= the watchdog knows the 16:30 job =================
    {
      TestFixture_bind_(TestMockSpreadsheet_({}));
      const sched = emailJobScheduleGs_().sendEmailCycleReport;
      TestAssertEqual_(sched ? sched.hour + ':' + sched.minute + ' ' + sched.label : 'missing', '16:30 16:30 cycle report', 'watchdog: the schedule lists the 16:30 report with its minute');
      const at = function (iso) { return emailJobProblemsGs_(new Date(iso)).filter(function (p) { return p.job === 'sendEmailCycleReport'; }); };
      TestAssertEqual_(at('2026-10-09T16:59:00+05:30').length, 0, 'watchdog: before 17:00 (16:30 + the 30-minute grace) a missing report is not yet a problem');
      const late = at('2026-10-09T17:05:00+05:30');
      TestAssertEqual_(late.length + ',' + (late[0] ? late[0].kind : ''), '1,never_started', 'watchdog: at 17:05 a report that did not run is flagged');
      TestAssertContains_(late[0] ? late[0].detail : '', 'should have started by 17:00 IST', 'watchdog: …with the real deadline, 17:00');
      // the other jobs' wording is unchanged
      const o = emailJobProblemsGs_(new Date('2026-10-09T17:35:00+05:30')).filter(function (p) { return p.job === 'sendAllIssuesEmails'; });
      TestAssertContains_(o[0] ? o[0].detail : '', 'should have started by 17:30 IST', 'watchdog: the 17:00 job still has its 17:30 deadline text');
    }

    // ================= the 18:30 lead highlight summary (2026-12-16) =================
    {
      const Y = '2026-12-15', T = '2026-12-16';
      const led = function (job, day, ids, status, at) { return { job: job, cycle_day: day, status: status || 'ACCEPTED', lead_ids_json: JSON.stringify(ids), finished_at: at || new Date(day + 'T12:00:00+05:30') }; };
      const chains = {
        'rm one': { team: 'Pune', role: 'S1', tl: 'A1 One', tm: 'TM One', rh: 'RH One', ch: 'CH One' },
        'rm two': { team: 'Pune', role: 'S1', tl: 'A1 One', tm: 'TM One', rh: 'RH One', ch: 'CH One' },
        'rm three': { team: 'Thane', role: 'S1', tl: 'A1 Two', tm: '', rh: 'RH Two', ch: 'CH Two' },
        'loan exec': { team: 'Loan', role: 'Executive', tl: 'Zed', tm: '', rh: '', ch: 'Loan Head' },
        'presales rm': { team: 'Pre Sales', role: 'S1', tl: 'PS A1', tm: '', rh: 'PS Head', ch: '' },
      };
      const input = {
        today: T, yesterday: Y,
        ledgerRows: [
          led('allIssues17', Y, ['L1', 'L2', 'L3', 'L9', 'LP']),
          led('allIssues17', Y, ['L4']),
          led('morning10', T, ['L1', 'L2', 'L5', 'LP']),
          led('followup13', T, ['L1', 'L5', 'L6']),
          led('followup13', T, ['L7'], 'FAILED'),            // not sent: never counted
          led('chLevel10', T, ['L1', 'L8']),                 // the CH-level report: not a bucket email
          led('morning10', Y, ['L2', 'L3']),                 // yesterday's 10:00: outside the window
        ],
        rmsByLead: { L1: ['RM One'], L2: ['RM Two'], L3: ['RM Three'], L4: ['RM One'], L5: ['RM Three'], L6: ['RM One', 'RM Two'], L9: ['Loan Exec'], LP: ['Presales RM'] },
        chainFor: function (rm) { return chains[String(rm).toLowerCase()]; },
      };
      const d = leadHighlightDataGs_(input);
      TestAssertEqual_(d.slots.map(function (s) { return s.emails + '/' + s.leads; }).join(','), '2/4,1/3,1/3', 'highlight: emails and leads per email (Loan / Pre Sales and unsent emails left out)');
      const t = d.totals;
      TestAssertEqual_([t.s17, t.s10, t.s13, t.c17to10, t.c10to13, t.all3, t.cleared17, t.cleared10].join(','), '4,3,3,2,2,1,2,1', 'highlight: totals - carried 17->10 = L1,L2; 10->13 = L1,L5; all three = L1');
      TestAssertEqual_(d.excluded.total + ' ' + d.excluded.byTeam.map(function (x) { return x.team + ':' + x.leads; }).join(','), '2 Loan:1,Pre Sales:1', 'highlight: Loan and Pre Sales leads are left out and counted');
      const ch1 = d.root.children['CH One'];
      TestAssertEqual_(Object.keys(ch1.leads).sort().join(','), 'L1,L2,L4,L6', 'highlight: a CH counts the distinct leads of everyone under it (L6, held by two RMs, once)');
      const rm1 = ch1.children['RH One'].children['TM One'].children['A1 One'].children['RM One'];
      const n1 = leadHighlightCountsGs_(rm1.leads);
      TestAssertEqual_([n1.s17, n1.s10, n1.s13, n1.c17to10, n1.c10to13].join(','), '2,1,2,1,1', 'highlight: one RM - L1 in all three, L4 only at 17:00, L6 only at 13:00');
      TestAssert_(!!d.root.children['CH Two'].children['RH Two'].children['-'], 'highlight: a missing TM shows as "-"');
      TestAssertEqual_(Object.keys(d.root.children['CH Two'].leads).sort().join(','), 'L3,L5', 'highlight: the other CH');
      // a lead held by both a Pre Sales person and a sales RM: counted under the sales RM only, and said so
      const d3 = leadHighlightDataGs_(Object.assign({}, input, { rmsByLead: Object.assign({}, input.rmsByLead, { LP: ['Presales RM', 'RM Two'] }) }));
      TestAssertEqual_(d3.excluded.total + ' ' + d3.excluded.byTeam.map(function (x) { return x.team + ':' + x.leads; }).join(',') + ' ' + d3.excluded.alsoHeldBySales, '1 Loan:1 1', 'highlight: a shared Pre Sales lead is not in the left-out count');
      TestAssertContains_(leadHighlightRenderGs_(d3, new Date(T + 'T18:30:00+05:30')).plainBody, 'Left out: 1 Loan / Pre Sales lead(s) (Loan 1). 1 more lead(s) held by both', 'highlight render: the shared lead is explained');
      TestAssert_(Object.keys(d3.root.children['CH One'].leads).indexOf('LP') !== -1, 'highlight: the shared lead counts under the sales RM');
      // a lead no longer in the leads tab, and an RM not in RM_Hierarchy
      const d2 = leadHighlightDataGs_(Object.assign({}, input, { rmsByLead: { L1: ['Nobody Known'] } }));
      TestAssert_(!!d2.root.children['Not in the leads tab now'] && !!d2.root.children['Not in RM_Hierarchy'], 'highlight: leads not in the tab / RMs not in the hierarchy get their own group');
      // 2026-12-17: an RM whose own CH is blank goes under their RH's CH, not "(no CH on file)"
      const chains4 = Object.assign({}, chains, { 'new joiner': { team: 'Bangalore', role: 'S1', tl: '', tm: '', rh: 'RH Blr', ch: '' }, 'rh blr': { team: 'Bangalore', role: 'RH', tl: '', tm: '', rh: '', ch: 'CH Blr' }, 'orphan rm': { team: 'Bangalore', role: 'S1', tl: '', tm: '', rh: '', ch: '' } });
      const d4 = leadHighlightDataGs_(Object.assign({}, input, { rmsByLead: { L1: ['New Joiner'], L2: ['Orphan RM'] }, chainFor: function (rm) { return chains4[String(rm).toLowerCase()]; } }));
      TestAssert_(!!d4.root.children['CH Blr'] && !!d4.root.children['CH Blr'].children['RH Blr'], 'highlight: a blank CH falls back to the RH\'s CH');
      TestAssert_(!!d4.root.children['(no CH on file)'], 'highlight: nobody up the chain with a CH still shows "(no CH on file)"');
      // render: complete day and partial day
      const r = leadHighlightRenderGs_(d, new Date(T + 'T18:30:00+05:30'));
      TestAssertContains_(r.subject, 'Lead highlight summary - 16 Dec', 'highlight render: subject');
      TestAssert_(r.subject.indexOf('partial') === -1, 'highlight render: all three sent -> not partial');
      TestAssertContains_(r.plainBody, 'Today 10:00: 3 lead(s) - 2 carried forward from 17:00 (not moved by 10:00); 2 of the 17:00 leads were cleared.', 'highlight render: carried-forward line for 10:00');
      TestAssertContains_(r.plainBody, 'Today 13:00: 3 lead(s) - 2 carried forward from 10:00 (not moved by 13:00); 1 of the 10:00 leads were cleared.', 'highlight render: carried-forward line for 13:00');
      TestAssertContains_(r.plainBody, 'CH CH One (Pune): 3 | 2 | 2 | 2 | 1 | 1', 'highlight render: the CH row with its region');
      TestAssertContains_(r.plainBody, '                RM RM One: 2 | 1 | 2 | 1 | 1 | 1', 'highlight render: an RM row, indented under its A1');
      TestAssert_(r.html.indexOf('<table') !== -1 && r.html.indexOf('Loan') !== -1, 'highlight render: html table and the left-out note');
      TestAssertEqual_(r.html.split('<span style="color:#a5b4fc; font-size:10px; letter-spacing:.06em;">CH</span> ').length - 1, 2, 'highlight html: one band (and table) per CH');
      TestAssert_(r.html.indexOf('CH</span> CH One') < r.html.indexOf('CH</span> CH Two'), 'highlight html: the CH with most leads first');
      TestAssertContains_(r.html, 'RH</span> RH One <span style="color:#c7d2fe;">›</span> <span style="color:#9ca3af; font-size:9.5px;">TM</span> TM One', 'highlight html: the RH > TM > A1 group row');
      TestAssert_(r.html.indexOf('TM</span> -') === -1, 'highlight html: a missing level is left out of the group row');
      TestAssertContains_(r.html, 'Leads highlighted - 16 Dec', 'highlight html: header title');
      TestAssert_(r.html.indexOf('Partial summary') === -1, 'highlight html: no partial banner when all three were sent');
      const early = leadHighlightDataGs_(Object.assign({}, input, { ledgerRows: input.ledgerRows.filter(function (x) { return x.job !== 'followup13'; }) }));
      const r2 = leadHighlightRenderGs_(early, new Date(T + 'T11:00:00+05:30'));
      TestAssertContains_(r2.subject, 'partial: 13:00 (today) not sent yet', 'highlight render: send-now before 13:00 says what is missing');
      TestAssertContains_(r2.plainBody, '13:00 (today) - 16 Dec: NOT SENT YET', 'highlight render: the missing email is listed');
      TestAssertContains_(r2.html, 'Partial summary - 13:00 (today) not sent yet.', 'highlight html: the partial banner');
      TestAssertEqual_(leadHighlightDataGs_({ today: T, yesterday: Y, ledgerRows: [], rmsByLead: {} }).totals.s17, 0, 'highlight: nothing sent at all -> zeros, no crash');

      // ===== 2026-12-19 phases C1/C2: the lead monitor sections =====
      (function () {
        const MNOW = new Date('2026-12-19T18:30:00+05:30');
        const H = ['lead_id', 'RM', 'current_stage', 'row_scope', 'last_connect_time', 'next_followup_at', 'lead_closed_at', 'lead_closing_reason', 'closing_reason',
          'last_opp_intent', 'last_visit_intent', 'call_quality_avg', 'low_quality_calls', 'last_call_weakest_area', 'presale_rm', 'sales_handover_at', 'handover_vs_visit',
          'was_reopened', 'was_reactivated'];
        const row = function (o) { return H.map(function (h) { return o[h] === undefined ? '' : o[h]; }); };
        const dataRows = [
          row({ lead_id: 'C1', RM: 'RM A', current_stage: 'Closed', lead_closed_at: '2026-12-19 11:00:00', lead_closing_reason: 'Not Interested', last_opp_intent: 'Yes', row_scope: '7 days' }),
          row({ lead_id: 'C2', RM: 'RM A', current_stage: 'Closed', lead_closed_at: '2026-12-17 11:00:00', last_opp_intent: 'Yes', row_scope: '7 days' }),
          row({ lead_id: 'C3', RM: 'RM B', current_stage: 'Closed', lead_closed_at: '2026-12-19 12:00:00', last_opp_intent: 'No', row_scope: '7 days' }),
          row({ lead_id: 'R1', RM: 'RM B', current_stage: 'Suspect', was_reopened: 'Yes', row_scope: '7 days' }),
          row({ lead_id: 'R2', RM: 'RM B', current_stage: 'Opportunity', was_reactivated: 'Yes', row_scope: '7 days' }),
          row({ lead_id: 'H1', RM: 'Sales One', current_stage: 'Opportunity', presale_rm: 'Pre One', sales_handover_at: '2026-12-18 10:00:00', handover_vs_visit: 'Before visit' }),
          row({ lead_id: 'H2', RM: 'Sales One', current_stage: 'Opportunity', presale_rm: 'Pre One', sales_handover_at: '2026-12-01 10:00:00', handover_vs_visit: 'After visit' }),
        ];
        for (let i = 0; i < 6; i++) dataRows.push(row({ lead_id: 'Q' + i, RM: 'RM Q', current_stage: 'Suspect', call_quality_avg: i < 3 ? 2 : 3, low_quality_calls: i < 2 ? 1 : 0, last_call_weakest_area: i < 4 ? 'Next step' : 'Opening' }));
        for (let i = 0; i < 4; i++) dataRows.push(row({ lead_id: 'S' + i, RM: 'RM Small', current_stage: 'Suspect', call_quality_avg: 1 }));
        const pipelineRows = [
          row({ lead_id: 'P1', RM: 'RM P', current_stage: 'Opportunity', row_scope: 'Pipeline', last_connect_time: '2026-12-01 10:00:00', next_followup_at: '2026-12-10 10:00:00' }),
          row({ lead_id: 'P2', RM: 'RM P', current_stage: 'Gross EOI Application', row_scope: 'Pipeline', last_connect_time: '2026-12-15 10:00:00' }),
          row({ lead_id: 'P3', RM: 'RM P', current_stage: 'Opportunity', row_scope: 'Pipeline', last_connect_time: '2026-12-18 10:00:00', next_followup_at: '2026-12-25' }),
          row({ lead_id: 'P4', RM: 'RM P', current_stage: 'Opportunity', row_scope: 'Pipeline' }),
          row({ lead_id: 'P5', RM: 'RM P', current_stage: 'Booked', row_scope: 'Pipeline', last_connect_time: '2026-11-01 10:00:00' }),
        ];
        const m = leadMonitorDataGs_({ headers: H, dataRows: dataRows, pipelineRows: pipelineRows }, MNOW);
        TestAssertEqual_(m.pipelineOpen, 4, 'monitor C1: open Pipeline leads (Booked left out)');
        TestAssertEqual_(m.noCall.map(function (x) { return x.id + ':' + x.days; }).join(','), 'P4:null,P1:18', 'monitor C1: no call for 7+ days, longest first (none on record first)');
        TestAssertEqual_(m.noCall14, 2, 'monitor C1: 14+ days count');
        TestAssertEqual_(m.followupOverdue, 1, 'monitor C1: CRM follow-up date passed');
        const handed = function (given) { return leadMonitorDataGs_({ headers: H.concat('lead_assigned_at'), dataRows: [], pipelineRows: [pipelineRows[0].concat(given)] }, MNOW); };
        TestAssertEqual_(['2026-12-05 10:00:00', '2026-12-18 10:00:00'].map(function (g) { const x = handed(g); return [x.followupOverdue, x.noCall[0].followupOverdue, x.noCall[0].followup]; }), [[1, true, '2026-12-10'], [0, false, '']], 'monitor C1: a date from before the RM was given the lead is not counted');
        TestAssertEqual_(m.closure.map(function (x) { return x.id + ':' + x.reason + ':' + x.intent; }).join(','), 'C1:Not Interested:buying', 'monitor C1: closed in the last 24h with AI intent only');
        TestAssertEqual_(m.quality.map(function (x) { return x.rm + ':' + x.avg + ':' + x.low + ':' + x.weakest; }).join(','), 'RM Q:2.5:2:Next step', 'monitor C2: call quality per RM (5+ scored leads only)');
        TestAssertEqual_(m.handoverBefore + '/' + m.handoverAfter, '1/0', 'monitor C2: handovers in the last 7 days only');
        TestAssertEqual_(m.back.map(function (x) { return x.id + ':' + x.kind; }).join(','), 'R1:reopened', 'monitor C2: only OPEN reopened / reactivated leads');
        const fd = function (k) { return k; };
        const rr = leadMonitorRenderGs_(m, fd);
        const plain = rr.plain.join('\n');
        TestAssertContains_(plain, 'PIPELINE WATCH - 4 open Pipeline lead(s)', 'monitor render: pipeline line');
        TestAssertContains_(plain, '  P1 | RM P | Opportunity | 18 days since last call | follow-up date passed', 'monitor render: a pipeline row');
        TestAssertContains_(plain, 'CLOSURE REVIEW - 1 lead(s).', 'monitor render: closure line');
        TestAssertContains_(rr.html, 'Call quality by RM', 'monitor html: quality section');
        TestAssertEqual_(leadMonitorRenderGs_({ hasColumns: false }, fd).html, '', 'monitor render: an import without the new columns adds nothing');
        TestAssertEqual_(leadMonitorDataGs_({ headers: ['lead_id', 'RM'], dataRows: [['1', 'A']], pipelineRows: [] }, MNOW).hasColumns, false, 'monitor: old import -> hasColumns false');
        const withMon = leadHighlightRenderGs_(Object.assign({}, d, { monitor: m }), new Date(T + 'T18:30:00+05:30'));
        TestAssertContains_(withMon.subject, '+ lead monitor', 'monitor: the summary subject says it carries the monitor');
        TestAssert_(withMon.html.indexOf('Pipeline watch') > withMon.html.indexOf('Leads highlighted'), 'monitor: the sections come after the highlight table');
        TestAssertContains_(withMon.plainBody, '=== LEAD MONITOR ===', 'monitor: plain text carries the sections');
      })();
    }

    TestAssertOnlyTestEmails_();
  } finally {
    TEST_MODE_OVERRIDE_EMAIL_ = '';
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runCycleReportTestsNow() { runCycleReportTests_(); }
