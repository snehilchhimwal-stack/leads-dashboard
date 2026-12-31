/**
 * Tests: WastedLeads.gs — the Wasted_Leads tab (stale-lead checks 1a-4b, owner definitions of 2026-12-23), the Meta forms email and its MySQL
 * comparison history. Run runWastedLeadsTestsNow() from the function dropdown, or via runAllTests() (Tests_RunAll.gs).
 */
function runWastedLeadsTests_() {
  const now = new Date('2026-12-22T15:00:00+05:30');
  const ago = function (hours) { return new Date(now.getTime() - hours * 36e5); };
  const HEAD = ['region', 'lead_id', 'RM', 'TL', 'project', 'client', 'lead_created_at', 'lead_closing_reason', 'current_stage',
    'last_connect_time', 'internal_status_comments', 'stage_comments', 'closing_reason', 'last_visit_intent', 'last_opp_intent',
    'call_transcripts', 'row_scope', 'last_visit_status', 'last_visit_date', 'current_stage_at', 'is_digital', 'first_assigned_at',
    'is_primary_row', 'pool_id', 'pool_status', 'lead_assigned_at', 'last_comment', 'group_source', 'call_attempts', 'last_call_summary',
    'next_followup_at', 'pool_campaign', 'visit_intent_call_7d', 'both_intents_call_7d', 'last_log_updated_at', 'pool_campaign_id',
    'pool_repeat_2min', 'pool_later_processed', 'pool_phone_empty', 'other_lead_visit_done_at'];
  const row = function (o) {
    const d = { region: 'Thane', RM: 'Test RM', TL: 'Test TL', project: 'P1', client: 'Customer Name Must Not Show', row_scope: '7 days',
      is_digital: 'Yes', is_primary_row: 'Yes', current_stage: 'Suspect', lead_created_at: ago(10), current_stage_at: ago(10), last_connect_time: ago(1),
      lead_assigned_at: ago(200), next_followup_at: ago(-24), group_source: 'google' };
    Object.assign(d, o);
    return HEAD.map(function (k) { return d[k] === undefined ? '' : d[k]; });
  };
  const opp = function (o) { return row(Object.assign({ current_stage: 'Opportunity', current_stage_at: ago(200) }, o)); };
  const pool = function (o) { return row(Object.assign({ region: 'Unassigned', lead_id: '', RM: '', TL: '', row_scope: 'Meta pool', current_stage: '', pool_status: 'Not processed',
    group_source: 'fb', pool_campaign: 'Camp A', pool_campaign_id: '120000000000000001', lead_created_at: ago(3) }, o)); };
  const OVER = { next_followup_at: ago(20) };                             // follow-up date passed
  const QUIET = { next_followup_at: ago(20), last_connect_time: ago(60) }; // ... and nothing logged for 48 h
  const rows = [
    row({ lead_id: 'U1', row_scope: 'Unassigned', RM: '', TL: '', current_stage: 'Not Updated', lead_created_at: ago(2), first_assigned_at: '' }), // 1a + 2 (TL)
    row({ lead_id: 'U2', row_scope: 'Unassigned', RM: '', TL: '', current_stage: 'Not Updated', lead_created_at: ago(9), first_assigned_at: ago(8) }), // an RM had it: no
    pool({ pool_id: 77, pool_later_processed: 'Yes' }),                                                                                       // 1b
    pool({ pool_id: 78, pool_repeat_2min: 'Yes' }),                                                                                           // repeat: no
    row({ lead_id: 'N1', current_stage: 'Not Updated', lead_created_at: ago(3), first_assigned_at: ago(1), call_attempts: 0 }),                // 2 (RM)
    row({ lead_id: 'N2', current_stage: 'Not Updated', lead_created_at: ago(0.25) }),                                                         // under 30 min: no
    row({ lead_id: 'N3', current_stage: 'Not Updated', lead_created_at: ago(3), call_attempts: 2 }),                                           // called: no
    row({ lead_id: 'N4', current_stage: 'Not Updated', lead_created_at: ago(3), group_source: 'Clone' }),                                      // clone: no
    row({ lead_id: 'S1', both_intents_call_7d: ago(70), last_visit_intent: 'No' }),                                                           // 3a: any call, not only the newest
    row({ lead_id: 'S2', last_visit_intent: 'Yes', last_opp_intent: 'No' }),                                                                  // one intent only: no
    row(Object.assign({ lead_id: 'S3', lead_created_at: ago(100), current_stage_at: ago(90) }, QUIET)),                                        // silent Suspect: in no check since 2026-12-24
    row({ lead_id: 'S4', lead_created_at: ago(100), current_stage_at: ago(90), last_connect_time: ago(60) }),                                  // follow-up ahead: no
    row(Object.assign({ lead_id: 'S5', lead_created_at: ago(100), current_stage_at: ago(90) }, QUIET, { lead_assigned_at: ago(55) })),         // new RM never started: no
    opp(Object.assign({ lead_id: 'O1' }, QUIET)),                                                                                             // no visit intent: no
    opp(Object.assign({ lead_id: 'O2', visit_intent_call_7d: ago(50), internal_status_comments: 'Test RM: [Call Connected] site visit done with family - 2026-12-20 12:00' }, QUIET)), // 4n done
    opp({ lead_id: 'O3', visit_intent_call_7d: ago(50), internal_status_comments: 'Test RM: [Call Connected] VC scheduled for tomorrow 11 am - 2026-12-19 12:00' }), // 4n fixed, day passed
    row({ lead_id: 'O4', current_stage: 'Opportunity', current_stage_at: ago(100), visit_intent_call_7d: ago(50) }),                           // 4 days: no
    opp({ lead_id: 'O5', call_transcripts: '2026-12-20 11:00 Phone Test RM: ok so the site visit is scheduled for sunday' }),                  // calls no longer read: no
    opp(Object.assign({ lead_id: 'O6', visit_intent_call_7d: ago(70) }, QUIET)),                                                               // 4a, overdue too
    opp({ lead_id: 'O7', visit_intent_call_7d: ago(50) }),                                                                                    // 4a intent
    row({ lead_id: 'O11', current_stage: 'Opportunity', current_stage_at: ago(100), internal_status_comments: 'Test RM: [Call Connected] site visit done with family - 2026-12-20 12:00' }), // 4 days: 4n, MySQL does not count it
    opp(Object.assign({ lead_id: 'P1', internal_status_comments: 'Test RM: [Call Connected] wants 2 bhk near office, share details - 2026-12-19 12:00' }, OVER)), // positive: no
    opp(Object.assign({ lead_id: 'W1', other_lead_visit_done_at: ago(240), visit_intent_call_7d: ago(50) }, QUIET)),                           // visit on another lead: 6, not 4a
    opp(Object.assign({ lead_id: 'W2', other_lead_visit_done_at: ago(400), visit_intent_call_7d: ago(50) }, QUIET)),                           // ... over 14 days ago: 6b
    opp({ lead_id: 'V7', last_visit_status: 'Visit Done', last_visit_date: ago(80), last_connect_time: ago(60) }),                            // follow-up ahead: no
    opp(Object.assign({ lead_id: 'V8', last_visit_status: 'Revisit Done', last_visit_date: ago(80) }, QUIET)),                                 // revisit done: no
    opp({ lead_id: 'V9', last_visit_status: 'Revisit Arranged', last_visit_date: ago(-48), other_lead_visit_done_at: ago(80) }),              // arranged: no
    opp(Object.assign({ lead_id: 'V10', last_visit_status: 'Visit Done', last_visit_date: ago(80), last_log_updated_at: ago(5) }, OVER)),      // overdue, updated 5 h ago: no
    opp({ lead_id: 'P2' }),                                                                                                                   // follow-up ahead: no
    opp(Object.assign({ lead_id: 'V1', last_visit_status: 'Visit Arranged', last_visit_date: ago(80) }, QUIET)),                               // 4b re-arrange
    opp({ lead_id: 'V2', last_visit_status: 'Visit Arranged', last_visit_date: ago(1) }),                                                     // today: no
    opp({ lead_id: 'V3', last_visit_status: 'Visit Arranged', last_visit_date: ago(80), last_connect_time: ago(100), last_log_updated_at: ago(5), last_comment: 'Ringing', next_followup_at: ago(2) }), // edited 5 h ago: no
    opp({ lead_id: 'V4', last_visit_status: 'Visit Arranged', last_visit_date: ago(80), last_log_updated_at: ago(5), last_comment: 'coming on Friday for site visit' }), // 4b new day
    opp({ lead_id: 'V5', last_visit_status: 'Visit Arranged', last_visit_date: ago(80), last_log_updated_at: ago(5), last_comment: 'plan dropped, already bought elsewhere' }), // 4b close
    opp({ lead_id: 'V6', last_visit_status: 'Visit Done', last_visit_date: ago(80), next_followup_at: ago(20), last_connect_time: ago(60) }), // 6, follow-up overdue
    opp(Object.assign({ lead_id: 'V11', last_visit_status: 'HPOP Done', last_visit_date: ago(900) }, QUIET)),                                 // 6b
    opp(Object.assign({ lead_id: 'V12', last_visit_status: 'Revisit Done', last_visit_date: ago(900) }, QUIET)),                              // revisit done: no
    opp({ lead_id: 'V13', last_visit_status: 'Visit Done', last_visit_date: ago(900), last_connect_time: ago(60) }),                          // follow-up ahead: no
    row({ lead_id: 'C1', current_stage: 'Closed', lead_created_at: ago(5) }),                                                                 // closed: no
    row({ lead_id: 'D1', current_stage: 'Not Updated', is_digital: 'No', lead_created_at: ago(5) }),                                           // not digital: no
    row({ lead_id: 'N1', current_stage: 'Not Updated', lead_created_at: ago(3), is_primary_row: 'No', RM: 'Other RM' }),                       // second row of N1: no
  ];

  const banner = HEAD.map(function () { return ''; });
  const ss = TestMockSpreadsheet_({
    'leads': TestMockSheet_('leads', [banner, HEAD].concat(rows)),
    'leads_check_counts': TestMockSheet_('leads_check_counts', [['check', 'leads', 'counted_at'],
      ['1a', 1, '2026-12-22 14:50'], ['1b', 1, '2026-12-22 14:50'], ['2', 3, '2026-12-22 14:50'], ['3a', 1, '2026-12-22 14:50'],
      ['4a', 4, '2026-12-22 14:50'], ['4b', 1, '2026-12-22 14:50']]),
  });
  TestEnv_setUp_('Tests_WastedLeads', ss);
  try {
    const h = wastedHeaderIndexGs_(HEAD);
    const found = wastedLeadsFindGs_(rows, h, now);
    const ids = function (check) { return found.items.filter(function (i) { return i.check === check; }).map(function (i) { return i.id; }).join(','); };
    const groups = function (check) { return found.items.filter(function (i) { return i.check === check; }).map(function (i) { return i.id + ' ' + i.group; }).join(','); };
    TestAssertEqual_(ids('1a'), 'U1', 'wastedLeadsFindGs_: 1a = nobody was ever given the lead; one an RM closed is in no check');
    TestAssertEqual_(ids('1b'), 'pool 77', 'wastedLeadsFindGs_: 1b leaves out a form the same person repeated within 2 minutes');
    TestAssertEqual_(found.pool.map(function (f) { return f.poolId + ':' + f.repeat; }).join(','), '77:false,78:true', 'wastedLeadsFindGs_: the pool keeps every form, repeats marked');
    TestAssertContains_(found.items.filter(function (i) { return i.check === '1b'; })[0].detail, 'missed: this form was not processed', 'wastedLeadsFindGs_: 1b says why the form is probably stuck');
    TestAssertEqual_(ids('2'), 'U1,N1', 'wastedLeadsFindGs_: 2 = Not Updated over 30 min, never called by anyone, no clones');
    TestAssertEqual_(ids('3a'), 'S1', 'wastedLeadsFindGs_: 3a = both intents on ANY call of the last 7 days');
    TestAssertEqual_(ids('4a'), 'O6,O7', 'wastedLeadsFindGs_: 4a = over 7 days in Opportunity, visit intent on a call, no visit here or on another lead');
    TestAssertContains_(found.items.filter(function (i) { return i.id === 'O2'; })[0].detail, 'Visit noted as done - log the visit status', 'wastedLeadsFindGs_: 4n asks to log the visit');
    TestAssertEqual_(ids('4n'), 'O2,O3,O11', 'wastedLeadsFindGs_: 4n = a note says done, or fixed for a day that has passed; over 3 days in Opportunity');
    TestAssertEqual_(ids('6'), 'W1,V6', 'wastedLeadsFindGs_: 6 = visit in the last 14 days, here or on another lead, follow-up overdue and 48 h silent');
    TestAssertContains_(found.items.filter(function (i) { return i.id === 'W1'; })[0].detail, 'Visited on another lead on ', 'wastedLeadsFindGs_: 6 says the visit was on another lead');
    TestAssertEqual_(ids('6b'), 'W2,V11', 'wastedLeadsFindGs_: 6b = the same with a visit over 14 days ago, here or on another lead');
    TestAssert_(!found.items.some(function (i) { return ['S3', 'O1', 'P1', 'V12', 'V13'].indexOf(i.id) !== -1; }), 'wastedLeadsFindGs_: silent Suspects, other silent Opportunities, older visits with a revisit done or a follow-up ahead are not listed');
    TestAssertEqual_(groups('4b'), 'V1 rearrange,V4 newDay,V5 close', 'wastedLeadsFindGs_: 4b = re-arrange / new day / close; an entry EDITED 5 h ago is not silent');
    TestAssertContains_(found.items.filter(function (i) { return i.id === 'V1'; })[0].detail, 'Re-arrange needed', 'wastedLeadsFindGs_: 4b tells the RM to re-arrange');
    TestAssertEqual_([wastedCompareCountGs_(found.items, '4a'), wastedCompareCountGs_(found.items, '4b')], [4, 1], 'wastedCompareCountGs_: only what MySQL can work out (4a: O6, O7 and the 4n leads O2, O3; 4b: V1)');
    {
      // 2026-12-30 (owner: only the current RM): the RM and TL columns name who the CRM has the lead assigned to; checks and counts do not move.
      const H2 = HEAD.concat(['crm_assigned_rm']), h2 = wastedHeaderIndexGs_(H2), at = function (k) { return h2[k]; };
      const base = rows.filter(function (r) { return r[at('lead_id')] === 'S1'; })[0];
      const mk = function (o, crm) { const r = base.concat([crm]); Object.keys(o).forEach(function (k) { r[at(k)] = o[k]; }); return r; };
      const who = function (rs) { return wastedLeadsFindGs_(rs, h2, now).items.map(function (i) { return i.id + ':' + i.rm + ':' + i.tl; }).join(); };
      const lead = { rm: 'RM A', tl: 'TL A' }, second = { rm: 'RM B', tl: 'TL B', is_primary_row: 'No' };
      TestAssertEqual_(who([mk(lead, 'RM B'), mk(second, 'RM B')]), 'S1:RM B:TL B', 'current RM: the lead is shown with the RM it is assigned to and that RM\'s TL');
      TestAssertEqual_(who([mk(lead, 'RM C')]), 'S1:RM C:', 'current RM: an RM with no other lead in the import - no TL rather than a wrong one');
      TestAssertEqual_(who([mk(lead, '')]) + '|' + who([mk(lead, 'rm  a .')]), 'S1:RM A:TL A|S1:RM A:TL A', 'current RM: nobody assigned, or the same person written differently - as it was');
      TestAssertEqual_(who([mk(lead, 'RM B'), mk(Object.assign({ lead_closing_reason: 'Budget' }, second), 'RM B')]), 'S1:RM A:TL A', 'current RM: closed by the assigned RM - the RM who has it open');
    }
    const u1 = found.items.filter(function (i) { return i.check === '2' && i.id === 'U1'; })[0];
    const n1 = found.items.filter(function (i) { return i.check === '2' && i.id === 'N1'; })[0];
    TestAssertEqual_(u1.accountable, 'CH of Thane', 'wastedLeadsFindGs_: an unowned lead is the region CH\'s (owner, 2026-12-22)');
    TestAssertEqual_(found.items.filter(function (i) { return i.check === '1a'; })[0].accountable, 'CH of Thane', 'wastedLeadsFindGs_: 1a names the region CH');
    TestAssertEqual_(found.items.filter(function (i) { return i.check === '1b'; })[0].accountable, 'Fallback owner (Snehil)', 'wastedLeadsFindGs_: a pool lead with no region goes to the fallback owner');
    TestAssertEqual_(n1.accountable, 'RM (TL for the time before assignment)', 'wastedLeadsFindGs_: an owned lead stays the RM\'s');
    TestAssertContains_(n1.detail, 'Before assignment 2.0 h; with RM 1.0 h', 'wastedLeadsFindGs_: check 2 splits the wait into TL and RM time');
    const order6 = wastedLeadsTabRowsGs_(found, null, now).filter(function (x) { return x[0] === '6' && /^[VW]/.test(x[2]); }).map(function (x) { return x[2]; }).join();
    TestAssertEqual_(order6, 'V6,W1', 'wastedLeadsTabRowsGs_: check 6 lists the most recent visit first');

    // ---- at most 200 leads ----
    const it = function (check, id, wait) { return { check: check, id: id, waitHours: wait }; };
    const many = [it('4a', 'a', 10), it('4a', 'b', 99), it('1b', 'pool 1', 1), it('2', 'c', 1), it('6', 'd', 50), it('6', 'e', 5), it('4b', 'e', 7)];
    const shown = function (max) { return wastedCapGs_(many, max).items.map(function (i) { return i.check + i.id; }).join(' '); };
    TestAssertEqual_(shown(200), '4aa 4ab 1bpool 1 2c 6d 6e 4be', 'wastedCapGs_: under the limit nothing is cut');
    TestAssertEqual_(shown(4), '4ab 1bpool 1 2c 6d 6e 4be', 'wastedCapGs_: 4a goes first, the longest waiting stays; a lead in two checks counts once, forms do not count');
    TestAssertEqual_(shown(1), '1bpool 1 6e 4be', 'wastedCapGs_: the newest visit is kept last');
    const older = many.concat([it('6b', 'f', 900), it('6b', 'g', 400)]);
    TestAssertEqual_(wastedCapGs_(older, 6).items.filter(function (i) { return i.check === '6b'; }).map(function (i) { return i.id; }), ['g'], 'wastedCapGs_: older visits only fill free places, the newest of them first');
    TestAssertEqual_(wastedCapGs_(older, 5).left, { '6b': 2 }, 'wastedCapGs_: older visits are cut before any other check');
    TestAssertEqual_(wastedLeftTextGs_(wastedCapGs_(many, 2).left), '3 more leads are not listed, limit 200 (2: 1, 4a: 2)', 'wastedLeftTextGs_: says how many are left out');
    TestAssertEqual_(WASTED_PRIORITY_GS_.concat(['1b']).sort().join(), WASTED_CHECKS_GS_.map(function (c) { return c.key; }).sort().join(), 'every check has a place in the priority list');
    const crowd = buildWastedLeads_(TestMockSpreadsheet_({ 'leads': TestMockSheet_('leads', [HEAD.map(function () { return ''; }), HEAD].concat(
      Array.from({ length: 230 }, function (x, k) { return opp({ lead_id: 'X' + k, visit_intent_call_7d: ago(50) }); }))) }), now);
    TestAssertEqual_([crowd.found.items.length, crowd.found.all.length, crowd.found.left['4a']], [200, 230, 30], 'buildWastedLeads_: lists 200 leads at most');
    TestAssertContains_(wastedLeadsEmailGs_(crowd.found, now, 10, '').html, '30 more leads are not listed', 'wastedLeadsEmailGs_: says how many are left out');

    // ---- reading notes (wording taken from the kinds of note seen on 2026-12-23, no real note) ----
    const wrote = new Date('2026-12-16T12:00:00+05:30'); // a Wednesday
    const day = function (d) { return d ? istDayKeyGs_(d) : ''; };
    [['Site visit done at the project', true], ['cross call done by ravi, will try to visit this weekend', false], ['trying to get visit done', false],
      ['client connected and he has done visit same day', true], ['call done, planning to visit', false]].forEach(function (c) {
      TestAssertEqual_(wastedVisitDoneGs_(c[0]), c[1], 'wastedVisitDoneGs_: "' + c[0] + '"');
    });
    [['Vc arrange for sunday', '2026-12-20'], ['site visit scheduled by tomorrow 11 am', '2026-12-17'], ['confirmed he will visit on 19th', '2026-12-19'],
      ['4 pm vc is scheduled', '2026-12-16'], ['planned saturday or sunday for visit', '2026-12-20'], ['call back tomorrow for confirmation on visit', ''],
      ['will confirm the visit on friday', ''], ['asked to schedule a visit on sunday', ''], ['not interested in visit', '']].forEach(function (c) {
      TestAssertEqual_(day(wastedVisitFixedDayGs_(c[0], wrote)), c[1], 'wastedVisitFixedDayGs_: "' + c[0] + '"');
    });
    [['next week', '2026-12-27'], ['day after tomorrow', '2026-12-18'], ['5th jan', '2027-01-05'], ['on 10th', '2027-01-10'], ['thursday', '2026-12-17'], ['call later', '']].forEach(function (c) {
      TestAssertEqual_(day(wastedDayInTextGs_(c[0], wrote)), c[1], 'wastedDayInTextGs_: "' + c[0] + '"');
    });
    [['plan is dropped', true], ['not looking in this city', true], ['already bought a flat', true], ['busy, call later', false], ['looking for 2 bhk', false]].forEach(function (c) {
      TestAssertEqual_(wastedSaysNoGs_(c[0]), c[1], 'wastedSaysNoGs_: "' + c[0] + '"');
    });
    TestAssertEqual_(day(wastedNewVisitDayGs_("can't come today", wrote, ago(300))), '', 'wastedNewVisitDayGs_: "can\'t come" agrees no new day');

    // ---- buildWastedLeads_: tab, MySQL comparison, history ----
    const r = buildWastedLeads_(ss, now);
    const tab = ss.getSheetByName('Stale_Leads');
    TestAssert_(!!tab, 'buildWastedLeads_: creates the Stale_Leads tab');
    const text = tab._data.map(function (x) { return x.join('\t'); }).join('\n');
    TestAssert_(text.indexOf('Customer Name Must Not Show') === -1, 'buildWastedLeads_: never writes the customer name (client column)');
    TestAssert_(text.indexOf('site visit done with family') === -1 && text.indexOf('plan is dropped') === -1, 'buildWastedLeads_: never copies comment text');
    TestAssertContains_(text, 'Region\t1a\t1b', 'buildWastedLeads_: has the region x check table');
    TestAssertEqual_(r.mismatches.length, 1, 'buildWastedLeads_: only the one check whose counts differ is logged (2: sheet 2, MySQL 3)');
    const hist = ss.getSheetByName('Stale_Leads_History');
    TestAssertEqual_(hist._data[0], WASTED_LEADS_HISTORY_COLUMNS_GS_, 'buildWastedLeads_: history tab gets its header');
    TestAssertEqual_([hist._data[1][1], hist._data[1][3], hist._data[1][4], hist._data[1][5]], ['2', 2, 3, -1], 'buildWastedLeads_: history row holds check, both counts and the difference');
    TestAssertContains_(hist._data[1][7], '10 min', 'buildWastedLeads_: history notes how long before the run MySQL counted');
    const later = buildWastedLeads_(ss, new Date(now.getTime() + 30 * 60000));
    TestAssertEqual_([hist.getLastRow(), later.mismatches.length], [2, 0], 'noon check: one MySQL count is compared once, not again every 30 minutes');
    TestAssertContains_(ss.getSheetByName('Stale_Leads')._data[1][0], 'MySQL counted 2026-12-22 14:50', 'noon check: the tab keeps showing the result and its time');
    const noonMail = wastedLeadsEmailGs_(later.found, now, 17, '');
    TestAssert_(noonMail.html.indexOf('Noon check') === -1, 'noon check: a difference of 1 is no alarm, the email does not mention it');
    TestAssert_(wastedLeadsEmailGs_(later.found, now, 10, '').html.indexOf('Noon check') === -1, 'noon check: not in the 10:00 email');
    const off = wastedNoonSectionGs_({ countedAt: now.toISOString(), comparedAt: now.toISOString(), sheet: { '2': 10, '4a': 95 }, counts: { '2': 20, '4a': 100 } }, now);
    TestAssertContains_(off.heading, 'look at 2', 'noon check: only a difference over 10% is pointed out');
    const offMail = wastedLeadsEmailGs_(Object.assign({}, later.found, { noon: { countedAt: now.toISOString(), comparedAt: now.toISOString(), sheet: { '2': 10 }, counts: { '2': 20 } } }), now, 13, '');
    TestAssertContains_(offMail.html, 'Noon check against MySQL - look at 2', 'noon check: the email names a check that differs by more than 10%');
    const tomorrow = new Date(now.getTime() + 864e5);
    TestAssertEqual_(wastedNoonSectionGs_(later.found.noon, tomorrow), null, 'noon check: yesterday\'s result is not shown as today\'s');
    TestAssertContains_(wastedLeadsEmailGs_(later.found, tomorrow, 13, '').html, 'noon check did not run today', 'noon check: the email says when it did not run');
    PropertiesService.getScriptProperties().deleteProperty(WASTED_NOON_PROPERTY_GS_);
    TestAssertEqual_(wastedNoonCheckGs_(found.items, readWastedMysqlCountsGs_(ss), new Date(now.getTime() + 5 * 36e5)).fresh, false, 'noon check: a count over 90 minutes old is not compared');

    // ---- call quality by caller ----
    const calls = function (n, name, q, area) { const o = []; for (let i = 0; i < n; i++) o.push([name, q, area]); return o; };
    const QH = ['lead_id', 'RM', 'TL', 'region', 'scored_calls_7d'];
    const quality = callQualityByCallerGs_(QH, [
      ['1', 'Good RM', 'TL A', 'Thane', JSON.stringify(calls(5, 'Weak  Caller', 2.1, 'cta_next_step').concat(calls(4, 'Good RM', 3, 'tone')))],
      ['1', 'Weak Caller', 'TL B', 'Thane', JSON.stringify(calls(5, 'Weak  Caller', 2.1, 'cta_next_step').concat(calls(4, 'Good RM', 3, 'tone')))],
      ['2', 'Good RM', 'TL A', 'Pune', JSON.stringify(calls(2, 'Good RM', 3, 'tone').concat(calls(2, 'Uneven', 1.5, 'tone'), calls(4, 'Uneven', 3.5, 'clarity'), calls(2, 'Few', 1, 'tone')))],
      ['3', 'Good RM', 'TL A', 'Pune', 'not json'], ['4', 'Good RM', 'TL A', 'Pune', ''],
    ]);
    TestAssertEqual_(quality.callers.map(function (p) { return [p.name, p.tl, p.calls, p.avg, p.low, p.weakest, p.poor].join('/'); }).join(' '),
      'Weak Caller/TL B/5/2.1/0/Next step/true Uneven//6/2.83/2/Clarity/true Good RM/TL A/6/3/0/Tone/false',
      'callQualityByCallerGs_: a call counts for its caller, once per lead; poor = low average or a third of the calls below 2');
    TestAssertEqual_([quality.few, quality.calls], [1, 19], 'callQualityByCallerGs_: too few calls = counted, not listed');
    TestAssertEqual_(callQualityByCallerGs_(['lead_id'], [['1']]), null, 'callQualityByCallerGs_: an older import has no caller scores');
    const qMail = wastedLeadsEmailGs_(Object.assign({}, found, { quality: quality }), now, 10, '');
    TestAssert_(!/Call quality|coaching/.test(qMail.html), 'call quality: in the tab, not in the Stale Leads email (owner, 2026-12-24)');
    TestAssertContains_(wastedLeadsTabRowsGs_(Object.assign({}, found, { quality: quality }), null, now).map(function (x) { return x.join('|'); }).join('\n'), 'Good RM|TL A|Thane|6|3|0|Tone|', 'call quality: the tab lists everyone');
    const mon = leadMonitorDataGs_({ headers: QH.concat('row_scope'), dataRows: [['1', 'Good RM', 'TL B', 'Thane', JSON.stringify(calls(6, 'Weak Caller', 1.5, 'tone')), '7 days']], pipelineRows: [] }, now);
    TestAssertContains_(leadMonitorRenderGs_(mon, String).plain.join('\n'), 'Weak Caller | avg 1.5 | 6 calls | 6 below 2 | weakest: Tone | NEEDS COACHING', 'call quality: the 18:30 summary scores the caller, not the RM of the lead');

    const noSql = TestMockSpreadsheet_({ 'leads': TestMockSheet_('leads', [banner, HEAD].concat(rows)) });
    const r2 = buildWastedLeads_(noSql, now);
    TestAssertEqual_(r2.mismatches.length, 0, 'buildWastedLeads_: without the MySQL tab nothing is compared or logged');
    TestAssertContains_(noSql.getSheetByName('Stale_Leads')._data.map(function (x) { return x.join('\t'); }).join('\n'), 'compared daily at 12:00', 'buildWastedLeads_: without a MySQL tab, says the comparison runs daily at 12:00');

    // Rename (owner, 2026-12-22: "this should be Stale Leads"): an old Wasted_Leads tab is renamed in place, not duplicated.
    const oldTab = TestMockSheet_('Wasted_Leads', [['old']]);
    const renamed = TestMockSpreadsheet_({ 'leads': TestMockSheet_('leads', [banner, HEAD].concat(rows)), 'Wasted_Leads': oldTab });
    oldTab.setName = function (n) { delete renamed._sheets['Wasted_Leads']; renamed._sheets[n] = oldTab; oldTab._name = n; return oldTab; };
    buildWastedLeads_(renamed, now);
    TestAssert_(renamed.getSheetByName('Stale_Leads') === oldTab, 'buildWastedLeads_: renames the old Wasted_Leads tab to Stale_Leads (same tab, same link)');
    TestAssert_(!renamed.getSheetByName('Wasted_Leads'), 'buildWastedLeads_: no Wasted_Leads tab is left behind');
    TestAssertContains_(oldTab._data[0][0], 'Stale leads - built', 'buildWastedLeads_: the renamed tab is rebuilt');

    // ---- the owner email ----
    const at = function (hhmm, day) { return new Date('2026-12-' + (day || '22') + 'T' + hhmm + ':00+05:30'); };
    TestAssertEqual_([wastedEmailSlotGs_(at('09:59')), wastedEmailSlotGs_(at('10:05')), wastedEmailSlotGs_(at('12:59')), wastedEmailSlotGs_(at('13:40')),
      wastedEmailSlotGs_(at('17:00')), wastedEmailSlotGs_(at('21:59')), wastedEmailSlotGs_(at('22:00'))], [null, 10, 10, 13, 17, 17, null],
      'wastedEmailSlotGs_: 10 / 13 / 17 slots, each sendable until the next starts, none after 22:00');
    const mail = wastedLeadsEmailGs_(found, now, 13, 'https://sheet/x#gid=1');
    TestAssertContains_(mail.subject, '[Stale leads] 13:00', 'wastedLeadsEmailGs_: subject names the slot');
    TestAssert_(!/Top \d+ RMs/.test(mail.html + mail.text), 'wastedLeadsEmailGs_: no Top RMs table (owner, 2026-12-23)');
    TestAssertContains_(mail.html, 'Recommended Action', 'wastedLeadsEmailGs_: uses the shared All-Issues look');
    TestAssert_(mail.html.indexOf('By check') !== -1 && mail.html.indexOf('By region') !== -1, 'wastedLeadsEmailGs_: has the two tables');
    TestAssert_(!found.items.some(function (i) { return i.detail && mail.text.indexOf(i.detail) !== -1; }) && !/What is needed/.test(mail.html), 'wastedLeadsEmailGs_: lists no leads (owner, 2026-12-24)');
    TestAssertContains_(mail.html, 'Stale_Leads tab', 'wastedLeadsEmailGs_: links the full list');
    TestAssert_(mail.html.indexOf('Customer Name Must Not Show') === -1 && mail.text.indexOf('Customer Name Must Not Show') === -1, 'wastedLeadsEmailGs_: never includes the customer name');
    TestAssert_(mail.html.indexOf('site visit done with family') === -1, 'wastedLeadsEmailGs_: never copies comment text');

    PropertiesService = TestMockPropertiesService_();
    OPS_ALERT_EMAIL_ = 'ops@test'; CH_LEVEL_EMAIL_ = 'owner@test'; TEST_MODE_OVERRIDE_EMAIL_ = '';
    const before = TestGmailLog_.sent.length;
    TestAssertEqual_(wastedLeadsHourly_(noSql, at('09:30')).sent, null, 'wastedLeadsHourly_: before 10:00 nothing is sent (tab still rebuilt)');
    const first = wastedLeadsHourly_(noSql, at('10:20'));
    TestAssertContains_(first.sent || '', '10:00', 'wastedLeadsHourly_: the first run in the 10:00 slot sends');
    TestAssertEqual_(wastedLeadsHourly_(noSql, at('11:20')).sent, null, 'wastedLeadsHourly_: once per slot per day');
    TestAssertContains_(wastedLeadsHourly_(noSql, at('14:10')).sent || '', '13:00', 'wastedLeadsHourly_: the 13:00 slot sends separately');
    TestAssertContains_(wastedLeadsHourly_(noSql, at('10:20', '23')).sent || '', '10:00', 'wastedLeadsHourly_: a new day sends again');
    const sent = TestGmailLog_.sent.slice(before);
    TestAssertEqual_(sent.length, 3, 'wastedLeadsHourly_: three emails in all');
    TestAssert_(sent.every(function (e) { return e.to === 'owner@test'; }), 'wastedLeadsHourly_: every email goes ONLY to the owner, no region CH yet');

    // ---- leads import v10: the import in four tabs gives the same result as the single one ----
    const nowT = now;
    const T = function (name) { return HEAD.indexOf(name); };
    const callCols = ['last_call_summary', 'last_visit_intent', 'last_opp_intent', 'visit_intent_call_7d', 'both_intents_call_7d', 'call_transcripts'].filter(function (c) { return T(c) !== -1; });
    const poolCols = HEAD.filter(function (c) { return /^pool_/.test(c); });
    const isSide = function (r) { return ['Unassigned', 'Meta pool'].indexOf(r[T('row_scope')]) !== -1; };
    const coreHead = HEAD.filter(function (c) { return callCols.indexOf(c) === -1 && poolCols.indexOf(c) === -1; }).concat('refreshed_at');
    const pick = function (r, heads) { return heads.map(function (c) { return c === 'refreshed_at' ? refreshed(1) : r[T(c)]; }); };
    const callHead = ['lead_id'].concat(callCols.filter(function (c) { return c !== 'call_transcripts'; }));
    const sideHead = ['row_scope'].concat(HEAD.filter(function (c) { return c !== 'row_scope' && callCols.indexOf(c) === -1; }));
    const refreshed = function (hours) { return new Date(nowT.getTime() - hours * 36e5); };
    const tabOf = function (name, heads, list, hours) {
      return TestMockSheet_(name, [heads.concat('refreshed_at').map(function () { return ''; }), heads.concat('refreshed_at')]
        .concat(list.map(function (r) { return pick(r, heads).concat([refreshed(hours)]); })));
    };
    const world = function (callHours, without) {
      const core = rows.filter(function (r) { return !isSide(r); });
      const tabs = {
        'leads': TestMockSheet_('leads', [coreHead.map(function () { return ''; }), coreHead].concat(core.map(function (r) { return pick(r, coreHead); }))),
        'leads_calls': tabOf('leads_calls', callHead, core.filter(function (r) { return r[T('is_primary_row')] !== 'No'; }), callHours),
        'leads_transcripts': tabOf('leads_transcripts', ['lead_id', 'call_transcripts'], [], 1),
        'leads_unassigned': tabOf('leads_unassigned', sideHead, rows.filter(isSide), 1),
      };
      (without || []).forEach(function (n) { delete tabs[n]; });
      return TestMockSpreadsheet_(tabs);
    };
    const listOf = function (f) { return f.items.map(function (i) { return i.check + ' ' + i.id + ' ' + i.group + ' ' + i.detail; }).sort().join('\n'); };
    const split = buildWastedLeads_(world(1), nowT).found;
    TestAssertEqual_(listOf(split), listOf(wastedLeadsFindGs_(rows, wastedHeaderIndexGs_(HEAD), nowT)), 'v10: four tabs list exactly the leads the single import lists');
    TestAssertEqual_(split.pool.length, found.pool.length, 'v10: every Meta form is read from leads_unassigned');
    TestAssertEqual_(split.partsProblem, '', 'v10: no problem named when the parts these checks use are fresh');
    const late = buildWastedLeads_(world(9), nowT).found;
    TestAssertContains_(late.partsProblem, 'leads_calls: last refreshed', 'v10: a part not refreshed for over 3 h is named');
    TestAssertContains_(wastedLeadsEmailGs_(late, nowT, 17, '').html, 'Some checks may be incomplete', 'v10: the email says so');
    const gone = buildWastedLeads_(world(1, ['leads_calls']), nowT).found;
    TestAssert_(!gone.items.some(function (i) { return i.check === '4a' || i.check === '3a'; }), 'v10: without the calls tab no intent is claimed');
    TestAssert_(gone.items.some(function (i) { return i.check === '6'; }), 'v10: ... and the other checks still run');
    const status = leadsPartsStatusGs_(world(9, ['leads_unassigned']), nowT).map(function (x) { return x.level; }).join(',');
    TestAssertEqual_(status, 'OK,LATE,MISSING,MISSING', 'leadsPartsStatusGs_: late, empty and absent parts are told apart from good ones');
    TestAssertEqual_(leadsPartsStatusGs_(ss, nowT).map(function (x) { return x.level; }).join(','), 'NOT_NEEDED,NOT_NEEDED,NOT_NEEDED', 'leadsPartsStatusGs_: the old single import needs no other tab');

    // ---- every email waits until all four queries are updated (owner, 2026-12-23) ----
    const fresh = function (hours) { return new Date(Date.now() - hours * 36e5); };
    const imports = function (o) { // hours since each tab was refreshed; undefined = no such tab, null = empty tab
      const tabs = {};
      Object.keys(o).forEach(function (n) {
        const h = ['lead_id', 'refreshed_at', n === 'leads' ? 'comments_total' : n === 'leads_transcripts' ? 'transcripts_total' : 'x'];
        tabs[n] = TestMockSheet_(n, o[n] === null ? [['', '', ''], h] : [['', '', ''], h, [1, fresh(o[n]), 0]]);
      });
      return TestMockSpreadsheet_(tabs);
    };
    const all = function (o) { return imports(Object.assign({ leads: 0.5, leads_calls: 0.5, leads_transcripts: 0.5, leads_unassigned: 0.5 }, o)); };
    const mails = function (fn) { const k = TestGmailLog_.sent.length; fn(); return TestGmailLog_.sent.slice(k); };
    const active = function (s) { SpreadsheetApp.getActiveSpreadsheet = function () { return s; }; };
    const activeWas = SpreadsheetApp.getActiveSpreadsheet;
    const jobsWas = [sendOvernightMorningEmails_, sendRmDailyPilot];
    let bodyRuns = 0;
    try {
      sendOvernightMorningEmails_ = function () { bodyRuns++; };
      const today = new Date();
      TestAssertEqual_(leadsImportProblemGs_(all({}), today), '', 'wait: all four fresh = nothing to wait for');
      TestAssertContains_(leadsImportProblemGs_(all({ leads: 2 }), today), 'leads: last refreshed', 'wait: the main leads tab itself being late counts');
      TestAssertContains_(leadsImportProblemGs_(all({ leads: null }), today), 'leads: empty', 'wait: an empty leads tab counts once the import is split');
      TestAssertEqual_(leadsImportProblemGs_(noSql, today), '', 'wait: the old single import never waits');
      const alerts = mails(function () { leadsPartsAlertGs_(all({ leads_calls: 2 }), today); leadsPartsAlertGs_(all({ leads_calls: 2 }), today); });
      TestAssertEqual_(alerts.length, 1, 'wait: one urgent email while the same tab stays late');
      TestAssertContains_(alerts[0].subject, 'URGENT', 'wait: the alert says URGENT');
      TestAssertEqual_(alerts[0].to, 'ops@test', 'wait: the alert goes to ops only');
      TestAssertEqual_(mails(function () { leadsPartsAlertGs_(all({}), today); leadsPartsAlertGs_(all({ leads_calls: 2 }), today); }).length, 1, 'wait: late again after being fine = a new alert');

      active(all({ leads_transcripts: 5 }));
      const held = mails(function () { sendOvernightMorningEmails(); });
      TestAssertEqual_([bodyRuns, readEmailJobRunGs_('sendOvernightMorningEmails').status], [0, 'waiting'], 'wait: a late tab holds the 10:00 job and records it as waiting');
      TestAssert_(held.length === 1 && /URGENT.*10:00.*WAITING/.test(held[0].subject), 'wait: the urgent email names the email that waits');
      const day = istDayKeyGs_(today);
      const t = function (hm) { return new Date(day + 'T' + hm + ':00+05:30'); };
      const rec = function () { writeEmailJobRunGs_('sendOvernightMorningEmails', { day: day, startedAt: t('10:00').toISOString(), status: 'waiting' }); };
      const morning = function (hm) { return emailJobProblemsGs_(t(hm)).filter(function (p) { return p.job === 'sendOvernightMorningEmails'; }).map(function (p) { return p.kind; }).join(); };
      rec();
      TestAssertEqual_([morning('11:06'), morning('13:06')], ['', 'missed'], 'wait: waiting is no failure until the 12:45 limit, then it is reported as not sent');
      TestAssertEqual_(opsAuditJobStateGs_(readEmailJobRunGs_('sendOvernightMorningEmails'), day, t('11:15')), 'waiting', 'wait: the 11:15 audit does not audit a job that has sent nothing');
      const stamp = function (hm, hours) { // tabs refreshed `hours` before hm
        const o = {}; const shift = (Date.now() - t(hm).getTime()) / 36e5;
        ['leads', 'leads_calls', 'leads_transcripts', 'leads_unassigned'].forEach(function (n) { o[n] = shift + hours; });
        return imports(o);
      };
      active(stamp('11:06', 5));
      TestAssertEqual_(resumeWaitingEmailJobsGs_(t('11:06')).length, 0, 'wait: the watchdog starts nothing while a tab is late');
      sendOvernightMorningEmails = (function (was) { jobsWas.push(was); return function () { bodyRuns++; }; })(sendOvernightMorningEmails);
      active(stamp('11:06', 0.2));
      TestAssertEqual_([resumeWaitingEmailJobsGs_(t('11:06')).join(), bodyRuns], ['sendOvernightMorningEmails', 1], 'wait: once every tab is fresh the watchdog starts the waiting job');
      active(stamp('12:50', 0.2));
      TestAssertEqual_(resumeWaitingEmailJobsGs_(t('12:50')).length, 0, 'wait: never started after its late-send limit');

      active(all({ leads_calls: 5 }));
      const people = rmPilotPeopleGs_;
      rmPilotPeopleGs_ = function () { return ['X']; };
      try { sendRmDailyPilot('10'); } finally { rmPilotPeopleGs_ = people; }
      TestAssertEqual_(PropertiesService.getScriptProperties().getProperty(RM_PILOT_WAITING_PROP_), day + '|10', 'wait: the RM pilot remembers the slot that waits');
      TestAssertEqual_([rmPilotResumeWaitingGs_(t('13:06')), rmPilotResumeWaitingGs_(t('13:06'))], ['missed', null], 'wait: an RM pilot slot is given up once the next has begun');
      TestAssertEqual_(wastedLeadsHourly_(noSql, at('10:20', '24'), 'leads_calls: late').sent, null, 'wait: the stale-leads email waits too');
      TestAssertContains_(wastedLeadsHourly_(noSql, at('11:20', '24'), '').sent || '', '10:00', 'wait: ... and goes out for the same slot once the tabs are fine');
    } finally {
      SpreadsheetApp.getActiveSpreadsheet = activeWas;
      sendOvernightMorningEmails_ = jobsWas[0];
      sendRmDailyPilot = jobsWas[1];
      if (jobsWas[2]) sendOvernightMorningEmails = jobsWas[2];
    }

    // ---- everything read before a lead is judged (owner, 2026-12-31) ----
    {
      const long = new Array(45001).join('a');
      const checked = function (rows, heads) {
        const h = (heads || ['lead_id', 'internal_status_comments', 'refreshed_at', 'comments_total', 'call_transcripts', 'call_transcripts_2', 'transcripts_total', 'calls_transcribed']).slice();
        const c = leadsReadCheckGs_(h, rows);
        return { c: c, h: h, why: rows.map(function (r) { return r[h.length - 1]; }) };
      };
      const two = 'RM One: a - 2026-12-29 10:00 | RM One: b - 2026-12-30 10:00', good = function (id) { return [id, two, 'x', 2, 'T1 || T2', '', 2, 2]; };
      const many = function (bad) { const l = [bad]; for (let i = 2; i <= 40; i++) l.push(good(i)); return l; };
      const say = function (row) { return checked(many(row)).why[0]; };
      TestAssertEqual_([say(good(1)), say([1, two, 'x', 3, 'T1 || T2', '', 2, 2]), say([1, '', 'x', 1, 'T1 || T2', '', 2, 2]), say([1, two, 'x', 2, 'T1 || T2', '', 2, 3]), say([1, two, 'x', 2, '', '', 1, '']), say([1, '', 'x', 0, '', '', '', ''])],
        ['', 'comments 2 of 3', 'comments 0 of 1', 'call transcripts 2 of 3', 'call transcripts 0 of 1', ''], 'all read: a lead short of a comment or a transcript is named, one without any is fine');
      TestAssertEqual_([say([1, two, 'x', 2, 'T1 || T2', '', new Date(1900, 0, 1), '']), say([1, two, 'x', 2, 'T1 || T2', '', new Date(1900, 0, 2), ''])], ['', 'call transcripts 2 of 3'],
        'all read: a total that the Sheet shows as a date is still counted');
      const cut = [[1, two, 'x', 2, long + ' |', '| T2', 2, 2]], joinedTx = checked(cut);
      TestAssertEqual_([joinedTx.why[0], cut[0][4].length, cut[0][5]], ['', 45006, ''], 'all read: a text that goes on in the next column is one text again, also when the cut is inside a separator');
      TestAssertEqual_(checked(many([1, two, 'x', 3, '', '', 0, 0])).c, { total: 40, unread: [{ id: '1', why: 'comments 2 of 3' }], problem: '' }, 'all read: one lead of 40 short does not stop everything');
      TestAssertContains_(checked([[1, two, 'x', 3, '', '', 0, 0], good(2)]).c.problem, '1 of 2 leads are not fully read (for example 1: comments 2 of 3)', 'all read: more than 5% short stops everything');
      TestAssertContains_(checked([[1, 'x']], ['lead_id', 'refreshed_at']).c.problem, 'comments_total, transcripts_total', 'all read: an import without the counts stops everything');
      TestAssertEqual_(checked([[1, two]], ['lead_id', 'internal_status_comments']).c.problem, '', 'all read: the old single import is not checked');

      const tabs = function (short) { // 40 leads; `short`: how many have a comment the cell does not
        const rows = [['', '', '', '', '', ''], ['lead_id', 'RM', 'row_scope', 'internal_status_comments', 'refreshed_at', 'comments_total']];
        for (let i = 1; i <= 40; i++) rows.push([i, 'A', '7 days', two, new Date(), i <= short ? 3 : 2]);
        const part = function (n, h) { return TestMockSheet_(n, [['', '', ''], h, [1, new Date(), '']]); };
        return TestMockSpreadsheet_({ leads: TestMockSheet_('leads', rows), leads_calls: part('leads_calls', ['lead_id', 'refreshed_at', 'last_call_summary']),
          leads_transcripts: part('leads_transcripts', ['lead_id', 'refreshed_at', 'transcripts_total']), leads_unassigned: part('leads_unassigned', ['lead_id', 'refreshed_at', 'pool_id']) });
      };
      const was = SpreadsheetApp.getActiveSpreadsheet, sent = function (fn) { const k = TestGmailLog_.sent.length; fn(); return TestGmailLog_.sent.slice(k); };
      try {
        let read = null;
        const daily = sent(function () { read = readEmailLeadsGs_(tabs(1)); readEmailLeadsGs_(tabs(1)); });
        TestAssertEqual_([read.dataRows.length, leadNotReadGs_(1), leadNotReadGs_(2), daily.length], [39, true, false, 1], 'all read: the emails leave the lead out and one email a day says so');
        TestAssertEqual_([daily[0].to, /1: comments 2 of 3/.test(JSON.stringify(daily[0]))], ['ops@test', true], 'all read: the daily email names the lead and what is missing');
        TestAssertEqual_([readEmailLeadsGs_(tabs(0)).dataRows.length, leadNotReadGs_(1)], [40, false], 'all read: it is back once everything was read');
        const go = function (n, held) { SpreadsheetApp.getActiveSpreadsheet = function () { return tabs(n); }; return emailJobMustWaitGs_(held); };
        let waits = null;
        const first = sent(function () { waits = [go(0, ''), go(1, ''), go(10, '')]; });
        TestAssertEqual_([waits, first.length, (first[0] || {}).to], [[false, false, true], 1, 'ops@test'], 'all read: an email job waits when too many leads are short, and an URGENT email goes out');
        TestAssertEqual_(sent(function () { go(10, ''); }).length, 0, 'all read: the same stop is not reported again the same day');
        const urgent = sent(function () { go(10, '13:00 follow-up emails'); });
        TestAssert_(urgent.length === 1 && /URGENT.*not fully read.*13:00.*WAITING/.test(urgent[0].subject), 'all read: the urgent email names the email that waits');
        let error = '';
        try { readEmailLeadsGs_(tabs(10)); } catch (e) { error = e.message; }
        TestAssertContains_(error, 'not fully read', 'all read: an email started by hand stops too');
      } finally { SpreadsheetApp.getActiveSpreadsheet = was; LEADS_UNREAD_NOW_ = {}; }
    }

    // the shared reader of every email, and the snapshot's
    const mini = TestMockSpreadsheet_({
      'leads': TestMockSheet_('leads', [['', '', ''], ['lead_id', 'RM', 'row_scope'], [11, 'A', '7 days'], ['12', 'B', '7 days'], [13, 'C', 'Pipeline'], [11, 'D', '7 days']]),
      'leads_calls': TestMockSheet_('leads_calls', [['', '', '', '', ''], ['lead_id', 'last_visit_intent', 'RM', 'refreshed_at', 'last_call_summary'], ['11', 'Yes', 'wrong', new Date(), 's11'], [13, 'No', 'wrong', new Date(), 's13']]),
      'leads_transcripts': TestMockSheet_('leads_transcripts', [['', '', ''], ['lead_id', 'call_transcripts', 'refreshed_at'], [12, 't12', new Date()]]),
    });
    const read = readLeadsTab_(mini);
    const col = function (row, k) { return getVal_(row, read.colIndex, k); };
    TestAssertEqual_(read.dataRows.map(function (r) { return [col(r, 'lead_id'), col(r, 'RM'), col(r, 'last_visit_intent'), col(r, 'last_call_summary'), col(r, 'call_transcripts')].join('/'); }).join(' '),
      '11/A/Yes/s11/ 12/B///t12 11/D/Yes/s11/', 'readLeadsTab_: calls and transcripts join by lead id (number or text), a column of the leads tab wins');
    TestAssertEqual_(col(read.pipelineRows[0], 'last_visit_intent'), 'No', 'readLeadsTab_: Pipeline rows get their call columns too');
    TestAssert_(read.headers.indexOf('call_transcripts') !== -1, 'readLeadsTab_: the RM pilot finds call_transcripts in the headers');
    const snap = readSnapshotLeadRowsGs_(mini, 'test');
    TestAssertEqual_(getVal_(snap.dataRows[0], snap.colIndex, 'last_visit_intent'), 'Yes', 'readSnapshotLeadRowsGs_: the snapshot reads the calls tab');
    TestAssertEqual_(readLeadsPartGs_({ getSheetByName: function () { throw new Error('boom'); } }, 'leads_calls', [], nowT).level, 'MISSING', 'readLeadsPartGs_: a part that cannot be read never stops the caller');

    // ---- the Meta forms email ----
    const form = function (id, when, o) { return Object.assign({ poolId: id, createdAt: new Date(when + ':00+05:30'), region: 'Unassigned', project: '', campaign: 'Camp A', campaignId: '1', source: 'fb', status: 'Not processed', reason: '', repeat: false }, o); };
    const mAt = function (day, hhmm) { return new Date('2026-12-' + day + 'T' + hhmm + ':00+05:30'); };
    const forms = [form('1', '2026-12-25T08:59'), form('2', '2026-12-25T09:00'), form('3', '2026-12-26T08:59', { reason: 'wa form' }), form('4', '2026-12-26T09:00'), form('5', '2026-12-25T21:00', { repeat: true })];
    const cov = mAt(25, '09:00').toISOString();
    const win26 = metaFormsWindowGs_(mAt(26, '10:00'), cov);
    const mf = metaFormsEmailGs_(forms, mAt(26, '10:00'), win26);
    TestAssertEqual_(mf.forms, 2, 'metaFormsEmailGs_: 09:00 yesterday to 09:00 today, evening and night included, repeats left out');
    // Owner, 2026-12-24: forms with a lead for the same project are left out, missed forms stay; the email is a summary, the forms are in a CSV.
    const rules = [form('11', '2026-12-25T10:00', { reason: 'missed: this form was not processed, later forms of its campaign were' }), form('12', '2026-12-25T10:01', { sameProjectLead: '501' }),
      form('13', '2026-12-25T10:02', { otherProjectLead: '502', status: 'In auto-call queue', campaign: '=Camp "B"', campaignId: '120250097624070760' }),
      form('14', '2026-12-25T10:03', { repeat: true, sameProjectLead: '503' }), form('15', '2026-12-25T10:04', { sameProjectLead: '504', reason: 'missed: this form was not processed, later forms of its campaign were' })];
    const sp = metaFormsSplitGs_(rules, win26);
    TestAssertEqual_(['list', 'sameProject', 'repeats'].map(function (k) { return sp[k].map(function (f) { return f.poolId; }).join(); }), ['11,13', '12,15', '14'],
      'metaFormsSplitGs_: a lead for the same project is left out, a missed form and a lead for another project stay; each form counted once');
    const mr = metaFormsEmailGs_(rules.slice(1), mAt(26, '10:00'), win26);
    TestAssertEqual_(mr.csv, '\ufeff"Form id","Received","Region","Project","Campaign","Source","Status","Likely reason","Lead for another project"\r\n' +
      '"13","2026-12-25 10:02","Unassigned","","\'=Camp ""B"" (120250097624070760)","fb","In auto-call queue","","502"', 'metaFormsCsvGs_: quotes, formulas and the long campaign id are safe in Excel');
    TestAssert_(mr.html.indexOf('Camp') === -1 && mr.text.indexOf('Camp') === -1, 'metaFormsEmailGs_: the body is a summary, without the forms');
    TestAssertContains_(mr.text, 'Same person already has a lead for the same project | 2\nSame person sent another form within 2 minutes | 1', 'metaFormsEmailGs_: says how many were left out, and why');
    TestAssertEqual_(metaFormsEmailGs_(rules.slice(1, 2), mAt(26, '10:00'), win26), null, 'metaFormsEmailGs_: only left-out forms = no email');
    const poolForm = wastedPoolFormGs_(['9', '601', '602'], { pool_id: 0, pool_same_project_lead: 1, pool_other_project_lead: 2 });
    TestAssertEqual_([poolForm.sameProjectLead, poolForm.otherProjectLead], ['601', '602'], 'wastedPoolFormGs_: reads both lead columns of the import');
    TestAssertEqual_(wastedPoolFormGs_(['9', '', new Date('8201-10-31T00:00:00+05:30')], { pool_id: 0, pool_same_project_lead: 1, pool_other_project_lead: 2 }).otherProjectLead, '2301698',
      'wastedPoolFormGs_: a lead id that Sheets formats as a date comes back as the lead id');
    TestAssertEqual_(wastedPoolFormGs_(['9'], { pool_id: 0 }).sameProjectLead, '', 'wastedPoolFormGs_: an import without the columns leaves nothing out');
    TestAssertContains_(mf.html, 'Meta Forms Not Processed', 'metaFormsEmailGs_: has its title');
    TestAssertContains_(mf.html, 'wa form', 'metaFormsEmailGs_: shows the likely reason');
    const winKey = function (day, covered) { const w = metaFormsWindowGs_(mAt(day, '10:00'), covered); return [w.from, w.to].map(function (d) { return istFormatGs_(d, 'dd HH:mm'); }).join(' - '); };
    TestAssertEqual_(winKey(25, ''), '23 18:00 - 25 09:00', 'metaFormsWindowGs_: the first 10:00 email starts where the list sent by hand stopped');
    TestAssertEqual_(winKey(28, cov), '25 09:00 - 28 09:00', 'metaFormsWindowGs_: days without an email are carried over');
    TestAssertEqual_(winKey(25, cov), '24 09:00 - 25 09:00', 'metaFormsWindowGs_: a second look on the same day shows the last 24 hours');
    TestAssertEqual_([metaFormsWaitGs_(mAt(26, '08:45'), mAt(26, '10:00')), metaFormsWaitGs_(mAt(26, '09:20'), mAt(26, '10:00')), metaFormsWaitGs_(null, mAt(26, '10:00'))], [true, false, false], 'metaFormsWaitGs_: waits for the refresh after 09:00');
    TestAssertEqual_(metaFormsEmailGs_([forms[4]], mAt(26, '10:00'), win26), null, 'metaFormsEmailGs_: nothing left to process = no email');
    // Once a day, to Anirban only, after the first refresh past 09:00; no form is lost between two emails.
    const realResolve = resolvedEmailForNameGs_;
    const realAlert = notifyOpsAlertGs_;
    try {
      resolvedEmailForNameGs_ = function (name) { return name === META_FORMS_EMAIL_TO_NAME_GS_ ? 'meta.forms@example.com' : ''; };
      const alerts = [];
      notifyOpsAlertGs_ = function (title, lines) { alerts.push(title + ' ' + lines.join(' ')); };
      const fresh = mAt(25, '09:20');
      const n = TestGmailLog_.sent.length;
      TestAssertEqual_(metaFormsDaily_(forms, mAt(24, '18:40'), mAt(24, '18:20')), null, 'metaFormsDaily_: nothing on 24 Dec, the first 10:00 email is on 25 Dec');
      TestAssertEqual_(metaFormsDaily_(forms, mAt(25, '09:50'), fresh), null, 'metaFormsDaily_: not before 09:55');
      TestAssertEqual_(metaFormsDaily_(forms, mAt(25, '10:00'), mAt(25, '08:45')), null, 'metaFormsDaily_: waits for the refresh after 09:00');
      TestAssertEqual_(metaFormsDaily_(forms, mAt(25, '10:00'), fresh, 'leads_calls late'), null, 'metaFormsDaily_: waits while a tab is late');
      TestAssertEqual_([TestGmailLog_.sent.length, alerts.length], [n, 0], 'metaFormsDaily_: no mail left while it waits');
      TestAssertContains_(metaFormsDaily_(forms, mAt(25, '10:00'), fresh), '[Meta forms] 1 not processed', 'metaFormsDaily_: sends once the tab is fresh');
      TestAssertEqual_(metaFormsDaily_(forms, mAt(25, '10:30'), fresh), null, 'metaFormsDaily_: only once a day');
      TestAssertEqual_(metaFormsDaily_(forms, mAt(26, '13:00'), mAt(26, '08:45')), null, 'metaFormsDaily_: gives up at 13:00');
      TestAssertContains_(alerts.join(), 'Its forms will be in the next email', 'metaFormsDaily_: a missed day tells ops the forms are carried over');
      TestAssertContains_(metaFormsDaily_(forms, mAt(27, '10:00'), mAt(27, '09:20')), '[Meta forms] 3 not processed', 'metaFormsDaily_: the next email holds the forms of the missed day too');
      TestAssertEqual_(TestGmailLog_.sent.slice(n).map(function (m) { return m.to; }), ['meta.forms@example.com', 'meta.forms@example.com'], 'metaFormsDaily_: one mail a day, to the Meta forms owner only');
      TestAssertEqual_(TestGmailLog_.sent.slice(n).map(function (m) { return m.attachments.length; }), [1, 1], 'metaFormsDaily_: each mail carries the CSV');
    } finally {
      resolvedEmailForNameGs_ = realResolve;
      notifyOpsAlertGs_ = realAlert;
    }
  } finally {
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runWastedLeadsTestsNow() { runWastedLeadsTests_(); }
