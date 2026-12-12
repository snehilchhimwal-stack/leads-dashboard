/**
 * Tests: RmDailyPilot.gs - the RM daily report pilot (2026-12-12). Run runRmDailyPilotTestsNow() from the function dropdown, or via
 * runAllTests() (Tests_RunAll.gs). Everything is in-memory (sheets, Gmail, Properties, triggers are fakes - see Tests_Mocks.gs).
 */

const TestRP_HEADER_ = ['row_kind', 'rm_id', 'RM', 'lead_id', 'held_as', 'group_source', 'current_stage', 'project', 'lead_created_at', 'held_since',
  'followup_at', 'last_connect', 'last_connect_time', 'call_attempts', 'call_connected', 'activity', 'activity_at', 'activity_by'];

// One rm_pilot row from a partial object. Pure.
function TestRP_row_(o) { return TestRP_HEADER_.map(function (k) { return o[k] === undefined ? '' : o[k]; }); }
function TestRP_open_(rm, id, o) {
  const base = { row_kind: 'open', rm_id: 1, RM: rm, lead_id: id, held_as: 'assigned', group_source: 'google', current_stage: 'Suspect', project: 'Test Project',
    call_attempts: 3, call_connected: 1 };
  Object.keys(o || {}).forEach(function (k) { base[k] = o[k]; });
  return TestRP_row_(base);
}
function TestRP_act_(rm, id, activity, at, o) {
  const base = { row_kind: 'activity', rm_id: 1, RM: rm, lead_id: id, group_source: 'meta', current_stage: 'Opportunity', project: 'Test Project',
    activity: activity, activity_at: at, activity_by: 'Test Sales RM' };
  Object.keys(o || {}).forEach(function (k) { base[k] = o[k]; });
  return TestRP_row_(base);
}
function TestRP_data_(rows) {
  return { colIndex: rmPilotColIndexGs_(TestRP_HEADER_), dataRows: rows };
}
function TestRP_world_(rows) {
  const ss = TestMockSpreadsheet_({
    'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
    'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
  });
  if (rows) ss._sheets[RM_PILOT_TAB_] = TestMockSheet_(RM_PILOT_TAB_, [TestRP_HEADER_.map(function () { return ''; }), TestRP_HEADER_].concat(rows));
  return ss;
}

// Swaps in a fresh world inside one suite run (sheet, Gmail log, script properties) without resetting the tally.
function TestRP_use_(ss) {
  SpreadsheetApp.getActiveSpreadsheet = function () { return ss; };
  TestGmailLog_reset_();
  PropertiesService = TestMockPropertiesService_();
  return ss;
}

