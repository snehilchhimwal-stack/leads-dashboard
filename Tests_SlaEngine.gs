/**
 * Tests: SlaEngine.gs — the 5 SLA compliance rules + issue priority.
 * Run runSlaEngineTestsNow() from the function dropdown, or via
 * runAllTests() (Tests_RunAll.gs). See Tests_Mocks.gs for the harness.
 */

// Builds one full leads-tab row (matching TestFixture_leadsHeader_'s
// column order) from a sparse {key: value} object — every column not
// specified defaults to blank/false, so each test only has to state what
// actually matters to the rule it's checking.
function TestSla_buildRow_(overrides) {
  const header = TestFixture_leadsHeader_();
  const defaults = {
    lead_id: 'L-TEST', client_id: 'C-TEST', RM: 'Test RM One', TL: 'Test A1 One',
    project: 'Test Project', region: 'Test Region', client: 'Test Client',
    lead_assigned_at: '', group_source: 'google', source_bucket: 'Non-UTM', current_stage: 'Suspect',
    last_connect: '', last_connect_time: '', last_comment: '',
    internal_status_comments: '', stage_comments: '', closing_reason: '',
    lead_closing_reason: '', rm_is_active: true, call_attempts: 0, call_count: 0, duration: 0,
  };
  const merged = Object.assign({}, defaults, overrides || {});
  const row = header.map(function (key) { return merged[key]; });
  return { row: row, colIndex: buildColIndex_(header) };
}

