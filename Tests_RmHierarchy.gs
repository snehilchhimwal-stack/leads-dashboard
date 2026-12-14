/**
 * Tests: RmHierarchy.gs — manager-chain resolution and bucketing. Run
 * runRmHierarchyTestsNow() from the function dropdown, or via
 * runAllTests() (Tests_RunAll.gs).
 */
function runRmHierarchyTests_() {
  const ss = TestMockSpreadsheet_({
    'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
    'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
  });
  TestEnv_setUp_('Tests_RmHierarchy', ss);
  try {
    // ---- stripRoleSuffix_ / normPersonName_ ----
    TestAssertEqual_(stripRoleSuffix_('Rahan Khan S 1'), 'Rahan Khan', 'stripRoleSuffix_: strips a trailing "S <digit>" position suffix');
    TestAssertEqual_(stripRoleSuffix_('Prajwal Shetty S 1 Account'), 'Prajwal Shetty', 'stripRoleSuffix_: strips the suffix even with extra trailing text');
    TestAssertEqual_(stripRoleSuffix_('Test RM One'), 'Test RM One', 'stripRoleSuffix_: a plain name with no suffix passes through unchanged');
    TestAssertEqual_(normPersonName_('  Test   RM  One.  '), 'test rm one', 'normPersonName_: trims, lowercases, collapses whitespace, drops a trailing period');

    // ---- isTopOfOrgRole_ ----
    TestAssert_(isTopOfOrgRole_('Cluster Head') === true, 'isTopOfOrgRole_: recognizes Cluster Head');
    TestAssert_(isTopOfOrgRole_('City Lead') === true, 'isTopOfOrgRole_: recognizes City Lead');
    TestAssert_(isTopOfOrgRole_('Commercial Head') === true, 'isTopOfOrgRole_: recognizes Commercial Head');
    TestAssert_(isTopOfOrgRole_('TM') === false, 'isTopOfOrgRole_: TM is not top-of-org');
    // 2026-10-21: a top-of-org alias row with no Manager_Directory row of its own resolves through the row's own email.
    {
      const hd = { emailByManagerNameLower: {}, byRmNameLower: { 'test alias admin': { role: 'Cluster Head', tl: '', tm: '', rh: '', ch: '', excluded: false, email: 'alias@test.invalid' }, 'test no email': { role: 'Cluster Head', tl: '', tm: '', rh: '', ch: '', excluded: false, email: '' } } };
      const res = resolveRecipientBucketsForRms_(null, ['Test Alias Admin', 'Test No Email'], hd);
      TestAssertEqual_(res.chLevelRms.map(function (c) { return c.rmName + ':' + c.chEmail; }).join(',') + '|' + res.unresolved.map(function (u) { return u.rmName; }).join(','), 'Test Alias Admin:alias@test.invalid|Test No Email', 'alias self-holder: the row email routes it to the CH-level report; no email anywhere stays unresolved');
    }
    // 2026-12-07: SAME_PERSON_AS_ - "Snehil chhimwal 1" (CRM holding account) joins Snehil Chhimwal's own CH-level email.
    {
      const sr = { role: 'City Lead', tl: '', tm: '', rh: '', ch: '', excluded: false, email: '' };
      const hd = { emailByManagerNameLower: { 'snehil chhimwal': 'snehil@test.invalid' }, byRmNameLower: { 'snehil chhimwal': sr, 'snehil chhimwal 1': Object.assign({}, sr) } };
      const res = resolveRecipientBucketsForRms_(null, ['Snehil Chhimwal', 'Snehil chhimwal 1'], hd);
      TestAssertEqual_(res.chLevelRms.map(function (c) { return c.rmName + '>' + c.chName + ':' + c.chEmail; }).join(',') + '|' + res.unresolved.length, 'Snehil Chhimwal>Snehil Chhimwal:snehil@test.invalid,Snehil chhimwal 1>Snehil Chhimwal:snehil@test.invalid|0', 'SAME_PERSON_AS_: the alias resolves under the person own name and email');
      TestAssertEqual_(Object.keys(groupChLevelRmsByCh_(res.chLevelRms)), ['Snehil Chhimwal'], 'SAME_PERSON_AS_: both names land in ONE CH-level email');
      TestAssert_(RM_HIERARCHY_RAW_.some(function (r) { return r[2] === 'Snehil chhimwal 1' && r[1] === 'City Lead' && !r[3] && !r[4] && !r[5] && !r[6]; }), 'RM_HIERARCHY_RAW_: "Snehil chhimwal 1" alias row is a blank-chain City Lead');
    }
    // 2026-12-14: "Sourabh Sareen Pnl" (CRM P&L account) joins Sourabh Sareen's own CH-level email, not the Unmatched backstop.
    {
      const sr = { role: 'City Lead', tl: '', tm: '', rh: '', ch: '', excluded: false, email: '' };
      const hd = { emailByManagerNameLower: { 'sourabh sareen': 'ss@test.invalid' }, byRmNameLower: { 'sourabh sareen': sr, 'sourabh sareen pnl': Object.assign({}, sr) } };
      const res = resolveRecipientBucketsForRms_(null, ['Sourabh Sareen Pnl'], hd);
      TestAssertEqual_(res.chLevelRms.map(function (c) { return c.rmName + '>' + c.chName + ':' + c.chEmail; }).join(',') + '|' + res.unresolved.length, 'Sourabh Sareen Pnl>Sourabh Sareen:ss@test.invalid|0', 'SAME_PERSON_AS_: "Sourabh Sareen Pnl" resolves to Sourabh Sareen own email, not unresolved');
      TestAssert_(RM_HIERARCHY_RAW_.some(function (r) { return r[2] === 'Sourabh Sareen Pnl' && r[1] === 'City Lead' && !r[3] && !r[4] && !r[5] && !r[6]; }), 'RM_HIERARCHY_RAW_: "Sourabh Sareen Pnl" alias row is a blank-chain City Lead');
    }
    TestAssert_(RM_HIERARCHY_RAW_.some(function (r) { return r[2] === 'Shivani Pathak Nri' && r[3] === 'Rajesh Muni' && r[5] === 'Snehil Chhimwal'; }), 'RM_HIERARCHY_RAW_: "Shivani Pathak Nri" alias row carries Shivani Pathak chain (2026-12-07)');
    TestAssert_(isTopOfOrgRole_('') === false, 'isTopOfOrgRole_: blank role is not top-of-org');

    // ---- lookupRmChain_: exact + role-suffix-stripped fallback ----
    const hierarchyData = loadRmHierarchyAndEmails_(ss);
    let chain = lookupRmChain_(hierarchyData.byRmNameLower, 'Test RM One');
    TestAssert_(!!chain && chain.tl === 'Test A1 One', 'lookupRmChain_: exact name match resolves the right row');
    chain = lookupRmChain_(hierarchyData.byRmNameLower, 'Test RM One S 1 Account');
    TestAssert_(!!chain && chain.tl === 'Test A1 One', 'lookupRmChain_: falls back to a role-suffix-stripped match when the exact name fails');
    chain = lookupRmChain_(hierarchyData.byRmNameLower, 'Nobody At All');
    TestAssertEqual_(chain, undefined, 'lookupRmChain_: returns undefined for a name with no match at all, even after stripping');
    chain = lookupRmChain_(hierarchyData.byRmNameLower, 'Test RM One .');
    TestAssert_(!!chain && chain.tl === 'Test A1 One', 'lookupRmChain_: a trailing " ." (leads-sheet "Jugnu .") still resolves the plain row');
    chain = lookupRmChain_(hierarchyData.byRmNameLower, 'Test  RM   One');
    TestAssert_(!!chain && chain.tl === 'Test A1 One', 'lookupRmChain_: extra inner spaces still resolve the row');
    chain = lookupRmChain_({ 'jugnu': { tl: 'X' } }, 'Jugnu .');
    TestAssert_(!!chain && chain.tl === 'X', 'lookupRmChain_: "Jugnu ." finds the "jugnu" key');
    chain = lookupRmChain_({ 'test  spaced   row': { tl: 'Y' } }, 'Test Spaced Row');
    TestAssert_(!!chain && chain.tl === 'Y', 'lookupRmChain_: a row stored with extra spaces is found by the plain name');
    TestAssertEqual_(lookupRmChain_({ 'jugnu': { tl: 'X' } }, ''), undefined, 'lookupRmChain_: a blank name finds nothing');

    // ---- 2026-12-11 (backstop plan, part 3): ONE name rule for the chain AND the email lookup ----
    {
      const dir = { 'mainuddin t': 'a@x', 'jugnu': 'b@x', 'test  spaced   row': 'c@x' };
      TestAssertEqual_(managerEmailByNameGs_(dir, 'Mainuddin T'), 'a@x', 'managerEmailByNameGs_: plain name');
      TestAssertEqual_(managerEmailByNameGs_(dir, 'Mainuddin T.'), 'a@x', 'managerEmailByNameGs_: trailing dot');
      TestAssertEqual_(managerEmailByNameGs_(dir, '  mainuddin   t  '), 'a@x', 'managerEmailByNameGs_: case and spaces');
      TestAssertEqual_(managerEmailByNameGs_(dir, 'Test Spaced Row'), 'c@x', 'managerEmailByNameGs_: a key stored with extra spaces');
      TestAssertEqual_(managerEmailByNameGs_(dir, 'Nobody'), '', 'managerEmailByNameGs_: no match is blank');
      TestAssertEqual_(managerEmailByNameGs_(null, 'Nobody'), '', 'managerEmailByNameGs_: no table is blank, no throw');
      // Every spelling variant must get the SAME answer from both lookups - a variant one path accepts and the other rejects is
      // exactly the "Jugnu ." bug (the email lookup matched, the chain lookup did not, the lead went to the backstop).
      const rows = {}; Object.keys(dir).forEach(function (k) { rows[k] = { tl: 'T-' + k }; });
      ['Jugnu', 'Jugnu .', 'JUGNU.', ' jugnu  ', 'Mainuddin T', 'Mainuddin  T .', 'Test Spaced Row', 'test  spaced   row', 'Nobody', 'Jugnu X']
        .forEach(function (v) {
          TestAssertEqual_(!!lookupRmChain_(rows, v), !!managerEmailByNameGs_(dir, v), 'one name rule: "' + v + '" gets the same answer from the chain and the email lookup');
        });
    }

    // ---- resolveRecipientBucketsForRms_: every branch ----
    let resolved = resolveRecipientBucketsForRms_(ss, ['Test RM One', 'Test RM Two']);
    TestAssertEqual_(resolved.buckets.length, 1, 'resolveRecipientBucketsForRms_: two RMs under the same A1 collapse into one bucket');
    TestAssertEqual_(resolved.buckets[0].rmNames.length, 2, 'resolveRecipientBucketsForRms_: that one bucket lists both RM names');
    TestAssertEqual_(resolved.buckets[0].primaryEmail, TEST_EMAIL_PRIMARY_, 'resolveRecipientBucketsForRms_: bucket primary email is the A1\'s email');

    resolved = resolveRecipientBucketsForRms_(ss, ['Test RM Three']);
    TestAssertEqual_(resolved.buckets.length, 1, 'resolveRecipientBucketsForRms_: an RM with no A1 (only a TM) still resolves to one bucket');
    TestAssertEqual_(resolved.buckets[0].primaryName, 'Test TM One', 'resolveRecipientBucketsForRms_: TM becomes primary when there is no A1 above this RM');
    TestAssertEqual_(resolved.buckets[0].primaryRole, 'TM', 'resolveRecipientBucketsForRms_: primaryRole correctly reports TM, not A1');

    // ---- TM_STILL_CC_: the actual Cc-injection mechanism itself, never
    // directly exercised before this (Ayaz Bagwan/Rahul Poudel only ever
    // proved it worked in real production data, not under test) -- a
    // self-contained mock hierarchy (own A1, whose own row's tm names a
    // TM), temporarily adding that TM to TM_STILL_CC_ (a plain mutable
    // array, so push/splice works fine on a `const` binding) so the test
    // never depends on a real employee name. try/finally guarantees the
    // splice-out runs even if an assertion throws, so this can never leak
    // into a later test. ----
    const tmCcSs = TestMockSpreadsheet_({
      'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', [
        ['team', 'role', 'name', 'tl', 'tm', 'rh', 'ch', 'excluded', 'note', 'email'],
        ['Test Region', 'S1', 'Test RM TmCc', 'Test A1 TmCc', '', '', 'Test CH Self', false, '', ''],
        ['Test Region', 'A1', 'Test A1 TmCc', '', 'Test TM CcCase', '', 'Test CH Self', false, '', ''],
        ['Test Region', 'TM', 'Test TM CcCase', '', '', '', 'Test CH Self', false, '', ''],
        ['Test Region', 'Cluster Head', 'Test CH Self', '', '', '', '', false, '', TEST_EMAIL_CH_],
      ]),
      'Manager_Directory': TestMockSheet_('Manager_Directory', [
        ['manager_name', 'roles', 'regions', 'email', 'people_reporting_up_to_them', 'email_source'],
        ['Test A1 TmCc', 'TL', 'Test Region', TEST_EMAIL_PRIMARY_, 1, 'manual'],
        ['Test TM CcCase', 'TM', 'Test Region', TEST_EMAIL_SECONDARY_, 1, 'manual'],
        ['Test CH Self', 'CH', 'Test Region', TEST_EMAIL_CH_, 1, 'manual'],
      ]),
    });
    let beforeTmCc = resolveRecipientBucketsForRms_(tmCcSs, ['Test RM TmCc']);
    TestAssert_(beforeTmCc.buckets[0].cc.indexOf(TEST_EMAIL_SECONDARY_) === -1, 'TM_STILL_CC_: before the TM is in the allowlist, their email is NOT in Cc (baseline)');
    TM_STILL_CC_.push('test tm cccase');
    try {
      const afterTmCc = resolveRecipientBucketsForRms_(tmCcSs, ['Test RM TmCc']);
      TestAssertEqual_(afterTmCc.buckets[0].primaryName, 'Test A1 TmCc', 'TM_STILL_CC_: the A1 is still the "To" -- this never changes who the primary is, only Cc');
      TestAssert_(afterTmCc.buckets[0].cc.indexOf(TEST_EMAIL_SECONDARY_) !== -1, 'TM_STILL_CC_: once the TM is in the allowlist, their email IS added to Cc alongside their real A1/TL');
    } finally {
      TM_STILL_CC_.splice(TM_STILL_CC_.indexOf('test tm cccase'), 1);
    }
    TestAssert_(TM_STILL_CC_.indexOf('test tm cccase') === -1, 'TM_STILL_CC_: test entry cleaned up, never leaks into a later test');

    // ---- RESTRICTED_CC_PRIMARY_NAMES_: Rajesh Muni/Manisha rathod's
    // hard-override cc (confirmed by the user directly, 2026-10-01) --
    // same self-contained-mock + temporary-push/splice pattern as
    // TM_STILL_CC_ above, so the test doesn't depend on the real
    // 'rajesh muni'/'manisha rathod' strings staying in the production
    // list. Unlike TM_STILL_CC_ (which only ADDS to cc), this is a HARD
    // REPLACEMENT -- a real rh that would normally cc fine (Test RH
    // RestrictedCc) must disappear once restricted, leaving ONLY Snehil
    // Chhimwal's email (looked up by that literal name, same as the
    // production override) -- 'Snehil Chhimwal' is referenced directly
    // here, not anonymized, because the production code itself hardcodes
    // that exact lookup key (same category as the real
    // Ashish Kukreja/Saurabh Mishra names LEADERSHIP_NAME_TO_EMAIL_
    // hardcodes elsewhere in this file).
    const restrictedCcSs = TestMockSpreadsheet_({
      'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', [
        ['team', 'role', 'name', 'tl', 'tm', 'rh', 'ch', 'excluded', 'note', 'email'],
        ['Test Region', 'S1', 'Test RM RestrictedCc', 'Test A1 RestrictedCc', '', '', '', false, '', ''],
        ['Test Region', 'A1', 'Test A1 RestrictedCc', '', '', 'Test RH RestrictedCc', '', false, '', ''],
      ]),
      'Manager_Directory': TestMockSheet_('Manager_Directory', [
        ['manager_name', 'roles', 'regions', 'email', 'people_reporting_up_to_them', 'email_source'],
        ['Test A1 RestrictedCc', 'TL', 'Test Region', TEST_EMAIL_PRIMARY_, 1, 'manual'],
        ['Test RH RestrictedCc', 'RH', 'Test Region', TEST_EMAIL_SECONDARY_, 1, 'manual'],
        ['Snehil Chhimwal', 'RH', 'Test Region', TEST_EMAIL_CH_, 1, 'manual'],
      ]),
    });
    const beforeRestrictedCc = resolveRecipientBucketsForRms_(restrictedCcSs, ['Test RM RestrictedCc']);
    TestAssert_(beforeRestrictedCc.buckets[0].cc.indexOf(TEST_EMAIL_SECONDARY_) !== -1, 'RESTRICTED_CC_PRIMARY_NAMES_: before the primary is in the allowlist, the normal rh cc is present (baseline)');
    RESTRICTED_CC_PRIMARY_NAMES_.push('test a1 restrictedcc');
    try {
      const afterRestrictedCc = resolveRecipientBucketsForRms_(restrictedCcSs, ['Test RM RestrictedCc']);
      TestAssertEqual_(afterRestrictedCc.buckets[0].primaryName, 'Test A1 RestrictedCc', 'RESTRICTED_CC_PRIMARY_NAMES_: the primary (To) is unaffected -- only cc changes');
      TestAssertEqual_(afterRestrictedCc.buckets[0].cc.length, 1, 'RESTRICTED_CC_PRIMARY_NAMES_: once restricted, cc has exactly one entry');
      TestAssertEqual_(afterRestrictedCc.buckets[0].cc[0], TEST_EMAIL_CH_, 'RESTRICTED_CC_PRIMARY_NAMES_: that one entry is Snehil Chhimwal\'s email specifically -- the chain\'s own real rh (Test RH RestrictedCc) is dropped, not kept alongside it');
    } finally {
      RESTRICTED_CC_PRIMARY_NAMES_.splice(RESTRICTED_CC_PRIMARY_NAMES_.indexOf('test a1 restrictedcc'), 1);
    }
    TestAssert_(RESTRICTED_CC_PRIMARY_NAMES_.indexOf('test a1 restrictedcc') === -1, 'RESTRICTED_CC_PRIMARY_NAMES_: test entry cleaned up, never leaks into a later test');

    // ---- EXTRA_CC_FOR_RM_: a per-RM extra cc that survives the
    // restricted-cc hard override (2026-10-13, Aarya Sadanam -> Manisha
    // rathod with Neha Mishra kept in cc). Same mock and push/splice pattern.
    RESTRICTED_CC_PRIMARY_NAMES_.push('test a1 restrictedcc');
    EXTRA_CC_FOR_RM_['test rm restrictedcc'] = ['Test RH RestrictedCc'];
    try {
      const withExtraCc = resolveRecipientBucketsForRms_(restrictedCcSs, ['Test RM RestrictedCc']);
      TestAssertEqual_(withExtraCc.buckets[0].primaryName, 'Test A1 RestrictedCc', 'EXTRA_CC_FOR_RM_: the primary (To) is unaffected');
      TestAssertEqual_(withExtraCc.buckets[0].cc.length, 2, 'EXTRA_CC_FOR_RM_: cc is Snehil Chhimwal plus the one extra name');
      TestAssert_(withExtraCc.buckets[0].cc.indexOf(TEST_EMAIL_CH_) !== -1 && withExtraCc.buckets[0].cc.indexOf(TEST_EMAIL_SECONDARY_) !== -1, 'EXTRA_CC_FOR_RM_: the extra cc is added after the restricted override, not wiped by it');
    } finally {
      RESTRICTED_CC_PRIMARY_NAMES_.splice(RESTRICTED_CC_PRIMARY_NAMES_.indexOf('test a1 restrictedcc'), 1);
      delete EXTRA_CC_FOR_RM_['test rm restrictedcc'];
    }
    TestAssert_(!EXTRA_CC_FOR_RM_['test rm restrictedcc'], 'EXTRA_CC_FOR_RM_: test entry cleaned up');
    TestAssert_(Array.isArray(EXTRA_CC_FOR_RM_['aarya sadanam']) && EXTRA_CC_FOR_RM_['aarya sadanam'][0] === 'Neha Mishra', 'EXTRA_CC_FOR_RM_: production entry keeps Neha Mishra in cc for Aarya Sadanam');

    // ---- LOAN_TEAM_CH_NAME_: loan-team RMs bypass their tl/tm/rh straight
    // to their ch, with no cc at all (confirmed by the user directly,
    // 2026-10-03) -- a self-contained mock with a 3-tier chain (RM ->
    // "A1" -> "CH", mirroring the real Zahid Shaikh -> Mayur Panjari
    // shape), `let`-reassigned (not push/splice -- this constant is a
    // single string, not a list) so the test doesn't depend on the real
    // 'mayur panjari' string.
    const loanTeamSs = TestMockSpreadsheet_({
      'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', [
        ['team', 'role', 'name', 'tl', 'tm', 'rh', 'ch', 'excluded', 'note', 'email'],
        ['Test Region', 'Executive', 'Test Exec LoanTeam', 'Test A1 LoanTeam', '', '', 'Test CH LoanTeam', false, '', ''],
        ['Test Region', 'A1', 'Test A1 LoanTeam', '', '', '', 'Test CH LoanTeam', false, '', ''],
        ['Test Region', 'BDM', 'Test Bdm LoanTeam', '', '', '', 'Test CH LoanTeam', false, '', ''],
      ]),
      'Manager_Directory': TestMockSheet_('Manager_Directory', [
        ['manager_name', 'roles', 'regions', 'email', 'people_reporting_up_to_them', 'email_source'],
        ['Test A1 LoanTeam', 'TL', 'Test Region', TEST_EMAIL_PRIMARY_, 1, 'manual'],
        ['Test CH LoanTeam', 'CH', 'Test Region', TEST_EMAIL_CH_, 2, 'manual'],
      ]),
    });
    const beforeLoanTeam = resolveRecipientBucketsForRms_(loanTeamSs, ['Test Exec LoanTeam']);
    TestAssertEqual_(beforeLoanTeam.buckets[0].primaryName, 'Test A1 LoanTeam', 'LOAN_TEAM_CH_NAME_: before the override, an Executive\'s own tl (its A1) is still the normal primary (baseline)');
    const savedLoanTeamChName = LOAN_TEAM_CH_NAME_;
    LOAN_TEAM_CH_NAME_ = 'test ch loanteam';
    try {
      const execResolved = resolveRecipientBucketsForRms_(loanTeamSs, ['Test Exec LoanTeam']);
      TestAssertEqual_(execResolved.buckets[0].primaryName, 'Test CH LoanTeam', 'LOAN_TEAM_CH_NAME_: once active, an Executive\'s tl (its A1) is bypassed -- primary goes straight to ch');
      TestAssertEqual_(execResolved.buckets[0].cc.length, 0, 'LOAN_TEAM_CH_NAME_: no cc at all, not even ALWAYS_CC_EMAILS_');

      const bdmResolved = resolveRecipientBucketsForRms_(loanTeamSs, ['Test Bdm LoanTeam']);
      TestAssertEqual_(bdmResolved.buckets[0].primaryName, 'Test CH LoanTeam', 'LOAN_TEAM_CH_NAME_: a blank-tl BDM (already resolving to ch via the normal cascade) is unaffected -- still ch as primary');
      TestAssertEqual_(bdmResolved.buckets[0].cc.length, 0, 'LOAN_TEAM_CH_NAME_: the already-ch-primary BDM case also gets the no-cc treatment, not just the bypassed-tl case');

      TestAssertEqual_(execResolved.buckets.length, 1, 'LOAN_TEAM_CH_NAME_: the Executive and BDM resolve into the SAME bucket (both primary = Test CH LoanTeam), confirmed separately -- each call above returns exactly one bucket');
    } finally {
      LOAN_TEAM_CH_NAME_ = savedLoanTeamChName;
    }
    TestAssertEqual_(LOAN_TEAM_CH_NAME_, savedLoanTeamChName, 'LOAN_TEAM_CH_NAME_: restored to its real value, never leaks into a later test');

    resolved = resolveRecipientBucketsForRms_(ss, ['Test RM Excl']);
    TestAssertEqual_(resolved.buckets.length, 0, 'resolveRecipientBucketsForRms_: an Excluded RM produces no bucket');
    TestAssertEqual_(resolved.unresolved.length, 1, 'resolveRecipientBucketsForRms_: an Excluded RM is reported unresolved');
    TestAssertContains_(resolved.unresolved[0].reason, 'Excluded', 'resolveRecipientBucketsForRms_: unresolved reason names the exclusion');

    resolved = resolveRecipientBucketsForRms_(ss, ['Test RM Orphan']);
    TestAssertEqual_(resolved.buckets.length, 0, 'resolveRecipientBucketsForRms_: an RM with no TL/TM/RH/CH at all produces no bucket');
    TestAssertContains_(resolved.unresolved[0].reason, 'no TL/TM/RH/CH', 'resolveRecipientBucketsForRms_: unresolved reason correctly names the gap');

    resolved = resolveRecipientBucketsForRms_(ss, ['Test RM NoMail']);
    TestAssertEqual_(resolved.buckets.length, 0, 'resolveRecipientBucketsForRms_: a resolvable chain whose manager has no email produces no bucket');
    TestAssertContains_(resolved.unresolved[0].reason, 'no email', 'resolveRecipientBucketsForRms_: unresolved reason correctly names the missing email');

    resolved = resolveRecipientBucketsForRms_(ss, ['Unknown Name Entirely']);
    TestAssertContains_(resolved.unresolved[0].reason, 'Not found', 'resolveRecipientBucketsForRms_: a name with no RM_Hierarchy row at all is reported not-found');

    // CH personally holding a lead (their own chain is fully blank, and
    // their own role IS a top-of-org label) -> chLevelRms, never a normal bucket.
    resolved = resolveRecipientBucketsForRms_(ss, ['Test CH Self']);
    TestAssertEqual_(resolved.buckets.length, 0, 'resolveRecipientBucketsForRms_: a self-holding CH produces no normal bucket');
    TestAssertEqual_(resolved.chLevelRms.length, 1, 'resolveRecipientBucketsForRms_: a self-holding CH is reported via chLevelRms instead');
    TestAssertEqual_(resolved.chLevelRms[0].chEmail, TEST_EMAIL_CH_, 'resolveRecipientBucketsForRms_: self-holding CH resolves to their own email');
    TestAssertEqual_(resolved.chLevelRms[0].chRole, 'Cluster Head', 'resolveRecipientBucketsForRms_: chRole reports the REAL recorded role, not a generic label');

    // Recognized senior leadership with NO RM_Hierarchy row at all,
    // personally holding a lead -> chLevelRms via LEADERSHIP_NAME_TO_EMAIL_
    // (overridden to a synthetic "Test Ceo Self" entry for this test —
    // see TestEnv_setUp_'s own comment).
    resolved = resolveRecipientBucketsForRms_(ss, ['Test Ceo Self']);
    TestAssertEqual_(resolved.chLevelRms.length, 1, 'resolveRecipientBucketsForRms_: recognized leadership with no hierarchy row at all is still reported via chLevelRms');
    TestAssertEqual_(resolved.chLevelRms[0].chEmail, TEST_EMAIL_CH_, 'resolveRecipientBucketsForRms_: leadership self-holding resolves via LEADERSHIP_NAME_TO_EMAIL_');
    TestAssertEqual_(resolved.chLevelRms[0].chRole, 'Leadership', 'resolveRecipientBucketsForRms_: leadership self-holding gets the "Leadership" fallback label (no real role on file)');

    // A region with a genuine mix of every case at once — proves they
    // don't interfere with each other in one call.
    resolved = resolveRecipientBucketsForRms_(ss, ['Test RM One', 'Test RM Three', 'Test RM Orphan', 'Test CH Self']);
    TestAssertEqual_(resolved.buckets.length, 2, 'resolveRecipientBucketsForRms_: a mixed RM list produces the right number of normal buckets (A1 + TM)');
    TestAssertEqual_(resolved.unresolved.length, 1, 'resolveRecipientBucketsForRms_: ...plus the right number of unresolved entries');
    TestAssertEqual_(resolved.chLevelRms.length, 1, 'resolveRecipientBucketsForRms_: ...plus the right number of chLevelRms entries, all in one pass');

    // ---- resolveRecipientBucketsForRms_(ss, rmNames, hierarchyData) —
    // perf pass (2026-08-28): passing an already-loaded hierarchyData
    // must produce output IDENTICAL to the normal path (which loads it
    // internally via loadRmHierarchyAndEmails_), for every branch at
    // once — this is the real equivalence the "load once per run,
    // thread it through" optimization depends on. ----
    const mixedRmNames = ['Test RM One', 'Test RM Three', 'Test RM Orphan', 'Test CH Self', 'Test Ceo Self'];
    const withoutPreload = resolveRecipientBucketsForRms_(ss, mixedRmNames);
    const withPreload = resolveRecipientBucketsForRms_(ss, mixedRmNames, hierarchyData);
    TestAssertEqual_(JSON.stringify(withPreload), JSON.stringify(withoutPreload), 'resolveRecipientBucketsForRms_: passing a pre-loaded hierarchyData produces output byte-identical to the normal (internally-loading) path, across every branch (normal buckets, unresolved, chLevelRms self-holding, and leadership self-holding) at once');

    // ---- ensureRmHierarchySheet_ / ensureManagerDirectorySheet_: fresh creation ----
    const freshSs = TestMockSpreadsheet_({});
    const freshSheet = ensureRmHierarchySheet_(freshSs);
    TestAssert_(freshSheet.getLastRow() > 1, 'ensureRmHierarchySheet_: a fresh spreadsheet gets RM_Hierarchy populated from the real RM_HIERARCHY_RAW_ table');
    const freshDir = ensureManagerDirectorySheet_(freshSs);
    TestAssert_(freshDir.getLastRow() > 1, 'ensureManagerDirectorySheet_: a fresh spreadsheet gets Manager_Directory populated too');

    // Spot-check the REAL production RM_HIERARCHY_RAW_ table (not the
    // synthetic fixture) for one well-known, stable entry — catches a
    // genuine accidental edit to real hierarchy data, not just logic bugs.
    const realResolved = resolveRmHierarchy_();
    const sourabh = realResolved.find(function (p) { return p.name === 'Sourabh Sareen'; });
    TestAssert_(!!sourabh, 'resolveRmHierarchy_: real production data still has a "Sourabh Sareen" row');
    TestAssertEqual_(sourabh && sourabh.role, 'City Lead', 'resolveRmHierarchy_: Sourabh Sareen\'s real recorded role is still "City Lead"');

    // Prathamesh A Pande left the company 2026-08-31 -- his own row is
    // gone, and his 4 former reports now fall through directly to their
    // own senior (TM Rahul Poudel), not left dangling on a departed A1.
    TestAssert_(!realResolved.some(function (p) { return p.name === 'Prathamesh A Pande'; }), 'resolveRmHierarchy_: real production data no longer has a "Prathamesh A Pande" row (departed 2026-08-31)');
    const akshayMore = realResolved.find(function (p) { return p.name === 'Akshay More'; });
    TestAssert_(!!akshayMore, 'resolveRmHierarchy_: Akshay More (a former Prathamesh A Pande report) still has a row');
    TestAssertEqual_(akshayMore && akshayMore.tl, '', 'resolveRmHierarchy_: Akshay More\'s tl no longer names the departed Prathamesh A Pande');
    TestAssertEqual_(akshayMore && akshayMore.tm, 'Rahul Poudel', 'resolveRmHierarchy_: Akshay More\'s primary correctly falls through to his own senior, TM Rahul Poudel');

    // "Kavya Gowda" -- confirmed by the user directly as the same person
    // as the existing "Kavya B R" row; must resolve to that EXACT chain.
    const kavyaBR = realResolved.find(function (p) { return p.name === 'Kavya B R'; });
    const kavyaGowda = realResolved.find(function (p) { return p.name === 'Kavya Gowda'; });
    // 2026-12-05: Kavya B R / Kavya Gowda left (user-confirmed, not in HR Live) - both alias rows are gone together.
    TestAssert_(!kavyaBR && !kavyaGowda, 'resolveRmHierarchy_: "Kavya B R" and its alias "Kavya Gowda" were removed together (left 2026-12-05)');
    if (kavyaBR && kavyaGowda) TestAssertEqual_(JSON.stringify({ tl: kavyaGowda.tl, tm: kavyaGowda.tm, rh: kavyaGowda.rh, ch: kavyaGowda.ch }), JSON.stringify({ tl: kavyaBR.tl, tm: kavyaBR.tm, rh: kavyaBR.rh, ch: kavyaBR.ch }), 'resolveRmHierarchy_: "Kavya Gowda" resolves to the exact same chain as "Kavya B R"');

    // "Shamakuri Goud" was confirmed by the user directly as the same person as "Nikhil Goud" (his full HR name is
    // "Nikhil Shamakuri Goud") -- unlike "Kavya Gowda"/"Kavya B R" above, that person had ALSO independently been
    // confirmed departed (absent from HR Live since the 2026-09-21 export), so both rows were removed together
    // 2026-09-30, not kept as a resolving alias pair.
    TestAssert_(!realResolved.some(function (p) { return p.name === 'Nikhil Goud'; }), 'resolveRmHierarchy_: real production data no longer has a "Nikhil Goud" row (departed, confirmed 2026-09-30)');
    TestAssert_(!realResolved.some(function (p) { return p.name === 'Shamakuri Goud'; }), 'resolveRmHierarchy_: real production data no longer has a "Shamakuri Goud" row (same departed person as "Nikhil Goud", confirmed 2026-09-30)');

    // ---- 2026-09-09 fresher HR Live export refresh ----
    // 9 people confirmed departed (compared against the prior export
    // before touching anything, not guessed from a blind re-derive).
    ['Dnyaneshwari Pawar', 'Suman Das', 'Mohd Yaqub Nawab', 'Ranjana Dubey', 'Jay Patil',
      'Jyoti Ram', 'Abhikesh Kumar', 'Roshan Pandey', 'Pawan Motwani'].forEach(function (name) {
      TestAssert_(!realResolved.some(function (p) { return p.name === name; }), 'resolveRmHierarchy_: real production data no longer has a "' + name + '" row (departed, 2026-09-09 refresh)');
    });

    // Name formalization -- same person, same chain, just the spelling
    // the HR export itself now uses.
    TestAssert_(!realResolved.some(function (p) { return p.name === 'Pranav Vilas Mhatale'; }), 'resolveRmHierarchy_: the old spelling "Pranav Vilas Mhatale" is gone');
    const pranavMhatale = realResolved.find(function (p) { return p.name === 'Pranav Mhatale'; });
    TestAssert_(!!pranavMhatale, 'resolveRmHierarchy_: renamed to "Pranav Mhatale" with a row present');
    TestAssertEqual_(JSON.stringify({ tl: pranavMhatale && pranavMhatale.tl, tm: pranavMhatale && pranavMhatale.tm, rh: pranavMhatale && pranavMhatale.rh, ch: pranavMhatale && pranavMhatale.ch }), JSON.stringify({ tl: '', tm: 'Ayaz Bagwan', rh: '', ch: 'Sourabh Sareen' }), 'resolveRmHierarchy_: renamed row keeps the exact same chain as before the rename');

    // 2 new hires (a 3rd, Amit Dere, also resolved correctly at the time -- see the departure block below for why
    // he's no longer asserted here), each resolved by their OWN immediate manager's real role (not raw column
    // position) -- see RmHierarchy.gs's own header on why that distinction matters.
    const ayesha = realResolved.find(function (p) { return p.name === 'Ayesha Shaikh'; });
    TestAssert_(!!ayesha, 'resolveRmHierarchy_: new hire "Ayesha Shaikh" has a row');
    TestAssertEqual_(JSON.stringify({ tl: ayesha && ayesha.tl, rh: ayesha && ayesha.rh, ch: ayesha && ayesha.ch }), JSON.stringify({ tl: '', rh: 'Swapnil Gowalkar', ch: 'Bipin More' }), 'resolveRmHierarchy_: Ayesha Shaikh reports straight to RH Swapnil Gowalkar, no A1 between');

    const tisha = realResolved.find(function (p) { return p.name === 'Tisha Valecha'; });
    // 2026-12-05: Tisha Valecha left (user-confirmed, not in HR Live) - her row is gone.
    TestAssert_(!tisha, 'resolveRmHierarchy_: "Tisha Valecha" left on 2026-12-05 and has no row');
    // 2026-10-19: TM Sanket Yadav left (confirmed by the user) -- Tisha now reports to A1 Mayuresh Jadhav (pinned in RmHierarchySync.gs).
    if (tisha) TestAssertEqual_(JSON.stringify({ tl: tisha && tisha.tl, tm: tisha && tisha.tm, ch: tisha && tisha.ch }), JSON.stringify({ tl: 'Mayuresh Jadhav', tm: '', ch: 'Bipin More' }), 'resolveRmHierarchy_: Tisha Valecha reports to A1 Mayuresh Jadhav since TM Sanket Yadav left (2026-10-19)');

    // ---- 2026-09-30: 15 people confirmed departed against the 2026-09-29 HR Live export (compared against the
    // prior 2026-09-21/23 exports before touching anything, not guessed from a blind re-derive; same discipline as
    // the 2026-09-09 block above). Amit Dere was a genuine new hire as of an earlier refresh (see the block this
    // replaces) but has since left too -- included here, not above. ----
    ['Dhiraj Chhoda', 'Vishal Chavan', 'Chandni Khatoon', 'Pranav Deshmukh', 'Darshana Javeri', 'Amit Dere',
      'Purvesh Ugawekar', 'Mustakim Sayyad', 'Akshay Kakade', 'Ritik Minekar', 'Vivek Yadav', 'Saurabh Pacharne',
      'Shresth Bhuwania'].forEach(function (name) {
      TestAssert_(!realResolved.some(function (p) { return p.name === name; }), 'resolveRmHierarchy_: real production data no longer has a "' + name + '" row (departed, 2026-09-30 refresh)');
    });

    // Confirmed real promotion (not export noise) -- Akash A Ugale now
    // sits above Yash Sharma. Yash Sharma's own 6 reports are
    // deliberately NOT re-asserted here as unchanged -- see
    // RmHierarchy.gs's own comment on that row for why they are
    // genuinely unaffected (resolveRecipientBucketsForRms_ only reads a
    // primary's own rh/tm/ch for CC, never a second hop through tl).
    const yashSharma = realResolved.find(function (p) { return p.name === 'Yash Sharma'; });
    TestAssert_(!!yashSharma, 'resolveRmHierarchy_: "Yash Sharma" still has a row');
    TestAssertEqual_(yashSharma && yashSharma.tl, '', 'resolveRmHierarchy_: Yash Sharma\'s tl is blank -- Akash A Ugale moved to tm on 2026-09-16 once his role was formalized to TM');
    TestAssertEqual_(yashSharma && yashSharma.tm, 'Akash A Ugale', 'resolveRmHierarchy_: Yash Sharma\'s tm is now Akash A Ugale (confirmed real promotion, 2026-09-09; moved from tl to tm, 2026-09-16)');
    TestAssertEqual_(yashSharma && yashSharma.ch, 'Sanjyota Bhosale', 'resolveRmHierarchy_: Yash Sharma\'s ch is unchanged (Akash A Ugale\'s own chain continues to the same Cluster Head)');

    // Akash A Ugale's own role was formalized from A1 to TM the same day
    // (2026-09-16) -- his 8 direct Central S1 reports are unaffected,
    // same reasoning as above (their own rows carry tl:'Akash A Ugale'
    // directly).
    const akashUgale = realResolved.find(function (p) { return p.name === 'Akash A Ugale'; });
    TestAssert_(!!akashUgale, 'resolveRmHierarchy_: "Akash A Ugale" still has a row');
    TestAssertEqual_(akashUgale && akashUgale.role, 'TM', 'resolveRmHierarchy_: Akash A Ugale\'s role is now TM, not A1 (2026-09-16 formalization)');
    TestAssertEqual_(akashUgale && akashUgale.ch, 'Sanjyota Bhosale', 'resolveRmHierarchy_: Akash A Ugale\'s ch is unchanged');

    // Now that Akash A Ugale is a real TM with real A1s/TLs under him
    // (his own 8 Central reports, plus Harbour's Yash Sharma), he must be
    // in the TM_STILL_CC_ exception list or he'd silently vanish from Cc
    // on all of Yash Sharma's reports' emails despite being Yash's actual
    // manager -- see RmHierarchy.gs's own docblock on resolveRecipientBucketsForRms_.
    TestAssert_(TM_STILL_CC_.indexOf('akash a ugale') !== -1, 'TM_STILL_CC_: includes Akash A Ugale (2026-09-16), so he still appears in Cc on his own A1/TL reports\' buckets');

    // "Mamtaben S 1 Account" -- confirmed by the user directly (2026-09-16,
    // corrected 2026-09-21 to the full string) as the same person as the
    // existing "Mamtaben Sosa" row; must resolve to that EXACT chain. Not
    // covered by stripRoleSuffix_'s fallback (that strips a trailing
    // "S <digit>..." suffix but the leads sheet's spelling here also drops
    // the surname "Sosa" and appends "Account"), hence a real alias row
    // rather than relying on the generic suffix-strip.
    const mamtabenSosa = realResolved.find(function (p) { return p.name === 'Mamtaben Sosa'; });
    const mamtabenS1 = realResolved.find(function (p) { return p.name === 'Mamtaben S 1 Account'; });
    TestAssert_(!!mamtabenSosa && !!mamtabenS1, 'resolveRmHierarchy_: both "Mamtaben Sosa" and its alias "Mamtaben S 1 Account" have rows');
    TestAssertEqual_(JSON.stringify({ tl: mamtabenS1.tl, tm: mamtabenS1.tm, rh: mamtabenS1.rh, ch: mamtabenS1.ch }), JSON.stringify({ tl: mamtabenSosa.tl, tm: mamtabenSosa.tm, rh: mamtabenSosa.rh, ch: mamtabenSosa.ch }), 'resolveRmHierarchy_: "Mamtaben S 1 Account" resolves to the exact same chain as "Mamtaben Sosa"');

    // ---- rebuildRmHierarchy: preserves manual edits across a rebuild ----
    // rebuildRmHierarchy() (unlike everything above) takes no `ss`
    // parameter — it always operates on SpreadsheetApp.getActiveSpreadsheet()
    // directly, and it always rebuilds from the REAL resolveRmHierarchy_()
    // table (not whatever fixture rows a sheet currently holds), so this
    // one sub-test needs its own temporary active-spreadsheet swap and a
    // REAL person's name (synthetic "Test RM One" style names don't exist
    // in the real table, so a preservation-by-name-match test needs one
    // that does).
    const rebuildSs = TestMockSpreadsheet_({});
    const realSpreadsheetApp = SpreadsheetApp;
    SpreadsheetApp = { getActiveSpreadsheet: function () { return rebuildSs; }, flush: function () {} };
    try {
      const originalSheet = ensureRmHierarchySheet_(rebuildSs);
      const originalRowCount = originalSheet.getLastRow();
      const nameCol = originalSheet.getRange(2, 3, originalRowCount - 1, 1).getValues();
      const targetRowIdx = nameCol.findIndex(function (r) { return r[0] === 'Sourabh Sareen'; });
      TestAssert_(targetRowIdx !== -1, 'sanity: Sourabh Sareen exists in the freshly-created real sheet, ready to hand-edit');
      const targetRowNum = 2 + targetRowIdx;
      originalSheet.getRange(targetRowNum, 8, 1, 3).setValues([[true, 'Manually excluded for testing', TEST_EMAIL_PRIMARY_]]);
      ensureManagerDirectorySheet_(rebuildSs); // must exist before rebuildRmHierarchy runs, same as real setup order

      rebuildRmHierarchy();

      const rebuiltSheet = rebuildSs.getSheetByName('RM_Hierarchy');
      const rebuiltRowCount = rebuiltSheet.getLastRow();
      TestAssertEqual_(rebuiltRowCount, originalRowCount, 'rebuildRmHierarchy: row count is unchanged when the source table itself hasn\'t changed');
      const rebuiltRows = rebuiltSheet.getRange(2, 1, rebuiltRowCount - 1, 10).getValues();
      const rebuiltTarget = rebuiltRows.find(function (r) { return r[2] === 'Sourabh Sareen'; });
      TestAssert_(!!rebuiltTarget, 'rebuildRmHierarchy: Sourabh Sareen still present after a rebuild');
      TestAssertEqual_(rebuiltTarget[7], true, 'rebuildRmHierarchy: the manually-set Excluded checkbox survives the rebuild');
      TestAssertEqual_(rebuiltTarget[8], 'Manually excluded for testing', 'rebuildRmHierarchy: the manually-set Note text survives the rebuild');
      TestAssertEqual_(rebuiltTarget[9], TEST_EMAIL_PRIMARY_, 'rebuildRmHierarchy: the manually-set email survives the rebuild (not overwritten by the Book7 auto-lookup)');
    } finally {
      SpreadsheetApp = realSpreadsheetApp;
    }

    // ---- auditUnresolvedRms_: proactive coverage audit (2026-08-31) ----
    const auditNow = new Date();
    const auditLeadsHeader = TestFixture_leadsHeader_();
    const auditBannerRow = auditLeadsHeader.map(function () { return ''; });
    function auditLeadRow(overrides) {
      const defaults = {
        lead_id: 'L-X', client_id: 'C-X', RM: 'Test RM One', TL: '', project: 'P', region: 'Test Region',
        client: 'Client', lead_assigned_at: auditNow, group_source: 'google', source_bucket: 'Non-UTM',
        current_stage: 'Suspect', closing_reason: '', lead_closing_reason: '',
      };
      const merged = Object.assign({}, defaults, overrides || {});
      return auditLeadsHeader.map(function (k) { return merged[k] !== undefined ? merged[k] : ''; });
    }
    const auditMonthShort = 'leads'; // fixed tab name (no longer month-based) — see Core.gs's resolveTabName_
    const auditRows = [
      auditBannerRow, auditLeadsHeader,
      // Resolves fine via a real A1 -- must NOT appear in the audit.
      auditLeadRow({ lead_id: 'L-OK', client_id: 'C-OK', RM: 'Test RM One' }),
      // Excluded -- resolves to a row, but routes nowhere just the same,
      // so it MUST still count as a gap for this audit's purposes (unlike
      // a plain "resolves fine" lookup).
      auditLeadRow({ lead_id: 'L-EXCL-1', client_id: 'C-EXCL-1', RM: 'Test RM Excl' }),
      auditLeadRow({ lead_id: 'L-EXCL-2', client_id: 'C-EXCL-2', RM: 'Test RM Excl' }),
      // No RM_Hierarchy row at all, and not recognized leadership -- a
      // genuine gap.
      auditLeadRow({ lead_id: 'L-GHOST', client_id: 'C-GHOST', RM: 'Ghost RM Nobody Knows' }),
      // Recognized senior leadership with no RM_Hierarchy row -- resolves
      // fine via the self-CH fallback (LEADERSHIP_NAME_TO_EMAIL_), must
      // NOT be reported as a gap.
      auditLeadRow({ lead_id: 'L-LEADERSHIP', client_id: 'C-LEADERSHIP', RM: 'Test Ceo Self' }),
      // Closed -- excluded entirely regardless of whether the RM would
      // resolve, same as every other issue-scanning script in this project.
      auditLeadRow({ lead_id: 'L-CLOSED', client_id: 'C-CLOSED', RM: 'Ghost RM Nobody Knows', current_stage: 'Won' }),
      // Blank RM -- skipped, not counted as a gap.
      auditLeadRow({ lead_id: 'L-BLANK', client_id: 'C-BLANK', RM: '' }),
      // Out of scope entirely (not google/Non-UTM/Search) -- would NEVER
      // actually need routing in production (both real email scripts
      // gate on this before ever resolving an RM), so an unresolvable RM
      // name here must NOT be reported as a gap. Real production case:
      // before this gate existed, several Magnet-team names (non-Google
      // leads) showed up with dozens of "unresolved" leads each, drowning
      // out the small number of genuine gaps in the same report.
      auditLeadRow({ lead_id: 'L-OUTOFSCOPE', client_id: 'C-OUTOFSCOPE', RM: 'Ghost RM Nobody Knows', group_source: 'Facebook' }),
    ];
    ss._sheets[auditMonthShort] = TestMockSheet_(auditMonthShort, auditRows);

    const auditResults = auditUnresolvedRms_(ss);
    const auditByName = {};
    auditResults.forEach(function (r) { auditByName[r.name] = r; });

    TestAssert_(!auditByName['Test RM One'], 'auditUnresolvedRms_: an RM that resolves fine is never reported');
    TestAssert_(!auditByName['Test Ceo Self'], 'auditUnresolvedRms_: recognized leadership (self-CH fallback) is never reported, even with no RM_Hierarchy row at all');
    TestAssert_(!!auditByName['Test RM Excl'], 'auditUnresolvedRms_: an Excluded RM IS reported (a found-but-excluded row routes nowhere, same practical effect as missing)');
    TestAssertEqual_(auditByName['Test RM Excl'].count, 2, 'auditUnresolvedRms_: counts every open lead for that RM, not just one');
    TestAssertEqual_(auditByName['Test RM Excl'].leadIds.sort(), ['L-EXCL-1', 'L-EXCL-2'], 'auditUnresolvedRms_: lists the actual affected lead_ids');
    TestAssert_(!!auditByName['Ghost RM Nobody Knows'], 'auditUnresolvedRms_: a name with no RM_Hierarchy row at all and no leadership match IS reported');
    TestAssertEqual_(auditByName['Ghost RM Nobody Knows'].count, 1, 'auditUnresolvedRms_: the closed lead AND the out-of-scope (non-google) lead for this same RM name are correctly excluded from the count (only L-GHOST, not L-CLOSED or L-OUTOFSCOPE)');
    TestAssertEqual_(typeof auditByName['Ghost RM Nobody Knows'].inCompanyRoster, 'boolean', 'auditUnresolvedRms_: inCompanyRoster is always a real boolean, never undefined');
    TestAssertEqual_(Object.keys(auditByName).length, 2, 'auditUnresolvedRms_: reports exactly the 2 genuine gaps, nothing more and nothing less');

    // Console wrapper — Logger-only output, no return value to assert on;
    // just confirm it runs against the same fixture without throwing.
    let auditNowThrew = null;
    try { auditUnresolvedRmsNow(); } catch (e) { auditNowThrew = e; }
    TestAssertEqual_(auditNowThrew, null, 'auditUnresolvedRmsNow: the console wrapper runs without throwing');

    // ---- 2026-12-11 (backstop plan, part 2): the audit judges by the email resolver, and warns before 17:00 ----
    {
      const savedTab = ss._sheets[auditMonthShort];
      ss._sheets[auditMonthShort] = TestMockSheet_(auditMonthShort, auditRows.concat([
        auditLeadRow({ lead_id: 'L-NOMAIL', client_id: 'C-NOMAIL', RM: 'Test RM NoMail' }),
        auditLeadRow({ lead_id: 'L-ORPHAN', client_id: 'C-ORPHAN', RM: 'Test RM Orphan' }),
        auditLeadRow({ lead_id: 'L-DOT', client_id: 'C-DOT', RM: 'Test RM One .' }),
        auditLeadRow({ lead_id: 'L-FUT', client_id: 'C-FUT', RM: 'Futwork Caller 7' }),
      ]));
      try {
        const byName2 = {};
        auditUnresolvedRms_(ss).forEach(function (r) { byName2[r.name] = r; });
        TestAssert_(/no email in Manager_Directory/.test((byName2['Test RM NoMail'] || {}).reason || ''), 'auditUnresolvedRms_ (part 2): a manager with no email IS reported, with that reason');
        TestAssert_(/no TL\/TM\/RH\/CH/.test((byName2['Test RM Orphan'] || {}).reason || ''), 'auditUnresolvedRms_ (part 2): an RM with no manager on record IS reported, with that reason');
        TestAssert_(/Not found/.test((byName2['Ghost RM Nobody Knows'] || {}).reason || ''), 'auditUnresolvedRms_ (part 2): a missing row says so');
        TestAssert_(/Excluded/.test((byName2['Test RM Excl'] || {}).reason || ''), 'auditUnresolvedRms_ (part 2): an Excluded row says so');
        TestAssert_(!byName2['Test RM One .'], 'auditUnresolvedRms_ (part 2): a trailing-dot spelling of a known RM is not a gap (the shared name rule)');
        TestAssert_(!byName2['Futwork Caller 7'], 'auditUnresolvedRms_ (part 2): a Futwork caller is routed to the Futwork bucket, not a gap');
        TestAssertEqual_(Object.keys(byName2).sort().join(','), 'Ghost RM Nobody Knows,Test RM Excl,Test RM NoMail,Test RM Orphan', 'auditUnresolvedRms_ (part 2): exactly the four RMs the emails could not route');

        // The warning: one ops email naming every RM, its leads and the reason.
        TestGmailLog_reset_();
        const warned = warnUnmatchedRmsGs_(ss, 'before the 17:00 report');
        TestAssertEqual_(warned.length, 4, 'warnUnmatchedRmsGs_: returns the audit result');
        const mails = TestGmailLog_.sent.filter(function (m) { return /Unmatched RMs: 4 name\(s\) would go to the backstop email \(before the 17:00 report\)/.test(m.subject); });
        TestAssertEqual_(mails.length, 1, 'warnUnmatchedRmsGs_: ONE warning email for all names');
        TestAssertEqual_(mails[0] && mails[0].to, TEST_EMAIL_PRIMARY_, 'warnUnmatchedRmsGs_: to the ops address');
        ['"Test RM NoMail"', 'L-NOMAIL', 'no email in Manager_Directory', '"Ghost RM Nobody Knows"', 'How to fix'].forEach(function (needle) {
          TestAssertContains_(mails[0] ? mails[0].body : '', needle, 'warnUnmatchedRmsGs_: the email names ' + needle);
        });
      } finally {
        ss._sheets[auditMonthShort] = savedTab;
      }
      // Silent when every RM resolves.
      ss._sheets[auditMonthShort] = TestMockSheet_(auditMonthShort, auditRows.slice(0, 2).concat([auditLeadRow({ lead_id: 'L-OK', client_id: 'C-OK', RM: 'Test RM One' })]));
      try {
        TestGmailLog_reset_();
        TestAssertEqual_(warnUnmatchedRmsGs_(ss, 'x').length, 0, 'warnUnmatchedRmsGs_: nothing unmatched -> empty result');
        TestAssertEqual_(TestGmailLog_.sent.length, 0, 'warnUnmatchedRmsGs_: nothing unmatched -> no email');
      } finally {
        ss._sheets[auditMonthShort] = savedTab;
      }
      // Fail-soft: the check itself failing never throws into the calling job.
      const realAudit = auditUnresolvedRms_;
      auditUnresolvedRms_ = function () { throw new Error('simulated read failure'); };
      let threw = null, got;
      try { got = warnUnmatchedRmsGs_(ss, 'x'); } catch (e) { threw = e; } finally { auditUnresolvedRms_ = realAudit; }
      TestAssertEqual_(threw + '|' + got, 'null|null', 'warnUnmatchedRmsGs_: a failing check returns null and does not throw');
    }

    // ---- auditManagerDirectoryEmailGaps_: email-gap scan (CHECKLIST-005, 2026-09-09) ----
    // TestFixture_managerDirectoryRows_ already has exactly one real gap
    // ('Test A1 NoMail': 1 report, blank email) alongside three managers
    // who all have a real email on file — no extra fixture rows needed.
    const dirGaps = auditManagerDirectoryEmailGaps_(ss);
    TestAssertEqual_(dirGaps.length, 1, 'auditManagerDirectoryEmailGaps_: finds exactly the one manager with real reports and a blank email');
    TestAssertEqual_(dirGaps[0].name, 'Test A1 NoMail', 'auditManagerDirectoryEmailGaps_: correctly names the gapped manager');
    TestAssertEqual_(dirGaps[0].reportCount, 1, 'auditManagerDirectoryEmailGaps_: carries through the real reportCount');
    TestAssert_(!dirGaps.some(function (g) { return g.name === 'Test A1 One' || g.name === 'Test TM One' || g.name === 'Test CH Self'; }), 'auditManagerDirectoryEmailGaps_: managers who already have an email are never reported');

    const missingDirSs = TestMockSpreadsheet_({});
    TestAssertEqual_(auditManagerDirectoryEmailGaps_(missingDirSs), null, 'auditManagerDirectoryEmailGaps_: returns null (not throw) when Manager_Directory does not exist yet');

    let dirGapsNowThrew = null;
    try { auditManagerDirectoryEmailGapsNow(); } catch (e) { dirGapsNowThrew = e; }
    TestAssertEqual_(dirGapsNowThrew, null, 'auditManagerDirectoryEmailGapsNow: the console wrapper runs without throwing');

    // ---- logPostRebuildCoverageAudit_: runs automatically inside rebuildRmHierarchy (2026-10-01) ----
    // Reuses the SAME fixtures auditUnresolvedRms_ and
    // auditManagerDirectoryEmailGaps_ already set up above (the 'leads'
    // mock sheet with 'Ghost RM Nobody Knows'/'Test RM Excl' gaps, and
    // Manager_Directory's 'Test A1 NoMail' email gap) -- confirms the
    // wrapper runs cleanly against real gap data, not just a clean fixture.
    let coverageAuditThrew = null;
    try { logPostRebuildCoverageAudit_(ss); } catch (e) { coverageAuditThrew = e; }
    TestAssertEqual_(coverageAuditThrew, null, 'logPostRebuildCoverageAudit_: runs without throwing against a spreadsheet with real coverage gaps present');

    // The whole reason each half is try/caught internally: by the time
    // this runs, rebuildRmHierarchy() has ALREADY written the sheet
    // successfully, so a missing/unreadable leads tab or Manager_Directory
    // must never make the rebuild itself look like it failed. A bare
    // spreadsheet with neither sheet at all is the sharpest version of
    // that case -- the same shape the real rebuildRmHierarchy test above
    // (rebuildSs, no leads tab) now also exercises every time it runs.
    const bareSs = TestMockSpreadsheet_({});
    let bareAuditThrew = null;
    try { logPostRebuildCoverageAudit_(bareSs); } catch (e) { bareAuditThrew = e; }
    TestAssertEqual_(bareAuditThrew, null, 'logPostRebuildCoverageAudit_: never throws even when the leads tab and Manager_Directory are both completely missing (defensive try/catch around each half)');
  } finally {
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runRmHierarchyTestsNow() { runRmHierarchyTests_(); }
