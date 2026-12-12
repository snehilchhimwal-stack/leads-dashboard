/**
 * Tests: RmDailyPilot.gs - the RM daily report pilot (2026-12-12). Run runRmDailyPilotTestsNow() from the function dropdown, or via
 * runAllTests() (Tests_RunAll.gs). Everything is in-memory (sheets, Gmail, Properties, triggers are fakes - see Tests_Mocks.gs).
 * The pilot reads only the leads tab, so these use the shared leads fixtures.
 */

function TestRP_world_(rows) {
  const header = TestFixture_leadsHeader_();
  const ss = TestMockSpreadsheet_({
    'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
    'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
  });
  ss._sheets['leads'] = TestMockSheet_('leads', [header.map(function () { return ''; }), header].concat(rows || []));
  return ss;
}

function runRmDailyPilotTests_() {
  TestEnv_setUp_('Tests_RmDailyPilot', TestRP_world_([]));
  try {
    const H = TestFixture_leadsHeader_();
    const colIndex = buildColIndex_(H);
    const now = new Date('2026-12-12T09:30:00+05:30');
    const ago = function (h) { return TestFixture_hoursAgo_(now, h); };
    const stamp = function (h) { return Utilities.formatDate(ago(h), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm'); };
    const row = function (o) { return TestFixture_leadRow_(H, o); };
    const reason = function (o) { const r = rmPilotDueReasonGs_(row(o), colIndex, now); return r ? r.label : null; };

    // ================= why a lead is due =================
    TestAssertEqual_(reason({ current_stage: 'Suspect', lead_assigned_at: ago(1), call_attempts: 1 }), null, 'due: inside the 3-hour grace -> not due (same as the emails)');
    const quiet = { last_connect: '', last_connect_time: '', internal_status_comments: '', stage_comments: '' };
    const q = function (o) { return Object.assign({}, quiet, o); };
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(72), call_attempts: 4 })), null, 'pilot SLA: Stuck 48h+ is never reported');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(5), call_attempts: 2 })), null, 'pilot SLA: 2 calls within 24h is enough (the emails want 5)');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(23), call_attempts: 1 })), "Behind on Today's Calls", 'pilot SLA: under 2 calls within 24h');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(30), call_attempts: 3 })), "Behind on Today's Calls", 'pilot SLA: under 4 calls after 24h');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(30), call_attempts: 4 })), null, 'pilot SLA: 4 calls after 24h is enough (the emails want 10)');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(49), call_attempts: 3 })), null, 'pilot SLA: the calls check stops after 48h');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(47), call_attempts: 3 })), "Behind on Today's Calls", 'pilot SLA: the calls check still applies at 47h');
    TestAssertEqual_(primaryIssueGs_(computeSlaFlags_(row(q({ current_stage: 'Suspect', lead_assigned_at: ago(72), call_attempts: 12 })), colIndex, now, null)).label, 'Stuck 48h+',
      'pilot SLA: the shared rules the other emails use are unchanged');
    TestAssertEqual_(reason({ current_stage: 'Not Updated', lead_assigned_at: ago(10), call_attempts: 12 }), 'Not Updated', 'due: SLA priority - Not Updated');
    TestAssertEqual_(reason({ current_stage: 'Suspect', lead_assigned_at: ago(5), call_attempts: 1 }), "Behind on Today's Calls", 'due: under-called');
    TestAssertEqual_(reason({ current_stage: 'Suspect', lead_assigned_at: ago(5), call_attempts: 6, last_connect: 'Call Connected', last_connect_time: ago(1),
      internal_status_comments: 'Test RM One: [Call Connected] wants a callback - ' + stamp(1) }), null, 'due: a suspect within every SLA check is not due');
    TestAssertEqual_(reason({ current_stage: 'Opportunity', lead_assigned_at: ago(72), internal_status_comments: 'Test RM One: shared brochure - ' + stamp(2) }), null,
      'due: an opportunity updated 2 hours ago is not due (the SLA checks never flag opportunities)');
    TestAssertEqual_(reason({ current_stage: 'Opportunity', lead_assigned_at: ago(72), internal_status_comments: 'Test RM One: shared brochure - ' + stamp(30) }),
      'No update for 30 hours', 'due: an opportunity with nothing logged for 24h+');
    TestAssertEqual_(reason({ current_stage: 'Opportunity', lead_assigned_at: ago(120), last_connect_time: ago(100) }), 'No update for 4 days', 'due: counted from the last call when there is no comment');
    TestAssertEqual_(reason({ current_stage: 'Opportunity', lead_assigned_at: ago(23) }), null, 'due: an opportunity given 23 hours ago with nothing yet is not due');

    // ================= visits from comments =================
    TestAssertEqual_(rmPilotActivityOfTextGs_('Site visit done with family'), 'Visit Done', 'visit: site visit done');
    TestAssertEqual_(rmPilotActivityOfTextGs_('[Call Connected] Revisit done, liked 2BHK'), 'Revisit Done', 'visit: revisit');
    TestAssertEqual_(rmPilotActivityOfTextGs_('re-visit completed'), 'Revisit Done', 'visit: re-visit');
    TestAssertEqual_(rmPilotActivityOfTextGs_('HPOP done at home'), 'HPOP Done', 'visit: HPOP');
    TestAssertEqual_(rmPilotActivityOfTextGs_('VC done, sent floor plan'), 'VC Done', 'visit: VC');
    TestAssertEqual_(rmPilotActivityOfTextGs_('video call completed'), 'VC Done', 'visit: video call');
    TestAssertEqual_(rmPilotActivityOfTextGs_('visit planned for Sunday'), '', 'visit: planned is not done');
    TestAssertEqual_(rmPilotActivityOfTextGs_('call done, no answer'), '', 'visit: "done" alone is not a visit');

    // ================= one RM's list =================
    const rows = [
      row({ lead_id: 'G-SUS', group_source: 'google', current_stage: 'Suspect', lead_assigned_at: ago(40), call_attempts: 3 }),
      row({ lead_id: 'G-OPP', group_source: 'google', source_bucket: 'Search', current_stage: 'Opportunity', lead_assigned_at: ago(72) }),
      row({ lead_id: 'G-NU', group_source: 'google', current_stage: 'Not Updated', lead_assigned_at: ago(10), call_attempts: 12 }),
      row({ lead_id: 'M-SUS', group_source: 'meta', current_stage: 'Suspect', lead_assigned_at: ago(40), call_attempts: 3 }),
      row({ lead_id: 'A-OPP', group_source: 'Agency', current_stage: 'Opportunity', lead_assigned_at: ago(72) }),
      row({ lead_id: 'S-SUS', group_source: 'sms', current_stage: 'Suspect', lead_assigned_at: ago(40), call_attempts: 3 }),
      row({ lead_id: 'D-SUS', group_source: 'databank', current_stage: 'Suspect', lead_assigned_at: ago(40), call_attempts: 3 }),
      row({ lead_id: 'O-SUS', group_source: 'other', current_stage: 'Suspect', lead_assigned_at: ago(40), call_attempts: 3 }),
      row({ lead_id: 'OK', group_source: 'google', current_stage: 'Suspect', lead_assigned_at: ago(1) }),
      row({ lead_id: 'CLOSED', group_source: 'google', current_stage: 'Closed', lead_assigned_at: ago(72) }),
      row({ lead_id: 'REASON', group_source: 'google', current_stage: 'Suspect', lead_assigned_at: ago(72), lead_closing_reason: 'Not interested' }),
      row({ lead_id: 'NOT-MINE', RM: 'Test RM Two', group_source: 'google', current_stage: 'Suspect', lead_assigned_at: ago(72) }),
      row({ lead_id: 'G-SUS', group_source: 'google', current_stage: 'Suspect', lead_assigned_at: ago(100), call_attempts: 3 }), // an older copy carries the same CRM counter
      row({ lead_id: 'V-1', group_source: 'meta', current_stage: 'Opportunity', lead_assigned_at: ago(30), internal_status_comments:
        'Test Sales RM: Site visit done with family - ' + stamp(26) + ' | Test Sales RM: Site visit done with family - ' + stamp(25) +
        ' | Test RM One: visit planned - ' + stamp(50) + ' | Test Sales RM: HPOP completed - ' + stamp(24 * 40) }),
      row({ lead_id: 'V-2', group_source: 'google', current_stage: 'Closed', lead_assigned_at: ago(30), stage_comments: 'Test Sales RM: Opportunity / revisit done - ' + stamp(3) }),
    ].map(function (r) { const c = r.slice(); c[H.indexOf('client_id')] = c[H.indexOf('lead_id')]; return c; });
    const built = rmPilotBuildGs_('Test RM One', { colIndex: colIndex, dataRows: rows }, now);
    TestAssertEqual_(built.due.map(function (l) { return l.lead_id; }).join(','), 'G-OPP,G-SUS,G-NU,V-1,M-SUS,A-OPP,S-SUS,D-SUS,O-SUS',
      'build: sources in the owner\'s order (Google, Meta, Agency, SMS, Databank, then others), Opportunity before Suspect before Not Updated');
    TestAssertEqual_(built.openCount, 10, 'build: open = the RM\'s leads that are not closed (stage or closing reason), each lead once');
    TestAssertEqual_(built.activities.map(function (a) { return a.lead_id + ':' + a.activity; }).join(','), 'V-2:Revisit Done,V-1:Visit Done',
      'build: visits newest first, once per lead and day, older than 30 days left out, a closed lead\'s visit still counted');
    TestAssertEqual_(built.counts['Visit Done'] + '/' + built.counts['Revisit Done'] + '/' + built.counts['HPOP Done'] + '/' + built.counts['VC Done'], '1/1/0/0', 'build: counts per kind');
    TestAssertEqual_(built.due[0].source, 'Google', 'build: one section per main source - Google Search sits with the other Google leads');
    TestAssert_(String(built.due[0].followup || '').length > 0, 'build: each lead has the emails\' Suggested Follow-up');

    const bd = rmPilotBreakdownGs_(built);
    TestAssertEqual_(bd[0], 'Leads to action: 9 of 10 open', 'breakdown: total');
    TestAssertEqual_(bd[1], "By issue: Behind on Today's Calls 5, No update 24h+ (Opportunity and above) 3, Not Updated 1", 'breakdown: by issue');
    TestAssert_(bd.join('\n').indexOf('G-SUS') === -1, 'breakdown: counts only, no lead ids');

    // ================= email content =================
    const opts = rmPilotReportOptsGs_('Test RM One', built);
    TestAssertEqual_(opts.sections.map(function (s) { return s.heading; }).join(' | '),
      'Google | Meta | Agency | SMS | Databank | Other | Visits, Revisits, HPOP and VC Done - last 30 days', 'email: one section per source in order, visits last');
    TestAssertEqual_(opts.kpis.map(function (k) { return k.value; }).join(','), '9,3,2,0', 'email: tiles = to action, opportunities, visits+revisits, HPOP+VC');
    TestAssertEqual_(opts.sections[0].columns.join('|'), 'Lead ID|Stage|Project|Issue|Suggested Follow-up', 'email: columns');
    const html = renderOvernightReportEmailHTML_(opts), plain = plainTextReportGs_(opts);
    built.due.forEach(function (l) { TestAssertContains_(plain, l.lead_id, 'email: plain lists ' + l.lead_id); TestAssertContains_(html, l.lead_id, 'email: html lists ' + l.lead_id); });
    const empty = rmPilotReportOptsGs_('Test RM One', { due: [], activities: [], openCount: 2, counts: {} });
    TestAssertContains_(empty.action, 'Nothing needs action', 'email: an empty day says so');
    TestAssertContains_(empty.sections[0].rows[0][1], 'None logged', 'email: no visits says so');
    TestAssertEqual_(rmPilotSubjectGs_('Test RM One', '12 Dec 2026', true), '[PREVIEW] (Test RM One) Daily Leads To Action - 12 Dec 2026', 'subject: preview');

    // ================= sending =================
    const ss = TestRP_world_(rows);
    TestFixture_bind_(ss);
    const hier = loadRmHierarchyAndEmails_(ss);
    const data = readLeadsTab_(ss);
    let ctx = { data: data, now: now, hierarchyData: hier, ledger: null };
    TestAssertContains_(rmPilotSendOneGs_('Test RM Three', ctx), 'nothing sent', 'send: an RM with no leads gets nothing');
    TestAssertEqual_(TestGmailLog_.drafts.length, 0, 'send: no email');
    TestAssertContains_(rmPilotSendOneGs_('Test RM One', ctx), 'preview sent: 9 lead(s)', 'send: preview by default');
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'send: one email');
    TestAssertEqual_(TestGmailLog_.drafts[0].to, TEST_EMAIL_PRIMARY_, 'send: the preview goes to the ops address');
    TestAssertContains_(TestGmailLog_.drafts[0].subject, '[PREVIEW] (Test RM One)', 'send: preview subject');
    TestAssertEqual_(rmPilotSendOneGs_('Test RM One', ctx), 'already sent today', 'send: once a day');

    PropertiesService.getScriptProperties().setProperty(RM_PILOT_SEND_TO_RM_PROP_, 'yes');
    const chRows = rows.map(function (r) { const c = r.slice(); if (c[H.indexOf('RM')] === 'Test RM One') c[H.indexOf('RM')] = 'Test CH Self'; return c; });
    ctx = { data: { colIndex: colIndex, dataRows: chRows }, now: now, hierarchyData: hier, ledger: null };
    TestAssertContains_(rmPilotSendOneGs_('Test CH Self', ctx), 'sent to the RM', 'live: sent to the RM');
    TestAssertEqual_(TestGmailLog_.drafts[1].to, TEST_EMAIL_CH_, 'live: the RM\'s own address from RM_Hierarchy');
    TestAssert_(TestGmailLog_.drafts[1].subject.indexOf('[PREVIEW]') === -1, 'live: no preview tag');
    TestAssertThrows_(function () { rmPilotSendOneGs_('Test RM NoMail', { data: data, now: now, hierarchyData: hier, ledger: null }); }, 'live: no address -> error (alerted by the caller)');
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_SEND_TO_RM_PROP_, 'no');
    TestAssertEqual_(rmPilotSendsToRmGs_(), false, 'live: any other value is preview');

    // ================= entry point =================
    TestFixture_bind_(TestRP_world_(rows));
    sendRmDailyPilot();
    TestAssertEqual_(TestGmailLog_.drafts.length + TestGmailLog_.sent.length, 0, 'entry: no pilot RM set -> nothing at all');
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_PEOPLE_PROP_, ' Test RM One , ');
    TestAssertEqual_(rmPilotPeopleGs_().join('|'), 'Test RM One', 'people: comma list, trimmed');
    sendRmDailyPilot();
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'entry: one preview');
    sendRmDailyPilot();
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'entry: not again the same day');
    const noLeads = TestRP_world_(rows); delete noLeads._sheets['leads'];
    TestFixture_bind_(noLeads);
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_PEOPLE_PROP_, 'Test RM One');
    let threw = false;
    try { sendRmDailyPilot(); } catch (e) { threw = true; }
    TestAssert_(!threw, 'entry: an unreadable leads tab does not throw');
    TestAssert_(TestGmailLog_.sent.some(function (m) { return /RM pilot report FAILED/.test(m.subject); }), 'entry: ops are alerted');

    // ================= trigger =================
    ScriptApp = TestMockScriptApp_(['sendRmDailyPilot', 'sendAllIssuesEmails']);
    setupRmDailyPilotTrigger();
    TestAssertEqual_(ScriptApp._state.deleted.join(','), 'sendRmDailyPilot', 'trigger: re-running setup removes only its own old trigger');
    const t = ScriptApp._state.created[0];
    TestAssertEqual_([ScriptApp._state.created.length, t.fnName, t.hour, t.minute, t.days, t.tz].join('|'), '1|sendRmDailyPilot|9|30|1|Asia/Kolkata', 'trigger: one, daily near 09:30 IST');
    removeRmDailyPilotTrigger();
    TestAssertEqual_(ScriptApp._state.deleted.join(','), 'sendRmDailyPilot,sendRmDailyPilot', 'trigger: remove touches only the pilot trigger');

    TestAssertOnlyTestEmails_();
  } finally {
    TEST_MODE_OVERRIDE_EMAIL_ = '';
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runRmDailyPilotTestsNow() { runRmDailyPilotTests_(); }
