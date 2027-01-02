/** Queue.gs - reads the to-do list (App_Queue) that SalesAppQueue.gs in the leads backend writes every hour. Read only. */

// { builtAt, dataAt, leads: [...], kept } of the RMs in rmKeys (null = every RM) - callers must still filter by access before anything leaves the server.
// Only what is asked for is taken from the kept copy, so an RM's load stays quick however many teams use the app.
// kept: the list came from the copy that KeptList.gs holds, not from the tab. What depends on the time of day is worked out on every load.
function saReadQueue_(ss, rmKeys) {
  const now = new Date();
  let kept = saKeptList_(saNewestBuild_(ss), rmKeys), list = kept || saListFromTab_(ss);
  // Google writes the long list in parts (seen live, 2027-01-02). Until it is all there, the last whole one is shown, or the load waits for it.
  for (let i = 0; !kept && !list.whole; i++) {
    kept = saKeptList_(saLastKept_(), rmKeys);
    if (kept) { list = kept; break; }
    if (i >= 5) throw saFail_('The lead list is being renewed right now. Refresh in a minute.');
    Utilities.sleep(3000);
    list = saListFromTab_(ss);
  }
  const wanted = {};
  (rmKeys || []).forEach(function (k) { wanted[k] = true; });
  return { builtAt: list.builtAt, dataAt: list.dataAt, leads: list.leads.filter(function (l) { return !rmKeys || wanted[l.rmKey] === true; }).map(function (l) { return saPlanned_(l, now); }), kept: !!kept };
}
// Whose leads a session needs: null = everybody's.
function saKeysOf_(session) { return session.seesAll ? null : Object.keys(session.visible); }
function saBuildText_(v) { return String(v instanceof Date ? v.getTime() : v === null || v === undefined ? '' : v); }
// Which list is in the tab now: the built_at of its first row. One cell instead of the whole tab.
function saNewestBuild_(ss) {
  const sheet = ss.getSheetByName(SA_TABS_.queue);
  return sheet ? saBuildText_(sheet.getRange(2, 1).getValue()) : '';
}
function saListFromTab_(ss) {
  const rows = saReadTab_(ss, SA_TABS_.queue);
  if (!rows.length) return { builtAt: '', dataAt: '', leads: [], whole: true };
  const build = saBuildText_(rows[0].built_at);
  const leads = rows.filter(function (r) { // rows left from an older build are ignored
    return saBuildText_(r.built_at) === build && String(r.lead_id) !== '';
  }).map(saLeadOfRow_);
  const list = { builtAt: saStamp_(rows[0].built_at), dataAt: saStamp_(rows[0].data_at) || saStamp_(rows[0].built_at), leads: leads };
  list.whole = !Number(rows[0].build_rows) || leads.length >= Number(rows[0].build_rows); // no number: a list from before the column
  if (list.whole) saKeepList_(build, list); // under the build that was read, which may be newer than the one asked for
  return list;
}
// A follow-up still to come in the CRM means the lead is planned, so it is not overdue until that time passes (owner, 2026-12-29).
// quiet: planned, but no comment, call or new assignment for SA_QUIET_DAYS_ days - the card then shows a reminder instead. Worked out
// on every load, so nothing waits for the next hourly list. Pure.
function saPlanned_(lead, now) {
  const planned = !!lead.followupAt && lead.followupAt > saStamp_(now);
  const quiet = planned && !lead.notRead && lead.lastTouchAt < saStamp_(new Date(now.getTime() - SA_QUIET_DAYS_ * 864e5));
  return Object.assign(lead, { planned: planned, urgent: lead.urgent && !planned, quiet: quiet });
}
function saLeadOfRow_(r) {
  return {
    rmKey: saPersonKey_(r.rm_key), rm: saOneName_(saUncell_(r.rm)), leadId: saUncell_(r.lead_id), client: saUncell_(r.client_name), project: saUncell_(r.project), region: saUncell_(r.region),
    source: saUncell_(r.source), stage: saUncell_(r.stage), issue: saUncell_(r.issue), due: saBool_(r.due), urgent: saBool_(r.urgent),
    calls: Number(r.calls) || 0, contact: saUncell_(r.contact) || 'Unknown', assignedAt: saStamp_(r.assigned_at), lastTouchAt: saStamp_(r.last_touch_at), followupAt: saStamp_(r.followup_at),
    suggestion: saUncell_(r.suggestion), dataAt: saStamp_(r.data_at) || saStamp_(r.built_at), issueSince: saStamp_(r.issue_since),
    ownUpdates: Number(r.own_updates) || 0, ownLastAt: saStamp_(r.own_last_at), ownWorkAt: saStamp_(r.own_work_at) || saStamp_(r.own_last_at), shared: saBool_(r.shared),
    teamSuggestion: saUncell_(r.team_suggestion), cpFlag: saUncell_(r.cp_flag), // managers only: saForViewer_ (Views.gs)
    hideTotals: saBool_(r.hide_totals), clientKey: saUncell_(r.client_key), ownHistory: saUncell_(r.own_history), closedHistory: saUncell_(r.closed_history), // only through History.gs
    assigned: r.assigned === '' || r.assigned === undefined ? null : saBool_(r.assigned), // null: not known
    notRead: saUncell_(r.not_read), // not everything about the lead was read yet, so it has no alert, advice or activity
    ownPlans: saUncell_(r.own_plans), teamPlans: saUncell_(r.team_plans), // only through saPlans_ (Activities.gs)
    holders: Number(r.holders) || 0, // managers only: saUnassigned_ (History.gs)
  };
}
