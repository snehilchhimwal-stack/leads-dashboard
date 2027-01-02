/**
 * Tests: SalesAppQueue.gs - the RM / TL app's to-do list. Run runSalesAppQueueTestsNow() or runAllTests(). Everything is in memory.
 * The app itself (sign-in, access, screens) is tested by tests/sales-app-harness.html.
 */
function TestSA_world_(rows) {
  const header = TestFixture_leadsHeader_().concat(['row_scope', 'next_followup_at']);
  ['comments_total', 'transcripts_total', 'last_log_updated_at', 'last_rm_call_at', 'call_count', 'call_transcripts', 'last_call_summary', 'refreshed_at', 'repeat_enquiries', 'crm_assigned_rm', 'lead_created_at', 'last_visit_status', 'last_visit_status_at', 'last_visit_date', 'presale_rm'].forEach(function (h) { if (header.indexOf(h) === -1) header.push(h); });
  const ss = TestMockSpreadsheet_({
    'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
    'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
  });
  ss._sheets['leads'] = TestMockSheet_('leads', [header.map(function () { return ''; }), header].concat(rows.map(function (o) { return TestFixture_leadRow_(header, o); })));
  return ss;
}

function runSalesAppQueueTests_() {
  TestEnv_setUp_('Tests_SalesAppQueue', TestSA_world_([]));
  try {
    const now = new Date('2026-12-29T14:00:00+05:30');
    const ago = function (h) { return TestFixture_hoursAgo_(now, h); };
    const stamp = function (h) { return istFormatGs_(ago(h), 'yyyy-MM-dd HH:mm'); };
    const build = function (rows, opts) {
      const ss = TestSA_world_(rows);
      return salesAppBuildQueueGs_(readLeadsTab_(ss), loadRmHierarchyAndEmails_(ss), now, Object.assign({ tls: [] }, opts));
    };
    const one = function (o) { return build([Object.assign({ lead_id: 'L1', client_id: 'C1' }, o)]).leads[0]; };
    const issue = function (o) { const l = one(o); return l ? l.issue + (l.due ? '/due' : '') + (l.urgent ? '/urgent' : '') : 'not listed'; };

    // ---- the client's name ----
    TestAssertEqual_([one({ client: '  Test   Client ' }).client_name, one({ client: '' }).client_name], ['Test Client', ''], 'client: the name from the import, spaces tidied; blank when the CRM has none');
    TestAssertEqual_(SALES_APP_QUEUE_HEADERS_.slice(-4), ['client_name', 'not_read', 'own_work_at', 'build_rows'], 'client: new columns come at the end');

    // ---- a lead that is not fully read is listed, but not judged (owner, 2026-12-31) ----
    const short = function (total) { const l = one({ current_stage: 'Opportunity', lead_assigned_at: ago(100), last_connect_time: ago(90), comments_total: total, transcripts_total: 0, refreshed_at: '2026-12-29 13:45:00',
      last_visit_status: 'Visit Arranged', last_visit_status_at: ago(90), last_visit_date: ago(-20), internal_status_comments: 'Test RM One: [Ringing] x - 2026-12-25 20:00' }); return [l.not_read, l.issue, l.due, l.urgent, !!l.own_plans, !!l.suggestion]; };
    TestAssertEqual_([short(1), short(2)], [['', 'No update for 3 days', true, true, true, true], ['comments 1 of 2', '', false, false, false, false]], 'not fully read: no alert, no advice, no activity');

    // ---- why a lead is on the list ----
    TestAssertEqual_(issue({ lead_assigned_at: ago(1), call_attempts: 0 }), '', 'reason: inside the 3-hour grace, open but not due');
    TestAssertEqual_(issue({ current_stage: 'Not Updated', lead_assigned_at: ago(5), call_attempts: 12 }), 'Not Updated/due/urgent', 'reason: Not Updated is urgent');
    TestAssertEqual_(issue({ lead_assigned_at: ago(5), call_attempts: 4 }), "Behind on Today's Calls/due", 'reason: the emails\' target of 5 calls, not the pilot\'s 2; listed, not flashed');
    TestAssertEqual_(issue({ lead_assigned_at: ago(72), call_attempts: 12 }), 'Stuck 48h+/due', 'reason: Stuck 48h+ as in the emails; listed, not flashed');
    TestAssertEqual_(issue({ current_stage: 'Opportunity', lead_assigned_at: ago(100), last_connect_time: ago(30) }), 'No update for 30 hours/due/urgent', 'reason: an opportunity with nothing logged for a day');
    TestAssertEqual_([ago(20), ago(50), ''].map(function (edited) { return issue({ current_stage: 'Opportunity', lead_assigned_at: ago(500), last_connect_time: ago(400), last_log_updated_at: edited }); }),
      ['', 'No update for 2 days/due/urgent', 'No update for 16 days/due/urgent'], 'reason: an update kept on an older visit entry counts from its edit time');
    TestAssertEqual_(issue({ current_stage: 'Opportunity', lead_assigned_at: ago(100), last_connect_time: ago(2) }), '', 'reason: an opportunity called 2 hours ago is not due');
    TestAssertEqual_(issue({ current_stage: 'Opportunity', lead_assigned_at: ago(100), last_connect_time: ago(2), next_followup_at: '2026-12-28 18:00:00' }), 'Follow-up date passed/due/urgent', 'reason: the CRM follow-up date was yesterday');
    TestAssertEqual_(issue({ current_stage: 'Opportunity', lead_assigned_at: ago(100), last_connect_time: ago(2), next_followup_at: '2026-12-29 09:00:00' }), '', 'reason: a follow-up dated today has not passed yet');
    // a follow-up date from before the hand-over belongs to the earlier RM (owner, 2027-01-02)
    const handed = function (h, next, o) { return Object.assign({ current_stage: 'Opportunity', lead_assigned_at: ago(h), last_connect_time: ago(900), next_followup_at: next }, o); };
    TestAssertEqual_([issue(handed(1, '2026-11-29 15:59:59')), one(handed(1, '2026-11-29 15:59:59')).followup_at, issue(handed(30, '2026-11-29 15:59:59')), issue(handed(1, '2026-11-29 15:59:59', { current_stage: 'Suspect' })),
      issue(handed(1, '2026-11-29 15:59:59', { current_stage: 'Not Updated' }))], ['', null, 'No update for 30 hours/due/urgent', '', ''], 'handed over: an old date does not make it overdue, the normal limits run from the hand-over');
    TestAssertEqual_([issue(handed(100, '2026-12-28 18:00:00', { last_connect_time: ago(2) })), build([handed(1, '2026-11-29 15:59:59')]).facts[0].followupPassed], ['Follow-up date passed/due/urgent', false], 'handed over: a date after it still counts, and the KPI follows');
    TestAssertEqual_(issue({ current_stage: 'Closed', lead_assigned_at: ago(72) }), 'not listed', 'reason: a closed stage is not listed');
    TestAssertEqual_(issue({ lead_assigned_at: ago(72), lead_closing_reason: 'Budget' }), 'not listed', 'reason: a closing reason is not listed');
    const l1 = TestFixture_leadsHeader_();
    const emailRow = TestFixture_leadRow_(l1, { lead_assigned_at: ago(5), call_attempts: 4 });
    TestAssertEqual_(one({ lead_assigned_at: ago(5), call_attempts: 4 }).issue, primaryIssueGs_(computeSlaFlags_(emailRow, buildColIndex_(l1), now, null)).label, 'reason: the same issue the emails give the same lead');

    // ---- the 3-hour and 4-hour limits run from 9 AM to 7 PM, and the RM's own call counts without a comment (owner, 2027-01-02) ----
    {
    const wh = function (a, b) { return salesAppWorkHoursGs_(new Date('2026-12-' + a + ':00+05:30'), new Date('2026-12-' + b + ':00+05:30')); };
    TestAssertEqual_([wh('28T20:00', '29T09:45'), wh('28T18:00', '29T10:30'), wh('29T10:00', '29T12:00'), wh('28T22:00', '29T06:00'), wh('27T08:00', '29T20:00'), wh('29T12:00', '29T10:00')],
      [0.75, 2.5, 2, 0, 30, 0], 'working hours: nights do not count, a day is 10 hours, never below zero');
    const at = function (t) { return new Date('2026-12-29T' + t + ':00+05:30'); }, day = function (t) { return new Date('2026-12-' + t + ':00+05:30'); };
    const seen = function (clock, o) { const ss = TestSA_world_([Object.assign({ lead_id: 'L1', client_id: 'C1', call_attempts: 12 }, o)]);
      const b = salesAppBuildQueueGs_(readLeadsTab_(ss), loadRmHierarchyAndEmails_(ss), at(clock), { tls: [] }); return [b.leads[0].issue, b.leads[0].urgent, b.facts[0].notUpdated, b.facts[0].callsJudged]; };
    const late = { current_stage: 'Not Updated', lead_assigned_at: day('28T20:00') };
    TestAssertEqual_([seen('09:45', late), seen('11:59', late), seen('12:00', late)], [['', false, false, false], ['', false, false, false], ['Not Updated', true, true, true]], 'night: a lead taken at 8 PM is due at noon, not at opening time');
    TestAssertEqual_(seen('09:45', Object.assign({}, late, { call_attempts: 0 }))[0], '', 'night: nor is it behind on calls at opening time');
    const spoke = { lead_assigned_at: day('28T12:00'), last_connect: 'Ringing', last_connect_time: day('28T18:30') };
    TestAssertEqual_([seen('12:30', spoke)[0], seen('12:31', spoke)[0]], ['', 'No follow up in last 4 hours'], 'night: the 4-hour limit counts working hours too');
    const called = function (t) { return Object.assign({}, late, { lead_assigned_at: day('28T10:00'), last_rm_call_at: t }); };
    TestAssertEqual_([seen('10:00', called(''))[0], seen('09:59', called(day('28T17:00')))[0], seen('10:00', called(day('28T17:00')))[0]], ['Not Updated', '', 'Not Updated'], 'call: the RM called and wrote nothing - 3 more working hours to update the lead');
    TestAssertEqual_(seen('13:00', Object.assign({}, spoke, { last_rm_call_at: day('29T09:30') }))[0], '', 'call: it counts as a follow-up for the 4-hour limit');
    TestAssertEqual_([ago(20), ago(30), ''].map(function (t) { return issue({ current_stage: 'Opportunity', lead_assigned_at: ago(500), last_connect_time: ago(50), last_rm_call_at: t }); }),
      ['', 'No update for 30 hours/due/urgent', 'No update for 2 days/due/urgent'], 'call: an opportunity the RM called in the last 24 hours is not without an update');
    TestAssertEqual_(primaryIssueGs_(computeSlaFlags_(TestFixture_leadRow_(TestFixture_leadsHeader_(), Object.assign({ call_attempts: 12 }, late)), buildColIndex_(TestFixture_leadsHeader_()), at('09:45'), null)).label, 'Not Updated', 'night: the emails keep their own rule');
    }

    const contact = function (attempts, connected) { return one({ lead_assigned_at: ago(5), call_attempts: attempts, call_count: connected }).contact; };
    TestAssertEqual_([contact(0, 0), contact(3, 0), contact(3, 1), contact(3, '')].join(), 'Not called,Not connected,Connected,Unknown', 'contact: called but never connected is told apart from never called and from no data');

    // ---- whose lead it is ----
    TestAssertEqual_(one({ RM: 'Test  RM One .', lead_assigned_at: ago(5) }).rm_key, 'test rm one', 'key: extra spaces and a trailing dot are the same person');
    TestAssertEqual_(one({ RM: 'Test RM One S 1', lead_assigned_at: ago(5) }).rm_key, 'test rm one', 'key: a role suffix resolves to the RM_Hierarchy person');
    TestAssertEqual_(one({ RM: 'Nobody Known', lead_assigned_at: ago(5) }).rm_key, 'nobody known', 'key: an RM missing from RM_Hierarchy keeps their own key');
    TestAssertEqual_(build([{ lead_id: 'L1', RM: '', lead_assigned_at: ago(5) }]).leads.length, 0, 'key: a lead with no RM is left out');

    // ---- which teams are in the app ----
    const teamRows = ['Test RM One', 'test  rm two .', 'Test A1 One', 'Test RM Three', 'Test CH Self', 'Nobody Known'].map(function (rm, i) {
      return { lead_id: 'T' + i, client_id: 'T' + i, RM: rm, lead_assigned_at: ago(5) };
    });
    const teamOf = function (tls) { const b = build(teamRows, { tls: tls }); return b.leads.map(function (l) { return l.lead_id; }).sort().join() + '/' + b.facts.length; };
    TestAssertEqual_(teamOf(['Test A1  One.']), 'T0,T1,T2/3', 'teams: the TL and the RMs under them, in the list and the KPIs; no other team, no senior manager');
    TestAssertEqual_(teamOf([]), 'T0,T1,T2,T3,T4,T5/6', 'teams: an empty setting means everyone');
    TestAssertEqual_(teamOf(['Not A Person']), '/0', 'teams: a name that matches nobody lists nobody, never everybody');
    TestAssertEqual_(salesAppBuildQueueGs_(readLeadsTab_(TestSA_world_(teamRows)), loadRmHierarchyAndEmails_(TestSA_world_([])), now).leads.length, 6,
      'teams: the real setting applies when none is passed: every team (owner, 2027-01-02)');

    // ---- copies, scopes, order ----
    const mixed = build([
      { lead_id: 'OLD', client_id: 'A', project: 'Older', lead_assigned_at: ago(60), call_attempts: 12 },
      { lead_id: 'OLD', client_id: 'A', project: 'Newer', lead_assigned_at: ago(50), call_attempts: 12 },
      { lead_id: 'FINE', client_id: 'B', lead_assigned_at: ago(1) },
      { lead_id: 'PIPE', client_id: 'C', row_scope: 'Pipeline', current_stage: 'Visit', lead_assigned_at: ago(900), last_connect_time: ago(80) },
      { lead_id: 'POOL', client_id: 'D', row_scope: 'Unassigned', lead_assigned_at: ago(50) },
      { lead_id: 'NEW', client_id: 'E', current_stage: 'Not Updated', lead_assigned_at: ago(5), call_attempts: 12 },
      { lead_id: 'OLD', client_id: 'A', RM: 'Test RM Two', lead_assigned_at: ago(60), call_attempts: 12 },
    ]);
    const ids = mixed.leads.map(function (l) { return l.lead_id + (l.rm_key === 'test rm two' ? '(2)' : ''); }).join(',');
    TestAssertEqual_(ids, 'PIPE,NEW,OLD,OLD(2),FINE', 'order: urgent first (highest stage first), then due, then the rest; pipeline rows in, unassigned rows out');
    TestAssertEqual_(mixed.leads[2].project, 'Newer', 'copies: one lead twice under one RM is shown once, from the newest copy');
    TestAssert_(mixed.leads[0].suggestion.length > 0 && mixed.leads[4].suggestion === '', 'suggestion: written for due leads only');
    const row = TestFixture_leadRow_(l1, { lead_id: 'NEW', client_id: 'E', current_stage: 'Not Updated', lead_assigned_at: ago(5), call_attempts: 12 });
    TestAssertEqual_(mixed.leads[1].suggestion, overnightFollowupHintGs_(row, buildColIndex_(l1), now, undefined), 'suggestion: word for word the emails\' Suggested Follow-up');
    const noTime = build([{ lead_id: 'NEW', current_stage: 'Not Updated', lead_assigned_at: ago(5) }], { budgetMs: 0 });
    TestAssertEqual_(noTime.withoutFollowup + '/' + noTime.leads.length + '/' + noTime.leads[0].suggestion, '1/1/', 'time limit: the lead is still listed, without a suggestion, and counted');

    // ---- the RM the CRM has the lead assigned to (crm_assigned_rm) ----
    {
    const NONE = { rm: 'not listed', own_history: '' }; // a missing lead fails its own test instead of stopping the suite
    const claims = function (rows) {
      const b = build(rows.map(function (o) { return Object.assign({ lead_id: 'L1', client_id: 'C1', current_stage: 'Opportunity', last_connect_time: ago(30), lead_assigned_at: ago(60) }, o); }));
      return { names: b.leads.map(function (l) { return l.rm; }).sort().join(), leads: b.leads, facts: b.facts, first: b.leads[0] || NONE };
    };
    const ONE = 'Test RM One', TWO = 'Test RM Two', THREE = 'Test RM Three';
    TestAssertEqual_(claims([{ RM: ONE, crm_assigned_rm: '' }, { RM: TWO, crm_assigned_rm: '' }]).names, ONE + ',' + TWO, 'assigned: nobody assigned - every RM with a claim keeps it');
    TestAssertEqual_(claims([{ RM: ONE, crm_assigned_rm: TWO }, { RM: TWO, crm_assigned_rm: TWO }]).names, TWO, 'assigned: two claims - only the assigned RM has it');
    TestAssertEqual_(claims([{ RM: ONE, crm_assigned_rm: 'test  rm one .' }]).names, ONE, 'assigned: the same person written differently is not a change');
    const moved = claims([{ RM: ONE, row_scope: 'Pipeline', crm_assigned_rm: TWO, rm_is_active: false, internal_status_comments: 'Test RM Two: Interested, wants 2BHK - ' + stamp(20) + ' | Test RM One: Call back - ' + stamp(40) }]);
    TestAssertEqual_([moved.names, moved.first.rm_key, moved.first.own_updates, moved.facts.length].join('/'), TWO + '/test rm two/1/1', 'assigned: the RM has no row (lead 2287811) - the lead moves to them, with their own updates');
    TestAssert_(moved.first.own_history.indexOf('2BHK') !== -1 && moved.first.own_history.indexOf('Call back') === -1, 'assigned: the moved lead shows the RM only what they wrote');
    TestAssertEqual_(claims([{ RM: ONE, crm_assigned_rm: THREE, project: 'Older', lead_assigned_at: ago(70) }, { RM: TWO, crm_assigned_rm: THREE, project: 'Newer' }]).leads.map(function (l) { return l.rm + ' ' + l.project; }).join(), THREE + ' Newer', 'assigned: two claims and no row of their own - listed once, from the newest');
    TestAssertEqual_(claims([{ RM: ONE, crm_assigned_rm: TWO }, { RM: TWO, crm_assigned_rm: TWO, lead_closing_reason: 'Budget' }]).names, ONE, 'assigned: closed by the assigned RM - the lead stays with the RM who still has it open');
    TestAssertEqual_(claims([{ RM: ONE, crm_assigned_rm: TWO, lead_closing_reason: 'Budget' }]).names, '', 'assigned: a closed claim does not put a lead on somebody\'s list');
    TestAssertEqual_(claims([{ RM: ONE, crm_assigned_rm: TWO, current_stage: 'Closed' }]).names, '', 'assigned: a closed lead stays closed');
    TestAssertEqual_(claims([{ RM: ONE, crm_assigned_rm: THREE, project: 'Open', lead_assigned_at: ago(70) }, { RM: TWO, crm_assigned_rm: THREE, project: 'Closed', lead_closing_reason: 'Budget' }]).leads.map(function (l) { return l.rm + ' ' + l.project; }).join(), THREE + ' Open', 'assigned: a newer closed claim does not hide the open one');
    // holders: how many RMs have a lead that nobody is assigned to (owner, 2026-12-30)
    const held = function (rows) { return claims(rows).leads.map(function (l) { return l.rm + '=' + l.holders; }).sort().join(); };
    TestAssertEqual_(held([{ RM: ONE }]), ONE + '=1', 'holders: nobody assigned, one RM');
    TestAssertEqual_(held([{ RM: ONE }, { RM: TWO }, { RM: 'Zubin Other' }]), [ONE, TWO, 'Zubin Other'].map(function (n) { return n + '=3'; }).join(), 'holders: every RM with an open claim counts, also of another team');
    TestAssertEqual_(held([{ RM: ONE }, { RM: TWO, lead_closing_reason: 'Budget' }]), ONE + '=1', 'holders: an RM who closed it does not count');
    TestAssertEqual_(held([{ RM: ONE }, { RM: ONE, lead_assigned_at: ago(70) }, { RM: TWO, lead_id: 'L2' }]), ONE + '=1,' + TWO + '=1', 'holders: two rows of one RM count once; the client\'s other lead does not');
    TestAssertEqual_(held([{ RM: ONE, crm_assigned_rm: ONE }]) + '|' + held([{ RM: ONE, crm_assigned_rm: TWO }]), ONE + '=|' + TWO + '=', 'holders: empty when somebody is assigned');
    const assignedTo = function (rows, stage) { return claims(rows.map(function (o) { return Object.assign({ current_stage: stage || 'Suspect' }, o); })).leads.map(function (l) { return l.rm + '=' + l.assigned; }).sort().join(); };
    TestAssertEqual_([assignedTo([{ RM: ONE, crm_assigned_rm: 'test  rm one .' }]), assignedTo([{ RM: ONE, crm_assigned_rm: TWO }]), assignedTo([{ RM: ONE }, { RM: TWO }]), assignedTo([{ RM: ONE, crm_assigned_rm: TWO }, { RM: TWO, crm_assigned_rm: TWO, lead_closing_reason: 'Budget' }])].join('|'),
      ONE + '=true|' + TWO + '=true|' + ONE + '=false,' + TWO + '=false|' + ONE + '=false', 'assigned label: only for the RM the CRM names; not for a claim, nor when the assigned RM closed it and another still has it');
    const byStage = function (stage) { return assignedTo([{ RM: ONE, crm_assigned_rm: ONE }], stage); };
    TestAssertEqual_(['Suspect', 'Not Updated', ' not updated '].map(byStage).join(), [ONE, ONE, ONE].map(function (n) { return n + '=true'; }).join(), 'assigned label: Suspect and Not Updated leads have it');
    TestAssertEqual_(['Opportunity', 'Visit'].map(byStage).join(), [ONE, ONE].map(function (n) { return n + '=false'; }).join(), 'assigned label: not from Opportunity on (lead 2304078)');
    const oppHeld = claims([{ RM: ONE, crm_assigned_rm: TWO }, { RM: TWO, crm_assigned_rm: TWO }]);
    TestAssertEqual_(oppHeld.leads.map(function (l) { return l.rm + '/' + l.assigned + '/' + l.holders; }).join(), TWO + '/false/', 'assigned label: an opportunity without it is still listed for its CRM RM only, and is not called shared');
    const onlyA1 = build([{ lead_id: 'L1', client_id: 'C1', RM: ONE, lead_assigned_at: ago(5) }, { lead_id: 'L1', client_id: 'C1', RM: THREE, lead_assigned_at: ago(5) }], { tls: ['Test A1 One'] }).leads;
    TestAssertEqual_(onlyA1.map(function (l) { return l.rm + '=' + l.holders; }).join(), ONE + '=2', 'holders: an RM whose team is not in the app is counted, not listed');
    const inactive = build([{ lead_id: 'L1', RM: ONE, crm_assigned_rm: TWO, rm_is_active: false, lead_assigned_at: ago(1), lead_created_at: ago(1), call_attempts: 9 }]).leads[0] || NONE;
    TestAssertEqual_(inactive.rm + '/' + inactive.issue, TWO + '/', 'assigned: a lead moved from an RM who left is not an Inactive-RM alert');
    const other = claims([{ RM: THREE, crm_assigned_rm: ONE, call_attempts: 7, call_count: 1 }]).first;
    TestAssertEqual_([other.rm, other.shared, other.hide_totals].join('/'), ONE + '/true/true', 'assigned: an RM of another team still has an open claim - their calls stay hidden from the managers');
    const own7 = build([{ lead_id: 'L1', client_id: 'C1', RM: ONE, crm_assigned_rm: TWO, lead_assigned_at: ago(5), call_attempts: 2 }, { lead_id: 'L2', client_id: 'C1', RM: ONE, crm_assigned_rm: ONE, lead_assigned_at: ago(5), call_attempts: 4 }]);
    TestAssertEqual_(own7.leads.map(function (l) { return l.lead_id + ' ' + l.rm + ' ' + l.calls; }).sort().join(), 'L1 Test RM Two 6,L2 Test RM One 6', 'assigned: the client\'s call total goes with a moved lead');
    const claimRow = [{ lead_id: 'L1', RM: ONE, crm_assigned_rm: TWO, lead_assigned_at: ago(60) }], sheet = TestSA_world_(claimRow), before = JSON.stringify(sheet._sheets['leads']._data);
    salesAppBuildQueueGs_(readLeadsTab_(sheet), loadRmHierarchyAndEmails_(sheet), now, { tls: [] });
    TestAssertEqual_(JSON.stringify(sheet._sheets['leads']._data), before, 'assigned: the Sheet\'s rows are not changed');
    const noCol = TestSA_world_(claimRow);
    noCol._sheets['leads']._data[1][noCol._sheets['leads']._data[1].indexOf('crm_assigned_rm')] = 'unused';
    TestAssertEqual_(salesAppBuildQueueGs_(readLeadsTab_(noCol), loadRmHierarchyAndEmails_(noCol), now, { tls: [] }).leads.map(function (l) { return l.rm; }).join(), ONE, 'assigned: an import without the column works as before');
    TestAssertEqual_(salesAppBuildQueueGs_(readLeadsTab_(noCol), loadRmHierarchyAndEmails_(noCol), now, { tls: [] }).leads.map(function (l) { return l.assigned + '/' + l.holders; }).join(), '/', 'assigned label, holders: empty for an import without the column');
    }

    // ---- the RM's own history only; the rest is for the manager ----
    const OTHER = 'Zubin Other: client not interested, already booked elsewhere - ' + stamp(10), MINE = 'Test RM One: Interested, wants 2BHK - ' + stamp(20);
    const base = { lead_assigned_at: ago(5), call_attempts: 9, call_count: 2, current_stage: 'Not Updated' };
    const withLog = function (o) { return one(Object.assign({}, base, o)); };
    const both = withLog({ internal_status_comments: OTHER + ' | ' + MINE });
    const mineOnly = withLog({ internal_status_comments: MINE });
    TestAssertEqual_([both.shared, both.own_updates, both.own_last_at].join('/'), 'true/1/' + stamp(20), 'own history: only the RM\'s own entries are counted');
    TestAssertEqual_(/Zubin|booked/i.test(both.suggestion) + '/' + /Zubin|booked/i.test(both.team_suggestion), 'false/false', 'own history: a note by somebody outside the team reaches neither the RM nor the manager');
    const mate = withLog({ internal_status_comments: OTHER.replace('Zubin Other', 'Test RM Two') + ' | ' + MINE });
    TestAssertEqual_(/booked/i.test(mate.suggestion) + '/' + (mate.team_suggestion !== mate.suggestion) + '/' + mate.hide_totals, 'false/true/false', 'own history: a teammate\'s note reaches the manager\'s advice only');
    TestAssertEqual_(mineOnly.shared + '/' + (mineOnly.suggestion === mineOnly.team_suggestion), 'false/true', 'own history: with nobody else on the lead both read the same');
    const notMine = withLog({ internal_status_comments: OTHER });
    TestAssertEqual_(notMine.suggestion, SALES_APP_NOTHING_OWN_, 'own history: nothing of their own logged - says to call, claims nothing about calls');
    TestAssertEqual_(withLog({ internal_status_comments: 'Test  rm one .: Ringing - ' + stamp(3) + ' | Ringing again - ' + stamp(2) }).shared, false, 'own history: another spelling of the RM, or a nameless entry, is the RM\'s own');
    TestAssertEqual_(withLog({ stage_comments: 'Zubin Other: Suspect / he is a cp - ' + stamp(9) }).shared, true, 'own history: a note on a stage change counts too');
    const said = 'the client said he has already booked a flat with another builder last month and does not want any more calls from us at all, he is not interested in any project now and asked us to stop calling';
    const tx = function (who) { return withLog({ internal_status_comments: MINE, call_transcripts: stamp(4) + ' Phone ' + who + ' [quality 3/5]: ' + said, last_call_summary: 'Not interested, booked elsewhere' }); };
    const otherCall = tx('Zubin Other'), ownCall = tx('Test RM One');
    TestAssertEqual_(otherCall.shared + '/' + (otherCall.suggestion === mineOnly.suggestion || !/booked/i.test(otherCall.suggestion)) + '/' + /booked/i.test(otherCall.team_suggestion) + '/' + otherCall.hide_totals, 'true/true/false/true',
      'own history: a call by somebody outside the team is used for neither');
    TestAssertEqual_(ownCall.shared + '/' + (ownCall.suggestion === ownCall.team_suggestion), 'false/true', 'own history: the RM\'s own call is');

    // ---- possible channel partner ----
    const cpOf = function (rows) { return build([Object.assign({ lead_id: 'NOW', client_id: 'K' }, base)].concat(rows)).leads.filter(function (l) { return l.lead_id === 'NOW'; })[0].cp_flag; };
    const old = function (o) { return Object.assign({ lead_id: 'OLD', client_id: 'K', RM: 'Zubin Other', lead_assigned_at: ago(90), current_stage: 'Closed' }, o); };
    TestAssertEqual_(cpOf([old({ internal_status_comments: 'Zubin Other: He is cp - 2026-12-25 10:00' })]), 'Noted on lead OLD by Zubin Other, ' + historyShortDateGs_('2026-12-25') + '.', 'CP: found on the client\'s closed lead under another RM, with where it is from');
    TestAssertEqual_(cpOf([old({ client_id: 'SOMEONE', internal_status_comments: 'Zubin Other: He is cp - 2026-12-25 10:00' })]), '', 'CP: another client\'s note is not used');
    TestAssertEqual_(cpOf([old({ internal_status_comments: 'Zubin Other: he is not a cp - 2026-12-25 10:00 | Zubin Other: Ringing - 2026-12-25 11:00' })]), '', 'CP: "not a cp" is not a sign');
    TestAssertEqual_(cpOf([old({ lead_closing_reason: 'Channel Partner' })]), 'Closing reason of lead OLD (Zubin Other).', 'CP: a closing reason counts');

    TestAssertEqual_([cpOf([old({ current_stage: 'Suspect', internal_status_comments: 'Zubin Other: He is cp - 2026-12-25 10:00' })]),
      cpOf([old({ current_stage: 'Suspect', RM: 'Test RM Two', internal_status_comments: 'Test RM Two: He is cp - 2026-12-25 10:00' })]) !== ''].join('/'), '/true', 'CP: a sign on another team\'s open lead is kept from the manager, a teammate\'s is not');

    // ---- whose history on a client may be shown to whom (SalesAppHistory.gs) ----
    const same = { client_id: 'S', lead_assigned_at: ago(30), current_stage: 'Suspect', call_attempts: 4, call_count: 1 };
    const note = function (who, text, h) { return who + ': ' + text + ' - ' + stamp(h); };
    const LOG = [note('Test RM One', 'wants 2BHK', 20), note('Test RM Two', 'budget 90 L', 18), note('Test RM Three', 'offered a discount', 16), note('Unknown', 'Suspect', 30)].join(' | ');
    const shared = function (rows) { return build(rows.map(function (o) { return Object.assign({}, same, { lead_id: 'S1', internal_status_comments: LOG }, o); })); };
    const of = function (b, rmKey) { return b.leads.filter(function (l) { return l.rm_key === rmKey; })[0]; };
    const texts = function (json) { return JSON.parse(json).map(function (n) { return n[2]; }).join(); };
    // RM One and Two are both under Test A1 One; RM Three is under Test TM One.
    const trio = shared([{}, { RM: 'Test RM Two' }, { RM: 'Test RM Three' }]);
    TestAssertEqual_(['test rm one', 'test rm two', 'test rm three'].map(function (k) { return texts(of(trio, k).own_history); }).join('/'), 'wants 2BHK/budget 90 L/offered a discount', 'history: each open lead carries only its own RM\'s notes');
    TestAssertEqual_(trio.leads.map(function (l) { return l.closed_history; }).join(''), '[][][]', 'history: nothing open is passed off as closed');
    const mgrText = function (l) { return JSON.stringify(l.managerRow); };
    TestAssertEqual_([/2BHK/, /90 L/, /discount/].map(function (re) { return re.test(mgrText(of(trio, 'test rm one'))); }).join(), 'true,true,false', 'history: the manager\'s advice reads both of their RMs, not the other team\'s open lead');
    TestAssertEqual_([of(trio, 'test rm one').hide_totals, of(shared([{}, { RM: 'Test RM Two' }].map(function (o) { return Object.assign({ internal_status_comments: note('Test RM One', 'x', 9) + ' | ' + note('Test RM Two', 'y', 8) }, o); })), 'test rm one').hide_totals].join(), 'true,false', 'history: totals are hidden only when another team is in them');
    const closedOne = of(shared([{}, { RM: 'Test RM Three', lead_closing_reason: 'Not interested' }]), 'test rm one'), c1 = JSON.parse(closedOne.closed_history);
    TestAssertEqual_([c1.length, c1[0].rm, c1[0].reason, texts(JSON.stringify(c1[0].notes)), /discount/.test(mgrText(closedOne))].join('/'), '1/Test RM Three/Not interested/offered a discount/true', 'history: another team\'s CLOSED claim is for everyone, with only that RM\'s notes');
    const again = of(shared([{}, { RM: 'Test RM Three', lead_closing_reason: 'Moved claim', lead_assigned_at: ago(90) }, { RM: 'Test RM Three' }]), 'test rm one');
    TestAssertEqual_(again.closed_history + /discount/.test(mgrText(again)), '[]false', 'history: a closed claim of somebody who has the lead open again stays private');
    const other = shared([{}, { lead_id: 'S0', RM: 'Test RM Three', current_stage: 'Closed', project: 'Elsewhere', lead_assigned_at: ago(100), internal_status_comments: note('Test RM Three', 'bought in Thane', 99) + ' | ' + note('Zubin Other', 'asked for a loan', 98) }]);
    TestAssertEqual_(JSON.parse(of(other, 'test rm one').closed_history).map(function (c) { return c.lead + c.project + ':' + texts(JSON.stringify(c.notes)); }).join(), 'S0Elsewhere:asked for a loan,bought in Thane', 'history: another lead of the client that is closed is shown in full, newest first');
    TestAssertEqual_(JSON.parse(of(shared([{}, { lead_id: 'S0', client_id: 'NOBODY', current_stage: 'Closed' }]), 'test rm one').closed_history).length, 0, 'history: another client\'s closed lead is not');
    const away = of(shared([{ internal_status_comments: note('Test RM One', 'x', 9), call_attempts: 3 }, { lead_id: 'S9', RM: 'Test RM Three', internal_status_comments: '', call_attempts: 7 }]), 'test rm one');
    TestAssertEqual_(away.calls + '/' + away.hide_totals, '3/false', 'history: calls of another team on another open lead are not added to the total');
    // The CRM's call count is per lead: another RM's calls are in it even when they logged nothing.
    const counted = function (rows) { const l = of(shared(rows.map(function (o) { return Object.assign({ internal_status_comments: '', call_attempts: 7 }, o); })), 'test rm one'); return [/7 calls|7 times|\b7\b/.test(l.suggestion), /7 calls|7 times|\b7\b/.test(l.team_suggestion), l.shared, l.hide_totals].join(); };
    TestAssertEqual_([counted([{}]), counted([{}, { RM: 'Test RM Two' }]), counted([{}, { RM: 'Test RM Three' }])].join(' '), 'true,true,false,false false,true,true,false false,false,true,true',
      'history: a call count that includes a silent RM is in neither the RM\'s advice nor, from another team, the manager\'s');
    const silent = of(shared([{ internal_status_comments: '' }, { RM: 'Test RM Three', internal_status_comments: '' }]), 'test rm one');
    TestAssertEqual_(silent.team_suggestion, SALES_APP_NOTHING_OWN_, 'history: with nothing the manager may read, the advice claims nothing about calls');
    const unknown = salesAppMayReadGs_([{ id: 'S1', rmKey: 'test rm one', open: true }], 'S1', 'somebody', { 'test rm one': true }, '');
    TestAssertEqual_([unknown, salesAppMayReadGs_([{ id: 'S1', rmKey: 'test rm one', open: true }], 'S1', 'somebody', { 'test rm one': true }, 'somebody')].join(), 'false,true', 'history: somebody nobody can place is left out; the presales handover is not');

    // ---- when the data is from, and since when an issue is there ----
    TestAssertEqual_(istFormatGs_(one({ lead_assigned_at: ago(5), refreshed_at: '2026-12-29 13:20:00' }).data_at, 'HH:mm') + '/' + istFormatGs_(one({ lead_assigned_at: ago(5) }).data_at, 'HH:mm'), '13:20/14:00',
      'data time: from the import; without one, the time of the build');
    const since = function (issue, p) { const l = [{ rm_key: 'a', lead_id: '1', issue: issue }]; salesAppIssueSinceGs_(l, p ? { 'a|1': p } : {}, now); return l[0].issue_since; };
    TestAssertEqual_([since('Stuck 48h+'), since('Stuck 48h+', { issue: 'Stuck 48h+', since: '2026-12-28 09:00' }), since('Stuck 48h+', { issue: 'Not Updated', since: '2026-12-28 09:00' }),
      since('No update for 2 days', { issue: 'No update for 30 hours', since: '2026-12-28 09:00' }), since('', { issue: 'Stuck 48h+', since: '2026-12-28 09:00' })].join(),
      '2026-12-29 14:00,2026-12-28 09:00,2026-12-29 14:00,2026-12-28 09:00,', 'since: kept while the same issue stays, restarted by another one, empty without one');

    // ---- facts for the KPIs ----
    const visit = build([{ lead_id: 'V', current_stage: 'Closed', lead_assigned_at: ago(60), internal_status_comments:
      'Test RM One: Site visit done - ' + stamp(2) + ' | Test RM One: site visit done, liked it - ' + stamp(1) + ' | Test RM One: Revisit done - ' + stamp(30) }]).facts[0];
    TestAssertEqual_(visit.visitsToday + '/' + visit.open, '1/false', 'facts: a visit counts once, only on its own day, even when the lead is closed');

    const factUrgent = function (at) { return build([{ lead_id: 'U', current_stage: 'Not Updated', lead_assigned_at: ago(5), next_followup_at: at }]).facts[0].urgent; };
    TestAssertEqual_([factUrgent(''), factUrgent('2026-12-29 13:59:00'), factUrgent('2026-12-29 14:01:00'), factUrgent('2026-12-31 10:00:00')].join(), 'true,true,false,false',
      'facts: a lead with a follow-up still to come is not counted as urgent, the same as in the app');

    // ---- the tab ----
    const ss = TestSA_world_([]);
    const lead = function (id, project) { return Object.assign({}, mixed.leads[1], { lead_id: id, project: project }); };
    salesAppWriteQueueGs_(ss, [lead('1', '=1+1'), lead('2', 'P'), lead('3', 'P')], now);
    const tab = ss._sheets[SALES_APP_QUEUE_SHEET_];
    TestAssertEqual_(tab._data[0].join(), SALES_APP_QUEUE_HEADERS_.join(), 'tab: header row');
    TestAssertEqual_(tab._data.slice(1, 4).map(function (r) { return String(r[SALES_APP_QUEUE_HEADERS_.indexOf('build_rows')]); }), ['3', '3', '3'], 'tab: every row says how many there are, so that the app can tell when some are still missing');
    TestAssertEqual_(tab._data[1][SALES_APP_QUEUE_HEADERS_.indexOf('project')], "'=1+1", 'tab: text that looks like a formula is stored as text');
    TestAssertEqual_(tab._data[1][SALES_APP_QUEUE_HEADERS_.indexOf('assigned_at')], '2026-12-29 09:00', 'tab: times are written as IST text');
    salesAppWriteQueueGs_(ss, [lead('9', 'P')], now);
    TestAssertEqual_(tab.getLastRow(), 2, 'tab: a shorter list leaves nothing from the longer one behind');
    tab._maxRows = 2;
    salesAppWriteQueueGs_(ss, [lead('1', 'P'), lead('2', 'P'), lead('3', 'P')], now);
    TestAssert_(tab._maxRows >= 4, 'tab: rows are added before writing past the end of the sheet');

    // ---- the run ----
    TestFixture_bind_(ss);
    const before = JSON.stringify(tab._data);
    TestAssertEqual_(buildSalesAppQueue_(now, { tls: [] }), null, 'run: an empty leads tab writes nothing');
    TestAssertEqual_(JSON.stringify(tab._data), before, 'run: and the last good list is kept');
    const full = TestSA_world_([{ lead_id: 'L1', lead_assigned_at: ago(5) }]);
    const leadsBefore = JSON.stringify(full._sheets['leads']._data);
    TestFixture_bind_(full);
    buildSalesAppQueue_(now, { tls: [] });
    TestAssertEqual_(full._sheets[SALES_APP_QUEUE_SHEET_].getLastRow() + '/' + full._sheets[SALES_APP_KPI_SHEET_].getLastRow(), '2/2', 'run: writes the list and the KPI row');
    TestAssertEqual_(JSON.stringify(full._sheets['leads']._data), leadsBefore, 'run: the leads tab is not changed');
    TestAssertEqual_(TestGmailLog_.sent.length + TestGmailLog_.drafts.length, 0, 'run: no email');
    const sinceCol = SALES_APP_QUEUE_HEADERS_.indexOf('issue_since');
    const firstSince = full._sheets[SALES_APP_QUEUE_SHEET_]._data[1][sinceCol];
    buildSalesAppQueue_(new Date(now.getTime() + 36e5), { tls: [] });
    TestAssertEqual_(firstSince + '/' + full._sheets[SALES_APP_QUEUE_SHEET_]._data[1][sinceCol], '2026-12-29 14:00/2026-12-29 14:00', 'run: the next list keeps the time an issue started');

    const flaky = TestSA_world_([{ lead_id: 'L1', lead_assigned_at: ago(5) }]);
    const realInsert = flaky.insertSheet;
    const failed = {};
    flaky.insertSheet = function (name) {
      const sheet = realInsert.apply(flaky, arguments); // Sheets made the tab, then timed out before answering
      if (!failed[name]) { failed[name] = true; throw new Error('Service Spreadsheets timed out while accessing document with id X.'); }
      return sheet;
    };
    TestFixture_bind_(flaky);
    buildSalesAppQueue_(now, { tls: [] });
    TestAssertEqual_(Object.keys(failed).length + '/' + flaky._sheets[SALES_APP_QUEUE_SHEET_].getLastRow() + '/' + flaky._sheets[SALES_APP_KPI_SHEET_].getLastRow(), '2/2/2',
      'run: a Sheets timeout while creating either tab is retried, with no duplicate rows');

    // ---- planned and proposed activities (SalesAppActivities.gs) ----
    const planned = function (text, written) { const p = salesAppPlanOfNoteGs_(text, (written || '2026-12-24') + ' 10:00'); return p ? p.what + ' ' + p.from + (p.to === p.from ? '' : '..' + p.to) : '-'; }; // 24 Dec 2026 is a Thursday
    [['Will come on Saturday in first half', 'Visit 2026-12-26'], ['He said he will visit sunday need to CB tommorow', 'Visit 2026-12-27'], ['Call again on Saturday for sunday visit', 'Visit 2026-12-27'], ['Saturday morning call back for visit confirmation', 'Call 2026-12-26'], ['Said will visit in January 2nd week', 'Visit 2027-01-08..2027-01-14'], ['visit 1st week of jan', 'Visit 2027-01-01..2027-01-07'], ['Sv done on sunday', '-'], ['Client planned a site visit for sunday second half', 'Visit 2026-12-27'],
      ['Come on Saturday or Sunday', 'Visit 2026-12-26..2026-12-27'], ['visit this weekend', 'Visit 2026-12-26..2026-12-27'], ['visit next weekend', 'Visit 2027-01-02..2027-01-03'], ['Client come next week for kanjurmarg', 'Visit 2026-12-28..2027-01-03'],
      ['Meeting on 4th January at office', 'Meeting 2027-01-04'], ['VC on Jan 2', 'Video call 2027-01-02'], ['revisit day after tomorrow', 'Revisit 2026-12-26'], ['call back on monday', 'Call 2026-12-28'], ['will visit by 5th', 'Visit 2027-01-05'],
      ['visit thursday', 'Visit 2026-12-31'], ['Not available today. Will visit tomorrow', 'Visit 2026-12-25'], ['site visit scheduled for same day (2026-12-24)', 'Visit 2026-12-24'], ['Reason: Site visit was originally scheduled for today', '-'], ['a weekend visit, declined by client', '-'], ['RM suggested a visit "tomorrow" but client did not commit', '-'], ['RM asked if client is visiting today — no concrete next step agreed', '-'], ['asked for price\\nClient agreed to a weekend site visit (Saturday/Sunday)', 'Visit 2026-12-26..2026-12-27'], ['agreed to a Saturday morning callback to discuss a site visit', 'Call 2026-12-26'],
      ['Visit done on sunday', '-'], ['visited today', '-'], ['not interested to visit on sunday', '-'], ['will not come on sunday', '-'], ['cancelled sunday visit', '-'], ['visit on 20 dec', '-'], ['will come back to Mumbai by 4th January', '-'],
      ['Looking for 2 bhk', '-'], ['wants 2 decent flats, will visit', '-'], ['visit 22nd floor flat', '-'], ['will visit soon', '-'], ['visit on 31 feb', '-'], ['', '-']].forEach(function (c) { TestAssertEqual_(planned(c[0]), c[1], 'proposed day: "' + c[0] + '"'); });
    const long = 'asked about the price and the size of every flat '.repeat(5), quote = salesAppPlanOfNoteGs_(long + 'and will visit on Sunday ' + long, '2026-12-24 10:00').text;
    TestAssertEqual_([/will visit on Sunday/.test(quote), quote.length <= 160, /^\.\.\./.test(quote), /\.\.\.$/.test(quote)].join(), 'true,true,true,true', 'proposed: a long sentence is cut around the words it was read from');
    TestAssertEqual_([planned('visit this weekend', '2026-12-27'), planned('visit next week', '2026-12-27')].join(), 'Visit 2026-12-26..2026-12-27,Visit 2026-12-28..2027-01-03', 'proposed day: written on a Sunday, the weekend is this one and next week starts tomorrow');

    const plans = function (rows, rm) { const l = build(rows.map(function (o) { return Object.assign({ lead_id: 'P1', client_id: 'P', current_stage: 'Opportunity', lead_assigned_at: ago(200), last_connect_time: ago(2) }, o); })).leads.filter(function (x) { return !rm || x.rm_key === rm; })[0];
      const show = function (t) { return JSON.parse(t || '[]').map(function (p) { return p.k + ' ' + p.what + ' ' + p.from + (p.to === p.from ? '' : '..' + p.to) + (p.time ? ' ' + p.time : '') + ' ' + p.by; }).join('+') || '-'; };
      return show(l.own_plans) + ' | ' + show(l.team_plans); };
    const V = { last_visit_status: 'Visit Arranged', last_visit_status_at: '2026-12-28 11:05:33', last_visit_date: '2027-01-02 16:30:00' };
    const visitBy = function (name) { return Object.assign({ internal_status_comments: name + ':  - 2026-12-28 11:05' }, V); };
    const seenV = 'visit Visit 2027-01-02 16:30 ';
    TestAssertEqual_(plans([visitBy('Test RM One')]), seenV + 'Test RM One | ' + seenV + 'Test RM One', 'visit: the RM\'s own, for the RM and the managers above');
    TestAssertEqual_(plans([V]), seenV + ' | ' + seenV, 'visit: nobody else on the lead, so the author need not be known');
    TestAssertEqual_(plans([visitBy('Test A1 One')]), seenV + 'Test A1 One | ' + seenV + 'Test A1 One', 'visit: arranged by the RM\'s own TL, the RM must know');
    TestAssertEqual_(plans([visitBy('Test RM Two')]), '- | ' + seenV + 'Test RM Two', 'visit: arranged by another RM of the team, only the manager sees it');
    TestAssertEqual_(plans([visitBy('Test RM Three'), Object.assign({ RM: 'Test RM Three' }, visitBy('Test RM Three'))], 'test rm one'), '- | -', 'visit: arranged by another team\'s RM who has the lead open, nobody here sees it');
    TestAssertEqual_(plans([Object.assign(visitBy('Hana Presales'), { presale_rm: 'Hana Presales' })]).split(' | ')[1], seenV + 'Hana Presales', 'visit: arranged by presales, the manager sees it');
    TestAssertEqual_(plans([Object.assign({}, V, { last_visit_status: 'Visit Done' })]), '- | -', 'visit: done is no longer planned');
    TestAssertEqual_(plans([Object.assign({}, V, { last_visit_status: 'Video Call Arranged' })]).split(' | ')[0], 'visit Video Call 2027-01-02 16:30 ', 'visit: a video call is one too');

    const after = function (words, at) { return plans([Object.assign({}, V, { internal_status_comments: 'Test RM One:  - 2026-12-28 11:05 | Test RM One: [Call Connected] ' + words + ' - ' + (at || '2026-12-29 10:00') })]); };
    TestAssertEqual_([after('Visit cancelled'), after('client canceled the visit'), after('sv cancel')].join(), '- | -,- | -,- | -', 'visit: a later comment that it is cancelled takes it off the list');
    const standing = seenV + 'Test RM One | ' + seenV + 'Test RM One';
    TestAssertEqual_([after('Visit confirmed'), after('visit not cancelled'), after('do call, don\'t cancel'), after('cancelled', '2026-12-27 10:00'), after('visited')].join('#'), [standing, standing, standing, standing, standing].join('#'), 'visit: any other comment, or an older one, leaves it');
    const noted = function (o) { return plans([Object.assign({ internal_status_comments: 'Test RM One: [Call Connected] Will visit on saturday - 2026-12-28 10:00' }, o)]); };
    TestAssertEqual_(noted({}), 'proposed Visit 2027-01-02 Test RM One | proposed Visit 2027-01-02 Test RM One', 'proposed: from a comment');
    TestAssertEqual_(noted(V), seenV + ' | ' + seenV, 'proposed: not when the CRM has the visit');
    TestAssertEqual_(noted(Object.assign({}, V, { last_visit_status_at: '2026-12-20 09:00:00', last_visit_date: '2026-12-21 10:00:00' })).split('+').length, 3, 'proposed: a new day after an old visit is listed next to it');
    TestAssertEqual_(noted(Object.assign({}, V, { last_visit_date: '2027-01-05 10:00:00' })).split(' | ')[0], 'visit Visit 2027-01-05 10:00 ', 'proposed: not when the CRM got a visit after the comment, also for another day');
    TestAssertEqual_(noted({ internal_status_comments: 'Test RM One: Will visit on saturday - 2026-12-28 10:00 | Test RM One: Not interested now - 2026-12-29 10:00' }), '- | -', 'proposed: a later "not interested" ends it');
    TestAssertEqual_(noted({ internal_status_comments: 'Test RM One: Will visit on saturday - 2026-12-28 10:00 | Test RM One: Ringing - 2026-12-29 10:00' }).split(' | ')[0], 'proposed Visit 2027-01-02 Test RM One', 'proposed: a later call without an answer does not');
    TestAssertEqual_(noted({ internal_status_comments: 'Test RM One: will visit tomorrow - 2026-10-30 10:00' }), '- | -', 'proposed: dropped when its day is before last month');
    TestAssertEqual_(noted({ internal_status_comments: 'Test RM One: will visit tomorrow - 2026-10-31 10:00' }).split(' | ')[0], 'proposed Visit 2026-11-01 Test RM One', 'proposed: from the first day of last month on it is listed as missed');
    TestAssertEqual_(noted({ internal_status_comments: 'Test RM Two: Will visit on saturday - 2026-12-28 10:00' }), '- | proposed Visit 2027-01-02 Test RM Two', 'proposed: another RM\'s comment is for the manager only');
    TestAssertEqual_(noted({ internal_status_comments: 'Test RM One: call back on saturday - 2026-12-28 10:00' }), '- | -', 'proposed: a call is no activity');
    TestAssertEqual_(noted({ internal_status_comments: 'Test RM One: Will visit on saturday - 2026-12-27 10:00 | Test RM One: call again tomorrow - 2026-12-28 10:00' }).split(' | ')[0], 'proposed Visit 2027-01-02 Test RM One', 'proposed: a later note about a call leaves the visit standing');
    const talk = { internal_status_comments: '', call_transcripts: '2026-12-28 12:00 Phone Test RM One [quality 2.6/5]: hello', last_call_summary: '**Client Summary** - **Intent Level**: warm - **Next Steps**: Client agreed to a site visit on Saturday.' };
    TestAssertEqual_(noted(talk).split(' | ')[0], 'proposed Visit 2027-01-02 Test RM One', 'proposed: from the summary of the newest call, counted from the day of the call');
    TestAssertEqual_(noted(Object.assign({}, talk, { call_transcripts: '' })), '- | -', 'proposed: a summary without its call has no date, so it is left out');
    TestAssertEqual_(noted(Object.assign({}, talk, { call_transcripts: '2026-12-28 12:00 Phone Test RM Two: hello' })).split(' | ')[0], '-', 'proposed: another RM\'s call is not for the RM');

    // ---- the automatic build (a step of emailJobWatchdog) ----
    const at = function (hhmm) { return new Date('2026-12-29T' + hhmm + ':00+05:30'); };
    const three = [1, 2, 3].map(function (n) { return { lead_id: 'A' + n, lead_assigned_at: ago(20), refreshed_at: '2026-12-29 13:45:00', call_transcripts: '', last_call_summary: '' }; });
    const auto = TestSA_world_(three);
    const kept = SALES_APP_TLS_.splice(0); // every team, as the made-up people are in none of them
    try {
      TestFixture_bind_(auto);
      const listed = function () { const s = auto._sheets[SALES_APP_QUEUE_SHEET_]; return s ? s.getLastRow() - 1 : 0; };
      TestAssertEqual_([buildSalesAppQueueScheduled(at('07:59')), buildSalesAppQueueScheduled(at('22:00')), listed()].join(), 'night,night,0', 'automatic: nothing at night');
      TestAssertEqual_([buildSalesAppQueueScheduled(at('08:00')), listed()].join(), 'built,3', 'automatic: builds from 08:00, also when the import is late');
      TestAssertEqual_(buildSalesAppQueueScheduled(at('21:59')), 'built', 'automatic: and until 21:59');
      TestAssertEqual_(buildSalesAppQueueScheduled(at('14:00')), 'built', 'automatic: builds in the day');

      const allRows = auto._sheets['leads']._data.slice();
      auto._sheets['leads']._data = allRows.slice(0, 3); // one of three leads so far
      TestAssertEqual_([buildSalesAppQueueScheduled(at('14:30')), listed()].join(), 'kept,3', 'automatic: a leads tab that is still filling up does not replace the list');
      TestAssertEqual_([buildSalesAppQueueScheduled(at('16:01')), listed()].join(), 'built,1', 'automatic: still short after 2 hours, so it is real');
      auto._sheets['leads']._data = allRows;
      buildSalesAppQueueScheduled(at('16:30'));
      auto._sheets['leads']._data = allRows.slice(0, 3);
      buildSalesAppQueue_(at('16:31'));
      TestAssertEqual_(listed(), 1, 'by hand: the list is always replaced');

      const total = auto._sheets['leads']._data[1].indexOf('comments_total'), listedAt = function () { return auto._sheets[SALES_APP_QUEUE_SHEET_]._data[1][0]; };
      auto._sheets['leads']._data = allRows.map(function (r, i) { const c = r.slice(); if (i > 1) c[total] = 9; return c; });
      const before = listedAt();
      TestAssertEqual_([buildSalesAppQueueScheduled(at('17:00')), listedAt() === before], ['kept', true], 'not fully read: the whole list is stopped and the last one stays');
      auto._sheets['leads']._data = allRows;

      // The import in parts: transcripts caught mid-refresh would hide whose call it was.
      const parts = TestSA_world_(three);
      ['call_transcripts', 'last_call_summary'].forEach(function (h) { const c = parts._sheets['leads']._data[1].indexOf(h); parts._sheets['leads']._data[1][c] = 'unused_' + h; });
      parts._sheets['leads_calls'] = TestMockSheet_('leads_calls', [['', '', ''], ['lead_id', 'refreshed_at', 'last_call_summary'], ['A1', '2026-12-29 13:45:00', 'x']]);
      parts._sheets['leads_transcripts'] = TestMockSheet_('leads_transcripts', [['', '', ''], ['lead_id', 'refreshed_at', 'call_transcripts']]);
      TestFixture_bind_(parts);
      TestAssertEqual_(buildSalesAppQueueScheduled(at('14:00')) + '/' + !!parts._sheets[SALES_APP_QUEUE_SHEET_], 'import/false', 'automatic: an empty transcripts tab keeps the last list');
      parts._sheets['leads_transcripts']._data.push(['A1', '2026-12-29 13:45:00', '']);
      TestAssertEqual_(buildSalesAppQueueScheduled(at('14:00')), 'built', 'automatic: builds once it is back (leads_unassigned is not needed)');

      // ---- "Remind team" is over: the progress per person (owner, 2027-01-02) ----
      const H = ['id', 'at', 'kind', 'rm_key', 'lead_id', 'comment', 'remind_at', 'by_name', 'by_email', 'ref', 'leads'];
      const L = function (id, o) { return Object.assign({ rm_key: 'test rm one', rm: 'Test RM One', lead_id: id, issue: 'Not Updated', own_work_at: '2026-12-29 09:00', data_at: '2026-12-29 14:05' }, o); };
      const R = function (o) { return Object.assign({ id: 'a', at: '2026-12-29 11:00', kind: 'team_reminder', rm_key: 'test rm one', comment: 'Call these', remind_at: '2026-12-29 14:00', by_name: 'Test Manager', by_email: 'manager@homesfy.in', ref: 'r1', leads: 'A1|A2' }, o); };
      const over = function (log, leads) { return salesAppRemindersOverGs_(log, leads || [L('A1'), L('A2')], at('14:16')).map(function (m) { return m.id + ':' + m.people.map(function (p) { return p.rm + ' ' + p.total + ' ' + p.left.join('+'); }).join(); }).join(';'); };
      TestAssertEqual_(over([R()]), 'r1:Test RM One 2 A1+A2', 'reminder: nobody worked on them');
      TestAssertEqual_(over([R()], [L('A1', { data_at: '2026-12-29 13:59' }), L('A2')]), '', 'reminder: not reported before CRM data from after the 3 hours');
      TestAssertEqual_(over([R()], []), '', 'reminder: nor on an empty list');
      TestAssertEqual_(over([R()], [L('A1', { own_work_at: '2026-12-29 12:30' }), L('A2')]), 'r1:Test RM One 2 A2', 'reminder: a lead the RM wrote on or called is done');
      TestAssertEqual_(over([R()], [L('A1', { rm_key: 'test rm two' }), L('A2')]), 'r1:Test RM One 2 A2', 'reminder: so is one no longer open with them');
      TestAssertEqual_(over([R()], [L('B1')]), 'r1:Test RM One 2 ', 'reminder: reported too when everything is done');
      TestAssertEqual_(over([R({ leads: 'A1' }), R({ rm_key: 'test rm two', leads: 'A3|A4' })], [L('A1'), L('A3', { rm_key: 'test rm two', rm: 'Test RM Two' }), L('A4', { rm_key: 'test rm two', rm: 'Test RM Two' })]), 'r1:Test RM Two 2 A3+A4,Test RM One 1 A1', 'reminder: per person, most left first');
      TestAssertEqual_(over([R()], [L('Z', { rm_key: 'test rm two', rm: 'Test RM Two' })]), 'r1:Test Rm One 2 ', 'reminder: an RM without any open lead left still has a name');
      TestAssertEqual_(over([R(), R({ kind: 'team_reminder_end' })]), '', 'reminder: none for one the manager ended');
      TestAssertEqual_(over([R({ at: '2026-12-25 11:00', remind_at: '2026-12-25 14:00' })]) + over([R({ at: '2026-12-28 11:00' })]), '', 'reminder: nothing older than 3 days, nor the older kind with a deadline of days');
      const bad = R({ kind: 'team_reminder_mail_failed' }), mailed = R({ kind: 'team_reminder_mail' });
      TestAssertEqual_([over([R(), mailed]), over([R(), mailed, bad]), over([R(), mailed, bad, mailed, bad, mailed, bad])].join('/'), '/r1:Test RM One 2 A1+A2/', 'reminder: reported once; after a failure again, 3 times at most');

      const logRows = function (rows) { return TestMockSheet_('App_Log', [H].concat(rows.map(function (o) { return H.map(function (h) { return o[h] === undefined ? '' : o[h]; }); }))); };
      const world = { _log: logRows([R(), R({ rm_key: 'test rm two', leads: 'A3' }), R({ ref: 'r2', leads: 'A2', by_email: 'other.manager@homesfy.in' })]), getSheetByName: function (n) { return n === 'App_Log' ? this._log : null; } };
      const list = [L('A1'), L('A2', { own_work_at: '2026-12-29 12:00' }), L('A3', { rm_key: 'test rm two', rm: 'Test RM Two' })], count = function () { return TestGmailLog_.drafts.length; }, had = count();
      TestAssertEqual_([salesAppReminderMailsGs_(world, list, at('14:16')), count() - had, salesAppReminderMailsGs_(world, list, at('14:46')), count() - had], [2, 2, 0, 2], 'reminder email: one per manager, and only once');
      const m = TestGmailLog_.drafts[had], done = TestGmailLog_.drafts[had + 1];
      TestAssertEqual_([m.to, m.subject, ['Call these', 'Test RM One: 1 of 2 done. Not done: A1', 'Test RM Two: 0 of 1 done. Not done: A3'].every(function (x) { return m.body.indexOf(x) !== -1; })], ['manager@homesfy.in', 'Team reminder ended: 1 of 3 leads done', true], 'reminder email: to who sent it, with the message and the progress per person');
      TestAssertEqual_([done.to, done.subject], ['other.manager@homesfy.in', 'Team reminder ended: 1 of 1 lead done'], 'reminder email: also when everything is done');
      TestAssertEqual_(salesAppReminderMailsGs_({ getSheetByName: function () { return null; } }, list, at('14:16')), 0, 'reminder email: nothing to do before the app has a log');
    } finally { Array.prototype.push.apply(SALES_APP_TLS_, kept); }
  } catch (e) {
    TestAssert_(false, 'the suite stopped before its end: ' + (e && e.stack || e)); // the return below would hide it
  } finally {
    return TestEnv_tearDown_();
  }
}
function runSalesAppQueueTestsNow() { return runSalesAppQueueTests_(); }
