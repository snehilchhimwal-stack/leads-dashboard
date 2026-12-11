/**
 * Tests: DailyRmIssueLog.gs - since 2026-12-11 only the RM Performance ranking (the .gs mirror of js/core-rm-performance.js) and
 * isPreSalesRmGs_, plus the census retirement tool. The nightly Daily_RM_Issues census and its tests were retired that day (cleanup
 * plan Q1); they are in git history. Run runDailyRmIssueLogTestsNow() from the function dropdown, or via runAllTests() (Tests_RunAll.gs).
 */
function TestDRIL_row_(overrides) {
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
  return header.map(function (key) { return merged[key]; });
}

// The DR-03 completion marker is ONE Script Property, while these tests run captures against many separate mock spreadsheets on the
// The three real RM-performance stages in a row (computeRmPerformanceGs_, which only chained them, was removed 2026-12-11 - D5).
function TestDRIL_rmPerformance_(ss) {
  return classifyRmPerformanceGs_(aggregateRmPerformanceGs_(reconstructRmPerformanceObservationsGs_(ss)));
}

function runDailyRmIssueLogTests_() {
  const now = new Date();
  const header = TestFixture_leadsHeader_();
  const banner = header.map(function () { return ''; });
  const ss = TestMockSpreadsheet_({});
  ss._sheets['leads'] = TestMockSheet_('leads', [banner, header]);

  TestEnv_setUp_('Tests_DailyRmIssueLog', ss);
  try {
    TestAssert_(typeof now.getTime === 'function' && banner.length === header.length, 'fixture: the shared header is in place');
    // ---- 2026-12-11: retireDailyRmIssuesTabNow (census retirement, cleanup plan Q1) ----
    {
      const realScriptApp = ScriptApp, realDrive = DriveApp;
      const censusHeader = ['date', 'RM', 'region', 'project', 'lead_id'];
      const censusRows = [censusHeader];
      for (let i = 0; i < 7; i++) censusRows.push([i < 4 ? '2026-12-01' : new Date('2026-12-02T22:50:00+05:30'), 'Test RM One', 'Pune', 'P', 'L-' + i]);
      ss._sheets['Daily_RM_Issues'] = TestMockSheet_('Daily_RM_Issues', censusRows);
      PropertiesService.getScriptProperties().setProperty('DAILY_RM_ISSUE_DONE', '2026-12-10');
      ScriptApp = TestMockScriptApp_(['captureDailyRmIssues', 'snapshotPeriodic']);
      const drive = TestMockDriveApp_();
      DriveApp = drive;
      try {
        // backupDailyRmIssuesTabNow (owner's request, 2026-12-11): the retire tool refuses to run without a full, readable backup.
        const backups = {};
        let moved = 0;
        SpreadsheetApp.create = function (name) {
          const id = 'BK' + Object.keys(backups).length;
          const first = TestMockSheet_('Sheet1', []);
          first.setName = function (n) { first._name = n; return first; };
          const b = TestMockSpreadsheet_({ Sheet1: first });
          b.getId = function () { return id; }; b.getName = function () { return name; }; b.getUrl = function () { return 'url:' + id; };
          backups[id] = b; return b;
        };
        SpreadsheetApp.openById = function (id) { if (!backups[id]) throw new Error('no file ' + id); return backups[id]; };
        drive.getFileById = function () { return { moveTo: function () { moved++; } }; };
        let noBackup = null;
        try { retireDailyRmIssuesTabNow(); } catch (e) { noBackup = e; }
        TestAssert_(!!noBackup && /backupDailyRmIssuesTabNow/.test(String(noBackup)) && !!ss.getSheetByName('Daily_RM_Issues'), 'retire: with no backup on record it stops and deletes nothing');
        const bk = backupDailyRmIssuesTabNow();
        const bkSheet = backups[bk.id].getSheets()[0];
        TestAssertEqual_(bk.rows + '|' + bkSheet.getLastRow() + '|' + bkSheet._name + '|' + moved, '8|8|Daily_RM_Issues|1', 'backup: every row (header included) is copied to a new spreadsheet, moved to the archive folder');
        TestAssertEqual_(bkSheet.getRange(5, 5, 1, 1).getValues()[0][0], 'L-3', 'backup: the cell values are copied');
        ss._sheets['Daily_RM_Issues'].appendRow(['2026-12-03', 'Test RM One', 'Pune', 'P', 'L-NEW']);
        let stale = null;
        try { retireDailyRmIssuesTabNow(); } catch (e) { stale = e; }
        TestAssert_(!!stale && !!ss.getSheetByName('Daily_RM_Issues'), 'retire: a backup older than the tab (a row added since) stops it, nothing deleted');
        ss._sheets['Daily_RM_Issues'] = TestMockSheet_('Daily_RM_Issues', censusRows);
        ScriptApp = TestMockScriptApp_(['captureDailyRmIssues', 'snapshotPeriodic']); // fresh: the refused runs above already removed it once each
        const res = retireDailyRmIssuesTabNow();
        TestAssertEqual_(res.triggersRemoved + '|' + ScriptApp._state.deleted.join(','), '1|captureDailyRmIssues', 'retire: removes only the census trigger');
        TestAssertEqual_(res.rowsArchived + '|' + res.files.length + '|' + res.tabDeleted, '7|1|true', 'retire: every row archived to Drive, then the tab deleted');
        TestAssert_(/retired_2026-12-01_to_2026-12-02_part1/.test(res.files[0]), 'retire: the archive file names the dates it covers');
        TestAssertEqual_(ss.getSheetByName('Daily_RM_Issues'), null, 'retire: the tab is gone');
        TestAssertEqual_(PropertiesService.getScriptProperties().getProperty('DAILY_RM_ISSUE_DONE'), null, 'retire: the census Script Properties are removed');
        const again = retireDailyRmIssuesTabNow();
        TestAssertEqual_(again.rowsArchived + '|' + again.tabDeleted, '0|false', 'retire: a second run finds nothing to do');
        // An archive that fails leaves the tab in place.
        ss._sheets['Daily_RM_Issues'] = TestMockSheet_('Daily_RM_Issues', censusRows);
        const realArchive = archiveRowsToDriveCsv_;
        archiveRowsToDriveCsv_ = function () { throw new Error('simulated Drive failure'); };
        let threw = null;
        try { retireDailyRmIssuesTabNow(); } catch (e) { threw = e; } finally { archiveRowsToDriveCsv_ = realArchive; }
        TestAssert_(!!threw && !!ss.getSheetByName('Daily_RM_Issues'), 'retire: when the archive fails, the tab is NOT deleted');
        delete ss._sheets['Daily_RM_Issues'];
        // A leftover trigger firing removes itself.
        ScriptApp = TestMockScriptApp_(['captureDailyRmIssues']);
        captureDailyRmIssues();
        TestAssertEqual_(ScriptApp._state.deleted.join(','), 'captureDailyRmIssues', 'retired captureDailyRmIssues: a leftover trigger removes itself and captures nothing');
        TestAssertEqual_(dailyRmIssueDateKeyGs_('2026-12-01 x') + '|' + dailyRmIssueDateKeyGs_(new Date('2026-12-02T01:00:00+05:30')) + '|' + dailyRmIssueDateKeyGs_(''), '2026-12-01|2026-12-02|', 'dailyRmIssueDateKeyGs_ (now in Core.gs): text and Date cells');
      } finally { ScriptApp = realScriptApp; DriveApp = realDrive; delete SpreadsheetApp.create; delete SpreadsheetApp.openById; }
    }

    // ---- RM Performance (Phase 4): reconstructRmPerformanceObservationsGs_
    // / aggregateRmPerformanceGs_ / classifyRmPerformanceGs_ against a
    // hand-seeded Movement_Log ----
    //
    // Expected classifications below were NOT hand-derived from scratch --
    // they were cross-checked against the real, already-proven
    // js/core-rm-performance.js engine (aggregateRmPerformance/
    // classifyRmPerformance, which take the same {name, lead_id, dayKey,
    // rule, violated} observation shape and have zero DOM/browser
    // dependency) using the IDENTICAL observation sets these Movement_Log
    // fixtures are built to reconstruct, via a disposable browser harness
    // (deleted after use, same "disposable, not committed" pattern as
    // _verify-rm-performance.html). This is exactly the same lesson
    // HANDOVER.md's Phase 1 writeup already names: don't mix an
    // intentionally-extreme test RM into a peer pool too small to absorb
    // it, or the peer average gets pulled up by the very outlier it's
    // supposed to be a baseline for.
    // Each scenario gets its OWN mock spreadsheet/Movement_Log/peer pool --
    // NOT one shared sheet for all three. classifyRmPerformanceGs_ computes
    // the peer average across every group CURRENTLY passed to it, so
    // combining an intentionally-extreme test RM into the same call as
    // another scenario's RMs would let its own violations drag the peer
    // average up to meet it -- the exact pitfall named in this block's own
    // header comment above. Isolating scenarios is what keeps each one's
    // math identical to what was verified in the browser.
    function rmPerfMakeSheet_() {
      const ss = TestMockSpreadsheet_({});
      const sheet = ensureMovementLogSheet_(ss); // real header, so this can't drift from production
      return { ss: ss, sheet: sheet, header: sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0] };
    }
    function rmPerfRowFor_(header, overrides) {
      const defaults = {
        snapshot_at: null, snapshot_label: 'test', lead_id: 'L-X', client_id: 'C-X', RM: 'Test RM', TL: 'Test A1',
        project: 'Test Project', region: 'Pune', client: 'Client',
        lead_assigned_at: null, // every caller sets this explicitly -- see rmPerfBadRow_/rmPerfCleanRow_
        group_source: 'google', source_bucket: 'Non-UTM', current_stage: 'Not Updated',
        last_connect: '', last_connect_time: '', last_comment: '',
        internal_status_comments: '', closing_reason: '', call_attempts: 0, call_count: 0, duration: 0, stage_comments: '',
      };
      const merged = Object.assign({}, defaults, overrides || {});
      return header.map(function (k) { return merged[k]; });
    }
    // 10 hours before the row's own snapshot -- past LEAD_GRACE_HOURS_ (3h,
    // needed for isNotUpdated/underCalledToday eligibility) but comfortably
    // under LEAD_LIFECYCLE_HOURS_ (48h). Relative to each row's OWN
    // snapshot_at, not one fixed date, specifically so stageStuck48h (whose
    // OUTCOME is purely past48h && pastGrace -- no stage/connection
    // condition at all, so nothing else can suppress it) never fires for
    // ANY row here, bad or clean alike. An earlier version of this fixture
    // used one fixed old lead_assigned_at for every row; that made
    // stageStuck48h fire unconditionally company-wide, contaminating the
    // composite the same way the (separately found and fixed, see
    // rmPerfCallLog_ below) underCalledToday contamination did -- caught
    // via a disposable browser harness cross-checking the real numbers
    // against js/core-rm-performance.js after a CI run failed on both.
    function rmPerfLeadAssignedAt_(dayNoon) { return new Date(dayNoon.getTime() - 10 * 3600000); }
    // A "bad" (isNotUpdated-eligible AND violated) row for (leadId, RM, day-noon).
    // call_attempts/call_count matched to rmPerfCleanRow_'s -- otherwise a
    // "bad" row (defaulting to call_attempts: 0) also genuinely violates
    // underCalledToday, muddying a fixture meant to isolate isNotUpdated
    // alone as the one differentiating rule (caught via
    // rmPerformanceDrivenByGs_ naming 2 driving rules instead of the
    // expected 1, not assumed correct going in).
    function rmPerfBadRow_(header, leadId, RM, dayNoon) {
      return rmPerfRowFor_(header, { snapshot_at: dayNoon, lead_id: leadId, client_id: 'C-' + leadId, RM: RM, current_stage: 'Not Updated', lead_assigned_at: rmPerfLeadAssignedAt_(dayNoon), call_attempts: 10, call_count: 10 });
    }
    // N dated action-log entries, all on dayNoon's own IST calendar day,
    // matching parseDatedCommentEntries_'s expected "... - yyyy-MM-dd
    // HH:mm" format (FollowupEngine.gs). Belt-and-braces for
    // underCalledToday alongside rmPerfLeadAssignedAt_ above: with
    // lead_assigned_at now only 10h before the snapshot, isCreatedThatDay
    // is true and attemptsToday reads call_attempts directly (this log is
    // never actually consulted on that path) -- kept anyway so the fixture
    // stays correct even if a future tweak moves lead_assigned_at back
    // outside "created today".
    function rmPerfCallLog_(dayNoon, n) {
      const dayKey = istDayKeyGs_(dayNoon);
      const parts = [];
      for (let i = 0; i < n; i++) parts.push('RM: call ' + (i + 1) + ' - ' + dayKey + ' ' + String(9 + i).padStart(2, '0') + ':00');
      return parts.join(' | ');
    }
    // A "clean" (eligible, NOT violated) row -- connected with a stage that
    // does not canonicalize to 'not updated' (isNotUpdated reads false via
    // both of its OR-branches), enough call_attempts to clear
    // underCalledToday directly (isCreatedThatDay=true via
    // rmPerfLeadAssignedAt_, see above), and the dated call-log belt-and-
    // braces too. Genuinely compliant on every rule it's eligible for, not
    // just the one a given scenario is built to isolate.
    function rmPerfCleanRow_(header, leadId, RM, dayNoon) {
      return rmPerfRowFor_(header, {
        snapshot_at: dayNoon, lead_id: leadId, client_id: 'C-' + leadId, RM: RM,
        current_stage: 'Connected', last_connect: 'Connected', last_connect_time: TestFixture_hoursAgo_(dayNoon, 1),
        lead_assigned_at: rmPerfLeadAssignedAt_(dayNoon), call_attempts: 10, call_count: 10,
        internal_status_comments: rmPerfCallLog_(dayNoon, 5),
      });
    }
    const rmPerfDay_ = function (iso) { return new Date(iso + 'T12:00:00+05:30'); }; // noon-anchored, same reasoning as the backfill test's day1Noon

    // -- Scenario A: 'Below Expectations' (broad) -- 6 leads under 'Bad
    // Broad' violated isNotUpdated on all of 4 consecutive days (chronic,
    // but EVERY eligible lead is violated -- breadth 100%, so NOT
    // "concentrated"); 6 leads under 'Good' compliant the same 4 days.
    const rmPerfA = rmPerfMakeSheet_();
    const days4 = ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'].map(rmPerfDay_);
    for (let i = 1; i <= 6; i++) { days4.forEach(function (d) { rmPerfA.sheet.appendRow(rmPerfBadRow_(rmPerfA.header, 'A-BAD-L' + i, 'Bad Broad', d)); }); }
    for (let i = 1; i <= 6; i++) { days4.forEach(function (d) { rmPerfA.sheet.appendRow(rmPerfCleanRow_(rmPerfA.header, 'A-GOOD-L' + i, 'Good', d)); }); }

    const rmPerfAObservations = reconstructRmPerformanceObservationsGs_(rmPerfA.ss);
    TestAssert_(rmPerfAObservations.length > 0, 'reconstructRmPerformanceObservationsGs_: produced observations from the seeded Movement_Log');
    const rmPerfAResults = TestDRIL_rmPerformance_(rmPerfA.ss);
    const rmPerfAByName = {}; rmPerfAResults.forEach(function (r) { rmPerfAByName[r.name] = r; });

    TestAssertEqual_(rmPerfAByName['Bad Broad'].classification, 'Below Expectations', 'classifyRmPerformanceGs_: 6/6 leads chronically violated (100% breadth) classifies as Below Expectations, not concentrated');
    TestAssertEqual_(rmPerfAByName['Bad Broad'].distinctLeads, 6, 'classifyRmPerformanceGs_: Bad Broad workload is exactly the 6 seeded leads');
    TestAssertEqual_(rmPerfAByName['Good'].classification, 'On Track', 'classifyRmPerformanceGs_: a fully-compliant group classifies On Track');
    TestAssert_(rmPerfAByName['Bad Broad'].composite > rmPerfAByName['Good'].composite, 'classifyRmPerformanceGs_: the violating group\'s composite score exceeds the compliant group\'s');
    TestAssertEqual_(rmPerformanceDrivenByGs_(rmPerfAByName['Good']).length, 0, 'rmPerformanceDrivenByGs_: an On Track group has nothing "driving" its score');

    // 2026-11-16: Pre Sales ranked separately (own peer average); the sales ranking no longer contains them.
    {
      const hier = {
        'manisha rathod': { team: 'Pre Sales', role: 'A1', tl: '', tm: '', rh: 'Snehil Chhimwal', ch: '' },
        'bad broad': { team: 'Pre Sales', role: 'S1', tl: 'Manisha rathod', tm: '', rh: '', ch: '' },
        'good': { team: 'Pune', role: 'S1', tl: '', tm: '', rh: '', ch: '' },
        'aarya test': { team: 'Commercial', role: 'S3', tl: 'Manisha rathod', tm: '', rh: '', ch: '' },
      };
      TestAssert_(isPreSalesRmGs_(hier, 'Bad Broad') && isPreSalesRmGs_(hier, 'Aarya Test'), 'pre sales: a Pre Sales-team RM, and a Commercial RM whose TL is Pre Sales, are both Pre Sales');
      TestAssert_(!isPreSalesRmGs_(hier, 'Good') && !isPreSalesRmGs_(hier, 'Nobody Known'), 'pre sales: a sales RM, and an RM with no hierarchy row, stay in the sales ranking');
      const coh = computeRmPerformanceCohortsGs_(rmPerfA.ss, hier);
      TestAssertEqual_(coh.sales.map(function (r) { return r.name; }), ['Good'], 'pre sales: the sales ranking excludes the Pre Sales RM');
      TestAssertEqual_(coh.preSales.map(function (r) { return r.name; }), ['Bad Broad'], 'pre sales: the Pre Sales RM is in its own ranking');
      TestAssert_(coh.sales[0].peerComposite < rmPerfAByName['Good'].peerComposite, 'pre sales: the sales peer average no longer includes the Pre Sales RM violations');
    }
    const rmPerfASorted = sortRmPerformanceByPriorityGs_(rmPerfAResults);
    TestAssert_(rmPerfASorted.findIndex(function (r) { return r.name === 'Bad Broad'; }) < rmPerfASorted.findIndex(function (r) { return r.name === 'Good'; }), 'sortRmPerformanceByPriorityGs_: Below Expectations ranks ahead of On Track');

    // -- Scenario B: 'Watch — concentrated' -- 'Watch1' has ONE lead
    // violated 10 straight days (chronic) plus 7 other leads eligible just
    // 1 day each, all compliant (breadth 1/8 = 12.5%, well under the 25%
    // ceiling). Three SEPARATE 8-lead, fully-compliant peer RMs
    // (GoodA/GoodB/GoodC) keep the peer pool large enough that Watch1's own
    // violations don't drag the peer average up to meet it.
    const rmPerfB = rmPerfMakeSheet_();
    const days10 = ['2026-02-01', '2026-02-02', '2026-02-03', '2026-02-04', '2026-02-05', '2026-02-06', '2026-02-07', '2026-02-08', '2026-02-09', '2026-02-10'].map(rmPerfDay_);
    const feb1 = rmPerfDay_('2026-02-01');
    days10.forEach(function (d) { rmPerfB.sheet.appendRow(rmPerfBadRow_(rmPerfB.header, 'B-WATCH-BAD', 'Watch1', d)); });
    for (let i = 1; i <= 7; i++) { rmPerfB.sheet.appendRow(rmPerfCleanRow_(rmPerfB.header, 'B-WATCH-OK' + i, 'Watch1', feb1)); }
    ['GoodA', 'GoodB', 'GoodC'].forEach(function (rm) {
      for (let i = 1; i <= 8; i++) { rmPerfB.sheet.appendRow(rmPerfCleanRow_(rmPerfB.header, 'B-' + rm + '-L' + i, rm, feb1)); }
    });
    // The one-day leads CLOSE on day 2 (DR-02, 2026-10-13): with forward-fill a lead with no later row is "unchanged", i.e. still
    // open and aging, so "eligible just 1 day" now has to be written the way Movement_Log would record it - a closing row.
    const feb2 = rmPerfDay_('2026-02-02');
    const rmPerfBClose = function (leadId, rm) { rmPerfB.sheet.appendRow(rmPerfRowFor_(rmPerfB.header, { snapshot_at: feb2, lead_id: leadId, client_id: 'C-' + leadId, RM: rm, closing_reason: 'Not interested', lead_assigned_at: rmPerfLeadAssignedAt_(feb1) })); };
    for (let i = 1; i <= 7; i++) rmPerfBClose('B-WATCH-OK' + i, 'Watch1');
    ['GoodA', 'GoodB', 'GoodC'].forEach(function (rm) { for (let i = 1; i <= 8; i++) rmPerfBClose('B-' + rm + '-L' + i, rm); });

    const rmPerfBResults = TestDRIL_rmPerformance_(rmPerfB.ss);
    const rmPerfBByName = {}; rmPerfBResults.forEach(function (r) { rmPerfBByName[r.name] = r; });

    TestAssertEqual_(rmPerfBByName['Watch1'].classification, 'Watch — concentrated', 'classifyRmPerformanceGs_: 1/8 leads chronically violated (12.5% breadth) classifies as Watch — concentrated, not Below Expectations');
    TestAssertEqual_(rmPerfBByName['Watch1'].distinctLeads, 8, 'classifyRmPerformanceGs_: Watch1 workload is the 1 chronic lead + 7 compliant leads');
    TestAssertEqual_(rmPerfBByName['Watch1'].rules.isNotUpdated.maxStreak, 10, 'classifyRmPerformanceGs_: the chronic lead\'s 10 CONSECUTIVE calendar days are correctly detected as one streak');
    TestAssertEqual_(rmPerfBByName['Watch1'].rules.isNotUpdated.chronicLeads, 1, 'classifyRmPerformanceGs_: exactly 1 lead crosses the chronic-streak threshold');
    TestAssertEqual_(rmPerfBByName['Watch1'].rules.isNotUpdated.concentrated, true, 'classifyRmPerformanceGs_: low breadth + a chronic lead correctly flags concentrated=true for this rule');
    ['GoodA', 'GoodB', 'GoodC'].forEach(function (rm) {
      TestAssertEqual_(rmPerfBByName[rm].classification, 'On Track', 'classifyRmPerformanceGs_: peer group ' + rm + ' (fully compliant) classifies On Track');
    });
    const watchDrivenBy = rmPerformanceDrivenByGs_(rmPerfBByName['Watch1']);
    TestAssertEqual_(watchDrivenBy.length, 1, 'rmPerformanceDrivenByGs_: exactly one rule (isNotUpdated) has a real violation for Watch1');
    TestAssertEqual_(watchDrivenBy[0].key, 'isNotUpdated', 'rmPerformanceDrivenByGs_: names the correct rule');
    const rmPerfBSorted = sortRmPerformanceByPriorityGs_(rmPerfBResults);
    TestAssert_(rmPerfBSorted.findIndex(function (r) { return r.name === 'Watch1'; }) < rmPerfBSorted.findIndex(function (r) { return r.name === 'GoodA'; }), 'sortRmPerformanceByPriorityGs_: Watch — concentrated ranks ahead of On Track');

    // -- Scenario C: 'Insufficient Data' -- only 2 distinct eligible leads
    // (below RM_PERF_MIN_VOLUME_LEADS_GS_ = 5), even though both are
    // violated every day shown -- volume gate wins regardless of rate.
    const rmPerfC = rmPerfMakeSheet_();
    const days3 = ['2026-03-01', '2026-03-02', '2026-03-03'].map(rmPerfDay_);
    days3.forEach(function (d) { rmPerfC.sheet.appendRow(rmPerfBadRow_(rmPerfC.header, 'C-SPARSE-L1', 'Sparse', d)); });
    days3.slice(0, 2).forEach(function (d) { rmPerfC.sheet.appendRow(rmPerfBadRow_(rmPerfC.header, 'C-SPARSE-L2', 'Sparse', d)); });

    const rmPerfCResults = TestDRIL_rmPerformance_(rmPerfC.ss);
    const rmPerfCByName = {}; rmPerfCResults.forEach(function (r) { rmPerfCByName[r.name] = r; });
    TestAssertEqual_(rmPerfCByName['Sparse'].classification, 'Insufficient Data', 'classifyRmPerformanceGs_: fewer than RM_PERF_MIN_VOLUME_LEADS_GS_ distinct eligible leads is always Insufficient Data, regardless of violation rate');
    TestAssertEqual_(rmPerfCByName['Sparse'].distinctLeads, 2, 'classifyRmPerformanceGs_: Sparse workload is exactly the 2 seeded leads');

    // -- empty-input handling --
    TestAssertEqual_(TestDRIL_rmPerformance_(TestMockSpreadsheet_({})).length, 0, 'computeRmPerformanceGs_: returns an empty array when Movement_Log does not exist yet');
    const rmPerfEmpty = rmPerfMakeSheet_();
    TestAssertEqual_(TestDRIL_rmPerformance_(rmPerfEmpty.ss).length, 0, 'computeRmPerformanceGs_: returns an empty array when Movement_Log exists but has no data rows');

    // -- Scenario D: leadership-exclusion mirror (t-rmperf-leadexcl01) --
    // RM_PERF_NON_RM_ROLES_GS_ / RM_PERF_LEADERSHIP_NAME_EXCLUSIONS_GS_. A
    // role-based leadership person ('A1' -- deliberately NOT cluster head/
    // city lead/commercial head, to prove the FULL non-RM-role set is
    // honored here, not just RmHierarchy.gs's narrower TOP_OF_ORG_ROLES_)
    // and a name-list-based leadership person (one of
    // RM_PERF_LEADERSHIP_NAME_EXCLUSIONS_GS_'s own entries, which has no
    // RM_Hierarchy row seeded at all) both get the EXACT SAME chronically-
    // violating fixture Scenario A's 'Bad Broad' classifies 'Below
    // Expectations' on -- neither may appear anywhere in
    // reconstructRmPerformanceObservationsGs_'s output or
    // computeRmPerformanceGs_'s results, while a genuine RM given the
    // identical fixture still classifies normally.
    const rmPerfD = rmPerfMakeSheet_();
    const rmHierarchySheetD = rmPerfD.ss.insertSheet('RM_Hierarchy');
    rmHierarchySheetD.getRange(1, 1, 3, 10).setValues([
      ['team', 'role', 'name', 'tl', 'tm', 'rh', 'ch', 'excluded', 'note', 'email'],
      ['Test Team', 'A1', 'Leader A1', '', '', '', '', false, '', ''],
      ['Test Team', 'S1', 'Real RM', '', '', '', '', false, '', ''],
    ]);
    ['Leader A1', 'Sourabh Sareen', 'Real RM'].forEach(function (rm) {
      for (let i = 1; i <= 6; i++) { days4.forEach(function (d) { rmPerfD.sheet.appendRow(rmPerfBadRow_(rmPerfD.header, 'D-' + rm.replace(/\s+/g, '') + '-L' + i, rm, d)); }); }
    });
    // A compliant peer group -- WITHOUT this, 'Real RM' would be the ONLY
    // participant left in the peer pool once Leader A1/Sourabh Sareen are
    // correctly excluded, making its own violations BE the peer average
    // (self-referential, so it could never classify as exceeding it) --
    // exactly the pitfall this file's own Scenario A/B header comment
    // above already names ("don't mix an intentionally-extreme test RM
    // into a peer pool too small to absorb it"). Caught by this test
    // itself failing against the real engine, not assumed correct going
    // in -- see this fix's own commit message.
    for (let i = 1; i <= 6; i++) { days4.forEach(function (d) { rmPerfD.sheet.appendRow(rmPerfCleanRow_(rmPerfD.header, 'D-GoodD-L' + i, 'Good D', d)); }); }

    const rmPerfDObservations = reconstructRmPerformanceObservationsGs_(rmPerfD.ss);
    TestAssertEqual_(rmPerfDObservations.filter(function (o) { return o.name === 'Leader A1'; }).length, 0, 'reconstructRmPerformanceObservationsGs_: a role-excluded leader (A1) produces zero observations');
    TestAssertEqual_(rmPerfDObservations.filter(function (o) { return o.name === 'Sourabh Sareen'; }).length, 0, 'reconstructRmPerformanceObservationsGs_: a name-list-excluded leader produces zero observations');
    TestAssert_(rmPerfDObservations.some(function (o) { return o.name === 'Real RM'; }), 'reconstructRmPerformanceObservationsGs_: a genuine RM given the identical fixture still produces observations');

    const rmPerfDResults = TestDRIL_rmPerformance_(rmPerfD.ss);
    const rmPerfDNames = rmPerfDResults.map(function (r) { return r.name; });
    TestAssert_(rmPerfDNames.indexOf('Leader A1') === -1, 'computeRmPerformanceGs_: a role-excluded leader (A1) never appears in the RM Performance report');
    TestAssert_(rmPerfDNames.indexOf('Sourabh Sareen') === -1, 'computeRmPerformanceGs_: a name-list-excluded leader never appears in the RM Performance report');
    const rmPerfDByName = {}; rmPerfDResults.forEach(function (r) { rmPerfDByName[r.name] = r; });
    TestAssertEqual_(rmPerfDByName['Real RM'].classification, 'Below Expectations', 'computeRmPerformanceGs_: a genuine RM given the identical fixture still classifies normally, proving the exclusion is scoped to leadership only');

    // -- rmPerfIsLeadershipExcludedGs_ / buildRmHierarchyRoleByNameLowerGs_: direct unit coverage --
    const rmPerfRoleMapD = buildRmHierarchyRoleByNameLowerGs_(rmPerfD.ss);
    TestAssertEqual_(rmPerfRoleMapD.get('leader a1'), 'A1', 'buildRmHierarchyRoleByNameLowerGs_: reads the role column keyed by lowercased name');
    TestAssert_(rmPerfIsLeadershipExcludedGs_('Leader A1', rmPerfRoleMapD), 'rmPerfIsLeadershipExcludedGs_: role-based exclusion (A1) fires against a real RM_Hierarchy row');
    TestAssert_(rmPerfIsLeadershipExcludedGs_('Sourabh Sareen', rmPerfRoleMapD), 'rmPerfIsLeadershipExcludedGs_: name-list exclusion fires even with no matching RM_Hierarchy row');
    TestAssert_(!rmPerfIsLeadershipExcludedGs_('Real RM', rmPerfRoleMapD), 'rmPerfIsLeadershipExcludedGs_: a genuine front-line role (S1) is not excluded');
    TestAssert_(!rmPerfIsLeadershipExcludedGs_('Someone Unlisted', null), 'rmPerfIsLeadershipExcludedGs_: degrades to false (not a throw) with no role map and a name not on the leadership list');
    TestAssertEqual_(buildRmHierarchyRoleByNameLowerGs_(TestMockSpreadsheet_({})), null, 'buildRmHierarchyRoleByNameLowerGs_: returns null (not an empty Map) when RM_Hierarchy does not exist');

    // -- vendor (Futwork) + admin (Snehil Chhimwal) exclusions, 2026-09-29 --
    // Explicit request: "remove agents that have 'futwork' in their name
    // from list, also remove Snehil Chhimwal from list". Excluded ENTIRELY
    // (same Stage-1 drop as leadership), mirrors the JS-side test block
    // byte-for-byte.
    TestAssert_(rmPerfIsLeadershipExcludedGs_('Futwork Agent 12', null), 'rmPerfIsLeadershipExcludedGs_: a Futwork vendor agent is excluded (name contains "Futwork")');
    TestAssert_(rmPerfIsLeadershipExcludedGs_('FUTWORK Agent Lower', null), 'rmPerfIsLeadershipExcludedGs_: Futwork match is case-insensitive');
    TestAssert_(rmPerfIsLeadershipExcludedGs_('Team Futwork Caller 3', null), 'rmPerfIsLeadershipExcludedGs_: "Futwork" mid-string still matches');
    TestAssert_(rmPerfIsLeadershipExcludedGs_('Snehil Chhimwal', null), 'rmPerfIsLeadershipExcludedGs_: the account holder/admin "Snehil Chhimwal" is excluded');
    TestAssert_(!rmPerfIsLeadershipExcludedGs_('Ramesh Kumar', null), 'rmPerfIsLeadershipExcludedGs_: a genuine front-line RM matching neither new pattern is NOT excluded');

    // -- Scenario E: posterior-confidence flagging, added 2026-09-30 --
    // HANDOVER.md §9.7.5 has the full derivation. Unlike the JS-side
    // browser test (tests/frontend-harness.html, tuned empirically
    // against the real multi-rule engine), these fixtures are built with
    // rmPerfBadRow_/rmPerfCleanRow_ specifically because THOSE isolate
    // isNotUpdated as the only rule that ever differs from its own peer
    // average (matched call_attempts/call_count/connect state means
    // followupOverdue/underCalledToday/stageStuck48h are either not
    // eligible at all, or eligible-and-never-violated, for EVERY group in
    // these fixtures — their peerAvg is exactly 0 and their shrunk rate is
    // exactly 0 for every group too, so they contribute EXACTLY 0 to both
    // composite and peerComposite here). That makes this a clean single-
    // rule Beta-Binomial problem, hand-verified by closed-form algebra
    // (not empirical browser tuning, unlike the JS-side multi-rule test —
    // both are legitimate given the underlying models differ).
    const rmPerfEDay = rmPerfDay_('2026-02-01');

    // E1. Large-n regression — old point-estimate rule and new confidence
    // rule must AGREE once n is large. Peer: 1000 leads, 200 violated
    // (20% raw). GsBigBelow: 100 leads, 10 violated (10%). GsBigAbove:
    // 100 leads, 50 violated (50%). Pooled peerAvg (self-inclusive) =
    // (200+10+50)/1200 = 0.216667 exactly. Hand-derived via the Beta
    // posterior formulas (alpha=K*peer+n*raw, beta=K*(1-peer)+n*(1-raw)):
    // GsBigBelow z ~= -5.44 (confidence ~0), GsBigAbove z ~= +4.35
    // (confidence ~0.999993) — both comfortably saturated, both agree
    // with what composite<=peerComposite*1.25 alone would already say.
    const rmPerfE = rmPerfMakeSheet_();
    for (let i = 1; i <= 200; i++) rmPerfE.sheet.appendRow(rmPerfBadRow_(rmPerfE.header, 'E-PEER-BAD-' + i, 'GsPeer', rmPerfEDay));
    for (let i = 1; i <= 800; i++) rmPerfE.sheet.appendRow(rmPerfCleanRow_(rmPerfE.header, 'E-PEER-CLEAN-' + i, 'GsPeer', rmPerfEDay));
    for (let i = 1; i <= 10; i++) rmPerfE.sheet.appendRow(rmPerfBadRow_(rmPerfE.header, 'E-BB-BAD-' + i, 'GsBigBelow', rmPerfEDay));
    for (let i = 1; i <= 90; i++) rmPerfE.sheet.appendRow(rmPerfCleanRow_(rmPerfE.header, 'E-BB-CLEAN-' + i, 'GsBigBelow', rmPerfEDay));
    for (let i = 1; i <= 50; i++) rmPerfE.sheet.appendRow(rmPerfBadRow_(rmPerfE.header, 'E-BA-BAD-' + i, 'GsBigAbove', rmPerfEDay));
    for (let i = 1; i <= 50; i++) rmPerfE.sheet.appendRow(rmPerfCleanRow_(rmPerfE.header, 'E-BA-CLEAN-' + i, 'GsBigAbove', rmPerfEDay));
    const rmPerfEResults = TestDRIL_rmPerformance_(rmPerfE.ss);
    const rmPerfEByName = {}; rmPerfEResults.forEach(function (r) { rmPerfEByName[r.name] = r; });
    TestAssert_(rmPerfEByName['GsBigBelow'].composite <= rmPerfEByName['GsBigBelow'].peerComposite * RM_PERF_FLAG_RATIO_GS_
      && rmPerfEByName['GsBigBelow'].confidence < 0.01 && rmPerfEByName['GsBigBelow'].classification === 'On Track',
      'classifyRmPerformanceGs_ large-n regression: GsBigBelow (10% raw, well under peer*1.25) -- old rule would not flag, new confidence near-zero, both agree On Track. Got: ' + JSON.stringify({ composite: rmPerfEByName['GsBigBelow'].composite, peerComposite: rmPerfEByName['GsBigBelow'].peerComposite, confidence: rmPerfEByName['GsBigBelow'].confidence }));
    TestAssert_(rmPerfEByName['GsBigAbove'].composite > rmPerfEByName['GsBigAbove'].peerComposite * RM_PERF_FLAG_RATIO_GS_
      && rmPerfEByName['GsBigAbove'].confidence > 0.90 && rmPerfEByName['GsBigAbove'].classification === 'Below Expectations',
      'classifyRmPerformanceGs_ large-n regression: GsBigAbove (50% raw, well over peer*1.25) -- old rule would flag, new confidence near-certain, both agree Below Expectations. Got: ' + JSON.stringify({ composite: rmPerfEByName['GsBigAbove'].composite, peerComposite: rmPerfEByName['GsBigAbove'].peerComposite, confidence: rmPerfEByName['GsBigAbove'].confidence }));

    // E2. THE key test -- small-n new capability. GsPeer2: 95 leads, 58
    // violated + 37 clean. GsSmallBad: 5 leads, all 5 violated. Pooled
    // peerAvg (self-inclusive) = (58+5)/(95+5) = 63/100 = 0.63 exactly.
    // Hand-derived: shrunk = (5/13)*1 + (8/13)*0.63 = 0.772308, ratio =
    // 1.2259 (OLD rule: composite <= peerComposite*1.25, NOT flagged --
    // margin 0.024). z = (0.772308 - 0.63*1.25)/sd = -0.1356, confidence
    // ~= 0.4461 (NEW rule: >= RM_PERF_CONFIDENCE_THRESHOLD_GS_ 0.40 --
    // margin 0.046, flagged Below Expectations). This is the literal .gs
    // mirror of the originally-reported bug (0 RMs "Below Expectations"
    // under a narrow filter).
    const rmPerfE2 = rmPerfMakeSheet_();
    for (let i = 1; i <= 58; i++) rmPerfE2.sheet.appendRow(rmPerfBadRow_(rmPerfE2.header, 'E2-PEER-BAD-' + i, 'GsPeer2', rmPerfEDay));
    for (let i = 1; i <= 37; i++) rmPerfE2.sheet.appendRow(rmPerfCleanRow_(rmPerfE2.header, 'E2-PEER-CLEAN-' + i, 'GsPeer2', rmPerfEDay));
    for (let i = 1; i <= 5; i++) rmPerfE2.sheet.appendRow(rmPerfBadRow_(rmPerfE2.header, 'E2-SB-' + i, 'GsSmallBad', rmPerfEDay));
    const rmPerfE2Results = TestDRIL_rmPerformance_(rmPerfE2.ss);
    const gsSmallBad = rmPerfE2Results.filter(function (r) { return r.name === 'GsSmallBad'; })[0];
    TestAssert_(!!gsSmallBad && gsSmallBad.composite <= gsSmallBad.peerComposite * RM_PERF_FLAG_RATIO_GS_,
      'classifyRmPerformanceGs_ small-n: OLD point-estimate rule would NOT flag GsSmallBad (5/5 violated, but shrinkage at n=5 keeps composite under peerComposite*1.25). Got: ' + JSON.stringify(gsSmallBad && { composite: gsSmallBad.composite, peerComposite: gsSmallBad.peerComposite }));
    TestAssert_(!!gsSmallBad && gsSmallBad.classification === 'Below Expectations' && gsSmallBad.confidence >= RM_PERF_CONFIDENCE_THRESHOLD_GS_,
      'classifyRmPerformanceGs_ small-n: NEW confidence rule DOES flag GsSmallBad as Below Expectations (~44.6% confidence clears the 0.40 threshold). Got: ' + JSON.stringify(gsSmallBad && { classification: gsSmallBad.classification, confidence: gsSmallBad.confidence }));

    // E3. rmPerfNormalCdfGs_ reference values -- byte-for-byte port of
    // js/core-rm-performance.js's rmPerfNormalCdf; tests/frontend-harness.html
    // carries the identical 4 values to catch a porting typo
    // check-runtime-parity.py structurally cannot (a function, not a
    // plain-data literal).
    TestAssert_(Math.abs(rmPerfNormalCdfGs_(0) - 0.5) < 1e-6, 'rmPerfNormalCdfGs_(0) is 0.5, got ' + rmPerfNormalCdfGs_(0));
    TestAssert_(Math.abs(rmPerfNormalCdfGs_(0.8416) - 0.80) < 1e-4, 'rmPerfNormalCdfGs_(0.8416) is ~0.80, got ' + rmPerfNormalCdfGs_(0.8416));
    TestAssert_(Math.abs(rmPerfNormalCdfGs_(1.2816) - 0.90) < 1e-4, 'rmPerfNormalCdfGs_(1.2816) is ~0.90, got ' + rmPerfNormalCdfGs_(1.2816));
    TestAssert_(Math.abs(rmPerfNormalCdfGs_(-1.2816) - 0.10) < 1e-4, 'rmPerfNormalCdfGs_(-1.2816) is ~0.10, got ' + rmPerfNormalCdfGs_(-1.2816));

    // ---- reportRmPerformanceNow(): console-callable wrapper, smoke test ----
    const realSs2 = SpreadsheetApp;
    SpreadsheetApp = { getActiveSpreadsheet: function () { return TestMockSpreadsheet_({}); }, flush: function () {} };
    try {
      reportRmPerformanceNow(); // must not throw against a spreadsheet with no Movement_Log data at all yet
      TestAssert_(true, 'reportRmPerformanceNow: does not throw when there is no Movement_Log data yet');
    } finally {
      SpreadsheetApp = realSs2;
    }
    const realSs3 = SpreadsheetApp;
    SpreadsheetApp = { getActiveSpreadsheet: function () { return rmPerfA.ss; }, flush: function () {} };
    try {
      reportRmPerformanceNow(); // must not throw against real accumulated data either
      TestAssert_(true, 'reportRmPerformanceNow: does not throw against populated Movement_Log data');
    } finally {
      SpreadsheetApp = realSs3;
    }

    // ---- DR-02: forward-fill of the last known row onto capture days (twin of tests/frontend-harness.html "Forward-fill") ----
    TestAssertEqual_(RM_PERF_FORWARD_FILL_CAPTURE_DAYS_GS_, true, 'RM_PERF_FORWARD_FILL_CAPTURE_DAYS_GS_: the forward-fill switch is ON');
    const ffSheet = rmPerfMakeSheet_();
    const ffD1 = new Date('2026-09-01T18:00:00+05:30'), ffD2 = new Date('2026-09-02T18:00:00+05:30'), ffD3 = new Date('2026-09-03T18:00:00+05:30');
    const ffAssigned = new Date(ffD1.getTime() - 10 * 3600000);
    const ffRow = function (leadId, at, extra) { return rmPerfRowFor_(ffSheet.header, Object.assign({ snapshot_at: at, lead_id: leadId, client_id: 'C-' + leadId, RM: 'FF RM', current_stage: 'Suspect', lead_assigned_at: ffAssigned }, extra || {})); };
    [ffRow('FF-ANCHOR', ffD1), ffRow('FF-ANCHOR', ffD2, { call_attempts: 1 }), ffRow('FF-ANCHOR', ffD3, { call_attempts: 2 }),
      ffRow('FF-STALE', ffD1), ffRow('FF-CLOSES', ffD1), ffRow('FF-CLOSES', ffD2, { closing_reason: 'Not interested' }), ffRow('FF-LATE', ffD2)]
      .forEach(function (r) { ffSheet.sheet.appendRow(r); });
    const ffObs = reconstructRmPerformanceObservationsGs_(ffSheet.ss);
    const ffDays = function (id) { return Object.keys(ffObs.filter(function (o) { return o.leadId === id; }).reduce(function (m, o) { m[o.dayKey] = true; return m; }, {})).sort().join(','); };
    const ffK1 = istDayKeyGs_(ffD1), ffK2 = istDayKeyGs_(ffD2), ffK3 = istDayKeyGs_(ffD3);
    TestAssertEqual_(ffDays('FF-STALE'), [ffK1, ffK2, ffK3].join(','), 'reconstructRmPerformanceObservationsGs_ (DR-02): a lead whose only row is day 1 is still observed on days 2 and 3 (dedup-shaped history)');
    TestAssertEqual_(ffDays('FF-CLOSES'), ffK1, 'reconstructRmPerformanceObservationsGs_ (DR-02): a lead whose latest row says closed is not observed after it closed');
    TestAssertEqual_(ffDays('FF-LATE'), [ffK2, ffK3].join(','), 'reconstructRmPerformanceObservationsGs_ (DR-02): nothing is invented before a lead\'s first row');
    TestAssert_(ffObs.some(function (o) { return o.leadId === 'FF-STALE' && o.dayKey === ffK3 && o.rule === 'stageStuck48h' && o.violated; }),
      'reconstructRmPerformanceObservationsGs_ (DR-02): a filled day is evaluated as of that day (58h old on day 3, so stageStuck48h)');

    // ---- computeRmPerfEligibilityGs_ reads dates like computeSlaFlags_ (parseSlaDateGs_ when present; Date cells either way) ----
    const elHeader = TestFixture_leadsHeader_();
    const elNow = new Date('2026-09-02T18:00:00+05:30');
    const elCtx = computeRmPerfEligibilityGs_(TestDRIL_row_({ lead_assigned_at: new Date(elNow.getTime() - 10 * 3600000), last_connect_time: new Date(elNow.getTime() - 3600000) }), buildColIndex_(elHeader), elNow);
    TestAssert_(!!elCtx && elCtx.pastGrace && elCtx.isUnder48h && elCtx.hasConnected && elCtx.isCreatedThatDay, 'computeRmPerfEligibilityGs_: Date cells are read the same with or without SlaEngine.gs\'s parseSlaDateGs_');
    TestAssertEqual_(computeRmPerfEligibilityGs_(TestDRIL_row_({ lead_assigned_at: '' }), buildColIndex_(elHeader), elNow), null, 'computeRmPerfEligibilityGs_: a blank lead_assigned_at is undatable (null)');

    // 2026-10-19: Not Updated lost its "never connected past 10 minutes" branch, so its eligibility is pastGrace alone - a
    // never-connected lead 1h old is NOT eligible any more; at 4h it is. The renamed follow-up rule keeps its label in step.
    const elNotUpdated = RM_PERF_RULES_GS_.filter(function (r) { return r.key === 'isNotUpdated'; })[0];
    const elYoung = computeRmPerfEligibilityGs_(TestDRIL_row_({ lead_assigned_at: new Date(elNow.getTime() - 1 * 3600000), last_connect_time: '' }), buildColIndex_(elHeader), elNow);
    const elOlder = computeRmPerfEligibilityGs_(TestDRIL_row_({ lead_assigned_at: new Date(elNow.getTime() - 4 * 3600000), last_connect_time: '' }), buildColIndex_(elHeader), elNow);
    TestAssert_(elNotUpdated.eligible(elYoung) === false, 'RM_PERF_RULES_GS_ (2026-10-19): a never-connected lead 1h old is not eligible for Not Updated (inside grace)');
    TestAssert_(elNotUpdated.eligible(elOlder) === true, 'RM_PERF_RULES_GS_ (2026-10-19): a lead 4h old is eligible for Not Updated (past grace)');
    TestAssert_(!('neverConnectedPastWindow' in elYoung), 'computeRmPerfEligibilityGs_ (2026-10-19): no neverConnectedPastWindow field any more');
    TestAssertEqual_(RM_PERF_RULES_GS_.filter(function (r) { return r.key === 'followupOverdue'; })[0].label, 'No follow up in last 4 hours', 'RM_PERF_RULES_GS_ (2026-10-19): followupOverdue carries the renamed label');
  } finally {
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runDailyRmIssueLogTestsNow() { runDailyRmIssueLogTests_(); }
