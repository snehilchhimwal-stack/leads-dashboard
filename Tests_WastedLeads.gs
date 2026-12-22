/**
 * Tests: WastedLeads.gs — the Wasted_Leads tab (wasted-lead checks 1a-4b, owner definitions 2026-12-22) and its MySQL
 * comparison history. Run runWastedLeadsTestsNow() from the function dropdown, or via runAllTests() (Tests_RunAll.gs).
 */
function runWastedLeadsTests_() {
  const now = new Date('2026-12-22T15:00:00+05:30');
  const ago = function (hours) { return new Date(now.getTime() - hours * 36e5); };
  const HEAD = ['region', 'lead_id', 'RM', 'TL', 'project', 'client', 'lead_created_at', 'lead_closing_reason', 'current_stage',
    'last_connect_time', 'internal_status_comments', 'stage_comments', 'closing_reason', 'last_visit_intent', 'last_opp_intent',
    'call_transcripts', 'row_scope', 'last_visit_status', 'last_visit_date', 'current_stage_at', 'is_digital', 'first_assigned_at',
    'is_primary_row', 'pool_id', 'pool_status'];
  const row = function (o) {
    const d = { region: 'Thane', RM: 'Test RM', TL: 'Test TL', project: 'P1', client: 'Customer Name Must Not Show', row_scope: '7 days',
      is_digital: 'Yes', is_primary_row: 'Yes', current_stage: 'Suspect', lead_created_at: ago(10), current_stage_at: ago(10), last_connect_time: ago(1) };
    Object.assign(d, o);
    return HEAD.map(function (k) { return d[k] === undefined ? '' : d[k]; });
  };
  const rows = [
    row({ lead_id: 'U1', row_scope: 'Unassigned', RM: '', TL: '', current_stage: 'Not Updated', lead_created_at: ago(2), first_assigned_at: '' }), // 1a + 2 (TL)
    row({ region: 'Unassigned', lead_id: '', pool_id: 77, row_scope: 'Meta pool', current_stage: '', pool_status: 'Not processed' }),        // 1b
    row({ lead_id: 'N1', current_stage: 'Not Updated', lead_created_at: ago(3), first_assigned_at: ago(1) }),                                  // 2 (RM)
    row({ lead_id: 'N2', current_stage: 'Not Updated', lead_created_at: ago(0.25) }),                                                         // under 30 min: no
    row({ lead_id: 'S1', last_visit_intent: 'Yes', last_opp_intent: 'Yes' }),                                                                 // 3a
    row({ lead_id: 'S2', last_visit_intent: 'Yes', last_opp_intent: 'No' }),                                                                  // one intent only: no
    row({ lead_id: 'S3', lead_created_at: ago(100), current_stage_at: ago(90), last_connect_time: ago(60) }),                                  // 3b
    row({ lead_id: 'S4', lead_created_at: ago(100), current_stage_at: ago(90), last_connect_time: ago(10) }),                                  // recent touch: no
    row({ lead_id: 'O1', current_stage: 'Opportunity', current_stage_at: ago(100) }),                                                         // 4a
    row({ lead_id: 'O2', current_stage: 'Opportunity', current_stage_at: ago(100), internal_status_comments: 'Test RM: site visit done with family - 2026-12-20 12:00' }), // 4n comment
    row({ lead_id: 'O3', current_stage: 'Opportunity', current_stage_at: ago(100), call_transcripts: '2026-12-20 11:00 Phone Test RM: ok so the site visit is scheduled for sunday' }), // 4n call
    row({ lead_id: 'O4', current_stage: 'Opportunity', current_stage_at: ago(30) }),                                                          // under 3 days: no
    row({ lead_id: 'V1', current_stage: 'Opportunity', current_stage_at: ago(30), last_visit_status: 'Visit Arranged', last_visit_date: ago(30) }), // 4b
    row({ lead_id: 'V2', current_stage: 'Opportunity', current_stage_at: ago(30), last_visit_status: 'Visit Arranged', last_visit_date: ago(1) }),  // today: no
    row({ lead_id: 'C1', current_stage: 'Closed', lead_created_at: ago(5) }),                                                                 // closed: no
    row({ lead_id: 'D1', current_stage: 'Not Updated', is_digital: 'No', lead_created_at: ago(5) }),                                           // not digital: no
    row({ lead_id: 'N1', current_stage: 'Not Updated', lead_created_at: ago(3), is_primary_row: 'No', RM: 'Other RM' }),                       // second row of N1: no
  ];

  const banner = HEAD.map(function () { return ''; });
  const ss = TestMockSpreadsheet_({
    'leads': TestMockSheet_('leads', [banner, HEAD].concat(rows)),
    'Wasted_Leads_MySQL': TestMockSheet_('Wasted_Leads_MySQL', [['check', 'leads', 'counted_at'],
      ['1a', 1, '2026-12-22 14:50'], ['1b', 1, '2026-12-22 14:50'], ['2', 3, '2026-12-22 14:50'], ['3a', 1, '2026-12-22 14:50'],
      ['3b', 1, '2026-12-22 14:50'], ['4a', 3, '2026-12-22 14:50'], ['4b', 1, '2026-12-22 14:50']]),
  });
  TestEnv_setUp_('Tests_WastedLeads', ss);
  try {
    const h = wastedHeaderIndexGs_(HEAD);
    const found = wastedLeadsFindGs_(rows, h, now);
    const ids = function (check) { return found.items.filter(function (i) { return i.check === check; }).map(function (i) { return i.id; }).join(','); };
    TestAssertEqual_(ids('1a'), 'U1', 'wastedLeadsFindGs_: 1a is the Unassigned row');
    TestAssertEqual_(ids('1b'), 'pool 77', 'wastedLeadsFindGs_: 1b is the Meta pool row, named by pool id');
    TestAssertEqual_(ids('2'), 'U1,N1', 'wastedLeadsFindGs_: 2 = Not Updated over 30 min, one row per lead, unassigned included');
    TestAssertEqual_(ids('3a'), 'S1', 'wastedLeadsFindGs_: 3a needs BOTH intents');
    TestAssertEqual_(ids('3b'), 'S3', 'wastedLeadsFindGs_: 3b = over 72 h old and 48 h silent');
    TestAssertEqual_(ids('4a'), 'O1', 'wastedLeadsFindGs_: 4a = Opportunity over 3 days, no visit status, no visit mentioned');
    TestAssertEqual_(ids('4n'), 'O2,O3', 'wastedLeadsFindGs_: a visit in a comment or call goes to "visit not logged", not 4a');
    TestAssertEqual_(ids('4b'), 'V1', 'wastedLeadsFindGs_: 4b = arranged visit whose day has ended (not today)');
    const u1 = found.items.filter(function (i) { return i.check === '2' && i.id === 'U1'; })[0];
    const n1 = found.items.filter(function (i) { return i.check === '2' && i.id === 'N1'; })[0];
    TestAssertContains_(u1.accountable, 'TL', 'wastedLeadsFindGs_: an unassigned Not Updated lead is the TL\'s');
    TestAssertContains_(n1.detail, 'Before assignment 2.0 h; with RM 1.0 h', 'wastedLeadsFindGs_: check 2 splits the wait into TL and RM time');
    TestAssertEqual_(wastedVisitMentionGs_('client not interested in visit'), false, 'wastedVisitMentionGs_: a bare "visit" is not a planned visit');
    TestAssertEqual_(wastedVisitMentionGs_('HPOP arranged for monday'), true, 'wastedVisitMentionGs_: HPOP arranged counts');

    // ---- buildWastedLeads_: tab, MySQL comparison, history ----
    const r = buildWastedLeads_(ss, now);
    const tab = ss.getSheetByName('Wasted_Leads');
    TestAssert_(!!tab, 'buildWastedLeads_: creates the Wasted_Leads tab');
    const text = tab._data.map(function (x) { return x.join('\t'); }).join('\n');
    TestAssert_(text.indexOf('Customer Name Must Not Show') === -1, 'buildWastedLeads_: never writes the customer name (client column)');
    TestAssert_(text.indexOf('site visit done with family') === -1, 'buildWastedLeads_: never copies comment text');
    TestAssertContains_(text, 'Region\t1a\t1b', 'buildWastedLeads_: has the region x check table');
    TestAssertEqual_(r.mismatches.length, 1, 'buildWastedLeads_: only the one check whose counts differ is logged (2: sheet 2, MySQL 3)');
    const hist = ss.getSheetByName('Wasted_Leads_History');
    TestAssertEqual_(hist._data[0], WASTED_LEADS_HISTORY_COLUMNS_GS_, 'buildWastedLeads_: history tab gets its header');
    TestAssertEqual_([hist._data[1][1], hist._data[1][3], hist._data[1][4], hist._data[1][5]], ['2', 2, 3, -1], 'buildWastedLeads_: history row holds check, both counts and the difference');
    TestAssertContains_(hist._data[1][7], '10 min', 'buildWastedLeads_: history notes how long before the run MySQL counted');
    buildWastedLeads_(ss, now);
    TestAssertEqual_(hist.getLastRow(), 3, 'buildWastedLeads_: a second run appends (history is kept), never rewrites');

    const noSql = TestMockSpreadsheet_({ 'leads': TestMockSheet_('leads', [banner, HEAD].concat(rows)) });
    const r2 = buildWastedLeads_(noSql, now);
    TestAssertEqual_(r2.mismatches.length, 0, 'buildWastedLeads_: without the MySQL tab nothing is compared or logged');
    TestAssertContains_(noSql.getSheetByName('Wasted_Leads')._data.map(function (x) { return x.join('\t'); }).join('\n'), 'compared daily at 12:00', 'buildWastedLeads_: without a MySQL tab, says the comparison runs daily at 12:00');
  } finally {
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runWastedLeadsTestsNow() { runWastedLeadsTests_(); }
