/** Queue.gs - reads the to-do list (App_Queue) that SalesAppQueue.gs in the leads backend writes every hour. Read only. */

// { builtAt, leads: [...] } for every RM - callers must filter by access before anything leaves the server.
function saReadQueue_(ss) {
  const rows = saReadTab_(ss, SA_TABS_.queue);
  if (!rows.length) return { builtAt: '', leads: [] };
  const build = String(rows[0].built_at instanceof Date ? rows[0].built_at.getTime() : rows[0].built_at);
  const leads = rows.filter(function (r) { // rows left from an older build are ignored
    return String(r.built_at instanceof Date ? r.built_at.getTime() : r.built_at) === build && String(r.lead_id) !== '';
  }).map(saLeadOfRow_);
  return { builtAt: saStamp_(rows[0].built_at), leads: leads };
}
function saLeadOfRow_(r) {
  return {
    rmKey: String(r.rm_key), rm: saUncell_(r.rm), leadId: saUncell_(r.lead_id), project: saUncell_(r.project), region: saUncell_(r.region),
    source: saUncell_(r.source), stage: saUncell_(r.stage), issue: saUncell_(r.issue), due: saBool_(r.due), urgent: saBool_(r.urgent),
    calls: Number(r.calls) || 0, assignedAt: saStamp_(r.assigned_at), lastTouchAt: saStamp_(r.last_touch_at), followupAt: saStamp_(r.followup_at),
    suggestion: saUncell_(r.suggestion),
  };
}
