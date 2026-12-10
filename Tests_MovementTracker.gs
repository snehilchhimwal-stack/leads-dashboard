/**
 * Tests: MovementTracker.gs — snapshot capture, pruning, and the
 * automatic SLA_History write. Run runMovementTrackerTestsNow() from the
 * function dropdown, or via runAllTests() (Tests_RunAll.gs).
 */
function runMovementTrackerTests_() {
  const now = new Date('2026-08-17T14:00:00+05:30');

  const leadsHeader = TestFixture_leadsHeader_();
  const bannerRow = leadsHeader.map(function () { return ''; }); // row 1 = banner, matches real sheets
  function leadRow(overrides) {
    const defaults = {
      lead_id: 'L-1', client_id: 'C-1', RM: 'Test RM One', TL: 'Test A1 One', project: 'P', region: 'Test Region',
      client: 'Client', lead_assigned_at: now, group_source: 'google', source_bucket: 'Non-UTM',
      current_stage: 'Suspect', rm_is_active: true, call_attempts: 1,
    };
    const merged = Object.assign({}, defaults, overrides || {});
    return leadsHeader.map(function (k) { return merged[k] !== undefined ? merged[k] : ''; });
  }

  const monthShort = 'leads'; // fixed tab name (no longer month-based) — see Core.gs's resolveTabName_
  const leadsSheet = TestMockSheet_(monthShort, [bannerRow, leadsHeader, leadRow({}), leadRow({ lead_id: '' /* blank lead_id: must be skipped */ }), leadRow({ lead_id: 'L-2', client_id: 'C-2', RM: 'Test RM Two' })]);
  const ss = TestMockSpreadsheet_({});
  ss._sheets[monthShort] = leadsSheet;

  // Every capture stamps the rows it appends with the REAL clock (`const now = new Date()` in snapshotOpenLeads_), and the dedup
  // lookup (_latestContentHashByKeyGs_, and its browser twin latestMovementLogHashByKey) keeps the FIRST of two rows of one lead
  // that carry an identical snapshot_at (strict >). Production captures are hours apart so that tie cannot happen there, but this
  // in-memory mock runs a whole capture in well under a millisecond: two captures of one lead could tie, the next capture then
  // compared its live hash with the OLDER row's, read that lead as changed, and appended a second row (the F23 slow run saw
  // "2 changed leads, not 1" in ~5% of runs - Movement_Log rows for L-M / Test RM Two, Prospect then Opportunity, both stamped
  // the same millisecond). capture_ spins until the clock has passed the END of the previous capture, so every capture's `now`
  // is strictly later than the one before it. Nothing is faked and no assertion is relaxed. A frozen clock cannot hang it: the
  // spin is capped and a stuck clock is reported by name instead of as a confusing count mismatch.
  let lastCaptureEndMs_ = 0;
  function capture_(label, opts) {
    const floorMs = lastCaptureEndMs_;
    for (let spins = 0; spins < 5000000 && Date.now() <= floorMs; spins++) { /* busy-wait for the real clock to advance by >=1ms */ }
    if (Date.now() <= floorMs) TestAssert_(false, 'capture_ (test helper): the real clock did not advance, so two captures could share a snapshot_at');
    try {
      return snapshotOpenLeads_(label, opts);
    } finally {
      lastCaptureEndMs_ = Date.now();
    }
  }

  TestEnv_setUp_('Tests_MovementTracker', ss);
  try {
    // ---- ensureMovementLogSheet_: fresh creation + header self-heal ----
    const logSheet = ensureMovementLogSheet_(ss);
    TestAssertEqual_(logSheet.getLastRow(), 1, 'ensureMovementLogSheet_: a fresh sheet has just the header row');
    const headerRow = logSheet.getRange(1, 1, 1, logSheet.getLastColumn()).getValues()[0];
    TestAssertContains_(headerRow.join(','), 'stage_comments', 'ensureMovementLogSheet_: header includes every SNAPSHOT_COLUMNS_ field');

    // Simulate an old sheet missing a trailing column, confirm self-heal appends it.
    const oldHeaders = ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_.slice(0, -1)); // drop the last column
    const staleSs = TestMockSpreadsheet_({ 'Movement_Log': TestMockSheet_('Movement_Log', [oldHeaders]) });
    const healedSheet = ensureMovementLogSheet_(staleSs);
    const healedHeader = healedSheet.getRange(1, 1, 1, healedSheet.getLastColumn()).getValues()[0];
    TestAssertContains_(healedHeader.join(','), SNAPSHOT_COLUMNS_[SNAPSHOT_COLUMNS_.length - 1], 'ensureMovementLogSheet_: self-heals a missing trailing header column on an existing sheet');

    // ---- 2026-09-25 regression: content_hash ALREADY exists and a NEW
    // SNAPSHOT_COLUMNS_ field is missing (the exact shape opp_at hit in
    // production). The old self-heal appended the new header AFTER
    // content_hash while every writer puts the value BEFORE it, so the
    // dedup read the wrong column and re-appended every lead on every
    // run (~52k junk rows, 09-22..09-23). The test above only covered a
    // sheet with NO content_hash column yet, which is why this slipped. ----
    const legacyHeader = ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_.slice(0, -1)).concat(['content_hash']);
    const legacyRow = function (hash) { return [now, 'legacy'].concat(SNAPSHOT_COLUMNS_.slice(0, -1).map(function () { return 'v'; })).concat([hash]); };
    const legacySs = TestMockSpreadsheet_({ 'Movement_Log': TestMockSheet_('Movement_Log', [legacyHeader, legacyRow('HASH-A'), legacyRow('HASH-B')]) });
    const legacyHealed = ensureMovementLogSheet_(legacySs);
    const canonicalHeader = ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_).concat(['content_hash']);
    TestAssertEqual_(legacyHealed.getRange(1, 1, 1, canonicalHeader.length).getValues()[0].join(','), canonicalHeader.join(','), 'ensureMovementLogSheet_ (2026-09-25 regression): a sheet that already has content_hash gets the missing field header INSERTED before it — the exact canonical order every writer uses, not appended after the hash');
    TestAssertEqual_(legacyHealed.getLastColumn(), canonicalHeader.length, 'ensureMovementLogSheet_ (2026-09-25 regression): no stray extra column is left behind');
    const healedRow2 = legacyHealed.getRange(2, 1, 1, canonicalHeader.length).getValues()[0];
    TestAssertEqual_(healedRow2[canonicalHeader.length - 1], 'HASH-A', 'ensureMovementLogSheet_ (2026-09-25 regression): an existing row keeps its hash under content_hash (shifted right together with its header)');
    TestAssertEqual_(healedRow2[2 + SNAPSHOT_COLUMNS_.indexOf('opp_at')], '', 'ensureMovementLogSheet_ (2026-09-25 regression): the newly inserted column is blank for a row written before it existed');

    // assertMovementLogHeaderAligned_: the canonical header passes; the
    // exact broken shape (content_hash, then the appended opp_at) throws.
    let canonicalThrew = false;
    try { assertMovementLogHeaderAligned_(legacyHealed); } catch (e) { canonicalThrew = true; }
    TestAssert_(!canonicalThrew, 'assertMovementLogHeaderAligned_: a canonical header passes');
    const misalignedSheet = TestMockSheet_('Movement_Log', [legacyHeader.concat(['opp_at'])]);
    let misalignedMsg = '';
    try { assertMovementLogHeaderAligned_(misalignedSheet); } catch (e) { misalignedMsg = String(e); }
    TestAssertContains_(misalignedMsg, 'refusing to append', 'assertMovementLogHeaderAligned_: the 2026-09-22 shape (opp_at header appended after content_hash) is refused, not silently written into');

    // Cross-runtime hash parity: a fixed known-answer vector, asserted
    // identically against js/sheets-writeback.js's leadContentHash in
    // tests/frontend-harness.html. Derived independently (Python, SHA-256
    // over the field list joined with a real NUL, lead_id 'L-1',
    // call_attempts 7, everything else blank). It changes whenever
    // SNAPSHOT_COLUMNS_ changes -- recompute it AND update the harness
    // copy together. The second value is what the live copy computed
    // until 2026-09-25 (a space where the NUL belongs), pinned so the
    // separator cannot silently regress to it.
    const hashVector = _leadContentHashGs_(function (k) { return ({ lead_id: 'L-1', call_attempts: 7 })[k]; });
    TestAssertEqual_(hashVector, 'd692122a3012092b490e4d7bf0a0e6a19c617af2d8f0d69672ac0d7f5bce5210', '_leadContentHashGs_: known-answer vector (NUL-joined) matches the independently computed digest — and the browser\'s leadContentHash asserts the SAME value');
    TestAssert_(hashVector !== 'e13e3a113deee08175291af6284d5fafea98b0621cddcdcd7668c8ce6230b99f', '_leadContentHashGs_: does not hash with a space in place of the NUL (the 2026-09-25 live-copy corruption)');

    // ---- _leadContentHashGs_ / Utilities.computeDigest: correctness
    // against real, external NIST SHA-256 test vectors, not just "the
    // mock doesn't crash" — a subtly-wrong hash implementation would
    // still pass every OTHER dedup test below (both writers would agree
    // with themselves consistently) while being silently wrong. ----
    const sha256Empty = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, '');
    const sha256EmptyHex = sha256Empty.map(function (b) { return (b < 0 ? b + 256 : b).toString(16).padStart(2, '0'); }).join('');
    TestAssertEqual_(sha256EmptyHex, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'Utilities.computeDigest (test shim): SHA-256 of the empty string matches the standard NIST test vector');
    const sha256Abc = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'abc');
    const sha256AbcHex = sha256Abc.map(function (b) { return (b < 0 ? b + 256 : b).toString(16).padStart(2, '0'); }).join('');
    TestAssertEqual_(sha256AbcHex, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'Utilities.computeDigest (test shim): SHA-256 of "abc" matches the standard NIST test vector');

    // ---- snapshotOpenLeads_: writes rows, skips blank lead_id, triggers SLA_History ----
    capture_('test snapshot label');
    const afterSnap = ss.getSheetByName('Movement_Log');
    TestAssertEqual_(afterSnap.getLastRow(), 3, 'snapshotOpenLeads_: writes exactly 2 data rows (3 total incl. header) — the blank-lead_id row is correctly skipped, and the FIRST capture of a lead always writes (no prior hash to compare against)');
    const slaHistory = ss.getSheetByName('SLA_History');
    TestAssert_(!!slaHistory && slaHistory.getLastRow() === 2, 'snapshotOpenLeads_: also writes exactly one SLA_History row (header + 1) via writeSlaHistorySnapshot_');
    const afterFirstHeader = afterSnap.getRange(1, 1, 1, afterSnap.getLastColumn()).getValues()[0];
    TestAssertContains_(afterFirstHeader.join(','), 'content_hash', 'snapshotOpenLeads_: Movement_Log\'s header now includes the trailing content_hash column');
    const afterFirstRows = afterSnap.getRange(2, 1, 2, afterSnap.getLastColumn()).getValues();
    TestAssert_(afterFirstRows.every(function (r) { return typeof r[r.length - 1] === 'string' && r[r.length - 1].length === 64; }), 'snapshotOpenLeads_: every written row carries a real 64-char SHA-256 hex content_hash, not blank');

    // ---- Content-hash dedup (Lead History & Versioning Review, Phase 6)
    // — the exact gap Phase 1 of that review found: NO existing test
    // covered "capture the same lead twice with no changes". ----
    capture_('test snapshot label — repeat, unchanged');
    TestAssertEqual_(afterSnap.getLastRow(), 3, 'snapshotOpenLeads_ (dedup): an immediate repeat capture with NO field changes writes ZERO new Movement_Log rows — still header + 2, not header + 4');
    const runsAfterUnchanged = ss.getSheetByName('Movement_Log_Runs');
    TestAssert_(!!runsAfterUnchanged, 'snapshotOpenLeads_ (dedup): Movement_Log_Runs is created automatically on first use');
    TestAssertEqual_(runsAfterUnchanged.getLastRow(), 3, 'snapshotOpenLeads_ (dedup): Movement_Log_Runs still gets a new row for the unchanged run (header + 2 runs so far) — "a capture happened" stays recorded independently of whether any lead\'s content changed, the exact separation Phase 2 of the review found missing');
    const unchangedRunRow = runsAfterUnchanged.getRange(3, 1, 1, MOVEMENT_LOG_RUNS_COLUMNS_.length).getValues()[0];
    TestAssertEqual_(unchangedRunRow[2], 2, 'snapshotOpenLeads_ (dedup): Movement_Log_Runs.lead_count_seen counts both real leads (blank lead_id already excluded)');
    TestAssertEqual_(unchangedRunRow[3], 0, 'snapshotOpenLeads_ (dedup): Movement_Log_Runs.leads_changed is 0 for a genuinely unchanged run');

    // Now change ONE field on L-1 (current_stage) and capture again —
    // exactly one new Movement_Log row for L-1, L-2 still not duplicated.
    leadsSheet.getRange(3, 1, 1, leadsHeader.length).setValues([leadRow({ current_stage: 'Prospect' })]);
    capture_('test snapshot label — one field changed');
    TestAssertEqual_(afterSnap.getLastRow(), 4, 'snapshotOpenLeads_ (dedup): a real field change on one lead (L-1: Suspect -> Prospect) writes exactly ONE new row — L-2 (unchanged) still does not get a duplicate');
    const newestRow = afterSnap.getRange(4, 1, 1, afterSnap.getLastColumn()).getValues()[0];
    const stageColIdx = 2 + SNAPSHOT_COLUMNS_.indexOf('current_stage'); // +2 for snapshot_at/snapshot_label, 1-indexed
    TestAssertEqual_(newestRow[stageColIdx], 'Prospect', 'snapshotOpenLeads_ (dedup): the new row carries the CHANGED value, not the old one');
    const firstRowHash = afterFirstRows[0][afterFirstRows[0].length - 1];
    TestAssert_(newestRow[newestRow.length - 1] !== firstRowHash, 'snapshotOpenLeads_ (dedup): the changed row\'s content_hash differs from the lead\'s original hash');
    const runsAfterChanged = runsAfterUnchanged.getRange(4, 1, 1, MOVEMENT_LOG_RUNS_COLUMNS_.length).getValues()[0];
    TestAssertEqual_(runsAfterChanged[3], 1, 'snapshotOpenLeads_ (dedup): Movement_Log_Runs.leads_changed correctly reports 1 for this run');

    // ---- opp_at content-hash sensitivity (added 2026-09-21) ----
    // L-2 has been captured twice already (both with opp_at blank, never
    // deduped-away since it was always identical to itself). A lead
    // reaching Opportunity between captures is exactly the real-world
    // case CONTENT_HASH_DATE_FIELDS_ must not silently ignore -- if
    // opp_at weren't correctly folded into the hash, this capture would
    // wrongly dedup away as "unchanged" and the transition would never
    // land in Movement_Log at all.
    const oppAtNow = new Date('2026-08-17T15:00:00+05:30');
    leadsSheet.getRange(5, 1, 1, leadsHeader.length).setValues([leadRow({ lead_id: 'L-2', client_id: 'C-2', RM: 'Test RM Two', current_stage: 'Opportunity', opp_at: oppAtNow })]);
    capture_('test snapshot label — opp_at set');
    TestAssertEqual_(afterSnap.getLastRow(), 5, 'snapshotOpenLeads_ (dedup): L-2 reaching Opportunity (opp_at blank -> set) is NOT deduped away -- writes a real new row');
    const oppAtColIdx = 2 + SNAPSHOT_COLUMNS_.indexOf('opp_at');
    const oppAtRow = afterSnap.getRange(5, 1, 1, afterSnap.getLastColumn()).getValues()[0];
    TestAssert_(oppAtRow[oppAtColIdx] instanceof Date, 'snapshotOpenLeads_: opp_at lands in Movement_Log as a real Date value, matching lead_assigned_at/last_connect_time\'s own handling');

    // ---- 2026-09-25 regression, end to end: a Movement_Log whose header
    // has content_hash and opp_at in the WRONG order (what production had
    // for three days) must make the capture fail loudly and append
    // nothing — not re-append every lead. Then, with the header restored,
    // an unchanged repeat capture must write zero rows again. ----
    const misalignedLog = ss.getSheetByName('Movement_Log');
    const goodHeaderRow = misalignedLog.getRange(1, 1, 1, misalignedLog.getLastColumn()).getValues()[0];
    const badHeaderRow = goodHeaderRow.slice();
    const lastTwo = badHeaderRow.length - 2;
    badHeaderRow[lastTwo] = 'content_hash';
    badHeaderRow[lastTwo + 1] = 'opp_at';
    misalignedLog.getRange(1, 1, 1, badHeaderRow.length).setValues([badHeaderRow]);
    const rowsBeforeMisaligned = misalignedLog.getLastRow();
    let misalignedRunMsg = '';
    try { capture_('test snapshot label — misaligned header'); } catch (e) { misalignedRunMsg = String(e); }
    TestAssertContains_(misalignedRunMsg, 'refusing to append', 'snapshotOpenLeads_ (2026-09-25 regression): with content_hash/opp_at in the wrong header order the capture FAILS LOUDLY instead of silently re-appending every lead');
    TestAssertEqual_(misalignedLog.getLastRow(), rowsBeforeMisaligned, 'snapshotOpenLeads_ (2026-09-25 regression): the refused capture appended nothing');
    misalignedLog.getRange(1, 1, 1, goodHeaderRow.length).setValues([goodHeaderRow]);
    capture_('test snapshot label — header restored, unchanged');
    TestAssertEqual_(misalignedLog.getLastRow(), rowsBeforeMisaligned, 'snapshotOpenLeads_ (2026-09-25 regression): once the header is restored an unchanged repeat capture writes ZERO rows again (dedup reads the real hash column)');

    // ---- removeDedupIncidentRowsNow (one-off remediation, 2026-09-25) ----
    // Destructive, so every abort guard is asserted to leave the sheet untouched.
    const incidentLog = ss.getSheetByName('Movement_Log');
    const incidentRuns = ss.getSheetByName('Movement_Log_Runs');
    const incidentWidth = incidentLog.getLastColumn();
    const incidentRow = function (whenIso, leadId) {
      const r = []; for (let c = 0; c < incidentWidth; c++) r.push('');
      r[0] = new Date(whenIso); r[1] = 'incident'; r[2] = leadId; // col 3 is lead_id
      r[incidentWidth - 1] = 'hash-' + leadId;
      return r;
    };
    const rowsBeforeIncident = incidentLog.getLastRow();
    const runsBeforeIncident = incidentRuns.getLastRow();
    const appendIncident = function (rowsArr) { incidentLog.getRange(incidentLog.getLastRow() + 1, 1, rowsArr.length, incidentWidth).setValues(rowsArr); };
    const realDriveForIncident = DriveApp;
    DriveApp = TestMockDriveApp_();
    try {
      // (a) count mismatch: 3 rows in the window, Runs says 2 -> abort, nothing deleted
      appendIncident([incidentRow('2026-09-22T13:00:00+05:30', 'X1'), incidentRow('2026-09-22T13:00:00+05:30', 'X2'), incidentRow('2026-09-23T06:00:00+05:30', 'X3')]);
      incidentRuns.getRange(incidentRuns.getLastRow() + 1, 1, 2, 4).setValues([[new Date('2026-09-22T13:00:00+05:30'), 'r1', 100, 2], [new Date('2026-09-23T06:00:00+05:30'), 'r2', 100, 0]]);
      let incidentMsg = '';
      try { removeDedupIncidentRowsNow(); } catch (e) { incidentMsg = String(e); }
      TestAssertContains_(incidentMsg, 'do not match', 'removeDedupIncidentRowsNow: refuses when the rows in the window do not match what Movement_Log_Runs recorded');
      TestAssertEqual_(incidentLog.getLastRow(), rowsBeforeIncident + 3, 'removeDedupIncidentRowsNow: a refused run deletes nothing');
      // (b) non-contiguous: a row from outside the window sits between window rows -> abort
      incidentRuns.getRange(incidentRuns.getLastRow(), 4, 1, 1).setValues([[1]]); // now Runs sums to 3 (matches count)
      incidentLog.getRange(rowsBeforeIncident + 2, 1, 1, 1).setValues([[new Date('2026-09-25T09:00:00+05:30')]]); // middle row falls outside the window
      // window now has 2 rows but Runs says 3 -> mismatch OR non-contiguous; both abort. Make it a pure contiguity case:
      incidentRuns.getRange(incidentRuns.getLastRow(), 4, 1, 1).setValues([[0]]); // Runs sums to 2, window has 2 (first and third) with a gap
      let gapMsg = '';
      try { removeDedupIncidentRowsNow(); } catch (e) { gapMsg = String(e); }
      TestAssertContains_(gapMsg, 'contiguous', 'removeDedupIncidentRowsNow: refuses when the window rows are not one contiguous block');
      TestAssertEqual_(incidentLog.getLastRow(), rowsBeforeIncident + 3, 'removeDedupIncidentRowsNow: the contiguity abort also deletes nothing');
      // (c) happy path: restore the middle row into the window, Runs sums to 3 -> archived, verified, deleted
      incidentLog.getRange(rowsBeforeIncident + 2, 1, 1, 1).setValues([[new Date('2026-09-22T18:00:00+05:30')]]);
      incidentRuns.getRange(incidentRuns.getLastRow(), 4, 1, 1).setValues([[1]]);
      const keptFirstRow = incidentLog.getRange(2, 1, 1, incidentWidth).getValues()[0];
      removeDedupIncidentRowsNow();
      TestAssertEqual_(incidentLog.getLastRow(), rowsBeforeIncident, 'removeDedupIncidentRowsNow: removes exactly the window rows and nothing else');
      TestAssertEqual_(incidentLog.getRange(2, 1, 1, incidentWidth).getValues()[0], keptFirstRow, 'removeDedupIncidentRowsNow: rows outside the window are untouched');
      const incidentRoot = DriveApp.getFoldersByName(ARCHIVE_ROOT_FOLDER_).next();
      const incidentFolder = incidentRoot.getFoldersByName('Movement_Log').next();
      TestAssertEqual_(incidentFolder._filesList.length, 1, 'removeDedupIncidentRowsNow: wrote exactly one archive CSV, only on the successful run');
      TestAssertEqual_((incidentFolder._filesList[0]._content.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z,/gm) || []).length, 3, 'removeDedupIncidentRowsNow: the archive holds all 3 removed rows');
      const rowsAfterRemoval = incidentLog.getLastRow();
      removeDedupIncidentRowsNow();
      TestAssertEqual_(incidentLog.getLastRow(), rowsAfterRemoval, 'removeDedupIncidentRowsNow: safe to re-run (finds nothing in the window)');
    } finally {
      DriveApp = realDriveForIncident;
    }

    // ---- removeStaleMovementLogBackupTabNow (one-off, 2026-09-28) ----
    // Destructive (deletes a whole tab), so every guard is asserted, same
    // discipline as removeDedupIncidentRowsNow above.
    const staleBackupHeader = ['snapshot_at', 'snapshot_label', 'lead_id', 'client_id', 'RM', 'TL', 'project', 'region', 'client', 'lead_assigned_at'];
    const staleBackupRow = function (whenIso, leadId) {
      const r = []; for (let c = 0; c < staleBackupHeader.length; c++) r.push('');
      r[0] = new Date(whenIso); r[1] = 'backup'; r[2] = leadId;
      return r;
    };
    const realDriveForStaleBackup = DriveApp;
    const realSpreadsheetAppForStaleBackup = SpreadsheetApp;
    DriveApp = TestMockDriveApp_();
    try {
      // (a) not found at all -> no-op, does not throw.
      const noTabSs = TestMockSpreadsheet_({});
      SpreadsheetApp = { getActiveSpreadsheet: function () { return noTabSs; } };
      let missingThrew = false;
      try { removeStaleMovementLogBackupTabNow(); } catch (e) { missingThrew = true; }
      TestAssertEqual_(missingThrew, false, 'removeStaleMovementLogBackupTabNow: the tab genuinely not existing is a clean no-op, not a throw');

      // (b) wrong header shape -> refuses, deletes nothing.
      const wrongShapeSs = TestMockSpreadsheet_({});
      wrongShapeSs._sheets[STALE_MOVEMENT_LOG_BACKUP_TAB_] = TestMockSheet_(STALE_MOVEMENT_LOG_BACKUP_TAB_, [
        ['not_snapshot_at', 'x', 'not_lead_id'],
        ['a', 'b', 'c'],
      ]);
      SpreadsheetApp = { getActiveSpreadsheet: function () { return wrongShapeSs; } };
      let shapeMsg = '';
      try { removeStaleMovementLogBackupTabNow(); } catch (e) { shapeMsg = String(e); }
      TestAssertContains_(shapeMsg, 'does not look like', 'removeStaleMovementLogBackupTabNow: refuses a tab whose header does not match the expected backup shape');
      TestAssertEqual_(!!wrongShapeSs.getSheetByName(STALE_MOVEMENT_LOG_BACKUP_TAB_), true, 'removeStaleMovementLogBackupTabNow: a shape-refused tab is left untouched, not deleted');

      // (b2) right header shape, but a row with a non-Date snapshot_at (a
      // corrupted row that would silently under-count in the archive's own
      // ISO-timestamp-line check) -> the archived-count guard catches it
      // and refuses, same as removeDedupIncidentRowsNow's own count guard.
      // Own isolated DriveApp mock so its (expected) partial archive file
      // doesn't skew the happy-path test's folder-file-count assertion below.
      const corruptRowSs = TestMockSpreadsheet_({});
      const corruptRow = staleBackupRow('2026-09-12T00:00:00+05:30', 'B-3');
      corruptRow[0] = 'not a real date'; // breaks archiveRowsToDriveCsv_'s ISO-timestamp rendering for this one row
      corruptRowSs._sheets[STALE_MOVEMENT_LOG_BACKUP_TAB_] = TestMockSheet_(STALE_MOVEMENT_LOG_BACKUP_TAB_, [staleBackupHeader, corruptRow]);
      SpreadsheetApp = { getActiveSpreadsheet: function () { return corruptRowSs; } };
      const driveForCorruptRow = DriveApp;
      DriveApp = TestMockDriveApp_();
      let countMsg = '';
      try { removeStaleMovementLogBackupTabNow(); } catch (e) { countMsg = String(e); } finally { DriveApp = driveForCorruptRow; }
      TestAssertContains_(countMsg, 'were expected', 'removeStaleMovementLogBackupTabNow: refuses when the archive does not hold the same row count as the sheet, even with the right header shape');
      TestAssertEqual_(!!corruptRowSs.getSheetByName(STALE_MOVEMENT_LOG_BACKUP_TAB_), true, 'removeStaleMovementLogBackupTabNow: a count-mismatch-refused tab is left untouched, not deleted');

      // (c) happy path: right shape, archived, verified, deleted.
      const realBackupSs = TestMockSpreadsheet_({});
      realBackupSs._sheets[STALE_MOVEMENT_LOG_BACKUP_TAB_] = TestMockSheet_(STALE_MOVEMENT_LOG_BACKUP_TAB_, [
        staleBackupHeader,
        staleBackupRow('2026-09-10T12:00:00+05:30', 'B-1'),
        staleBackupRow('2026-09-17T09:00:00+05:30', 'B-2'),
      ]);
      SpreadsheetApp = { getActiveSpreadsheet: function () { return realBackupSs; } };
      removeStaleMovementLogBackupTabNow();
      TestAssertEqual_(realBackupSs.getSheetByName(STALE_MOVEMENT_LOG_BACKUP_TAB_), null, 'removeStaleMovementLogBackupTabNow: deletes the tab once archived and verified');
      const staleBackupRoot = DriveApp.getFoldersByName(ARCHIVE_ROOT_FOLDER_).next();
      const staleBackupFolder = staleBackupRoot.getFoldersByName('Movement_Log').next();
      TestAssertEqual_(staleBackupFolder._filesList.length, 1, 'removeStaleMovementLogBackupTabNow: archives to the SAME shared Movement_Log Drive folder every other Movement_Log archive uses');
      TestAssertEqual_((staleBackupFolder._filesList[0]._content.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z,/gm) || []).length, 2, 'removeStaleMovementLogBackupTabNow: the archive holds both rows before the tab is deleted');

      // (d) re-run safety: the tab is already gone -> clean no-op again.
      let rerunThrew = false;
      try { removeStaleMovementLogBackupTabNow(); } catch (e) { rerunThrew = true; }
      TestAssertEqual_(rerunThrew, false, 'removeStaleMovementLogBackupTabNow: safe to re-run once the tab is already gone');

      // (e) 2026-09-28 regression: more than ARCHIVE_CHUNK (5000) rows must
      // span multiple Drive files, not one -- the real production run this
      // was built for (109,999 rows) failed with "exceeds the maximum file
      // size" on a single-file archive. 5,002 rows forces exactly 2 chunks
      // (5000 + 2); own isolated DriveApp mock, same reasoning as (b2).
      const manyRows = [];
      for (let n = 0; n < 5002; n++) manyRows.push(staleBackupRow('2026-09-1' + (n % 7) + 'T00:00:00+05:30', 'B-' + n));
      const manyRowsSs = TestMockSpreadsheet_({});
      manyRowsSs._sheets[STALE_MOVEMENT_LOG_BACKUP_TAB_] = TestMockSheet_(STALE_MOVEMENT_LOG_BACKUP_TAB_, [staleBackupHeader].concat(manyRows));
      SpreadsheetApp = { getActiveSpreadsheet: function () { return manyRowsSs; } };
      const driveForManyRows = DriveApp;
      DriveApp = TestMockDriveApp_();
      removeStaleMovementLogBackupTabNow();
      const manyRowsFolder = DriveApp.getFoldersByName(ARCHIVE_ROOT_FOLDER_).next().getFoldersByName('Movement_Log').next();
      DriveApp = driveForManyRows;
      TestAssertEqual_(manyRowsFolder._filesList.length, 2, 'removeStaleMovementLogBackupTabNow: 5,002 rows (> the 5000 chunk size) archive to exactly 2 Drive files, not 1');
      const manyRowsArchived = manyRowsFolder._filesList.reduce(function (sum, f) { return sum + (f._content.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z,/gm) || []).length; }, 0);
      TestAssertEqual_(manyRowsArchived, 5002, 'removeStaleMovementLogBackupTabNow: the two chunk files together hold all 5,002 rows, none lost or duplicated at the chunk boundary');
      TestAssertEqual_(manyRowsSs.getSheetByName(STALE_MOVEMENT_LOG_BACKUP_TAB_), null, 'removeStaleMovementLogBackupTabNow: still deletes the tab once every chunk is archived and the total is verified');
    } finally {
      DriveApp = realDriveForStaleBackup;
      SpreadsheetApp = realSpreadsheetAppForStaleBackup;
    }

    // ---- 2026-09-26: dedup identity is lead_id + RM, NOT client_id ----
    // A customer's several rows (one per RM/assignment) share a client_id.
    // Keyed by client_id only one of them could ever match the single hash
    // stored under that key, so every other row was re-appended on EVERY
    // capture (~2,000 identical rows per capture in production). The same
    // literals are asserted against movementDedupKey in tests/frontend-harness.html.
    TestAssertEqual_(_dedupKeyGs_(' L-1 ', ' Test RM One '), 'L-1|Test RM One', '_dedupKeyGs_: trims both parts and joins them lead_id|RM (shared vector with the browser twin)');
    TestAssertEqual_(_dedupKeyGs_('L-2', ''), 'L-2|Unassigned', '_dedupKeyGs_: a blank RM is keyed Unassigned, matching the browser parse (shared vector)');
    TestAssertEqual_(_dedupKeyGs_(2180637, null), '2180637|Unassigned', '_dedupKeyGs_: a numeric lead_id and a null RM key cleanly (shared vector)');
    const rowsBeforeMulti = afterSnap.getLastRow();
    const multiStart = leadsSheet.getLastRow() + 1;
    leadsSheet.getRange(multiStart, 1, 2, leadsHeader.length).setValues([
      leadRow({ lead_id: 'L-M', client_id: 'C-M', RM: 'Test RM One', current_stage: 'Suspect' }),
      leadRow({ lead_id: 'L-M', client_id: 'C-M', RM: 'Test RM Two', current_stage: 'Prospect' }),
    ]);
    capture_('test snapshot label — two rows share client_id and lead_id, first capture');
    TestAssertEqual_(afterSnap.getLastRow(), rowsBeforeMulti + 2, 'snapshotOpenLeads_ (2026-09-26): two leads-tab rows sharing client_id AND lead_id (different RM, different content) are BOTH captured the first time');
    capture_('test snapshot label — two rows share client_id and lead_id, unchanged repeat');
    TestAssertEqual_(afterSnap.getLastRow(), rowsBeforeMulti + 2, 'snapshotOpenLeads_ (2026-09-26): an unchanged repeat capture writes ZERO rows for them — keyed by client_id the second row re-appended on every run');
    leadsSheet.getRange(multiStart + 1, 1, 1, leadsHeader.length).setValues([leadRow({ lead_id: 'L-M', client_id: 'C-M', RM: 'Test RM Two', current_stage: 'Opportunity' })]);
    capture_('test snapshot label — only the second row changed');
    TestAssertEqual_(afterSnap.getLastRow(), rowsBeforeMulti + 3, 'snapshotOpenLeads_ (2026-09-26): a real change to ONE of the shared-client rows writes exactly one new row, not two');

    // ---- buildTodayCallBaselineGs_ / lastSnapshotBeforeGs_ ----
    // Seed Movement_Log with a snapshot from clearly BEFORE today, to test the baseline reads.
    const priorSs = TestMockSpreadsheet_({
      'Movement_Log': TestMockSheet_('Movement_Log', [
        ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_),
        [TestFixture_daysAgo_(now, 1), 'yesterday'].concat(SNAPSHOT_COLUMNS_.map(function (c) {
          if (c === 'lead_id') return 'L-3';
          if (c === 'client_id') return 'C-3';
          if (c === 'call_attempts') return 4;
          return '';
        })),
      ]),
    });
    const baseline = buildTodayCallBaselineGs_(priorSs, now);
    TestAssertEqual_(baseline['L-3'], 4, 'buildTodayCallBaselineGs_: reads back yesterday\'s call_attempts as today\'s baseline');
    const lastSnap = lastSnapshotBeforeGs_(priorSs, now);
    TestAssert_(!!lastSnap['L-3'] && lastSnap['L-3'].call_attempts === 4, 'lastSnapshotBeforeGs_: returns the full {atMs, call_attempts} entry, not just the count');

    // ---- buildMovementLogMapsGs_ (perf pass, 2026-08-28) — reads
    // Movement_Log ONCE and must produce results IDENTICAL to calling
    // buildTodayCallBaselineGs_ and lastSnapshotBeforeGs_ separately. ----
    const combined = buildMovementLogMapsGs_(priorSs, now);
    TestAssertEqual_(combined.baselineMap['L-3'], baseline['L-3'], 'buildMovementLogMapsGs_: baselineMap matches buildTodayCallBaselineGs_\'s own separate result exactly');
    TestAssertEqual_(combined.lastSnapshotMap['L-3'].call_attempts, lastSnap['L-3'].call_attempts, 'buildMovementLogMapsGs_: lastSnapshotMap matches lastSnapshotBeforeGs_\'s own separate result exactly');
    TestAssertEqual_(combined.lastSnapshotMap['L-3'].atMs, lastSnap['L-3'].atMs, 'buildMovementLogMapsGs_: lastSnapshotMap\'s atMs matches too, not just call_attempts');

    // ---- pruneMovementLog_: retention cutoff + row-headroom shrink ----
    // pruneMovementLog_ computes its cutoff from the REAL wall clock
    // (Date.now()), not an injectable `now` — so these two rows must be
    // relative to the REAL current moment, not this file's fixed
    // synthetic `now` used everywhere else, or "recent" could actually be
    // older than the real 7-day cutoff depending on how far the fixed
    // date drifts from whenever this suite is actually run.
    const realNowForPrune = new Date();
    const pruneSs = TestMockSpreadsheet_({});
    const pruneHeader = ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_);
    const oldRow = [TestFixture_daysAgo_(realNowForPrune, 10), 'old'].concat(SNAPSHOT_COLUMNS_.map(function (c) { return c === 'lead_id' ? 'L-OLD' : ''; }));
    const recentRow = [TestFixture_daysAgo_(realNowForPrune, 1), 'recent'].concat(SNAPSHOT_COLUMNS_.map(function (c) { return c === 'lead_id' ? 'L-RECENT' : ''; }));
    const pruneSheet = TestMockSheet_('Movement_Log', [pruneHeader, oldRow, recentRow]);
    // Simulate a sheet that has grown a large row allocation over months
    // of unpruned use — real MOVEMENT_LOG_ROW_HEADROOM_ is 5000, so only
    // an allocation well beyond (kept rows + 5000) actually exercises the
    // shrink branch; a tiny fixture-scale allocation never would.
    pruneSheet._maxRows = 20000;
    pruneSs._sheets['Movement_Log'] = pruneSheet;
    // pruneMovementLog_ uses Date.now() internally (real wall-clock) for
    // its cutoff, not the injected `now` — a 10-day-old fixture row will
    // always be outside MOVEMENT_LOG_RETENTION_DAYS (7) regardless of
    // when this suite actually runs, so this stays deterministic.
    const realDriveForPrune = DriveApp;
    const mockDriveForPrune = TestMockDriveApp_();
    DriveApp = mockDriveForPrune;
    let keptRows;
    try {
      pruneMovementLog_(pruneSs, {}); // {} = no live keys: this test is about the retention cutoff itself, not MT-01's newest-row protection
      keptRows = pruneSheet.getRange(2, 1, pruneSheet.getLastRow() - 1, pruneHeader.length).getValues();
    } finally {
      DriveApp = realDriveForPrune;
    }
    TestAssertEqual_(keptRows.filter(function (r) { return r[1] === 'old'; }).length, 0, 'pruneMovementLog_: a row older than the retention window is dropped');
    TestAssertEqual_(keptRows.filter(function (r) { return r[1] === 'recent'; }).length, 1, 'pruneMovementLog_: a row within the retention window is kept');
    TestAssert_(pruneSheet.getMaxRows() < 20000, 'pruneMovementLog_: shrinks an over-allocated sheet\'s row count back down toward kept-rows + MOVEMENT_LOG_ROW_HEADROOM_');
    TestAssert_(pruneSheet.getMaxRows() >= 1 + 1 + MOVEMENT_LOG_ROW_HEADROOM_, 'pruneMovementLog_: never shrinks below what the kept rows + headroom actually need');
    // 2026-09-21 addition: archiveRowsToDriveCsv_ (Core.gs) — the dropped
    // 'old' row must land in a Drive CSV before it's gone from the sheet.
    const pruneArchiveRoot = mockDriveForPrune._folders[ARCHIVE_ROOT_FOLDER_];
    TestAssert_(!!pruneArchiveRoot, 'pruneMovementLog_: archives dropped rows under the shared ARCHIVE_ROOT_FOLDER_');
    const pruneArchiveFolder = pruneArchiveRoot && pruneArchiveRoot._folders['Movement_Log'];
    TestAssert_(!!pruneArchiveFolder, 'pruneMovementLog_: archives dropped rows into a Movement_Log subfolder before removing them from the sheet');
    TestAssertEqual_(pruneArchiveFolder._filesList.length, 1, 'pruneMovementLog_: writes exactly one archive CSV per prune run');
    TestAssert_(pruneArchiveFolder._filesList[0]._content.indexOf('L-OLD') >= 0, 'pruneMovementLog_: the archived CSV actually contains the dropped row\'s data');
    TestAssert_(pruneArchiveFolder._filesList[0]._content.indexOf('L-RECENT') === -1, 'pruneMovementLog_: the archived CSV does NOT contain a row that was kept, not dropped');
    TestAssert_(/^Movement_Log_rows_\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}_archived_/.test(pruneArchiveFolder._filesList[0]._name), 'pruneMovementLog_: the archive filename encodes the actual row-date range, not just the run timestamp');
    const pruneManifest = pruneArchiveRoot._files[ARCHIVE_MANIFEST_FILE_];
    TestAssert_(!!pruneManifest, 'pruneMovementLog_: writes a manifest row into the shared archive_log.csv');
    TestAssert_(pruneManifest._content.indexOf('Movement_Log') >= 0, 'pruneMovementLog_: the manifest entry names the table');

    // ---- pruneMovementLog_: real production incident, 2026-09-12 —
    // write-before-clear safety + skip-when-nothing-to-prune ----
    // Real incident: the OLD clear-then-write ordering left Movement_Log
    // with its row ALLOCATION still at ~196K but almost all DATA gone,
    // after a snapshotPeriodic run got killed mid-function by Apps
    // Script's 30-minute execution ceiling — landing inside the gap
    // between clearContent() and the setValues() that was supposed to
    // write the kept rows back. Fixed by writing kept rows to their
    // final position FIRST, then clearing only the leftover tail — these
    // two tests lock down (1) the sheet is untouched at all when nothing
    // needs pruning (also the real, meaningful cost reduction that keeps
    // a healthy sheet from ever unconditionally clearing+rewriting its
    // whole range every single run), and (2) with MULTIPLE kept rows
    // (not just one, unlike the test above — a multi-row case is what
    // would actually catch an off-by-one in the write/clear split
    // points), each kept row's own data survives correctly and lands in
    // the right position.
    (function () {
      const nowForPrune2 = new Date();
      const allRecentSs = TestMockSpreadsheet_({});
      const allRecentHeader = ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_);
      const allRecentRows = [1, 2, 3].map(function (n) {
        return [TestFixture_daysAgo_(nowForPrune2, 1), 'recent' + n].concat(SNAPSHOT_COLUMNS_.map(function (c) { return c === 'lead_id' ? ('L-R' + n) : ''; }));
      });
      const allRecentSheet = TestMockSheet_('Movement_Log', [allRecentHeader].concat(allRecentRows));
      allRecentSheet._maxRows = 20000;
      allRecentSs._sheets['Movement_Log'] = allRecentSheet;
      const realDriveForPrune2 = DriveApp;
      const mockDriveForPrune2 = TestMockDriveApp_();
      DriveApp = mockDriveForPrune2;
      const beforeValues = allRecentSheet.getRange(1, 1, allRecentSheet.getLastRow(), allRecentHeader.length).getValues();
      pruneMovementLog_(allRecentSs);
      const afterValues = allRecentSheet.getRange(1, 1, allRecentSheet.getLastRow(), allRecentHeader.length).getValues();
      TestAssertEqual_(afterValues, beforeValues, 'pruneMovementLog_: when every row is still within retention, the sheet\'s content is left completely untouched (early-return, no clear/write at all)');
      TestAssertEqual_(allRecentSheet.getMaxRows(), 20000, 'pruneMovementLog_: the row-allocation shrink is also skipped on the nothing-to-prune path — it never runs when nothing was pruned');
      TestAssertEqual_(Object.keys(mockDriveForPrune2._folders).length, 0, 'pruneMovementLog_: the nothing-to-prune early-return also skips archiving — no Drive folder/file created when nothing was dropped');

      const mixedSs = TestMockSpreadsheet_({});
      const mixedHeader = ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_);
      function mixedRow(daysAgo, label, leadId) {
        return [TestFixture_daysAgo_(nowForPrune2, daysAgo), label].concat(SNAPSHOT_COLUMNS_.map(function (c) { return c === 'lead_id' ? leadId : ''; }));
      }
      // Interleaved old/recent, 3 kept rows (not 1) — exercises the
      // write-then-clear split at a non-trivial boundary.
      const mixedRows = [
        mixedRow(10, 'old1', 'L-OLD1'),
        mixedRow(1, 'recentA', 'L-RA'),
        mixedRow(9, 'old2', 'L-OLD2'),
        mixedRow(2, 'recentB', 'L-RB'),
        mixedRow(3, 'recentC', 'L-RC'),
      ];
      const mixedSheet = TestMockSheet_('Movement_Log', [mixedHeader].concat(mixedRows));
      mixedSs._sheets['Movement_Log'] = mixedSheet;
      pruneMovementLog_(mixedSs, {});
      TestAssertEqual_(mixedSheet.getLastRow(), 1 + 3, 'pruneMovementLog_ (multi-row kept): exactly 3 rows survive (header + 3), the 2 old ones dropped');
      const mixedKept = mixedSheet.getRange(2, 1, 3, mixedHeader.length).getValues();
      const keptLeadIds = mixedKept.map(function (r) { return r[SNAPSHOT_COLUMNS_.indexOf('lead_id') + 2]; });
      TestAssertEqual_(keptLeadIds.sort(), ['L-RA', 'L-RB', 'L-RC'].sort(), 'pruneMovementLog_ (multi-row kept): the 3 surviving rows are exactly the 3 recent ones, correctly written to their new positions — never a stale leftover or a dropped real row');
      TestAssert_(mixedKept.every(function (r) { return r[0] instanceof Date; }), 'pruneMovementLog_ (multi-row kept): every surviving row still has a real Date in snapshot_at — write-then-clear never corrupts the column being written');
      // 2026-09-21 addition: archiveRowsToDriveCsv_ (Core.gs) — both
      // dropped rows land in the SAME archive file, and none of the 3 kept
      // rows leak into it.
      const mixedArchiveFolder = mockDriveForPrune2._folders[ARCHIVE_ROOT_FOLDER_] && mockDriveForPrune2._folders[ARCHIVE_ROOT_FOLDER_]._folders['Movement_Log'];
      TestAssert_(!!mixedArchiveFolder, 'pruneMovementLog_ (multi-row kept): archives the 2 dropped rows to Drive');
      const mixedArchivedContent = mixedArchiveFolder._filesList[mixedArchiveFolder._filesList.length - 1]._content;
      TestAssert_(mixedArchivedContent.indexOf('L-OLD1') >= 0 && mixedArchivedContent.indexOf('L-OLD2') >= 0, 'pruneMovementLog_ (multi-row kept): the archive contains BOTH dropped rows\' lead_ids');
      TestAssert_(mixedArchivedContent.indexOf('L-RA') === -1 && mixedArchivedContent.indexOf('L-RB') === -1 && mixedArchivedContent.indexOf('L-RC') === -1, 'pruneMovementLog_ (multi-row kept): the archive does NOT contain any of the 3 kept rows\' lead_ids');
      DriveApp = realDriveForPrune2;
    })();

    // ---- setupMovementTracking: installs exactly SNAPSHOT_HOURS_.length triggers, cleans up old ones first ----
    const setupSs = TestMockSpreadsheet_({});
    const priorTriggers = ['snapshotPeriodic', 'snapshotEvening', 'someUnrelatedTrigger'];
    // Re-enter TestEnv with a preset trigger list for JUST this check —
    // simplest way to test setupMovementTracking's own cleanup-then-
    // install behavior without disturbing the rest of this file's setup.
    const priorScriptApp = ScriptApp;
    ScriptApp = TestMockScriptApp_(priorTriggers);
    const realSpreadsheetApp2 = SpreadsheetApp;
    SpreadsheetApp = { getActiveSpreadsheet: function () { return setupSs; }, flush: function () {} };
    try {
      setupMovementTracking();
      TestAssertEqual_(ScriptApp._state.created.length, SNAPSHOT_HOURS_.length, 'setupMovementTracking: installs exactly one trigger per SNAPSHOT_HOURS_ entry');
      TestAssert_(ScriptApp._state.deleted.indexOf('snapshotPeriodic') !== -1, 'setupMovementTracking: deletes any pre-existing snapshotPeriodic trigger before reinstalling');
      TestAssert_(ScriptApp._state.deleted.indexOf('snapshotEvening') !== -1, 'setupMovementTracking: also cleans up the legacy snapshotEvening trigger name');
      TestAssert_(ScriptApp._state.deleted.indexOf('someUnrelatedTrigger') === -1, 'setupMovementTracking: does NOT touch a trigger belonging to a different function');
    } finally {
      ScriptApp = priorScriptApp;
      SpreadsheetApp = realSpreadsheetApp2;
    }

    // ---- Daily Cohort History (Gs) — automatic recording, 2026-08-31 ----
    // "now" = a fixed point 7-9 days after the fixture leads below were
    // assigned, so Aug 24 is fully 48h-elapsed AND still within a 7-day
    // retention window, Aug 30 is still under 48h, and Aug 1 is a lead
    // that's STILL open (keeps showing up in every recent capture) but
    // whose OWN day is long outside retention — exactly the real scenario
    // that used to make Same-Day and 48h evidence silently collapse to
    // the same fallback snapshot for an old date.
    const dchNow = new Date('2026-08-31T12:00:00+05:30');
    const movementLogHeader = ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_);
    function movementRow(atDate, overrides) {
      const defaults = {
        lead_id: 'L-X', client_id: 'C-X', region: 'Pune East', group_source: 'google',
        current_stage: 'Suspect', lead_assigned_at: dchNow, closing_reason: '',
      };
      const merged = Object.assign({}, defaults, overrides || {});
      return movementLogHeader.map(function (k) {
        if (k === 'snapshot_at') return atDate;
        if (k === 'snapshot_label') return 'test';
        return merged[k] !== undefined ? merged[k] : '';
      });
    }
    const laCreated = new Date('2026-08-24T10:00:00+05:30');
    const ldCreated = new Date('2026-08-24T15:00:00+05:30');
    const lbCreated = new Date('2026-08-30T10:00:00+05:30');
    const lcCreated = new Date('2026-08-01T09:00:00+05:30');
    const dchMovementRows = [
      // L-A: raw region "Pune East" -> main region "Pune". Same-day
      // evidence (Suspect, not opp) genuinely differs from 48h evidence
      // (Opportunity) — proves the two deadlines are NOT silently
      // collapsing onto the same fallback snapshot.
      movementRow(new Date('2026-08-24T12:00:00+05:30'), { lead_id: 'L-A', client_id: 'C-A', region: 'Pune East', lead_assigned_at: laCreated, current_stage: 'Suspect' }),
      movementRow(new Date('2026-08-24T20:00:00+05:30'), { lead_id: 'L-A', client_id: 'C-A', region: 'Pune East', lead_assigned_at: laCreated, current_stage: 'Suspect' }),
      movementRow(new Date('2026-08-26T09:00:00+05:30'), { lead_id: 'L-A', client_id: 'C-A', region: 'Pune East', lead_assigned_at: laCreated, current_stage: 'Opportunity' }),
      // L-D: raw region "Bangalore" but group_source=loan -> Loan bucket.
      // Closes (Won — an excluded/closed stage) without ever reaching
      // Opportunity+, exercising closed48h.
      movementRow(new Date('2026-08-24T16:00:00+05:30'), { lead_id: 'L-D', client_id: 'C-D', region: 'Bangalore', group_source: 'loan', lead_assigned_at: ldCreated, current_stage: 'Won' }),
      // L-B: created within the last 48h as of dchNow — Aug 30 must NOT
      // show up as eligible yet.
      movementRow(new Date('2026-08-30T11:00:00+05:30'), { lead_id: 'L-B', client_id: 'C-B', region: 'Thane', lead_assigned_at: lbCreated, current_stage: 'Suspect' }),
      // L-C: created a month ago, still open — its most recent retained
      // snapshot is from Aug 26, but its OWN day (Aug 1) is long outside
      // Movement_Log's currently retained span (earliest retained row
      // here is Aug 24), so Aug 1 must be excluded even though this lead
      // itself is still represented in retained data.
      movementRow(new Date('2026-08-26T08:00:00+05:30'), { lead_id: 'L-C', client_id: 'C-C', region: 'Central', lead_assigned_at: lcCreated, current_stage: 'Suspect' }),
    ];

    const dchHistoryRows = _readMovementLogHistoryRowsGs_(TestMockSpreadsheet_({
      'Movement_Log': TestMockSheet_('Movement_Log', [movementLogHeader].concat(dchMovementRows)),
    }));
    TestAssertEqual_(dchHistoryRows.length, dchMovementRows.length, '_readMovementLogHistoryRowsGs_: reads every retained Movement_Log row');

    const dchEligible = eligibleDailyCohortDatesGs_(dchHistoryRows, dchNow);
    TestAssertEqual_(dchEligible, ['2026-08-24'], 'eligibleDailyCohortDatesGs_: only the fully-elapsed, still-retained day is eligible — excludes a still-under-48h day (Aug 30) and a day aged out of retention (Aug 1)');

    const dchByRegion = computeDailyCohortByRegionGs_('2026-08-24', dchHistoryRows, {}, dchNow);
    TestAssert_(!!dchByRegion['Pune'], 'computeDailyCohortByRegionGs_: raw region "Pune East" correctly groups to main region "Pune"');
    TestAssertEqual_(dchByRegion['Pune'].created, 1, 'computeDailyCohortByRegionGs_: Pune created count');
    TestAssertEqual_(dchByRegion['Pune'].sameDayOpp, 0, 'computeDailyCohortByRegionGs_: L-A was still Suspect (not opp) by end of its own day');
    TestAssertEqual_(dchByRegion['Pune'].opp48h, 1, 'computeDailyCohortByRegionGs_: L-A HAD reached Opportunity by its 48h mark — genuinely different evidence from the same-day figure, not the same fallback snapshot reused for both');
    TestAssert_(!!dchByRegion['Loan'], 'computeDailyCohortByRegionGs_: group_source=loan overrides raw region "Bangalore" to the Loan bucket');
    TestAssertEqual_(dchByRegion['Loan'].closed48h, 1, 'computeDailyCohortByRegionGs_: L-D closed (Won) without ever reaching Opportunity+');
    TestAssert_(!dchByRegion['Thane'] && !dchByRegion['Central'], 'computeDailyCohortByRegionGs_: leads created on other days (L-B: Aug 30, L-C: Aug 1) are excluded from the Aug 24 cohort');

    const dchLiveByKey = {
      'C-E': { region: 'Hyderabad', groupSource: 'google', stage: 'Opportunity', closingReason: '', leadClosingReason: '', leadAssignedAt: new Date('2026-08-24T09:00:00+05:30') },
    };
    const dchByRegionWithLive = computeDailyCohortByRegionGs_('2026-08-24', dchHistoryRows, dchLiveByKey, dchNow);
    TestAssert_(!!dchByRegionWithLive['Hyderabad'], 'computeDailyCohortByRegionGs_: a lead Movement_Log never captured at all is still counted, via the live-lead fallback');
    TestAssertEqual_(dchByRegionWithLive['Hyderabad'].opp48h, 1, 'computeDailyCohortByRegionGs_: the live-only lead\'s CURRENT status is used as evidence, since Movement_Log has nothing at all for it');

    const dchArchiveSs = TestMockSpreadsheet_({});
    upsertDailyCohortHistoryRowsGs_(dchArchiveSs, [
      { date: '2026-08-24', region: 'Pune', stats: dchByRegion['Pune'] },
      { date: '2026-08-24', region: 'Loan', stats: dchByRegion['Loan'] },
    ], dchNow);
    const dchSheet = dchArchiveSs.getSheetByName('Daily_Cohort_History');
    TestAssert_(!!dchSheet, 'upsertDailyCohortHistoryRowsGs_: creates the Daily_Cohort_History sheet on first write');
    TestAssertEqual_(dchSheet.getRange(1, 1, 1, DAILY_COHORT_HISTORY_COLUMNS_.length).getValues()[0], DAILY_COHORT_HISTORY_COLUMNS_, 'upsertDailyCohortHistoryRowsGs_: header matches the browser writer\'s DAILY_COHORT_HISTORY_COLUMNS_ schema exactly');
    TestAssertEqual_(dchSheet.getLastRow(), 3, 'upsertDailyCohortHistoryRowsGs_: header + 2 data rows');
    const dchKeysAfterInsert = dchSheet.getRange(2, 1, 2, 1).getValues().map(function (r) { return r[0]; }).sort();
    TestAssertEqual_(dchKeysAfterInsert, ['2026-08-24|Loan', '2026-08-24|Pune'], 'upsertDailyCohortHistoryRowsGs_: date_region key format matches "date|region"');

    // Re-run with an UPDATED Pune stat — must update in place, not duplicate.
    upsertDailyCohortHistoryRowsGs_(dchArchiveSs, [
      { date: '2026-08-24', region: 'Pune', stats: Object.assign({}, dchByRegion['Pune'], { created: 9 }) },
    ], dchNow);
    TestAssertEqual_(dchSheet.getLastRow(), 3, 'upsertDailyCohortHistoryRowsGs_: re-running with an existing date+region key updates in place, never duplicates a row');
    const dchUpdatedRows = dchSheet.getRange(2, 1, 2, DAILY_COHORT_HISTORY_COLUMNS_.length).getValues();
    const dchPuneRow = dchUpdatedRows.filter(function (r) { return r[0] === '2026-08-24|Pune'; })[0];
    TestAssertEqual_(dchPuneRow[3], 9, 'upsertDailyCohortHistoryRowsGs_: the created-count column is actually overwritten on update');
    const dchLoanRow = dchUpdatedRows.filter(function (r) { return r[0] === '2026-08-24|Loan'; })[0];
    TestAssertEqual_(dchLoanRow[3], 1, 'upsertDailyCohortHistoryRowsGs_: updating one key leaves an unrelated existing row untouched');

    // ---- persistDailyCohortHistoryGs_: full orchestrator, end to end ----
    const dchOrchestratorSs = TestMockSpreadsheet_({
      'Movement_Log': TestMockSheet_('Movement_Log', [movementLogHeader].concat(dchMovementRows)),
    });
    persistDailyCohortHistoryGs_(dchOrchestratorSs, [], {}, dchNow);
    const dchArchiveSheet = dchOrchestratorSs.getSheetByName('Daily_Cohort_History');
    TestAssert_(!!dchArchiveSheet, 'persistDailyCohortHistoryGs_: creates and writes Daily_Cohort_History end to end from a Movement_Log-only spreadsheet');
    TestAssertEqual_(dchArchiveSheet.getLastRow(), 3, 'persistDailyCohortHistoryGs_: one header + Pune + Loan rows for the single eligible date');
    const dchArchiveKeys = dchArchiveSheet.getRange(2, 1, 2, 1).getValues().map(function (r) { return r[0]; }).sort();
    TestAssertEqual_(dchArchiveKeys, ['2026-08-24|Loan', '2026-08-24|Pune'], 'persistDailyCohortHistoryGs_: writes exactly the two eligible region rows');
    TestAssertEqual_(dchArchiveSheet.getRange(2, 12, 1, 1).getValue(), 'AppsScript', 'persistDailyCohortHistoryGs_: source column is always "AppsScript" for a row written from here (vs. "Dashboard"/"Backfill" from the browser)');

    // ---- Write-once: an already-archived day must NEVER be recomputed/overwritten ----
    // Capture Aug 24's updated_at from the first run above, then re-run
    // persistDailyCohortHistoryGs_ against the SAME Movement_Log data but a
    // LATER `now` (2026-09-03) — one that also makes Aug 30 (L-B) newly
    // eligible for the first time. If Aug 24 got silently recomputed here,
    // its updated_at would change even though nothing about its own
    // evidence should ever be touched again; Aug 30 SHOULD get written,
    // since that date has no archived row yet (genuine self-healing, not
    // re-touching an already-final one).
    const dchAug24UpdatedAtBefore = dchArchiveSheet.getRange(2, 11, 1, 1).getValue();
    const dchLaterNow = new Date('2026-09-03T12:00:00+05:30');
    persistDailyCohortHistoryGs_(dchOrchestratorSs, [], {}, dchLaterNow);
    TestAssertEqual_(dchArchiveSheet.getLastRow(), 4, 'persistDailyCohortHistoryGs_ (write-once): a later run only ADDS the newly-eligible Aug 30 row — Aug 24\'s existing rows are not duplicated or removed');
    const dchRowsAfterLaterRun = dchArchiveSheet.getRange(2, 1, 3, DAILY_COHORT_HISTORY_COLUMNS_.length).getValues();
    const dchAug24RowAfter = dchRowsAfterLaterRun.filter(function (r) { return r[0] === '2026-08-24|Pune'; })[0];
    TestAssertEqual_(dchAug24RowAfter[10], dchAug24UpdatedAtBefore, 'persistDailyCohortHistoryGs_ (write-once): Aug 24\'s updated_at is UNCHANGED after the later run — it was never recomputed, let alone overwritten');
    const dchAug30Row = dchRowsAfterLaterRun.filter(function (r) { return r[0] === '2026-08-30|Thane'; })[0];
    TestAssert_(!!dchAug30Row, 'persistDailyCohortHistoryGs_ (write-once): Aug 30 — a genuinely NEW eligible date — is still written the first time it becomes eligible (self-healing for gaps still works)');
    if (dchAug30Row) TestAssertEqual_(dchAug30Row[3], 1, 'persistDailyCohortHistoryGs_ (write-once): the new Aug 30 row carries correct, freshly-computed stats');

    // ---- S4 (2026-12-10): decide before the big read ----
    const s4Key = DAILY_COHORT_EVALUATED_THROUGH_PROPERTY_;
    [['2026-12-10T18:00:00+05:30', '2026-12-07'], ['2026-12-10T23:59:58+05:30', '2026-12-07'], ['2026-12-10T23:59:59+05:30', '2026-12-08'],
      ['2026-12-11T00:10:00+05:30', '2026-12-08'], ['2026-08-31T12:00:00+05:30', '2026-08-28']].forEach(function (c) {
      TestAssertEqual_(dailyCohortNewestDueDayGs_(new Date(c[0])), c[1], 'S4 due day: at ' + c[0] + ' the newest due day is ' + c[1]);
    });
    // The gate and the evaluation must agree on the boundary: one customer created on each of 1-10 Dec, so the newest eligible day
    // is exactly the newest due day at every instant - including the second either side of the 23:59:59 change.
    const s4Hist = [];
    for (let d = 1; d <= 10; d++) {
      const dd = (d < 10 ? '0' : '') + d;
      s4Hist.push({ key: 'C-S4-' + d, atMs: new Date('2026-12-' + dd + 'T10:00:00+05:30').getTime(), leadAssignedAt: new Date('2026-12-' + dd + 'T09:00:00+05:30') });
    }
    ['2026-12-10T18:00:00+05:30', '2026-12-10T23:59:58+05:30', '2026-12-10T23:59:59+05:30', '2026-12-11T00:10:00+05:30', '2026-12-12T06:00:00+05:30'].forEach(function (t) {
      const elig = eligibleDailyCohortDatesGs_(s4Hist, new Date(t));
      TestAssertEqual_(elig[elig.length - 1], dailyCohortNewestDueDayGs_(new Date(t)), 'S4 due day = newest eligible day at ' + t);
    });

    const s4Props = PropertiesService.getScriptProperties();
    const s4Ss = TestMockSpreadsheet_({ 'Movement_Log': TestMockSheet_('Movement_Log', [movementLogHeader].concat(dchMovementRows)) });
    let s4Reads = 0;
    const realHistRead = _readMovementLogHistoryRowsGs_;
    _readMovementLogHistoryRowsGs_ = function () { s4Reads++; return realHistRead.apply(null, arguments); };
    try {
      s4Props.deleteProperty(s4Key);
      persistDailyCohortHistoryGs_(s4Ss, [], {}, dchNow);
      TestAssertEqual_(s4Reads + '|' + s4Props.getProperty(s4Key), '1|2026-08-28', 'S4: the first run reads Movement_Log, writes, and records 28 Aug as evaluated');
      const s4Rows = s4Ss.getSheetByName(DAILY_COHORT_HISTORY_SHEET_).getLastRow();
      persistDailyCohortHistoryGs_(s4Ss, [], {}, new Date(dchNow.getTime() + 6 * 3600 * 1000));
      TestAssertEqual_(s4Reads, 1, 'S4: six hours later no new day is due - Movement_Log is not read at all');
      persistDailyCohortHistoryGs_(s4Ss, [], {}, dchNow, { force: true });
      TestAssertEqual_(s4Reads + '|' + s4Ss.getSheetByName(DAILY_COHORT_HISTORY_SHEET_).getLastRow(), '2|' + s4Rows, 'S4: force (the manual run) reads anyway - and writes nothing new for a day already archived');
      persistDailyCohortHistoryGs_(s4Ss, [], {}, new Date('2026-09-01T00:10:00+05:30'));
      TestAssertEqual_(s4Reads + '|' + s4Props.getProperty(s4Key), '3|2026-08-29', 'S4: after IST midnight a new day is due - Movement_Log is read again and the mark moves on');

      // A write that fails leaves the mark where it was, so the next run tries again.
      const realUpsert = upsertDailyCohortHistoryRowsGs_;
      upsertDailyCohortHistoryRowsGs_ = function () { throw new Error('simulated: Daily_Cohort_History write failed'); };
      let s4Threw = false;
      try { persistDailyCohortHistoryGs_(s4Ss, [], {}, dchLaterNow); } catch (e) { s4Threw = true; } finally { upsertDailyCohortHistoryRowsGs_ = realUpsert; }
      TestAssertEqual_(s4Threw + '|' + s4Props.getProperty(s4Key), 'true|2026-08-29', 'S4: a failed write leaves the mark unchanged');
      persistDailyCohortHistoryGs_(s4Ss, [], {}, dchLaterNow);
      TestAssertEqual_(s4Props.getProperty(s4Key) + '|' + s4Ss.getSheetByName(DAILY_COHORT_HISTORY_SHEET_).getLastRow(), '2026-08-31|' + (s4Rows + 1), 'S4: ...and the next run writes the new 30 Aug row and records 31 Aug');

      // A mark later than today's newest due day (a clock that moved back, a hand edit) is not trusted.
      s4Props.setProperty(s4Key, '2026-12-31');
      let before = s4Reads;
      persistDailyCohortHistoryGs_(s4Ss, [], {}, dchLaterNow);
      TestAssertEqual_((s4Reads - before) + '|' + s4Props.getProperty(s4Key), '1|2026-08-31', 'S4: a mark after the newest due day is not trusted - the step reads and puts the mark right');

      // No Movement_Log rows in the window: nothing is recorded, so the next run looks again.
      s4Props.deleteProperty(s4Key);
      persistDailyCohortHistoryGs_(TestMockSpreadsheet_({ 'Movement_Log': TestMockSheet_('Movement_Log', [movementLogHeader]) }), [], {}, dchNow);
      TestAssertEqual_(s4Props.getProperty(s4Key), null, 'S4: with no Movement_Log rows in the window, nothing is recorded');

      // Script Properties failing to read or write is no reason to skip, and does not stop the step.
      const realProps = PropertiesService;
      PropertiesService = TestMockPropertiesService_({ failReads: true, failWrites: true });
      before = s4Reads;
      let s4PropsThrew = false;
      try { persistDailyCohortHistoryGs_(s4Ss, [], {}, dchLaterNow); } catch (e) { s4PropsThrew = true; } finally { PropertiesService = realProps; }
      TestAssertEqual_((s4Reads - before) + '|' + s4PropsThrew, '1|false', 'S4: unreadable / unwritable Script Properties: the step still reads and finishes');
    } finally {
      _readMovementLogHistoryRowsGs_ = realHistRead;
      s4Props.deleteProperty(s4Key);
    }

    // ---- Error containment: a Daily_Cohort_History failure must never block the core Movement_Log capture ----
    const containmentLeadsHeader = TestFixture_leadsHeader_();
    const containmentBannerRow = containmentLeadsHeader.map(function () { return ''; });
    function containmentLeadRow(overrides) {
      const defaults = {
        lead_id: 'L-CT', client_id: 'C-CT', RM: 'Test RM One', TL: 'Test A1 One', project: 'P', region: 'Test Region',
        client: 'Client', lead_assigned_at: dchNow, group_source: 'google', source_bucket: 'Non-UTM',
        current_stage: 'Suspect', rm_is_active: true, call_attempts: 1,
      };
      const merged = Object.assign({}, defaults, overrides || {});
      return containmentLeadsHeader.map(function (k) { return merged[k] !== undefined ? merged[k] : ''; });
    }
    const containmentMonthShort = 'leads'; // fixed tab name (no longer month-based) — see Core.gs's resolveTabName_
    const containmentLeadsSheet = TestMockSheet_(containmentMonthShort, [containmentBannerRow, containmentLeadsHeader, containmentLeadRow({})]);
    const containmentSs = TestMockSpreadsheet_({});
    containmentSs._sheets[containmentMonthShort] = containmentLeadsSheet;

    const containmentRealSpreadsheetApp = SpreadsheetApp;
    SpreadsheetApp = { getActiveSpreadsheet: function () { return containmentSs; }, flush: function () {} };
    const realPersistDailyCohortHistoryGs_ = persistDailyCohortHistoryGs_;
    persistDailyCohortHistoryGs_ = function () { throw new Error('simulated Daily_Cohort_History failure'); };
    try {
      capture_('containment test');
      const containmentMovementLog = containmentSs.getSheetByName('Movement_Log');
      TestAssert_(!!containmentMovementLog && containmentMovementLog.getLastRow() === 2, 'snapshotOpenLeads_: a persistDailyCohortHistoryGs_ throw still lets Movement_Log capture complete (header + 1 data row)');
    } finally {
      persistDailyCohortHistoryGs_ = realPersistDailyCohortHistoryGs_;
      SpreadsheetApp = containmentRealSpreadsheetApp;
    }

    // ---- checkMovementLogFreshness_: capture-freshness check (CHECKLIST-005,
    // 2026-09-09; updated Phase 6 of the Lead History & Versioning Review
    // to read Movement_Log_Runs instead of Movement_Log itself — see that
    // function's own header comment for why the switch was necessary) ----
    const freshnessNow = new Date('2026-09-09T12:00:00+05:30');
    function freshnessRunRow(runAt) {
      return [runAt, 'freshness test', 5, 0];
    }

    const missingLogSs = TestMockSpreadsheet_({});
    TestAssertEqual_(checkMovementLogFreshness_(missingLogSs, freshnessNow).status, 'missing', 'checkMovementLogFreshness_: reports "missing" when Movement_Log_Runs does not exist yet');

    const emptyLogSs = TestMockSpreadsheet_({ 'Movement_Log_Runs': TestMockSheet_('Movement_Log_Runs', [MOVEMENT_LOG_RUNS_COLUMNS_]) });
    TestAssertEqual_(checkMovementLogFreshness_(emptyLogSs, freshnessNow).status, 'empty', 'checkMovementLogFreshness_: reports "empty" for a Movement_Log_Runs with only a header row');

    // 2h ago — well inside the 8h grace window.
    const freshTs = new Date(freshnessNow.getTime() - 2 * 3600000);
    const freshLogSs = TestMockSpreadsheet_({ 'Movement_Log_Runs': TestMockSheet_('Movement_Log_Runs', [MOVEMENT_LOG_RUNS_COLUMNS_, freshnessRunRow(freshTs)]) });
    const freshResult = checkMovementLogFreshness_(freshLogSs, freshnessNow);
    TestAssertEqual_(freshResult.status, 'fresh', 'checkMovementLogFreshness_: a 2h-old last run is reported fresh (within the 8h grace window)');
    TestAssert_(Math.abs(freshResult.ageHours - 2) < 0.01, 'checkMovementLogFreshness_: ageHours is correctly computed for the fresh case');

    // 10h ago — past the 8h grace window, one missed [0,6,12,18] cycle.
    const staleTs = new Date(freshnessNow.getTime() - 10 * 3600000);
    const staleLogSs = TestMockSpreadsheet_({ 'Movement_Log_Runs': TestMockSheet_('Movement_Log_Runs', [MOVEMENT_LOG_RUNS_COLUMNS_, freshnessRunRow(staleTs)]) });
    TestAssertEqual_(checkMovementLogFreshness_(staleLogSs, freshnessNow).status, 'stale', 'checkMovementLogFreshness_: a 10h-old last run is reported stale (past the 8h grace window) — critically, this must fire even when every lead in that run was unchanged (leads_changed=0), which is exactly the case the review\'s Phase 2 found the OLD Movement_Log-based check would have silently misreported as stale-looking-fine or vice versa');

    // A non-Date value in the run_at cell — corrupted/hand-edited row.
    const unreadableLogSs = TestMockSpreadsheet_({ 'Movement_Log_Runs': TestMockSheet_('Movement_Log_Runs', [MOVEMENT_LOG_RUNS_COLUMNS_, freshnessRunRow('not a date')]) });
    TestAssertEqual_(checkMovementLogFreshness_(unreadableLogSs, freshnessNow).status, 'unreadable', 'checkMovementLogFreshness_: reports "unreadable" for a non-Date run_at cell instead of throwing');

    // Console wrapper — Logger-only output, no return value to assert on;
    // just confirm it runs against a real mocked SpreadsheetApp without throwing.
    const freshnessRealSpreadsheetApp = SpreadsheetApp;
    SpreadsheetApp = { getActiveSpreadsheet: function () { return freshLogSs; }, flush: function () {} };
    let freshnessNowThrew = null;
    try { checkMovementLogFreshnessNow(); } catch (e) { freshnessNowThrew = e; }
    SpreadsheetApp = freshnessRealSpreadsheetApp;
    TestAssertEqual_(freshnessNowThrew, null, 'checkMovementLogFreshnessNow: the console wrapper runs without throwing');

    // =====================================================================
    // Phase 7 of the Lead History & Versioning Review
    // (docs/_planning/DB_ARCHITECTURE_REVIEW.md) — real E2E validation of
    // Phase 6's content-hash dedup, run against a fresh, self-contained
    // spreadsheet across 4 sequential real captures. Covers every scenario
    // named in that phase's own checklist: new lead creation (L-NEW),
    // repeated no-change capture (L-STABLE), a single field change
    // (L-ONECHANGE), multiple fields changing together in ONE capture
    // (L-MULTICHANGE), changes spread across SEVERAL captures in
    // DIFFERENT fields (L-REPEATCHANGE), a lead disappearing from the live
    // tab (L-VANISH), and an exact-retry capture (idempotency). Real,
    // hand-verified row counts are asserted below, not assumed.
    //
    // snapshotOpenLeads_ stamps every row with the REAL wall clock
    // (`new Date()`, not injectable — see this file's own pruneMovementLog_
    // test comment on why), and Utilities.sleep is a no-op in this test
    // harness (Tests_Mocks.gs), so back-to-back calls here could otherwise
    // tie on the same millisecond and make the "latest by key" comparisons
    // this whole dedup mechanism depends on (`_latestContentHashByKeyGs_`,
    // `_collapseLatestByKeyGs_`, both strict > / >= on a Date's getTime())
    // non-deterministic. p7Tick_ below busy-waits on the REAL clock (not
    // Utilities.sleep) to force each checkpoint onto its own millisecond —
    // a real production run never needs this (captures are minutes/hours
    // apart, scheduled 4x/day — see SNAPSHOT_HOURS_), so this is a
    // test-harness-only concern, not a production gap.
    // =====================================================================
    function p7Tick_() {
      const t0 = Date.now();
      while (Date.now() === t0) { /* busy-wait for the real clock to advance by >=1ms */ }
    }

    const p7Now = new Date();
    const p7Header = TestFixture_leadsHeader_();
    const p7Banner = p7Header.map(function () { return ''; });
    function p7LeadRow(overrides) {
      const defaults = {
        lead_id: 'L-X', client_id: 'C-X', RM: 'Test RM One', TL: 'Test A1 One', project: 'P', region: 'Test Region',
        client: 'Client', lead_assigned_at: p7Now, group_source: 'google', source_bucket: 'Non-UTM',
        current_stage: 'Suspect', rm_is_active: true, call_attempts: 1,
      };
      const merged = Object.assign({}, defaults, overrides || {});
      return p7Header.map(function (k) { return merged[k] !== undefined ? merged[k] : ''; });
    }
    // Direct raw-row reconstruction, mirroring _latestContentHashByKeyGs_'s
    // own key logic (client_id, falling back to 'l:'+lead_id) — deliberately
    // NOT going through lastSnapshotBeforeGs_/buildMovementLogMapsGs_, since
    // those production helpers only ever collapse to {atMs, call_attempts}
    // (see _readMovementLogRowsGs_'s own column selection) — no existing
    // helper reconstructs an arbitrary field like current_stage as of a
    // past point in time. That's a real, honest gap to note in Phase 7's
    // findings, not something to paper over here: the raw data needed for
    // full-field reconstruction is genuinely present in Movement_Log (this
    // helper proves it), but nothing in production code wraps it yet.
    function p7StageAsOfGs_(ss, key, beforeMs) {
      const sheet = ss.getSheetByName('Movement_Log');
      if (!sheet || sheet.getLastRow() < 2) return null;
      const lastCol = sheet.getLastColumn();
      const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
      const snapAtCol = headers.indexOf('snapshot_at');
      const leadIdCol = headers.indexOf('lead_id');
      const clientIdCol = headers.indexOf('client_id');
      const stageCol = headers.indexOf('current_stage');
      const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, lastCol).getValues();
      let best = null;
      rows.forEach(function (row) {
        const ts = row[snapAtCol];
        if (!(ts instanceof Date) || ts.getTime() >= beforeMs) return;
        const rowKey = String(row[clientIdCol] || '').trim() || ('l:' + String(row[leadIdCol] || '').trim());
        if (rowKey !== key) return;
        if (!best || ts.getTime() > best.atMs) best = { atMs: ts.getTime(), stage: row[stageCol] };
      });
      return best ? best.stage : null;
    }

    const phase7Ss = TestMockSpreadsheet_({});
    const p7RealSpreadsheetApp = SpreadsheetApp;
    SpreadsheetApp = { getActiveSpreadsheet: function () { return phase7Ss; }, flush: function () {} };
    try {
      // ---- Capture 1: L-STABLE, L-ONECHANGE, L-MULTICHANGE,
      // L-REPEATCHANGE, L-VANISH all present for the first time — every
      // one of them must write (no prior hash exists yet). L-NEW is
      // deliberately absent (the "new lead created mid-sequence" case). ----
      const p7Capture1Rows = [p7Banner, p7Header,
        p7LeadRow({ lead_id: 'L-STABLE', client_id: 'C-STABLE', call_attempts: 2 }),
        p7LeadRow({ lead_id: 'L-ONECHANGE', client_id: 'C-ONECHANGE', lead_assigned_at: TestFixture_hoursAgo_(p7Now, 60), current_stage: 'Suspect' }),
        p7LeadRow({ lead_id: 'L-MULTICHANGE', client_id: 'C-MULTICHANGE', current_stage: 'Suspect', RM: 'Test RM One' }),
        p7LeadRow({ lead_id: 'L-REPEATCHANGE', client_id: 'C-REPEATCHANGE', call_attempts: 1, current_stage: 'Suspect' }),
        p7LeadRow({ lead_id: 'L-VANISH', client_id: 'C-VANISH', current_stage: 'Suspect' }),
      ];
      phase7Ss._sheets['leads'] = TestMockSheet_('leads', p7Capture1Rows);
      p7Tick_();
      capture_('phase7 capture 1 of 4 — initial');
      const p7Log = phase7Ss.getSheetByName('Movement_Log');
      const p7Runs = phase7Ss.getSheetByName('Movement_Log_Runs');
      TestAssertEqual_(p7Log.getLastRow(), 1 + 5, 'Phase 7 capture 1: 5 leads, all first-seen -> 5 new Movement_Log rows (header + 5)');
      TestAssertEqual_(p7Runs.getLastRow(), 1 + 1, 'Phase 7 capture 1: Movement_Log_Runs gets its first row (header + 1)');
      let p7RunRow = p7Runs.getRange(2, 1, 1, MOVEMENT_LOG_RUNS_COLUMNS_.length).getValues()[0];
      TestAssertEqual_(p7RunRow[2], 5, 'Phase 7 capture 1: lead_count_seen = 5');
      TestAssertEqual_(p7RunRow[3], 5, 'Phase 7 capture 1: leads_changed = 5 (every lead is new)');

      // ---- Capture 2: L-NEW appears for the first time; L-REPEATCHANGE's
      // call_attempts changes (1 -> 3); L-VANISH is still present and
      // unchanged; every other lead is unchanged. ----
      p7Tick_();
      const p7Capture2Rows = [p7Banner, p7Header,
        p7LeadRow({ lead_id: 'L-STABLE', client_id: 'C-STABLE', call_attempts: 2 }),
        p7LeadRow({ lead_id: 'L-ONECHANGE', client_id: 'C-ONECHANGE', lead_assigned_at: TestFixture_hoursAgo_(p7Now, 60), current_stage: 'Suspect' }),
        p7LeadRow({ lead_id: 'L-MULTICHANGE', client_id: 'C-MULTICHANGE', current_stage: 'Suspect', RM: 'Test RM One' }),
        p7LeadRow({ lead_id: 'L-REPEATCHANGE', client_id: 'C-REPEATCHANGE', call_attempts: 3, current_stage: 'Suspect' }),
        p7LeadRow({ lead_id: 'L-VANISH', client_id: 'C-VANISH', current_stage: 'Suspect' }),
        p7LeadRow({ lead_id: 'L-NEW', client_id: 'C-NEW', call_attempts: 5, current_stage: 'Suspect' }),
      ];
      phase7Ss._sheets['leads'] = TestMockSheet_('leads', p7Capture2Rows);
      capture_('phase7 capture 2 of 4 — L-NEW appears, L-REPEATCHANGE.call_attempts changes');
      TestAssertEqual_(p7Log.getLastRow(), 1 + 7, 'Phase 7 capture 2: only L-NEW (new) and L-REPEATCHANGE (real change) write -> 2 new rows (header + 7 total)');
      TestAssertEqual_(p7Runs.getLastRow(), 1 + 2, 'Phase 7 capture 2: Movement_Log_Runs gets a 2nd row');
      p7RunRow = p7Runs.getRange(3, 1, 1, MOVEMENT_LOG_RUNS_COLUMNS_.length).getValues()[0];
      TestAssertEqual_(p7RunRow[2], 6, 'Phase 7 capture 2: lead_count_seen = 6 (L-NEW added)');
      TestAssertEqual_(p7RunRow[3], 2, 'Phase 7 capture 2: leads_changed = 2 (L-NEW + L-REPEATCHANGE) — L-STABLE/L-ONECHANGE/L-MULTICHANGE/L-VANISH correctly produced ZERO new rows');

      // ---- Point-in-time reconstruction, strictly BETWEEN captures 2 and
      // 3 — proves the dedup-aware "latest before T" walk finds the real
      // latest applicable row even though most leads only have ONE row in
      // Movement_Log at this point (their capture-1 row, never rewritten
      // since nothing changed), while L-REPEATCHANGE and L-NEW correctly
      // resolve to their capture-2 rows. ----
      p7Tick_();
      const p7TBefore3 = new Date();
      p7Tick_();

      const p7Recon = lastSnapshotBeforeGs_(phase7Ss, p7TBefore3);
      TestAssertEqual_(p7Recon['L-REPEATCHANGE'].call_attempts, 3, 'Phase 7 reconstruction (before capture 3): L-REPEATCHANGE.call_attempts correctly resolves to its capture-2 value (3), not the stale capture-1 value (1) — proves lastSnapshotBeforeGs_ walks past the dedup gaps correctly');
      TestAssertEqual_(p7Recon['L-STABLE'].call_attempts, 2, 'Phase 7 reconstruction (before capture 3): L-STABLE resolves to its ONLY row (capture 1) even though 2 captures have happened since — dedup did not lose or corrupt it');
      TestAssertEqual_(p7Recon['L-NEW'].call_attempts, 5, 'Phase 7 reconstruction (before capture 3): L-NEW (created at capture 2) is already reconstructable, one capture after it first appeared');
      TestAssertEqual_(p7Recon['L-VANISH'].call_attempts, 1, 'Phase 7 reconstruction (before capture 3): L-VANISH resolves to its capture-1 row (its only row so far, still 2 captures before it disappears)');

      const p7StageBefore3Repeat = p7StageAsOfGs_(phase7Ss, 'C-REPEATCHANGE', p7TBefore3.getTime());
      TestAssertEqual_(p7StageBefore3Repeat, 'Suspect', 'Phase 7 reconstruction (before capture 3, raw current_stage): L-REPEATCHANGE was still "Suspect" at this point — its call_attempts had changed (capture 2) but current_stage had not yet (that happens at capture 3)');
      const p7StageBefore3OneChange = p7StageAsOfGs_(phase7Ss, 'C-ONECHANGE', p7TBefore3.getTime());
      TestAssertEqual_(p7StageBefore3OneChange, 'Suspect', 'Phase 7 reconstruction (before capture 3, raw current_stage): L-ONECHANGE has not changed yet');

      // ---- Capture 3: L-ONECHANGE's current_stage changes (Suspect ->
      // Prospect); L-MULTICHANGE's current_stage AND RM change TOGETHER in
      // this one capture (Suspect/Test RM One -> Opportunity/Test RM Two);
      // L-REPEATCHANGE's current_stage ALSO changes now (Suspect ->
      // Prospect, its SECOND real change, in a DIFFERENT field from
      // capture 2's), carrying its already-changed call_attempts=3 forward
      // in the same row (a written row is always the lead's FULL current
      // state, not a delta); L-VANISH is entirely removed from the live
      // tab (the "lead disappeared" case — no explicit deletion concept
      // exists in this system, a lead simply stops appearing). ----
      const p7Capture3Rows = [p7Banner, p7Header,
        p7LeadRow({ lead_id: 'L-NEW', client_id: 'C-NEW', call_attempts: 5, current_stage: 'Suspect' }),
        p7LeadRow({ lead_id: 'L-STABLE', client_id: 'C-STABLE', call_attempts: 2 }),
        p7LeadRow({ lead_id: 'L-ONECHANGE', client_id: 'C-ONECHANGE', lead_assigned_at: TestFixture_hoursAgo_(p7Now, 60), current_stage: 'Prospect' }),
        p7LeadRow({ lead_id: 'L-MULTICHANGE', client_id: 'C-MULTICHANGE', current_stage: 'Opportunity', RM: 'Test RM Two' }),
        p7LeadRow({ lead_id: 'L-REPEATCHANGE', client_id: 'C-REPEATCHANGE', call_attempts: 3, current_stage: 'Prospect' }),
      ];
      phase7Ss._sheets['leads'] = TestMockSheet_('leads', p7Capture3Rows);
      capture_('phase7 capture 3 of 4 — L-ONECHANGE/L-MULTICHANGE/L-REPEATCHANGE change, L-VANISH disappears');
      TestAssertEqual_(p7Log.getLastRow(), 1 + 10, 'Phase 7 capture 3: L-ONECHANGE, L-MULTICHANGE, L-REPEATCHANGE each write exactly ONE new row -> 3 new rows (header + 10 total); L-VANISH\'s absence writes nothing (it simply is not in dataRows)');
      TestAssertEqual_(p7Runs.getLastRow(), 1 + 3, 'Phase 7 capture 3: Movement_Log_Runs gets a 3rd row');
      p7RunRow = p7Runs.getRange(4, 1, 1, MOVEMENT_LOG_RUNS_COLUMNS_.length).getValues()[0];
      TestAssertEqual_(p7RunRow[2], 5, 'Phase 7 capture 3: lead_count_seen = 5 (L-VANISH no longer counted at all, not even as "seen but unchanged")');
      TestAssertEqual_(p7RunRow[3], 3, 'Phase 7 capture 3: leads_changed = 3');

      const p7MultiRow = p7Log.getRange(1 + 10, 1, 1, p7Log.getLastColumn()).getValues()[0];
      const p7StageColIdx = 2 + SNAPSHOT_COLUMNS_.indexOf('current_stage');
      const p7RmColIdx = 2 + SNAPSHOT_COLUMNS_.indexOf('RM');
      TestAssertEqual_(p7MultiRow[p7StageColIdx], 'Prospect', 'Phase 7 capture 3: newest row is L-REPEATCHANGE, carrying its current_stage change');
      const p7MultiChangeRowValues = p7Log.getRange(1 + 9, 1, 1, p7Log.getLastColumn()).getValues()[0];
      TestAssertEqual_(p7MultiChangeRowValues[p7StageColIdx], 'Opportunity', 'Phase 7 capture 3 (multi-field): L-MULTICHANGE\'s single new row carries the NEW current_stage');
      TestAssertEqual_(p7MultiChangeRowValues[p7RmColIdx], 'Test RM Two', 'Phase 7 capture 3 (multi-field): the SAME row also carries the NEW RM — both fields changed together landed in exactly one row, not two separate partial-update rows');

      // ---- Capture 4: an EXACT retry of capture 3's live-tab state (the
      // duplicate-ingestion / idempotency case — the closest proxy this
      // synchronous, single-threaded headless harness can offer for "the
      // scheduled trigger and the browser button firing back-to-back";
      // TRUE concurrent execution cannot be exercised here at all, since
      // neither Apps Script's real execution model nor this test harness
      // supports genuine parallelism — noted honestly rather than claimed). ----
      p7Tick_();
      const p7Capture4Rows = [p7Banner, p7Header,
        p7LeadRow({ lead_id: 'L-NEW', client_id: 'C-NEW', call_attempts: 5, current_stage: 'Suspect' }),
        p7LeadRow({ lead_id: 'L-STABLE', client_id: 'C-STABLE', call_attempts: 2 }),
        p7LeadRow({ lead_id: 'L-ONECHANGE', client_id: 'C-ONECHANGE', lead_assigned_at: TestFixture_hoursAgo_(p7Now, 60), current_stage: 'Prospect' }),
        p7LeadRow({ lead_id: 'L-MULTICHANGE', client_id: 'C-MULTICHANGE', current_stage: 'Opportunity', RM: 'Test RM Two' }),
        p7LeadRow({ lead_id: 'L-REPEATCHANGE', client_id: 'C-REPEATCHANGE', call_attempts: 3, current_stage: 'Prospect' }),
      ];
      phase7Ss._sheets['leads'] = TestMockSheet_('leads', p7Capture4Rows);
      capture_('phase7 capture 4 of 4 — exact retry / idempotency');
      TestAssertEqual_(p7Log.getLastRow(), 1 + 10, 'Phase 7 capture 4 (retry): Movement_Log is UNCHANGED — still header + 10, zero duplicate rows from the identical retry');
      TestAssertEqual_(p7Runs.getLastRow(), 1 + 4, 'Phase 7 capture 4 (retry): Movement_Log_Runs still gets a 4th row — "a run happened" is recorded even though it was a no-op retry. NOTE (real, acknowledged gap vs. the Phase 3 target schema): this Sheets implementation does NOT deduplicate the run record itself via an idempotency_key the way lead_ingestion_runs.idempotency_key would — a genuinely duplicate trigger fire records 2 run rows here, not 1. Left as-is for this pass; not a regression from Phase 6, just an honest limit of what Sheets/Apps Script can enforce without a real unique constraint.');
      p7RunRow = p7Runs.getRange(5, 1, 1, MOVEMENT_LOG_RUNS_COLUMNS_.length).getValues()[0];
      TestAssertEqual_(p7RunRow[2], 5, 'Phase 7 capture 4 (retry): lead_count_seen = 5, same as capture 3');
      TestAssertEqual_(p7RunRow[3], 0, 'Phase 7 capture 4 (retry): leads_changed = 0 — every lead in this run is bit-for-bit identical to its own latest known state, confirming the retry/idempotency case genuinely writes nothing new');

      // ---- Real row-count comparison (Phase 7's own measured numbers,
      // not the earlier illustrative examples from Phases 2/4): this exact
      // 4-capture, 6-lead scenario wrote 10 real Movement_Log data rows.
      // The OLD (pre-Phase-6) one-row-per-lead-per-capture behavior —
      // still exactly what Tests_MovementTracker.gs's own capture-1-style
      // assertions checked before Phase 6 — would have written
      // 5 + 6 + 5 + 5 = 21 rows for the same 4 captures (hand-computed
      // from this test's own known per-capture lead counts, not measured
      // against a second code path, since the old behavior no longer
      // exists to run side by side). A ~52% reduction for THIS specific
      // synthetic scenario — explicitly not a universal claim; the real
      // reduction on production data depends entirely on how often leads
      // actually change between captures. ----
      TestAssertEqual_(p7Log.getLastRow() - 1, 10, 'Phase 7: final measured Movement_Log row count for this scenario is 10 (vs. 21 under the pre-Phase-6 undeduped behavior, hand-computed from the same 5+6+5+5 per-capture lead counts asserted above)');

      // ---- L-VANISH: its last known state must remain reconstructable
      // after it disappears — a "vanished"/inactive lead's Movement_Log
      // history is never deleted, only no longer added to. ----
      const p7FarFuture = new Date(p7Now.getTime() + 365 * 86400000);
      const p7VanishFinal = lastSnapshotBeforeGs_(phase7Ss, p7FarFuture);
      TestAssert_(!!p7VanishFinal['L-VANISH'], 'Phase 7 (vanished lead): L-VANISH is STILL reconstructable after captures 3 and 4, even though it no longer appears in the live leads tab at all');
      TestAssertEqual_(p7VanishFinal['L-VANISH'].call_attempts, 1, 'Phase 7 (vanished lead): its last known call_attempts (from capture 1/2, its only real data) is preserved correctly, unchanged by later captures it was never part of');
      const p7VanishStage = p7StageAsOfGs_(phase7Ss, 'C-VANISH', p7FarFuture.getTime());
      TestAssertEqual_(p7VanishStage, 'Suspect', 'Phase 7 (vanished lead): its last known current_stage is also still correctly reconstructable from the raw Movement_Log rows');

      // ---- Nightly distillation (captureDailyRmIssues_, DailyRmIssueLog.gs)
      // against this SAME post-dedup spreadsheet — confirms it is genuinely
      // unaffected: it reads the LIVE leads tab directly (not Movement_Log)
      // for lead data, and only touches Movement_Log via
      // buildMovementLogMapsGs_ (already independently verified above, and
      // cross-checked earlier in this file to match
      // buildTodayCallBaselineGs_/lastSnapshotBeforeGs_'s own separate
      // results exactly). L-ONECHANGE was deliberately built with the same
      // "60 hours since assignment, never connected" recipe this project's
      // own Tests_DailyRmIssueLog.gs uses for its ground-truth flagged
      // fixture, so this is a real assertion, not just "did not throw". ----
      const p7ColIndex = buildColIndex_(p7Header);
      const p7OneChangeRow = p7Capture4Rows[p7Capture4Rows.length - 3]; // L-ONECHANGE's row in capture 4's fixture
      const p7ExpectedFlags = computeSlaFlags_(p7OneChangeRow, p7ColIndex, new Date(), {});
      const p7ExpectedIssue = primaryIssueGs_(p7ExpectedFlags);
      TestAssert_(!!p7ExpectedIssue, 'Phase 7 sanity: L-ONECHANGE\'s final state really is flagged for something, otherwise the distillation check below proves nothing');

      let p7DistillationThrew = null;
      try {
        captureDailyRmIssuesNow();
      } catch (e) {
        p7DistillationThrew = e;
      }
      TestAssertEqual_(p7DistillationThrew, null, 'Phase 7 (nightly distillation): captureDailyRmIssues_ runs to completion against a dedup-affected Movement_Log without throwing');
      const p7DrilSheet = phase7Ss.getSheetByName(DAILY_RM_ISSUE_LOG_SHEET_);
      TestAssert_(!!p7DrilSheet && p7DrilSheet.getLastRow() >= 2, 'Phase 7 (nightly distillation): Daily_RM_Issues gets at least one real row — L-ONECHANGE\'s flagged state was correctly captured from the LIVE leads tab');
      const p7DrilRows = p7DrilSheet.getRange(2, 1, p7DrilSheet.getLastRow() - 1, DAILY_RM_ISSUE_LOG_COLUMNS_.length).getValues();
      TestAssert_(p7DrilRows.some(function (r) { return r[4] === 'L-ONECHANGE'; }), 'Phase 7 (nightly distillation): L-ONECHANGE specifically appears in tonight\'s Daily_RM_Issues capture');
    } finally {
      SpreadsheetApp = p7RealSpreadsheetApp;
    }

    // ============ 2026-10-07 email audit F18 (per-lead call baseline) + F23 (snapshotPeriodic vs the 30-minute wall) ============
    (function () {
      const f18Now = new Date('2026-10-07T14:00:00+05:30');
      const yday = new Date('2026-10-06T20:00:00+05:30');
      const twoDays = new Date('2026-10-05T20:00:00+05:30');
      const earlyToday = new Date('2026-10-07T06:00:00+05:30');
      const mlHeader = ['snapshot_at', 'snapshot_label'].concat(SNAPSHOT_COLUMNS_).concat(['content_hash']);
      function mlRow(at, leadId, clientId, attempts, rm, hash, label) {
        return [at, label || 'x'].concat(SNAPSHOT_COLUMNS_.map(function (c) {
          if (c === 'lead_id') return leadId;
          if (c === 'client_id') return clientId;
          if (c === 'RM') return rm || 'Test RM One';
          if (c === 'call_attempts') return attempts;
          return '';
        })).concat([hash || '']);
      }
      // Wraps a mock sheet so a test can see every read's shape, every write, and every deleteRows - the proof that a path reads
      // narrow columns / does not rewrite the sheet, rather than just ending in the right data.
      function spySheet(sheet) {
        const rec = { reads: [], writes: 0, clears: 0, deletes: [] };
        const origGetRange = sheet.getRange;
        const origDelete = sheet.deleteRows;
        sheet.getRange = function () {
          const range = origGetRange.apply(sheet, arguments);
          rec.reads.push({ nr: arguments[2] || 1, nc: arguments[3] || 1 });
          const os = range.setValues;
          const oc = range.clearContent;
          range.setValues = function () { rec.writes++; return os.apply(range, arguments); };
          range.clearContent = function () { rec.clears++; return oc.apply(range, arguments); };
          return range;
        };
        sheet.deleteRows = function (a, b) { rec.deletes.push([a, b]); return origDelete.apply(sheet, arguments); };
        rec.dataCellsRead = function () { return rec.reads.filter(function (r) { return r.nr > 1; }).reduce(function (sum, r) { return sum + r.nr * r.nc; }, 0); };
        return rec;
      }

      // ---- F18: the baseline is keyed by LEAD id ----
      const f18Sheet = TestMockSheet_('Movement_Log', [mlHeader,
        mlRow(twoDays, 'L-A', 'C-SAME', 13),
        mlRow(twoDays, 'L-B', 'C-SAME', 4),
        mlRow(yday, 'L-B', 'C-SAME', 6),                      // a later pre-today snapshot of L-B
        mlRow(yday, 'L-A', 'C-SAME', 13, 'Test RM One'),      // two RM copies of ONE lead, identical counter
        mlRow(yday, 'L-A', 'C-SAME', 13, 'Test RM Two'),
        mlRow(earlyToday, 'L-B', 'C-SAME', 9),                // today's own snapshot: not a baseline, but it IS the latest known
        mlRow(yday, '', 'C-ORPHAN', 77),                      // no lead id: nothing could ever look it up
        mlRow(yday, 2245786, '', 5),                          // a numeric lead id with no client id
      ]);
      const f18Ss = TestMockSpreadsheet_({ 'Movement_Log': f18Sheet });
      const f18Maps = buildMovementLogMapsGs_(f18Ss, f18Now);
      TestAssertEqual_(f18Maps.baselineMap['L-A'], 13, 'F18 baseline: lead L-A keeps its OWN counter (13)');
      TestAssertEqual_(f18Maps.baselineMap['L-B'], 6, 'F18 baseline: sibling lead L-B (same client_id) gets its own latest PRE-today value (6) - not the sibling\'s 13, not its own older 4, not today\'s 9');
      TestAssertEqual_(f18Maps.baselineMap['C-SAME'], undefined, 'F18 baseline: nothing is stored under the client id any more');
      TestAssertEqual_(f18Maps.baselineMap['2245786'], 5, 'F18 baseline: a numeric lead id in the sheet is keyed by its string form');
      TestAssertEqual_(Object.keys(f18Maps.baselineMap).sort().join(','), '2245786,L-A,L-B', 'F18 baseline: exactly the three lead ids - the row with no lead id is dropped, not filed under its client id or an "l:" key');
      TestAssertEqual_(f18Maps.lastSnapshotMap['L-B'].call_attempts, 9, 'F18 lastSnapshotMap: the latest snapshot BEFORE now includes today\'s earlier capture (9) - the "N hours ago" reference noCommentFollowUp needs');
      TestAssertEqual_(f18Maps.lastSnapshotMap['L-A'].atMs, yday.getTime(), 'F18 lastSnapshotMap: two RM copies of one lead collapse to one entry at the later snapshot time');

      // ---- F23: narrow column reads ----
      const rdr = _readMovementLogColumnsGs_(f18Sheet, ['snapshot_at', 'call_attempts', 'no_such_column']);
      TestAssertEqual_(Object.keys(rdr.cols).sort().join(','), 'call_attempts,snapshot_at', 'F23 column reader: returns only the columns asked for');
      TestAssertEqual_(rdr.idx.no_such_column, -1, 'F23 column reader: a column the sheet does not have is idx -1 with no data entry');
      TestAssertEqual_(rdr.rowCount, 8, 'F23 column reader: rowCount is the number of data rows (header excluded)');
      TestAssertEqual_(rdr.cols.call_attempts[0][0], 13, 'F23 column reader: cols[name][i][0] is data row i of that column');
      TestAssertEqual_(_readMovementLogColumnsGs_(TestMockSheet_('Movement_Log', [mlHeader]), ['snapshot_at']).rowCount, 0, 'F23 column reader: a header-only sheet has no rows');

      const spyBaseline = spySheet(f18Sheet);
      _readMovementLogRowsGs_(f18Ss);
      const fullCells = f18Sheet.getLastRow() * mlHeader.length;
      TestAssert_(spyBaseline.reads.every(function (r) { return r.nr === 1 || r.nc === 1; }), 'F23: the baseline reader never reads a multi-column data range - every data read is ONE column');
      TestAssert_(spyBaseline.dataCellsRead() < 0.2 * fullCells, 'F23: the baseline reader reads under 20% of the cells a full-width read would (3 of ' + mlHeader.length + ' columns)');

      const hashSheet = TestMockSheet_('Movement_Log', [mlHeader,
        mlRow(twoDays, 'L-1', 'C-1', 1, 'Test RM One', 'H1'),
        mlRow(yday, 'L-1', 'C-1', 1, 'Test RM One', 'H2'),    // the later hash for the same lead + RM wins
        mlRow(yday, 'L-1', 'C-1', 1, 'Test RM Two', 'H3'),
        mlRow(yday, 'L-9', 'C-9', 1, 'Test RM One', ''),      // a pre-upgrade row: no hash to compare against
      ]);
      const hashSs = TestMockSpreadsheet_({ 'Movement_Log': hashSheet });
      const hashSpy = spySheet(hashSheet);
      const hashes = _latestContentHashByKeyGs_(hashSs);
      TestAssertEqual_(hashes['L-1|Test RM One'], 'H2', 'F23 hash lookup: the latest hash per lead + RM wins');
      TestAssertEqual_(hashes['L-1|Test RM Two'], 'H3', 'F23 hash lookup: a second RM copy of the same lead keeps its own hash');
      TestAssertEqual_(hashes['L-9|Test RM One'], undefined, 'F23 hash lookup: a row with no hash is skipped');
      TestAssert_(hashSpy.reads.every(function (r) { return r.nr === 1 || r.nc === 1; }), 'F23 hash lookup: every data read is ONE column (4 columns in 4 reads, not 27 at once)');
      TestAssertEqual_(Object.keys(_latestContentHashByKeyGs_(TestMockSpreadsheet_({ 'Movement_Log': TestMockSheet_('Movement_Log', [mlHeader.slice(0, -1), mlRow(yday, 'L-1', 'C-1', 1).slice(0, -1)]) }))).length, 0, 'F23 hash lookup: …and it is empty, so the capture writes everything (the safe direction)');

      const histSheet = TestMockSheet_('Movement_Log', [mlHeader,
        mlRow(yday, 'L-H1', 'C-H', 3), mlRow(yday, 'L-H2', '', 4), mlRow(yday, '', 'C-X', 5)]);
      const histSpy = spySheet(histSheet);
      const histRows = _readMovementLogHistoryRowsGs_(TestMockSpreadsheet_({ 'Movement_Log': histSheet }));
      TestAssertEqual_(histRows.map(function (r) { return r.key; }).join(','), 'C-H,l:L-H2', 'F23 history reader: customer identity (client_id, else l:<lead>) is kept ON PURPOSE for the daily cohort; a row with no lead id is skipped');
      TestAssert_(histSpy.reads.every(function (r) { return r.nr === 1 || r.nc === 1; }), 'F23 history reader: every data read is ONE column');

      // ---- F23: pruneMovementLog_ - prefix delete instead of a full rewrite ----
      const pNow = new Date();
      function prRow(daysAgo, leadId) { return mlRow(TestFixture_daysAgo_(pNow, daysAgo), leadId, 'C-P', 1, 'Test RM One', 'h', 'lbl-' + leadId); }
      const realDriveF23 = DriveApp;
      try {
        // (1) expired rows are a clean prefix
        let drv = TestMockDriveApp_();
        DriveApp = drv;
        const prefixSheet = TestMockSheet_('Movement_Log', [mlHeader, prRow(12, 'L-O12'), prRow(10, 'L-O10'), prRow(9, 'L-O9'), prRow(5, 'L-R5'), prRow(3, 'L-R3'), prRow(1, 'L-R1'), prRow(0.1, 'L-R0')]);
        prefixSheet._maxRows = 20000;
        const prefixSpy = spySheet(prefixSheet);
        pruneMovementLog_(TestMockSpreadsheet_({ 'Movement_Log': prefixSheet }), {}); // no live keys: every expired row is droppable
        const leadIdCol0 = 2 + SNAPSHOT_COLUMNS_.indexOf('lead_id');
        const prefixKept = prefixSheet.getRange(2, 1, prefixSheet.getLastRow() - 1, mlHeader.length).getValues();
        TestAssertEqual_(prefixKept.map(function (r) { return r[leadIdCol0]; }).join(','), 'L-R5,L-R3,L-R1,L-R0', 'F23 prune fast path: the 4 in-retention rows survive, in their original order');
        TestAssertEqual_(prefixSheet.getRange(1, 1, 1, mlHeader.length).getValues()[0].join(','), mlHeader.join(','), 'F23 prune fast path: the header row is untouched');
        TestAssertEqual_(prefixSpy.deletes[0].join(','), '2,3', 'F23 prune fast path: exactly the 3 expired rows (sheet rows 2-4) are deleted in ONE deleteRows call');
        TestAssertEqual_(prefixSpy.writes + prefixSpy.clears, 0, 'F23 prune fast path: NOTHING is rewritten or cleared - the kept rows are never touched, so no window can erase in-retention data');
        TestAssert_(!prefixSpy.reads.some(function (r) { return r.nr === 7 && r.nc > 1; }), 'F23 prune fast path: the whole data range is never read at full width (only the snapshot_at column, then the 3 expired rows)');
        const prefixFolder = drv._folders[ARCHIVE_ROOT_FOLDER_]._folders['Movement_Log'];
        const prefixCsv = prefixFolder._filesList[0]._content;
        TestAssert_(['L-O12', 'L-O10', 'L-O9'].every(function (id) { return prefixCsv.indexOf(id) >= 0; }), 'F23 prune fast path: the archive holds all 3 expired rows');
        TestAssert_(['L-R5', 'L-R3', 'L-R1', 'L-R0'].every(function (id) { return prefixCsv.indexOf(id) === -1; }), 'F23 prune fast path: …and none of the kept rows');
        TestAssert_(prefixSheet.getMaxRows() < 20000 && prefixSheet.getMaxRows() >= 1 + 4 + MOVEMENT_LOG_ROW_HEADROOM_, 'F23 prune fast path: the allocation shrink still runs (down toward kept rows + headroom, never below)');

        // (2) nothing expired: one narrow read, then out
        drv = TestMockDriveApp_();
        DriveApp = drv;
        const freshSheet = TestMockSheet_('Movement_Log', [mlHeader, prRow(5, 'L-R5'), prRow(1, 'L-R1')]);
        const freshSpy = spySheet(freshSheet);
        pruneMovementLog_(TestMockSpreadsheet_({ 'Movement_Log': freshSheet }));
        TestAssertEqual_(freshSpy.writes + freshSpy.clears + freshSpy.deletes.length, 0, 'F23 prune: nothing expired -> nothing written, cleared or deleted');
        TestAssert_(freshSpy.reads.every(function (r) { return r.nr === 1 || r.nc === 1; }), 'F23 prune: nothing expired -> only the snapshot_at column was read, no full-width read at all');
        TestAssertEqual_(Object.keys(drv._folders).length, 0, 'F23 prune: nothing expired -> nothing archived');

        // (3) an expired row AFTER a kept row is not a prefix -> the full rewrite still handles it correctly
        drv = TestMockDriveApp_();
        DriveApp = drv;
        const gapSheet = TestMockSheet_('Movement_Log', [mlHeader, prRow(10, 'L-O10'), prRow(2, 'L-R2'), prRow(11, 'L-O11'), prRow(1, 'L-R1')]);
        const gapSpy = spySheet(gapSheet);
        pruneMovementLog_(TestMockSpreadsheet_({ 'Movement_Log': gapSheet }), {});
        const gapKept = gapSheet.getRange(2, 1, gapSheet.getLastRow() - 1, mlHeader.length).getValues();
        TestAssertEqual_(gapKept.map(function (r) { return r[leadIdCol0]; }).join(','), 'L-R2,L-R1', 'F23 prune fallback: a non-prefix expiry falls back to the full rewrite and keeps exactly the in-retention rows, in order');
        TestAssert_(gapSpy.writes >= 1, 'F23 prune fallback: the rewrite really happened (the kept rows were written back)');
        const gapCsv = drv._folders[ARCHIVE_ROOT_FOLDER_]._folders['Movement_Log']._filesList[0]._content;
        TestAssert_(gapCsv.indexOf('L-O10') >= 0 && gapCsv.indexOf('L-O11') >= 0 && gapCsv.indexOf('L-R2') === -1, 'F23 prune fallback: both expired rows (one of them after a kept row) are archived, no kept row is');

        // (4) EVERY row expired: Sheets refuses to delete all non-frozen rows -> the rewrite path empties it
        drv = TestMockDriveApp_();
        DriveApp = drv;
        const allOldSheet = TestMockSheet_('Movement_Log', [mlHeader, prRow(12, 'L-O12'), prRow(10, 'L-O10')]);
        const allOldSpy = spySheet(allOldSheet);
        let allOldThrew = false;
        try { pruneMovementLog_(TestMockSpreadsheet_({ 'Movement_Log': allOldSheet }), {}); } catch (e) { allOldThrew = true; }
        TestAssert_(!allOldThrew && allOldSheet.getLastRow() === 1, 'F23 prune: every row expired -> no error and only the header is left');
        TestAssert_(!allOldSpy.deletes.some(function (d) { return d[0] === 2 && d[1] === 2; }), 'F23 prune: every row expired -> it does NOT try to deleteRows every non-frozen row (which Sheets would refuse)');

        // (5) the archive fails -> nothing is deleted
        DriveApp = { getFoldersByName: function () { throw new Error('Drive is down'); }, createFolder: function () { throw new Error('Drive is down'); } };
        const keepSheet = TestMockSheet_('Movement_Log', [mlHeader, prRow(12, 'L-O12'), prRow(3, 'L-R3')]);
        const keepSpy = spySheet(keepSheet);
        let keepErr = '';
        try { pruneMovementLog_(TestMockSpreadsheet_({ 'Movement_Log': keepSheet }), {}); } catch (e) { keepErr = String(e); }
        TestAssertContains_(keepErr, 'Drive is down', 'F23 prune: a failed archive throws (the run record then says failed)');
        TestAssertEqual_(keepSheet.getLastRow(), 3, 'F23 prune: …and NOTHING was deleted - the expired row is still in the sheet');
        TestAssertEqual_(keepSpy.deletes.length + keepSpy.writes + keepSpy.clears, 0, 'F23 prune: …no delete, write or clear was even attempted before the archive succeeded');

        // ---- MT-01 (2026-10-13): the prune keeps each live lead's NEWEST row, however old ----
        drv = TestMockDriveApp_();
        DriveApp = drv;
        const quiet = TestSL_row_({ lead_id: 'L-Q', client_id: 'C-Q', RM: 'Test RM One' }); // a live leads-tab row, unchanged for 10 days
        const quietAt = TestFixture_daysAgo_(pNow, 10);
        const quietMlRow = [quietAt, 'lbl-L-Q'].concat(SNAPSHOT_COLUMNS_.map(function (k) { return getVal_(quiet.row, quiet.colIndex, k); }))
          .concat([_leadContentHashGs_(function (k) { return getVal_(quiet.row, quiet.colIndex, k); })]);
        const quietSheet = TestMockSheet_('Movement_Log', [mlHeader, quietMlRow,
          mlRow(TestFixture_daysAgo_(pNow, 9), 'L-D', 'C-D', 1, 'Test RM One', 'h-old', 'lbl-dup-old'),   // superseded by the 2-day-old row below
          mlRow(TestFixture_daysAgo_(pNow, 8), 'L-GONE', 'C-G', 1, 'Test RM One', 'h-g', 'lbl-gone'),      // newest of its key, but no longer in the leads tab
          mlRow(TestFixture_daysAgo_(pNow, 2), 'L-D', 'C-D', 1, 'Test RM One', 'h-new', 'lbl-dup-new'),
          mlRow(TestFixture_daysAgo_(pNow, 1), 'L-R', 'C-R', 1, 'Test RM One', 'h-r', 'lbl-recent')]);
        quietSheet._maxRows = 20000;
        const quietSs = TestMockSpreadsheet_({ 'Movement_Log': quietSheet });
        const live = { 'L-Q|Test RM One': true, 'L-D|Test RM One': true, 'L-R|Test RM One': true };
        const staleBefore = leadStaleStateGs_(quiet.row, quiet.colIndex, buildMovementLogMapsGs_(quietSs, pNow).lastChangeMap, pNow);
        const quietSpy = spySheet(quietSheet);
        pruneMovementLog_(quietSs, live);
        const quietLabels = quietSheet.getRange(2, 2, quietSheet.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; }).join(',');
        TestAssertEqual_(quietLabels, 'lbl-L-Q,lbl-dup-new,lbl-recent', 'MT-01 prune: a lead unchanged for 10 days keeps its only row; an expired duplicate and a lead no longer in the leads tab are still pruned');
        const staleAfter = leadStaleStateGs_(quiet.row, quiet.colIndex, buildMovementLogMapsGs_(quietSs, pNow).lastChangeMap, pNow);
        TestAssert_(staleBefore.stale && staleAfter.stale && staleAfter.lastChangeAt.getTime() === quietAt.getTime(), 'MT-01 prune: the quiet lead is still stale afterwards and its stale date is unchanged (10 days ago) - SL-01');
        TestAssertEqual_(quietSpy.deletes[0].join(','), '3,2', 'MT-01 prune: the expired prefix is compacted - its kept row written back at the top, the 2 dropped rows removed in ONE deleteRows');
        TestAssert_(!quietSpy.reads.some(function (r) { return r.nr === 5 && r.nc > 1; }), 'MT-01 prune: no full-width read of the whole sheet (prefix compaction, not the full rewrite)');
        const quietCsv = drv._folders[ARCHIVE_ROOT_FOLDER_]._folders['Movement_Log']._filesList[0]._content;
        TestAssert_(quietCsv.indexOf('lbl-dup-old') >= 0 && quietCsv.indexOf('lbl-gone') >= 0 && quietCsv.indexOf('lbl-L-Q') === -1 && quietCsv.indexOf('lbl-dup-new') === -1, 'MT-01 prune: only the dropped rows are archived to Drive');
        const quietSpy2 = spySheet(quietSheet);
        pruneMovementLog_(quietSs, live);
        TestAssertEqual_(quietSpy2.writes + quietSpy2.clears + quietSpy2.deletes.length, 0, 'MT-01 prune: a second run with only the protected row expired changes nothing');
        // No liveKeys and no readable leads tab (pruneMovementLogNow / captureDailyRmIssues_ read it themselves): every key's newest row is protected.
        const noKeysSheet = TestMockSheet_('Movement_Log', [mlHeader, prRow(8, 'L-GONE'), prRow(1, 'L-R1')]);
        pruneMovementLog_(TestMockSpreadsheet_({ 'Movement_Log': noKeysSheet }));
        TestAssertEqual_(noKeysSheet.getLastRow(), 3, 'MT-01 prune: without liveKeys or a leads tab, the newest row of every key is kept (when in doubt, keep)');
        const tiePlan = _movementLogPrunePlanGs_([[TestFixture_daysAgo_(pNow, 9)], [TestFixture_daysAgo_(pNow, 9)]], [['L-T'], ['L-T']], [['A'], ['A']], pNow.getTime() - 7 * 86400000, null);
        TestAssertEqual_(tiePlan.keep.join(',') + '|' + tiePlan.dropCount, 'false,true|1', 'MT-01 prune plan: two identical copies (a killed compaction) collapse to ONE kept row, the later one');

        // ---- S5 (2026-12-10): the prune plans from the snapshot's own earlier read ----
        const s5Row = function (daysAgo, leadId, label) { return mlRow(TestFixture_daysAgo_(pNow, daysAgo), leadId, 'C-' + leadId, 1, 'Test RM One', 'h', label); };
        const s5Labels = function (sh) { return sh.getRange(2, 2, sh.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; }).join(','); };
        const s5Append = function (sh, row) { sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setValues([row]); };
        // (a) the clean top block: no column is read down the whole sheet - only the 2 rows appended after the read, and the block
        drv = TestMockDriveApp_();
        DriveApp = drv;
        const s5Sheet = TestMockSheet_('Movement_Log', [mlHeader, s5Row(12, 'L-O12', 'a-o12'), s5Row(10, 'L-O10', 'a-o10'), s5Row(9, 'L-O9', 'a-o9'), s5Row(5, 'L-R5', 'a-r5'), s5Row(1, 'L-R1', 'a-r1')]);
        s5Sheet._maxRows = 20000;
        const s5Ss = TestMockSpreadsheet_({ 'Movement_Log': s5Sheet });
        const s5Raw = {};
        _readMovementLogRowsGs_(s5Ss, s5Raw);
        TestAssertEqual_(s5Raw.rowCount + '|' + Object.keys(s5Raw.cols).sort().join(','), '5|RM,lead_id,snapshot_at', 'S5: the reader hands over the row count and the 3 columns the prune plans from');
        s5Append(s5Sheet, s5Row(0.02, 'L-NEW1', 'a-new1')); // this run's capture, after the read
        s5Append(s5Sheet, s5Row(0.01, 'L-NEW2', 'a-new2'));
        const s5Spy = spySheet(s5Sheet);
        pruneMovementLog_(s5Ss, {}, s5Raw);
        const s5Reads = s5Spy.reads.map(function (r) { return r.nr + 'x' + r.nc; }).join(',');
        TestAssertEqual_(s5Labels(s5Sheet), 'a-r5,a-r1,a-new1,a-new2', 'S5: the 3 expired rows are removed; the kept rows and the rows appended after the read are untouched');
        TestAssertEqual_(s5Reads, '1x' + mlHeader.length + ',2x1,2x1,2x1,3x' + mlHeader.length,
          'S5: the only reads are the header, the 3 columns of the 2 rows appended since, and the 3 expired rows (to archive and check them) - nothing down the whole sheet');
        TestAssertEqual_(s5Spy.deletes[0].join(','), '2,3', 'S5: the 3 expired rows are deleted in one call');
        const s5Csv = drv._folders[ARCHIVE_ROOT_FOLDER_]._folders['Movement_Log']._filesList[0]._content;
        TestAssert_(['a-o12', 'a-o10', 'a-o9'].every(function (l) { return s5Csv.indexOf(l) >= 0; }) && s5Csv.indexOf('a-r5') === -1, 'S5: the archive holds exactly the 3 removed rows');

        // (b) a newer row for a live lead appended after the read: seen through the appended rows, so its old row goes this run
        drv = TestMockDriveApp_();
        DriveApp = drv;
        const s5bSheet = TestMockSheet_('Movement_Log', [mlHeader, s5Row(9, 'L-K', 'b-k-old'), s5Row(8, 'L-X', 'b-x'), s5Row(2, 'L-R2', 'b-r2')]);
        const s5bSs = TestMockSpreadsheet_({ 'Movement_Log': s5bSheet });
        const s5bRaw = {};
        _readMovementLogRowsGs_(s5bSs, s5bRaw);
        s5Append(s5bSheet, s5Row(0, 'L-K', 'b-k-new'));
        const s5bLive = { 'L-K|Test RM One': true };
        pruneMovementLog_(s5bSs, s5bLive, s5bRaw);
        TestAssertEqual_(s5Labels(s5bSheet), 'b-r2,b-k-new', 'S5: a live lead whose newer row was appended after the read loses its old expired row this run (as the fresh path would); a lead gone from the leads tab is dropped');
        const s5bRaw2 = {};
        _readMovementLogRowsGs_(s5bSs, s5bRaw2);
        pruneMovementLog_(s5bSs, s5bLive, s5bRaw2);
        TestAssertEqual_(s5Labels(s5bSheet), 'b-r2,b-k-new', 'S5: a second prune finds nothing more to remove');

        // (c) the top rows changed since the read (another prune ran in between): caught before anything is archived - fresh path
        drv = TestMockDriveApp_();
        DriveApp = drv;
        const s5cSheet = TestMockSheet_('Movement_Log', [mlHeader, s5Row(12, 'L-C1', 'c-1'), s5Row(10, 'L-C2', 'c-2'), s5Row(3, 'L-C3', 'c-3')]);
        const s5cSs = TestMockSpreadsheet_({ 'Movement_Log': s5cSheet });
        const s5cRaw = {};
        _readMovementLogRowsGs_(s5cSs, s5cRaw);
        s5cSheet.deleteRows(2, 1);                     // the other prune removed c-1...
        s5Append(s5cSheet, s5Row(0, 'L-C4', 'c-4'));   // ...and a capture appended c-4, so the row count is unchanged
        const s5cSpy = spySheet(s5cSheet);
        pruneMovementLog_(s5cSs, {}, s5cRaw);
        const s5cFresh = s5cSpy.reads.some(function (r) { return r.nc === 1 && r.nr === 3; });
        TestAssertEqual_(s5Labels(s5cSheet), 'c-3,c-4', 'S5: rows that moved since the read are caught - only the expired c-2 is removed, the in-retention c-3 is NOT');
        TestAssert_(s5cFresh, 'S5: ...because the prune planned again from fresh reads of the whole sheet');
        const s5cCsv = drv._folders[ARCHIVE_ROOT_FOLDER_]._folders['Movement_Log']._filesList;
        TestAssert_(s5cCsv.length === 1 && s5cCsv[0]._content.indexOf('c-2') >= 0 && s5cCsv[0]._content.indexOf('c-3') === -1, 'S5: ...and only c-2 was archived (one archive, no half-done first attempt)');

        // (d) fewer rows than at the read, and (e) an expired row below a kept one: both take the fresh path and prune correctly
        drv = TestMockDriveApp_();
        DriveApp = drv;
        const s5dSheet = TestMockSheet_('Movement_Log', [mlHeader, s5Row(12, 'L-D1', 'd-1'), s5Row(10, 'L-D2', 'd-2'), s5Row(3, 'L-D3', 'd-3')]);
        const s5dSs = TestMockSpreadsheet_({ 'Movement_Log': s5dSheet });
        const s5dRaw = {};
        _readMovementLogRowsGs_(s5dSs, s5dRaw);
        s5dSheet.deleteRows(2, 1);
        pruneMovementLog_(s5dSs, {}, s5dRaw);
        TestAssertEqual_(s5Labels(s5dSheet), 'd-3', 'S5: a sheet with fewer rows than at the read is pruned from fresh reads');
        const s5eSheet = TestMockSheet_('Movement_Log', [mlHeader, s5Row(10, 'L-E1', 'e-1'), s5Row(2, 'L-E2', 'e-2'), s5Row(11, 'L-E3', 'e-3'), s5Row(1, 'L-E4', 'e-4')]);
        const s5eSs = TestMockSpreadsheet_({ 'Movement_Log': s5eSheet });
        const s5eRaw = {};
        _readMovementLogRowsGs_(s5eSs, s5eRaw);
        pruneMovementLog_(s5eSs, {}, s5eRaw);
        TestAssertEqual_(s5Labels(s5eSheet), 'e-2,e-4', 'S5: expired rows that are not a clean top block take the full rewrite, as before');

        // ---- MT-03 (2026-10-13): the prune holds the script lock, and is skipped (not run unlocked) when another job holds it ----
        const realLock = LockService;
        try {
          LockService = TestMockLockService_({ denyLock: true });
          const busySheet = TestMockSheet_('Movement_Log', [mlHeader, prRow(12, 'L-O12'), prRow(1, 'L-R1')]);
          const busySpy = spySheet(busySheet);
          const busy = pruneMovementLog_(TestMockSpreadsheet_({ 'Movement_Log': busySheet }), {});
          TestAssertEqual_(busy, MOVEMENT_LOG_PRUNE_LOCK_BUSY_, 'MT-03: with the script lock busy the prune is skipped and says so');
          TestAssertEqual_(busySpy.reads.length + busySpy.writes + busySpy.deletes.length, 0, 'MT-03: …and does not touch the sheet at all');
          LockService = TestMockLockService_();
          pruneMovementLog_(TestMockSpreadsheet_({ 'Movement_Log': TestMockSheet_('Movement_Log', [mlHeader, prRow(12, 'L-O12'), prRow(1, 'L-R1')]) }), {});
          TestAssert_(LockService._state.tryLockCalls === 1 && LockService._state.releases === 1, 'MT-03: a normal prune takes the lock once and releases it');
          LockService = TestMockLockService_({ throwOnGet: true });
          const brokenSheet = TestMockSheet_('Movement_Log', [mlHeader, prRow(12, 'L-O12'), prRow(1, 'L-R1')]);
          pruneMovementLog_(TestMockSpreadsheet_({ 'Movement_Log': brokenSheet }), {});
          TestAssertEqual_(brokenSheet.getLastRow(), 2, 'MT-03: a lock service that errors fails OPEN - the prune still runs');
        } finally {
          LockService = realLock;
        }
        // The shrink is sized from a FRESH getLastRow(): a row appended while the prune ran is never in the deleted tail.
        const shrinkRows = [mlHeader];
        for (let i = 0; i < 10; i++) shrinkRows.push(prRow(1, 'L-S' + i));
        const shrinkSheet = TestMockSheet_('Movement_Log', shrinkRows);
        shrinkSheet._maxRows = 20000;
        shrinkMovementLogAllocationGs_(shrinkSheet, 1); // the prune thought only 1 row was left
        TestAssert_(shrinkSheet.getLastRow() === 11 && shrinkSheet.getMaxRows() >= 11 + MOVEMENT_LOG_ROW_HEADROOM_, 'MT-03: the shrink keeps every row actually present (fresh getLastRow), not just the count the prune expected');

        // ---- MT-05 (2026-10-13): the deprecated one-off does nothing when there is nothing to remove ----
        const realSsApp = SpreadsheetApp;
        try {
          drv = TestMockDriveApp_();
          DriveApp = drv;
          const recentOnly = TestMockSheet_('Movement_Log', [mlHeader, prRow(2, 'L-R2'), prRow(1, 'L-R1')]);
          const recentSpy = spySheet(recentOnly);
          const roSs = TestMockSpreadsheet_({ 'Movement_Log': recentOnly });
          SpreadsheetApp = Object.assign({}, realSsApp, { getActiveSpreadsheet: function () { return roSs; } });
          removeEarlyCorruptedMovementLogDataNow();
          TestAssertEqual_(recentSpy.writes + recentSpy.clears + recentSpy.deletes.length, 0, 'MT-05: no row before the cutoff -> nothing is cleared, rewritten or deleted');
          TestAssertEqual_(Object.keys(drv._files || {}).length + Object.keys(drv._folders || {}).length, 0, 'MT-05: …and no Drive backup is written');
          const noMl = TestMockSpreadsheet_({});
          SpreadsheetApp = Object.assign({}, realSsApp, { getActiveSpreadsheet: function () { return noMl; } });
          let noMlThrew = false;
          try { removeEarlyCorruptedMovementLogDataNow(); } catch (e) { noMlThrew = true; }
          TestAssert_(!noMlThrew, 'MT-05: a missing Movement_Log is logged, not a TypeError');
        } finally {
          SpreadsheetApp = realSsApp;
        }
      } finally {
        DriveApp = realDriveF23;
      }

      // ---- MT-04 (2026-10-13): one Movement_Log read gives the same hash map and the same baseline as the separate reads ----
      TestAssertEqual_(JSON.stringify(_latestContentHashFromRowsGs_(_readMovementLogRowsGs_(hashSs))), JSON.stringify(_latestContentHashByKeyGs_(hashSs)), 'MT-04: the hash map from the shared read equals _latestContentHashByKeyGs_');
      (function () {
        const read = readLeadsTab_(ss);
        const sla = ss.getSheetByName('SLA_History') || ensureSlaHistorySheet_(ss);
        writeSlaHistorySnapshot_(ss, read.dataRows, read.colIndex, f18Now);
        writeSlaHistorySnapshot_(ss, read.dataRows, read.colIndex, f18Now, _readMovementLogRowsGs_(ss));
        const last2 = sla.getRange(sla.getLastRow() - 1, 1, 2, SLA_HISTORY_COLUMNS_.length).getValues();
        TestAssertEqual_(JSON.stringify(last2[1]), JSON.stringify(last2[0]), 'MT-04: SLA_History gets the identical row from the shared read as from its own read');
      })();

      // ---- MT-06 (2026-10-13): an empty leads tab still records the run (0 leads) ----
      (function () {
        const emptySs = TestMockSpreadsheet_({ 'leads': TestMockSheet_('leads', [bannerRow, leadsHeader]) });
        const realSsApp = SpreadsheetApp;
        let emptySummary;
        SpreadsheetApp = Object.assign({}, realSsApp, { getActiveSpreadsheet: function () { return emptySs; } });
        try { emptySummary = snapshotOpenLeads_('empty run'); } finally { SpreadsheetApp = realSsApp; }
        const emptyRuns = emptySs.getSheetByName('Movement_Log_Runs');
        TestAssert_(!!emptyRuns && emptyRuns.getLastRow() === 2, 'MT-06: an empty leads tab still writes a Movement_Log_Runs row');
        const er = emptyRuns.getRange(2, 1, 1, 4).getValues()[0];
        TestAssertEqual_(er[1] + '|' + er[2] + '|' + er[3], 'empty run|0|0', 'MT-06: …with 0 leads seen and 0 changed');
        TestAssertEqual_(emptySummary && emptySummary.leadCountSeen, 0, 'MT-06: the summary (what snapshotPeriodic records as completed) agrees: 0 leads');
      })();

      // ---- MT-09 (2026-10-13): a phase alert that could not be sent is not marked as sent ----
      (function () {
        PropertiesService = TestMockPropertiesService_();
        const realNotify = notifyOpsAlertGs_;
        notifyOpsAlertGs_ = function () { return false; };
        let first;
        try { first = alertSnapshotPhaseFailuresGs_([{ phase: 'Test phase', message: 'boom' }], 'lbl', f18Now); } finally { notifyOpsAlertGs_ = realNotify; }
        TestAssertEqual_(first, 0, 'MT-09: a failed send reports 0 alerts sent');
        TestAssertEqual_(PropertiesService.getScriptProperties().getProperty(SNAPSHOT_PHASE_ALERT_PROPERTY_), null, 'MT-09: …and is NOT recorded as alerted for the day');
        TestAssertEqual_(alertSnapshotPhaseFailuresGs_([{ phase: 'Test phase', message: 'boom' }], 'lbl', f18Now), 1, 'MT-09: so the next run tries again and sends it');
        TestAssertEqual_(alertSnapshotPhaseFailuresGs_([{ phase: 'Test phase', message: 'boom' }], 'lbl', f18Now), 0, 'MT-09: once sent, it is not repeated that day');
        PropertiesService = TestMockPropertiesService_();
      })();

      // ---- MT-11 / MT-02 / MT-01 cohort guard (2026-10-13) ----
      (function () {
        const cNow = new Date();
        function cohortRow(daysAgo, leadId, assignedDaysAgo, stage) {
          return [TestFixture_daysAgo_(cNow, daysAgo), 'x'].concat(SNAPSHOT_COLUMNS_.map(function (c) {
            if (c === 'lead_id') return leadId;
            if (c === 'client_id') return 'C-' + leadId;
            if (c === 'region') return 'Pune';
            if (c === 'current_stage') return stage || 'Suspect';
            if (c === 'lead_assigned_at') return TestFixture_daysAgo_(cNow, assignedDaysAgo);
            return '';
          })).concat(['h']);
        }
        // Clock-relative (2026-10-16): L-NEW is assigned and first logged on the SAME IST day, 3 days back (logged at its IST noon). With fixed "3 / 3.2 days ago"
        // offsets the assignment fell on the day BEFORE the earliest in-window row between 00:00 and ~04:48 IST, so that day was (correctly) not eligible.
        const d3 = (cNow.getTime() - new Date(istDayKeyGs_(TestFixture_daysAgo_(cNow, 3)) + 'T12:00:00+05:30').getTime()) / 86400000; // 3.0 .. 3.5 days
        const cohortSs = TestMockSpreadsheet_({ 'Movement_Log': TestMockSheet_('Movement_Log', [mlHeader,
          cohortRow(20, 'L-OLD', 20.2),            // a quiet lead's newest row, kept by the prune (MT-01) though 20 days old
          cohortRow(d3, 'L-NEW', d3 + 0.2), cohortRow(d3 - 0.5, 'L-NEW', d3 + 0.2, 'Opportunity')]) });
        const hist = _readMovementLogHistoryRowsGs_(cohortSs);
        const dateKey = istDayKeyGs_(TestFixture_daysAgo_(cNow, d3 + 0.2));
        TestAssertEqual_(dateKey, istDayKeyGs_(TestFixture_daysAgo_(cNow, d3)), 'MT-01 cohort guard (set-up): L-NEW is assigned on the IST day of its first in-window row');
        TestAssertEqual_(JSON.stringify(computeDailyCohortByRegionGs_(dateKey, hist, {}, cNow, _groupHistoryByKeyGs_(hist))), JSON.stringify(computeDailyCohortByRegionGs_(dateKey, hist, {}, cNow)), 'MT-11: a prebuilt by-key grouping gives the identical cohort');
        persistDailyCohortHistoryGs_(cohortSs, [], {}, cNow);
        const dch = cohortSs.getSheetByName(DAILY_COHORT_HISTORY_SHEET_);
        const dates = dch ? dch.getRange(2, 2, dch.getLastRow() - 1, 1).getValues().map(function (r) { return r[0]; }).join(',') : '';
        TestAssertEqual_(dates, dateKey, 'MT-01 cohort guard: a row older than the retention window (kept by the prune) does not make its long-past day eligible - only the in-window day is written');
        const dateCellSs = TestMockSpreadsheet_({ 'Daily_Cohort_History': TestMockSheet_('Daily_Cohort_History', [DAILY_COHORT_HISTORY_COLUMNS_, ['2026-10-10|Pune', new Date('2026-10-10T00:00:00+05:30'), 'Pune'], ['2026-10-11|Pune', '2026-10-11', 'Pune']]) });
        TestAssertEqual_(Object.keys(_readArchivedDailyCohortDatesGs_(dateCellSs)).sort().join(','), '2026-10-10,2026-10-11', 'MT-02: a date cell Sheets turned into a Date still matches the write-once guard by its IST day');
      })();

      // ---- F23: the phase runner and the time budget ----
      let clockMs = 0;
      const mkCtx = function () { return { nowMs: function () { return clockMs; }, startedMs: 0, deadlineS: 100, skipped: [], errors: [], failed: [], timings: [] }; };
      const c1 = mkCtx();
      let ran1 = 0;
      clockMs = 100000;
      runSnapshotPhaseGs_(c1, 'at the deadline', function () { ran1++; });
      TestAssertEqual_(ran1, 1, 'F23 phase runner: a phase that starts exactly at the deadline still runs (the cut-off is "past" the deadline)');
      clockMs = 100001;
      runSnapshotPhaseGs_(c1, 'late phase', function () { ran1++; });
      TestAssertEqual_(ran1, 1, 'F23 phase runner: a phase that would start past the deadline is skipped, not run');
      TestAssertEqual_(c1.skipped.join(','), 'late phase', 'F23 phase runner: …and recorded as skipped by name');
      const c2 = mkCtx();
      clockMs = 0;
      let threwOut = false;
      try { runSnapshotPhaseGs_(c2, 'swallowed', function () { throw new Error('phase blew up'); }); } catch (e) { threwOut = true; }
      TestAssert_(!threwOut && c2.errors.length === 0, 'F23 phase runner: an ordinary phase that throws is logged and swallowed - the run continues');
      runSnapshotPhaseGs_(c2, 'kept', function () { throw new Error('prune blew up'); }, true);
      TestAssertEqual_(c2.errors.length, 1, 'F23 phase runner: a phase flagged rethrow keeps its error for the end of the run');
      TestAssertContains_(String(c2.errors[0]), 'prune blew up', 'F23 phase runner: …the original error');

      // ---- F23: a slow run still captures first, records it, skips the rest ----
      const runsBefore = ss.getSheetByName('Movement_Log_Runs').getLastRow();
      const slaBefore = ss.getSheetByName('SLA_History').getLastRow();
      leadsSheet.getRange(3, 1, 1, leadsHeader.length).setValues([leadRow({ current_stage: 'Opportunity' })]); // a real change, so the core capture appends a row
      const mlBefore = ss.getSheetByName('Movement_Log').getLastRow();
      // The clock reads 0 until the run record exists, then jumps ~83 minutes: i.e. the core capture was slow and everything after it is over budget.
      const slowSummary = capture_('slow run', { nowMs: function () { return ss.getSheetByName('Movement_Log_Runs').getLastRow() > runsBefore ? 5000000 : 0; } });
      TestAssert_(ss.getSheetByName('Movement_Log').getLastRow() > mlBefore, 'F23 slow run: the CORE capture still wrote its Movement_Log rows');
      TestAssertEqual_(ss.getSheetByName('SLA_History').getLastRow(), slaBefore, 'F23 slow run: the SLA_History write (an optional phase) was skipped');
      TestAssertEqual_(slowSummary.skipped.join(' | '), 'SLA_History write | Unmatched_Comments_Log scan | Comment_History log | Movement_Log prune | Comment_History prune | Unmatched_Comments_Log prune | Daily_Cohort_History persist', 'F23 slow run: every optional phase is skipped, in order, by name');
      TestAssertEqual_(slowSummary.totalSeconds, 5000, 'F23 slow run: the summary carries the total run time');
      const slowRunRow = ss.getSheetByName('Movement_Log_Runs').getRange(runsBefore + 1, 1, 1, MOVEMENT_LOG_RUNS_COLUMNS_.length).getValues()[0];
      TestAssertEqual_(slowRunRow[3], 1, 'F23 slow run: the Movement_Log_Runs row (written right after the core capture) records the changed lead');
      TestAssertEqual_(slowRunRow[4], 5000, 'F23 slow run: …and total_s is filled in at the end');
      TestAssertContains_(String(slowRunRow[5]), 'Movement_Log prune', 'F23 slow run: …and skipped_phases names what was skipped');
      TestAssertEqual_(String(slowRunRow[MOVEMENT_LOG_RUNS_COLUMNS_.indexOf('phase_s')]).indexOf('SLA_History write'), -1, 'F23 slow run: …and a skipped step has no timing (it did not run)');

      // ---- 2026-10-14: maintenance skipped for budget is OWED, and the next run does it FIRST ----
      // Real incident (14 Oct 06:08): every per-lead step ran 3-10x slower, the run reached the maintenance steps at 946 s and skipped all four.
      TestAssertEqual_(slowSummary.maintenanceOwed.map(function (o) { return o.phase; }).join(' | '), SNAPSHOT_MAINTENANCE_PHASES_.join(' | '), 'owed maintenance: a run that skipped the four maintenance steps reports all four as owed');
      const owedAfterSlow = readSnapshotMaintenanceOwedGs_();
      TestAssert_(Object.keys(owedAfterSlow).length === 4 && SNAPSHOT_MAINTENANCE_PHASES_.every(function (n) { return owedAfterSlow[n] && owedAfterSlow[n].runs === 1 && !isNaN(new Date(owedAfterSlow[n].since).getTime()); }), 'owed maintenance: …and persists them (one run each, with a start time) in a Script Property');
      const afterSlow = capture_('after the slow run');
      TestAssertEqual_(afterSlow.maintenanceFirst, true, 'owed maintenance: the NEXT run does the maintenance first');
      TestAssertEqual_(afterSlow.timings.map(function (x) { return x.replace(/ \d+s.*$/, ''); }).join(' | '), 'core capture (read, hash, append) | Movement_Log prune | Comment_History prune | Unmatched_Comments_Log prune | Daily_Cohort_History persist | SLA_History write | Unmatched_Comments_Log scan | Comment_History log', 'owed maintenance: …core capture, then the four maintenance steps in their usual order, then the SLA_History / comment steps');
      TestAssertEqual_(afterSlow.skipped.length, 0, 'owed maintenance: …and inside the budget nothing is skipped');
      TestAssertEqual_(afterSlow.maintenanceOwed.length, 0, 'owed maintenance: …and nothing is owed any more');
      TestAssertEqual_(PropertiesService.getScriptProperties().getProperty(SNAPSHOT_MAINTENANCE_OWED_PROPERTY_), null, 'owed maintenance: …the Script Property is deleted, not left empty');

      const slaBeforeNormal = ss.getSheetByName('SLA_History').getLastRow();
      const normalRunsBefore = ss.getSheetByName('Movement_Log_Runs').getLastRow();
      const normalSummary = capture_('normal run');
      TestAssertEqual_(normalSummary.skipped.length, 0, 'F23 normal run: nothing is skipped inside the budget');
      TestAssertEqual_(ss.getSheetByName('SLA_History').getLastRow(), slaBeforeNormal + 1, 'F23 normal run: the SLA_History row is written (it runs AFTER the capture now, with an identical result - its baseline only looks at snapshots before today)');
      const normalRunRow = ss.getSheetByName('Movement_Log_Runs').getRange(normalRunsBefore + 1, 1, 1, MOVEMENT_LOG_RUNS_COLUMNS_.length).getValues()[0];
      TestAssert_(typeof normalRunRow[4] === 'number' && normalRunRow[4] >= 0 && normalRunRow[5] === '', 'F23 normal run: total_s is a number and skipped_phases is empty');
      TestAssertEqual_(normalSummary.leadCountSeen, 4, 'F23 normal run: the summary reports the leads seen (blank lead_id excluded)');
      const phaseS = String(normalRunRow[MOVEMENT_LOG_RUNS_COLUMNS_.indexOf('phase_s')]);
      TestAssert_(/^core capture \(read, hash, append\) \d+s \[read \d+s, hash lookup \d+s, hashing \d+s, append \d+s\] \| SLA_History write \d+s \| Unmatched_Comments_Log scan \d+s \| Comment_History log \d+s \| Movement_Log prune \d+s \| Comment_History prune \d+s \| Unmatched_Comments_Log prune \d+s \| Daily_Cohort_History persist \d+s$/.test(phaseS), 'F23 normal run: Movement_Log_Runs.phase_s shows where the time went - the core capture, then each step in order (' + phaseS + ')');
      TestAssertEqual_(normalSummary.timings.length, 8, 'F23 normal run: the summary carries the same 8 timings');

      // ---- 2026-10-14: phase order and the owed-maintenance bookkeeping, driven by a fake clock and stubbed phases ----
      // Each stub records that it ran and advances the fake clock, so "the SLA step took 15 minutes" is one line.
      const realPh = { sla: writeSlaHistorySnapshot_, um: scanUnmatchedCommentsGs_, ch: logInteractionHistoryGs_, mlp: pruneMovementLog_, chp: pruneCommentHistory_, ump: pruneUnmatchedCommentsLog_, coh: persistDailyCohortHistoryGs_ };
      const realPropsPh = PropertiesService;
      let fakeMs = 0;
      let phaseOrder = [];
      let advanceMs = {};
      const stubPhases = function () {
        writeSlaHistorySnapshot_ = function () { phaseOrder.push('SLA'); fakeMs += (advanceMs.SLA || 1000); };
        scanUnmatchedCommentsGs_ = function () { phaseOrder.push('UMs'); fakeMs += (advanceMs.UMs || 1000); };
        logInteractionHistoryGs_ = function () { phaseOrder.push('CHl'); fakeMs += (advanceMs.CHl || 1000); };
        pruneMovementLog_ = function () { phaseOrder.push('MLp'); fakeMs += (advanceMs.MLp || 1000); };
        pruneCommentHistory_ = function () { phaseOrder.push('CHp'); fakeMs += (advanceMs.CHp || 1000); };
        pruneUnmatchedCommentsLog_ = function () { phaseOrder.push('UMp'); fakeMs += (advanceMs.UMp || 1000); };
        persistDailyCohortHistoryGs_ = function () { phaseOrder.push('COH'); fakeMs += (advanceMs.COH || 1000); };
      };
      const restorePhases = function () {
        writeSlaHistorySnapshot_ = realPh.sla; scanUnmatchedCommentsGs_ = realPh.um; logInteractionHistoryGs_ = realPh.ch;
        pruneMovementLog_ = realPh.mlp; pruneCommentHistory_ = realPh.chp; pruneUnmatchedCommentsLog_ = realPh.ump; persistDailyCohortHistoryGs_ = realPh.coh;
      };
      const runFake = function (label, advance) {
        phaseOrder = [];
        advanceMs = advance || {};
        fakeMs = 0;
        return capture_(label, { nowMs: function () { return fakeMs; } });
      };
      try {
        stubPhases();
        PropertiesService = TestMockPropertiesService_();
        // (A) a normal run: data first, maintenance last, nothing owed afterwards
        const phA = runFake('phase order normal');
        TestAssertEqual_(phaseOrder.join(','), 'SLA,UMs,CHl,MLp,CHp,UMp,COH', 'phase order: with nothing owed the run does the data steps first and the maintenance last (as before)');
        TestAssert_(phA.maintenanceFirst === false && phA.maintenanceOwed.length === 0 && phA.skipped.length === 0, 'phase order: …nothing owed, nothing skipped');
        TestAssertEqual_(PropertiesService.getScriptProperties().getProperty(SNAPSHOT_MAINTENANCE_OWED_PROPERTY_), null, 'phase order: …and no owed record is written');
        TestAssertEqual_(readSnapshotLeftoversGs_(), null, 'catch-up: a run that did everything schedules no catch-up');
        // (B) a slow data step (15 minutes) pushes the run past the budget: everything after it is skipped, the maintenance is owed
        const phB = runFake('phase order slow data', { SLA: 900000 });
        TestAssertEqual_(phaseOrder.join(','), 'SLA', 'phase order: a 15-minute SLA_History step leaves no budget for anything after it');
        TestAssertEqual_(phB.skipped.join(' | '), 'Unmatched_Comments_Log scan | Comment_History log | Movement_Log prune | Comment_History prune | Unmatched_Comments_Log prune | Daily_Cohort_History persist', 'phase order: …the rest is skipped by name');
        TestAssertEqual_(phB.maintenanceOwed.map(function (o) { return o.phase + ':' + o.runs; }).join(' | '), 'Movement_Log prune:1 | Comment_History prune:1 | Unmatched_Comments_Log prune:1 | Daily_Cohort_History persist:1', 'phase order: …and exactly the four maintenance steps are owed (the skipped comment steps are not: they catch up by themselves)');
        TestAssertEqual_(readSnapshotLeftoversGs_().phases.join(' | '), SNAPSHOT_CATCHUP_PHASES_.join(' | '), 'catch-up: the slow run hands every step it skipped (not the SLA_History write) to a catch-up run');
        TestAssert_(phB.timings.some(function (t) { return /^catch-up run scheduled for: /.test(t); }), 'catch-up: …and its phase timings say so');
        PropertiesService.getScriptProperties().deleteProperty(SNAPSHOT_CATCHUP_PROPERTY_);
        const sinceB = readSnapshotMaintenanceOwedGs_()['Movement_Log prune'].since;
        // (C) the next run does the maintenance FIRST; the slow data step now takes the budget hit instead
        const phC = runFake('phase order owed', { SLA: 900000 });
        TestAssertEqual_(phaseOrder.join(','), 'MLp,CHp,UMp,COH,SLA', 'owed maintenance: with the maintenance owed the next run does it BEFORE the SLA_History step, even when that step is slow');
        TestAssertEqual_(phC.skipped.join(' | '), 'Unmatched_Comments_Log scan | Comment_History log', 'owed maintenance: …and the comment steps (which catch up next run) are what is skipped this time');
        TestAssert_(phC.maintenanceFirst === true && phC.maintenanceOwed.length === 0, 'owed maintenance: …nothing is owed any more');
        TestAssertEqual_(PropertiesService.getScriptProperties().getProperty(SNAPSHOT_MAINTENANCE_OWED_PROPERTY_), null, 'owed maintenance: …and the record is deleted');
        // (D) the maintenance itself is slow while owed: what it did not reach stays owed, the run count grows, the original start time is kept
        runFake('phase order slow data again', { SLA: 900000 });
        const sinceD = readSnapshotMaintenanceOwedGs_()['Movement_Log prune'].since;
        const phD = runFake('phase order slow maintenance', { MLp: 900000 });
        TestAssertEqual_(phaseOrder.join(','), 'MLp', 'owed maintenance: a 15-minute Movement_Log prune leaves no budget for the rest');
        TestAssertEqual_(phD.maintenanceOwed.map(function (o) { return o.phase + ':' + o.runs; }).join(' | '), 'Comment_History prune:2 | Unmatched_Comments_Log prune:2 | Daily_Cohort_History persist:2', 'owed maintenance: …the steps it did not reach are owed for a SECOND run in a row; the prune that ran is not owed any more');
        TestAssertEqual_(readSnapshotMaintenanceOwedGs_()['Comment_History prune'].since, sinceD, 'owed maintenance: …and keep the time they first became owed');
        TestAssert_(!isNaN(new Date(sinceB).getTime()) && !isNaN(new Date(sinceD).getTime()), 'owed maintenance: …a real timestamp');
        // (E) a failing step is not "owed" - it is alerted on its own and retried by the normal order
        runFake('phase order owed cleared');
        PropertiesService = TestMockPropertiesService_();
        pruneCommentHistory_ = function () { phaseOrder.push('CHp'); throw new Error('prune broke (owed test)'); };
        const phE = runFake('phase order failing step');
        TestAssertEqual_(phE.failed.join(','), 'Comment_History prune', 'owed maintenance: a maintenance step that THROWS is reported as failed');
        TestAssertEqual_(phE.maintenanceOwed.length, 0, 'owed maintenance: …and is not recorded as owed (only a skip for budget is)');
        // (F) the Properties service is broken or holds rubbish: the run still works, in the normal order
        PropertiesService = TestMockPropertiesService_({ failReads: true, failWrites: true });
        pruneCommentHistory_ = function () { phaseOrder.push('CHp'); fakeMs += 1000; };
        const phF = runFake('phase order properties broken', { SLA: 900000 });
        TestAssertEqual_(phaseOrder.join(','), 'SLA', 'owed maintenance: an unreadable Properties service means "nothing owed" - the normal order, and the run does not fail');
        TestAssertEqual_(phF.maintenanceOwed.length, 4, 'owed maintenance: …the summary still reports what is owed (it just could not be saved)');
        TestAssertEqual_(JSON.stringify(readSnapshotMaintenanceOwedGs_()), '{}', 'owed maintenance: reading with a broken Properties service gives {}, not a throw');
        PropertiesService = TestMockPropertiesService_();
        PropertiesService.getScriptProperties().setProperty(SNAPSHOT_MAINTENANCE_OWED_PROPERTY_, '{not json');
        TestAssertEqual_(JSON.stringify(readSnapshotMaintenanceOwedGs_()), '{}', 'owed maintenance: malformed JSON in the property is treated as nothing owed');
        PropertiesService.getScriptProperties().setProperty(SNAPSHOT_MAINTENANCE_OWED_PROPERTY_, JSON.stringify({ phases: { 'Bogus step': { since: 'x', runs: 5 }, 'Movement_Log prune': { since: '2026-10-14T00:38:00.000Z', runs: 0 } } }));
        const mixedOwed = readSnapshotMaintenanceOwedGs_();
        TestAssert_(Object.keys(mixedOwed).join() === 'Movement_Log prune' && mixedOwed['Movement_Log prune'].runs === 1, 'owed maintenance: an unknown step name is ignored and a run count below 1 reads as 1');
        TestAssertEqual_(SNAPSHOT_MAINTENANCE_PHASES_.join(' | '), 'Movement_Log prune | Comment_History prune | Unmatched_Comments_Log prune | Daily_Cohort_History persist', 'owed maintenance: the list of maintenance steps is the one the phase table uses');
      } finally {
        restorePhases();
        PropertiesService = realPropsPh;
      }

      // ---- 2026-10-14: the content hash is unchanged by the arithmetic date formatter ----
      // _leadContentHashGs_ renders its date fields with istFormatGs_; a different string would make every lead look changed and re-append the table.
      // Compared with the pre-change service-call version on varied cells: real dates, blanks, string cells, a time-only cell dated 1899.
      let hashSeed = 7;
      const hashRnd = function () { hashSeed = (hashSeed * 1664525 + 1013904223) % 4294967296; return hashSeed / 4294967296; };
      let hashDiffs = 0;
      for (let hi = 0; hi < 300; hi++) {
        const hf = {};
        SNAPSHOT_COLUMNS_.forEach(function (k) { hf[k] = 'v' + Math.floor(hashRnd() * 1000); });
        ['lead_assigned_at', 'last_connect_time', 'opp_at'].forEach(function (k) {
          const r = hashRnd();
          hf[k] = r < 0.15 ? '' : r < 0.25 ? '2026-10-13 10:00:00' : r < 0.3 ? new Date(Date.UTC(1899, 11, 30, 3, 0, 0)) : new Date(1.7e12 + Math.floor(hashRnd() * 3e10));
        });
        const hget = function (k) { return hf[k]; };
        if (_leadContentHashGs_(hget) !== _leadContentHashViaServiceGs_(hget)) hashDiffs++;
      }
      TestAssertEqual_(hashDiffs, 0, 'content hash: identical to the service-call reference for 300 varied leads (dates, blanks, string cells, a time-only 1899 cell)');
      // 2026-11-12: the plain-JavaScript SHA-256 equals the service digest for ASCII text (empty, block boundaries, NUL separators).
      const samples = ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'x'.repeat(1000), 'Rajesh\u0000Muni\u0000Suspect'];
      const shaDiff = samples.map(function (t, k) { return _sha256HexJsGs_(t) !== _digestHexViaServiceGs_(t) ? 'sample ' + k : ''; }).filter(String);
      TestAssertEqual_(shaDiff.join('; '), '', 'JS SHA-256: identical to Utilities.computeDigest for ASCII texts');
      // Non-ASCII text always goes to the service (its encoding is not UTF-8 - live finding), so its digest never changes.
      const nonAscii = ['\u0930\u093e\u0939\u0941\u0932 - \u0915\u0949\u0932', 'emoji \uD83D\uDE00 ok', 'dash \u2014 ok'];
      TestAssert_(nonAscii.every(function (t) { return _sha256HexOfTextGs_(t) === _digestHexViaServiceGs_(t); }), 'content hash: non-ASCII text is digested by the service, exactly as before');
      // The self-check falls back to the service for the rest of the run when the two ever differ.
      const realJs = _sha256HexJsGs_;
      try {
        _snapshotHashModeGs_ = null; _snapshotHashChecksLeftGs_ = 3;
        _sha256HexJsGs_ = function () { return 'wrong'; };
        const got = ['a', 'b', 'c', 'd'].map(_sha256HexOfTextGs_);
        TestAssert_(got.every(function (h, k) { return h === _digestHexViaServiceGs_(['a', 'b', 'c', 'd'][k]); }) && _snapshotHashModeGs_ === 'service', 'JS SHA-256 self-check: a mismatch switches the run to the service; no wrong digest is returned');
      } finally {
        _sha256HexJsGs_ = realJs; _snapshotHashModeGs_ = null; _snapshotHashChecksLeftGs_ = 3;
      }

      // A prune that throws still fails the run - but only AFTER the run record is complete and the later phases have run.
      const realPrune = pruneMovementLog_;
      const pruneFailRunsBefore = ss.getSheetByName('Movement_Log_Runs').getLastRow();
      const pruneFailSlaBefore = ss.getSheetByName('SLA_History').getLastRow();
      pruneMovementLog_ = function () { throw new Error('prune broke'); };
      let pruneFailMsg = '';
      try { capture_('prune fails'); } catch (e) { pruneFailMsg = String(e); } finally { pruneMovementLog_ = realPrune; }
      TestAssertContains_(pruneFailMsg, 'prune broke', 'F23: a failing prune still makes the run FAIL (Executions shows Failed, as before) - re-thrown at the end');
      const pruneFailRow = ss.getSheetByName('Movement_Log_Runs').getRange(pruneFailRunsBefore + 1, 1, 1, MOVEMENT_LOG_RUNS_COLUMNS_.length).getValues()[0];
      TestAssert_(typeof pruneFailRow[4] === 'number', 'F23: …but only after the run record is complete (total_s filled in)');
      TestAssertEqual_(ss.getSheetByName('SLA_History').getLastRow(), pruneFailSlaBefore + 1, 'F23: …and the phases before the failing one ran');


      // ---- 2026-10-07: a phase that THROWS is reported, not just logged ----
      // Real incident: the Comment_History / Unmatched_Comments_Log prunes failed for days on a mis-counting archive check
      // ("Drive archive holds 6518 row(s) ... refusing to prune") and nobody was told - the phases were try/catch-logged only.
      PropertiesService = TestMockPropertiesService_();
      const failSs = ss;
      const realPruneCh = pruneCommentHistory_;
      const realPruneUcl = pruneUnmatchedCommentsLog_;
      const runsBeforeFail = failSs.getSheetByName('Movement_Log_Runs').getLastRow();
      const alertsBeforeFail = TestGmailLog_.sent.length;
      pruneCommentHistory_ = function () { throw new Error('Drive archive holds 6518 row(s) across 2 file(s) but 6369 were expected - refusing to prune Comment_History.'); };
      let failedRun;
      try { failedRun = capture_('phase failure run'); } finally { pruneCommentHistory_ = realPruneCh; }
      TestAssertEqual_(failedRun.failed.join(','), 'Comment_History prune', 'phase failure: the run result names the step that threw');
      TestAssertEqual_(failedRun.skipped.length, 0, 'phase failure: …and nothing was skipped');
      const failRunRow = failSs.getSheetByName('Movement_Log_Runs').getRange(runsBeforeFail + 1, 1, 1, MOVEMENT_LOG_RUNS_COLUMNS_.length).getValues()[0];
      TestAssertEqual_(failRunRow[MOVEMENT_LOG_RUNS_COLUMNS_.indexOf('failed_phases')], 'Comment_History prune', 'phase failure: Movement_Log_Runs.failed_phases names it');
      TestAssertContains_(String(failRunRow[MOVEMENT_LOG_RUNS_COLUMNS_.indexOf('phase_s')]), 'Comment_History prune FAILED after', 'phase failure: …and phase_s marks that step FAILED');
      TestAssert_(typeof failRunRow[4] === 'number', 'phase failure: …and the run record is still completed (total_s filled in) - a failing step never stops the run');
      const failAlerts = TestGmailLog_.sent.slice(alertsBeforeFail).filter(function (e) { return /Movement snapshot: .*FAILED/.test(e.subject); });
      TestAssertEqual_(failAlerts.length, 1, 'phase failure: ops get exactly one email');
      TestAssertContains_(failAlerts[0].subject, 'Comment_History prune', 'phase failure: …its subject names the step');
      TestAssertContains_(failAlerts[0].body, 'refusing to prune Comment_History', 'phase failure: …its body carries the actual error text');
      TestAssertContains_(failAlerts[0].body, 'NOT affected', 'phase failure: …and says the capture itself was not affected');
      // The same step failing again the same day is NOT re-emailed (the run is every 6 hours); a different step failing is.
      pruneCommentHistory_ = function () { throw new Error('again'); };
      try { capture_('phase failure repeat'); } finally { pruneCommentHistory_ = realPruneCh; }
      TestAssertEqual_(TestGmailLog_.sent.slice(alertsBeforeFail).filter(function (e) { return /Movement snapshot: .*FAILED/.test(e.subject); }).length, 1, 'phase failure: the same step failing again the same day is not emailed a second time');
      pruneUnmatchedCommentsLog_ = function () { throw new Error('different step broke'); };
      try { capture_('phase failure other step'); } finally { pruneUnmatchedCommentsLog_ = realPruneUcl; }
      const failAlerts2 = TestGmailLog_.sent.slice(alertsBeforeFail).filter(function (e) { return /Movement snapshot: .*FAILED/.test(e.subject); });
      TestAssertEqual_(failAlerts2.length, 2, 'phase failure: a DIFFERENT step failing the same day is emailed');
      TestAssertContains_(failAlerts2[1].subject, 'Unmatched_Comments_Log prune', 'phase failure: …naming that step');
      TestAssert_(failAlerts2[1].subject.indexOf('Comment_History') === -1, 'phase failure: …and not the one already reported');
      // Next day the same step is reported again.
      PropertiesService.getScriptProperties().setProperty(SNAPSHOT_PHASE_ALERT_PROPERTY_, JSON.stringify({ day: '2026-01-01', phases: ['Comment_History prune'] }));
      pruneCommentHistory_ = function () { throw new Error('new day'); };
      try { capture_('phase failure next day'); } finally { pruneCommentHistory_ = realPruneCh; }
      TestAssertEqual_(TestGmailLog_.sent.slice(alertsBeforeFail).filter(function (e) { return /Movement snapshot: .*FAILED/.test(e.subject); }).length, 3, 'phase failure: yesterday\'s alert does not suppress today\'s');
      // A Movement_Log prune failure is emailed AND still fails the execution.
      PropertiesService = TestMockPropertiesService_();
      const alertsBeforeMlPrune = TestGmailLog_.sent.length;
      const realPruneMl = pruneMovementLog_;
      pruneMovementLog_ = function () { throw new Error('movement prune broke'); };
      let mlPruneThrew = '';
      try { capture_('movement prune failure'); } catch (e) { mlPruneThrew = String(e.message); } finally { pruneMovementLog_ = realPruneMl; }
      TestAssertContains_(mlPruneThrew, 'movement prune broke', 'phase failure: a Movement_Log prune failure still fails the execution');
      TestAssertEqual_(TestGmailLog_.sent.slice(alertsBeforeMlPrune).filter(function (e) { return /Movement snapshot: Movement_Log prune FAILED/.test(e.subject); }).length, 1, 'phase failure: …and ops are emailed about it too (before the re-throw)');
      // An alert that cannot be sent never breaks the run; an unreadable Properties service still alerts.
      PropertiesService = TestMockPropertiesService_({ failReads: true, failWrites: true });
      pruneUnmatchedCommentsLog_ = function () { throw new Error('props broken'); };
      const alertsBeforeProps = TestGmailLog_.sent.length;
      let propsRun;
      try { propsRun = capture_('props broken'); } finally { pruneUnmatchedCommentsLog_ = realPruneUcl; }
      TestAssertEqual_(propsRun.failed.join(','), 'Unmatched_Comments_Log prune', 'phase failure: with a broken Properties service the run still completes and reports the failure');
      TestAssertEqual_(TestGmailLog_.sent.slice(alertsBeforeProps).filter(function (e) { return /Movement snapshot: .*FAILED/.test(e.subject); }).length, 1, 'phase failure: …and fails OPEN - ops are still emailed (the once-a-day record is unreadable, so it alerts)');
      PropertiesService = TestMockPropertiesService_();
      // S5 (2026-12-10): the snapshot hands its own Movement_Log read to the prune.
      let s5Handed = null;
      pruneMovementLog_ = function (s, keys, pre) { s5Handed = pre; return realPruneMl.apply(null, arguments); };
      try { capture_('S5 hand-over'); } finally { pruneMovementLog_ = realPruneMl; }
      TestAssert_(!!(s5Handed && s5Handed.rowCount >= 1 && s5Handed.cols && s5Handed.cols.snapshot_at && s5Handed.cols.lead_id && s5Handed.cols.snapshot_at.length === s5Handed.rowCount),
        'S5: snapshotOpenLeads_ hands its Movement_Log read (row count + columns) to pruneMovementLog_');

      // ---- F23: Movement_Log_Runs gains its two columns on an existing sheet ----
      const oldRunsSheet = TestMockSheet_('Movement_Log_Runs', [['run_at', 'run_label', 'lead_count_seen', 'leads_changed'], [yday, 'old run', 10, 2]]);
      const healedRuns = ensureMovementLogRunsSheet_(TestMockSpreadsheet_({ 'Movement_Log_Runs': oldRunsSheet }));
      TestAssertEqual_(healedRuns.getRange(1, 1, 1, 8).getValues()[0].join(','), 'run_at,run_label,lead_count_seen,leads_changed,total_s,skipped_phases,failed_phases,phase_s', 'F23 runs sheet: an existing 4-column sheet gets total_s, skipped_phases, failed_phases and phase_s appended');
      TestAssertEqual_(healedRuns.getRange(2, 1, 1, 4).getValues()[0][1], 'old run', 'F23 runs sheet: its existing rows are untouched');
      TestAssertEqual_(ensureMovementLogRunsSheet_(TestMockSpreadsheet_({})).getLastColumn(), 8, 'F23 runs sheet: a brand-new sheet is created with all 8 columns');

      // ---- F23: snapshotPeriodic leaves a run record for the watchdog ----
      PropertiesService = TestMockPropertiesService_();
      let sawRunningRecord = null;
      const realSnapshotOpenLeads = snapshotOpenLeads_;
      snapshotOpenLeads_ = function () { sawRunningRecord = readEmailJobRunGs_('snapshotPeriodic'); return { leadCountSeen: 3, leadsChanged: 1, totalSeconds: 42, skipped: ['Movement_Log prune'] }; };
      try { snapshotPeriodic(); } finally { snapshotOpenLeads_ = realSnapshotOpenLeads; }
      TestAssertEqual_(sawRunningRecord && sawRunningRecord.status, 'running', 'F23 run record: while snapshotPeriodic runs, its record says running');
      const doneSnap = readEmailJobRunGs_('snapshotPeriodic');
      TestAssert_(doneSnap.status === 'completed' && doneSnap.totalSeconds === 42 && doneSnap.skipped.join() === 'Movement_Log prune' && !!doneSnap.finishedAt, 'F23 run record: afterwards it says completed, with the run time and the skipped phases');
      snapshotOpenLeads_ = function () { throw new Error('sheet exploded'); };
      let periodicThrew = false;
      try { snapshotPeriodic(); } catch (e) { periodicThrew = /sheet exploded/.test(e.message); } finally { snapshotOpenLeads_ = realSnapshotOpenLeads; }
      TestAssert_(periodicThrew, 'F23 run record: a failing snapshot is re-thrown unchanged');
      const failedSnap = readEmailJobRunGs_('snapshotPeriodic');
      TestAssert_(failedSnap.status === 'failed' && /sheet exploded/.test(failedSnap.error), 'F23 run record: …and recorded as failed with its error');
      PropertiesService = TestMockPropertiesService_();
      snapshotNow();
      TestAssertEqual_(readEmailJobRunGs_('snapshotPeriodic'), null, 'F23 run record: a manual snapshotNow leaves NO record (only the scheduled run is watched)');
      PropertiesService = TestMockPropertiesService_({ failWrites: true });
      let periodicBroken = false;
      try { snapshotPeriodic(); } catch (e) { periodicBroken = true; }
      TestAssert_(!periodicBroken, 'F23 run record: a broken Properties service never stops the snapshot');
      PropertiesService = TestMockPropertiesService_();
    })();
  } finally {
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runMovementTrackerTestsNow() { runMovementTrackerTests_(); }
