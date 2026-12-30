/**
 * Tests: AllIssuesEmailer.gs — the 5pm all-issues send, scoped to the
 * last 3 calendar days (IST). Run runAllIssuesEmailerTestsNow() from the
 * function dropdown, or via runAllTests() (Tests_RunAll.gs).
 *
 * NOTE ON TIME: same as Tests_OvernightEmailer.gs — sendAllIssuesEmails
 * reads the real wall clock internally, so fixtures are placed using the
 * REAL current allIssuesWindowGs_(new Date()) window.
 */

function runAllIssuesEmailerTests_() {
  const now = new Date();
  const win = allIssuesWindowGs_(now);
  const midWindow = new Date((win.from.getTime() + win.to.getTime()) / 2);
  const monthShort = 'leads'; // fixed tab name (no longer month-based) — see Core.gs's resolveTabName_
  const header = TestFixture_leadsHeader_();
  const banner = header.map(function () { return ''; });

  // Distinct, unambiguous timestamps for each SLA rule this file needs
  // to trigger — chosen so exactly ONE rule fires per fixture lead (see
  // Tests_SlaEngine.gs for the full per-rule truth table already proven
  // there; this just needs one representative each).
  const rows = [
    banner, header,
    // Inactive-RM Lead Added: created within window, RM inactive.
    // lead_assigned_at is exactly `now` (not "N hours ago") deliberately —
    // inactiveRmNewLead requires isCreatedToday, and "N hours ago" is not
    // reliably the same IST calendar day as `now` if this suite happens
    // to run within the first N hours after midnight IST.
    TestFixture_leadRow_(header, { lead_id: 'L-INACTIVE', client_id: 'C-INACTIVE', RM: 'Test RM One', lead_assigned_at: now, rm_is_active: false }),
    // Not Updated: stage text 'Not Updated', past the 3h grace (midWindow is many hours back).
    TestFixture_leadRow_(header, { lead_id: 'L-NOTUPDATED', client_id: 'C-NOTUPDATED', RM: 'Test RM Two', lead_assigned_at: midWindow, current_stage: 'Not Updated' }), // 2026-10-19: stage text is now the only Not Updated test
    // Behind on Today's Calls: created within window, few attempts, but
    // ALREADY connected (so it doesn't also trip Not Updated) and no
    // stale comment (so it doesn't also trip No follow up in last 4 hours) —
    // isolates underCalledToday as the ONLY thing flagged.
    TestFixture_leadRow_(header, {
      lead_id: 'L-UNDERCALLED', client_id: 'C-UNDERCALLED', RM: 'Test RM One', lead_assigned_at: TestFixture_hoursAgo_(now, 5),
      call_attempts: 1, last_connect: 'Connected', last_connect_time: TestFixture_hoursAgo_(now, 0.5),
    }),
    // Multiple issues at once, to prove priority order picks Inactive-RM
    // over everything else (created today + inactive RM + also stuck,
    // by being technically past 48h... skip that combo, keep it simple:
    // Inactive-RM + implicitly under-called since 0 attempts).
    TestFixture_leadRow_(header, { lead_id: 'L-MULTI', client_id: 'C-MULTI', RM: 'Test RM One', lead_assigned_at: now, rm_is_active: false, call_attempts: 0 }),
    // Closed — excluded entirely, no issue check at all.
    TestFixture_leadRow_(header, { lead_id: 'L-CLOSED', client_id: 'C-CLOSED', RM: 'Test RM One', current_stage: 'Won', lead_assigned_at: midWindow }),
    // Wrong source — excluded via passesGoogleNonUtmSearchGs_.
    TestFixture_leadRow_(header, { lead_id: 'L-WRONGSRC', client_id: 'C-WRONGSRC', RM: 'Test RM One', group_source: 'Facebook', lead_assigned_at: midWindow, rm_is_active: false }),
    // In scope and open, but genuinely clean — no issue fires: assigned 5 h ago (past the 3 h grace), connected 30 min ago,
    // and 6 calls, which meets "Behind on Today's Calls"' cumulative target of 5 within the customer's first 24 h
    // (2026-11-02) at any hour of the day. (Until 2026-11-02 the rule counted calls since IST midnight, and this lead was
    // wrongly flagged just after midnight - real incident 2026-09-12; the Movement_Log baseline row below was that fix and
    // no longer affects the call rule. Comment updated 2026-11-18, lead-check audit F6.)
    TestFixture_leadRow_(header, {
      lead_id: 'L-CLEAN', client_id: 'C-CLEAN', RM: 'Test RM One', lead_assigned_at: TestFixture_hoursAgo_(now, 5),
      call_attempts: 6, last_connect: 'Connected', last_connect_time: TestFixture_hoursAgo_(now, 0.5),
    }),
    // CH personally holding a flagged lead -> must divert to notifyChLevelIssuesGs_.
    // lead_assigned_at is `now` for the same midnight-boundary reason as
    // L-INACTIVE above.
    TestFixture_leadRow_(header, { lead_id: 'L-CH-ISSUE', client_id: 'C-CH-ISSUE', RM: 'Test CH Self', lead_assigned_at: now, rm_is_active: false }),
  ];

  // L-CLEAN's yesterday-dated Movement_Log row - the 2026-09-12 fix for the since-midnight call count. computeSlaFlags_ has
  // not read a call baseline since 2026-11-02, so it no longer changes any verdict; it stays so the fixture (and the 17:00
  // job's Movement_Log read) are exercised exactly as before.
  const movementLogHeader = ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_);
  const cleanBaselineRow = movementLogHeader.map(function (k) {
    if (k === 'snapshot_at') return TestFixture_daysAgo_(now, 1);
    if (k === 'snapshot_label') return 'baseline';
    if (k === 'lead_id') return 'L-CLEAN';
    if (k === 'client_id') return 'C-CLEAN';
    if (k === 'call_attempts') return 0;
    return '';
  });

  const ss = TestMockSpreadsheet_({
    'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
    'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
    'Movement_Log': TestMockSheet_('Movement_Log', [movementLogHeader, cleanBaselineRow]),
  });
  ss._sheets[monthShort] = TestMockSheet_(monthShort, rows);

  TestEnv_setUp_('Tests_AllIssuesEmailer', ss);
  try {
    // ---- allIssuesWindowGs_ / allIssuesDateRangeLabelGs_ ----
    // Calendar-day anchored, not a fixed hours-back offset — asserted
    // directly against the formula rather than a fixed span, since the
    // actual span varies with time of day (spans MORE than 48h whenever
    // `now` is later than midnight, by design — see
    // ALL_ISSUES_WINDOW_DAYS_BACK_'s own comment for the real undercount
    // bug this fixed).
    const todayMidnightForTest = new Date(istDayKeyGs_(now) + 'T00:00:00+05:30');
    const expectedFrom = new Date(todayMidnightForTest.getTime() - ALL_ISSUES_WINDOW_DAYS_BACK_ * 24 * 3600 * 1000);
    TestAssertEqual_(win.from.getTime(), expectedFrom.getTime(), 'allIssuesWindowGs_: from is exactly ' + ALL_ISSUES_WINDOW_DAYS_BACK_ + ' full calendar days before today\'s IST midnight, not a fixed hours-back offset');
    TestAssertEqual_(win.to.getTime(), now.getTime(), 'allIssuesWindowGs_: to is exactly `now`');
    const label = allIssuesDateRangeLabelGs_(win);
    TestAssert_(/^\(\d{2}-[A-Za-z]{3}-\d{4} to \d{2}-[A-Za-z]{3}-\d{4}\)$/.test(label), 'allIssuesDateRangeLabelGs_: matches the "(dd-MMM-yyyy to dd-MMM-yyyy)" format');

    // ---- sendAllIssuesEmails: end to end ----
    sendAllIssuesEmails();

    TestAssertEqual_(TestGmailLog_.drafts.length, 2, 'sendAllIssuesEmails: sends exactly 2 emails — 1 normal A1 bucket + 1 CH-level report');
    const normalDraft = TestGmailLog_.drafts.find(function (d) { return d.to === TEST_EMAIL_PRIMARY_; });
    const chDraft = TestGmailLog_.drafts.find(function (d) { return d.to.indexOf(TEST_EMAIL_CH_) !== -1; });
    TestAssert_(!!normalDraft, 'sendAllIssuesEmails: normal bucket email sent to the A1');
    TestAssert_(!!chDraft, 'sendAllIssuesEmails: CH-level report sent to ops+CH');

    ['L-INACTIVE', 'L-NOTUPDATED', 'L-UNDERCALLED', 'L-MULTI'].forEach(function (id) {
      TestAssertContains_(normalDraft.htmlBody, id, 'sendAllIssuesEmails: flagged lead ' + id + ' appears in the bucket email');
    });
    ['L-CLOSED', 'L-WRONGSRC', 'L-CLEAN', 'L-CH-ISSUE'].forEach(function (id) {
      TestAssert_(normalDraft.htmlBody.indexOf(id) === -1, 'sendAllIssuesEmails: excluded/clean/diverted lead ' + id + ' never appears in the bucket email');
    });
    TestAssertContains_(normalDraft.htmlBody, 'Inactive-RM Lead Added', 'sendAllIssuesEmails: L-INACTIVE is correctly labeled Inactive-RM Lead Added');
    TestAssertContains_(normalDraft.htmlBody, 'Not Updated', 'sendAllIssuesEmails: L-NOTUPDATED is correctly labeled Not Updated');
    TestAssertContains_(normalDraft.htmlBody, "Behind on Today's Calls", 'sendAllIssuesEmails: L-UNDERCALLED is correctly labeled Behind on Today\'s Calls');

    // L-MULTI qualifies for both Inactive-RM AND underCalledToday — must
    // show the higher-priority one only. Isolate its own <tr>...</tr> row
    // (Lead ID/Issue/Status/Suggested Follow-up columns) rather than a
    // whole-body substring search, since "Inactive-RM Lead Added" also
    // legitimately appears elsewhere in the email (L-INACTIVE's own row).
    const multiIdx = normalDraft.htmlBody.indexOf('L-MULTI');
    TestAssert_(multiIdx !== -1, 'sanity: L-MULTI is present in the HTML body');
    const multiRowEnd = normalDraft.htmlBody.indexOf('</tr>', multiIdx);
    const multiRowHtml = normalDraft.htmlBody.slice(multiIdx, multiRowEnd);
    TestAssertContains_(multiRowHtml, 'Inactive-RM Lead Added', 'sendAllIssuesEmails: L-MULTI\'s own row shows the higher-priority Inactive-RM Lead Added issue');
    TestAssert_(multiRowHtml.indexOf("Behind on Today's Calls") === -1, 'sendAllIssuesEmails: L-MULTI\'s own row does NOT also show the lower-priority Behind on Today\'s Calls issue');

    TestAssertContains_(chDraft.htmlBody, 'L-CH-ISSUE', 'sendAllIssuesEmails: CH-level report lists the CH-held flagged lead');
    TestAssertContains_(chDraft.subject, 'Test CH Self', 'sendAllIssuesEmails: CH-level subject names the CH');
    TestAssertContains_(chDraft.subject, 'Google Leads With Issue', 'sendAllIssuesEmails: CH-level subject uses the documented format');

    // ---- normal bucket subject format: "<bucketLabel> (<primaryRole>) Google Leads With Issue (<range>)" ----
    // 2026-11-23: "<bucketLabel> (<region>) Google Leads With Issue (<range>)" - no role in the subject.
    TestAssertContains_(normalDraft.subject, 'Test A1 One (Pune) Google Leads With Issue', 'sendAllIssuesEmails: normal bucket subject is name (region), no role');
    TestAssert_(normalDraft.subject.indexOf('(A1)') === -1, 'sendAllIssuesEmails: the role never appears in the subject');

    // ---- issue_snapshot_json (col J, two-checkpoint email lifecycle
    // redesign Step 3) persists the bucket's exact reported population --
    // notifyChLevelIssuesGs_ writes no log row at all (confirmed by
    // reading its source directly — no logSheet reference in that
    // function), so the ONE row in AllIssues_Log at this point is the
    // normal bucket's own, making getLastRow() unambiguous here. ----
    const logSheetForSnapshot = ensureAllIssuesLogSheet_(ss);
    const logRow = logSheetForSnapshot.getRange(logSheetForSnapshot.getLastRow(), 1, 1, 10).getValues()[0];
    const snapshot = JSON.parse(logRow[9]);
    TestAssertEqual_(snapshot.length, 4, 'sendOneAllIssuesEmail_: issue_snapshot_json persists exactly the 4 leads this bucket reported');
    const snapshotIds = snapshot.map(function (l) { return l.lead_id; }).sort();
    TestAssertEqual_(JSON.stringify(snapshotIds), JSON.stringify(['L-INACTIVE', 'L-MULTI', 'L-NOTUPDATED', 'L-UNDERCALLED']), 'sendOneAllIssuesEmail_: issue_snapshot_json lists exactly the same lead_ids as the email body');
    TestAssert_(snapshot.every(function (l) { return l.lead_id && l.RM && l.status && l.issueLabel; }), 'sendOneAllIssuesEmail_: every issue_snapshot_json entry carries lead_id/RM/status/issueLabel per the design shape');
    const multiSnapshotEntry = snapshot.filter(function (l) { return l.lead_id === 'L-MULTI'; })[0];
    TestAssertEqual_(multiSnapshotEntry.issueLabel, 'Inactive-RM Lead Added', 'sendOneAllIssuesEmail_: issue_snapshot_json records the SAME priority-picked issueLabel the email itself shows for a multi-issue lead');

    // ---- idempotency guard ----
    sendAllIssuesEmails();
    TestAssertEqual_(TestGmailLog_.drafts.length, 2, 'sendAllIssuesEmails: a second run the same day sends nothing new (region already logged today)');

    // ---- TEST MODE (2026-09-25): must not honor/consume the region idempotency guard, write a production
    // log row, or send the CH-level report to a real inbox. Today's real rows already exist here. ----
    const testModeRowsBefore = ensureAllIssuesLogSheet_(ss).getLastRow();
    const testModeDraftsBefore = TestGmailLog_.drafts.length;
    TEST_MODE_OVERRIDE_EMAIL_ = TEST_EMAIL_PRIMARY_;
    try {
      sendAllIssuesEmails();
    } finally {
      TEST_MODE_OVERRIDE_EMAIL_ = '';
    }
    TestAssertEqual_(TestGmailLog_.drafts.length, testModeDraftsBefore + 2, 'sendAllIssuesEmails (TEST MODE): ignores the region idempotency guard — still sends (1 bucket + 1 CH-level) although today\'s real rows exist');
    TestAssertEqual_(ensureAllIssuesLogSheet_(ss).getLastRow(), testModeRowsBefore, 'sendAllIssuesEmails (TEST MODE): writes NO AllIssues_Log row, so a test run can never poison production state');
    TestAssert_(TestGmailLog_.drafts.slice(testModeDraftsBefore).every(function (d) { return d.to === TEST_EMAIL_PRIMARY_; }), 'sendAllIssuesEmails (TEST MODE): every send, including the CH-level report, goes ONLY to the tester — never to CH_LEVEL_EMAIL_');

    // ---- Futwork single email (2026-09-25): Futwork RMs' leads from EVERY region go in ONE email, regions kept
    // as separate bands with every region spelled out at the top; other RMs are unaffected. ----
    const fwSs = TestMockSpreadsheet_({
      'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
      'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
    });
    fwSs._sheets[monthShort] = TestMockSheet_(monthShort, [banner, header,
      TestFixture_leadRow_(header, { lead_id: 'L-FW-PUNE', client_id: 'C-FW-PUNE', RM: 'Kajal Futwork', TL: 'Deepali Tharwani Futwork', region: 'Pune', lead_assigned_at: now, rm_is_active: false }),
      TestFixture_leadRow_(header, { lead_id: 'L-FW-BLR1', client_id: 'C-FW-BLR1', RM: 'Meera Futwork', TL: 'Deepali Tharwani Futwork', region: 'Bangalore', lead_assigned_at: now, rm_is_active: false }),
      TestFixture_leadRow_(header, { lead_id: 'L-FW-BLR2', client_id: 'C-FW-BLR2', RM: 'Meera Futwork', TL: 'Deepali Tharwani Futwork', region: 'Bangalore 2', lead_assigned_at: now, rm_is_active: false }),
      TestFixture_leadRow_(header, { lead_id: 'L-NOT-FW', client_id: 'C-NOT-FW', RM: 'Test RM One', region: 'Pune', lead_assigned_at: now, rm_is_active: false }),
    ]);
    const realSsFw = SpreadsheetApp;
    const fwDraftsBefore = TestGmailLog_.drafts.length;
    SpreadsheetApp = { getActiveSpreadsheet: function () { return fwSs; }, flush: function () {} };
    try {
      sendAllIssuesEmails();
      const fwNew = TestGmailLog_.drafts.slice(fwDraftsBefore);
      const fwEmails = fwNew.filter(function (d) { return d.subject.indexOf('Futwork') === 0; });
      TestAssertEqual_(fwEmails.length, 1, 'Futwork: leads from two different regions arrive in exactly ONE Futwork email, not one per region');
      const fwEmail = fwEmails[0];
      TestAssertContains_(fwEmail.subject, 'Futwork (Bangalore, Pune) Google Leads With Issue', 'Futwork: the subject spells out every region');
      TestAssert_(fwEmail.subject.indexOf('()') === -1, 'Futwork: the subject has no empty brackets');
      TestAssertEqual_(fwEmail.to, FUTWORK_ROUTE_EMAIL_, 'Futwork: the single email goes to FUTWORK_ROUTE_EMAIL_');
      TestAssertEqual_(fwEmail.cc, '', 'Futwork: no Cc');
      TestAssertContains_(fwEmail.htmlBody, 'Regions: Bangalore (2) · Pune (1)', 'Futwork: the top of the email names every region with its lead count');
      TestAssert_(fwEmail.htmlBody.indexOf('Region: Futwork') === -1, 'Futwork: the pseudo-region key is never shown as a region');
      const bangaloreAt = fwEmail.htmlBody.indexOf('Bangalore — 2 leads');
      const puneAt = fwEmail.htmlBody.indexOf('Pune — 1 lead');
      TestAssert_(bangaloreAt !== -1 && puneAt !== -1 && bangaloreAt < puneAt, 'Futwork: each region gets its own band, in region order');
      ['L-FW-PUNE', 'L-FW-BLR1', 'L-FW-BLR2'].forEach(function (id) {
        TestAssertContains_(fwEmail.htmlBody, id, 'Futwork: ' + id + ' is in the single Futwork email');
      });
      TestAssert_(fwEmail.htmlBody.indexOf('L-NOT-FW') === -1, 'Futwork: a non-Futwork lead never appears in the Futwork email');
      const normalFw = fwNew.filter(function (d) { return d.subject.indexOf('Futwork') !== 0; });
      TestAssertEqual_(normalFw.length, 1, 'Futwork: the ordinary RM still gets their own normal email');
      TestAssertContains_(normalFw[0].htmlBody, 'L-NOT-FW', 'Futwork: the ordinary email carries the ordinary lead');
      TestAssert_(['L-FW-PUNE', 'L-FW-BLR1', 'L-FW-BLR2'].every(function (id) { return normalFw[0].htmlBody.indexOf(id) === -1; }), 'Futwork: no Futwork lead leaks into the ordinary email');

      const fwLog = fwSs.getSheetByName('AllIssues_Log');
      const fwLogRows = fwLog.getRange(2, 1, fwLog.getLastRow() - 1, 10).getValues();
      const fwLogRow = fwLogRows.filter(function (r) { return r[2] === 'Futwork'; });
      TestAssertEqual_(fwLogRow.length, 1, 'Futwork: ONE AllIssues_Log row for the single email');
      TestAssertEqual_(fwLogRow[0][1], FUTWORK_REGION_KEY_, 'Futwork: that row is keyed by the Futwork pseudo-region');
      const fwSnapshot = JSON.parse(fwLogRow[0][9]);
      TestAssertEqual_(fwSnapshot.length, 3, 'Futwork: the snapshot holds all three leads');
      TestAssertEqual_(fwSnapshot.map(function (e) { return e.region; }).sort().join(','), 'Bangalore,Bangalore,Pune', 'Futwork: each snapshot entry keeps its REAL region (so later checkpoints can show regions separately)');

      const fwDraftsAfterFirst = TestGmailLog_.drafts.length;
      sendAllIssuesEmails();
      TestAssertEqual_(TestGmailLog_.drafts.length, fwDraftsAfterFirst, 'Futwork: a second run the same day sends nothing new — the single Futwork row satisfies the per-region guard');
    } finally {
      SpreadsheetApp = realSsFw;
    }

    // ---- Email audit F18 (2026-10-07): the call baseline is per LEAD, not per customer ----
    // Two leads of ONE customer (same client_id, different lead_id) with different call_attempts counters. Only the
    // further-progressed lead survives the per-customer collapse (L-SIB-B, Suspect > Not Updated), so the email must show
    // L-SIB-B measured against ITS OWN snapshots: yesterday's 4 -> today's 9 = 5 calls (not behind), and "5 more call attempts
    // since the last check". Keyed by client_id the later sibling snapshot (13) won the lookup, which read as 0 calls today:
    // the lead was labelled "Behind on Today's Calls" and its follow-up said "no new call attempts".
    {
      const f18Header = ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_);
      const f18Snap = function (at, leadId, attempts) {
        return f18Header.map(function (k) {
          if (k === 'snapshot_at') return at;
          if (k === 'snapshot_label') return 'f18';
          if (k === 'lead_id') return leadId;
          if (k === 'client_id') return 'C-SIB';
          if (k === 'call_attempts') return attempts;
          return '';
        });
      };
      const f18Ss = TestMockSpreadsheet_({
        'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
        'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
        // The sibling's snapshot is the LATER one on purpose - under the old client key it is the one that was found.
        'Movement_Log': TestMockSheet_('Movement_Log', [f18Header, f18Snap(TestFixture_hoursAgo_(now, 25), 'L-SIB-B', 4), f18Snap(TestFixture_hoursAgo_(now, 24), 'L-SIB-A', 13)]),
      });
      const f18Created = new Date(win.from.getTime() + 1); // inside the window and >48h old at any time of day
      f18Ss._sheets[monthShort] = TestMockSheet_(monthShort, [banner, header,
        TestFixture_leadRow_(header, { lead_id: 'L-SIB-A', client_id: 'C-SIB', RM: 'Test RM One', current_stage: 'Not Updated', lead_assigned_at: f18Created, call_attempts: 13, last_connect: 'Connected', last_connect_time: TestFixture_hoursAgo_(now, 0.5) }),
        TestFixture_leadRow_(header, { lead_id: 'L-SIB-B', client_id: 'C-SIB', RM: 'Test RM One', current_stage: 'Suspect', lead_assigned_at: f18Created, call_attempts: 9, last_connect: 'Connected', last_connect_time: TestFixture_hoursAgo_(now, 0.5) }),
      ]);
      const realSsF18 = SpreadsheetApp;
      const f18DraftsBefore = TestGmailLog_.drafts.length;
      SpreadsheetApp = { getActiveSpreadsheet: function () { return f18Ss; }, flush: function () {} };
      try {
        sendAllIssuesEmails();
      } finally {
        SpreadsheetApp = realSsF18;
      }
      const f18Drafts = TestGmailLog_.drafts.slice(f18DraftsBefore).filter(function (d) { return d.htmlBody.indexOf('L-SIB-B') !== -1; });
      TestAssertEqual_(f18Drafts.length, 1, 'F18 all-issues email: exactly one email carries the surviving sibling lead');
      const f18Html = f18Drafts[0] ? f18Drafts[0].htmlBody : '';
      TestAssert_(f18Html.indexOf('L-SIB-A') === -1, 'F18 all-issues email: the other sibling lead collapsed away (one row per customer)');
      const f18Row = f18Html.slice(f18Html.indexOf('L-SIB-B'), f18Html.indexOf('</tr>', f18Html.indexOf('L-SIB-B')));
      TestAssertContains_(f18Row, 'Stuck 48h+', 'F18 all-issues email: the lead is measured against its OWN baseline (9 - 4 = 5 calls today), so it is not "Behind on Today\'s Calls" - its issue is Stuck 48h+');
      TestAssert_(f18Row.indexOf("Behind on Today's Calls") === -1, 'F18 all-issues email: …and the sibling\'s higher counter (13) does not make it look behind');
      TestAssertContains_(f18Row, '5 more call attempts', 'F18 all-issues email: the follow-up compares with the lead\'s OWN last snapshot (4 -> 9 = 5 more attempts), not the sibling\'s (13)');
    }

    // ---- 2026-11-02: a customer held by RMs under DIFFERENT managers is listed for each RM, with the pooled call count ----
    {
      const mrSs = TestMockSpreadsheet_({
        'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
        'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
        'Movement_Log': TestMockSheet_('Movement_Log', [['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_)]),
      });
      const mrCreated = new Date(win.from.getTime() + 1); // >48h old: target 10
      mrSs._sheets[monthShort] = TestMockSheet_(monthShort, [banner, header,
        TestFixture_leadRow_(header, { lead_id: 'L-MR-1', client_id: 'C-MR', RM: 'Test RM One', current_stage: 'Suspect', lead_assigned_at: mrCreated, call_attempts: 1 }),
        TestFixture_leadRow_(header, { lead_id: 'L-MR-2', client_id: 'C-MR', RM: 'Test RM Three', current_stage: 'Suspect', lead_assigned_at: mrCreated, call_attempts: 2 }),
      ]);
      const realSsMr = SpreadsheetApp;
      const mrBefore = TestGmailLog_.drafts.length;
      SpreadsheetApp = { getActiveSpreadsheet: function () { return mrSs; }, flush: function () {} };
      try { sendAllIssuesEmails(); } finally { SpreadsheetApp = realSsMr; }
      const mrDrafts = TestGmailLog_.drafts.slice(mrBefore);
      const with1 = mrDrafts.filter(function (d) { return d.htmlBody.indexOf('L-MR-1') !== -1; });
      const with2 = mrDrafts.filter(function (d) { return d.htmlBody.indexOf('L-MR-2') !== -1; });
      TestAssert_(with1.length === 1 && with2.length === 1, 'per-RM listing: both RM copies of one customer are listed (no longer collapsed to one); each goes to its own manager bucket of the RM');
      TestAssert_([with1[0], with2[0]].every(function (d) { return d && d.htmlBody.indexOf('Customer calls so far (all RMs): 3/10') !== -1; }), 'per-RM listing: both show the pooled count of the customer (1 + 2 = 3 of 10)');
    }

    TestAssertOnlyTestEmails_();

    // ---- sendOneAllIssuesEmail_: Gmail-blocked failure path (direct call) ----
    const realGmailApp = GmailApp;
    GmailApp = TestMockGmailApp_({});
    GmailApp.createDraft = function () { return { send: function () { throw new Error('Gmail operation not allowed for this user'); } }; };
    try {
      const logSheet = ensureAllIssuesLogSheet_(ss);
      const failRec = { to: TEST_EMAIL_PRIMARY_, cc: '', bucketLabel: 'Test A1 One', primaryRole: 'A1' };
      const failLeads = [{ lead_id: 'L-FAIL', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Not Updated', followup: 'test' }];
      const result = sendOneAllIssuesEmail_(ss, logSheet, 'Pune', failRec, failLeads, '17 Aug 2026', istDayKeyGs_(now), now, win);
      TestAssert_(!!result && !!result.reason, 'sendOneAllIssuesEmail_: returns a {reason} object instead of throwing when Gmail blocks the send');
      TestAssert_(TestGmailLog_.sent.some(function (e) { return /All-issues email FAILED/.test(e.subject); }), 'sendOneAllIssuesEmail_: fires an ops alert on send failure');
    } finally {
      GmailApp = realGmailApp;
    }

    // ---- sendOneAllIssuesEmail_: a DIFFERENT send error (not "operation
    // not allowed") must ALSO point at Gmail Drafts — real production
    // case: "Exception: Not found" from this exact createDraft().send()
    // chain, which used to get only a bare "Error: ..." with no Drafts
    // guidance at all. ----
    GmailApp = TestMockGmailApp_({});
    GmailApp.createDraft = function () { return { send: function () { throw new Error('Exception: Not found'); } }; };
    try {
      const logSheet2 = ensureAllIssuesLogSheet_(ss);
      const failRec2 = { to: TEST_EMAIL_PRIMARY_, cc: '', bucketLabel: 'Test A1 One', primaryRole: 'A1' };
      const failLeads2 = [{ lead_id: 'L-FAIL2', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Not Updated', followup: 'test' }];
      const result2 = sendOneAllIssuesEmail_(ss, logSheet2, 'Pune', failRec2, failLeads2, '17 Aug 2026', istDayKeyGs_(now), now, win);
      TestAssertContains_(result2.reason, 'Not found', 'sendOneAllIssuesEmail_: a non-"operation not allowed" error is still reported with its own real text');
      TestAssertContains_(result2.reason, 'Gmail Drafts', 'sendOneAllIssuesEmail_: a non-"operation not allowed" error STILL points at Gmail Drafts — createDraft() may have already succeeded even though this specific error text isn\'t the known send-block phrase');
    } finally {
      GmailApp = realGmailApp;
    }

    TestAssertOnlyTestEmails_();

    // ============ 2026-10-05 email audit P1 (docs/_planning/EMAIL_AUDIT.md F3/F4): the send-safety gate ============
    // ---- bad recipients are blocked: nothing sent, nothing logged as sent ----
    ['', 'not-an-email'].forEach(function (badTo) {
      const logSheetB = ensureAllIssuesLogSheet_(ss);
      const rowsBefore = logSheetB.getLastRow();
      const before = TestGmailLog_.drafts.length;
      const resB = sendOneAllIssuesEmail_(ss, logSheetB, 'Pune', { to: badTo, cc: '', bucketLabel: 'Test A1 One', primaryRole: 'A1' },
        [{ lead_id: 'L-BADTO', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Not Updated', followup: 'x' }], '17 Aug 2026', istDayKeyGs_(now), now, win);
      TestAssert_(!!resB && /BLOCKED by the send-safety gate/.test(resB.reason), 'sendOneAllIssuesEmail_: recipient "' + badTo + '" is blocked and reported as not sent');
      TestAssertEqual_(TestGmailLog_.drafts.length, before, 'sendOneAllIssuesEmail_: recipient "' + badTo + '" — nothing reaches the provider');
      TestAssertEqual_(logSheetB.getLastRow(), rowsBefore, 'sendOneAllIssuesEmail_: recipient "' + badTo + '" — no AllIssues_Log row for an email that never went out');
    });

    // ---- email audit P2: the plain-text part lists the leads (it used to be a one-line count stub) ----
    {
      const logSheetP = ensureAllIssuesLogSheet_(ss);
      const before = TestGmailLog_.drafts.length;
      const resP = sendOneAllIssuesEmail_(ss, logSheetP, 'Pune', { to: TEST_EMAIL_PRIMARY_, cc: '', bucketLabel: 'Test A1 One', primaryRole: 'A1' },
        [{ lead_id: 'L-PLAIN-1', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Not Updated', followup: 'call them' },
         { lead_id: 'L-PLAIN-2', RM: 'Test RM Two', TL: 'Test A1 One', status: 'Suspect', issueLabel: "Behind on Today's Calls", followup: undefined }], '17 Aug 2026', istDayKeyGs_(now), now, win);
      TestAssertEqual_(resP, null, 'sendOneAllIssuesEmail_ (P2): a normal bucket sends successfully');
      const dP = TestGmailLog_.drafts[TestGmailLog_.drafts.length - 1];
      TestAssertEqual_(TestGmailLog_.drafts.length, before + 1, 'sendOneAllIssuesEmail_ (P2): exactly one email');
      ['L-PLAIN-1', 'L-PLAIN-2'].forEach(function (id) {
        TestAssert_(dP.htmlBody.indexOf(id) !== -1 && dP.body.indexOf(id) !== -1, 'sendOneAllIssuesEmail_ (P2): ' + id + ' is in BOTH the HTML and the plain-text part');
      });
      TestAssertContains_(dP.body, 'Not Updated', 'sendOneAllIssuesEmail_ (P2): the plain-text part carries the issue');
      TestAssertContains_(dP.body, 'call them', 'sendOneAllIssuesEmail_ (P2): …and the suggested follow-up');
      TestAssert_(dP.body.indexOf('undefined') === -1 && dP.htmlBody.indexOf('undefined') === -1, 'sendOneAllIssuesEmail_ (P2): a lead with no follow-up text renders blank, never "undefined", in either part');
      TestAssertContains_(dP.body, 'Leads with issue for Pune', 'sendOneAllIssuesEmail_ (P2): the plain-text part still opens with the one-line summary');
    }

    // ---- email audit P7 (F10): a retried AllIssues_Log append never lands twice ----
    // Sheets can write the row and THEN time out; the retry used to append a second identical row (a second snapshot of the
    // same email for tomorrow's Checkpoint 1 to merge).
    {
      const logSheetD = ensureAllIssuesLogSheet_(ss);
      const rowsBefore = logSheetD.getLastRow();
      const realAppend = logSheetD.appendRow;
      let appendCalls = 0;
      logSheetD.appendRow = function (values) { appendCalls++; realAppend(values); if (appendCalls === 1) throw new Error('Service Spreadsheets timed out while accessing document'); };
      try {
        const resD = sendOneAllIssuesEmail_(ss, logSheetD, 'Pune', { to: TEST_EMAIL_PRIMARY_, cc: '', bucketLabel: 'Test A1 One', primaryRole: 'A1' },
          [{ lead_id: 'L-P7-DUP', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Not Updated', followup: 'x' }], '17 Aug 2026', istDayKeyGs_(now), now, win);
        TestAssertEqual_(resD, null, 'sendOneAllIssuesEmail_ (append lands then times out): the send still reports success');
        TestAssertEqual_(appendCalls, 1, 'sendOneAllIssuesEmail_ (append lands then times out): the retry does NOT append a second row');
        TestAssertEqual_(logSheetD.getLastRow(), rowsBefore + 1, 'sendOneAllIssuesEmail_ (append lands then times out): exactly ONE new AllIssues_Log row');
      } finally { logSheetD.appendRow = realAppend; }
    }

    // ---- 2026-10-10: the job's first read of AllIssues_Log is retried (the first live run on the Email Ops code crashed on exactly this call - HANDOVER section 8) ----
    {
      const logSheetR = ensureAllIssuesLogSheet_(ss);
      const realLast = logSheetR.getLastRow;
      let lastCalls = 0;
      logSheetR.getLastRow = function () { lastCalls++; if (lastCalls === 1) throw new Error('Service Spreadsheets timed out while accessing document'); return realLast.apply(logSheetR, arguments); };
      let crashed = '';
      try { sendAllIssuesEmails_(); } catch (e) { crashed = String((e && e.message) || e); } finally { logSheetR.getLastRow = realLast; }
      TestAssertEqual_(crashed, '', 'sendAllIssuesEmails_: one Sheets timeout on the first AllIssues_Log read no longer ends the job');
      TestAssert_(lastCalls >= 2, 'sendAllIssuesEmails_: ...the read was retried (' + lastCalls + ' calls)');
    }

    // ---- email audit P9 (F21): the 17:00 job leaves a run record, and a crash is recorded ----
    {
      PropertiesService = TestMockPropertiesService_();
      sendAllIssuesEmails();
      const done = readEmailJobRunGs_('sendAllIssuesEmails');
      TestAssert_(!!done && done.status === 'completed' && done.day === istDayKeyGs_(now), 'run record: the 17:00 job is recorded as completed for today');

      PropertiesService = TestMockPropertiesService_();
      const realReadLeads = readLeadsTab_;
      readLeadsTab_ = function () { throw new Error('simulated platform failure: a server error occurred'); };
      let threw = false;
      try { sendAllIssuesEmails(); } catch (e) { threw = /server error occurred/.test(e.message); } finally { readLeadsTab_ = realReadLeads; }
      TestAssert_(threw, 'run record: a crashing 17:00 job still throws');
      const failed = readEmailJobRunGs_('sendAllIssuesEmails');
      TestAssert_(!!failed && failed.status === 'failed' && /server error occurred/.test(failed.error || ''), 'run record: …and is recorded as failed, with the error');
      PropertiesService = TestMockPropertiesService_();
    }

    // ---- email audit P4 (F5): the 17:00 job takes the script lock; an overlapping job is skipped, and a broken lock fails open ----
    {
      const realLock = LockService;
      const denied = TestMockLockService_({ denyLock: true });
      LockService = denied;
      const before = TestGmailLog_.drafts.length, alertsBefore = TestGmailLog_.sent.length;
      try { sendAllIssuesEmails(); } finally { LockService = realLock; }
      TestAssertEqual_(TestGmailLog_.drafts.length, before, 'sendAllIssuesEmails: while another email job holds the lock it sends nothing');
      TestAssert_(TestGmailLog_.sent.slice(alertsBefore).some(function (e) { return /sendAllIssuesEmails SKIPPED/.test(e.subject); }), 'sendAllIssuesEmails: …and alerts ops that it was skipped');

      const free = TestMockLockService_();
      LockService = free;
      try { sendAllIssuesEmails(); } finally { LockService = realLock; }
      TestAssertEqual_(free._state.tryLockCalls, 1, 'sendAllIssuesEmails: a normal run takes the lock once');
      TestAssertEqual_(free._state.releases, 1, 'sendAllIssuesEmails: …and releases it once');

      // FAIL OPEN: with a broken lock service the job body still runs. A stubbed leads read that throws makes "the body ran"
      // observable: the job's own crash alert fires (plus the "ran WITHOUT its lock" alert), and the error still propagates.
      const realReadLeadsTab = readLeadsTab_;
      readLeadsTab_ = function () { throw new Error('simulated: leads read failed'); };
      LockService = TestMockLockService_({ throwOnTryLock: true });
      const alertsBeforeOpen = TestGmailLog_.sent.length;
      let propagated = false;
      try { sendAllIssuesEmails(); } catch (e) { propagated = /leads read failed/.test(e.message); } finally { LockService = realLock; readLeadsTab_ = realReadLeadsTab; }
      const openAlerts = TestGmailLog_.sent.slice(alertsBeforeOpen);
      TestAssert_(propagated, 'sendAllIssuesEmails (fail open): the job body ran despite the broken lock — its own error propagated');
      TestAssert_(openAlerts.some(function (e) { return /sendAllIssuesEmails crashed/.test(e.subject); }), 'sendAllIssuesEmails (fail open): the job\'s own crash alert fired (the body really ran)');
      TestAssert_(openAlerts.some(function (e) { return /sendAllIssuesEmails ran WITHOUT its overlap lock/.test(e.subject); }), 'sendAllIssuesEmails (fail open): ops is told the job ran without its lock');
    }

    // ---- notifyChLevelIssuesGs_: no leads -> nothing sent, and no ops noise either ----
    {
      const chRms = [{ rmName: 'Test CH Self', chName: 'Test CH Self', chEmail: TEST_EMAIL_CH_, chRole: 'Leadership' }];
      const before = TestGmailLog_.drafts.length, sentBefore = TestGmailLog_.sent.length;
      notifyChLevelIssuesGs_('Pune', chRms, {}, win);
      TestAssertEqual_(TestGmailLog_.drafts.length, before, 'notifyChLevelIssuesGs_: a CH-level entry with NO flagged leads sends nothing — never an empty "0 Leads Flagged" report');
      TestAssertEqual_(TestGmailLog_.sent.length, sentBefore, 'notifyChLevelIssuesGs_: …and skips silently (the first-line empty check, not the safety gate\'s "blocked" alert)');
      notifyChLevelIssuesGs_('Pune', chRms, { 'Test CH Self': [{ lead_id: 'L-CHI', RM: 'Test CH Self', TL: '', status: 'Suspect', issueLabel: 'Not Updated', followup: 'call' }] }, win);
      TestAssertEqual_(TestGmailLog_.drafts.length, before + 1, 'notifyChLevelIssuesGs_: with a flagged lead, it sends one report');
      TestAssertContains_(TestGmailLog_.drafts[TestGmailLog_.drafts.length - 1].htmlBody, 'L-CHI', 'notifyChLevelIssuesGs_: the lead is in the HTML body');
    }

    // ---- CH-level reports (10:00 + 17:00) never carry a role label (subjects show region since 2026-11-23; the per-recipient
    // CH_REPORT_NO_ROLE_* switch and chLevelReportRoleGs_ were removed 2026-12-11 - cleanup plan D4) ----
    {
      const tag = 'CH-level no role: ';
      const chRms = [{ rmName: 'Test City Lead', chName: 'Test City Lead', chEmail: TEST_EMAIL_CH_, chRole: 'City Lead' }];
      const issues = function (id) { return { 'Test City Lead': [{ lead_id: id, RM: 'Test City Lead', TL: '', status: 'Suspect', issueLabel: 'Not Updated', followup: 'call' }] }; };
      const night = function (id) { return { 'Test City Lead': [{ lead_id: id, RM: 'Test City Lead', TL: '', status: 'Suspect', followup: 'call' }] }; };
      const noRole = function (t) { return String(t || '').replace(/Test City Lead/g, '').indexOf('City Lead') === -1; };
      const both = function (n) {
        PropertiesService = TestMockPropertiesService_();
        const d0 = TestGmailLog_.drafts.length;
        notifyChLevelIssuesGs_('Pune', chRms, issues('L-NR-I' + n), win);
        notifyChLevelLeadsGs_('Pune', chRms, night('L-NR-O' + n), 'test date');
        return TestGmailLog_.drafts.slice(d0);
      };
      try {
        const a = both(1);
        TestAssertEqual_(a.length, 2, tag + 'both reports sent');
        TestAssertEqual_(a[0].subject.indexOf('Test City Lead (Pune) Google Leads With Issue'), 0, tag + '17:00 subject: name (region), no "(City Lead)"');
        TestAssertContains_(a[1].subject, '(Test City Lead) Pune Google Overnight Leads', tag + '10:00 subject: name, no " - City Lead"');
        TestAssert_(a.every(function (d) { return [d.subject, d.htmlBody, d.body].every(noRole); }), tag + 'no role label in subject, HTML or plain body of either report');
        TEST_MODE_OVERRIDE_EMAIL_ = TEST_EMAIL_SECONDARY_;
        const c = both(3);
        TestAssert_(c.length === 2 && c.every(function (d) { return d.to === TEST_EMAIL_SECONDARY_ && noRole(d.subject); }), tag + 'TEST MODE: sent to the override, role hidden because the real recipient matches');
      } finally {
        TEST_MODE_OVERRIDE_EMAIL_ = '';
        PropertiesService = TestMockPropertiesService_();
      }
    }

    // ---- 2026-11-25 (user request): ONE CH-level report per person per run, all their regions in it ----
    {
      const tag = 'CH-level one email per person: ';
      const chRms = [{ rmName: 'Test CH Multi', chName: 'Test CH Multi', chEmail: TEST_EMAIL_CH_, chRole: 'Cluster Head' }];
      const flagged = function (id) { return { 'Test CH Multi': [{ lead_id: id, RM: 'Test CH Multi', TL: '', status: 'Suspect', issueLabel: 'Not Updated', followup: 'Assign it' }] }; };
      const night = function (id) { return { 'Test CH Multi': [{ lead_id: id, RM: 'Test CH Multi', TL: '', status: 'Suspect', followup: 'Assign it' }] }; };
      try {
        // 17:00 issues report: two regions in one run -> one email
        PropertiesService = TestMockPropertiesService_();
        let d0 = TestGmailLog_.drafts.length;
        chLevelBufferStartGs_();
        notifyChLevelIssuesGs_('Bangalore', chRms, flagged('L-MR-B'), win);
        notifyChLevelIssuesGs_('Hyderabad', chRms, flagged('L-MR-H'), win);
        TestAssertEqual_(TestGmailLog_.drafts.length, d0, tag + 'nothing is sent while the run is still collecting');
        chLevelBufferFlushGs_();
        let sent = TestGmailLog_.drafts.slice(d0);
        TestAssertEqual_(sent.length, 1, tag + '17:00: two regions -> ONE email');
        TestAssertEqual_(sent[0].subject.indexOf('Test CH Multi (Bangalore, Hyderabad) Google Leads With Issue'), 0, tag + '17:00 subject lists both regions');
        TestAssert_(sent[0].body.indexOf('L-MR-B') !== -1 && sent[0].body.indexOf('L-MR-H') !== -1, tag + '17:00: both regions\' leads are in the one email');
        TestAssert_(sent[0].body.indexOf('Test CH Multi — Bangalore') !== -1 && sent[0].body.indexOf('Test CH Multi — Hyderabad') !== -1, tag + '17:00: leads grouped under their region');
        TestAssert_(wasChReportSentTodayGs_(CH_REPORT_KINDS_.allIssues, 'Bangalore', 'Test CH Multi') && wasChReportSentTodayGs_(CH_REPORT_KINDS_.allIssues, 'Hyderabad', 'Test CH Multi'), tag + '17:00: both regions are marked sent for today');
        // a second run the same day sends nothing again
        d0 = TestGmailLog_.drafts.length;
        chLevelBufferStartGs_();
        notifyChLevelIssuesGs_('Bangalore', chRms, flagged('L-MR-B2'), win);
        chLevelBufferFlushGs_();
        TestAssertEqual_(TestGmailLog_.drafts.length, d0, tag + '17:00: once a day per region still holds');

        // one region only -> exactly the old single-region shape
        PropertiesService = TestMockPropertiesService_();
        d0 = TestGmailLog_.drafts.length;
        chLevelBufferStartGs_();
        notifyChLevelIssuesGs_('Thane', chRms, flagged('L-MR-T'), win);
        chLevelBufferFlushGs_();
        sent = TestGmailLog_.drafts.slice(d0);
        TestAssert_(sent.length === 1 && sent[0].subject.indexOf('Test CH Multi (Thane) Google Leads With Issue') === 0 && sent[0].body.indexOf('— Thane') === -1, tag + 'one region: same subject and headings as before');

        // 10:00 overnight report: two regions -> one email
        PropertiesService = TestMockPropertiesService_();
        d0 = TestGmailLog_.drafts.length;
        chLevelBufferStartGs_();
        notifyChLevelLeadsGs_('Bangalore', chRms, night('L-MO-B'), 'test date');
        notifyChLevelLeadsGs_('Hyderabad', chRms, night('L-MO-H'), 'test date');
        chLevelBufferFlushGs_();
        sent = TestGmailLog_.drafts.slice(d0);
        TestAssertEqual_(sent.length, 1, tag + '10:00: two regions -> ONE email');
        TestAssertEqual_(sent[0].subject, '(Test CH Multi) Bangalore, Hyderabad Google Overnight Leads - test date', tag + '10:00 subject lists both regions');

        // no open buffer (a direct call) -> sends at once, as before
        PropertiesService = TestMockPropertiesService_();
        d0 = TestGmailLog_.drafts.length;
        notifyChLevelIssuesGs_('Pune', chRms, flagged('L-MR-P'), win);
        TestAssertEqual_(TestGmailLog_.drafts.length, d0 + 1, tag + 'a direct call with no run open still sends straight away');
      } finally {
        CH_LEVEL_REPORT_BUFFER_ = null;
        PropertiesService = TestMockPropertiesService_();
      }
    }

    // ---- 2026-11-25: the calls count goes AFTER the follow-up's action (the email bolds the first sentence) ----
    TestAssertEqual_(followupWithAfterActionGs_('Call again in 2-3 days. Last spoke 25 Nov.', 'Customer calls so far (all RMs): 7/10.'),
      'Call again in 2-3 days. Customer calls so far (all RMs): 7/10. Last spoke 25 Nov.', 'calls count: after the action');
    TestAssertEqual_(followupWithAfterActionGs_('Call now', 'X.'), 'Call now X.', 'calls count: no sentence break -> appended');
    TestAssertEqual_(followupCellHtmlGs_(followupWithAfterActionGs_('Call again before 7 pm. Reason.', 'Customer calls so far (all RMs): 3/5.')).indexOf('<b>Call again before 7 pm.</b>'), 0,
      'calls count: the bold stays on the action');

    // ---- 2026-11-26 (user request): per-project reports (Danube Dubai Event, Vir Codename Opportunity) ----
    {
      const tag = 'project report: ';
      const savedProjects = PROJECT_REPORTS_GS_.slice();
      const savedIssue = primaryIssueGs_, savedFlags = computeSlaFlags_, savedTest = TEST_MODE_OVERRIDE_EMAIL_;
      const savedGmail = typeof Gmail === 'undefined' ? undefined : Gmail;
      try {
        PROJECT_REPORTS_GS_.length = 0;
        PROJECT_REPORTS_GS_.push({ project: 'Test Project One', to: TEST_EMAIL_PRIMARY_, cc: TEST_EMAIL_SECONDARY_ + ', ' + TEST_EMAIL_CH_ });
        TEST_MODE_OVERRIDE_EMAIL_ = '';
        PropertiesService = TestMockPropertiesService_();
        Gmail = TestMockGmailAdvanced_();
        const now = new Date();
        const header = TestFixture_leadsHeader_();
        const colIndex = buildColIndex_(header);
        const mk = function (o) { return header.map(function (k) { return o[k] !== undefined ? o[k] : ''; }); };
        const at = TestFixture_hoursAgo_(now, 2);
        const dataRows = [
          mk({ lead_id: 'L-PR-1', client_id: 'C-PR-1', RM: 'Any RM', project: 'Test Project One', lead_assigned_at: at, group_source: 'meta', source_bucket: 'Non-UTM', current_stage: 'Suspect' }),
          mk({ lead_id: 'L-PR-2', client_id: 'C-PR-2', RM: 'Other RM', project: 'test project one ', lead_assigned_at: at, group_source: 'google', source_bucket: 'Search', current_stage: 'Suspect' }),
          mk({ lead_id: 'L-PR-3', client_id: 'C-PR-3', RM: 'Any RM', project: 'Another Project', lead_assigned_at: at, group_source: 'meta', source_bucket: 'Non-UTM', current_stage: 'Suspect' }),
          mk({ lead_id: 'L-PR-4', client_id: 'C-PR-4', RM: 'Any RM', project: 'Test Project One', lead_assigned_at: at, group_source: 'portal', source_bucket: 'Non-UTM', current_stage: 'Suspect', closing_reason: 'Not Interested' }),
          mk({ lead_id: 'L-PR-5', client_id: 'C-PR-5', RM: 'Any RM', project: 'Test Project One', lead_assigned_at: TestFixture_daysAgo_(now, 9), group_source: 'meta', source_bucket: 'Non-UTM', current_stage: 'Suspect' }),
        ];
        const ctx = { dataRows: dataRows, colIndex: colIndex, now: now, win: { from: TestFixture_hoursAgo_(now, 12), to: now }, baselineMap: {}, lastSnapshotMap: {}, ledger: null };

        // 10:00: one email per project, its own To/Cc, every source, only this project, open, in the window.
        let d0 = TestGmailLog_.drafts.length;
        sendProjectReportsGs_('overnight', ctx);
        let sent = TestGmailLog_.drafts.slice(d0);
        TestAssertEqual_(sent.length, 1, tag + '10:00: one email for the project');
        TestAssert_(sent.length === 1 && sent[0].subject.indexOf('Test Project One - Overnight Leads - ') === 0, tag + '10:00 subject (got: ' + (sent[0] && sent[0].subject) + ')');
        TestAssert_(sent.length === 1 && String(sent[0].to).indexOf(TEST_EMAIL_PRIMARY_) !== -1 && String(sent[0].cc).indexOf(TEST_EMAIL_SECONDARY_) !== -1 && String(sent[0].cc).indexOf(TEST_EMAIL_CH_) !== -1,
          tag + 'To and Cc are the project\'s own');
        const body = sent.length ? sent[0].body : '';
        TestAssert_(body.indexOf('L-PR-1') !== -1 && body.indexOf('L-PR-2') !== -1, tag + 'every source of the project is in (Meta and Google Search), project name matched case-insensitively');
        TestAssert_(body.indexOf('L-PR-3') === -1 && body.indexOf('L-PR-4') === -1 && body.indexOf('L-PR-5') === -1, tag + 'other projects, closed leads and leads outside the window are left out');
        d0 = TestGmailLog_.drafts.length;
        sendProjectReportsGs_('overnight', ctx);
        TestAssertEqual_(TestGmailLog_.drafts.length, d0, tag + 'once a day');

        // 13:00: reply in the 10:00 thread, only the untouched leads (L-PR-1 got a comment).
        const touched = dataRows.map(function (r) { return r.slice(); });
        touched[0][colIndex.internal_status_comments] = 'Any RM: [Call Connected] wants 2bhk - 2026-11-26 11:00';
        const r0 = TestGmailLog_.threadReplies.length;
        sendProjectFollowupsGs_({ dataRows: touched, colIndex: colIndex, now: now, baselineMap: {}, lastSnapshotMap: {}, ledger: null });
        const replies = TestGmailLog_.threadReplies.slice(r0);
        TestAssert_(replies.length === 1 && replies[0].threadId === sent[0]._threadId, tag + '13:00: one reply, in the 10:00 thread');
        const mime = replies.length ? TestOE_decodeRawMime_(replies[0].raw) : '';
        TestAssert_(mime.indexOf('L-PR-2') !== -1 && mime.indexOf('L-PR-1') === -1, tag + '13:00: only the untouched lead is listed');
        TestAssert_(/\r\nCc: [^\r\n]*snehil\.chhimwal\+test2@gmail\.com/.test(mime), tag + '13:00: the reply keeps the project\'s Cc');

        // 17:00: only flagged leads (stubbed: L-PR-2 flagged).
        computeSlaFlags_ = function (row, ci) { return { leadId: getVal_(row, ci, 'lead_id') }; };
        primaryIssueGs_ = function (f) { return f.leadId === 'L-PR-2' ? { key: 'notUpdated', label: 'Not Updated' } : null; };
        d0 = TestGmailLog_.drafts.length;
        sendProjectReportsGs_('issues', ctx);
        sent = TestGmailLog_.drafts.slice(d0);
        TestAssert_(sent.length === 1 && sent[0].subject.indexOf('Test Project One - Leads With Issue (') === 0, tag + '17:00: one email, its own subject');
        TestAssert_(sent.length === 1 && sent[0].body.indexOf('L-PR-2') !== -1 && sent[0].body.indexOf('L-PR-1') === -1 && sent[0].body.indexOf('Not Updated') !== -1,
          tag + '17:00: only the flagged lead, with its issue');
        PropertiesService = TestMockPropertiesService_();
        primaryIssueGs_ = function () { return null; };
        d0 = TestGmailLog_.drafts.length;
        sendProjectReportsGs_('issues', ctx);
        TestAssertEqual_(TestGmailLog_.drafts.length, d0, tag + '17:00: nothing flagged -> no email');
        // Pre Sales only (Vir): leads of RMs outside the Pre Sales team are left out; without RM_Hierarchy nothing is sent.
        PropertiesService = TestMockPropertiesService_();
        PROJECT_REPORTS_GS_[0].preSalesOnly = true;
        const hier = { byRmNameLower: {
          'any rm': { team: 'Pre Sales', role: 'S1', tl: '', tm: '', rh: '', ch: '', email: '' },
          'other rm': { team: 'Western', role: 'S1', tl: '', tm: '', rh: '', ch: '', email: '' } } };
        primaryIssueGs_ = function () { return { key: 'notUpdated', label: 'Not Updated' }; };
        d0 = TestGmailLog_.drafts.length;
        sendProjectReportsGs_('issues', Object.assign({}, ctx, { hierarchyData: hier }));
        sent = TestGmailLog_.drafts.slice(d0);
        TestAssert_(sent.length === 1 && sent[0].body.indexOf('L-PR-1') !== -1 && sent[0].body.indexOf('L-PR-2') === -1 && sent[0].body.indexOf('Pre Sales team only') !== -1,
          tag + 'Pre Sales only: the Western RM\'s lead is left out');
        PropertiesService = TestMockPropertiesService_();
        d0 = TestGmailLog_.drafts.length;
        sendProjectReportsGs_('issues', ctx);
        TestAssertEqual_(TestGmailLog_.drafts.length, d0, tag + 'Pre Sales only without RM_Hierarchy -> nothing sent (never every RM)');
        TestAssert_(savedProjects.some(function (x) { return x.project === 'Vir Codename Opportunity' && x.preSalesOnly === true; }) &&
          savedProjects.some(function (x) { return x.project === 'Danube Dubai Event' && !x.preSalesOnly; }), tag + 'Vir is Pre Sales only, Danube is every RM');
        // The real configuration: the two projects the user asked for, with their own recipients.
        TestAssertEqual_(savedProjects.map(function (x) { return x.project + ' -> ' + x.to; }).join(' | '),
          'Danube Dubai Event -> shantanu.patil@homesfy.in | Vir Codename Opportunity -> snehil.chhimwal@homesfy.in', tag + 'configured projects and recipients');
      } finally {
        PROJECT_REPORTS_GS_.length = 0; savedProjects.forEach(function (x) { PROJECT_REPORTS_GS_.push(x); });
        primaryIssueGs_ = savedIssue; computeSlaFlags_ = savedFlags; TEST_MODE_OVERRIDE_EMAIL_ = savedTest; Gmail = savedGmail;
        PropertiesService = TestMockPropertiesService_();
      }
    }

    // ---- 2026-11-25 (user request, Akash A Ugale only): his team's other-source report, its own email ----
    {
      const tag = 'team other-source: ';
      const savedPeople = TEAM_OTHER_SOURCES_PEOPLE_GS_.slice();
      const savedIssue = primaryIssueGs_, savedFlags = computeSlaFlags_, savedTest = TEST_MODE_OVERRIDE_EMAIL_;
      try {
        // Team = the person, rows sharing their email, and everyone whose TL / TM / RH chain reaches them.
        const rows = {
          'test team lead': { role: 'TM', tl: '', tm: '', rh: '', email: TEST_EMAIL_PRIMARY_ },
          'test team lead alias': { role: 'A1', tl: '', tm: '', rh: '', email: TEST_EMAIL_PRIMARY_ },
          'test a1': { role: 'A1', tl: '', tm: 'Test Team Lead', rh: '', email: TEST_EMAIL_SECONDARY_ },
          'test s1': { role: 'S1', tl: 'Test A1', tm: '', rh: '', email: '' },
          'test outsider': { role: 'S1', tl: 'Someone Else', tm: '', rh: '', email: '' },
        };
        const team = teamOtherMembersGs_(rows, 'Test Team Lead');
        TestAssertEqual_(Object.keys(team).sort().join(','), 'test a1,test s1,test team lead,test team lead alias', tag + 'team = person + same-email row + whole TL/TM chain');
        TestAssert_(!isTeamOtherSourceGs_('google', 'Search') && !isTeamOtherSourceGs_('Google', 'Non-UTM') && isTeamOtherSourceGs_('google', 'Discovery') && isTeamOtherSourceGs_('meta', 'Non-UTM'),
          tag + 'every source except Google Search / Google Non-UTM');
        TestAssertEqual_([teamOtherSourceLabelGs_('google', 'Discovery'), teamOtherSourceLabelGs_('meta', 'Non-UTM'), teamOtherSourceLabelGs_('sms', 'Non-UTM')].join('|'),
          'Google Discovery|Meta|SMS', tag + 'source labels');

        // Whole send: only the team's open other-source leads in the window; one email a day; To the person only.
        TEAM_OTHER_SOURCES_PEOPLE_GS_.length = 0; TEAM_OTHER_SOURCES_PEOPLE_GS_.push('Test Team Lead');
        TEST_MODE_OVERRIDE_EMAIL_ = '';
        PropertiesService = TestMockPropertiesService_();
        const now = new Date();
        const header = TestFixture_leadsHeader_();
        const colIndex = buildColIndex_(header);
        const mk = function (o) { return header.map(function (k) { return o[k] !== undefined ? o[k] : ''; }); };
        const at = TestFixture_hoursAgo_(now, 2);
        const dataRows = [
          mk({ lead_id: 'L-TO-1', client_id: 'C-TO-1', RM: 'Test A1', lead_assigned_at: at, group_source: 'meta', source_bucket: 'Non-UTM', current_stage: 'Suspect' }),
          mk({ lead_id: 'L-TO-2', client_id: 'C-TO-2', RM: 'Test A1', lead_assigned_at: at, group_source: 'google', source_bucket: 'Search', current_stage: 'Suspect' }),
          mk({ lead_id: 'L-TO-3', client_id: 'C-TO-3', RM: 'Test Outsider', lead_assigned_at: at, group_source: 'meta', source_bucket: 'Non-UTM', current_stage: 'Suspect' }),
          mk({ lead_id: 'L-TO-4', client_id: 'C-TO-4', RM: 'test s1', lead_assigned_at: at, group_source: 'portal', source_bucket: 'Non-UTM', current_stage: 'Suspect', closing_reason: 'Not Interested' }),
          mk({ lead_id: 'L-TO-5', client_id: 'C-TO-5', RM: 'Test S1', lead_assigned_at: at, group_source: 'google', source_bucket: 'Discovery', current_stage: 'Not Updated' }),
          mk({ lead_id: 'L-TO-6', client_id: 'C-TO-6', RM: 'Test S1', lead_assigned_at: TestFixture_daysAgo_(now, 9), group_source: 'meta', source_bucket: 'Non-UTM', current_stage: 'Suspect' }),
        ];
        const win = { from: TestFixture_hoursAgo_(now, 12), to: now };
        const ctx = { dataRows: dataRows, colIndex: colIndex, now: now, win: win, hierarchyData: { byRmNameLower: rows }, baselineMap: {}, lastSnapshotMap: {}, ledger: null };
        let d0 = TestGmailLog_.drafts.length;
        sendTeamOtherSourcesReportsGs_('overnight', ctx);
        let sent = TestGmailLog_.drafts.slice(d0);
        TestAssertEqual_(sent.length, 1, tag + '10:00: one email');
        TestAssert_(sent.length === 1 && sent[0].subject.indexOf('(Test Team Lead) Team Other-Source Overnight Leads - ') === 0, tag + '10:00 subject (got: ' + (sent[0] && sent[0].subject) + ')');
        TestAssert_(sent.length === 1 && String(sent[0].to).indexOf(TEST_EMAIL_PRIMARY_) !== -1 && !sent[0].cc, tag + 'To the person only, no Cc');
        const body = sent.length ? sent[0].body : '';
        TestAssert_(body.indexOf('L-TO-1') !== -1 && body.indexOf('L-TO-5') !== -1, tag + 'team Meta + Google Discovery leads are in');
        TestAssert_(body.indexOf('L-TO-2') === -1 && body.indexOf('L-TO-3') === -1 && body.indexOf('L-TO-4') === -1 && body.indexOf('L-TO-6') === -1,
          tag + 'Google Search, outsiders, closed leads and leads outside the window are left out');
        d0 = TestGmailLog_.drafts.length;
        sendTeamOtherSourcesReportsGs_('overnight', ctx);
        TestAssertEqual_(TestGmailLog_.drafts.length, d0, tag + 'once a day');

        // 13:00: a reply in the 10:00 thread with only the leads untouched since 10:00 (L-TO-1 got a comment; L-TO-5 did not).
        const morningThread = sent.length ? sent[0]._threadId : '';
        const savedGmail = typeof Gmail === 'undefined' ? undefined : Gmail;
        Gmail = TestMockGmailAdvanced_();
        try {
          const touched = dataRows.map(function (r) { return r.slice(); });
          touched[0][colIndex.internal_status_comments] = 'Test A1: [Call Connected] wants 2bhk - 2026-11-25 11:00';
          const r0 = TestGmailLog_.threadReplies.length;
          sendTeamOtherFollowupsGs_({ dataRows: touched, colIndex: colIndex, now: now, baselineMap: {}, lastSnapshotMap: {}, ledger: null });
          const replies = TestGmailLog_.threadReplies.slice(r0);
          TestAssertEqual_(replies.length, 1, tag + '13:00: one threaded reply');
          TestAssert_(replies.length === 1 && replies[0].threadId === morningThread, tag + '13:00: in the 10:00 email\'s thread');
          const mime = replies.length ? TestOE_decodeRawMime_(replies[0].raw) : '';
          TestAssert_(mime.indexOf('L-TO-5') !== -1 && mime.indexOf('L-TO-1') === -1, tag + '13:00: only the untouched lead is listed');
          const r1 = TestGmailLog_.threadReplies.length;
          sendTeamOtherFollowupsGs_({ dataRows: touched, colIndex: colIndex, now: now, baselineMap: {}, lastSnapshotMap: {}, ledger: null });
          TestAssertEqual_(TestGmailLog_.threadReplies.length, r1, tag + '13:00: once a day');
          // everything handled -> no reply at all
          PropertiesService = TestMockPropertiesService_();
          teamOtherSaveMorningGs_('Test Team Lead', { day: istDayKeyGs_(now), threadId: morningThread, to: TEST_EMAIL_PRIMARY_, subject: 's',
            leads: [{ lead_id: 'L-TO-1', RM: 'Test A1', source: 'Meta', h: 'old-fingerprint' }] });
          const r2 = TestGmailLog_.threadReplies.length, d2 = TestGmailLog_.drafts.length;
          sendTeamOtherFollowupsGs_({ dataRows: touched, colIndex: colIndex, now: now, baselineMap: {}, lastSnapshotMap: {}, ledger: null });
          TestAssert_(TestGmailLog_.threadReplies.length === r2 && TestGmailLog_.drafts.length === d2, tag + '13:00: every lead handled -> no reply');
          // no 10:00 email today -> nothing
          PropertiesService = TestMockPropertiesService_();
          sendTeamOtherFollowupsGs_({ dataRows: touched, colIndex: colIndex, now: now, baselineMap: {}, lastSnapshotMap: {}, ledger: null });
          TestAssertEqual_(TestGmailLog_.threadReplies.length, r2, tag + '13:00: no 10:00 email today -> no reply');
        } finally {
          Gmail = savedGmail;
          PropertiesService = TestMockPropertiesService_();
        }

        // 17:00: only leads with an SLA issue (the issue check is stubbed here: L-TO-5 flagged, L-TO-1 not).
        computeSlaFlags_ = function (row, ci) { return { leadId: getVal_(row, ci, 'lead_id') }; };
        primaryIssueGs_ = function (f) { return f.leadId === 'L-TO-5' ? { key: 'notUpdated', label: 'Not Updated' } : null; };
        d0 = TestGmailLog_.drafts.length;
        sendTeamOtherSourcesReportsGs_('issues', ctx);
        sent = TestGmailLog_.drafts.slice(d0);
        TestAssert_(sent.length === 1 && sent[0].subject.indexOf('Test Team Lead (Team) Other-Source Leads With Issue (') === 0, tag + '17:00: one email, its own subject');
        TestAssert_(sent.length === 1 && sent[0].body.indexOf('L-TO-5') !== -1 && sent[0].body.indexOf('L-TO-1') === -1 && sent[0].body.indexOf('Not Updated') !== -1,
          tag + '17:00: only the flagged lead, with its issue');
        // nothing flagged -> no email at all
        PropertiesService = TestMockPropertiesService_();
        primaryIssueGs_ = function () { return null; };
        d0 = TestGmailLog_.drafts.length;
        sendTeamOtherSourcesReportsGs_('issues', ctx);
        TestAssertEqual_(TestGmailLog_.drafts.length, d0, tag + '17:00: nothing flagged -> no email');
      } finally {
        TEAM_OTHER_SOURCES_PEOPLE_GS_.length = 0; savedPeople.forEach(function (p) { TEAM_OTHER_SOURCES_PEOPLE_GS_.push(p); });
        primaryIssueGs_ = savedIssue; computeSlaFlags_ = savedFlags; TEST_MODE_OVERRIDE_EMAIL_ = savedTest;
        PropertiesService = TestMockPropertiesService_();
      }
    }

    // ---- email audit P10 (F11): the CH-level issues report goes once a day per region + CH ----
    {
      const chRms = [{ rmName: 'Test CH Self', chName: 'Test CH Self', chEmail: TEST_EMAIL_CH_, chRole: 'Leadership' }];
      const flagged = function (id) { return { 'Test CH Self': [{ lead_id: id, RM: 'Test CH Self', TL: '', status: 'Suspect', issueLabel: 'Not Updated', followup: 'call' }] }; };
      PropertiesService = TestMockPropertiesService_();
      const before = TestGmailLog_.drafts.length;
      notifyChLevelIssuesGs_('Pune', chRms, flagged('L-P10-I1'), win);
      notifyChLevelIssuesGs_('Pune', chRms, flagged('L-P10-I1'), win);
      TestAssertEqual_(TestGmailLog_.drafts.length, before + 1, 'CH issues report once a day: the same region + CH is reported once, not on every call');
      notifyChLevelIssuesGs_('Thane', chRms, flagged('L-P10-I2'), win);
      TestAssertEqual_(TestGmailLog_.drafts.length, before + 2, 'CH issues report once a day: a different region still gets its report');
      // Tracked separately from the 10:00 overnight report: having sent that one does not suppress this one.
      PropertiesService = TestMockPropertiesService_();
      markChReportSentGs_(CH_REPORT_KINDS_.overnight, 'Pune', 'Test CH Self');
      const beforeSep = TestGmailLog_.drafts.length;
      notifyChLevelIssuesGs_('Pune', chRms, flagged('L-P10-I3'), win);
      TestAssertEqual_(TestGmailLog_.drafts.length, beforeSep + 1, 'CH issues report once a day: the 10:00 overnight report having gone out does not suppress the 17:00 issues report');

      // A failed send is not recorded.
      PropertiesService = TestMockPropertiesService_();
      const realGmailApp = GmailApp;
      GmailApp = TestMockGmailApp_({});
      GmailApp.createDraft = function () { return { send: function () { throw new Error('Gmail operation not allowed for this user'); } }; };
      try { notifyChLevelIssuesGs_('Pune', chRms, flagged('L-P10-I4'), win); } finally { GmailApp = realGmailApp; }
      const beforeRetry = TestGmailLog_.drafts.length;
      notifyChLevelIssuesGs_('Pune', chRms, flagged('L-P10-I4'), win);
      TestAssertEqual_(TestGmailLog_.drafts.length, beforeRetry + 1, 'CH issues report once a day: a send that failed is retried by the next call');

      // End to end: a region whose ONLY flagged lead is CH-held, two runs of the 17:00 job -> ONE report.
      PropertiesService = TestMockPropertiesService_();
      const ssCh = TestMockSpreadsheet_({
        'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
        'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
      });
      ssCh._sheets[monthShort] = TestMockSheet_(monthShort, [banner, header,
        TestFixture_leadRow_(header, { lead_id: 'L-P10-CHONLY', client_id: 'C-P10-CHONLY', RM: 'Test CH Self', lead_assigned_at: now, rm_is_active: false })]);
      const realSsCh = SpreadsheetApp;
      SpreadsheetApp = { getActiveSpreadsheet: function () { return ssCh; }, flush: function () {} };
      try {
        const beforeJob = TestGmailLog_.drafts.length;
        sendAllIssuesEmails();
        const mine = function () { return TestGmailLog_.drafts.slice(beforeJob).filter(function (d) { return d.htmlBody.indexOf('L-P10-CHONLY') !== -1; }); };
        TestAssertEqual_(mine().length, 1, '17:00 CH-only region: the first run sends the CH-level report');
        TestAssertEqual_(ssCh.getSheetByName('AllIssues_Log').getLastRow(), 1, '17:00 CH-only region: …and writes no AllIssues_Log row (so the region guard cannot see it)');
        sendAllIssuesEmails();
        TestAssertEqual_(mine().length, 1, '17:00 CH-only region: a same-day RE-RUN does not send the CH-level report a second time');
      } finally { SpreadsheetApp = realSsCh; }
      PropertiesService = TestMockPropertiesService_();
    }

    // ============ Code audit 2026-10-13 (AI-*/EI-* findings for this file) ============
    {
      const realSsAudit = SpreadsheetApp;
      const freshSs = function (leadRows) {
        const s = TestMockSpreadsheet_({
          'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
          'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
        });
        s._sheets[monthShort] = TestMockSheet_(monthShort, [banner, header].concat(leadRows));
        return s;
      };
      const useSs = function (s) { SpreadsheetApp = { getActiveSpreadsheet: function () { return s; }, flush: function () {} }; };
      try {
        // ---- AI-3: the "already sent today" guard also reads Email_Ledger ----
        PropertiesService = TestMockPropertiesService_();
        const ai3 = freshSs([TestFixture_leadRow_(header, { lead_id: 'L-AI3', client_id: 'C-AI3', RM: 'Test RM One', region: 'Pune', lead_assigned_at: now, rm_is_active: false })]);
        useSs(ai3);
        const ai3Mine = function (from) { return TestGmailLog_.drafts.slice(from).filter(function (d) { return d.htmlBody.indexOf('L-AI3') !== -1; }).length; };
        const ai3Start = TestGmailLog_.drafts.length;
        sendAllIssuesEmails();
        TestAssertEqual_(ai3Mine(ai3Start), 1, 'AI-3: the first run sends the bucket');
        // The AllIssues_Log append is lost (it failed, or the run died right after the send): only the ledger knows.
        const ai3Log = ai3.getSheetByName('AllIssues_Log');
        ai3Log.deleteRows(2, ai3Log.getLastRow() - 1);
        const ai3Again = TestGmailLog_.drafts.length;
        sendAllIssuesEmails();
        TestAssertEqual_(ai3Mine(ai3Again), 0, 'AI-3: with no AllIssues_Log row but an ACCEPTED ledger row today, a same-day re-run does NOT re-send the region');
        const ai3Ledger = ai3.getSheetByName('Email_Ledger');
        const statusCol = EMAIL_LEDGER_HEADERS_.indexOf('status') + 1;
        const setStatus = function (st) {
          for (let r = 2; r <= ai3Ledger.getLastRow(); r++) {
            if (ai3Ledger.getRange(r, 3, 1, 1).getValue() === EMAIL_LEDGER_JOB_ALL_ISSUES_) ai3Ledger.getRange(r, statusCol, 1, 1).setValues([[st]]);
          }
        };
        ['ATTEMPTING', 'UNCONFIRMED'].forEach(function (st) {
          setStatus(st);
          const b = TestGmailLog_.drafts.length;
          sendAllIssuesEmails();
          TestAssertEqual_(ai3Mine(b), 0, 'AI-3: a ledger row left ' + st + ' (it may have been delivered) also blocks the re-send');
        });
        setStatus('FAILED');
        const ai3Failed = TestGmailLog_.drafts.length;
        sendAllIssuesEmails();
        TestAssertEqual_(ai3Mine(ai3Failed), 1, 'AI-3: a FAILED ledger row (nothing went out) does not block the re-run');

        // ---- EI-13: an empty Leads tab alerts ops instead of looking like a quiet day ----
        useSs(freshSs([]));
        const ei13Before = TestGmailLog_.sent.length;
        sendAllIssuesEmails();
        TestAssert_(TestGmailLog_.sent.slice(ei13Before).some(function (e) { return /Leads tab has NO data rows/.test(e.subject); }), 'EI-13: a Leads tab with zero data rows produces an ops alert');

        // ---- AI-1 + EI-2: the "Leads NOT sent" report uses the 17:00 wording, and a recovery run does not repeat it ----
        PropertiesService = TestMockPropertiesService_();
        const longId = 'L-' + new Array(110).join('9'); // over 100 characters: left out of the email as defective (EmailLedger.gs)
        const ai1 = freshSs([
          TestFixture_leadRow_(header, { lead_id: 'L-AI1-OK', client_id: 'C-AI1-OK', RM: 'Test RM One', region: 'Pune', lead_assigned_at: now, rm_is_active: false }),
          TestFixture_leadRow_(header, { lead_id: longId, client_id: 'C-AI1-LONG', RM: 'Test RM One', region: 'Pune', lead_assigned_at: now, rm_is_active: false }),
        ]);
        useSs(ai1);
        const reports = function (from) { return TestGmailLog_.sent.slice(from).filter(function (e) { return /Leads NOT sent/.test(e.subject); }); };
        const ai1Before = TestGmailLog_.sent.length;
        sendAllIssuesEmails();
        const firstReports = reports(ai1Before);
        TestAssertEqual_(firstReports.length, 1, 'AI-1: the first run reports the left-out lead once');
        TestAssertContains_(firstReports[0] ? firstReports[0].htmlBody : '', '17:00 All-Issues', 'EI-2: the 17:00 "Leads NOT sent" report names its own email, not "overnight"');
        TestAssert_(firstReports[0] && firstReports[0].htmlBody.indexOf('this morning') === -1, 'EI-2: …and does not carry the 10:00 job\'s "this morning\'s run" rule');
        const recBefore = TestGmailLog_.sent.length;
        sendAllIssuesEmails_({ onlyEmailIds: { 'no-such-bucket': true } });
        TestAssertEqual_(reports(recBefore).length, 0, 'AI-1: a recovery run does NOT re-send the original run\'s all-regions "Leads NOT sent" report');
      } finally { SpreadsheetApp = realSsAudit; PropertiesService = TestMockPropertiesService_(); }

      // ---- AI-2 + AI-4: a CH-level report that fails for a normal Gmail reason is alerted, with a by-hand recovery note ----
      {
        const chRms = [{ rmName: 'Test CH Self', chName: 'Test CH Self', chEmail: TEST_EMAIL_CH_, chRole: 'Leadership' }];
        const flagged = { 'Test CH Self': [{ lead_id: 'L-AI2', RM: 'Test CH Self', TL: '', status: 'Suspect', issueLabel: 'Not Updated', followup: 'call' }] };
        const realGmailAi2 = GmailApp;
        GmailApp = TestMockGmailApp_({});
        GmailApp.createDraft = function () { return { send: function () { throw new Error('Exception: Not found'); } }; };
        const before = TestGmailLog_.sent.length;
        try { notifyChLevelIssuesGs_('Pune', chRms, flagged, win); } finally { GmailApp = realGmailAi2; }
        const alerts = TestGmailLog_.sent.slice(before).filter(function (e) { return /CH-level All-Issues report FAILED/.test(e.subject); });
        TestAssertEqual_(alerts.length, 1, 'AI-2: a CH-level report failing with an ordinary Gmail error (not a gate block) alerts ops');
        TestAssert_(alerts[0] && /L-AI2/.test(alerts[0].body) && /NOT covered by recoverFailedAllIssuesBucketsNow/.test(alerts[0].body) && /Drafts/.test(alerts[0].body), 'AI-2: …naming the leads, that the recovery does not cover it, and the Drafts to check');
        const okBefore = TestGmailLog_.drafts.length;
        notifyChLevelIssuesGs_('Pune', chRms, flagged, win);
        const chHtml = TestGmailLog_.drafts.length > okBefore ? TestGmailLog_.drafts[TestGmailLog_.drafts.length - 1].htmlBody : '';
        TestAssert_(chHtml.indexOf('last 3 calendar days') !== -1 && chHtml.indexOf('last 48h') === -1, 'AI-4: the CH-level report subtitle says "last 3 calendar days", matching its footer, not "last 48h"');
        PropertiesService = TestMockPropertiesService_();
      }

      // ---- AI-4 + EI-5: the bucket-failure alert wording ----
      {
        const realGmailEi5 = GmailApp;
        GmailApp = TestMockGmailApp_({});
        let draftsMade = 0, draftsDeleted = 0;
        GmailApp.createDraft = function () {
          draftsMade++;
          return { send: function () { throw new Error('Exception: Not found'); }, deleteDraft: function () { draftsDeleted++; } };
        };
        const before = TestGmailLog_.sent.length;
        let res = null;
        try {
          res = sendOneAllIssuesEmail_(ss, ensureAllIssuesLogSheet_(ss), 'Pune', { to: TEST_EMAIL_PRIMARY_, cc: '', bucketLabel: 'Test A1 One', primaryRole: 'A1' },
            [{ lead_id: 'L-EI5', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Not Updated', followup: 'x' }], '17 Aug 2026', istDayKeyGs_(now), now, win);
        } finally { GmailApp = realGmailEi5; }
        TestAssertEqual_(draftsMade + ' made, ' + draftsDeleted + ' deleted', '3 made, 2 deleted', 'EI-5 (2026-11-05): each failed attempt\'s own draft is deleted before the retry - one draft is left');
        TestAssertContains_(res ? res.reason : '', 'Normally one draft is left', 'EI-5: the failure reason says one draft is normally left');
        const alert = TestGmailLog_.sent.slice(before).filter(function (e) { return /All-issues email FAILED/.test(e.subject); })[0];
        TestAssert_(!!alert && /send ONE and delete the rest/.test(alert.body), 'EI-5: …and so does the ops alert');
        TestAssert_(!!alert && alert.body.indexOf('48h') === -1 && /3 calendar days/.test(alert.body), 'AI-4: the alert describes the 3-calendar-day window, not a "trailing 48h"');
      }

      // ---- AI-6: a bucket with no role has no empty brackets in its subject ----
      {
        const before = TestGmailLog_.drafts.length;
        sendOneAllIssuesEmail_(ss, ensureAllIssuesLogSheet_(ss), 'Pune', { to: TEST_EMAIL_PRIMARY_, cc: '', bucketLabel: 'Unmatched RMs', primaryRole: '' },
          [{ lead_id: 'L-AI6', RM: 'Someone Unknown', TL: '', status: 'Suspect', issueLabel: 'Not Updated', followup: 'x' }], '17 Aug 2026', istDayKeyGs_(now), now, win);
        const d = TestGmailLog_.drafts[TestGmailLog_.drafts.length - 1];
        TestAssert_(TestGmailLog_.drafts.length === before + 1 && d.subject.indexOf('Unmatched RMs (Pune) Google Leads With Issue') === 0 && d.subject.indexOf('()') === -1, 'AI-6: an Unmatched-RMs bucket\'s subject reads "Unmatched RMs Google Leads With Issue …", never "Unmatched RMs ()"');
      }

      // ---- AI-5: a direct call (no ledger context) whose send the gate objects to for ONE lead drops it and sends the rest ----
      {
        const realGuarded = sendGuardedEmailGs_;
        let calls = 0;
        sendGuardedEmailGs_ = function (msg, label) {
          calls++;
          if (calls === 1) throw sendBlockedErrorGs_(label, ['lead(s) counted but missing from the plain-text body: L-AI5-BAD'], ['L-AI5-BAD']);
          return realGuarded(msg, label);
        };
        let threw = '', res = 'unset';
        try {
          res = sendOneAllIssuesEmail_(ss, ensureAllIssuesLogSheet_(ss), 'Pune', { to: TEST_EMAIL_PRIMARY_, cc: '', bucketLabel: 'Test A1 One', primaryRole: 'A1' },
            [{ lead_id: 'L-AI5-OK', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Not Updated', followup: 'x' },
             { lead_id: 'L-AI5-BAD', RM: 'Test RM One', TL: 'Test A1 One', status: 'Suspect', issueLabel: 'Not Updated', followup: 'x' }], '17 Aug 2026', istDayKeyGs_(now), now, win);
        } catch (e) { threw = String(e); } finally { sendGuardedEmailGs_ = realGuarded; }
        TestAssertEqual_(threw, '', 'AI-5: a direct call without a ledger context no longer crashes on ctx.dropped when the gate objects to one lead');
        TestAssert_(res === null && calls === 2, 'AI-5: …the rest of the bucket is sent on the second try');
      }
    }

    TestAssertOnlyTestEmails_();

    // ---- Top-level containment (2026-08-31): a crash ANYWHERE in the
    // real run must alert ops before it aborts, not fail silently ----
    // readLeadsTab_ is called near the very top of sendAllIssuesEmails_,
    // before any per-region work — simulates the exact "something threw
    // before the send loop even started" scenario that used to mean
    // nothing sent, nothing logged anywhere a human would see.
    // ============ 2026-12-30 (owner: "show only the current RM in the emails too"): crm_assigned_rm decides whose lead it is ============
    {
      const realSsCur = SpreadsheetApp;
      const head = header.concat(['crm_assigned_rm', 'row_scope'].filter(function (x) { return header.indexOf(x) === -1; }));
      const ONE = 'Test RM One', TWO = 'Test RM Two', THREE = 'Test RM Three';
      const world = function (leads, headIn) {
        const hd = headIn || head;
        const s = TestMockSpreadsheet_({
          'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
          'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
        });
        s._sheets[monthShort] = TestMockSheet_(monthShort, [hd.map(function () { return ''; }), hd].concat(leads.map(function (o) {
          return TestFixture_leadRow_(hd, Object.assign({ client_id: 'C-' + o.lead_id, current_stage: 'Not Updated', call_attempts: 0, lead_assigned_at: now }, o));
        })));
        SpreadsheetApp = { getActiveSpreadsheet: function () { return s; }, flush: function () {} };
        PropertiesService = TestMockPropertiesService_();
        return s;
      };
      const names = function (data) { return data.dataRows.concat(data.pipelineRows || []).map(function (r) { return [getVal_(r, data.colIndex, 'lead_id'), getVal_(r, data.colIndex, 'RM'), getVal_(r, data.colIndex, 'TL'), getVal_(r, data.colIndex, 'region')].join(':'); }).join(','); };
      try {
        const s1 = world([
          { lead_id: 'CUR1', RM: ONE, TL: 'Test A1 One', crm_assigned_rm: TWO }, { lead_id: 'CUR1', RM: TWO, TL: 'Test A1 One', crm_assigned_rm: TWO },
          { lead_id: 'CUR2', RM: ONE, TL: 'Test A1 One', crm_assigned_rm: THREE },
          { lead_id: 'CUR3', RM: THREE, TL: 'Old TL', region: 'Pune', crm_assigned_rm: THREE, lead_assigned_at: TestFixture_daysAgo_(now, 5) },
          { lead_id: 'CUR4', RM: THREE, TL: 'Test TM One', region: 'Thane', crm_assigned_rm: THREE },
          { lead_id: 'CUR5', RM: ONE, TL: 'Test A1 One', crm_assigned_rm: '' }, { lead_id: 'CUR5', RM: TWO, TL: 'Test A1 One', crm_assigned_rm: '' },
          { lead_id: 'CUR6', RM: ONE, row_scope: 'Pipeline', current_stage: 'Opportunity', crm_assigned_rm: TWO },
        ]);
        const before = JSON.stringify(s1._sheets[monthShort]._data);
        TestAssertEqual_(names(readEmailLeadsGs_(s1)), 'CUR1:Test RM Two:Test A1 One:Pune,CUR3:Test RM Three:Old TL:Pune,CUR4:Test RM Three:Test TM One:Thane,CUR5:Test RM One:Test A1 One:Pune,CUR5:Test RM Two:Test A1 One:Pune,' +
          'CUR2:Test RM Three:Test TM One:Thane,CUR6:Test RM Two:Test A1 One:Pune', 'current RM: one claim per lead, the RM without a row gets one with the TL and region of their newest lead; nobody assigned = every claim');
        TestAssertEqual_(JSON.stringify(s1._sheets[monthShort]._data), before, 'current RM: the Sheet\'s rows are not changed');
        TestAssertEqual_(readLeadsTab_(s1).dataRows.length, 7, 'current RM: readLeadsTab_ itself (dashboard twins, snapshots, app history) still returns every claim');
        const noCol = world([{ lead_id: 'CUR1', RM: ONE }, { lead_id: 'CUR1', RM: TWO }], header.filter(function (x) { return x !== 'crm_assigned_rm'; }));
        TestAssertEqual_(readEmailLeadsGs_(noCol).dataRows.length, 2, 'current RM: an import without the column works as before');

        // The real 17:00 job: a shared lead once, a moved lead under its RM, never under the claimer.
        const s17 = world([
          { lead_id: 'CURA', RM: ONE, crm_assigned_rm: TWO }, { lead_id: 'CURA', RM: TWO, crm_assigned_rm: TWO },
          { lead_id: 'CURB', RM: ONE, crm_assigned_rm: TWO }, { lead_id: 'CURC', RM: ONE, crm_assigned_rm: ONE },
        ].map(function (o) { return Object.assign({ lead_assigned_at: TestFixture_hoursAgo_(now, 5) }, o); }));
        const from17 = TestGmailLog_.drafts.length;
        sendAllIssuesEmails();
        const log17 = s17.getSheetByName('AllIssues_Log'), snap = [];
        for (let r = 2; r <= log17.getLastRow(); r++) JSON.parse(log17.getRange(r, 10).getValues()[0][0]).forEach(function (l) { snap.push(l.lead_id + ':' + l.RM); });
        TestAssertEqual_(snap.sort().join(), 'CURA:Test RM Two,CURB:Test RM Two,CURC:Test RM One', '17:00 job: every lead once, under the RM it is assigned to');
        TestAssert_(TestGmailLog_.drafts.length > from17, '17:00 job: the email went out');

        // A follow-up on a lead that moved since the 17:00 email.
        const leadsNow = readEmailLeadsGs_(world([
          { lead_id: 'CURD', RM: ONE, crm_assigned_rm: TWO }, { lead_id: 'CURD', RM: TWO, TL: 'Test A1 One', crm_assigned_rm: TWO }, { lead_id: 'CURE', RM: ONE, crm_assigned_rm: ONE },
        ].map(function (o) { return Object.assign({ lead_assigned_at: TestFixture_hoursAgo_(now, 20) }, o); })));
        const logged = [ONE, TWO].map(function (rm) { return { lead_id: 'CURD', RM: rm, TL: 'Old TL', issueLabel: 'Not Updated' }; }).concat([{ lead_id: 'CURE', RM: ONE, TL: 'Test A1 One', issueLabel: 'Not Updated' }]);
        const show = function (entries) {
          const o = buildAllIssuesCheckpointSectionOptsGs_('Pune', 'Checkpoint 1', '29 Dec 2026', entries, computeAllIssuesCheckpointGs_(null, entries, now, {}, leadsNow));
          return o.sections.map(function (x) { return x.heading + ' (' + x.subheading + '): ' + x.rows.map(function (r) { return r[0]; }).join('+'); }).join(' | ') + ' = ' + o.kpis[0].value;
        };
        TestAssertEqual_(show(logged.slice(0, 1)), 'Test RM Two (Manager: Test A1 One): CURD = 1', 'follow-up: a lead that moved is shown under the RM who has it now, with that RM\'s manager');
        TestAssertEqual_(show(logged), 'Test RM One (Manager: Test A1 One): CURE | Test RM Two (Manager: Old TL): CURD = 2', 'follow-up: both RMs had an entry - the lead is listed and counted once');
        TestAssertEqual_(computeAllIssuesCheckpointGs_(null, logged.slice(2), now, {}, leadsNow)[0].nowRM, undefined, 'follow-up: a lead that did not move carries no new RM');

        // The real 13:00 job on this morning's list.
        const morning = function (entries) {
          const s = world([
            { lead_id: 'CURF', RM: ONE, crm_assigned_rm: TWO }, { lead_id: 'CURF', RM: TWO, crm_assigned_rm: TWO }, { lead_id: 'CURG', RM: ONE, crm_assigned_rm: ONE },
          ].map(function (o) { return Object.assign({ lead_assigned_at: TestFixture_hoursAgo_(now, 20) }, o); }));
          ensureOvernightLogSheet_(s).appendRow([istDayKeyGs_(now), 'Pune', 'thread_cur', JSON.stringify(entries.map(function (e) { return { lead_id: e[0], RM: e[1], issueKey: 'isNotUpdated', issueLabel: 'Not Updated' }; })), istStampGs_(now), TEST_EMAIL_PRIMARY_, '', 'Pune test']);
          const n = TestGmailLog_.threadReplies.length;
          sendOvernightFollowupEmails();
          const sent = TestGmailLog_.threadReplies.slice(n);
          const html = sent.length ? TestOE_decodeRawMime_(sent[0].raw) : '';
          return { sent: sent.length, html: html, times: function (x) { return html.split(x).length - 1; } };
        };
        const m = morning([['CURF', ONE], ['CURF', TWO], ['CURG', ONE]]), solo = morning([['CURF', ONE]]);
        TestAssertEqual_([m.sent, solo.sent].join(), '1,1', '13:00 job: the reply goes out in the same thread');
        TestAssertEqual_(m.times('CURF'), solo.times('CURF'), '13:00 job: a lead with entries of two RMs is listed once');
        TestAssert_(m.times('CURF') > 0 && m.times('CURG') > 0, '13:00 job: both leads are listed');
        TestAssert_(solo.times(TWO) > 0 && solo.times(ONE) === 0, '13:00 job: the moved lead is under the RM who has it now');

        // The real 10:00 job.
        const s10 = world([]);
        const win10 = overnightWindowGs_(now), mid = new Date((win10.from.getTime() + win10.to.getTime()) / 2);
        s10._sheets[monthShort].appendRow(TestFixture_leadRow_(head, { lead_id: 'CURH', client_id: 'C-CURH', RM: ONE, crm_assigned_rm: TWO, current_stage: 'Not Updated', lead_assigned_at: mid }));
        const n10 = TestGmailLog_.drafts.length;
        sendOvernightMorningEmails();
        const html10 = TestGmailLog_.drafts.slice(n10).map(function (d) { return d.htmlBody; }).join(' ');
        TestAssert_(html10.indexOf('CURH') !== -1 && html10.indexOf(TWO) !== -1 && html10.indexOf(ONE) === -1, '10:00 job: the overnight lead is under the RM it is assigned to');

        // "Leads To Action" (pilot): the RM's own list, Pipeline rows included.
        const pilotData = rmPilotWithPipelineRowsGs_(readEmailLeadsGs_(s1));
        TestAssertEqual_([ONE, TWO].map(function (rm) { return rmPilotBuildGs_(rm, pilotData, now).openCount; }).join(), '1,3', 'pilot email: a lead assigned to somebody else is off the claimer\'s list and on the RM\'s');
        TestAssertEqual_([String(sendRmDailyPilot), String(sendProjectReportsNow), String(buildLeadHighlightSummaryGs_)].filter(function (src) { return src.indexOf('readEmailLeadsGs_(') === -1; }).length, 0,
          'wiring: the pilot, project and 18:30 summary emails read the leads by current RM');
      } finally { SpreadsheetApp = realSsCur; PropertiesService = TestMockPropertiesService_(); }
    }

    const realReadLeadsTab = readLeadsTab_;
    readLeadsTab_ = function () { throw new Error('simulated total failure — Sheets error withRetry_ could not recover from'); };
    try {
      TestAssertThrows_(function () { sendAllIssuesEmails(); }, 'sendAllIssuesEmails: a total crash still re-throws — the Apps Script Executions log correctly shows this run as Failed, never silently swallowed');
      TestAssert_(TestGmailLog_.sent.some(function (e) { return /sendAllIssuesEmails crashed/.test(e.subject); }), 'sendAllIssuesEmails: a total crash fires an ops alert BEFORE re-throwing, naming the crash explicitly — previously nothing was sent and nothing was logged anywhere visible');
    } finally {
      readLeadsTab_ = realReadLeadsTab;
    }
    TestAssertOnlyTestEmails_();
  } finally {
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runAllIssuesEmailerTestsNow() { runAllIssuesEmailerTests_(); }
