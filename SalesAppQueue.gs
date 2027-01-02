/**
 * SalesAppQueue.gs - prepares the RM / TL app's to-do list (sales-app/, Phase 1, 2026-12-29).
 *
 * The app is a SEPARATE Apps Script project on purpose. A web app lets anyone who can open it call every public function of its own
 * project, and this project's public functions send emails and change tabs. So this file, which needs the shared lead rules, runs here
 * and writes the App_Queue tab; the app only reads that tab.
 *
 * To add or change a to-do rule: salesAppDueReasonGs_. To add a field to the cards: SALES_APP_QUEUE_HEADERS_ + salesAppQueueRowGs_.
 * Who may read whose history on a client: SalesAppHistory.gs. Planned and proposed activities: SalesAppActivities.gs. The daily KPI history lives in SalesAppKpi.gs. Nothing here sends an email or changes an existing tab.
 */

// Read-only helper FIRST in the file (the editor's Run button can run the previously selected function). Writes nothing.
function showSalesAppQueueNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const built = salesAppBuildQueueGs_(readLeadsTab_(ss), loadRmHierarchyAndEmails_(ss), new Date());
  Logger.log('Open leads: ' + built.leads.length + ' | due: ' + built.leads.filter(function (l) { return l.due; }).length +
    ' | same client open twice or more: ' + salesAppSharedClientsGs_(built.leads) + ' | totals kept from managers (another team): ' + built.leads.filter(function (l) { return l.hide_totals; }).length +
    ' | RMs: ' + new Set(built.leads.map(function (l) { return l.rm_key; })).size + ' | suggestions left out for time: ' + built.withoutFollowup);
}

// Open leads whose client is in the list more than once.
function salesAppSharedClientsGs_(leads) {
  const n = {};
  leads.forEach(function (l) { n[l.client_key] = (n[l.client_key] || 0) + 1; });
  return leads.filter(function (l) { return n[l.client_key] > 1; }).length;
}

const SALES_APP_QUEUE_SHEET_ = 'App_Queue';
// The managers (TL, TM, RH or CH) whose teams are in the app, everyone below them included. Everyone else's leads are left out. [] = every team (owner, 2027-01-02).
// Same list as SA_TLS_ in sales-app/Config.gs. Who may sign in is decided there (SA_OPEN_TEAMS_ and the app's property SALES_APP_TEAMS), not here.
const SALES_APP_TLS_ = [];
const SALES_APP_QUEUE_HEADERS_ = ['built_at', 'rm_key', 'rm', 'lead_id', 'project', 'region', 'source', 'stage', 'stage_rank', 'issue', 'issue_rank',
  'due', 'urgent', 'calls', 'contact', 'assigned_at', 'last_touch_at', 'followup_at', 'suggestion',
  // data_at: when the CRM data was imported. issue_since: since when this issue has been listed without a break. The next three are about the RM's own
  // CRM entries. The app sends team_suggestion and cp_flag to managers only.
  'data_at', 'issue_since', 'own_updates', 'own_last_at', 'shared', 'team_suggestion', 'cp_flag',
  // SalesAppHistory.gs. hide_totals: the calls, contact and last activity include another team, so managers do not get them.
  'client_key', 'hide_totals', 'own_history', 'closed_history',
  // assigned: true when the CRM has the lead assigned to this RM (everyone sees it); empty when the import does not say. holders: how many RMs have
  // the lead open while nobody is assigned to it, else empty (managers only).
  'assigned', 'holders',
  // SalesAppActivities.gs: the visits arranged and the ones only proposed, for the RM and for the managers above.
  'own_plans', 'team_plans',
  // The client's name as the CRM has it (owner, 2026-12-31).
  'client_name',
  // What of the lead was not read yet ('comments 3 of 5'), else empty: such a lead has no issue, advice or activity (owner, 2026-12-31).
  'not_read',
  // The RM's newest CRM entry or call, for a team reminder (salesAppRemindersOverGs_).
  'own_work_at',
  // how many rows this list has: Google writes a long list in parts, and the app does not use one that is not all there yet (2027-01-02).
  'build_rows'];
const SALES_APP_FOLLOWUP_PASSED_ = 'Follow-up date passed';
// Listed, but not flashed: these are not one missed action the RM can clear at once.
const SALES_APP_NOT_URGENT_ = ['Inactive-RM Lead Added', "Behind on Today's Calls", 'Stuck 48h+'];
const SALES_APP_FOLLOWUP_BUDGET_MS_ = 4 * 60 * 1000; // stop writing suggestions after this long, so the run always finishes
const SALES_APP_FIRST_HOUR_ = 8, SALES_APP_LAST_HOUR_ = 21; // IST; no builds at night
const SALES_APP_SHRINK_WAIT_MS_ = 2 * 36e5; // see salesAppShrunkGs_

// The key both projects use for one person: the RM_Hierarchy name when the lead's RM name resolves to one (same rules as
// lookupRmChain_), else the name as written. Twin of saKey_ (sales-app/Access.gs) for the normalising. Pure.
function salesAppRmKeyGs_(rmName, knownKeys) {
  const own = normPersonName_(rmName);
  if (knownKeys[own]) return own;
  const stripped = normPersonName_(stripRoleSuffix_(rmName));
  return stripped && knownKeys[stripped] ? stripped : own;
}

