/**
 * Alerts.gs - what happens to an alert after the RM answers it. Pure.
 *
 * "Done in CRM": the alert goes quiet until CRM data newer than the press arrives. If the CRM then shows the work, the issue is gone from the list by
 * itself. If the same issue is still there, it comes back as a new alert that says what is missing.
 * "Disagree": the alert goes quiet until a manager decides. Accepted: hidden for as long as this issue lasts. Not accepted: it comes back.
 * An answer only counts for the issue it was given on; a new issue, or the same one back after being fixed, is a new alert.
 */
function saIssueKind_(issue) { return String(issue || '').replace(/^(No update for).*/, '$1'); } // twin of salesAppIssueKindGs_
function saSameIssue_(lead, answer) {
  return !!lead.issue && saIssueKind_(answer.issue) === saIssueKind_(lead.issue) && (!lead.issueSince || lead.issueSince <= answer.at);
}
// These come back by themselves some hours after a real update, so a newer update from the RM means the work was done.
function saIssueReturns_(issue) { return /^No (follow up in last|update for)/.test(issue); }

// Adds lead.alert ({ state, ... }, '' = not answered) and turns due / urgent on or off to match.
function saWithAlert_(lead, s) {
  const out = function (state, more, change) { return Object.assign({}, lead, { alert: Object.assign({ state: state }, more) }, change); };
  const again = { urgent: !lead.planned }; // a planned follow-up still to come never flashes
  if (!s || !lead.due) return out('');
  const dispute = s.dispute && saSameIssue_(lead, s.dispute) ? s.dispute : null;
  const decided = dispute && dispute.decision;
  if (dispute && !decided) return out('disputed', dispute, { urgent: false });
  if (decided && decided.ok) return out('accepted', dispute, { urgent: false, due: false, quiet: false });
  const same = s.done.filter(function (d) { return saSameIssue_(lead, d); });
  const last = s.done[s.done.length - 1];
  if (last && !(decided && decided.at > last.at)) {
    const readyAt = saStamp_(new Date(saTime_(last.at).getTime() + SA_CHECK_MARGIN_MINUTES_ * 6e4));
    if (lead.dataAt < readyAt) return out('waiting', { at: last.at }, { urgent: false, quiet: false });
    const isNew = lead.ownLastAt > last.ownLastAt;
    if (same.indexOf(last) !== -1 && !(isNew && saIssueReturns_(lead.issue))) return out('failed', { at: last.at, times: same.length, noNew: !isNew }, again);
  }
  return decided ? out('rejected', dispute, again) : out('');
}
// What an alert was based on, kept with a disagreement: by the time it is checked the list has moved on. Pure.
function saAlertFacts_(l) {
  return JSON.stringify({ issue: l.issue, issueSince: l.issueSince, stage: l.stage, followupAt: l.followupAt, lastTouchAt: l.lastTouchAt, ownLastAt: l.ownLastAt, ownUpdates: l.ownUpdates,
    calls: l.calls, contact: l.contact, assignedAt: l.assignedAt, dataAt: l.dataAt });
}
function saWithAlerts_(leads, logState) {
  return leads.map(function (l) { return saWithAlert_(l, logState[l.rmKey + '|' + l.leadId]); });
}