function runSlaEngineTests_() {
  TestEnv_setUp_('Tests_SlaEngine', null);
  try {
    // Fixed, not `new Date()`, so every assertion below (comment-log
    // timestamps, created-today tests) is deterministic regardless of when
    // the suite actually runs: a mid-workday Monday afternoon.
    const now = new Date('2026-08-17T14:00:00+05:30');

    // ---- inactiveRmNewLead ----
    let f = TestSla_buildRow_({ lead_assigned_at: now, rm_is_active: false });
    let flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.inactiveRmNewLead === true, 'inactiveRmNewLead: fires for a lead created today under an inactive RM');

    f = TestSla_buildRow_({ lead_assigned_at: now, rm_is_active: true });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.inactiveRmNewLead === false, 'inactiveRmNewLead: does not fire when RM is active');

    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_daysAgo_(now, 3), rm_is_active: false });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.inactiveRmNewLead === false, 'inactiveRmNewLead: does not fire for a lead NOT created today, even if RM is inactive');

    // rm_is_active as a real checkbox `false` (not the string 'false')
    // must still register as inactive — the real production bug this
    // guards against (getVal_'s `false` coerced through `|| ''` used to
    // read as "unknown" instead of "inactive").
    f = TestSla_buildRow_({ lead_assigned_at: now, rm_is_active: false });
    TestAssert_(typeof f.row[f.colIndex.rm_is_active] === 'boolean', 'sanity: rm_is_active fixture really is a boolean, not a string');
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.inactiveRmNewLead === true, 'inactiveRmNewLead: a real boolean false checkbox value is correctly read as inactive');

    // ---- isNotUpdated ----
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 5), current_stage: 'Not Updated', last_connect_time: TestFixture_hoursAgo_(now, 1), last_connect: 'Connected' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === true, 'isNotUpdated: fires for canonical "not updated" stage once past the 3h grace period');

    // Still inside grace — the stage-text rule requires pastGrace.
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 1), current_stage: 'Not Updated', last_connect_time: TestFixture_hoursAgo_(now, 0.5), last_connect: 'Connected' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === false, 'isNotUpdated: the not-updated-stage-text branch does not fire while still inside the 3h grace period');

    // 2026-10-19 (user request): the old "never connected past the 10-business-minute window" branch is gone. Not Updated is
    // now ONLY: open, past the 3h grace, canonical stage 'not updated'.
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 1), current_stage: 'Suspect' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === false, 'isNotUpdated (2026-10-19): a never-connected "Suspect" lead 1h old is NOT Not Updated any more (never-connected branch removed)');
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 10), current_stage: 'Suspect' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === false, 'isNotUpdated (2026-10-19): a never-connected "Suspect" lead past grace is not Not Updated either - the stage text is the only test');
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 2.9), current_stage: 'Not Updated' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === false, 'isNotUpdated (2026-10-19): a never-connected "Not Updated" lead at 2.9h is still inside grace - not flagged');
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 3), current_stage: 'Not Updated' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === true, 'isNotUpdated (2026-10-19): a "Not Updated" lead at exactly 3h (grace is >= 3h) is flagged');
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 5), current_stage: 'Not Updated', closing_reason: 'Not interested' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === false, 'isNotUpdated (2026-10-19): a closed lead is never Not Updated, whatever its stage text');

    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 1), current_stage: 'Suspect', last_connect_time: TestFixture_hoursAgo_(now, 0.5), last_connect: 'Connected' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === false, 'isNotUpdated: does not fire once the lead has actually connected');

    // 2026-09-03 fix: isNotUpdated must NOT stop firing once a lead crosses
    // 48h old, as long as its stage text is still literally "Not Updated" —
    // real data showed leads over 48h old whose stage never changed were
    // silently dropping out of this check and only surfacing as
    // stageStuck48h, losing the "still sitting untouched" signal entirely.
    // Both flags are expected true at once now; ISSUE_PRIORITY_GS_ (not
    // tested here) is what picks isNotUpdated as the reported issue.
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 76), current_stage: 'Not Updated' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === true, 'isNotUpdated: still fires for canonical "not updated" stage text on a lead well past 48h old (no longer gated on isUnder48h)');
    TestAssert_(flags.stageStuck48h === true, 'isNotUpdated fix sanity: the same past-48h "Not Updated"-stage lead is ALSO stageStuck48h (both true at once is the intended new behavior)');

    // ---- followupOverdue ----
    f = TestSla_buildRow_({
      lead_assigned_at: TestFixture_hoursAgo_(now, 10), current_stage: 'Suspect',
      last_connect_time: TestFixture_hoursAgo_(now, 6), last_connect: 'Connected',
      internal_status_comments: 'Test RM One: Ringing - ' + TestSla_isoMinusHours_(now, 6),
    });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.followupOverdue === true, 'followupOverdue: fires when the last comment is stale beyond the 4h review window post-connect');

    f = TestSla_buildRow_({
      lead_assigned_at: TestFixture_hoursAgo_(now, 10), current_stage: 'Suspect',
      last_connect_time: TestFixture_hoursAgo_(now, 6), last_connect: 'Connected',
      internal_status_comments: 'Test RM One: Ringing - ' + TestSla_isoMinusHours_(now, 1),
    });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.followupOverdue === false, 'followupOverdue: does not fire when the most recent comment is recent');

    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 10), current_stage: 'Suspect' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.followupOverdue === false, 'followupOverdue: does not fire for a lead that has never connected at all');

    // 2026-10-19 (user request): "No follow up in last 4 hours" measures from the LATEST of the last comment and the last call.
    // The sheet has no last-call-attempt timestamp, so last_connect_time is the call time. Neither -> age since assignment.
    f = TestSla_buildRow_({
      lead_assigned_at: TestFixture_hoursAgo_(now, 10), current_stage: 'Suspect',
      last_connect_time: TestFixture_hoursAgo_(now, 1), last_connect: 'Connected',
      internal_status_comments: 'Test RM One: Ringing - ' + TestSla_isoMinusHours_(now, 6),
    });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.followupOverdue === false, 'followupOverdue (2026-10-19): a call 1h ago resets the clock even though the last comment is 6h old');
    f = TestSla_buildRow_({
      lead_assigned_at: TestFixture_hoursAgo_(now, 10), current_stage: 'Suspect',
      last_connect_time: TestFixture_hoursAgo_(now, 5), last_connect: 'Connected',
      internal_status_comments: 'Test RM One: Ringing - ' + TestSla_isoMinusHours_(now, 7),
    });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.followupOverdue === true, 'followupOverdue (2026-10-19): fires when BOTH the last call (5h) and the last comment (7h) are over 4h old');
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 10), current_stage: 'Suspect', last_connect_time: TestFixture_hoursAgo_(now, 3.5), last_connect: 'Connected' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.followupOverdue === false, 'followupOverdue (2026-10-19): no comment, call 3.5h ago -> within 4h, not flagged');
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 10), current_stage: 'Suspect', last_connect: 'Connected' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.followupOverdue === true, 'followupOverdue (2026-10-19): connected (text only), no comment and no call time -> falls back to age since assignment (10h) and fires');
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 50), current_stage: 'Suspect', last_connect_time: TestFixture_hoursAgo_(now, 6), last_connect: 'Connected' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.followupOverdue === false, 'followupOverdue (2026-10-19): the under-48h gate is kept - a 50h-old lead is never flagged here');

    // ---- underCalledToday (2026-11-02: cumulative per customer, 5 within 24h, 10 after) ----
    const uc = function (fields, base) { const x = TestSla_buildRow_(fields); return computeSlaFlags_(x.row, x.colIndex, now, base || {}).underCalledToday; };
    TestAssertEqual_([4, 5].map(function (n) { return uc({ lead_assigned_at: TestFixture_hoursAgo_(now, 5), call_attempts: n }); }).join(','), 'true,false', 'underCalledToday: under 24h old, 4 calls is behind, 5 is not');
    TestAssertEqual_([9, 10].map(function (n) { return uc({ lead_assigned_at: TestFixture_hoursAgo_(now, 30), call_attempts: n }); }).join(','), 'true,false', 'underCalledToday: past 24h, 9 calls is behind, 10 is not');
    TestAssertEqual_(uc({ lead_assigned_at: TestFixture_daysAgo_(now, 2), call_attempts: 12 }, { 'L-TEST': 11 }), false, 'underCalledToday: the old per-day baseline is no longer used (12 lifetime calls clear 10, though only 1 was today)');
    TestAssertEqual_(uc({ lead_assigned_at: TestFixture_hoursAgo_(now, 1), call_attempts: 0 }), false, 'underCalledToday: still inside the 3h grace');
    {
      // Customer totals: three RMs' leads of one customer pool their calls; a lead id copied under two RMs counts once.
      const mk = function (o) { return TestSla_buildRow_(Object.assign({ client_id: 'C-POOL', current_stage: 'Suspect' }, o)); };
      const r1 = mk({ lead_id: 'P1', RM: 'RM A', lead_assigned_at: TestFixture_hoursAgo_(now, 20), call_attempts: 2 });
      const r2 = mk({ lead_id: 'P2', RM: 'RM B', lead_assigned_at: TestFixture_hoursAgo_(now, 10), call_attempts: 2 });
      const r3 = mk({ lead_id: 'P3', RM: 'RM C', lead_assigned_at: TestFixture_hoursAgo_(now, 6), call_attempts: 1 });
      const r3copy = mk({ lead_id: 'P3', RM: 'RM C', lead_assigned_at: TestFixture_hoursAgo_(now, 6), call_attempts: 1 });
      const rows = [r1.row, r2.row, r3.row, r3copy.row];
      indexCustomerCallTotalsGs_(rows, r1.colIndex);
      TestAssertEqual_(SLA_CALL_GROUP_BY_ROW_.get(r2.row).total, 5, 'customer totals: 2 + 2 + 1 (P3 once, though it has two rows)');
      TestAssertEqual_(rows.map(function (r) { return computeSlaFlags_(r, r1.colIndex, now, {}).underCalledToday; }).join(','), 'false,false,false,false', 'underCalledToday: 5 pooled calls clear the 24h target for every RM of the customer');
      r1.row[r1.colIndex.lead_assigned_at] = TestFixture_hoursAgo_(now, 30); // the customer's FIRST assignment is now 30h ago -> target 10
      indexCustomerCallTotalsGs_(rows, r1.colIndex);
      TestAssertEqual_(computeSlaFlags_(r3.row, r1.colIndex, now, {}).underCalledToday, true, 'underCalledToday: the target follows the first assignment of the customer (30h ago -> 10), not the own assignment of this lead (6h)');
    }
    {
      // N-4 (audit 2026-11-04, user decision): only the customer's CURRENT leads pool - not closed ones, not older enquiries.
      const mk = function (o) { return TestSla_buildRow_(Object.assign({ client_id: 'C-N4', current_stage: 'Suspect' }, o)); };
      const fresh = mk({ lead_id: 'N4-NEW', RM: 'RM A', lead_assigned_at: TestFixture_hoursAgo_(now, 5), call_attempts: 0 });
      const closed = mk({ lead_id: 'N4-CLOSED', RM: 'RM B', lead_assigned_at: TestFixture_hoursAgo_(now, 10), call_attempts: 20, closing_reason: 'Not interested' });
      const old = mk({ lead_id: 'N4-OLD', RM: 'RM C', lead_assigned_at: TestFixture_daysAgo_(now, 30), call_attempts: 15 });
      const ci = fresh.colIndex;
      indexCustomerCallTotalsGs_([fresh.row, closed.row, old.row], ci);
      TestAssertEqual_(SLA_CALL_GROUP_BY_ROW_.get(fresh.row).total, 0, 'N-4: a closed lead and a 30-day-older enquiry of the same customer lend no calls to the new lead');
      TestAssertEqual_(computeSlaFlags_(fresh.row, ci, now, {}).underCalledToday, true, 'N-4: a returning customer\'s new lead with 0 calls is behind (it no longer inherits the old lifetime count)');
      TestAssertEqual_(SLA_CALL_GROUP_BY_ROW_.has(closed.row), false, 'N-4: a closed row is not pooled (no entry)');
      TestAssertEqual_(SLA_CALL_GROUP_BY_ROW_.has(old.row), false, 'N-4: an open lead assigned more than 48h before the newest one is not pooled; it falls back to its own counter');
      TestAssertEqual_(computeSlaFlags_(old.row, ci, now, {}).underCalledToday, false, 'N-4: the older open lead is judged on its own 15 calls (target 10)');
      const near = mk({ lead_id: 'N4-NEAR', RM: 'RM D', lead_assigned_at: TestFixture_hoursAgo_(now, 40), call_attempts: 3 });
      const undated = mk({ lead_id: 'N4-UNDATED', RM: 'RM E', lead_assigned_at: '', call_attempts: 1 });
      indexCustomerCallTotalsGs_([fresh.row, closed.row, old.row, near.row, undated.row], ci);
      TestAssertEqual_(SLA_CALL_GROUP_BY_ROW_.get(fresh.row).total, 4, 'N-4: an open lead within 48h of the newest pools (3), and an undatable open row pools (1)');
      TestAssertEqual_(SLA_CALL_GROUP_BY_ROW_.get(fresh.row).firstAssigned.getTime(), near.row[ci.lead_assigned_at].getTime(), 'N-4: the customer age runs from the earliest POOLED assignment (40h ago), not the 30-day-old one');
    }
    {
      // N-3 (audit 2026-11-04): a logged entry is re-read on its own RM's copy of a shared lead.
      const a = TestSla_buildRow_({ lead_id: 'N3', RM: 'RM A', current_stage: 'Suspect' });
      const b = TestSla_buildRow_({ lead_id: 'N3', RM: 'RM B', current_stage: 'Won' });
      const ci = a.colIndex;
      const rowFor = leadRowFinderGs_([a.row, b.row], ci);
      TestAssert_(rowFor({ lead_id: 'N3', RM: 'rm b ' }) === b.row, 'leadRowFinderGs_: matches lead_id + RM (trimmed, case-insensitive), not the first copy');
      TestAssert_(rowFor({ lead_id: 'N3', RM: 'RM A' }) === a.row, 'leadRowFinderGs_: RM A gets its own row');
      TestAssert_(rowFor({ lead_id: 'N3' }) === a.row, 'leadRowFinderGs_: an entry with no RM falls back to the first row of the lead_id');
      TestAssert_(rowFor({ lead_id: 'N3', RM: 'RM Moved' }) === a.row, 'leadRowFinderGs_: an unknown RM falls back to the first row of the lead_id');
      TestAssert_(rowFor({ lead_id: 'NOPE', RM: 'RM A' }) === null, 'leadRowFinderGs_: an unknown lead is null');
      TestAssert_(leadRowFinderGs_([a.row, b.row], ci, new Set(['OTHER']))({ lead_id: 'N3', RM: 'RM A' }) === null, 'leadRowFinderGs_: wantedIds limits what is indexed');
      TestAssertEqual_(leadRmKeyGs_({ lead_id: ' 7 ', RM: ' RM X ' }), '7|rm x', 'leadRmKeyGs_: trimmed lead_id + lower-cased RM');
      TestAssertEqual_(leadRmKeyGs_({ lead_id: 7 }), '7|', 'leadRmKeyGs_: no RM -> lead_id alone');
    }
    {
      // A lead moved to another RM: same lead_id, the old RM's row stays but stops updating -> dropped by readLeadsTab_.
      const mk = function (o) { return TestSla_buildRow_(Object.assign({ lead_id: 'T1', current_stage: 'Suspect' }, o)); };
      const old = mk({ RM: 'Old RM', lead_assigned_at: TestFixture_daysAgo_(now, 2) });
      const cur = mk({ RM: 'New RM', lead_assigned_at: TestFixture_hoursAgo_(now, 3) });
      const solo = mk({ lead_id: 'T2', RM: 'Old RM', lead_assigned_at: TestFixture_daysAgo_(now, 2) });
      const ci = old.colIndex;
      const names = function (rs) { return rs.map(function (r) { return r[ci.lead_id] + ':' + r[ci.RM]; }).join(','); };
      TestAssertEqual_(names(dropTransferredLeadRowsGs_([old.row, cur.row, solo.row], ci)), 'T1:Old RM,T1:New RM,T2:Old RM', 'shared lead (2026-11-03): an older copy under an ACTIVE RM is kept - the lead is being worked by both');
      const oldInactive = mk({ RM: 'Old RM', lead_assigned_at: TestFixture_daysAgo_(now, 2), rm_is_active: false });
      TestAssertEqual_(names(dropTransferredLeadRowsGs_([oldInactive.row, cur.row, solo.row], ci)), 'T1:New RM,T2:Old RM', 'transfer: the older copy under an INACTIVE RM is dropped when an active RM holds it now');
      const curInactive = mk({ RM: 'New RM', lead_assigned_at: TestFixture_hoursAgo_(now, 3), rm_is_active: false });
      TestAssertEqual_(names(dropTransferredLeadRowsGs_([oldInactive.row, curInactive.row], ci)), 'T1:Old RM,T1:New RM', 'transfer: when the latest holder is inactive too, nothing is dropped');
      const tie = mk({ RM: 'Other RM', lead_assigned_at: cur.row[ci.lead_assigned_at] });
      TestAssertEqual_(names(dropTransferredLeadRowsGs_([cur.row, tie.row], ci)), 'T1:New RM,T1:Other RM', 'transfer: two RMs at the same latest time - cannot tell who holds it, both kept');
      const undated = mk({ RM: 'Undated RM', lead_assigned_at: '' });
      TestAssertEqual_(names(dropTransferredLeadRowsGs_([oldInactive.row, cur.row, undated.row], ci)), 'T1:Old RM,T1:New RM,T1:Undated RM', 'transfer: an undatable copy - nothing dropped');
      const dupSame = mk({ RM: 'New RM', lead_assigned_at: TestFixture_daysAgo_(now, 1) });
      TestAssertEqual_(names(dropTransferredLeadRowsGs_([cur.row, dupSame.row], ci)), 'T1:New RM,T1:New RM', 'transfer: two copies under the SAME RM are not a transfer - both kept');
    }
    SLA_CALL_GROUP_BY_ROW_ = new WeakMap();

    // ---- stageStuck48h ----
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 50) });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.stageStuck48h === true, 'stageStuck48h: fires once a lead has been open past 48 real hours');

    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 40) });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.stageStuck48h === false, 'stageStuck48h: does not fire before 48 hours');

    // ---- closed / Opp+ leads never flag anything ----
    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 60), rm_is_active: false, current_stage: 'Won' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isOpenLead === false, 'computeSlaFlags_: a closed-stage lead reports isOpenLead=false');
    TestAssertEqual_(primaryIssueGs_(flags), null, 'computeSlaFlags_: a closed lead has no SLA flags set at all, regardless of how stale it looks');

    f = TestSla_buildRow_({ lead_assigned_at: TestFixture_hoursAgo_(now, 60), current_stage: 'Opportunity' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isOpenLead === false, 'computeSlaFlags_: an Opportunity+ lead reports isOpenLead=false too');

    // Undatable lead (no lead_assigned_at) — no rule can fire.
    f = TestSla_buildRow_({ lead_assigned_at: '', rm_is_active: false });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isOpenLead === true, 'computeSlaFlags_: an undatable open lead is still reported open...');
    TestAssertEqual_(primaryIssueGs_(flags), null, '...but with no rule able to fire since there is no created date to measure age from');

    // ---- SE-2 (2026-10-13): text date cells are read like the dashboard's parseDate, not ignored ----
    TestAssertEqual_(parseSlaDateGs_('2026-08-17 09:00').getTime(), new Date('2026-08-17T09:00:00+05:30').getTime(), 'parseSlaDateGs_ (SE-2): "YYYY-MM-DD HH:MM" text is IST wall time');
    TestAssertEqual_(parseSlaDateGs_('2026-08-17T09:00:30').getTime(), new Date('2026-08-17T09:00:30+05:30').getTime(), 'parseSlaDateGs_ (SE-2): "YYYY-MM-DDTHH:MM:SS" text is IST wall time');
    TestAssertEqual_(parseSlaDateGs_('2026-08-17').getTime(), new Date('2026-08-17T00:00:00+05:30').getTime(), 'parseSlaDateGs_ (SE-2): a bare "YYYY-MM-DD" is IST midnight');
    TestAssertEqual_(parseSlaDateGs_('2026-08-17T03:30:00.000Z').getTime(), new Date('2026-08-17T09:00:00+05:30').getTime(), 'parseSlaDateGs_ (SE-2): an explicit zone is kept, not shifted again');
    TestAssert_(parseSlaDateGs_('') === null && parseSlaDateGs_('Not reachable') === null && parseSlaDateGs_(45000) === null && parseSlaDateGs_(new Date('x')) === null, 'parseSlaDateGs_ (SE-2): blank, non-date text, numbers and invalid Dates are null');
    f = TestSla_buildRow_({ lead_assigned_at: TestSla_isoMinusHours_(now, 5), call_attempts: 2, last_connect: 'Connected', last_connect_time: TestSla_isoMinusHours_(now, 0.5) });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.underCalledToday === true && flags.isNotUpdated === false, 'computeSlaFlags_ (SE-2): a TEXT lead_assigned_at (5h ago) and TEXT last_connect_time are used - underCalledToday fires, no never-connected flag');
    f = TestSla_buildRow_({ lead_assigned_at: TestSla_isoMinusHours_(now, 5), call_attempts: 2 });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === false && flags.underCalledToday === true, 'computeSlaFlags_ (SE-2): a TEXT lead_assigned_at (5h ago) is read - underCalledToday fires; with no connect time and a "Suspect" stage it is NOT Not Updated (2026-10-19 rule)');
    f = TestSla_buildRow_({ lead_assigned_at: TestSla_isoMinusHours_(now, 5), current_stage: 'Not Updated' });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    TestAssert_(flags.isNotUpdated === true, 'computeSlaFlags_ (SE-2): a TEXT lead_assigned_at 5h ago with stage "Not Updated" is past grace -> Not Updated');

    // ---- primaryIssueGs_ priority order ----
    // A lead that qualifies for both inactiveRmNewLead (highest priority)
    // and stageStuck48h (lowest priority) must report the higher one.
    f = TestSla_buildRow_({ lead_assigned_at: now, rm_is_active: false });
    flags = computeSlaFlags_(f.row, f.colIndex, now, {});
    // Force a second flag on too, to prove ordering rather than "only one is set":
    flags.stageStuck48h = true;
    TestAssertEqual_(primaryIssueGs_(flags).key, 'inactiveRmNewLead', 'primaryIssueGs_: inactiveRmNewLead outranks stageStuck48h when both are set');

    flags = { isOpenLead: true, inactiveRmNewLead: false, isNotUpdated: false, followupOverdue: true, underCalledToday: true, stageStuck48h: true };
    TestAssertEqual_(primaryIssueGs_(flags).key, 'followupOverdue', 'primaryIssueGs_: followupOverdue outranks underCalledToday/stageStuck48h');

    flags = { isOpenLead: true, inactiveRmNewLead: false, isNotUpdated: false, followupOverdue: false, underCalledToday: false, stageStuck48h: false };
    TestAssertEqual_(primaryIssueGs_(flags), null, 'primaryIssueGs_: returns null when nothing is flagged');

    // ---- computeAllIssuesCheckpointGs_ (Step 4/11, two-checkpoint email
    // lifecycle redesign) — one leads-tab mock covering all 7 states.
    // Uses TestFixture_leadRow_/TestFixture_leadsHeader_ (Tests_Mocks.gs)
    // since this needs a shared-header sheet mock, not the per-call
    // colIndex TestSla_buildRow_ builds above — same global namespace,
    // reused rather than duplicated. ----
    const ckHeader = TestFixture_leadsHeader_();
    const ckBanner = ckHeader.map(function () { return ''; });
    const ckRows = [
      ckBanner, ckHeader,
      // resolved (closed) — the prior issue no longer matters once closed.
      TestFixture_leadRow_(ckHeader, { lead_id: 'L-CK-CLOSEDNOW', client_id: 'C-CK-CLOSEDNOW', current_stage: 'Won', lead_assigned_at: TestFixture_hoursAgo_(now, 60) }),
      // resolved (issue cleared, still open) — connected, recent comment, plenty of calls.
      TestFixture_leadRow_(ckHeader, {
        lead_id: 'L-CK-CLEARED', client_id: 'C-CK-CLEARED', lead_assigned_at: TestFixture_hoursAgo_(now, 10),
        last_connect: 'Connected', last_connect_time: TestFixture_hoursAgo_(now, 0.5),
        internal_status_comments: 'Test RM One: Ringing - ' + TestSla_isoMinusHours_(now, 0.5), call_attempts: 6,
      }),
      // still_open — same underCalledToday issue as the prior entry.
      // last_connect/last_connect_time set (same pattern
      // Tests_AllIssuesEmailer.gs's own L-UNDERCALLED fixture uses).
      TestFixture_leadRow_(ckHeader, {
        lead_id: 'L-CK-STILLOPEN', client_id: 'C-CK-STILLOPEN', lead_assigned_at: TestFixture_hoursAgo_(now, 5),
        call_attempts: 2, last_connect: 'Connected', last_connect_time: TestFixture_hoursAgo_(now, 0.5),
      }),
      // category_changed (non-escalation) — was No follow up in last 4 hours (rank 2; stored under its legacy label),
      // now past 48h so only stageStuck48h (rank 4) can fire; its own 15
      // calls (10 needed past 24h) keep underCalledToday from also firing
      // and confounding which single issue wins.
      TestFixture_leadRow_(ckHeader, { lead_id: 'L-CK-CATCHANGE', client_id: 'C-CK-CATCHANGE', lead_assigned_at: TestFixture_hoursAgo_(now, 50), call_attempts: 15 }),
      // escalated — currently flags isNotUpdated (rank 1); prior entry
      // (below) is a synthetic 'Stuck 48h+' (rank 4) to isolate the
      // ranking-comparison logic itself, same reasoning Tests_SlaEngine.gs
      // already uses above for primaryIssueGs_'s own forced-flag checks.
      TestFixture_leadRow_(ckHeader, { lead_id: 'L-CK-ESCALATE', client_id: 'C-CK-ESCALATE', lead_assigned_at: TestFixture_hoursAgo_(now, 5), current_stage: 'Not Updated' }),
      // Legacy label (2026-10-19): connected 6h ago, last comment 6h ago, 6 calls today -> today's issue is
      // "No follow up in last 4 hours"; its prior entry (below, separate call) carries the OLD stored label "Follow-up Overdue".
      TestFixture_leadRow_(ckHeader, {
        lead_id: 'L-CK-LEGACY', client_id: 'C-CK-LEGACY', lead_assigned_at: TestFixture_hoursAgo_(now, 10), call_attempts: 6,
        last_connect: 'Connected', last_connect_time: TestFixture_hoursAgo_(now, 6),
        internal_status_comments: 'Test RM One: Ringing - ' + TestSla_isoMinusHours_(now, 6),
      }),
      // reopened — flagged again now; the PRIOR entry (below) is shaped
      // like a checkpoint RESULT with state:'resolved', proving this can
      // only be reached via a checkpoint's own prior output, not a raw
      // 17:00 snapshot entry.
      TestFixture_leadRow_(ckHeader, { lead_id: 'L-CK-REOPEN', client_id: 'C-CK-REOPEN', lead_assigned_at: TestFixture_hoursAgo_(now, 5), call_attempts: 2 }),
      // L-CK-GONE deliberately has NO row at all — not_found.
    ];
    const ckSs = TestMockSpreadsheet_({});
    ckSs._sheets['leads'] = TestMockSheet_('leads', ckRows);

    const ckPriorEntries = [
      { lead_id: 'L-CK-CLOSEDNOW', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Stuck 48h+', followup: 'f' },
      { lead_id: 'L-CK-CLEARED', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Follow-up Overdue', followup: 'f' },
      { lead_id: 'L-CK-STILLOPEN', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: "Behind on Today's Calls", followup: 'f' },
      { lead_id: 'L-CK-CATCHANGE', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Follow-up Overdue', followup: 'f' },
      { lead_id: 'L-CK-ESCALATE', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Stuck 48h+', followup: 'f' },
      { lead_id: 'L-CK-REOPEN', state: 'resolved', currentIssueLabel: null, currentStatus: 'Won' },
      { lead_id: 'L-CK-GONE', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Not Updated', followup: 'f' },
    ];
    // computeAllIssuesCheckpointGs_ still takes a baselineMap but has not read it since the 2026-11-02 cumulative call rule
    // (this used to clear the old per-day minimum for L-CK-CATCHANGE; its own 15 calls do that now). Kept so the call shape stays real.
    const ckBaselineMap = { 'L-CK-CATCHANGE': 10 };
    const ckResults = computeAllIssuesCheckpointGs_(ckSs, ckPriorEntries, now, ckBaselineMap);
    const ckByLeadId = {};
    ckResults.forEach(function (r) { ckByLeadId[r.lead_id] = r; });

    TestAssertEqual_(ckResults.length, 7, 'computeAllIssuesCheckpointGs_: returns exactly one entry per prior entry, in any order');
    TestAssertEqual_(ckByLeadId['L-CK-CLOSEDNOW'].state, 'resolved', 'computeAllIssuesCheckpointGs_: a closed lead is resolved');
    TestAssertEqual_(ckByLeadId['L-CK-CLEARED'].state, 'resolved', 'computeAllIssuesCheckpointGs_: an open lead whose issue cleared is ALSO resolved, not still_open');
    TestAssertEqual_(ckByLeadId['L-CK-STILLOPEN'].state, 'still_open', 'computeAllIssuesCheckpointGs_: same issue label as the prior entry is still_open');
    TestAssertEqual_(ckByLeadId['L-CK-STILLOPEN'].currentIssueLabel, "Behind on Today's Calls", 'computeAllIssuesCheckpointGs_: still_open carries the current (unchanged) issue label');
    TestAssertEqual_(ckByLeadId['L-CK-CATCHANGE'].state, 'category_changed', 'computeAllIssuesCheckpointGs_: a DIFFERENT, lower-priority issue label is category_changed, not escalated');
    TestAssertEqual_(ckByLeadId['L-CK-CATCHANGE'].currentIssueLabel, 'Stuck 48h+', 'computeAllIssuesCheckpointGs_: category_changed carries the NEW issue label');
    TestAssertEqual_(ckByLeadId['L-CK-ESCALATE'].state, 'escalated', 'computeAllIssuesCheckpointGs_: a DIFFERENT, higher-priority issue label is escalated');
    TestAssertEqual_(ckByLeadId['L-CK-REOPEN'].state, 'reopened', 'computeAllIssuesCheckpointGs_: a lead whose PRIOR entry was already resolved, but is open+flagged again, is reopened (only reachable via a checkpoint-shaped prior entry)');
    TestAssertEqual_(ckByLeadId['L-CK-GONE'].state, 'not_found', 'computeAllIssuesCheckpointGs_: a lead_id no longer in the leads tab is not_found, never silently treated as resolved');
    TestAssertEqual_(ckByLeadId['L-CK-GONE'].currentIssueLabel, null, 'computeAllIssuesCheckpointGs_: not_found carries no current issue label');

    // 2026-10-19: AllIssues_Log rows written before the rename carry "Follow-up Overdue". The checkpoint maps that legacy
    // label to the current one, so the same issue reads as still_open (not category_changed), and ranks still work.
    TestAssertEqual_(canonicalIssueLabelGs_('Follow-up Overdue'), 'No follow up in last 4 hours', 'canonicalIssueLabelGs_: the legacy label maps to the new one');
    TestAssertEqual_(canonicalIssueLabelGs_('Not Updated'), 'Not Updated', 'canonicalIssueLabelGs_: a current label is returned unchanged');
    const ckLegacy = computeAllIssuesCheckpointGs_(ckSs, [
      { lead_id: 'L-CK-LEGACY', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Follow-up Overdue', followup: 'f' },
      { lead_id: 'L-CK-ESCALATE', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Follow-up Overdue', followup: 'f' },
      { lead_id: 'L-CK-LEGACY', state: 'category_changed', currentIssueLabel: 'Follow-up Overdue', currentStatus: 'Suspect' },
    ], now, ckBaselineMap);
    TestAssert_(ckLegacy[0].state === 'still_open' && ckLegacy[0].currentIssueLabel === 'No follow up in last 4 hours', 'computeAllIssuesCheckpointGs_ (legacy label): a stored "Follow-up Overdue" snapshot vs today\'s "No follow up in last 4 hours" is still_open (got ' + ckLegacy[0].state + ')');
    TestAssertEqual_(ckLegacy[1].state, 'escalated', 'computeAllIssuesCheckpointGs_ (legacy label): "Follow-up Overdue" (rank 2) -> Not Updated (rank 1) is still recognised as escalated');
    TestAssertEqual_(ckLegacy[2].state, 'still_open', 'computeAllIssuesCheckpointGs_ (legacy label): a checkpoint-shaped prior entry with the legacy currentIssueLabel is mapped too (Checkpoint 2)');

    // Reused verbatim for a "second checkpoint" pass — feed one of THIS
    // call's own still_open results back in as the prior entry, proving
    // the function accepts its own output shape without special-casing.
    const ckSecondPass = computeAllIssuesCheckpointGs_(ckSs, [ckByLeadId['L-CK-STILLOPEN']], now, ckBaselineMap);
    TestAssertEqual_(ckSecondPass[0].state, 'still_open', 'computeAllIssuesCheckpointGs_: reused verbatim on its own prior output (a checkpoint-shaped entry, not a raw snapshot entry) — proves the "reused for both checkpoints" design intent');

    // 2026-11-13 (audit F5): the SE-1 exemption (2026-10-13: a move INTO "Behind on Today's Calls" was category_changed,
    // never escalated, because that rule then counted calls since midnight) is gone - since 2026-11-02 the rule is
    // cumulative from the customer's first assignment, so a move into Behind outranking Stuck 48h+ is escalated like any
    // other move into a higher-priority label.
    const ckSe1 = computeAllIssuesCheckpointGs_(ckSs, [
      { lead_id: 'L-CK-STILLOPEN', issueLabel: 'Stuck 48h+' },
      { lead_id: 'L-CK-ESCALATE', issueLabel: "Behind on Today's Calls" },
    ], now, ckBaselineMap);
    TestAssert_(ckSe1[0].currentIssueLabel === "Behind on Today's Calls" && ckSe1[0].state === 'escalated', 'computeAllIssuesCheckpointGs_ (F5): Stuck 48h+ -> Behind on Today\'s Calls is escalated (the SE-1 exemption was removed 2026-11-13; got ' + ckSe1[0].state + ')');
    TestAssert_(ckSe1[1].currentIssueLabel === 'Not Updated' && ckSe1[1].state === 'escalated', 'computeAllIssuesCheckpointGs_ (F5): Behind on Today\'s Calls -> Not Updated is still escalated');

    // ---- email audit P8 (F8): an optional `leadsData` snapshot replaces the per-call whole-sheet read ----
    {
      const realReadLeads = readLeadsTab_;
      let readCount = 0;
      readLeadsTab_ = function (s) { readCount++; return realReadLeads(s); };
      try {
        const snap = realReadLeads(ckSs);
        const withSnap = computeAllIssuesCheckpointGs_(ckSs, ckPriorEntries, now, ckBaselineMap, snap);
        TestAssertEqual_(readCount, 0, 'computeAllIssuesCheckpointGs_ (leadsData): a supplied snapshot means the leads tab is NOT read again');
        TestAssertEqual_(JSON.stringify(withSnap), JSON.stringify(ckResults), 'computeAllIssuesCheckpointGs_ (leadsData): the same data gives the same seven results as a fresh read');

        // The snapshot, not the live sheet, is what gets judged: close L-CK-STILLOPEN in the SNAPSHOT only.
        const closedSnap = { colIndex: snap.colIndex, dataRows: snap.dataRows.map(function (r) { return r.slice(); }) };
        closedSnap.dataRows.forEach(function (r) { if (r[closedSnap.colIndex.lead_id] === 'L-CK-STILLOPEN') r[closedSnap.colIndex.current_stage] = 'Won'; });
        const fromClosedSnap = computeAllIssuesCheckpointGs_(ckSs, [ckByLeadId['L-CK-STILLOPEN']], now, ckBaselineMap, closedSnap);
        TestAssertEqual_(fromClosedSnap[0].state, 'resolved', 'computeAllIssuesCheckpointGs_ (leadsData): judged against the supplied snapshot (closed there) even though the live sheet still shows it open');
        TestAssertEqual_(computeAllIssuesCheckpointGs_(ckSs, [ckByLeadId['L-CK-STILLOPEN']], now, ckBaselineMap)[0].state, 'still_open', 'computeAllIssuesCheckpointGs_ (leadsData): control — with no snapshot the live sheet says still_open');

        // Not a usable snapshot -> falls back to reading the tab (never throws, never returns wrong data).
        readCount = 0;
        [null, undefined, {}, { colIndex: {}, dataRows: null }, { dataRows: [] }].forEach(function (bad, i) {
          const r = computeAllIssuesCheckpointGs_(ckSs, [ckByLeadId['L-CK-STILLOPEN']], now, ckBaselineMap, bad);
          TestAssertEqual_(r[0].state, 'still_open', 'computeAllIssuesCheckpointGs_ (leadsData): an unusable snapshot (#' + i + ') falls back to a real read');
        });
        TestAssertEqual_(readCount, 5, 'computeAllIssuesCheckpointGs_ (leadsData): …and each of those five calls did read the tab');
      } finally { readLeadsTab_ = realReadLeads; }
    }

    // ---- allIssuesCheckpointIsActiveGs_ (2026-09-26, "no email for
    // resolved status") — the one rule both checkpoint emails share. ----
    TestAssertEqual_(allIssuesCheckpointIsActiveGs_({ state: 'resolved' }), false, 'allIssuesCheckpointIsActiveGs_: resolved is not active');
    TestAssertEqual_(allIssuesCheckpointIsActiveGs_({ state: 'not_found' }), false, 'allIssuesCheckpointIsActiveGs_: not_found is not active (a lead no longer in the leads tab is closed out, never emailed)');
    ['still_open', 'category_changed', 'escalated', 'reopened'].forEach(function (s) {
      TestAssertEqual_(allIssuesCheckpointIsActiveGs_({ state: s }), true, 'allIssuesCheckpointIsActiveGs_: ' + s + ' is active');
    });
    TestAssertEqual_(allIssuesCheckpointIsActiveGs_(null), false, 'allIssuesCheckpointIsActiveGs_: a missing result is not active (never throws)');
    TestAssertEqual_(allIssuesCheckpointIsActiveGs_(undefined), false, 'allIssuesCheckpointIsActiveGs_: an undefined result is not active');

    // ---- filterAllIssuesCheckpoint2ForEmailGs_ — pure function, plain
    // fixtures, no mock spreadsheet needed. Since 2026-09-26 it keeps ONLY
    // still-unresolved leads (it used to keep a lead that had resolved
    // since Checkpoint 1, to announce the resolution). ----
    const ckC1 = [
      { lead_id: 'L-BOTH-RESOLVED', state: 'resolved', currentIssueLabel: null, currentStatus: 'Won' },
      { lead_id: 'L-RESOLVED-THEN-GONE', state: 'resolved', currentIssueLabel: null, currentStatus: 'Won' },
      { lead_id: 'L-STILL-ACTIVE-SAME', state: 'still_open', currentIssueLabel: 'Not Updated', currentStatus: 'Suspect' },
      { lead_id: 'L-NEWLY-RESOLVED', state: 'still_open', currentIssueLabel: 'Not Updated', currentStatus: 'Suspect' },
      { lead_id: 'L-REOPENED-SINCE-C1', state: 'resolved', currentIssueLabel: null, currentStatus: 'Won' },
      { lead_id: 'L-PROGRESSED', state: 'category_changed', currentIssueLabel: 'Follow-up Overdue', currentStatus: 'Suspect' },
    ];
    const ckC2 = [
      { lead_id: 'L-BOTH-RESOLVED', state: 'resolved', currentIssueLabel: null, currentStatus: 'Won' },
      { lead_id: 'L-RESOLVED-THEN-GONE', state: 'not_found', currentIssueLabel: null, currentStatus: null },
      { lead_id: 'L-STILL-ACTIVE-SAME', state: 'still_open', currentIssueLabel: 'Not Updated', currentStatus: 'Suspect' },
      { lead_id: 'L-NEWLY-RESOLVED', state: 'resolved', currentIssueLabel: null, currentStatus: 'Won' },
      { lead_id: 'L-REOPENED-SINCE-C1', state: 'reopened', currentIssueLabel: 'Stuck 48h+', currentStatus: 'Suspect' },
      { lead_id: 'L-PROGRESSED', state: 'escalated', currentIssueLabel: 'Inactive-RM Lead Added', currentStatus: 'Suspect' },
      { lead_id: 'L-UNKNOWN-TO-C1', state: 'still_open', currentIssueLabel: 'Not Updated', currentStatus: 'Suspect' }, // no matching ckC1 entry at all
    ];
    const ckFiltered = filterAllIssuesCheckpoint2ForEmailGs_(ckC1, ckC2);
    const ckFilteredIds = ckFiltered.map(function (r) { return r.lead_id; }).sort();

    TestAssert_(ckFilteredIds.indexOf('L-BOTH-RESOLVED') === -1, 'filterAllIssuesCheckpoint2ForEmailGs_: resolved at C1, still resolved at C2 -- suppressed (no news)');
    TestAssert_(ckFilteredIds.indexOf('L-RESOLVED-THEN-GONE') === -1, 'filterAllIssuesCheckpoint2ForEmailGs_: resolved at C1, not_found at C2 -- BOTH are closed-out states, still suppressed');
    TestAssert_(ckFilteredIds.indexOf('L-STILL-ACTIVE-SAME') !== -1, 'filterAllIssuesCheckpoint2ForEmailGs_: still_open at BOTH checkpoints is shown anyway -- an unresolved breach staying unresolved all day is itself the news');
    TestAssert_(ckFilteredIds.indexOf('L-NEWLY-RESOLVED') === -1, 'filterAllIssuesCheckpoint2ForEmailGs_: still_open at C1, resolved at C2 -- NOT shown (2026-09-26: a resolved lead is never emailed, even the moment it resolves)');
    TestAssert_(ckFilteredIds.indexOf('L-REOPENED-SINCE-C1') !== -1, 'filterAllIssuesCheckpoint2ForEmailGs_: resolved at C1, reopened at C2 -- shown (reopening is never suppressed)');
    TestAssert_(ckFilteredIds.indexOf('L-PROGRESSED') !== -1, 'filterAllIssuesCheckpoint2ForEmailGs_: category_changed at C1, escalated at C2 -- shown (neither endpoint is closed-out)');
    TestAssert_(ckFilteredIds.indexOf('L-UNKNOWN-TO-C1') !== -1, 'filterAllIssuesCheckpoint2ForEmailGs_: no matching prior entry at all -- fails open (shown), never silently dropped');
    TestAssertEqual_(ckFiltered.length, 4, 'filterAllIssuesCheckpoint2ForEmailGs_: the 3 resolved/not_found leads are dropped, the 4 still-unresolved ones pass through');
    TestAssertEqual_(filterAllIssuesCheckpoint2ForEmailGs_(ckC1, null).length, 0, 'filterAllIssuesCheckpoint2ForEmailGs_: a null result list yields an empty list, never throws');
  } finally {
    TestEnv_tearDown_();
  }
  return TestResults_;
}

// "YYYY-MM-DD HH:MM" IST string N hours before `now` — matches the
// "Name: Comment - YYYY-MM-DD HH:MM" comment-log format FollowupEngine.gs
// parses, needed to build followupOverdue fixtures with a real staleness
// gap.
function TestSla_isoMinusHours_(now, h) {
  return Utilities.formatDate(TestFixture_hoursAgo_(now, h), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
}

function runSlaEngineTestsNow() { runSlaEngineTests_(); }