// { rm_key: true } of the TLs named and everyone whose RM_Hierarchy row names one of them; null = no limit. Pure.
function salesAppTeamKeysGs_(byRmNameLower, tls) {
  if (!tls.length) return null;
  const heads = {}, out = {};
  tls.forEach(function (n) { heads[normPersonName_(n)] = out[normPersonName_(n)] = true; });
  Object.keys(byRmNameLower).forEach(function (n) {
    const r = byRmNameLower[n];
    if ([r.tl, r.tm, r.rh, r.ch].some(function (m) { return m && heads[normPersonName_(m)]; })) out[normPersonName_(n)] = true;
  });
  return out;
}

// Newest of the last comment, last call, last edit of the newest entry and assignment, or null: the same rule as the RM email. Pure.
function salesAppLastTouchGs_(row, colIndex) {
  return rmPilotLastUpdateGs_(row, colIndex);
}

// ---- What the RM did, and what others did (owner, 2026-12-29) ----
// "An RM only needs to understand what they have done": the RM's next step is built from the RM's own comments and calls. The advice from everybody's
// history goes to the manager only (team_suggestion), and only as far as SalesAppHistory.gs lets that manager read it.
function salesAppOwnHistoryGs_(row, colIndex, rmKey, knownKeys, alsoWithOthers) {
  return salesAppOnlyByGs_(row, colIndex, function (name) { return salesAppRmKeyGs_(name, knownKeys) === rmKey; }, alsoWithOthers);
}
// { row: a copy holding only the entries of people `mine(name, bareStage)` accepts, others: true when someone else also logged or called, updates,
// lastAt: 'YYYY-MM-DD HH:mm' }. A nameless entry counts as accepted. On a lead others worked on, figures that cannot be told apart by person are
// blanked, never guessed. bareStage: a stage change without a note.
// alsoWithOthers: somebody else has the lead too, even if they logged nothing: the CRM counts calls per lead, not per RM, so theirs are in it. Pure.
function salesAppOnlyByGs_(row, colIndex, mine, alsoWithOthers) {
  const copy = row.slice();
  const cell = function (k) { return String(getVal_(row, colIndex, k) || ''); };
  const set = function (k, v) { if (colIndex[k] !== undefined && colIndex[k] !== -1) copy[colIndex[k]] = v; };
  let others = !!alsoWithOthers, updates = 0, lastAt = '';
  ['internal_status_comments', 'stage_comments'].forEach(function (k) {
    set(k, cell(k).split('|').map(function (e) { return e.trim(); }).filter(function (e) {
      if (!e) return false;
      const name = /^([^:]{1,60}):/.exec(e);
      if (name && !/\d{4}-\d{2}-\d{2}/.test(name[1]) && !mine(name[1], k === 'stage_comments' && e.indexOf(' / ') === -1)) { others = true; return false; }
      const at = /(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*$/.exec(e);
      if (at) { updates++; if (at[1] > lastAt) lastAt = at[1]; }
      return true;
    }).join(' | '));
  });
  const calls = cell('call_transcripts').split(' || ').filter(Boolean).map(function (e) {
    const m = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} (?:Phone|Dialer) (.+?)(?: \[quality \d+(?:\.\d+)?\/5\])?: /.exec(e);
    return { text: e, mine: !!m && mine(m[1].replace(/:/g, ' ').trim()) };
  });
  if (calls.some(function (c) { return !c.mine; })) others = true;
  set('call_transcripts', calls.filter(function (c) { return c.mine; }).map(function (c) { return c.text; }).join(' || '));
  if (others) {
    ['last_comment', 'last_connect', 'call_attempts', 'call_count', 'duration', 'last_visit_status', 'last_visit_date'].forEach(function (k) { set(k, ''); });
    set('last_connect_time', lastAt);
    if (!(calls.length && calls[0].mine)) ['last_call_summary', 'last_opp_intent', 'last_visit_intent'].forEach(function (k) { set(k, ''); }); // about the newest call
  }
  return { row: copy, others: others, updates: updates, lastAt: lastAt };
}
const SALES_APP_NOTHING_OWN_ = 'Call the client now and log what they said in the CRM.';
function salesAppOwnSuggestionGs_(own, colIndex, now) {
  if (own.others) { // the usual no-comment advice speaks of calls, and on a shared lead those may be someone else's
    const all = rmPilotRowWithTranscriptsGs_(own.row, colIndex);
    if (!historyEntriesGs_(getVal_(all, colIndex, 'internal_status_comments'), getVal_(all, colIndex, 'stage_comments')).length) return SALES_APP_NOTHING_OWN_;
  }
  return String(overnightFollowupHintGs_(own.row, colIndex, now, undefined) || '');
}

