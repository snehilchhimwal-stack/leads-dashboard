/**
 * Tests: RmDailyPilot.gs - the RM daily report pilot (2026-12-12). Run runRmDailyPilotTestsNow() from the function dropdown, or via
 * runAllTests() (Tests_RunAll.gs). Everything is in-memory (sheets, Gmail, Properties, triggers are fakes - see Tests_Mocks.gs).
 * The pilot reads only the leads tab, so these use the shared leads fixtures.
 */

function TestRP_world_(rows) {
  const header = TestFixture_leadsHeader_();
  const ss = TestMockSpreadsheet_({
    'RM_Hierarchy': TestMockSheet_('RM_Hierarchy', TestFixture_rmHierarchyRows_()),
    'Manager_Directory': TestMockSheet_('Manager_Directory', TestFixture_managerDirectoryRows_()),
  });
  ss._sheets['leads'] = TestMockSheet_('leads', [header.map(function () { return ''; }), header].concat(rows || []));
  return ss;
}

function runRmDailyPilotTests_() {
  TestEnv_setUp_('Tests_RmDailyPilot', TestRP_world_([]));
  try {
    const H = TestFixture_leadsHeader_();
    const colIndex = buildColIndex_(H);
    const now = new Date('2026-12-12T09:30:00+05:30');
    const ago = function (h) { return TestFixture_hoursAgo_(now, h); };
    const stamp = function (h) { return Utilities.formatDate(ago(h), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm'); };
    const row = function (o) { return TestFixture_leadRow_(H, o); };
    const reason = function (o) { const r = rmPilotDueReasonGs_(row(o), colIndex, now); return r ? r.label : null; };

    // ================= why a lead is due =================
    TestAssertEqual_(reason({ current_stage: 'Suspect', lead_assigned_at: ago(1), call_attempts: 1 }), null, 'due: inside the 3-hour grace -> not due (same as the emails)');
    const quiet = { last_connect: '', last_connect_time: '', internal_status_comments: '', stage_comments: '' };
    const q = function (o) { return Object.assign({}, quiet, o); };
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(72), call_attempts: 4 })), null, 'pilot SLA: Stuck 48h+ is never reported');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(5), call_attempts: 2 })), null, 'pilot SLA: 2 calls within 24h is enough (the emails want 5)');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(23), call_attempts: 1 })), "Behind on Today's Calls", 'pilot SLA: under 2 calls within 24h');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(30), call_attempts: 3 })), "Behind on Today's Calls", 'pilot SLA: under 4 calls after 24h');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(30), call_attempts: 4 })), null, 'pilot SLA: 4 calls after 24h is enough (the emails want 10)');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(49), call_attempts: 3 })), null, 'pilot SLA: the calls check stops after 48h');
    TestAssertEqual_(reason(q({ current_stage: 'Suspect', lead_assigned_at: ago(47), call_attempts: 3 })), "Behind on Today's Calls", 'pilot SLA: the calls check still applies at 47h');
    TestAssertEqual_(primaryIssueGs_(computeSlaFlags_(row(q({ current_stage: 'Suspect', lead_assigned_at: ago(72), call_attempts: 12 })), colIndex, now, null)).label, 'Stuck 48h+',
      'pilot SLA: the shared rules the other emails use are unchanged');
    TestAssertEqual_(reason({ current_stage: 'Not Updated', lead_assigned_at: ago(10), call_attempts: 12 }), 'Not Updated', 'due: SLA priority - Not Updated');
    TestAssertEqual_(reason({ current_stage: 'Suspect', lead_assigned_at: ago(5), call_attempts: 1 }), "Behind on Today's Calls", 'due: under-called');
    TestAssertEqual_(reason({ current_stage: 'Suspect', lead_assigned_at: ago(5), call_attempts: 6, last_connect: 'Call Connected', last_connect_time: ago(1),
      internal_status_comments: 'Test RM One: [Call Connected] wants a callback - ' + stamp(1) }), null, 'due: a suspect within every SLA check is not due');
    TestAssertEqual_(reason({ current_stage: 'Opportunity', lead_assigned_at: ago(72), internal_status_comments: 'Test RM One: shared brochure - ' + stamp(2) }), null,
      'due: an opportunity updated 2 hours ago is not due (the SLA checks never flag opportunities)');
    TestAssertEqual_(reason({ current_stage: 'Opportunity', lead_assigned_at: ago(72), internal_status_comments: 'Test RM One: shared brochure - ' + stamp(30) }),
      'No update for 30 hours', 'due: an opportunity with nothing logged for 24h+');
    TestAssertEqual_(reason({ current_stage: 'Opportunity', lead_assigned_at: ago(120), last_connect_time: ago(100) }), 'No update for 4 days', 'due: counted from the last call when there is no comment');
    TestAssertEqual_(reason({ current_stage: 'Opportunity', lead_assigned_at: ago(23) }), null, 'due: an opportunity given 23 hours ago with nothing yet is not due');

    // ================= a follow-up still to come (owner, 2027-01-02) =================
    {
      const H2 = H.concat(['next_followup_at']), ci2 = buildColIndex_(H2);
      const listed = function (o) { return rmPilotBuildGs_('Test RM One', { colIndex: ci2, headers: H2, dataRows: [TestFixture_leadRow_(H2, q(Object.assign({ lead_id: 'P', current_stage: 'Opportunity', lead_assigned_at: ago(500) }, o)))] }, now); };
      const n = function (o) { return listed(o).due.length; };
      TestAssertEqual_([n({ last_connect_time: ago(50) }), n({ last_connect_time: ago(50), next_followup_at: ago(-20) }), n({ last_connect_time: ago(50), next_followup_at: ago(1) })], [1, 0, 1],
        'planned: an opportunity waits for its follow-up; without one, or when it has passed, it is listed');
      TestAssertEqual_([n({ last_connect_time: ago(7 * 24 - 1), next_followup_at: ago(-20) }), n({ last_connect_time: ago(7 * 24 + 1), next_followup_at: ago(-20) })], [0, 1],
        'planned: nothing for more than 7 days is listed all the same');
      TestAssertEqual_([n({ current_stage: 'Not Updated', lead_assigned_at: ago(10), next_followup_at: ago(-20) }), n({ current_stage: 'Not Updated', lead_assigned_at: ago(10) })], [0, 1], 'planned: the same below Opportunity');
      TestAssertEqual_(listed({ last_connect_time: ago(50), next_followup_at: ago(-20) }).openCount, 1, 'planned: it still counts as an open lead');
    }

    // ================= visits from comments =================
    TestAssertEqual_(rmPilotActivityOfTextGs_('Site visit done with family'), 'Visit Done', 'visit: site visit done');
    TestAssertEqual_(rmPilotActivityOfTextGs_('[Call Connected] Revisit done, liked 2BHK'), 'Revisit Done', 'visit: revisit');
    TestAssertEqual_(rmPilotActivityOfTextGs_('re-visit completed'), 'Revisit Done', 'visit: re-visit');
    TestAssertEqual_(rmPilotActivityOfTextGs_('HPOP done at home'), 'HPOP Done', 'visit: HPOP');
    TestAssertEqual_(rmPilotActivityOfTextGs_('VC done, sent floor plan'), 'VC Done', 'visit: VC');
    TestAssertEqual_(rmPilotActivityOfTextGs_('video call completed'), 'VC Done', 'visit: video call');
    TestAssertEqual_(rmPilotActivityOfTextGs_('visit planned for Sunday'), '', 'visit: planned is not done');
    TestAssertEqual_(rmPilotActivityOfTextGs_('call done, no answer'), '', 'visit: "done" alone is not a visit');

    // ================= one RM's list =================
    const rows = [
      row({ lead_id: 'G-SUS', group_source: 'google', current_stage: 'Suspect', lead_assigned_at: ago(40), call_attempts: 3 }),
      row({ lead_id: 'G-OPP', group_source: 'google', source_bucket: 'Search', current_stage: 'Opportunity', lead_assigned_at: ago(72) }),
      row({ lead_id: 'G-NU', group_source: 'google', current_stage: 'Not Updated', lead_assigned_at: ago(10), call_attempts: 12 }),
      row({ lead_id: 'M-SUS', group_source: 'meta', current_stage: 'Suspect', lead_assigned_at: ago(40), call_attempts: 3 }),
      row({ lead_id: 'A-OPP', group_source: 'Agency', current_stage: 'Opportunity', lead_assigned_at: ago(72) }),
      row({ lead_id: 'S-SUS', group_source: 'sms', current_stage: 'Suspect', lead_assigned_at: ago(40), call_attempts: 3 }),
      row({ lead_id: 'D-SUS', group_source: 'databank', current_stage: 'Suspect', lead_assigned_at: ago(40), call_attempts: 3 }),
      row({ lead_id: 'O-SUS', group_source: 'other', current_stage: 'Suspect', lead_assigned_at: ago(40), call_attempts: 3 }),
      row({ lead_id: 'OK', group_source: 'google', current_stage: 'Suspect', lead_assigned_at: ago(1) }),
      row({ lead_id: 'CLOSED', group_source: 'google', current_stage: 'Closed', lead_assigned_at: ago(72) }),
      row({ lead_id: 'REASON', group_source: 'google', current_stage: 'Suspect', lead_assigned_at: ago(72), lead_closing_reason: 'Not interested' }),
      row({ lead_id: 'NOT-MINE', RM: 'Test RM Two', group_source: 'google', current_stage: 'Suspect', lead_assigned_at: ago(72) }),
      row({ lead_id: 'G-SUS', group_source: 'google', current_stage: 'Suspect', lead_assigned_at: ago(100), call_attempts: 3 }), // an older copy carries the same CRM counter
      row({ lead_id: 'V-1', group_source: 'meta', current_stage: 'Opportunity', lead_assigned_at: ago(30), internal_status_comments:
        'Test Sales RM: Site visit done with family - ' + stamp(26) + ' | Test Sales RM: Site visit done with family - ' + stamp(25) +
        ' | Test RM One: visit planned - ' + stamp(50) + ' | Test Sales RM: HPOP completed - ' + stamp(24 * 40) }),
      row({ lead_id: 'V-2', group_source: 'google', current_stage: 'Closed', lead_assigned_at: ago(30), stage_comments: 'Test Sales RM: Opportunity / revisit done - ' + stamp(3) }),
    ].map(function (r) { const c = r.slice(); c[H.indexOf('client_id')] = c[H.indexOf('lead_id')]; return c; });
    const built = rmPilotBuildGs_('Test RM One', { colIndex: colIndex, dataRows: rows }, now);
    TestAssertEqual_(built.due.map(function (l) { return l.lead_id; }).join(','), 'G-OPP,G-SUS,G-NU,V-1,M-SUS,A-OPP,S-SUS,D-SUS,O-SUS',
      'build: sources in the owner\'s order (Google, Meta, Agency, SMS, Databank, then others), Opportunity before Suspect before Not Updated');
    TestAssertEqual_(built.openCount, 10, 'build: open = the RM\'s leads that are not closed (stage or closing reason), each lead once');
    TestAssertEqual_(built.activities.map(function (a) { return a.lead_id + ':' + a.activity; }).join(','), 'V-2:Revisit Done,V-1:Visit Done',
      'build: visits newest first, once per lead and day, older than 30 days left out, a closed lead\'s visit still counted');
    TestAssertEqual_(built.counts['Visit Done'] + '/' + built.counts['Revisit Done'] + '/' + built.counts['HPOP Done'] + '/' + built.counts['VC Done'], '1/1/0/0', 'build: counts per kind');
    TestAssertEqual_(built.due[0].source, 'Google', 'build: one section per main source - Google Search sits with the other Google leads');
    TestAssert_(String(built.due[0].followup || '').length > 0, 'build: each lead has the emails\' Suggested Follow-up');

    const bd = rmPilotBreakdownGs_(built);
    TestAssertEqual_(bd[0], 'Leads to action: 9 of 10 open', 'breakdown: total');
    TestAssertEqual_(bd[1], "By issue: Behind on Today's Calls 5, No update 24h+ (Opportunity and above) 3, Not Updated 1", 'breakdown: by issue');
    TestAssert_(bd.join('\n').indexOf('G-SUS') === -1, 'breakdown: counts only, no lead ids');

    // ================= email content =================
    const opts = rmPilotReportOptsGs_('Test RM One', built);
    TestAssertEqual_(opts.sections.map(function (s) { return s.heading; }).join(' | '),
      'Assigned in the last 48 hours - start here | Google | Agency', 'email: the last-48h leads first, then one section per source in order, no visits list');
    TestAssertEqual_(opts.sections[0].rows.length, built.due.filter(function (l) { return l.ageHours != null && l.ageHours <= 48; }).length, 'email: the first section is exactly the leads given or claimed in the last 48 hours');
    TestAssert_(opts.sections.slice(1).every(function (sec) { return sec.rows.every(function (r) { const l = built.due.filter(function (x) { return x.lead_id === r[0]; })[0]; return !(l.ageHours != null && l.ageHours <= 48); }); }),
      'email: the source sections hold only the older leads (no lead twice)');
    TestAssertContains_(opts.action, 'Start with the leads assigned in the last 48 hours', 'email: the action line points at the first section');
    const pd = rmPilotWithPipelineRowsGs_({ headers: ['h'], dataRows: [['a']], pipelineRows: [['p']] });
    TestAssertEqual_(pd.dataRows.map(String).join(',') + '|' + pd.headers.join(','), 'a,p|h', 'scope: the pilot reads the 7-day AND the Pipeline rows');
    TestAssertEqual_(opts.kpis.map(function (k) { return k.label + ' ' + k.value; }).join(', '), 'Leads To Action 9, Assigned In Last 48h 7, Opportunities Waiting 3', 'email: tiles = to action, assigned in 48h, opportunities (no visit tiles)');
    TestAssertEqual_(opts.sections[0].columns.join('|'), 'Lead ID|Source|Stage|Project|Issue|Your Call Quality|Suggested Follow-up', 'email: columns of the last-48h section (with the source)');
    TestAssertEqual_(opts.sections[1].columns.join('|'), 'Lead ID|Stage|Project|Issue|Your Call Quality|Suggested Follow-up', 'email: columns of a source section');
    const html = renderOvernightReportEmailHTML_(opts), plain = plainTextReportGs_(opts);
    built.due.forEach(function (l) { TestAssertContains_(plain, l.lead_id, 'email: plain lists ' + l.lead_id); TestAssertContains_(html, l.lead_id, 'email: html lists ' + l.lead_id); });
    const empty = rmPilotReportOptsGs_('Test RM One', { due: [], activities: [], openCount: 2, counts: {} });
    TestAssertContains_(empty.action, 'Nothing needs action', 'email: an empty day says so');
    TestAssertEqual_(empty.sections.length, 0, 'email: an empty day has no sections');
    const hl = [];
    opts.sections.forEach(function (sec) { const si = sec.columns.indexOf('Stage'); sec.rows.forEach(function (r, i) { if (sec.rowBg[i]) hl.push(r[si]); }); });
    TestAssert_(hl.length > 0 && hl.every(function (st) { return isOppOrAbove_(st); }), 'email: only Opportunity-and-above rows are highlighted');
    TestAssertEqual_(hl.length, built.due.filter(function (l) { return isOppOrAbove_(l.stage); }).length, 'email: every Opportunity-and-above row is highlighted');
    TestAssertContains_(html, 'background:#fef08a;">', 'email: highlighted rows are yellow');
    TestAssert_(renderOvernightReportEmailHTML_({ title: 'T', kpis: [], sections: [{ heading: 'H', columns: ['A'], rows: [['x']] }] }).indexOf('#fef08a') === -1, 'email: no row colour when a section gives none (other emails unchanged)');
    TestAssertEqual_(rmPilotSubjectGs_('Test RM One', '12 Dec 2026', true, '17'), '[PREVIEW] (Test RM One) Leads To Action - 5 PM - 12 Dec 2026', 'subject: preview, 5 PM');
    TestAssertEqual_(rmPilotSubjectGs_('Test RM One', '12 Dec 2026', false, '10'), '(Test RM One) Morning: Overnight + Follow-up - 10 AM - 12 Dec 2026', 'subject: 10 AM');
    TestAssertEqual_(rmPilotSubjectGs_('Test RM One', '12 Dec 2026', false, '13'), '(Test RM One) 1 PM Follow-up - 12 Dec 2026', 'subject: 1 PM');

    // ================= the three sends: 5 PM, then 10 AM and 1 PM follow-ups =================
    const at = function (iso) { return new Date(iso + '+05:30'); };
    TestAssertEqual_(['2026-12-12T16:45:00', '2026-12-12T17:10:00', '2026-12-12T09:50:00', '2026-12-12T10:14:00', '2026-12-12T12:55:00', '2026-12-12T13:14:00']
      .map(function (x) { return rmPilotSlotOfGs_(at(x)); }).join(','), '17,17,10,10,13,13', 'slot: a run near 17:00 / 10:00 / 13:00 is that slot');
    const n13 = at('2026-12-12T13:05:00');
    const lists = { 'rm|test rm one': {
      '17': { at: at('2026-12-11T17:02:00').getTime(), ids: ['A', 'B', 'C'] },
      '10': { at: at('2026-12-12T10:03:00').getTime(), ids: ['A', 'D'] } } };
    TestAssertEqual_(rmPilotEarlierListsGs_(lists, 'rm|test rm one', '13', n13).map(function (e) { return e.label + ':' + e.ids.join(''); }).join(' '), '5 PM:ABC 10 AM:AD',
      '1 PM follows up on last evening\'s 5 PM list and this morning\'s 10 AM list');
    TestAssertEqual_(rmPilotEarlierListsGs_(lists, 'rm|test rm one', '10', at('2026-12-12T10:01:00')).map(function (e) { return e.label; }).join(' '), '5 PM', '10 AM follows up on the 5 PM list');
    TestAssertEqual_(rmPilotEarlierListsGs_(lists, 'rm|test rm one', '17', at('2026-12-12T17:01:00')).length, 0, '5 PM is a fresh list');
    TestAssertEqual_(rmPilotEarlierListsGs_(lists, 'rm|test rm one', '13', at('2026-12-13T13:05:00')).length, 0, 'lists older than a day (or another day\'s 10 AM) are not used');
    TestAssertEqual_(rmPilotEarlierListsGs_(lists, 'preview|test rm one', '13', n13).length, 0, 'preview and live lists are kept apart');
    const fu = rmPilotReportOptsGs_('Test RM One', { due: [{ lead_id: 'A', source: 'Google', stage: 'Suspect', project: 'P', reason: 'X', followup: 'F' },
      { lead_id: 'E', source: 'Google', stage: 'Suspect', project: 'P', reason: 'X', followup: 'F' }], activities: [], openCount: 5, counts: {} },
      { slot: '13', earlier: rmPilotEarlierListsGs_(lists, 'rm|test rm one', '13', n13) });
    TestAssertEqual_(fu.title, '1 PM Follow-up', 'follow-up: title');
    TestAssertEqual_(fu.sections[0].rows[0][4], 'Not scored yet', 'quality: a lead with no scored call says so');

    // ================= call quality: only this RM's own scored calls, newest first =================
    const qci = { RM: 0, call_transcripts: 1 };
    const qtx = ['2026-12-11 14:05 Phone Test RM One [quality 3.12/5]: hello', '2026-12-10 18:00 Dialer Other Person [quality 4.9/5]: x',
      '2026-12-10 11:00 Phone Test RM One: not scored', '2026-12-09 10:00 Dialer test rm one  [quality 2.4/5]: y',
      '2026-12-08 09:00 Phone Test RM One [quality 2/5]: z'].join(' || ');
    TestAssertEqual_(rmPilotCallQualityGs_(['Test RM One', qtx], qci).text, '3.1 → 2.4 → 2.0 (avg 2.5)', 'quality: her calls only, newest first, with the average');
    TestAssertEqual_(rmPilotCallQualityGs_(['Test RM One', '2026-12-11 14:05 Phone Test RM One [quality 3/5]: hi'], qci).text, '3.0 / 5', 'quality: a single call');
    TestAssertEqual_(rmPilotCallQualityGs_(['Test RM One', '2026-12-10 18:00 Dialer Other Person [quality 4.9/5]: x'], qci).text, 'Not scored yet', 'quality: other people\'s calls never count');
    TestAssertEqual_(rmPilotCallQualityGs_(['Test RM One', ''], qci).text, 'Not scored yet', 'quality: no transcripts');

    // ================= transcripts feed the suggested follow-up (pilot only) =================
    const tci = { RM: 0, internal_status_comments: 1, call_transcripts: 2 };
    const longTalk = 'Speaker-: Hello. Speaker-1: Calling from Homesfy about the project. Speaker-: Yes I am interested, looking for 2 BHK, ' +
      'budget 90 lakh, can we do a site visit on Sunday? '.repeat(4);
    const txRow = ['Test RM One', 'Test RM One: [Ringing] - 2026-12-10 10:00',
      ['2026-12-11 14:05 Phone Test RM One [quality 3/5]: ' + longTalk, '2026-12-11 09:00 Phone Test RM One: Speaker-: Your call has been forwarded.',
       '2026-12-10 11:00 Dialer Other Person: ' + 'x'.repeat(400)].join(' || ')];
    const withTx = rmPilotRowWithTranscriptsGs_(txRow, tci);
    TestAssert_(withTx !== txRow && txRow[1] === 'Test RM One: [Ringing] - 2026-12-10 10:00', 'transcripts: a copy is made, the sheet row is untouched');
    const ents = historyEntriesGs_(withTx[1], '');
    TestAssertEqual_(ents.map(function (e) { return e.loggedBy + '@' + e.ts; }).join(', '), 'Test RM One@2026-12-10 10:00, Other Person@2026-12-10 11:00, Test RM One@2026-12-11 14:05',
      'transcripts: each scored or long transcript becomes a dated entry by its caller; a short unscored one (network message) is left out');
    TestAssertContains_(ents[2].comment, 'Call transcript: Speaker-: Hello.', 'transcripts: the entry carries the transcript text');
    TestAssert_(ents[2].comment.length <= 'Call transcript: '.length + 3000, 'transcripts: each transcript is cut to 3,000 chars');
    TestAssertEqual_(rmPilotRowWithTranscriptsGs_(['Test RM One', 'c - 2026-12-10 10:00', ''], tci)[1], 'c - 2026-12-10 10:00', 'transcripts: none -> the row as is');
    const rowNoTx = ['Test RM One', 'Test RM One: [Ringing] - 2026-12-10 10:00', ''];
    const hintOf = function (r) { return historyDecideGs_(historyEntriesGs_(r[1], ''), 'Test RM One', 3, 1, 60, '2026-12-09 10:00', 'Suspect', new Date('2026-12-12T09:00:00+05:30')); };
    TestAssert_(hintOf(withTx) !== hintOf(rowNoTx), 'transcripts: the suggested follow-up changes once a real conversation is on record');

    // ================= 2026-12-19 phase B2: the AI summary verdict is the fallback when no keyword matches =================
    const aiSum = '**Not rated**: wrong number\n\n**Client Summary**\n- **Intent Level**: not interested\n  *Reason*: Client said something quoted here\n' +
      '- **Property Requirements**: Not explicitly mentioned\n- **Deal Blocker**: Wrong number / no enquiry made\n- **Commitments**: None\n- **Expected Next Step**: None';
    TestAssertEqual_(rmPilotAiSummaryVerdictGs_(aiSum), 'wrong number; not interested; Wrong number / no enquiry made',
      'B2: only the verdict lines are kept (no Reason lines, no empty values)');
    TestAssertEqual_(rmPilotAiSummaryVerdictGs_(''), '', 'B2: no summary -> nothing');
    // 2026-12-20: the import keeps the summary on ONE line, and the AI often writes "None" and then explains.
    const oneLine = '**Client Summary** - **Intent Level**: cold *Reason*: client said something here - **Property Requirements**: Not explicitly mentioned' +
      ' - **Deal Blocker**: None - booking already done - **Commitments**: None - **Expected Next Step**: None (RM summary: call ended)' +
      ' - **Next Step Proposed**: None. Call outcome: client has already booked a flat elsewhere';
    TestAssertEqual_(rmPilotAiSummaryVerdictGs_(oneLine), 'cold; booking already done; call ended); client has already booked a flat elsewhere',
      'B2 2026-12-20: a one-line summary gives its verdict lines; "None - <explanation>" keeps the explanation');
    TestAssertEqual_(inferOutcomeGs_(rmPilotAiSummaryVerdictGs_(oneLine)), 'Booked Elsewhere', 'B2 2026-12-20: and that verdict classifies');
    TestAssertEqual_(rmPilotAiSummaryVerdictGs_('**Client Summary** - **Intent Level**: warm - **Commitments**: None - **Expected Next Step**: N/A'), 'warm', 'B2 2026-12-20: bare None / N/A dropped');
    const bci = { RM: 0, internal_status_comments: 1, call_transcripts: 2, last_call_summary: 3 };
    const hindiTalk = 'Speaker 1: हेलो नमस्ते जी मैं बात कर रहा हूँ आपकी इंक्वायरी के बारे में। '.repeat(6);
    const bRow = ['Test RM One', '', '2026-12-17 10:13 Dialer Test RM One: ' + hindiTalk, aiSum];
    const bEnts = historyEntriesGs_(rmPilotRowWithTranscriptsGs_(bRow, bci)[1], '');
    TestAssertEqual_(bEnts.length, 1, 'B2: the transcript is one dated entry: ' + bEnts.length);
    TestAssertEqual_(bEnts[0].outcome, 'Wrong Number', 'B2: no keyword in the transcript -> the AI verdict decides (wrong number)');
    TestAssertContains_(bEnts[0].comment, 'Call transcript: Speaker 1:', 'B2: the entry still starts with the transcript');
    const kRow = ['Test RM One', '', '2026-12-17 10:13 Dialer Test RM One: ' + 'Speaker 1: hello, customer is busy right now, driving. '.repeat(8), aiSum];
    TestAssertEqual_(historyEntriesGs_(rmPilotRowWithTranscriptsGs_(kRow, bci)[1], '')[0].outcome, 'Busy', 'B2: a keyword in the transcript itself still wins over the AI verdict');
    const twoRow = ['Test RM One', '', ['2026-12-17 10:13 Dialer Test RM One: ' + hindiTalk, '2026-12-15 20:15 Dialer Test RM One: ' + hindiTalk].join(' || '), aiSum];
    const twoEnts = historyEntriesGs_(rmPilotRowWithTranscriptsGs_(twoRow, bci)[1], '');
    const ai1 = ['Test RM One', '', '2026-12-17 10:13 Dialer Test RM One: ' + hindiTalk, oneLine];
    TestAssertEqual_(historyEntriesGs_(rmPilotRowWithTranscriptsGs_(ai1, bci)[1], '')[0].outcome, 'Booked Elsewhere', 'B2 2026-12-20: a one-line summary decides a no-keyword transcript');
    TestAssertEqual_(twoEnts.map(function (e) { return e.ts + '=' + e.outcome; }).join(', '), '2026-12-15 20:15=Update, 2026-12-17 10:13=Wrong Number',
      'B2: the AI verdict goes on the NEWEST transcript only');
    TestAssertEqual_(historyEntryOutcomeGs_({ comment: 'Call transcript: customer wants 2 BHK [[AI: cold; not interested; wrong number]]' }), 'Wrong Number', 'AI verdict 2026-12-23 (17:00): the AI heard a clear no -> it beats a bare requirement');
    TestAssertEqual_(historyEntryOutcomeGs_({ comment: 'Call transcript: customer wants 2 BHK [[AI: not interested]]' }), 'Not Interested', 'AI verdict 2026-12-23 (17:00): not interested beats a bare requirement');
    TestAssertEqual_(historyEntryOutcomeGs_({ comment: 'Call transcript: customer wants 2 BHK [[AI: cold; call ended after the introduction]]' }), 'Requirement Noted (No Status)', 'AI verdict 2026-12-23 (17:00): cold alone does not beat a requirement');
    TestAssertEqual_(historyEntryOutcomeGs_({ comment: 'Call transcript: customer wants 2 BHK [[AI: warm; not interested in 1 BHK]]' }), 'Requirement Noted (No Status)', 'AI verdict 2026-12-23 (17:00): "not interested in 1 BHK" is not a clear no');
    TestAssertEqual_(historyEntryOutcomeGs_({ comment: 'Call transcript: hello hello [[AI: cold; The call was a failed opening]]' }), 'Disconnected', 'AI verdict 2026-12-23 (17:00): ended at the opening -> call dropped');
    TestAssertEqual_(historyEntryOutcomeGs_({ comment: 'Call transcript: hello hello [[AI: cold; Call ended after a brief location confirmation with no substantive discussion]]' }), 'Disconnected', 'AI verdict 2026-12-23 (17:00): no real discussion -> call dropped');
    TestAssertEqual_(historyEntryOutcomeGs_({ comment: 'Call transcript: hello hello [[AI: warm; call ended within seconds]]' }), 'Update', 'AI verdict 2026-12-23 (17:00): a warm customer is never read as a dropped call');
    TestAssertEqual_(historyEntryOutcomeGs_({ comment: 'Call transcript: hello hello [[AI: cold; call ended politely]]' }), 'Update', 'AI verdict 2026-12-23 (17:00): a normal goodbye is not a dropped call');
    // The note says nothing the engine knows; the AI heard a clear no on the same call -> the verdict decides. "Cold" does not.
    const noSum = '**Client Summary** - **Intent Level**: not interested *Reason*: quoted words - **Deal Blocker**: Client has already purchased a flat - **Commitments**: None';
    const saidNo = function (note, sum, at) {
      return historyEntriesGs_(rmPilotRowWithTranscriptsGs_(['Test RM One', 'Test RM One: ' + note + ' - 2026-12-17 ' + (at || '10:20'), '2026-12-17 10:13 Dialer Test RM One: ' + hindiTalk, sum], bci)[1], '');
    };
    const no1 = saidNo('[Call Connected] some words nobody knows', noSum);
    TestAssertEqual_(no1.map(function (e) { return e.ts + '=' + e.outcome; }).join(', '), '2026-12-17 10:20=Update, 2026-12-17 10:21=' + inferOutcomeGs_(rmPilotAiSummaryVerdictGs_(noSum)), 'unclear note 2026-12-23: the AI no is added a minute after the note');
    TestAssert_(HISTORY_STOP_GS_[no1[1].outcome] === true, 'unclear note 2026-12-23: and it is a reason to stop');
    TestAssert_(no1[1].comment.indexOf('Speaker') === -1, 'unclear note 2026-12-23: the transcript itself is still left out');
    TestAssertEqual_(saidNo('[Call Connected] some words nobody knows', noSum.replace('not interested', 'cold')).length, 1, 'unclear note 2026-12-23: a cold customer changes nothing');
    TestAssertEqual_(saidNo('customer wants a call back tomorrow', noSum).length, 1, 'unclear note 2026-12-23: a clear RM note still wins');
    TestAssertEqual_(saidNo('[Call Connected] some words nobody knows', noSum, '23:59').length, 2, 'unclear note 2026-12-23: a note from another time is not the same call (both entries kept)');
    // 2026-12-28 (lead 2301893): a refusal on a short, unscored newest call -> one more call, then close.
    const shortNo = 'Speaker-: Hello Speaker-1: calling about a property Speaker-: नहीं नहीं।';
    const noAi = '**Client Summary** - **Intent Level**: not interested *Reason*: quoted words - **Commitments**: None';
    const srRow = function (comments, tx, ai) { return ['Test RM One', comments, tx.join(' || '), ai == null ? noAi : ai]; };
    const srHint = function (r) { return hintOf(rmPilotRowWithTranscriptsGs_(r, bci)); };
    const oldTalk = '2026-12-09 12:00 Phone Test RM One: ' + longTalk, newNo = '2026-12-11 17:45 Phone Other Person: ' + shortNo;
    const sr1 = srHint(srRow('', [newNo, oldTalk]));
    TestAssertContains_(sr1, 'call once more to confirm, then close it if they still say no', 'short refusal: one more call is advised');
    TestAssertContains_(sr1, 'by Other Person: the client said no.', 'short refusal: says who heard it');
    TestAssert_(sr1.indexOf('Shortlist') === -1 && sr1.indexOf('continue from there') === -1, 'short refusal: the older interested talk no longer decides: ' + sr1);
    TestAssert_(rmPilotRowWithTranscriptsGs_(srRow('', [newNo]), bci)[1].indexOf('Speaker') === -1, 'short refusal: the transcript text itself stays out');
    ['cold', 'warm', 'not interested in 1 BHK'].forEach(function (v) {
      TestAssertEqual_(rmPilotRowWithTranscriptsGs_(srRow('', [newNo], noAi.replace('not interested', v)), bci)[1], '', 'short refusal: AI "' + v + '" changes nothing');
    });
    TestAssertEqual_(rmPilotRowWithTranscriptsGs_(srRow('', [newNo], ''), bci)[1], '', 'short refusal: no AI summary changes nothing');
    TestAssertContains_(srHint(srRow('Test RM One: [Call Connected] - 2026-12-11 17:50', [newNo])), 'call once more to confirm', 'short refusal: a bare [Call Connected] for that call does not outrank it');
    TestAssert_(srHint(srRow('Other Person: customer wants a call back tomorrow - 2026-12-11 17:50', [newNo])).indexOf('once more') === -1, 'short refusal: a clear RM note on that call wins');
    TestAssert_(srHint(srRow('Test RM One: interested, site visit on sunday - 2026-12-11 19:30', [newNo])).indexOf('once more') === -1, 'short refusal: a later talk wins');
    const srRing = srHint(srRow('Test RM One: [Ringing] - 2026-12-11 19:30', [newNo]));
    TestAssert_(srRing.indexOf('call once more to confirm') !== -1 && srRing.indexOf('Not answered since') !== -1, 'short refusal: still one more call when the retry was not answered: ' + srRing);
    const sr2 = srHint(srRow('', [newNo, '2026-12-10 11:00 Phone Test RM One: ' + shortNo]));
    TestAssert_(sr2.indexOf('Confirm it is final, then close it as Not Interested') === 0 && sr2.indexOf('once more') === -1, 'short refusal: a second short no -> close: ' + sr2);
    TestAssertContains_(srHint(srRow('', [newNo, '2026-12-11 17:40 Dialer Test RM One: ' + shortNo])), 'call once more to confirm', 'short refusal: the same call recorded twice counts once');
    const sr3 = srHint(srRow('Test RM One: customer is not interested - 2026-12-10 11:00', [newNo]));
    TestAssert_(sr3.indexOf('Confirm it is final, then close it as Not Interested') === 0, 'short refusal: a no already logged before -> close: ' + sr3);
    // 2026-12-30 (lead 2282803): the same call stored twice - the copy that says nothing must not hide the clear one.
    const bought = 'Speaker-: कुछ नहीं हम लोग लिए already हो गए। '.repeat(8), saidNothing = 'Speaker-: Hello. Speaker-1: नमस्ते sir तेजल बात कर रही हूँ। '.repeat(8);
    const twice = function (first, second, at2, by2) {
      return historyEntriesGs_(rmPilotRowWithTranscriptsGs_(['Test RM One', '', '2026-12-11 13:17 Phone Test RM One: ' + first + ' || ' +
        (at2 || '2026-12-11 13:17') + ' Phone ' + (by2 || 'Test RM One') + ' [quality 2.00/5]: ' + second, ''], bci)[1], '').map(function (e) { return e.outcome; }).join(', ');
    };
    TestAssertEqual_(twice(bought, saidNothing), 'Booked Elsewhere', 'recorded twice: the empty copy is left out (clear copy listed first)');
    TestAssertEqual_(twice(saidNothing, bought), 'Booked Elsewhere', 'recorded twice: the empty copy is left out (clear copy listed second)');
    TestAssertEqual_(twice(saidNothing, saidNothing), 'Update, Update', 'recorded twice: nothing is dropped when no copy is clear');
    TestAssertEqual_(twice(saidNothing, bought, '2026-12-11 13:10'), 'Booked Elsewhere, Update', 'recorded twice: another minute is another call');
    TestAssertEqual_(twice(saidNothing, bought, '', 'Other Person').split(', ').length, 2, 'recorded twice: another caller is another call');
    // 2026-12-30 (lead 2303606): the client only said hello - the RM's own question is not the client's requirement.
    const ask = 'सिद्धान्त जी good evening जयेश बात कर रहा था sir Embassy Park, Panvel से आपकी property regarding एक enquiry आई थी। कुछ requirement बता सकते हो sir? 2 BHK क्या देख रहे हो?';
    const helloCall = 'Speaker-: Hello, Siddhant sir। Hello Siddhant जी। Speaker-1: Hello। Speaker-: ' + ask;
    const hiRow = function (text, ai) { return rmPilotRowWithTranscriptsGs_(['Test RM One', '', '2026-12-11 19:19 Phone Other Person [quality 2.20/5]: ' + text, ai || ''], bci); };
    const hiOut = function (text, ai) { return historyEntriesGs_(hiRow(text, ai)[1], '')[0].outcome; };
    TestAssertEqual_(inferOutcomeGs_(helloCall), 'Requirement Noted (No Status)', 'only hello: the raw text really reads as a requirement (the fault)');
    TestAssertEqual_(hiOut(helloCall), 'Disconnected', 'only hello: read as a dropped call');
    TestAssert_(hintOf(hiRow(helloCall)).indexOf('BHK') === -1 && hintOf(hiRow(helloCall)).indexOf('requirement') === -1, 'only hello: no requirement in the advice: ' + hintOf(hiRow(helloCall)));
    // 2027-01-02 (17:00 alert, lead 2265172): a cut call whose transcript says nothing does not hide the earlier "not looking".
    const cutTx = 'Speaker-1: Hello sir, Speaker-: हाँ बोलो Speaker-1: आपली इक्वयरी आई ती सर';
    const cutRow = function (internal, text, ai) { return rmPilotRowWithTranscriptsGs_(['Test RM One', internal, '2026-12-11 17:07 Phone Other Person [quality 1.78/5]: ' + text, ai || ''], bci)[1]; };
    const cutSaid = 'Other Person: [Call Connected] not looking for property - 2026-12-11 13:22';
    const cutLog = cutSaid + ' | Other Person: [Call Declined] call disc - 2026-12-11 17:0';
    TestAssert_(cutRow(cutLog + '7', cutTx).indexOf('Call transcript') === -1, 'cut call: the empty transcript is left out');
    TestAssertContains_(historyDecideGs_(historyEntriesGs_(cutRow(cutLog + '7', cutTx), ''), 'Test RM One', 2, 0, 0, '2026-12-11 08:00:00', 'Suspect', new Date('2026-12-12T13:00:00+05:30')), 'Confirm it is final, then close it', 'cut call: the earlier no decides');
    TestAssertContains_(cutRow(cutSaid, cutTx), 'Call transcript', 'cut call: without a logged cut the transcript stays');
    TestAssertContains_(cutRow(cutLog + '6', cutTx), 'Call transcript', 'cut call: a cut logged before this call is another call');
    TestAssertContains_(cutRow(cutLog + '7', cutTx + ' Speaker-: call me tomorrow'), 'Call transcript', 'cut call: a transcript with a result stays');
    TestAssertContains_(cutRow(cutLog + '7', cutTx, '**Client Summary** - **Intent Level**: not interested'), 'Call transcript', 'cut call: an AI verdict keeps it');
    // 2026-12-30 (17:00 email): that call was answered, so the advice must not say "none answered".
    const helloAdvice = function (internal, entries, dials) {
      const r = rmPilotRowWithTranscriptsGs_(['Test RM One', internal, entries.join(' || '), ''], bci);
      return historyDecideGs_(historyEntriesGs_(r[1], ''), 'Test RM One', dials || 0, 0, 0, '2026-12-11 08:00:00', 'Not Updated', new Date('2026-12-12T13:00:00+05:30'));
    };
    const callAt = function (time) { return '2026-12-11 ' + time + ' Phone Other Person [quality 2.20/5]: ' + helloCall; };
    const h2 = helloAdvice('', [callAt('19:19')], 2), h1 = helloAdvice('', [callAt('19:19')], 1), hTwice = helloAdvice('', [callAt('19:19'), callAt('19:19')], 1);
    TestAssertContains_(h2, ', one answered but only a hello was heard', 'hello wording: two dials, one answered: ' + h2);
    TestAssert_(h2.indexOf('none answered') === -1 && h2.indexOf('Not spoken to yet.') !== -1, 'hello wording: not "none answered", still "not spoken to": ' + h2);
    TestAssertContains_(h1, 'Only a hello was heard on the only call (11 Dec).', 'hello wording: the only call: ' + h1);
    TestAssertEqual_(hTwice, h1, 'hello wording: the same call stored twice counts once');
    TestAssertContains_(helloAdvice('Test RM One: [Ringing] Rnr - 2026-12-12 10:00', [callAt('19:19')]), 'one answered but only a hello was heard; last: no answer (12 Dec)', 'hello wording: a later unanswered call is still named');
    TestAssertContains_(helloAdvice('', [callAt('19:19'), callAt('18:05')]), '2 answered but only a hello was heard', 'hello wording: two such calls');
    const talkedFirst = 'Test RM One: [Call Connected] Interested, wants 2 BHK - 2026-12-10 10:00';
    TestAssertContains_(helloAdvice(talkedFirst, [callAt('19:19')]), 'Only a hello was heard on the call since (11 Dec).', 'hello wording: after an earlier talk');
    TestAssertContains_(helloAdvice(talkedFirst + ' | Test RM One: [Ringing] Rnr - 2026-12-12 10:00', [callAt('19:19')]), '2 calls since, one answered but only a hello was heard; last: no answer (12 Dec).', 'hello wording: after an earlier talk, two calls');
    TestAssertContains_(helloAdvice('Test RM One: [Ringing] Rnr - 2026-12-11 10:00 | Test RM One: [Ringing] Rnr - 2026-12-12 10:00', []), 'none answered; last: no answer', 'hello wording: without such a call the text is as before');
    TestAssertEqual_(hiOut(helloCall + ' Speaker-1: हाँ, 2 BHK चाहिए'), 'Requirement Noted (No Status)', 'only hello: a client who answers keeps the requirement');
    TestAssertEqual_(hiOut('Speaker-: Hello Speaker-1: हाँ Speaker-: ' + ask), 'Requirement Noted (No Status)', 'only hello: "yes" is an answer, not a greeting');
    TestAssertEqual_(hiOut('Speaker-1: Hello Speaker-: ' + ask + ' Speaker-: हाँ Speaker-: 2 BHK Speaker-: ok sir'), 'Requirement Noted (No Status)', 'only hello: many turns under one label may hide the client - left alone');
    TestAssertEqual_(hiOut('Speaker-: Hello Speaker-1: Hello Speaker-: ' + ask + ' ' + ask + ' ' + ask + ' ' + ask), 'Requirement Noted (No Status)', 'only hello: a long call is left alone');
    TestAssertEqual_(hiOut('Speaker-: ' + ask), 'Requirement Noted (No Status)', 'only hello: one label only is left alone');
    TestAssertEqual_(hiOut(helloCall, noAi), 'Not Interested', 'only hello: the AI heard a no - that still decides');
    TestAssertEqual_(twice(helloCall, bought), 'Booked Elsewhere', 'only hello: a clear copy of the same call still wins');
    TestAssertContains_(hintOf(withTx), '2 BHK', 'transcripts: facts the customer gave on the call (BHK) reach the suggestion');
    TestAssertEqual_(rmPilotColIndexGs_({ colIndex: { RM: 4 }, headers: ['a', 'RM', ' Call_Transcripts '] }).call_transcripts, 2, 'quality: the transcripts column is found by its header');
    TestAssertEqual_([ago(20), ago(50)].map(function (edited) {
      const r = rmPilotDueReasonGs_(['Opportunity', ago(400), edited], rmPilotColIndexGs_({ colIndex: { current_stage: 0, last_connect_time: 1 }, headers: ['current_stage', 'last_connect_time', 'last_log_updated_at'] }), now);
      return r ? r.label : null; }), [null, 'No update for 2 days'], 'due: an update kept on an older visit entry counts from its edit time');
    TestAssertEqual_(rmPilotColIndexGs_({ colIndex: { RM: 4 }, headers: ['a'] }).call_transcripts, undefined, 'quality: an old-format tab (no transcripts column) still works');
    TestFixture_bind_(TestRP_world_(rows));
    TestAssertEqual_(readLeadsTab_(SpreadsheetApp.getActiveSpreadsheet()).headers.length > 20, true, 'quality: readLeadsTab_ returns the header row');
    const many = []; for (let i = 0; i < 10; i++) many.push('2026-12-0' + (9 - (i % 9)) + ' 10:00 Phone Test RM One [quality ' + (1 + i % 5) + '/5]: t');
    TestAssertEqual_(rmPilotCallQualityGs_(['Test RM One', many.join(' || ')], qci).text, '1.0 → 2.0 → 3.0 → 4.0 → 5.0 → 1.0 → 2.0 → 3.0 → +2 earlier (avg 3.0)', 'quality: long lists are cut, the average covers every call');
    TestAssertEqual_(fu.sections[0].columns.join('|'), 'Lead ID|Stage|Project|Issue|Your Call Quality|Since|Suggested Follow-up', 'follow-up: a Since column');
    TestAssertEqual_(fu.sections[0].rows.map(function (r) { return r[0] + '=' + r[5]; }).join(', '), 'A=On 5 PM list, E=New since 10 AM', 'follow-up: since which list a lead is waiting');
    TestAssertEqual_(fu.kpis.slice(0, 4).map(function (k) { return k.label + ' ' + k.value; }).join(', '),
      'Leads To Action 2, Assigned In Last 48h 0, Cleared From 5 PM List 2 / 3, Cleared From 10 AM List 1 / 2', 'follow-up: how many of each earlier list were cleared');
    TestAssertContains_(fu.subtitle, 'from the 5 PM list 2 of 3 cleared · from the 10 AM list 1 of 2 cleared', 'follow-up: cleared counts in the subtitle');

    // ================= sending =================
    const ss = TestRP_world_(rows);
    TestFixture_bind_(ss);
    const hier = loadRmHierarchyAndEmails_(ss);
    const data = readLeadsTab_(ss);
    let ctx = { data: data, now: now, hierarchyData: hier, ledger: null };  // 09:30 -> the 10 AM slot
    TestAssertContains_(rmPilotSendOneGs_('Test RM Three', ctx), 'nothing sent', 'send: an RM with no leads gets nothing');
    TestAssertEqual_(TestGmailLog_.drafts.length, 0, 'send: no email');
    TestAssertContains_(rmPilotSendOneGs_('Test RM One', ctx), 'preview sent (10 AM): 9 lead(s)', 'send: preview by default');
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'send: one email');
    TestAssertEqual_(TestGmailLog_.drafts[0].to, TEST_EMAIL_PRIMARY_, 'send: the preview goes to the ops address');
    TestAssertContains_(TestGmailLog_.drafts[0].subject, '[PREVIEW] (Test RM One)', 'send: preview subject');
    TestAssertEqual_(rmPilotSendOneGs_('Test RM One', ctx), 'already sent today (10 AM)', 'send: once a day per slot');
    TestAssertContains_(rmPilotSendOneGs_('Test RM One', { data: data, now: now, hierarchyData: hier, ledger: null, slot: '13' }), 'preview sent (1 PM)', 'send: the 1 PM slot is its own send');
    TestAssertContains_(TestGmailLog_.drafts[1].subject, '1 PM Follow-up', 'send: 1 PM subject');
    TestAssertContains_(TestGmailLog_.drafts[1].body, 'On 10 AM list', 'send: the 1 PM email shows leads still waiting from the 10 AM list');
    TestAssertContains_(TestGmailLog_.drafts[1].body, 'Cleared From 10 AM List', 'send: the 1 PM email shows how many were cleared');
    TestGmailLog_.drafts.splice(1, 1);

    PropertiesService.getScriptProperties().setProperty(RM_PILOT_SEND_TO_RM_PROP_, 'yes');
    const chRows = rows.map(function (r) { const c = r.slice(); if (c[H.indexOf('RM')] === 'Test RM One') c[H.indexOf('RM')] = 'Test CH Self'; return c; });
    ctx = { data: { colIndex: colIndex, dataRows: chRows }, now: now, hierarchyData: hier, ledger: null };
    TestAssertContains_(rmPilotSendOneGs_('Test CH Self', ctx), 'sent to the RM', 'live: sent to the RM');
    TestAssertEqual_(TestGmailLog_.drafts[1].to, TEST_EMAIL_CH_, 'live: the RM\'s own address from RM_Hierarchy');
    TestAssert_(TestGmailLog_.drafts[1].subject.indexOf('[PREVIEW]') === -1, 'live: no preview tag');
    TestAssertThrows_(function () { rmPilotSendOneGs_('Test RM NoMail', { data: data, now: now, hierarchyData: hier, ledger: null }); }, 'live: no address -> error (alerted by the caller)');
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_SEND_TO_RM_PROP_, 'no');
    TestAssertEqual_(rmPilotSendsToRmGs_(), false, 'live: any other value is preview');

    // ================= entry point =================
    TestFixture_bind_(TestRP_world_(rows));
    sendRmDailyPilot();
    TestAssertEqual_(TestGmailLog_.drafts.length + TestGmailLog_.sent.length, 0, 'entry: no pilot RM set -> nothing at all');
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_PEOPLE_PROP_, ' Test RM One , ');
    TestAssertEqual_(rmPilotPeopleGs_().join('|'), 'Test RM One', 'people: comma list, trimmed');
    sendRmDailyPilot();
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'entry: one preview');
    sendRmDailyPilot();
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'entry: not again the same day');
    const noLeads = TestRP_world_(rows); delete noLeads._sheets['leads'];
    TestFixture_bind_(noLeads);
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_PEOPLE_PROP_, 'Test RM One');
    let threw = false;
    try { sendRmDailyPilot(); } catch (e) { threw = true; }
    TestAssert_(!threw, 'entry: an unreadable leads tab does not throw');
    TestAssert_(TestGmailLog_.sent.some(function (m) { return /RM pilot report FAILED/.test(m.subject); }), 'entry: ops are alerted');

    // ================= trigger: one one-time trigger, each run books the next slot =================
    const nx = function (iso) { const n = rmPilotNextSlotGs_(at(iso)); return n.slot + '@' + Utilities.formatDate(n.at, 'Asia/Kolkata', 'd HH:mm'); };
    TestAssertEqual_([nx('2026-12-12T08:00:00'), nx('2026-12-12T09:58:00'), nx('2026-12-12T10:02:00'), nx('2026-12-12T16:02:00'), nx('2026-12-12T17:03:00'), nx('2026-12-12T23:59:00')].join(', '),
      '10@12 10:00, 13@12 13:00, 13@12 13:00, 17@12 17:00, 10@13 10:00, 10@13 10:00', 'trigger: the next slot after now (10:00, 13:00, 17:00 IST)');
    ScriptApp = TestMockScriptApp_(['sendRmDailyPilot', 'sendRmPilot17', 'sendAllIssuesEmails', 'sendRmPilotScheduled']);
    setupRmDailyPilotTrigger();
    TestAssertEqual_(ScriptApp._state.deleted.join(','), 'sendRmDailyPilot,sendRmPilot17,sendRmPilotScheduled', 'trigger: setup removes only the pilot\'s own triggers');
    TestAssertEqual_(ScriptApp._state.created.length + '|' + ScriptApp._state.created[0].fnName + '|' + (ScriptApp._state.created[0].afterMs > 0),
      '1|sendRmPilotScheduled|true', 'trigger: exactly one, a one-time trigger');
    ScriptApp = TestMockScriptApp_(['sendRmPilotScheduled', 'sendOvernightMorningEmails']);
    removeRmDailyPilotTrigger();
    TestAssertEqual_(ScriptApp._state.deleted.join(','), 'sendRmPilotScheduled', 'trigger: remove touches only the pilot trigger');
    ScriptApp = TestMockScriptApp_(['sendRmPilotScheduled']);
    TestFixture_bind_(TestRP_world_(rows));
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_PEOPLE_PROP_, 'Test RM One');
    const before = TestGmailLog_.drafts.length;
    sendRmPilotScheduled();
    TestAssertEqual_(ScriptApp._state.created.length + '|' + ScriptApp._state.deleted.join(','), '1|sendRmPilotScheduled', 'scheduled run: books the next slot');
    TestAssertEqual_(TestGmailLog_.drafts.length, before + 1, 'scheduled run: and sends this slot');
    ScriptApp = { getProjectTriggers: function () { throw new Error('trigger service down'); } };
    TestFixture_bind_(TestRP_world_(rows));
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_PEOPLE_PROP_, 'Test RM One');
    sendRmPilotScheduled();
    TestAssert_(TestGmailLog_.sent.some(function (m) { return /could not book the next send/.test(m.subject); }), 'scheduled run: a booking failure alerts ops');
    TestAssertEqual_(TestGmailLog_.drafts.length, 1, 'scheduled run: and still sends this slot');

    // ===== 2026-12-19: the RM pilot usage email (18:30 + send now) =====
    (function () {
      const NOW = new Date('2026-12-19T18:30:00+05:30');
      const at = function (s) { return new Date(s + ':00+05:30'); };
      const led = function (day, lab, t, ids, status) {
        return { job: EMAIL_LEDGER_JOB_RM_PILOT_, status: status || EMAIL_LEDGER_STATUS_.ACCEPTED, bucket_label: 'Test RM One ' + lab, cycle_day: day,
          finished_at: at(t), lead_ids_json: JSON.stringify(ids), region: 'rm' };
      };
      const ledgerRows = [
        led('2026-12-17', '1 PM', '2026-12-17T13:01', ['A', 'B']),
        led('2026-12-18', '5 PM', '2026-12-18T17:02', ['A', 'B', 'C', 'D']),
        led('2026-12-19', '10 AM', '2026-12-19T10:03', ['A', 'B', 'E']),
        led('2026-12-19', '1 PM', '2026-12-19T13:04', ['A', 'E', 'F']),
        led('2026-12-19', '1 PM', '2026-12-19T13:05', ['Z'], EMAIL_LEDGER_STATUS_.FAILED),
        { job: 'morning10', status: EMAIL_LEDGER_STATUS_.ACCEPTED, bucket_label: 'Test RM One 10 AM', cycle_day: '2026-12-19', finished_at: at('2026-12-19T10:00'), lead_ids_json: '["X"]' },
        led('2026-12-19', '1 PM', '2026-12-19T13:06', ['Q']).bucket_label = 'Other RM 1 PM',
      ].filter(function (r) { return typeof r === 'object'; });
      const leads = {
        A: { stage: 'Opportunity', source: 'Google', lastCall: at('2026-12-19T12:00'), lastComment: at('2026-12-19T12:05') },
        E: { stage: 'Suspect', source: 'Meta', lastCall: at('2026-12-19T15:30'), lastComment: null },
      };
      const d = rmPilotUsageDataGs_({ person: 'Test RM One', ledgerRows: ledgerRows, leads: leads, now: NOW });
      TestAssertEqual_(d.cycle.map(function (c) { return c.key + ':' + (c.sent ? c.ids.length : '-'); }).join(','), 's17:4,s10:3,s13:3', 'usage: today\'s cycle (yesterday 5 PM, 10 AM, 1 PM)');
      TestAssertEqual_(d.steps.map(function (x) { return x.cleared + '/' + x.carried + '/' + x.added; }).join(','), '2/2/1,1/2/1', 'usage: cleared / carried / new between the emails');
      TestAssertEqual_(d.latest.label + ':' + d.latest.count, '1 PM:3', 'usage: the latest list is the last ACCEPTED email (a failed one is ignored)');
      TestAssertEqual_(d.rows.map(function (r) { return r.id + ':' + r.streak + ':' + (r.worked ? 'W' : r.inTab ? 'N' : 'X'); }).join(','), 'A:4:N,F:1:X,E:2:W',
        'usage: not touched first (longest streak first), worked = activity after the latest email');
      TestAssertEqual_(d.worked + '/' + d.untouched + '/' + d.notInTab + '/' + d.longStreak, '1/1/1/0', 'usage: the headline counts');
      const r = rmPilotUsageRenderGs_(d, NOW);
      TestAssertContains_(r.subject, 'RM pilot usage - Test RM One - 19 Dec (as of 18:30)', 'usage render: subject');
      TestAssertContains_(r.plainBody, '10 AM -> 1 PM: 1 of 3 cleared, 2 carried forward, 1 new', 'usage render: the 10 -> 1 step');
      TestAssertContains_(r.plainBody, 'A | Opportunity | Google | on 4 email(s) in a row | not touched since (last 19 Dec 12:05)', 'usage render: a not-touched row');
      TestAssertContains_(r.html, 'sendRmPilotUsageReportNow', 'usage html: says how to get it again now');
      TestAssertContains_(rmPilotUsageRenderGs_(rmPilotUsageDataGs_({ person: 'Test RM One', ledgerRows: [], leads: {}, now: NOW }), NOW).plainBody, 'No pilot email has been sent yet.', 'usage: nothing sent -> says so, no crash');
      // closing is work; a moved claim or a closure by the CRM is not, and is not "not touched" either
      const closedRow = function (reason, t) { return { stage: 'Not Updated', source: 'Meta', lastCall: null, lastComment: null, own: { 'test rm one': { at: null, call: null, closed: { at: at(t), byCrm: RM_PILOT_CRM_CLOSED_RE_.test(reason) } } } }; };
      const dc = rmPilotUsageDataGs_({ person: 'Test RM One', ledgerRows: ledgerRows, now: NOW,
        leads: { A: closedRow('Not Enquired', '2026-12-19T13:25'), E: closedRow('Moved claim', '2026-12-19T13:30'), F: closedRow('Low Budget', '2026-12-19T12:58') } });
      TestAssertEqual_([dc.worked, dc.untouched, dc.gone, dc.longStreak], [2, 0, 1, 0], 'usage: closed by the RM = worked, also just before the email went out; moved away = neither');
      const rc = rmPilotUsageRenderGs_(dc, NOW);
      TestAssertContains_(rc.plainBody, 'in a row | closed 19 Dec 13:25', 'usage render: says when it was closed');
      TestAssertContains_(rc.plainBody, '1 moved to another RM or closed by the CRM', 'usage render: the moved one in the headline');
      TestAssertContains_(rc.html, '>Closed 19 Dec 13:25<', 'usage html: closed');
      TestAssertEqual_(['Moved claim', 'The lead has not been converted into an opportunity within 7 days', 'Closing this lead as 4 distribution present', 'Closed lead as 4 users', 'Not Enquired', 'Ringing', 'Closed by client'].map(function (x) { return RM_PILOT_CRM_CLOSED_RE_.test(x); }),
        [true, true, true, true, false, false, false], 'usage: which closing reasons the CRM writes itself');
      const own = function (o) { return Object.assign({ stage: 'Suspect', source: 'Meta', lastCall: null, lastComment: null }, o); };
      TestAssertEqual_(rmPilotUsageDataGs_({ person: 'Test RM One', ledgerRows: ledgerRows, now: NOW, leads: { A: own({ own: { 'test rm one': { call: at('2026-12-19T14:00'), closed: null } } }), E: own({ own: { 'test rm two': { call: at('2026-12-19T14:00'), closed: null } } }) } }).worked, 1,
        'usage: the RM\'s own call without a comment counts, another RM\'s does not');
      // the same from the real leads tab and the real ledger
      const HU = TestFixture_leadsHeader_().concat(['lead_closed_at', 'last_rm_call_at']);
      const world = TestRP_world_([]);
      world._sheets['leads'] = TestMockSheet_('leads', [HU.map(function () { return ''; }), HU].concat([
        { lead_id: 'A', current_stage: 'Not Updated', lead_assigned_at: '2026-12-16 18:42:00', lead_closing_reason: 'Not Enquired', lead_closed_at: '2026-12-19 13:25:41' },
        { lead_id: 'E', current_stage: 'Suspect', lead_assigned_at: '2026-12-16 18:42:00', lead_closing_reason: 'Moved claim', lead_closed_at: '2026-12-19 13:30:00' },
        { lead_id: 'F', current_stage: 'Suspect', lead_assigned_at: '2026-12-16 18:42:00', last_rm_call_at: '2026-12-19 15:00:00' },
      ].map(function (o) { return TestFixture_leadRow_(HU, Object.assign({ last_connect: '', last_connect_time: '', internal_status_comments: '', stage_comments: '' }, o)); })));
      world._sheets[EMAIL_LEDGER_SHEET_] = TestMockSheet_(EMAIL_LEDGER_SHEET_, [EMAIL_LEDGER_HEADERS_, EMAIL_LEDGER_HEADERS_.map(function (h) { const v = ledgerRows[3][h]; return v === undefined ? '' : v; })]);
      PropertiesService.getScriptProperties().setProperty(RM_PILOT_PEOPLE_PROP_, 'Test RM One');
      const real = buildRmPilotUsageReportsGs_(world, NOW)[0].data;
      TestAssertEqual_(real.rows.map(function (x) { return x.id + ':' + (x.worked ? 'W' : x.gone ? 'G' : x.inTab ? 'N' : 'X'); }).sort().join(','), 'A:W,E:G,F:W', 'usage: read from the leads tab - closed, moved, called without a comment');

      const lc = rmPilotLastCommentAtGs_('2026-12-17 10:13 RM: called || 2026-12-19 09:05 RM: busy || 2026-12-18 22:00 x');
      TestAssertEqual_(lc && lc.toISOString(), '2026-12-19T03:35:00.000Z', 'usage: the latest dated comment (IST)');
      TestAssertEqual_(rmPilotLastCommentAtGs_('no dates'), null, 'usage: no dated comment -> null');
    })();
    TestFixture_bind_(TestRP_world_(rows));
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_PEOPLE_PROP_, 'Test RM One');
    const mailsBefore = TestGmailLog_.sent.length + TestGmailLog_.drafts.length;
    const usage = sendRmPilotUsageReport_({ force: true });
    TestAssertEqual_(usage.length, 1, 'usage send: one email per pilot RM');
    TestAssertEqual_(TestGmailLog_.sent.length + TestGmailLog_.drafts.length, mailsBefore + 1, 'usage send: the email goes out (test address only)');
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_PEOPLE_PROP_, '');
    TestAssertEqual_(sendRmPilotUsageReport_({ force: true }).length, 0, 'usage send: no pilot people -> nothing sent');

    TestAssertOnlyTestEmails_();
  } finally {
    TEST_MODE_OVERRIDE_EMAIL_ = '';
    TestEnv_tearDown_();
  }
  return TestResults_;
}

function runRmDailyPilotTestsNow() { runRmDailyPilotTests_(); }