function runRmDailyPilotTests_() {
  TestEnv_setUp_('Tests_RmDailyPilot', TestRP_world_(null));
  try {
    const now = new Date('2026-12-12T09:30:00+05:30');
    const d = function (s) { return new Date(s + '+05:30'); };

    // ================= dates =================
    TestAssertEqual_(rmPilotDateGs_('2026-12-10 14:05:00').toISOString(), '2026-12-10T08:35:00.000Z', 'date: a "YYYY-MM-DD HH:mm:ss" string is read as IST');
    TestAssertEqual_(rmPilotDateGs_('2026-12-10').toISOString(), '2026-12-09T18:30:00.000Z', 'date: a bare day is IST midnight');
    TestAssertEqual_(rmPilotDateGs_(d('2026-12-10T10:00:00')).toISOString(), '2026-12-10T04:30:00.000Z', 'date: a real Date passes through');
    TestAssertEqual_(rmPilotDateGs_(''), null, 'date: blank -> null');
    TestAssertEqual_(rmPilotDateGs_('soon'), null, 'date: text -> null');

    // ================= why a lead is due =================
    const due = function (o) { return rmPilotDueReasonGs_(o, now); };
    TestAssertEqual_(due({ followupAt: d('2026-12-11T18:00:00'), callAttempts: 4 }).label, 'Follow-up overdue (11 Dec)', 'due: a follow-up before today is overdue, with its date');
    TestAssertEqual_(due({ followupAt: d('2026-12-12T00:00:00'), callAttempts: 4 }).rank, 1, 'due: a follow-up at 00:00 today is due today, not overdue');
    TestAssertEqual_(due({ followupAt: d('2026-12-12T18:00:00'), callAttempts: 4 }).label, 'Follow-up today', 'due: a follow-up later today');
    TestAssertEqual_(due({ followupAt: d('2026-12-13T00:00:00'), callAttempts: 4, lastConnectTime: d('2026-11-01T10:00:00') }), null,
      'due: a follow-up booked for tomorrow is not due, even with no contact for weeks');
    TestAssertEqual_(due({ followupAt: d('2026-12-13T10:00:00'), callAttempts: 0 }).label, 'Not called yet', 'due: a lead never called is due even with a follow-up ahead');
    TestAssertEqual_(due({ callAttempts: 2, lastConnectTime: d('2026-12-05T09:30:00') }).label, 'No contact for 7 days', 'due: exactly 7 days with no follow-up is due');
    TestAssertEqual_(due({ callAttempts: 2, lastConnectTime: d('2026-12-05T09:31:00') }), null, 'due: one minute short of 7 days is not due');
    TestAssertEqual_(due({ callAttempts: 2, heldSince: d('2026-11-20T10:00:00') }).label, 'No contact for 21 days', 'due: no call status at all falls back to when the lead was given to the RM');
    TestAssertEqual_(due({ callAttempts: 2, lastConnectTime: d('2026-12-11T10:00:00') }), null, 'due: contacted yesterday, no follow-up booked -> not due');

    // ================= labels and order =================
    TestAssertEqual_(rmPilotSourceLabelGs_('sms'), 'SMS', 'source label: SMS');
    TestAssertEqual_(rmPilotSourceLabelGs_('webengage'), 'WebEngage', 'source label: WebEngage');
    TestAssertEqual_(rmPilotSourceLabelGs_('Agency'), 'Agency', 'source label: as written');
    TestAssertEqual_(rmPilotSourceLabelGs_(''), 'Unknown', 'source label: blank');

    const rows = [
      TestRP_open_('Test RM One', 'L-META-SUS', { group_source: 'meta', followup_at: '2026-12-10 11:00:00' }),
      TestRP_open_('Test RM One', 'L-GOOG-SUS', { group_source: 'google', followup_at: '2026-12-12 15:00:00' }),
      TestRP_open_('Test RM One', 'L-GOOG-OPP', { group_source: 'google', current_stage: 'Opportunity', followup_at: '2026-12-12 17:00:00' }),
      TestRP_open_('Test RM One', 'L-GOOG-NU', { group_source: 'google', current_stage: 'Not Updated', call_attempts: 0 }),
      TestRP_open_('Test RM One', 'L-AGENCY', { group_source: 'Agency', call_attempts: 0 }),
      TestRP_open_('Test RM One', 'L-DATABANK', { group_source: 'databank', call_attempts: 0 }),
      TestRP_open_('Test RM One', 'L-OTHER', { group_source: 'other', call_attempts: 0 }),
      TestRP_open_('Test RM One', 'L-SMS', { group_source: 'sms', call_attempts: 0 }),
      TestRP_open_('Test RM One', 'L-OK', { group_source: 'google', followup_at: '2026-12-14 11:00:00' }),                       // not due
      TestRP_open_('Test RM One', 'L-CLOSED', { group_source: 'google', current_stage: 'Closed', call_attempts: 0 }),           // closed: never listed
      TestRP_open_('Test RM Two', 'L-NOT-MINE', { group_source: 'google', call_attempts: 0 }),                                  // another RM
      TestRP_open_('test rm one ', 'L-CASE', { group_source: 'meta', current_stage: 'Opportunity', call_attempts: 0 }),          // name case/space differ
      TestRP_act_('Test RM One', 'L-V1', 'Visit Done', '2026-12-11 12:00:00'),
      TestRP_act_('Test RM One', 'L-V1', 'Visit Done', '2026-12-11 12:00:00'),                                                   // duplicate row
      TestRP_act_('Test RM One', 'L-V2', 'Revisit Done', '2026-12-01 12:00:00'),
      TestRP_act_('Test RM One', 'L-V3', 'Video Call Done', '2026-11-20 12:00:00'),
      TestRP_act_('Test RM One', 'L-V4', 'HPOP Done', '2026-11-12 00:00:00'),                                                    // exactly 30 days before today 00:00: in
      TestRP_act_('Test RM One', 'L-V5', 'Visit Done', '2026-11-11 23:59:00'),                                                   // 31 days: out
      TestRP_act_('Test RM Two', 'L-V6', 'Visit Done', '2026-12-11 12:00:00'),                                                   // another RM
    ];
    const built = rmPilotBuildGs_('Test RM One', TestRP_data_(rows), now);
    TestAssertEqual_(built.due.map(function (l) { return l.lead_id; }).join(','),
      'L-GOOG-OPP,L-GOOG-SUS,L-GOOG-NU,L-CASE,L-META-SUS,L-AGENCY,L-SMS,L-DATABANK,L-OTHER',
      'build: sources in the owner\'s order (Google, Meta, Agency, SMS, Databank, then any other), highest stage first inside each');
    TestAssertEqual_(built.openCount, 10, 'build: open count = every open lead the RM holds (closed and other RMs left out)');
    TestAssertEqual_(built.activities.map(function (a) { return a.lead_id; }).join(','), 'L-V1,L-V2,L-V3,L-V4', 'build: visit events of the last 30 days, newest first, duplicates once');
    TestAssertEqual_(JSON.stringify(built.counts), JSON.stringify({ 'Visit Done': 1, 'Revisit Done': 1, 'HPOP Done': 1, 'Video Call Done': 1 }), 'build: one count per kind');
    const metaSus = built.due.filter(function (l) { return l.lead_id === 'L-META-SUS'; })[0];
    TestAssertEqual_(metaSus.reason, 'Follow-up overdue (10 Dec)', 'build: each lead carries its reason');

    // stage order inside one source, then reason, then follow-up time
    const order = rmPilotBuildGs_('Test RM One', TestRP_data_([
      TestRP_open_('Test RM One', 'S-LATE', { followup_at: '2026-12-12 18:00:00' }),
      TestRP_open_('Test RM One', 'S-EARLY', { followup_at: '2026-12-12 10:00:00' }),
      TestRP_open_('Test RM One', 'S-OVERDUE', { followup_at: '2026-12-01 10:00:00' }),
      TestRP_open_('Test RM One', 'EOI', { current_stage: 'Gross EOI Application', followup_at: '2026-12-12 18:00:00' }),
      TestRP_open_('Test RM One', 'BOOKED', { current_stage: 'Booked', followup_at: '2026-12-12 18:00:00' }),
    ]), now);
    TestAssertEqual_(order.due.map(function (l) { return l.lead_id; }).join(','), 'BOOKED,EOI,S-OVERDUE,S-EARLY,S-LATE',
      'build: Booked > Gross EOI > Suspect; inside a stage overdue first, then by follow-up time');

    // ================= email content =================
    const opts = rmPilotReportOptsGs_('Test RM One', built);
    TestAssertEqual_(opts.sections.map(function (s) { return s.heading; }).join(' | '),
      'Google | Meta | Agency | SMS | Databank | Other | Visits, Revisits, HPOP and VC Done - last 30 days', 'email: one section per source in order, visits last');
    TestAssertEqual_(opts.kpis.map(function (k) { return k.value; }).join(','), '9,1,2,2', 'email: tiles = to action, overdue, visits+revisits, HPOP+VC');
    TestAssertEqual_(opts.sections[0].rows[0].join('|'), 'L-GOOG-OPP|Opportunity|Test Project|Follow-up today|Updated', 'email: a lead row');
    TestAssertEqual_(opts.sections[0].rows[2][4], 'Not called', 'email: a lead never called says so');
    TestAssertContains_(opts.sections[6].subheading, 'Visit Done 1 · Revisit Done 1 · HPOP Done 1 · Video Call Done 1', 'email: the visit section sums each kind');
    const html = renderOvernightReportEmailHTML_(opts), plain = plainTextReportGs_(opts);
    built.due.forEach(function (l) { TestAssertContains_(plain, l.lead_id, 'email: plain text lists ' + l.lead_id); TestAssertContains_(html, l.lead_id, 'email: html lists ' + l.lead_id); });
    const empty = rmPilotReportOptsGs_('Test RM One', { due: [], activities: [], openCount: 3, counts: {} });
    TestAssertContains_(empty.action, 'Nothing is due today', 'email: an empty day says nothing is due');
    TestAssertContains_(empty.sections[0].rows[0][1], 'None in the last 30 days', 'email: no visits says so');
    TestAssertEqual_(rmPilotSubjectGs_('Test RM One', '12 Dec 2026', true), '[PREVIEW] (Test RM One) Daily Leads To Action - 12 Dec 2026', 'subject: preview');
    TestAssertEqual_(rmPilotSubjectGs_('Test RM One', '12 Dec 2026', false), '(Test RM One) Daily Leads To Action - 12 Dec 2026', 'subject: real');

    // ================= sending =================
    // Preview mode (property not set): goes to the ops address, never the RM; once a day.
    let ss = TestRP_use_(TestRP_world_(rows));
    let hier = loadRmHierarchyAndEmails_(ss);
    let ctx = { data: rmPilotReadTabGs_(ss), now: now, hierarchyData: hier, ledger: null };
    TestAssertEqual_(ctx.data.dataRows.length, rows.length, 'read: every data row from row 3 on');
    let out = rmPilotSendOneGs_('Test CH Self', ctx);
    TestAssertContains_(out, 'nothing sent', 'send: an RM with no rows gets nothing');
    TestAssertEqual_(TestGmailLog_.drafts.length, 0, 'send: …and no email');
    out = rmPilotSendOneGs_('Test RM One', ctx);
    TestAssertContains_(out, 'preview sent: 9 lead(s) to action, 4 visit/VC event(s)', 'send: preview mode by default');
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'send: one email');
    TestAssertEqual_(TestGmailLog_.drafts[0].to, TEST_EMAIL_PRIMARY_, 'send: the preview goes to the ops address');
    TestAssertContains_(TestGmailLog_.drafts[0].subject, '[PREVIEW] (Test RM One) Daily Leads To Action', 'send: preview subject');
    TestAssertEqual_(rmPilotSendOneGs_('Test RM One', ctx), 'already sent today', 'send: a second run the same day sends nothing');
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'send: …still one email');

    // Live mode: to the RM's own address from RM_Hierarchy; a missing address is an error (alerted by the caller), not a silent skip.
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_SEND_TO_RM_PROP_, 'yes');
    TestAssertEqual_(rmPilotSendsToRmGs_(), true, 'live: the property turns it on');
    const chRows = rows.map(function (r) { const c = r.slice(); if (c[2] === 'Test RM One') c[2] = 'Test CH Self'; return c; });
    ctx = { data: TestRP_data_(chRows), now: now, hierarchyData: hier, ledger: null };
    out = rmPilotSendOneGs_('Test CH Self', ctx);
    TestAssertContains_(out, 'sent to the RM', 'live: sent to the RM');
    TestAssertEqual_(TestGmailLog_.drafts[1].to, TEST_EMAIL_CH_, 'live: the RM\'s own address from RM_Hierarchy');
    TestAssert_(TestGmailLog_.drafts[1].subject.indexOf('[PREVIEW]') === -1, 'live: no preview tag');
    TestAssertThrows_(function () { rmPilotSendOneGs_('Test RM NoMail', { data: TestRP_data_(rows), now: now, hierarchyData: hier, ledger: null }); },
      'live: an RM with no email throws (the caller alerts ops)');
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_SEND_TO_RM_PROP_, 'no');
    TestAssertEqual_(rmPilotSendsToRmGs_(), false, 'live: any other value is preview');

    // The entry point never throws: a missing tab alerts ops.
    TestRP_use_(TestRP_world_(null));
    let threw = false;
    try { sendRmDailyPilot(); } catch (e) { threw = true; }
    TestAssert_(!threw, 'entry: a missing tab does not throw');
    TestAssertEqual_(TestGmailLog_.drafts.length, 0, 'entry: no report without the tab');
    TestAssert_(TestGmailLog_.sent.some(function (m) { return /RM pilot report FAILED/.test(m.subject); }), 'entry: …and ops are alerted');

    // Whole run with the tab: one preview.
    TestRP_use_(TestRP_world_(rows));
    sendRmDailyPilot();
    TestAssertEqual_(TestGmailLog_.drafts.length, 0, 'entry: no pilot RM set (property empty) -> nothing sent');
    TestAssertEqual_(TestGmailLog_.sent.length, 0, 'entry: no alert either');
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_PEOPLE_PROP_, ' Test RM One , ');
    TestAssertEqual_(rmPilotPeopleGs_().join('|'), 'Test RM One', 'people: comma list, trimmed, blanks dropped');
    sendRmDailyPilot();
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'entry: one preview for the pilot RM');
    TestAssertContains_(TestGmailLog_.drafts[0].subject, '[PREVIEW] (Test RM One)', 'entry: named for the pilot RM');
    sendRmDailyPilot();
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'entry: a second run the same day sends nothing more');

    // ================= trigger =================
    ScriptApp = TestMockScriptApp_(['sendRmDailyPilot', 'sendAllIssuesEmails']);
    setupRmDailyPilotTrigger();
    TestAssertEqual_(ScriptApp._state.deleted.join(','), 'sendRmDailyPilot', 'trigger: re-running setup removes only its own old trigger');
    TestAssertEqual_(ScriptApp._state.created.length, 1, 'trigger: one created');
    const t = ScriptApp._state.created[0];
    TestAssertEqual_([t.fnName, t.hour, t.minute, t.days, t.tz].join('|'), 'sendRmDailyPilot|9|30|1|Asia/Kolkata', 'trigger: daily near 09:30 IST');
    removeRmDailyPilotTrigger();
    TestAssertEqual_(ScriptApp._state.deleted.join(','), 'sendRmDailyPilot,sendRmDailyPilot', 'trigger: remove deletes only the pilot trigger');

    TestAssertOnlyTestEmails_();
  } finally {
    TEST_MODE_OVERRIDE_EMAIL_ = '';
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runRmDailyPilotTestsNow() { runRmDailyPilotTests_(); }