// ---- Possible channel partner (owner, 2026-12-29) ----
// For the manager only, and always as something to check: { client key: [{ id: lead, by: who noted it ('' = a closing reason), at, text }] }. Looks through
// every lead of the client that the import has, at written comments and closing reasons. Not at call transcripts: "broker" there is mostly small talk.
// Which of them a manager may see: salesAppAddHistoryGs_. Pure.
function salesAppClientKeyGs_(row, colIndex) {
  return String(getVal_(row, colIndex, 'client_id') || '').trim() || 'l:' + String(getVal_(row, colIndex, 'lead_id') || '').trim();
}
function salesAppCpSignsGs_(rows, colIndex, clientKeys, knownKeys) {
  const found = {};
  rows.forEach(function (row) {
    const key = salesAppClientKeyGs_(row, colIndex);
    if (!clientKeys[key]) return;
    const id = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    const add = function (at, by, text) { (found[key] = found[key] || []).push({ id: id, by: by, at: at, text: text }); };
    ['internal_status_comments', 'stage_comments'].forEach(function (k) {
      String(getVal_(row, colIndex, k) || '').split('|').forEach(function (e) {
        const m = /^\s*([^:]{1,60}):\s*(.*?)\s*-\s*(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}\s*$/.exec(e);
        if (!m || !/cp|brok|partn|advis/i.test(m[2]) || /\b(not|isn'?t|no)\s+(an?\s+|the\s+)?(cp|broker|channel)/i.test(m[2])) return;
        if (inferOutcomeGs_(m[2]) === 'Channel Partner / Broker Lead') add(m[3], salesAppRmKeyGs_(m[1], knownKeys), 'Noted on lead ' + id + ' by ' + m[1].trim() + ', ' + historyShortDateGs_(m[3]) + '.');
      });
    });
    ['closing_reason', 'lead_closing_reason'].forEach(function (k) {
      if (/channel partner|\bcp\b|\bbroker\b/i.test(String(getVal_(row, colIndex, k) || ''))) {
        add('', '', 'Closing reason of lead ' + id + ' (' + String(getVal_(row, colIndex, 'RM') || '').trim() + ').');
      }
    });
  });
  return found;
}

// ---- When the data is from, and since when an issue is there ----
// The leads import stamps every refresh (refreshed_at); an import without it counts as read now. Pure.
function salesAppDataAtGs_(data, now) {
  const col = leadsPartHeadsGs_(data.headers).indexOf('refreshed_at');
  const row = (data.dataRows || []).concat(data.pipelineRows || [])[0];
  return (col !== -1 && row && parseSlaDateGs_(row[col])) || now;
}
// "No update for 30 hours" and "... for 2 days" are one issue. Twin of saIssueKind_ (sales-app/Alerts.gs).
function salesAppIssueKindGs_(issue) { return String(issue || '').replace(/^(No update for).*/, '$1'); }
// An issue keeps its start time while every list in between had it, so the app can tell "never fixed" from "fixed, then back". previous:
// { 'rm_key|lead_id': { issue, since } } of the last list. Pure.
function salesAppIssueSinceGs_(leads, previous, now) {
  leads.forEach(function (l) {
    const p = previous[l.rm_key + '|' + l.lead_id];
    l.issue_since = !l.issue ? '' : p && p.since && salesAppIssueKindGs_(p.issue) === salesAppIssueKindGs_(l.issue) ? p.since : istFormatGs_(now, 'yyyy-MM-dd HH:mm');
  });
}
function salesAppPreviousIssuesGs_(ss) {
  const sheet = ss.getSheetByName(SALES_APP_QUEUE_SHEET_);
  const last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return {};
  const values = sheet.getRange(1, 1, last, sheet.getLastColumn()).getValues();
  const at = function (h) { return values[0].indexOf(h); };
  if (at('issue_since') === -1) return {};
  const out = {};
  values.slice(1).forEach(function (r) {
    const since = r[at('issue_since')];
    out[r[at('rm_key')] + '|' + String(r[at('lead_id')]).replace(/^'/, '')] = { issue: String(r[at('issue')]), since: since instanceof Date ? istFormatGs_(since, 'yyyy-MM-dd HH:mm') : String(since || '') };
  });
  return out;
}

// Has anyone reached the client? call_count = calls on this lead that connected (leads import). A blank count is Unknown, never a guess. Pure.
function salesAppContactGs_(row, colIndex, calls) {
  if (!calls) return 'Not called';
  const connected = getVal_(row, colIndex, 'call_count');
  if (connected === '' || connected === null || connected === undefined || isNaN(Number(connected))) return 'Unknown';
  return Number(connected) > 0 ? 'Connected' : 'Not connected';
}

// Hours between two moments that fall in the working day, 9 AM to 7 PM IST (WORK_START_HOUR_ / WORK_END_HOUR_), every day of the week. Pure.
function salesAppWorkHoursGs_(from, to) {
  const day = 864e5, ist = 5.5 * 36e5, a = from.getTime() + ist, b = to.getTime() + ist;
  const upTo = function (t) { // working time from the epoch to t
    const d = Math.floor(t / day);
    return d * (WORK_END_HOUR_ - WORK_START_HOUR_) * 36e5 + Math.min(Math.max(t - d * day - WORK_START_HOUR_ * 36e5, 0), (WORK_END_HOUR_ - WORK_START_HOUR_) * 36e5);
  };
  return b > a ? (upTo(b) - upTo(a)) / 36e5 : 0;
}
// The emails' checks (computeSlaFlags_) with the app's clock (owner, 2027-01-02): the 3-hour and 4-hour limits count working hours only, so a lead
// taken at 8 PM is not late when the office opens, and the RM's own call starts them again, with or without a comment. The 24-hour and 48-hour limits
// are as before. It only takes reasons away, never adds one; the emails keep their own rule. Returns a copy. Pure.
function salesAppFlagsGs_(row, colIndex, now, flags) {
  const given = parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at'));
  if (!flags.isOpenLead || !given) return flags;
  const called = parseSlaDateGs_(getVal_(row, colIndex, 'last_rm_call_at'));
  const comment = latestCommentTimestamp_(getVal_(row, colIndex, 'internal_status_comments'), getVal_(row, colIndex, 'stage_comments'));
  const connect = parseSlaDateGs_(getVal_(row, colIndex, 'last_connect_time'));
  const newest = function (list) { return new Date(Math.max.apply(null, list.filter(Boolean).map(function (d) { return d.getTime(); }))); };
  const out = Object.assign({}, flags), past = salesAppWorkHoursGs_(given, now) >= LEAD_GRACE_HOURS_;
  out.pastGrace = past;
  out.isNotUpdated = flags.isNotUpdated && salesAppWorkHoursGs_(newest([given, called]), now) >= LEAD_GRACE_HOURS_;
  out.followupOverdue = flags.followupOverdue && past &&
    salesAppWorkHoursGs_(comment || connect || called ? newest([comment, connect, called]) : given, now) > FOLLOWUP_REVIEW_HOURS_;
  out.underCalledToday = flags.underCalledToday && past;
  return out;
}

// Why an OPEN lead is on the to-do list, or null: { label, rank }. Below Opportunity: the emails' checks and priority, on the app's clock
// (salesAppFlagsGs_). Opportunity and above: nothing logged for 24 hours. Otherwise: the CRM follow-up date has passed. Pure.
function salesAppDueReasonGs_(row, colIndex, now, flags) {
  const isOpp = isOppOrAbove_(getVal_(row, colIndex, 'current_stage'), getVal_(row, colIndex, 'closing_reason'), getVal_(row, colIndex, 'lead_closing_reason'));
  if (!isOpp) {
    const issue = primaryIssueGs_(flags);
    if (issue) return { label: issue.label, rank: ISSUE_PRIORITY_GS_.indexOf(issue) };
  } else {
    const last = salesAppLastTouchGs_(row, colIndex);
    const hours = last ? (now.getTime() - last.getTime()) / 36e5 : 0;
    if (hours >= RM_PILOT_NO_UPDATE_HOURS_) return { label: 'No update for ' + rmPilotAgeTextGs_(hours), rank: ISSUE_PRIORITY_GS_.length };
  }
  if (salesAppFollowupPassedGs_(row, colIndex, now)) return { label: SALES_APP_FOLLOWUP_PASSED_, rank: ISSUE_PRIORITY_GS_.length + 1 };
  return null;
}
// The CRM follow-up date, or null. One from before the RM was given the lead was set by an earlier RM and is over: it counts as none, so a lead
// handed over today is not overdue on arrival and the normal limits run from the hand-over (owner, 2027-01-02). Pure.
function salesAppFollowupAtGs_(row, colIndex) {
  const at = parseSlaDateGs_(getVal_(row, colIndex, 'next_followup_at')), given = parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at'));
  return at && !(given && at < given) ? at : null;
}
function salesAppFollowupPassedGs_(row, colIndex, now) {
  const at = salesAppFollowupAtGs_(row, colIndex);
  return !!at && istDayKeyGs_(at) < istDayKeyGs_(now);
}

// ---- Whose lead it is now (owner, 2026-12-29: "I only want the lead with its current RM in the app, but I need all in the Sheet") ----
// The import has a row for every RM who claimed a lead, and crm_assigned_rm = who the CRM has it assigned to now. { list: the rows for the to-do list,
// added: rows made here }. A lead that is assigned is listed for that RM only: the open rows of the others are left out, and when the RM has no row of
// their own, the newest open one is copied to their name. Left as they are: a lead with nobody assigned (or someone who left: the column is blank), one
// the assigned RM has closed, closed rows, and an import without the column. Changes nothing in `rows`. Pure.
function salesAppCurrentRmRowsGs_(rows, colIndex, knownKeys) {
  if (colIndex.crm_assigned_rm === undefined) return { list: rows, added: [] };
  const byId = {}, drop = new Set(), added = [];
  rows.forEach(function (row) {
    const id = String(getVal_(row, colIndex, 'lead_id') || '').trim(), rm = String(getVal_(row, colIndex, 'RM') || '').trim();
    if (id && rm) (byId[id] = byId[id] || []).push({ row: row, key: salesAppRmKeyGs_(rm, knownKeys), at: parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at')), open: !rmPilotIsClosedGs_(row, colIndex) });
  });
  const newest = function (list) { return list.reduce(function (a, b) { return !a || (b.at && (!a.at || b.at > a.at)) ? b : a; }, null); };
  Object.keys(byId).forEach(function (id) {
    const all = byId[id], name = all.map(function (x) { return String(getVal_(x.row, colIndex, 'crm_assigned_rm') || '').trim(); }).filter(Boolean)[0];
    if (!name) return;
    const key = salesAppRmKeyGs_(name, knownKeys), own = newest(all.filter(function (x) { return x.key === key; }));
    const others = all.filter(function (x) { return x.key !== key && x.open; });
    if (!others.length || (own && !own.open)) return;
    others.forEach(function (x) { drop.add(x.row); });
    if (!own) added.push(salesAppRowForRmGs_(newest(others).row, colIndex, name));
  });
  return { list: rows.filter(function (r) { return !drop.has(r); }).concat(added), added: added };
}
// A copy of a lead's row under another RM's name. The column is blank for people who left, so this RM is active. Pure.
function salesAppRowForRmGs_(row, colIndex, name) {
  const copy = row.slice();
  [['RM', name], ['TL', ''], ['rm_is_active', true]].forEach(function (p) { if (colIndex[p[0]] !== undefined && colIndex[p[0]] !== -1) copy[colIndex[p[0]]] = p[1]; });
  if (SLA_CALL_GROUP_BY_ROW_.has(row)) SLA_CALL_GROUP_BY_ROW_.set(copy, SLA_CALL_GROUP_BY_ROW_.get(row)); // the client's call total goes with the row
  return copy;
}

// One lead per RM (its newest copy), from the 7-day rows and the Opportunity+ pipeline rows. Pure.
function salesAppNewestCopiesGs_(data, colIndex, knownKeys, team) {
  const byKey = {};
  const take = function (row, sevenDay) {
    const rm = String(getVal_(row, colIndex, 'RM') || '').trim();
    const id = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!rm || !id) return;
    const rmKey = salesAppRmKeyGs_(rm, knownKeys);
    if (team && !team[rmKey]) return;
    const at = parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at'));
    const prev = byKey[rmKey + '|' + id];
    if (prev && !(at && (!prev.at || at > prev.at))) return;
    byKey[rmKey + '|' + id] = { row: row, at: at, rm: rm, rmKey: rmKey, id: id, sevenDay: sevenDay };
  };
  (data.dataRows || []).forEach(function (r) { take(r, true); });
  (data.pipelineRows || []).forEach(function (r) { take(r, false); });
  return Object.keys(byKey).map(function (k) { return byKey[k]; });
}

// { leads: open leads for App_Queue, most urgent first; facts: one per lead (open or closed) for the KPIs; withoutFollowup }.
// opts.budgetMs, opts.tls: tests. Reads nothing but its arguments.
function salesAppBuildQueueGs_(data, hierarchy, now, opts) {
  const colIndex = salesAppColIndexGs_(data);
  const knownKeys = {};
  const byRmNameLower = (hierarchy && hierarchy.byRmNameLower) || {};
  Object.keys(byRmNameLower).forEach(function (n) { knownKeys[normPersonName_(n)] = true; });
  const team = salesAppTeamKeysGs_(byRmNameLower, (opts && opts.tls) || SALES_APP_TLS_);
  const dayStart = new Date(istDayKeyGs_(now) + 'T00:00:00+05:30');
  const leads = [], facts = [], dataAt = salesAppDataAtGs_(data, now);
  const current7 = salesAppCurrentRmRowsGs_(data.dataRows || [], colIndex, knownKeys), currentPipe = salesAppCurrentRmRowsGs_(data.pipelineRows || [], colIndex, knownKeys);
  salesAppNewestCopiesGs_({ dataRows: current7.list, pipelineRows: currentPipe.list }, colIndex, knownKeys, team).forEach(function (c) {
    const stage = getVal_(c.row, colIndex, 'current_stage');
    const open = !rmPilotIsClosedGs_(c.row, colIndex);
    const isOpp = isOppOrAbove_(stage, getVal_(c.row, colIndex, 'closing_reason'), getVal_(c.row, colIndex, 'lead_closing_reason'));
    const flags = salesAppFlagsGs_(c.row, colIndex, now, computeSlaFlags_(c.row, colIndex, now, null));
    const notRead = String(getVal_(c.row, colIndex, LEADS_UNREAD_COLUMN_GS_) || '');
    const reason = open && !notRead ? salesAppDueReasonGs_(c.row, colIndex, now, flags) : null;
    const urgent = !!reason && SALES_APP_NOT_URGENT_.indexOf(reason.label) === -1;
    const nextAt = salesAppFollowupAtGs_(c.row, colIndex);
    const visits = {};
    rmPilotActivitiesOfRowGs_(c.row, colIndex, dayStart).forEach(function (a) { visits[a.activity] = true; });
    facts.push({
      rm_key: c.rmKey, rm: c.rm, open: open, due: !!reason,
      urgent: urgent && !(nextAt && nextAt > now), // as the app counts it: a follow-up still to come is not overdue (saPlanned_, sales-app/Queue.gs)
      opp: isOpp, sevenDay: c.sevenDay,
      notUpdated: flags.isNotUpdated && !notRead, followupPassed: open && !notRead && salesAppFollowupPassedGs_(c.row, colIndex, now),
      callsJudged: flags.isOpenLead && !notRead && !!c.at && flags.pastGrace === true, callsBehind: flags.underCalledToday,
      visitsToday: Object.keys(visits).length,
    });
    if (!open) return;
    const lastTouch = salesAppLastTouchGs_(c.row, colIndex);
    const own = salesAppOwnHistoryGs_(c.row, colIndex, c.rmKey, knownKeys);
    const calls = Math.max((SLA_CALL_GROUP_BY_ROW_.get(c.row) || { total: 0 }).total, Number(getVal_(c.row, colIndex, 'call_attempts')) || 0);
    leads.push({
      not_read: notRead, row: c.row, rm_key: c.rmKey, rm: c.rm, lead_id: c.id, client_name: String(getVal_(c.row, colIndex, 'client') || '').replace(/\s+/g, ' ').trim(),
      project: String(getVal_(c.row, colIndex, 'project') || '').trim(), region: String(getVal_(c.row, colIndex, 'region') || '').trim(),
      source: teamOtherSourceLabelGs_(String(getVal_(c.row, colIndex, 'group_source') || '').trim(), ''),
      stage: overnightStatusLabelGs_(String(stage || '').trim()), stage_rank: rmPilotStageRankGs_(stage),
      issue: reason ? reason.label : '', issue_rank: reason ? reason.rank : 99, due: !!reason, urgent: urgent,
      calls: calls, contact: salesAppContactGs_(c.row, colIndex, calls),
      assigned_at: c.at, last_touch_at: lastTouch, followup_at: salesAppFollowupAtGs_(c.row, colIndex), suggestion: '',
      data_at: dataAt, issue_since: '', own: own, own_updates: own.updates, own_last_at: own.lastAt, own_work_at: [own.lastAt, salesAppCellGs_(parseSlaDateGs_(getVal_(c.row, colIndex, 'last_rm_call_at')))].sort()[1], shared: own.others, team_suggestion: '', cp_flag: '',
    });
  });
  // The history still knows every RM with an open claim, so nobody gets to read more than before.
  salesAppAddHistoryGs_(leads, (data.dataRows || []).concat(data.pipelineRows || [], current7.added, currentPipe.added), colIndex, byRmNameLower, knownKeys);
  salesAppAddPlansGs_(leads, colIndex, byRmNameLower, knownKeys, now);
  leads.forEach(function (l) { if (l.not_read) l.cp_flag = l.own_plans = l.team_plans = ''; });
  leads.sort(function (a, b) {
    return (b.urgent - a.urgent) || (b.due - a.due) || a.stage_rank - b.stage_rank || a.issue_rank - b.issue_rank || a.lead_id.localeCompare(b.lead_id);
  });
  return { leads: leads, facts: facts, withoutFollowup: salesAppAddSuggestionsGs_(leads, colIndex, now, opts) };
}

// The Suggested Follow-up on every due lead (suggestion: from the RM's own history; team_suggestion: the same advice from all the managers above may read), most urgent first, until the time budget runs out. Returns how many got none.
function salesAppAddSuggestionsGs_(leads, colIndex, now, opts) {
  const budget = opts && opts.budgetMs !== undefined ? opts.budgetMs : SALES_APP_FOLLOWUP_BUDGET_MS_;
  const started = Date.now();
  let left = 0;
  leads.forEach(function (l) {
    if (!l.due) return;
    if (Date.now() - started >= budget) { left++; return; }
    l.team_suggestion = salesAppOwnSuggestionGs_({ row: l.managerRow, others: l.hide_totals }, colIndex, now);
    l.suggestion = l.own.others ? salesAppOwnSuggestionGs_(l.own, colIndex, now) : l.team_suggestion;
  });
  return left;
}

// ---- Writing the tab ----
// Text that starts like a formula is stored as text. Pure.
function salesAppCellGs_(v) {
  if (v instanceof Date) return istFormatGs_(v, 'yyyy-MM-dd HH:mm');
  if (v === null || v === undefined) return '';
  return typeof v === 'string' && /^[=+\-@']/.test(v) ? "'" + v : v;
}
function salesAppQueueRowGs_(lead, builtAt, rows) {
  return SALES_APP_QUEUE_HEADERS_.map(function (h) { return h === 'built_at' ? builtAt : h === 'build_rows' ? rows : salesAppCellGs_(lead[h]); });
}
// The tab, created with its header when missing, with room for `rowsNeeded` rows. Shared with SalesAppKpi.gs.
function salesAppSheetGs_(ss, name, headers, rowsNeeded) {
  const sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  const short = rowsNeeded - sheet.getMaxRows();
  if (short > 0) sheet.insertRowsAfter(sheet.getMaxRows(), short);
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  sheet.setFrozenRows(1);
  return sheet;
}
// Writes over the old list, then clears what is left below. Every row carries built_at and the app keeps only the first row's
// build, and only when all of its build_rows rows are there, so a page opened while this runs never shows a mix or a part.
function salesAppWriteQueueGs_(ss, leads, now) {
  const width = SALES_APP_QUEUE_HEADERS_.length;
  const sheet = salesAppSheetGs_(ss, SALES_APP_QUEUE_SHEET_, SALES_APP_QUEUE_HEADERS_, leads.length + 1);
  const oldLast = sheet.getLastRow();
  const builtAt = istFormatGs_(now, 'yyyy-MM-dd HH:mm:ss');
  const range = sheet.getRange(2, 1, leads.length, width);
  range.setNumberFormat('@'); // keep ids and times as plain text
  range.setValues(leads.map(function (l) { return salesAppQueueRowGs_(l, builtAt, leads.length); }));
  if (oldLast > leads.length + 1) sheet.getRange(leads.length + 2, 1, oldLast - leads.length - 1, width).clearContent();
}

// ---- Running it ----
// true when the tab holds more than twice as many leads and is under 2 hours old: the leads import is probably part-way through writing. After
// 2 hours the short list is taken as real. Automatic builds only.
function salesAppShrunkGs_(ss, count, now) {
  const sheet = ss.getSheetByName(SALES_APP_QUEUE_SHEET_);
  const old = sheet ? sheet.getLastRow() - 1 : 0;
  if (old <= count * 2) return false;
  const builtAt = parseSlaDateGs_(sheet.getRange(2, 1, 1, 1).getValues()[0][0]);
  return !!builtAt && now.getTime() - builtAt.getTime() < SALES_APP_SHRINK_WAIT_MS_;
}
function buildSalesAppQueue_(now, opts) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const data = readLeadsTab_(ss);
  // Nothing is judged before everything is read (EmailInfra.gs): the app keeps its last good list and ops are told.
  const stop = leadsReadStopGs_(data.readCheck, now);
  if (stop) { Logger.log('Sales app: STOPPED, the last list is kept - ' + stop); return null; }
  leadsUnreadAlertGs_((data.readCheck && data.readCheck.unread) || [], now);
  const built = salesAppBuildQueueGs_(data, loadRmHierarchyAndEmails_(ss), now, opts);
  // An empty leads tab means the import is part-way through a refresh: keep the last good list.
  if (!built.leads.length) { Logger.log('Sales app: no open leads read - the previous list is kept.'); return null; }
  if (opts && opts.auto && salesAppShrunkGs_(ss, built.leads.length, now)) { Logger.log('Sales app: only ' + built.leads.length + ' open leads read, less than half of the last list - kept for now.'); return null; }
  salesAppIssueSinceGs_(built.leads, withRetry_(function () { return salesAppPreviousIssuesGs_(ss); }, 'App_Queue (last list)'), now);
  // Both writes give the same result when repeated, so a Sheets timeout (seen on the first live run, 2026-12-29) is simply retried.
  withRetry_(function () { salesAppWriteQueueGs_(ss, built.leads, now); }, 'App_Queue');
  withRetry_(function () { salesAppWriteKpisGs_(ss, salesAppKpiRowsGs_(built.facts, istDayKeyGs_(now)), istDayKeyGs_(now)); }, 'App_KPI_Daily');
  Logger.log('Sales app: ' + built.leads.length + ' open leads written' + (built.withoutFollowup ? ', ' + built.withoutFollowup + ' without a suggestion (time limit)' : '') + '.');
  return built;
}
// Builds the list now, whatever the hour. Safe at any time: writes only App_Queue and App_KPI_Daily.
function buildSalesAppQueueNow() { buildSalesAppQueue_(new Date()); }
// The automatic build: the last step of every emailJobWatchdog run (EmailInfra.gs, every 30 minutes), because the project has no trigger to spare.
// Returns what it did. A leads import caught in the middle of a refresh keeps the last list; a late one is still listed (the app shows its time).
// Takes no script lock: holding it could make an email job skip its run.
function buildSalesAppQueueScheduled(at) {
  const now = at instanceof Date ? at : new Date();
  const hour = Number(istFormatGs_(now, 'yyyy-MM-dd HH:mm').slice(11, 13));
  if (hour < SALES_APP_FIRST_HOUR_ || hour > SALES_APP_LAST_HOUR_) return 'night';
  const missing = leadsPartsStatusGs_(SpreadsheetApp.getActiveSpreadsheet(), now).filter(function (p) {
    return p.name !== LEADS_UNASSIGNED_TAB_GS_ && (p.level === 'MISSING' || p.level === 'UNKNOWN');
  });
  if (missing.length) { Logger.log('Sales app: the last list is kept - ' + missing.map(function (p) { return p.text; }).join('; ')); return 'import'; }
  const built = buildSalesAppQueue_(now, { auto: true });
  if (!built) return 'kept';
  try { salesAppReminderMailsGs_(SpreadsheetApp.getActiveSpreadsheet(), built.leads, now); } catch (e) { // the list is written; only the email is missing
    Logger.log('Sales app: the email about a team reminder failed: ' + e);
    notifyOpsAlertGs_('The email about a team reminder failed', [String((e && e.stack) || e)]);
  }
  return 'built';
}

// ---- "Remind team" is over: the progress per person, by email (owner, 2027-01-02) ----
// A manager reminds RMs about leads in the app for 3 hours (sales-app/TeamReminders.gs; App_Log kind team_reminder, one row per RM, ref = the reminder). When that is
// over and CRM data from after it is in, the manager gets the progress per person. Done = the RM wrote on the lead in the CRM or called since, or the lead is no longer
// open with them: the same rule as saTeamReminders_ in the app. One that the manager ended early gets no email.
const SALES_APP_LOG_SHEET_ = 'App_Log', SALES_APP_REMINDER_HOURS_ = 3, SALES_APP_REMINDER_LOOK_BACK_MS_ = 3 * 864e5, SALES_APP_REMINDER_TRIES_ = 3;

// The reminders to report now: [{ id, at, until, by, email, note, people: [{ rmKey, rm, total, left: [lead ids] }] }], most left first. log: rows of App_Log as objects,
// oldest first; leads: of the list just built. Pure.
function salesAppRemindersOverGs_(log, leads, now) {
  const text = function (v) { return v instanceof Date ? istFormatGs_(v, 'yyyy-MM-dd HH:mm') : String(v === null || v === undefined ? '' : v).replace(/^'/, '').trim(); };
  const dataAt = leads.length ? text(leads[0].data_at) : '', oldest = istFormatGs_(new Date(now.getTime() - SALES_APP_REMINDER_LOOK_BACK_MS_), 'yyyy-MM-dd HH:mm');
  const byLead = {}, names = {}, all = {}, sent = {}, failed = {};
  leads.forEach(function (l) { byLead[l.rm_key + '|' + l.lead_id] = l; names[l.rm_key] = l.rm; });
  log.forEach(function (r) {
    const kind = text(r.kind), ref = text(r.ref);
    if (kind === 'team_reminder') {
      all[ref] = all[ref] || { id: ref, at: text(r.at), until: text(r.remind_at), by: text(r.by_name), email: text(r.by_email), note: text(r.comment), rows: [] };
      all[ref].rows.push({ rmKey: text(r.rm_key), ids: text(r.leads).split('|').filter(Boolean) });
    } else if (kind === 'team_reminder_end' || kind === 'team_reminder_mail') sent[ref] = true;
    else if (kind === 'team_reminder_mail_failed') { failed[ref] = (failed[ref] || 0) + 1; if (failed[ref] < SALES_APP_REMINDER_TRIES_) sent[ref] = false; }
  });
  return Object.keys(all).map(function (id) { return all[id]; }).filter(function (m) {
    const from = parseSlaDateGs_(m.at), to = parseSlaDateGs_(m.until);
    return !sent[m.id] && from && to && m.at >= oldest && dataAt >= m.until && to - from <= SALES_APP_REMINDER_HOURS_ * 36e5; // older ones had a deadline of days and no email
  }).map(function (m) {
    const people = m.rows.map(function (row) {
      const left = row.ids.filter(function (id) { const l = byLead[row.rmKey + '|' + id]; return !!l && !(l.own_work_at > m.at); });
      return { rmKey: row.rmKey, rm: names[row.rmKey] || row.rmKey.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }), total: row.ids.length, left: left };
    }).sort(function (a, b) { return b.left.length - a.left.length || a.rm.localeCompare(b.rm); });
    return { id: m.id, at: m.at, until: m.until, by: m.by, email: m.email, note: m.note, people: people };
  });
}
// The email to one manager about their reminders. Pure.
function salesAppReminderMailGs_(reminders) {
  const sum = function (list, f) { return list.reduce(function (n, x) { return n + f(x); }, 0); };
  const total = function (m) { return sum(m.people, function (p) { return p.total; }); }, left = function (m) { return sum(m.people, function (p) { return p.left.length; }); };
  const progress = function (all, open) { return (all - open) + ' of ' + all + (all === 1 ? ' lead' : ' leads') + ' done'; };
  const cell = function (t, tag) { return '<' + tag + ' style="border:1px solid #d5dde3;padding:6px 10px;text-align:left;vertical-align:top;font-size:13px;">' + esc_(t) + '</' + tag + '>'; };
  const ids = [];
  reminders.forEach(function (m) { m.people.forEach(function (p) { ids.push.apply(ids, p.left); }); });
  const about = function (m) { return 'Ran from ' + m.at.slice(11) + ' to ' + m.until.slice(11) + ' on ' + m.at.slice(0, 10) + '. ' + progress(total(m), left(m)) + '.'; };
  const rule = 'Done = the person wrote on the lead in the CRM or called after the reminder, or the lead is no longer open with them.';
  const mail = {
    subject: (reminders.length === 1 ? 'Team reminder' : reminders.length + ' team reminders') + ' ended: ' + progress(sum(reminders, total), sum(reminders, left)),
    plainBody: reminders.map(function (m) {
      return m.note + '\n' + about(m) + '\n' + m.people.map(function (p) { return p.rm + ': ' + (p.total - p.left.length) + ' of ' + p.total + ' done' + (p.left.length ? '. Not done: ' + p.left.join(', ') : ''); }).join('\n');
    }).join('\n\n') + '\n\n' + rule,
    htmlBody: '<div style="font-family:Arial,Helvetica,sans-serif;">' + reminders.map(function (m) {
      return '<p style="font-size:15px;font-weight:bold;margin:0 0 4px;">' + esc_(m.note) + '</p><p style="font-size:14px;margin:0 0 8px;">' + esc_(about(m)) + '</p><table style="border-collapse:collapse;margin-bottom:20px;"><tr>' +
        ['Person', 'Done', 'Not done', 'Lead IDs not done'].map(function (t) { return cell(t, 'th'); }).join('') + '</tr>' +
        m.people.map(function (p) { return '<tr>' + [p.rm, (p.total - p.left.length) + ' of ' + p.total, String(p.left.length), p.left.join(', ') || '-'].map(function (t) { return cell(t, 'td'); }).join('') + '</tr>'; }).join('') + '</table>';
    }).join('') + '<p style="font-size:12px;color:#5a6677;">' + esc_(rule) + '</p></div>',
  };
  if (ids.length) mail.leadIds = ids; // the send gate checks that each of them is in the email
  return mail;
}
// Sends them, one email per manager. It is noted as sent BEFORE it goes out, so that a failing log can never send the same email every half hour; after a failure the
// next run tries again, SALES_APP_REMINDER_TRIES_ times at most. Returns how many were sent.
function salesAppReminderMailsGs_(ss, leads, now) {
  const sheet = ss.getSheetByName(SALES_APP_LOG_SHEET_), last = sheet ? sheet.getLastRow() : 0;
  if (last < 2) return 0;
  const values = withRetry_(function () { return sheet.getRange(1, 1, last, sheet.getLastColumn()).getValues(); }, 'App_Log'), heads = values[0].map(String);
  const log = values.slice(1).map(function (r) { const o = {}; heads.forEach(function (h, i) { o[h] = r[i]; }); return o; });
  const byManager = {};
  salesAppRemindersOverGs_(log, leads, now).forEach(function (m) { (byManager[m.email] = byManager[m.email] || []).push(m); });
  const note = function (kind, reminders) {
    reminders.forEach(function (m) {
      const row = { id: Utilities.getUuid(), at: istFormatGs_(now, 'yyyy-MM-dd HH:mm'), kind: kind, by_name: 'The app', ref: m.id };
      sheet.appendRow(heads.map(function (h) { return salesAppCellGs_(row[h]); }));
    });
  };
  let sent = 0;
  Object.keys(byManager).forEach(function (email) {
    const reminders = byManager[email];
    note('team_reminder_mail', reminders);
    try {
      sendGuardedEmailGs_(Object.assign(salesAppReminderMailGs_(reminders), { to: TEST_MODE_OVERRIDE_EMAIL_ || email }), 'team reminder progress');
      sent++;
    } catch (e) {
      if (!isAmbiguousSendErrorGs_(e)) note('team_reminder_mail_failed', reminders); // it may have arrived otherwise
      notifyOpsAlertGs_('The email about the progress of a team reminder was not sent', ['To ' + email + ': ' + e]);
    }
  });
  return sent;
}
