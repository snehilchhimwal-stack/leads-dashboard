/**
 * Tests: SalesAppQueue.gs - the RM / TL app's to-do list. Run runSalesAppQueueTestsNow() or runAllTests(). Everything is in memory.
 * The app itself (sign-in, access, screens) is tested by tests/sales-app-harness.html.
 */
function TestSA_world_(rows) {
  const header = TestFixture_leadsHeader_().concat(['row_scope', 'next_followup_at']);
  ['call_count', 'call_transcripts', 'last_call_summary', 'refreshed_at', 'repeat_enquiries'].forEach(function (h) { if (header.indexOf(h) === -1) header.push(h); });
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

    // ---- why a lead is on the list ----
    TestAssertEqual_(issue({ lead_assigned_at: ago(1), call_attempts: 0 }), '', 'reason: inside the 3-hour grace, open but not due');
    TestAssertEqual_(issue({ current_stage: 'Not Updated', lead_assigned_at: ago(5), call_attempts: 12 }), 'Not Updated/due/urgent', 'reason: Not Updated is urgent');
    TestAssertEqual_(issue({ lead_assigned_at: ago(5), call_attempts: 4 }), "Behind on Today's Calls/due", 'reason: the emails\' target of 5 calls, not the pilot\'s 2; listed, not flashed');
    TestAssertEqual_(issue({ lead_assigned_at: ago(72), call_attempts: 12 }), 'Stuck 48h+/due', 'reason: Stuck 48h+ as in the emails; listed, not flashed');
    TestAssertEqual_(issue({ current_stage: 'Opportunity', lead_assigned_at: ago(100), last_connect_time: ago(30) }), 'No update for 30 hours/due/urgent', 'reason: an opportunity with nothing logged for a day');
    TestAssertEqual_(issue({ current_stage: 'Opportunity', lead_assigned_at: ago(100), last_connect_time: ago(2) }), '', 'reason: an opportunity called 2 hours ago is not due');
    TestAssertEqual_(issue({ current_stage: 'Opportunity', lead_assigned_at: ago(100), last_connect_time: ago(2), next_followup_at: '2026-12-28 18:00:00' }), 'Follow-up date passed/due/urgent', 'reason: the CRM follow-up date was yesterday');
    TestAssertEqual_(issue({ current_stage: 'Opportunity', lead_assigned_at: ago(100), last_connect_time: ago(2), next_followup_at: '2026-12-29 09:00:00' }), '', 'reason: a follow-up dated today has not passed yet');
    TestAssertEqual_(issue({ current_stage: 'Closed', lead_assigned_at: ago(72) }), 'not listed', 'reason: a closed stage is not listed');
    TestAssertEqual_(issue({ lead_assigned_at: ago(72), lead_closing_reason: 'Budget' }), 'not listed', 'reason: a closing reason is not listed');
    const l1 = TestFixture_leadsHeader_();
    const emailRow = TestFixture_leadRow_(l1, { lead_assigned_at: ago(5), call_attempts: 4 });
    TestAssertEqual_(one({ lead_assigned_at: ago(5), call_attempts: 4 }).issue, primaryIssueGs_(computeSlaFlags_(emailRow, buildColIndex_(l1), now, null)).label, 'reason: the same issue the emails give the same lead');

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
    TestAssertEqual_(salesAppBuildQueueGs_(readLeadsTab_(TestSA_world_(teamRows)), loadRmHierarchyAndEmails_(TestSA_world_([])), now).leads.length, 0,
      'teams: the real setting applies when none is passed');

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

    // ---- the RM's own history only; the rest is for the manager ----
    const OTHER = 'Zubin Other: client not interested, already booked elsewhere - ' + stamp(10), MINE = 'Test RM One: Interested, wants 2BHK - ' + stamp(20);
    const base = { lead_assigned_at: ago(5), call_attempts: 9, call_count: 2, current_stage: 'Not Updated' };
    const withLog = function (o) { return one(Object.assign({}, base, o)); };
    const both = withLog({ internal_status_comments: OTHER + ' | ' + MINE });
    const mineOnly = withLog({ internal_status_comments: MINE });
    TestAssertEqual_([both.shared, both.own_updates, both.own_last_at].join('/'), 'true/1/' + stamp(20), 'own history: only the RM\'s own entries are counted');
    TestAssertEqual_(/Zubin|booked/i.test(both.suggestion) + '/' + /Zubin|booked/i.test(both.team_suggestion), 'false/true', 'own history: another person\'s note reaches the manager\'s advice only');
    TestAssertEqual_(mineOnly.shared + '/' + (mineOnly.suggestion === mineOnly.team_suggestion), 'false/true', 'own history: with nobody else on the lead both read the same');
    const notMine = withLog({ internal_status_comments: OTHER });
    TestAssertEqual_(notMine.suggestion, SALES_APP_NOTHING_OWN_, 'own history: nothing of their own logged - says to call, claims nothing about calls');
    TestAssertEqual_(withLog({ internal_status_comments: 'Test  rm one .: Ringing - ' + stamp(3) + ' | Ringing again - ' + stamp(2) }).shared, false, 'own history: another spelling of the RM, or a nameless entry, is the RM\'s own');
    TestAssertEqual_(withLog({ stage_comments: 'Zubin Other: Suspect / he is a cp - ' + stamp(9) }).shared, true, 'own history: a note on a stage change counts too');
    const said = 'the client said he has already booked a flat with another builder last month and does not want any more calls from us at all, he is not interested in any project now and asked us to stop calling';
    const tx = function (who) { return withLog({ internal_status_comments: MINE, call_transcripts: stamp(4) + ' Phone ' + who + ' [quality 3/5]: ' + said, last_call_summary: 'Not interested, booked elsewhere' }); };
    const otherCall = tx('Zubin Other'), ownCall = tx('Test RM One');
    TestAssertEqual_(otherCall.shared + '/' + (otherCall.suggestion === mineOnly.suggestion || !/booked/i.test(otherCall.suggestion)) + '/' + (otherCall.team_suggestion !== otherCall.suggestion), 'true/true/true',
      'own history: another person\'s call is not used for the RM');
    TestAssertEqual_(ownCall.shared + '/' + (ownCall.suggestion === ownCall.team_suggestion), 'false/true', 'own history: the RM\'s own call is');

    // ---- possible channel partner ----
    const cpOf = function (rows) { return build([Object.assign({ lead_id: 'NOW', client_id: 'K' }, base)].concat(rows)).leads.filter(function (l) { return l.lead_id === 'NOW'; })[0].cp_flag; };
    const old = function (o) { return Object.assign({ lead_id: 'OLD', client_id: 'K', RM: 'Zubin Other', lead_assigned_at: ago(90), current_stage: 'Closed' }, o); };
    TestAssertEqual_(cpOf([old({ internal_status_comments: 'Zubin Other: He is cp - 2026-12-25 10:00' })]), 'Noted on lead OLD by Zubin Other, ' + historyShortDateGs_('2026-12-25') + '.', 'CP: found on the client\'s closed lead under another RM, with where it is from');
    TestAssertEqual_(cpOf([old({ client_id: 'SOMEONE', internal_status_comments: 'Zubin Other: He is cp - 2026-12-25 10:00' })]), '', 'CP: another client\'s note is not used');
    TestAssertEqual_(cpOf([old({ internal_status_comments: 'Zubin Other: he is not a cp - 2026-12-25 10:00 | Zubin Other: Ringing - 2026-12-25 11:00' })]), '', 'CP: "not a cp" is not a sign');
    TestAssertEqual_(cpOf([old({ lead_closing_reason: 'Channel Partner' })]), 'Closing reason of lead OLD (Zubin Other).', 'CP: a closing reason counts');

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

      // The import in parts: transcripts caught mid-refresh would hide whose call it was.
      const parts = TestSA_world_(three);
      ['call_transcripts', 'last_call_summary'].forEach(function (h) { const c = parts._sheets['leads']._data[1].indexOf(h); parts._sheets['leads']._data[1][c] = 'unused_' + h; });
      parts._sheets['leads_calls'] = TestMockSheet_('leads_calls', [['', '', ''], ['lead_id', 'refreshed_at', 'last_call_summary'], ['A1', '2026-12-29 13:45:00', 'x']]);
      parts._sheets['leads_transcripts'] = TestMockSheet_('leads_transcripts', [['', '', ''], ['lead_id', 'refreshed_at', 'call_transcripts']]);
      TestFixture_bind_(parts);
      TestAssertEqual_(buildSalesAppQueueScheduled(at('14:00')) + '/' + !!parts._sheets[SALES_APP_QUEUE_SHEET_], 'import/false', 'automatic: an empty transcripts tab keeps the last list');
      parts._sheets['leads_transcripts']._data.push(['A1', '2026-12-29 13:45:00', '']);
      TestAssertEqual_(buildSalesAppQueueScheduled(at('14:00')), 'built', 'automatic: builds once it is back (leads_unassigned is not needed)');
    } finally { Array.prototype.push.apply(SALES_APP_TLS_, kept); }
  } finally {
    return TestEnv_tearDown_();
  }
}
function runSalesAppQueueTestsNow() { return runSalesAppQueueTests_(); }
