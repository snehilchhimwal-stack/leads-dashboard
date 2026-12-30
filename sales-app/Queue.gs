/** Queue.gs - reads the to-do list (App_Queue) that SalesAppQueue.gs in the leads backend writes every hour. Read only. */

// { builtAt, leads: [...] } for every RM - callers must filter by access before anything leaves the server.
function saReadQueue_(ss) {
  const now = new Date();
  const rows = saReadTab_(ss, SA_TABS_.queue);
  if (!rows.length) return { builtAt: '', dataAt: '', leads: [] };
  const build = String(rows[0].built_at instanceof Date ? rows[0].built_at.getTime() : rows[0].built_at);
  const leads = rows.filter(function (r) { // rows left from an older build are ignored
    return String(r.built_at instanceof Date ? r.built_at.getTime() : r.built_at) === build && String(r.lead_id) !== '';
  }).map(saLeadOfRow_).map(function (l) { return saPlanned_(l, now); });
  return { builtAt: saStamp_(rows[0].built_at), dataAt: saStamp_(rows[0].data_at) || saStamp_(rows[0].built_at), leads: leads };
}
// A follow-up still to come in the CRM means the lead is planned, so it does not flash until that time passes (owner, 2026-12-29).
// quiet: planned, but no comment, call or new assignment for SA_QUIET_DAYS_ days - the card then shows a reminder instead. Worked out
// on every load, so nothing waits for the next hourly list. Pure.
function saPlanned_(lead, now) {
  const planned = !!lead.followupAt && lead.followupAt > saStamp_(now);
  const quiet = planned && lead.lastTouchAt < saStamp_(new Date(now.getTime() - SA_QUIET_DAYS_ * 864e5));
  return Object.assign(lead, { planned: planned, urgent: lead.urgent && !planned, quiet: quiet });
}
function saLeadOfRow_(r) {
  return {
    rmKey: saPersonKey_(r.rm_key), rm: saOneName_(saUncell_(r.rm)), leadId: saUncell_(r.lead_id), project: saUncell_(r.project), region: saUncell_(r.region),
    source: saUncell_(r.source), stage: saUncell_(r.stage), issue: saUncell_(r.issue), due: saBool_(r.due), urgent: saBool_(r.urgent),
    calls: Number(r.calls) || 0, contact: saUncell_(r.contact) || 'Unknown', assignedAt: saStamp_(r.assigned_at), lastTouchAt: saStamp_(r.last_touch_at), followupAt: saStamp_(r.followup_at),
    suggestion: saUncell_(r.suggestion), dataAt: saStamp_(r.data_at) || saStamp_(r.built_at), issueSince: saStamp_(r.issue_since),
    ownUpdates: Number(r.own_updates) || 0, ownLastAt: saStamp_(r.own_last_at), shared: saBool_(r.shared),
    teamSuggestion: saUncell_(r.team_suggestion), cpFlag: saUncell_(r.cp_flag), // managers only: saForViewer_ (Views.gs)
    hideTotals: saBool_(r.hide_totals), clientKey: saUncell_(r.client_key), ownHistory: saUncell_(r.own_history), closedHistory: saUncell_(r.closed_history), // only through History.gs
    assigned: r.assigned === '' || r.assigned === undefined ? null : saBool_(r.assigned), // null: not known
    holders: Number(r.holders) || 0, // managers only: saUnassigned_ (History.gs)
  };
}
