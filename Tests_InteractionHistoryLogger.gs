/**
 * Tests: InteractionHistoryLogger.gs — the interaction-history capture log
 * and its de-dup. Run runInteractionHistoryLoggerTestsNow() from the
 * function dropdown, or via runAllTests() (Tests_RunAll.gs).
 */
function TestIHL_row_(header, overrides) {
  const defaults = {
    lead_id: 'L-X', client_id: 'C-X', RM: 'Test RM One', TL: 'Test A1 One', project: 'P', region: 'Pune',
    client: 'Client', lead_assigned_at: new Date(), group_source: 'google', source_bucket: 'Non-UTM',
    current_stage: 'Suspect', rm_is_active: true, call_attempts: 1,
  };
  const merged = Object.assign({}, defaults, overrides || {});
  return header.map(function (k) { return merged[k] !== undefined ? merged[k] : ''; });
}

function runInteractionHistoryLoggerTests_() {
  const now = new Date('2026-08-17T14:00:00+05:30');
  const header = TestFixture_leadsHeader_();
  const banner = header.map(function () { return ''; });

  const rows = [
    banner, header,
    // Real comment, classifies as a known outcome — MUST still be logged
    // here (unlike UnmatchedCommentLogger.gs, this is not outcome-filtered).
    TestIHL_row_(header, { lead_id: 'L-MATCHED', client_id: 'C-MATCHED', internal_status_comments: 'Test RM One: Not interested anymore - 2026-08-15 10:00' }),
    // Real comment, matches no keyword — must ALSO be logged here.
    TestIHL_row_(header, { lead_id: 'L-UNMATCHED', client_id: 'C-UNMATCHED', internal_status_comments: 'Test RM One: Client seemed happy with the pricing overall - 2026-08-15 10:00' }),
    // Closed lead — must be excluded regardless of comment content.
    TestIHL_row_(header, { lead_id: 'L-CLOSED', current_stage: 'Won', internal_status_comments: 'Test RM One: Client seemed happy overall - 2026-08-15 10:00' }),
    // No comment at all — nothing to record.
    TestIHL_row_(header, { lead_id: 'L-NOCOMMENT' }),
    // No-timestamp fallback path (last_comment field only) — still logged.
    TestIHL_row_(header, { lead_id: 'L-NOTIME', internal_status_comments: '', stage_comments: '', last_comment: 'Client mentioned something about a birthday party' }),
  ];

  const ss = TestMockSpreadsheet_({});
  const monthShort = 'leads'; // fixed tab name (no longer month-based) — see Core.gs's resolveTabName_
  ss._sheets[monthShort] = TestMockSheet_(monthShort, rows);

  TestEnv_setUp_('Tests_InteractionHistoryLogger', ss);
  try {
    // ---- ensureCommentHistorySheet_ ----
    const logSheet = ensureCommentHistorySheet_(ss);
    TestAssertEqual_(logSheet.getLastRow(), 1, 'ensureCommentHistorySheet_: a fresh sheet has just the header row');
    TestAssertContains_(logSheet.getRange(1, 1, 1, 9).getValues()[0].join(','), 'client_id', 'ensureCommentHistorySheet_: header includes client_id');

    // ---- logInteractionHistoryGs_: first run ----
    const { colIndex, dataRows } = readLeadsTab_(ss);
    const firstCount = logInteractionHistoryGs_(ss, dataRows, colIndex, now);
    TestAssertEqual_(firstCount, 3, 'logInteractionHistoryGs_: logs all 3 open leads with a real comment, regardless of outcome (L-MATCHED, L-UNMATCHED, L-NOTIME)');
    TestAssertEqual_(logSheet.getLastRow(), 4, 'logInteractionHistoryGs_: 3 new rows appended (4 total incl. header)');

    const loggedRows = logSheet.getRange(2, 1, 3, 9).getValues();
    const loggedIds = loggedRows.map(function (r) { return r[1]; });
    TestAssert_(loggedIds.indexOf('L-MATCHED') !== -1, 'logInteractionHistoryGs_: L-MATCHED (classifies as a real outcome) IS logged — not outcome-filtered like UnmatchedCommentLogger');
    TestAssert_(loggedIds.indexOf('L-UNMATCHED') !== -1, 'logInteractionHistoryGs_: L-UNMATCHED (real text, no keyword match) is logged');
    TestAssert_(loggedIds.indexOf('L-NOTIME') !== -1, 'logInteractionHistoryGs_: L-NOTIME (no-timestamp fallback path) is logged too');
    ['L-CLOSED', 'L-NOCOMMENT'].forEach(function (id) {
      TestAssert_(loggedIds.indexOf(id) === -1, 'logInteractionHistoryGs_: ' + id + ' is correctly NOT logged');
    });

    // 2026-12-12 (user request: never read only the latest comment): two comments added between runs are BOTH logged.
    {
      const ss2 = TestMockSpreadsheet_({});
      ss2._sheets['leads'] = TestMockSheet_('leads', [banner, header,
        TestIHL_row_(header, { lead_id: 'L-TWO', client_id: 'C-TWO', internal_status_comments: 'Test RM One: Ringing - 2026-08-16 10:00 | Test RM One: Client interested in 2bhk - 2026-08-16 18:00' })]);
      const t2 = readLeadsTab_(ss2);
      TestAssertEqual_(logInteractionHistoryGs_(ss2, t2.dataRows, t2.colIndex, now), 2, 'logInteractionHistoryGs_: every new comment on a lead is logged, not just the newest');
      TestAssertEqual_(logInteractionHistoryGs_(ss2, t2.dataRows, t2.colIndex, now), 0, 'logInteractionHistoryGs_: a re-run logs neither again');
    }

    const matchedRow = loggedRows[loggedIds.indexOf('L-MATCHED')];
    TestAssertEqual_(matchedRow[2], 'C-MATCHED', 'logInteractionHistoryGs_: client_id is carried through');
    TestAssertEqual_(matchedRow[6], 'Not interested anymore', 'logInteractionHistoryGs_: logs the real comment text verbatim');
    TestAssertEqual_(matchedRow[7], '2026-08-15 10:00', 'logInteractionHistoryGs_: logs the comment\'s own timestamp when one exists');

    const notimeRow = loggedRows[loggedIds.indexOf('L-NOTIME')];
    TestAssertEqual_(notimeRow[7], '', 'logInteractionHistoryGs_: comment_at is blank for the no-timestamp fallback case (nothing to report)');

    // ---- de-dup: a second run with UNCHANGED data logs nothing new ----
    const secondCount = logInteractionHistoryGs_(ss, dataRows, colIndex, now);
    TestAssertEqual_(secondCount, 0, 'logInteractionHistoryGs_: a second run against unchanged data logs 0 new rows — de-dup working');
    TestAssertEqual_(logSheet.getLastRow(), 4, 'logInteractionHistoryGs_: sheet row count is unchanged after the no-op second run');

    // ---- de-dup: a genuinely NEW comment on the SAME lead DOES get logged ----
    const leadsSheet = ss.getSheetByName(monthShort);
    const commentColIdx = colIndex.internal_status_comments + 1;
    const allLeadRows = leadsSheet.getRange(3, 1, leadsSheet.getLastRow() - 2, leadsSheet.getLastColumn()).getValues();
    const matchedRowIdx = allLeadRows.findIndex(function (r) { return r[colIndex.lead_id] === 'L-MATCHED'; });
    leadsSheet.getRange(3 + matchedRowIdx, commentColIdx, 1, 1).setValues([['Test RM One: Actually reconsidering - 2026-08-16 11:00']]);
    const { colIndex: colIndex2, dataRows: dataRows2 } = readLeadsTab_(ss);
    const thirdCount = logInteractionHistoryGs_(ss, dataRows2, colIndex2, now);
    TestAssertEqual_(thirdCount, 1, 'logInteractionHistoryGs_: a genuinely NEW comment on an already-logged lead produces exactly 1 new row');
    TestAssertEqual_(logSheet.getLastRow(), 5, 'logInteractionHistoryGs_: sheet now has 4 data rows total — the old L-MATCHED entry is NOT overwritten, the new one is appended alongside it');

    // ---- de-dup survives comment_at coming back as a real Date object ----
    // Same regression coverage as UnmatchedCommentLogger.gs's own test for
    // its 2026-09-03 production incident — this file copied that exact
    // de-dup mechanism from day one, so this proves the copy is correct,
    // not just that it looks similar.
    const dateSs = TestMockSpreadsheet_({});
    dateSs._sheets[monthShort] = TestMockSheet_(monthShort, [banner, header,
      TestIHL_row_(header, { lead_id: 'L-DATECELL', internal_status_comments: 'Test RM One: Already logged before this run - 2026-08-20 09:15' }),
    ]);
    const dateLogSheet = ensureCommentHistorySheet_(dateSs);
    // Same shape logInteractionHistoryGs_ itself writes, EXCEPT comment_at
    // is a real Date (as a real sheet would hand back), not the string
    // "2026-08-20 09:15" the write path actually sends.
    dateLogSheet.appendRow([
      '2026-08-20', 'L-DATECELL', 'C-DATECELL', 'Test RM One', 'Pune', 'P', 'Already logged before this run',
      new Date('2026-08-20T09:15:00+05:30'), '2026-08-20 09:20:00',
    ]);
    const { colIndex: dateColIndex, dataRows: dateDataRows } = readLeadsTab_(dateSs);
    const dateRunCount = logInteractionHistoryGs_(dateSs, dateDataRows, dateColIndex, now);
    TestAssertEqual_(dateRunCount, 0, 'logInteractionHistoryGs_: correctly recognizes an already-logged comment as a duplicate even when comment_at reads back as a Date object, not a string');
    TestAssertEqual_(dateLogSheet.getLastRow(), 2, 'logInteractionHistoryGs_: no duplicate row was appended for the Date-typed comment_at case');

    // ---- logInteractionHistoryNow (reads the leads tab itself) ----
    const freshSs = TestMockSpreadsheet_({});
    freshSs._sheets[monthShort] = TestMockSheet_(monthShort, [banner, header,
      TestIHL_row_(header, { lead_id: 'L-STANDALONE', internal_status_comments: 'Test RM One: Something entirely standalone - ' + Utilities.formatDate(TestFixture_daysAgo_(new Date(), 1), 'Asia/Kolkata', 'yyyy-MM-dd') + ' 09:00' /* real clock: must sit inside the 30-day window (IH-01/UC-01) */ }),
    ]);
    const realSs = SpreadsheetApp;
    SpreadsheetApp = { getActiveSpreadsheet: function () { return freshSs; }, flush: function () {} };
    try {
      logInteractionHistoryNow();
      const freshLogSheet = freshSs.getSheetByName(COMMENT_HISTORY_SHEET_);
      TestAssert_(!!freshLogSheet && freshLogSheet.getLastRow() === 2, 'logInteractionHistoryNow: end-to-end run (reads the leads tab itself) logs the one lead\'s comment');
    } finally {
      SpreadsheetApp = realSs;
    }
    // ---- pruneCommentHistory_ (added 2026-09-29) ----
    // Own isolated DriveApp mock — TestEnv_setUp_ does not swap DriveApp
    // (only Tests_MovementTracker.gs-style tests that actually archive do
    // this themselves), so each sub-block below swaps/restores it.
    const realDriveForPrune_ = DriveApp;
    const commentHistoryRow_ = function (dateStr, leadId) {
      return [dateStr, leadId, 'C-' + leadId, 'Test RM One', 'Pune', 'P', 'some real comment text', '', '2026-01-01 00:00:00'];
    };

    DriveApp = TestMockDriveApp_();
    try {
      // (a) mixed ages: 30-day cutoff from a fixed "now", old rows archived
      // + removed, recent rows kept untouched.
      const pruneNow = new Date('2026-09-29T12:00:00+05:30');
      const pruneSs = TestMockSpreadsheet_({});
      const pruneSheet = TestMockSheet_(COMMENT_HISTORY_SHEET_, [COMMENT_HISTORY_COLUMNS_,
        commentHistoryRow_('2026-08-01', 'L-OLD1'),  // ~59 days old -> dropped
        commentHistoryRow_('2026-08-20', 'L-OLD2'),  // ~40 days old -> dropped
        commentHistoryRow_('2026-09-10', 'L-RECENT1'), // ~19 days old -> kept
        commentHistoryRow_('2026-09-25', 'L-RECENT2'), // ~4 days old -> kept
      ]);
      pruneSs._sheets[COMMENT_HISTORY_SHEET_] = pruneSheet;
      const realNowFn = Date.now;
      Date.now = function () { return pruneNow.getTime(); };
      try {
        pruneCommentHistory_(pruneSs);
      } finally {
        Date.now = realNowFn;
      }
      TestAssertEqual_(pruneSheet.getLastRow(), 3, 'pruneCommentHistory_: 2 old rows dropped, header + 2 kept rows remain');
      const survivingIds = pruneSheet.getRange(2, 1, 2, 9).getValues().map(function (r) { return r[1]; });
      TestAssert_(survivingIds.indexOf('L-RECENT1') !== -1 && survivingIds.indexOf('L-RECENT2') !== -1, 'pruneCommentHistory_: both recent rows survive, in order');
      TestAssert_(survivingIds.indexOf('L-OLD1') === -1 && survivingIds.indexOf('L-OLD2') === -1, 'pruneCommentHistory_: both old rows are gone from the live sheet');
      const rootFolder = DriveApp._folders[ARCHIVE_ROOT_FOLDER_];
      const chSubfolder = rootFolder && rootFolder._folders[COMMENT_HISTORY_SHEET_];
      TestAssert_(!!chSubfolder && chSubfolder._filesList.length === 1, 'pruneCommentHistory_: exactly 1 archive CSV created for the 2 dropped rows');
      const archivedCsv = chSubfolder._filesList[0].getBlob().getDataAsString();
      TestAssertEqual_(archivedCsv.split('\n').length, 3, 'pruneCommentHistory_: archive CSV has 1 header + 2 data lines');
      TestAssertContains_(archivedCsv, 'L-OLD1', 'pruneCommentHistory_: archived CSV actually contains the dropped row data, not just a count');

      // (b) re-run safety: nothing left to prune is a clean no-op.
      const beforeLastRow = pruneSheet.getLastRow();
      Date.now = function () { return pruneNow.getTime(); };
      try { pruneCommentHistory_(pruneSs); } finally { Date.now = realNowFn; }
      TestAssertEqual_(pruneSheet.getLastRow(), beforeLastRow, 'pruneCommentHistory_: running again with nothing old enough to prune is a no-op');
      TestAssertEqual_(chSubfolder._filesList.length, 1, 'pruneCommentHistory_: the no-op re-run creates no additional archive file');

      // ---- S6 (2026-12-10): the old rows sit at the top -> only the date/lead_id columns and that block are read, one delete ----
      const s6Log = [];
      const s6Spy = function (sh) {
        const realGetRange = sh.getRange, realDelete = sh.deleteRows;
        sh.getRange = function (r, c, nr, nc) {
          const rg = realGetRange(r, c, nr, nc);
          const realGet = rg.getValues;
          rg.getValues = function () { s6Log.push('read ' + r + ',' + c + ',' + (nr || 1) + ',' + (nc || 1)); return realGet.apply(rg, arguments); };
          return rg;
        };
        sh.deleteRows = function (a, b) { s6Log.push('delete ' + a + ',' + b); return realDelete(a, b); };
        return function () { sh.getRange = realGetRange; sh.deleteRows = realDelete; };
      };
      const s6Sheet = TestMockSheet_(COMMENT_HISTORY_SHEET_, [COMMENT_HISTORY_COLUMNS_,
        commentHistoryRow_('2026-08-01', 'L-S6OLD1'), commentHistoryRow_('2026-08-02', 'L-S6OLD2'),
        commentHistoryRow_('2026-09-20', 'L-S6NEW1'), commentHistoryRow_('2026-09-21', 'L-S6NEW2'), commentHistoryRow_('2026-09-22', 'L-S6NEW3')]);
      const s6Ss = TestMockSpreadsheet_({});
      s6Ss._sheets[COMMENT_HISTORY_SHEET_] = s6Sheet;
      let s6Unspy = s6Spy(s6Sheet);
      Date.now = function () { return pruneNow.getTime(); };
      try { pruneCommentHistory_(s6Ss); } finally { Date.now = realNowFn; s6Unspy(); }
      TestAssertEqual_(s6Log.join(' | '), 'read 2,1,5,2 | read 1,1,1,10 | read 2,1,2,10 | read 2,1,2,2 | delete 2,2',
        'S6 prune: reads the date + lead_id columns, the header and the 2 old rows, re-checks them, then deletes them in one call - never every row x every column');
      TestAssertEqual_(s6Sheet.getRange(2, 2, s6Sheet.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; }).join(','), 'L-S6NEW1,L-S6NEW2,L-S6NEW3', 'S6 prune: the 3 newer rows remain, in order');
      TestAssertEqual_(chSubfolder._filesList.length, 2, 'S6 prune: one more archive file, for the 2 old rows');
      TestAssertContains_(chSubfolder._filesList[1].getBlob().getDataAsString(), 'L-S6OLD2', 'S6 prune: the archive holds the removed rows');

      // Nothing old: one read of the date + lead_id columns and nothing else.
      s6Log.length = 0;
      s6Unspy = s6Spy(s6Sheet);
      Date.now = function () { return pruneNow.getTime(); };
      try { pruneCommentHistory_(s6Ss); } finally { Date.now = realNowFn; s6Unspy(); }
      TestAssertEqual_(s6Log.join(' | '), 'read 2,1,3,2', 'S6 prune, nothing old: one read of the date + lead_id columns, nothing else');

      // Out of order (a newer row above an old one): the full rewrite as before, then the cleared tail row is deleted.
      const s6bSheet = TestMockSheet_(COMMENT_HISTORY_SHEET_, [COMMENT_HISTORY_COLUMNS_,
        commentHistoryRow_('2026-09-20', 'L-S6B-NEW1'), commentHistoryRow_('2026-08-01', 'L-S6B-OLD'), commentHistoryRow_('2026-09-21', 'L-S6B-NEW2')]);
      const s6bSs = TestMockSpreadsheet_({});
      s6bSs._sheets[COMMENT_HISTORY_SHEET_] = s6bSheet;
      s6Log.length = 0;
      s6Unspy = s6Spy(s6bSheet);
      Date.now = function () { return pruneNow.getTime(); };
      try { pruneCommentHistory_(s6bSs); } finally { Date.now = realNowFn; s6Unspy(); }
      TestAssertEqual_(s6Log.join(' | '), 'read 2,1,3,2 | read 1,1,1,10 | read 2,1,3,10 | delete 4,1', 'S6 prune, rows out of order: the full read and rewrite, then the cleared tail row is deleted');
      TestAssertEqual_(s6bSheet.getLastRow() + ':' + s6bSheet.getRange(2, 2, 2, 1).getValues().map(function (r) { return r[0]; }).join(','), '3:L-S6B-NEW1,L-S6B-NEW2', 'S6 prune, rows out of order: the old row is gone, both newer rows kept in order');

      // The top rows change while the archive is being written (a hand-run tool rewriting the tab): nothing is deleted this run.
      const s6dSheet = TestMockSheet_(COMMENT_HISTORY_SHEET_, [COMMENT_HISTORY_COLUMNS_, commentHistoryRow_('2026-08-01', 'L-S6D-OLD'), commentHistoryRow_('2026-09-20', 'L-S6D-NEW')]);
      const s6dSs = TestMockSpreadsheet_({});
      s6dSs._sheets[COMMENT_HISTORY_SHEET_] = s6dSheet;
      const realArchiveFn = archiveChunksVerifiedGs_;
      archiveChunksVerifiedGs_ = function () { const out = realArchiveFn.apply(null, arguments); s6dSheet._data[1][1] = 'L-S6D-MOVED'; return out; };
      Date.now = function () { return pruneNow.getTime(); };
      try { pruneCommentHistory_(s6dSs); } finally { Date.now = realNowFn; archiveChunksVerifiedGs_ = realArchiveFn; }
      TestAssertEqual_(s6dSheet.getLastRow() + ':' + s6dSheet.getRange(2, 2, 1, 1).getValue(), '3:L-S6D-MOVED', 'S6 prune: top rows that changed during the archive are not deleted - the next run prunes again');
    } finally {
      DriveApp = realDriveForPrune_;
    }

    DriveApp = TestMockDriveApp_();
    try {
      // (c) an unparseable date cell is KEPT, never guessed into pruning —
      // proves parseIstDayKeyOrDateGs_'s null case actually protects data,
      // not just that it returns null in isolation.
      const badDateSs = TestMockSpreadsheet_({});
      const badDateSheet = TestMockSheet_(COMMENT_HISTORY_SHEET_, [COMMENT_HISTORY_COLUMNS_,
        ['not a real date', 'L-BADDATE', 'C-BADDATE', 'Test RM One', 'Pune', 'P', 'comment', '', '2026-01-01 00:00:00'],
        commentHistoryRow_('2026-08-01', 'L-OLD3'), // genuinely old -> still dropped
      ]);
      badDateSs._sheets[COMMENT_HISTORY_SHEET_] = badDateSheet;
      const realNowFn2 = Date.now;
      Date.now = function () { return new Date('2026-09-29T12:00:00+05:30').getTime(); };
      try { pruneCommentHistory_(badDateSs); } finally { Date.now = realNowFn2; }
      TestAssertEqual_(badDateSheet.getLastRow(), 2, 'pruneCommentHistory_: unparseable-date row survives, genuinely-old row is dropped (1 header + 1 kept row)');
      TestAssertEqual_(badDateSheet.getRange(2, 2, 1, 1).getValues()[0][0], 'L-BADDATE', 'pruneCommentHistory_: the surviving row is specifically the unparseable-date one');
    } finally {
      DriveApp = realDriveForPrune_;
    }

    DriveApp = TestMockDriveApp_();
    try {
      // (d) chunking regression — same real-incident coverage as
      // the retired Movement_Log backup-tab removal's own test
      // (2026-09-28): 12,000 rows to drop must split into 3 archive files
      // (5000 + 5000 + 2000) via COMMENT_HISTORY_ARCHIVE_CHUNK_, not one.
      const chunkRows = [COMMENT_HISTORY_COLUMNS_];
      for (let i = 0; i < 12000; i++) chunkRows.push(commentHistoryRow_('2026-01-01', 'L-CHUNK' + i));
      const chunkSs = TestMockSpreadsheet_({});
      const chunkSheet = TestMockSheet_(COMMENT_HISTORY_SHEET_, chunkRows);
      chunkSs._sheets[COMMENT_HISTORY_SHEET_] = chunkSheet;
      const realNowFn3 = Date.now;
      Date.now = function () { return new Date('2026-09-29T12:00:00+05:30').getTime(); };
      try { pruneCommentHistory_(chunkSs); } finally { Date.now = realNowFn3; }
      const chunkRoot = DriveApp._folders[ARCHIVE_ROOT_FOLDER_];
      const chunkSubfolder = chunkRoot && chunkRoot._folders[COMMENT_HISTORY_SHEET_];
      TestAssertEqual_(chunkSubfolder._filesList.length, 3, 'pruneCommentHistory_: 12,000 dropped rows archive as exactly 3 chunk files (5000+5000+2000)');
      let totalArchivedLines = 0;
      chunkSubfolder._filesList.forEach(function (f) { totalArchivedLines += f.getBlob().getDataAsString().split('\n').length; });
      TestAssertEqual_(totalArchivedLines - 3, 12000, 'pruneCommentHistory_: total archived data rows across all chunks (minus 1 header line each) equals every dropped row');
      TestAssertEqual_(chunkSheet.getLastRow(), 1, 'pruneCommentHistory_: all 12,000 rows were old enough to drop — only the header remains');
    } finally {
      DriveApp = realDriveForPrune_;
    }
    DriveApp = TestMockDriveApp_();
    try {
      // (e) 2026-10-07 REGRESSION - multi-line comments. Real incident: this prune had been failing silently for days in
      // production ("Drive archive holds 6518 row(s) across 2 file(s) but 6369 were expected - refusing to prune"): the archive
      // check counted physical lines in the CSV, but a comment containing a line break is ONE record spread over several lines
      // (the CSV writer quotes it). 102 of the 6,369 expired rows had one. Every fixture above has single-line comments, which is
      // why nothing caught it. Comma, quote and CRLF cases are here too.
      const mlNow = new Date('2026-09-29T12:00:00+05:30');
      const mlSs = TestMockSpreadsheet_({});
      const multiLine = function (dateStr, leadId, comment) {
        const r = commentHistoryRow_(dateStr, leadId);
        r[6] = comment;
        return r;
      };
      const mlSheet = TestMockSheet_(COMMENT_HISTORY_SHEET_, [COMMENT_HISTORY_COLUMNS_,
        multiLine('2026-08-01', 'L-ML1', 'first line\nsecond line\nthird line'),
        multiLine('2026-08-02', 'L-ML2', 'He said "call me, later"\nthen hung up'),
        multiLine('2026-08-03', 'L-ML3', 'plain single line'),
        multiLine('2026-08-04', 'L-ML4', 'windows\r\nline break'),
        multiLine('2026-09-25', 'L-MLKEEP', 'recent\nmulti-line row stays'),
      ]);
      mlSs._sheets[COMMENT_HISTORY_SHEET_] = mlSheet;
      const realNowMl = Date.now;
      Date.now = function () { return mlNow.getTime(); };
      let mlThrew = '';
      try { pruneCommentHistory_(mlSs); } catch (e) { mlThrew = String(e && e.message || e); } finally { Date.now = realNowMl; }
      TestAssertEqual_(mlThrew, '', 'pruneCommentHistory_ (multi-line comments): the prune does NOT refuse - 4 records archived are 4 records, however many lines they span');
      TestAssertEqual_(mlSheet.getLastRow(), 2, 'pruneCommentHistory_ (multi-line comments): the 4 expired rows are removed (header + the 1 recent row remain)');
      TestAssertEqual_(mlSheet.getRange(2, 2, 1, 1).getValues()[0][0], 'L-MLKEEP', 'pruneCommentHistory_ (multi-line comments): the surviving row is the recent one, intact');
      const mlFolder = DriveApp._folders[ARCHIVE_ROOT_FOLDER_] && DriveApp._folders[ARCHIVE_ROOT_FOLDER_]._folders[COMMENT_HISTORY_SHEET_];
      const mlCsv = mlFolder && mlFolder._filesList[0] ? mlFolder._filesList[0].getBlob().getDataAsString() : '';
      TestAssert_(mlCsv.indexOf('first line\nsecond line\nthird line') !== -1 && mlCsv.indexOf('call me, later') !== -1, 'pruneCommentHistory_ (multi-line comments): the archive keeps each comment whole, line breaks and all');
    } finally {
      DriveApp = realDriveForPrune_;
    }
    // (f)/(g) 2026-10-08 (email audit P18): a prune whose archive cannot be proved leaves no surplus file behind, and a retry after a
    // failed sheet write reuses the archive instead of writing another copy (32 duplicate files in Drive, 2026-10-03..07).
    DriveApp = TestMockDriveApp_();
    try {
      const rbNow = new Date('2026-09-29T12:00:00+05:30');
      const rbSeed = function () {
        return TestMockSheet_(COMMENT_HISTORY_SHEET_, [COMMENT_HISTORY_COLUMNS_,
          commentHistoryRow_('2026-08-01', 'L-RB1'), commentHistoryRow_('2026-08-20', 'L-RB2'), commentHistoryRow_('2026-09-25', 'L-RBKEEP')]);
      };
      const withRbNow = function (fn) {
        const realN = Date.now;
        Date.now = function () { return rbNow.getTime(); };
        try { return fn(); } finally { Date.now = realN; }
      };
      // (f) the archive cannot be proved
      const rbRoot = DriveApp.createFolder(ARCHIVE_ROOT_FOLDER_);
      const rbFolder = rbRoot.createFolder(COMMENT_HISTORY_SHEET_);
      const rbRealCreate = rbFolder.createFile;
      rbFolder.createFile = function (n, content, mime) { return rbRealCreate.call(rbFolder, n, content.split('\n').slice(0, -1).join('\n'), mime); };
      const rbSheet = rbSeed();
      const rbSs = TestMockSpreadsheet_({});
      rbSs._sheets[COMMENT_HISTORY_SHEET_] = rbSheet;
      let rbThrew = '';
      withRbNow(function () { try { pruneCommentHistory_(rbSs); } catch (e) { rbThrew = String(e && e.message || e); } });
      TestAssertContains_(rbThrew, 'refusing to prune', 'pruneCommentHistory_ (unprovable archive): the prune refuses');
      TestAssertEqual_(rbSheet.getLastRow(), 4, 'pruneCommentHistory_ (unprovable archive): nothing is deleted from the sheet');
      TestAssert_(rbFolder._filesList.length >= 1 && rbFolder._filesList.every(function (f) { return f.isTrashed(); }), 'pruneCommentHistory_ (unprovable archive): the archive file it wrote is trashed, not left behind');
      TestAssert_(!rbRoot._files[ARCHIVE_MANIFEST_FILE_], 'pruneCommentHistory_ (unprovable archive): no archive_log.csv row for a discarded file');
      rbFolder.createFile = rbRealCreate;
      withRbNow(function () { pruneCommentHistory_(rbSs); });
      TestAssertEqual_(rbSheet.getLastRow(), 2, 'pruneCommentHistory_ (unprovable archive): the next run, with Drive healthy again, prunes normally');
      TestAssertEqual_(rbFolder._filesList.filter(function (f) { return !f.isTrashed(); }).length, 1, 'pruneCommentHistory_ (unprovable archive): exactly one live archive file results');

      // (g) the sheet write fails AFTER a good archive: the retry reuses that archive
      DriveApp = TestMockDriveApp_();
      const rtSheet = rbSeed();
      const rtRealGetRange = rtSheet.getRange;
      let rtFailNext = true;
      rtSheet.getRange = function (r, c, nr, nc) {
        const rng = rtRealGetRange(r, c, nr, nc);
        const realSet = rng.setValues;
        rng.setValues = function (v) {
          if (rtFailNext) { rtFailNext = false; throw new Error('simulated sheet write failure'); }
          return realSet.call(rng, v);
        };
        return rng;
      };
      // S6 (2026-12-10): an old top block is now removed with one deleteRows instead of a rewrite - that call fails the same way.
      const rtRealDelete = rtSheet.deleteRows;
      rtSheet.deleteRows = function () {
        if (rtFailNext) { rtFailNext = false; throw new Error('simulated sheet write failure'); }
        return rtRealDelete.apply(rtSheet, arguments);
      };
      const rtSs = TestMockSpreadsheet_({});
      rtSs._sheets[COMMENT_HISTORY_SHEET_] = rtSheet;
      let rtThrew = '';
      withRbNow(function () { try { pruneCommentHistory_(rtSs); } catch (e) { rtThrew = String(e && e.message || e); } });
      TestAssertContains_(rtThrew, 'simulated sheet write failure', 'pruneCommentHistory_ (failed write): the prune fails');
      const rtRoot = DriveApp._folders[ARCHIVE_ROOT_FOLDER_];
      const rtFolder = rtRoot._folders[COMMENT_HISTORY_SHEET_];
      TestAssertEqual_(rtFolder._filesList.filter(function (f) { return !f.isTrashed(); }).length, 1, 'pruneCommentHistory_ (failed write): the good archive is kept (the rows may be the only copy)');
      TestAssert_(!rtRoot._files[ARCHIVE_MANIFEST_FILE_], 'pruneCommentHistory_ (failed write): the ledger is not written for rows that are still in the sheet');
      withRbNow(function () { pruneCommentHistory_(rtSs); });
      TestAssertEqual_(rtSheet.getLastRow(), 2, 'pruneCommentHistory_ (failed write): the retry prunes the sheet');
      TestAssertEqual_(rtFolder._filesList.length, 1, 'pruneCommentHistory_ (failed write): the retry REUSES the archive - still one file in Drive, not a second copy');
      const rtLedger = rtRoot._files[ARCHIVE_MANIFEST_FILE_]._content.split('\n');
      TestAssertEqual_(rtLedger.length, 2, 'pruneCommentHistory_ (failed write): archive_log.csv lists the archive exactly once (header + 1)');
    } finally {
      DriveApp = realDriveForPrune_;
    }

    // ---- IH-02 (2026-10-13): ts whitespace normalised before keys; comment_at written normalised ----
    TestAssertEqual_(commentTsNormaliseGs_(' 2026-08-15   10:00 '), '2026-08-15 10:00', 'commentTsNormaliseGs_: collapses whitespace runs and trims');
    TestAssertEqual_(commentHistoryDedupKeyGs_('L-1', { ts: '2026-08-15  10:00', comment: 'x' }), commentHistoryDedupKeyGs_('L-1', { ts: '2026-08-15 10:00', comment: 'y' }),
      'commentHistoryDedupKeyGs_: the same comment keys identically however the ts was spaced');
    TestAssertEqual_(commentHistoryReadBackKeyGs_('L-1', new Date('2026-08-15T10:00:00+05:30'), 'x', null), 'L-1|2026-08-15 10:00',
      'commentHistoryReadBackKeyGs_: a Date-converted comment_at cell reads back as the written text (IST fallback zone)');
    TestAssertEqual_(commentHistoryReadBackKeyGs_('L-1', '2026-08-15  10:00', 'x', null), 'L-1|2026-08-15 10:00', 'commentHistoryReadBackKeyGs_: a text cell is normalised too');
    TestAssertEqual_(commentLogSheetTimeZoneGs_(TestMockSpreadsheet_({})), 'Asia/Kolkata', 'commentLogSheetTimeZoneGs_: falls back to IST when the spreadsheet zone cannot be read');
    const wsSs = TestMockSpreadsheet_({});
    const wsRows = [banner, header, TestIHL_row_(header, { lead_id: 'L-WS', client_id: 'C-WS', internal_status_comments: 'Test RM One: Will call back - 2026-08-15  10:00' })];
    const wsRead = { colIndex: buildColIndex_(header), dataRows: wsRows.slice(2) };
    TestAssertEqual_(logInteractionHistoryGs_(wsSs, wsRead.dataRows, wsRead.colIndex, now), 1, 'logInteractionHistoryGs_ (IH-02): a double-spaced ts is logged once');
    const wsSheet = wsSs.getSheetByName(COMMENT_HISTORY_SHEET_);
    TestAssertEqual_(wsSheet.getRange(2, 8, 1, 1).getValues()[0][0], '2026-08-15 10:00', 'logInteractionHistoryGs_ (IH-02): comment_at is written as the normalised text');
    TestAssertEqual_(logInteractionHistoryGs_(wsSs, wsRead.dataRows, wsRead.colIndex, now), 0, 'logInteractionHistoryGs_ (IH-02): the second run reads it back as already logged');

    // ---- IH-01 (2026-10-13): a comment older than the retention window is not logged again after the prune ----
    TestAssert_(commentBeyondRetentionGs_('2026-07-01 10:00', now, COMMENT_HISTORY_RETENTION_DAYS_), 'commentBeyondRetentionGs_: a 47-day-old comment is beyond the 30-day window');
    TestAssert_(!commentBeyondRetentionGs_('2026-08-10 10:00', now, COMMENT_HISTORY_RETENTION_DAYS_), 'commentBeyondRetentionGs_: a 7-day-old comment is inside it');
    TestAssert_(!commentBeyondRetentionGs_(null, now, COMMENT_HISTORY_RETENTION_DAYS_), 'commentBeyondRetentionGs_: no ts (last_comment fallback) is never treated as old');
    const reNow = new Date();
    const reOldTs = Utilities.formatDate(TestFixture_daysAgo_(reNow, 45), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
    const reLoggedDay = istDayKeyGs_(TestFixture_daysAgo_(reNow, 44));
    const reSs = TestMockSpreadsheet_({});
    const reSheet = TestMockSheet_(COMMENT_HISTORY_SHEET_, [COMMENT_HISTORY_COLUMNS_, [reLoggedDay, 'L-OLD', 'C-OLD', 'Test RM One', 'Pune', 'P', 'Will call back', reOldTs, reLoggedDay + ' 10:00:00']]);
    reSs._sheets[COMMENT_HISTORY_SHEET_] = reSheet;
    const reRows = [banner, header, TestIHL_row_(header, { lead_id: 'L-OLD', client_id: 'C-OLD', internal_status_comments: 'Test RM One: Will call back - ' + reOldTs })];
    const realDriveIh01 = DriveApp;
    DriveApp = TestMockDriveApp_();
    try {
      pruneCommentHistory_(reSs);
      TestAssertEqual_(reSheet.getLastRow(), 1, 'IH-01 fixture: the 44-day-old row is pruned');
      TestAssertEqual_(logInteractionHistoryGs_(reSs, reRows.slice(2), buildColIndex_(header), reNow), 0,
        'logInteractionHistoryGs_ (IH-01): prune, then scan - the pruned comment (still the lead\'s latest) is NOT logged again');
    } finally {
      DriveApp = realDriveIh01;
    }

    // ---- 2026-12-09: hard time limit inside the step + follow-up run ----
    const bigRows = function (n, prefix) {
      const out = [];
      for (let i = 0; i < n; i++) out.push(TestIHL_row_(header, { lead_id: prefix + i, client_id: 'C' + i, internal_status_comments: 'Test RM One: note ' + i + ' - 2026-08-15 10:00' }));
      return out;
    };
    const cIdx = buildColIndex_(header);

    // Time limit in the lead loop: stops at the first clock check (lead 200), writes what it found, says it is incomplete.
    const tlSs = TestMockSpreadsheet_({});
    const tlRows = bigRows(450, 'L-TL');
    const tlRes = {};
    const tlFirst = logInteractionHistoryGs_(tlSs, tlRows, cIdx, now, { nowMs: function () { return 1000; }, deadlineMs: 500, result: tlRes });
    TestAssertEqual_(tlFirst, 200, 'time limit: the scan stops at the first clock check past the deadline and writes the 200 comments it found');
    TestAssertEqual_(tlRes.complete, false, 'time limit: the result says the log is incomplete');
    TestAssertEqual_(tlRes.appended, 200, 'time limit: result.appended matches what was written');
    const tlSecond = logInteractionHistoryGs_(tlSs, tlRows, cIdx, now);
    TestAssertEqual_(tlSecond, 250, 'time limit: the next run (no deadline) logs exactly the 250 that were left - nothing lost');
    TestAssertEqual_(tlSs.getSheetByName(COMMENT_HISTORY_SHEET_).getLastRow(), 451, 'time limit: 450 rows in total, no duplicates');
    const tlNoLimitRes = {};
    logInteractionHistoryGs_(tlSs, tlRows, cIdx, now, { result: tlNoLimitRes });
    TestAssertEqual_(tlNoLimitRes.complete, true, 'no deadline: the result says complete');

    // Time limit between write chunks: all 600 found, only the first 250-row chunk written.
    const chSs = TestMockSpreadsheet_({});
    let chCalls = 0;
    const chRes = {};
    const chFirst = logInteractionHistoryGs_(chSs, bigRows(600, 'L-CH'), cIdx, now, { nowMs: function () { chCalls++; return chCalls <= 2 ? 0 : 1000; }, deadlineMs: 500, result: chRes });
    TestAssertEqual_(chFirst, COMMENT_HISTORY_WRITE_CHUNK_, 'time limit between chunks: only the first chunk is written once the clock passes the deadline');
    TestAssertEqual_(chRes.complete, false, 'time limit between chunks: incomplete');

    // One log at a time: a fresh running mark makes another call stand down; a stale one (killed run) is ignored and cleared.
    const busySs = TestMockSpreadsheet_({});
    const busyRows = bigRows(3, 'L-BUSY');
    PropertiesService.getScriptProperties().setProperty(COMMENT_HISTORY_LOG_RUNNING_PROP_, new Date().toISOString());
    const busyRes = {};
    TestAssertEqual_(logInteractionHistoryGs_(busySs, busyRows, cIdx, now, { result: busyRes }), 0, 'busy guard: a log run already going makes this call write nothing');
    TestAssertEqual_(busyRes.skippedBusy, true, 'busy guard: the result says it stood down');
    PropertiesService.getScriptProperties().setProperty(COMMENT_HISTORY_LOG_RUNNING_PROP_, new Date(Date.now() - 40 * 60000).toISOString());
    TestAssertEqual_(logInteractionHistoryGs_(busySs, busyRows, cIdx, now), 3, 'busy guard: a 40-minute-old mark (a killed run) is ignored');
    TestAssertEqual_(PropertiesService.getScriptProperties().getProperty(COMMENT_HISTORY_LOG_RUNNING_PROP_), null, 'busy guard: the mark is cleared when the run ends');

    // ---- S6 (2026-12-10): an append past the sheet's last grid row first adds exactly the rows it writes ----
    const grSs = TestMockSpreadsheet_({});
    TestAssertEqual_(logInteractionHistoryGs_(grSs, bigRows(2, 'L-GR'), cIdx, now), 2, 'grid: 2 comments logged into a new tab');
    const grSheet = grSs.getSheetByName(COMMENT_HISTORY_SHEET_);
    const grCalls = [];
    const grInsert = grSheet.insertRowsAfter;
    grSheet.insertRowsAfter = function (after, howMany) { grCalls.push(after + '+' + howMany); return grInsert(after, howMany); };
    grSheet._maxRows = grSheet.getLastRow(); // no spare row left (the prune deletes rows now instead of clearing them)
    TestAssertEqual_(logInteractionHistoryGs_(grSs, bigRows(5, 'L-GR'), cIdx, now), 3, 'grid: the 3 new comments are logged');
    TestAssertEqual_(grCalls.join(','), '3+3', 'grid: the grid grows by exactly the 3 rows written, before the write');
    grCalls.length = 0;
    grSheet._maxRows = 500;
    TestAssertEqual_(logInteractionHistoryGs_(grSs, bigRows(6, 'L-GR'), cIdx, now), 1, 'grid: 1 more comment logged');
    TestAssertEqual_(grCalls.length, 0, 'grid: with room to spare, no row is added');
    grSheet.insertRowsAfter = grInsert;

    // ---- 2026-12-10: stored de-dup key (the snapshot timeouts of 9 and 10 Dec) ----
    const keyCol = COMMENT_HISTORY_COLUMNS_.indexOf('dedup_key') + 1;
    const commentCol = COMMENT_HISTORY_COLUMNS_.indexOf('comment') + 1;
    TestAssertEqual_(keyCol, 10, 'stored key: dedup_key is the 10th column, after every existing one');
    const kSs = TestMockSpreadsheet_({});
    const kRows = bigRows(3, 'L-KEY');
    TestAssertEqual_(logInteractionHistoryGs_(kSs, kRows, cIdx, now), 3, 'stored key: 3 new comments logged');
    const kSheet = kSs.getSheetByName(COMMENT_HISTORY_SHEET_);
    TestAssertEqual_(kSheet.getRange(1, keyCol, 1, 1).getValue(), 'dedup_key', 'stored key: a new tab gets the dedup_key header');
    TestAssertEqual_(kSheet.getRange(2, keyCol, 3, 1).getValues().map(function (r) { return r[0]; }).join(','), 'L-KEY0|2026-08-15 10:00,L-KEY1|2026-08-15 10:00,L-KEY2|2026-08-15 10:00',
      'stored key: each appended row stores the exact key the de-dup checks');
    // With every key stored, the next run reads the key column only - never the comment text.
    const kReads = [];
    const kOrigGetRange = kSheet.getRange;
    kSheet.getRange = function (row, col, nr, nc) {
      const range = kOrigGetRange(row, col, nr, nc);
      const origGet = range.getValues;
      range.getValues = function () { kReads.push({ row: row, col: col, nc: nc || 1 }); return origGet.call(range); };
      return range;
    };
    TestAssertEqual_(logInteractionHistoryGs_(kSs, kRows, cIdx, now), 0, 'stored key: the next run logs nothing again');
    TestAssert_(kReads.length > 0 && kReads.every(function (r) { return r.row < 2 || !(r.col <= commentCol && r.col + r.nc - 1 >= commentCol); }),
      'stored key: with every key stored, the de-dup reads only the key column, not the comment text');
    kSheet.getRange = kOrigGetRange;

    // Rows logged before the key column existed: their keys are rebuilt from the row exactly as before (a comment_at cell Sheets
    // turned into a Date formatted back to its text), then stored; the comments are not logged again.
    const oSs = TestMockSpreadsheet_({});
    const oSheet = TestMockSheet_(COMMENT_HISTORY_SHEET_, [COMMENT_HISTORY_COLUMNS_.slice(0, 9),
      ['2026-08-15', 'L-OLDK0', 'C0', 'Test RM One', 'Pune', 'P', 'note 0', '2026-08-15 10:00', '2026-08-15 12:00:00'],
      ['2026-08-15', 'L-OLDK1', 'C1', 'Test RM One', 'Pune', 'P', 'note 1', new Date('2026-08-15T10:00:00+05:30'), '2026-08-15 12:00:00']]);
    oSs._sheets[COMMENT_HISTORY_SHEET_] = oSheet;
    const oRows = bigRows(3, 'L-OLDK');
    TestAssertEqual_(logInteractionHistoryGs_(oSs, oRows, cIdx, now), 1, 'rows without a stored key: recognised by the rebuilt key - only the one genuinely new comment is logged');
    TestAssertEqual_(oSheet.getRange(1, keyCol, 1, 1).getValue(), 'dedup_key', 'rows without a stored key: the existing tab gets the dedup_key header');
    TestAssertEqual_(oSheet.getRange(2, keyCol, 3, 1).getValues().map(function (r) { return r[0]; }).join(','), 'L-OLDK0|2026-08-15 10:00,L-OLDK1|2026-08-15 10:00,L-OLDK2|2026-08-15 10:00',
      'rows without a stored key: the rebuilt keys are stored (the Date cell as its text), and the new row carries its own');
    TestAssertEqual_(logInteractionHistoryGs_(oSs, oRows, cIdx, now), 0, 'rows without a stored key: the next run finds all three keys stored and logs nothing');

    // A column 10 someone uses for something else is never written to; the de-dup still works by rebuilding the keys.
    const fSs = TestMockSpreadsheet_({});
    const fSheet = TestMockSheet_(COMMENT_HISTORY_SHEET_, [COMMENT_HISTORY_COLUMNS_.slice(0, 9).concat(['my notes']),
      ['2026-08-15', 'L-FOR0', 'C0', 'Test RM One', 'Pune', 'P', 'note 0', '2026-08-15 10:00', '2026-08-15 12:00:00', 'keep me']]);
    fSs._sheets[COMMENT_HISTORY_SHEET_] = fSheet;
    TestAssertEqual_(logInteractionHistoryGs_(fSs, bigRows(2, 'L-FOR'), cIdx, now), 1, 'foreign column 10: the de-dup still works (keys rebuilt from the rows)');
    TestAssertEqual_(fSheet.getRange(1, keyCol, 3, 1).getValues().map(function (r) { return r[0]; }).join(','), 'my notes,keep me,', 'foreign column 10: its header and cells are left alone, and no key is written into it');

    // Out of time while reading the keys: nothing is appended (the de-dup set would be incomplete), and the result says so.
    const dlLogged = [COMMENT_HISTORY_COLUMNS_];
    for (let i = 0; i < COMMENT_LOG_KEY_READ_CHUNK_ + 1; i++) dlLogged.push(['2026-08-15', 'L-DL' + i, '', '', '', '', 'x', '2026-08-15 10:00', '', 'L-DL' + i + '|2026-08-15 10:00']);
    const dlSs = TestMockSpreadsheet_({});
    dlSs._sheets[COMMENT_HISTORY_SHEET_] = TestMockSheet_(COMMENT_HISTORY_SHEET_, dlLogged);
    const dlRes = {};
    TestAssertEqual_(logInteractionHistoryGs_(dlSs, bigRows(2, 'L-NEWDL'), cIdx, now, { nowMs: function () { return 1000; }, deadlineMs: 500, result: dlRes }), 0,
      'time limit while reading the de-dup keys: nothing is appended');
    TestAssertEqual_(dlRes.complete, false, 'time limit while reading the de-dup keys: the result says incomplete, so the catch-up run logs these comments');
    TestAssertEqual_(dlSs.getSheetByName(COMMENT_HISTORY_SHEET_).getLastRow(), COMMENT_LOG_KEY_READ_CHUNK_ + 2, 'time limit while reading the de-dup keys: the tab is untouched');
    const dlOk = {};
    TestAssertEqual_(logInteractionHistoryGs_(dlSs, bigRows(2, 'L-NEWDL'), cIdx, now, { result: dlOk }), 2, 'no time limit: the 2 new comments are logged after the 10,001 stored keys are read in two chunks');
    TestAssertEqual_(dlOk.complete, true, 'no time limit: complete');

    // ---- 2026-12-09: the snapshot catch-up run (MovementTracker.gs, "Catch-up run") ----
    const realScriptAppIh = ScriptApp;
    const realCu = { mlp: pruneMovementLog_, chp: pruneCommentHistory_, ump: pruneUnmatchedCommentsLog_, coh: persistDailyCohortHistoryGs_, ums: scanUnmatchedCommentsGs_, chl: logInteractionHistoryGs_, rows: readSnapshotLeadRowsGs_, keys: _liveDedupKeysGs_ };
    let cuOrder = [];
    let cuClock = 0;
    let cuAdvance = {};
    let cuChComplete = true;
    let cuUmComplete = true;
    const cuStep = function (tag) { return function () { cuOrder.push(tag); cuClock += (cuAdvance[tag] || 1000); }; };
    const setLeftovers = function (rec) { PropertiesService.getScriptProperties().setProperty(SNAPSHOT_CATCHUP_PROPERTY_, JSON.stringify(rec)); };
    const snapRec = function (status, minsAgo) { writeEmailJobRunGs_('snapshotPeriodic', { day: istDayKeyGs_(new Date()), startedAt: new Date(Date.now() - minsAgo * 60000).toISOString(), status: status }); };
    try {
      // Scheduling.
      ScriptApp = TestMockScriptApp_([]);
      TestAssertEqual_(scheduleSnapshotLeftoversGs_(['Comment_History log'], 1), true, 'catch-up: scheduled');
      TestAssertEqual_(ScriptApp._state.created.length, 1, 'catch-up: one one-time trigger is created');
      TestAssertEqual_(ScriptApp._state.created[0].fnName + '|' + ScriptApp._state.created[0].afterMs, SNAPSHOT_CATCHUP_FN_ + '|300000', 'catch-up: it runs continueSnapshotLeftovers 5 minutes later');
      TestAssertEqual_(readSnapshotLeftoversGs_().phases.join(','), 'Comment_History log', 'catch-up: the record says what is waiting');
      ScriptApp = TestMockScriptApp_([SNAPSHOT_CATCHUP_FN_]);
      TestAssertEqual_(scheduleSnapshotLeftoversGs_(['Movement_Log prune', 'SLA_History write'], 1), true, 'catch-up: adding to a pending catch-up counts as scheduled');
      TestAssertEqual_(ScriptApp._state.created.length, 0, 'catch-up: no second trigger while one is pending (trigger slots are scarce)');
      TestAssertEqual_(readSnapshotLeftoversGs_().phases.join(','), 'Movement_Log prune,Comment_History log', 'catch-up: the steps are merged, in catch-up order (maintenance first), and the SLA_History write is never caught up');
      TestAssertEqual_(scheduleSnapshotLeftoversGs_(['Comment_History log'], SNAPSHOT_CATCHUP_MAX_ + 1), false, 'catch-up: the chain stops after the maximum number of catch-up runs');
      TestAssertEqual_(PropertiesService.getScriptProperties().getProperty(SNAPSHOT_CATCHUP_PROPERTY_), null, 'catch-up: …and its record is cleared');
      TestAssertEqual_(scheduleSnapshotLeftoversGs_(['SLA_History write'], 1), false, 'catch-up: nothing catch-up-able - nothing scheduled');
      ScriptApp = { getProjectTriggers: function () { throw new Error('simulated: too many triggers'); } };
      TestAssertEqual_(scheduleSnapshotLeftoversGs_(['Comment_History log'], 1), false, 'catch-up: no free trigger slot - returns false and does not throw');

      // The handler, with every step stubbed.
      pruneMovementLog_ = cuStep('MLp'); pruneCommentHistory_ = cuStep('CHp'); pruneUnmatchedCommentsLog_ = cuStep('UMp'); persistDailyCohortHistoryGs_ = cuStep('COH');
      scanUnmatchedCommentsGs_ = function (a, b, c, d, o) { cuOrder.push('UMs'); cuClock += (cuAdvance.UMs || 1000); if (o && o.result) o.result.complete = cuUmComplete; return 0; };
      logInteractionHistoryGs_ = function (a, b, c, d, o) { cuOrder.push('CHl'); cuClock += (cuAdvance.CHl || 1000); if (o && o.result) { o.result.complete = cuChComplete; o.result.skippedBusy = false; } return 0; };
      readSnapshotLeadRowsGs_ = function () { return { colIndex: {}, dataRows: [] }; };
      _liveDedupKeysGs_ = function () { return {}; };
      const runCu = function (advance) { cuOrder = []; cuClock = 0; cuAdvance = advance || {}; return continueSnapshotLeftovers({ nowMs: function () { return cuClock; } }); };

      ScriptApp = TestMockScriptApp_([SNAPSHOT_CATCHUP_FN_, 'snapshotPeriodic']);
      PropertiesService.getScriptProperties().deleteProperty(SNAPSHOT_CATCHUP_PROPERTY_);
      TestAssertEqual_(runCu(), null, 'catch-up handler: nothing waiting - does nothing');
      TestAssertEqual_(ScriptApp._state.deleted.join(','), SNAPSHOT_CATCHUP_FN_, 'catch-up handler: deletes its own trigger, never the snapshot\'s');

      ScriptApp = TestMockScriptApp_([]);
      setLeftovers({ since: new Date().toISOString(), attempts: 1, phases: SNAPSHOT_CATCHUP_PHASES_ });
      snapRec('running', 5);
      TestAssertEqual_(runCu(), null, 'catch-up handler: stands down while a snapshot is running');
      TestAssertEqual_(cuOrder.length + '|' + PropertiesService.getScriptProperties().getProperty(SNAPSHOT_CATCHUP_PROPERTY_), '0|null', 'catch-up handler: …runs no step and closes the record (the snapshot does the work)');

      snapRec('running', 80); // a killed run: its record stays "running" for ever
      setLeftovers({ since: new Date().toISOString(), attempts: 1, phases: SNAPSHOT_CATCHUP_PHASES_ });
      writeSnapshotMaintenanceOwedGs_({ 'Movement_Log prune': { since: new Date().toISOString(), runs: 1 }, 'Comment_History prune': { since: new Date().toISOString(), runs: 1 } });
      const cuAll = runCu();
      TestAssertEqual_(cuOrder.join(','), 'MLp,CHp,UMp,COH,UMs,CHl', 'catch-up handler: after a killed snapshot it does every catch-up step, maintenance first');
      TestAssert_(cuAll && cuAll.left.length === 0 && cuAll.failed.length === 0, 'catch-up handler: …nothing left, nothing failed');
      TestAssertEqual_(PropertiesService.getScriptProperties().getProperty(SNAPSHOT_CATCHUP_PROPERTY_), null, 'catch-up handler: …its record is closed');
      TestAssertEqual_(PropertiesService.getScriptProperties().getProperty(SNAPSHOT_MAINTENANCE_OWED_PROPERTY_), null, 'catch-up handler: …and the maintenance it did is no longer owed');
      TestAssertEqual_(ScriptApp._state.created.length, 0, 'catch-up handler: …and nothing more is scheduled');
      cuOrder = []; cuClock = 0; cuAdvance = {};
      const cuNow = runSnapshotCatchupNow();
      TestAssertEqual_(cuOrder.join(','), 'MLp,CHp,UMp,COH,UMs,CHl', 'runSnapshotCatchupNow: queues every catch-up step and runs them at once');
      TestAssert_(cuNow && cuNow.left.length === 0 && PropertiesService.getScriptProperties().getProperty(SNAPSHOT_CATCHUP_PROPERTY_) === null, 'runSnapshotCatchupNow: …and leaves nothing waiting');

      snapRec('completed', 60);
      const sinceCu = '2026-12-09T07:14:00.000Z';
      setLeftovers({ since: sinceCu, attempts: 1, phases: ['Comment_History log', 'Daily_Cohort_History persist'] });
      cuChComplete = false;
      const cuPart = runCu();
      TestAssertEqual_(cuOrder.join(','), 'COH,CHl', 'catch-up handler: does only the steps that were left');
      TestAssertEqual_(cuPart.left.join(','), 'Comment_History log', 'catch-up handler: a Comment_History log that stops at its limit is left again');
      const cuNext = readSnapshotLeftoversGs_();
      TestAssertEqual_(cuNext.phases.join(',') + '|' + cuNext.attempts + '|' + cuNext.since, 'Comment_History log|2|' + sinceCu, 'catch-up handler: …and handed to the next catch-up (attempt 2, same start time)');
      TestAssertEqual_(ScriptApp._state.created.length, 1, 'catch-up handler: …which gets its own one-time trigger');
      cuChComplete = true;

      ScriptApp = TestMockScriptApp_([]);
      setLeftovers({ since: sinceCu, attempts: 1, phases: ['Unmatched_Comments_Log scan'] });
      cuUmComplete = false;
      const cuUm = runCu();
      TestAssertEqual_(cuUm.left.join(','), 'Unmatched_Comments_Log scan', 'catch-up handler: an Unmatched scan that stops at its time limit (2026-12-10) is left again too');
      cuUmComplete = true;

      ScriptApp = TestMockScriptApp_([]);
      setLeftovers({ since: sinceCu, attempts: 1, phases: SNAPSHOT_CATCHUP_PHASES_ });
      const cuSlow = runCu({ MLp: 900000 });
      TestAssertEqual_(cuOrder.join(','), 'MLp', 'catch-up handler: a 15-minute prune uses up its budget - no further step STARTS');
      TestAssertEqual_(cuSlow.left.join(','), 'Comment_History prune,Unmatched_Comments_Log prune,Daily_Cohort_History persist,Unmatched_Comments_Log scan,Comment_History log', 'catch-up handler: …the rest is left for the next catch-up');

      ScriptApp = TestMockScriptApp_([]);
      pruneCommentHistory_ = function () { cuOrder.push('CHp'); throw new Error('prune broke (catch-up test)'); };
      setLeftovers({ since: sinceCu, attempts: 1, phases: ['Comment_History prune', 'Comment_History log'] });
      writeSnapshotMaintenanceOwedGs_({ 'Comment_History prune': { since: sinceCu, runs: 1 } });
      const cuFail = runCu();
      TestAssertEqual_(cuFail.failed.join(',') + '|' + cuFail.left.length, 'Comment_History prune|0', 'catch-up handler: a step that throws is reported as failed, not retried, and the run carries on');
      TestAssertEqual_(cuOrder.join(','), 'CHp,CHl', 'catch-up handler: …the next step still ran');
      TestAssert_(readSnapshotMaintenanceOwedGs_()['Comment_History prune'], 'catch-up handler: …and a failed maintenance step stays owed for the next snapshot');
    } finally {
      ScriptApp = realScriptAppIh;
      pruneMovementLog_ = realCu.mlp; pruneCommentHistory_ = realCu.chp; pruneUnmatchedCommentsLog_ = realCu.ump; persistDailyCohortHistoryGs_ = realCu.coh;
      scanUnmatchedCommentsGs_ = realCu.ums; logInteractionHistoryGs_ = realCu.chl; readSnapshotLeadRowsGs_ = realCu.rows; _liveDedupKeysGs_ = realCu.keys;
    }
  } finally {
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runInteractionHistoryLoggerTestsNow() { runInteractionHistoryLoggerTests_(); }
