/** Views.gs - shapes what each screen shows. Pure: no sheet reads, and callers pass only leads this session may see. */

// "To do": on the RM's list to act on. Twin of isTodo in ClientTodo.html, so that the Team table and the RM's tab show the same number.
function saIsTodo_(l, s, nowText) {
  return !!(l.due || l.quiet || (s && (s.important || (s.reminder && s.reminder.at <= nowText))));
}

// The leads of the RMs in rmKeys ({ key: anything }) with their notes, reminder and whether a manager stopped the flashing (for the lead,
// or for the whole RM: rmFlashOff), in the queue's order (most urgent first).
function saTodoView_(leads, logState, rmKeys, session, now) {
  const byClient = saHistoryIndex_(leads), byLead = saLeadIndex_(leads);
  return leads.filter(function (l) { return Object.prototype.hasOwnProperty.call(rmKeys, l.rmKey); }).map(function (l) {
    const s = logState[l.rmKey + '|' + l.leadId] || { notes: [], reminder: null, theirs: {}, flashOff: null, cp: null, important: null }, plans = saPlans_(l, session, now, s);
    return Object.assign(saForViewer_(l, s.cp, session), { plans: plans, closedBefore: saClosedBefore_(l, s, plans, saIsManagerOf_(session, l.rmKey)), history: saHistoryLine_(saHistory_(l, byClient, session)), notes: s.notes.slice(0, SA_NOTES_PER_LEAD_), reminder: s.reminder, myReminder: session.selfKeys.indexOf(l.rmKey) === -1 ? saMyReminder_(s, session, l.rmKey) : null, important: s.important, flashOff: s.flashOff, rmFlashOff: saRmFlashOff_(logState, l.rmKey) }, saUnassigned_(l, byLead, session));
  });
}
// An RM gets only what they did themselves (owner, 2026-12-29). What others in the team did, and a possible CP, go to the managers above. Totals that
// include another team's work are for neither.
function saForViewer_(lead, cp, session) {
  const l = Object.assign({}, lead), flag = l.cpFlag, all = l.teamSuggestion;
  ['cpFlag', 'teamSuggestion', 'clientKey', 'ownHistory', 'closedHistory', 'hideTotals', 'holders', 'ownPlans', 'teamPlans'].forEach(function (k) { delete l[k]; });
  if (saIsManagerOf_(session, l.rmKey)) {
    const checked = cp && cp.sign === flag ? cp : null; // a new sign is asked about again
    if (all) l.suggestion = all;
    if (lead.hideTotals) { delete l.calls; l.contact = 'Unknown'; l.lastTouchAt = ''; }
    if (flag && !(checked && !checked.yes)) l.cp = { sign: flag, confirmedBy: checked ? checked.by : '' };
    return l;
  }
  delete l.calls; // counts everybody's calls to this client
  if (l.shared) { l.contact = 'Unknown'; l.lastTouchAt = ''; }
  delete l.shared;
  return l;
}
function saRmFlashOff_(logState, rmKey) { return (logState[rmKey + '|'] || {}).flashOff || null; }

// One row per person for the team table. people: { key: { name, role, team, chain } }. under: the nearest manager above them who is also in the table.
function saTeamView_(people, leads, entries, logState, now) {
  const rows = {};
  Object.keys(people).forEach(function (k) {
    const above = (people[k].chain || []).filter(function (m) { return m !== k && Object.prototype.hasOwnProperty.call(people, m); })[0]; // chain runs TL, TM, RH, CH
    rows[k] = { key: k, name: people[k].name, role: people[k].role, team: people[k].team, under: above || '', open: 0, due: 0, urgent: 0, remindersDue: 0, failed: 0, disputed: 0, doneToday: 0, doneLeads: [],
      flashOff: saRmFlashOff_(logState, k) };
  });
  const nowText = saStamp_(now), today = nowText.slice(0, 10);
  leads.forEach(function (l) {
    const r = rows[l.rmKey];
    if (!r) return;
    r.open++;
    if (l.urgent) r.urgent++;
    if (l.alert.state === 'failed') r.failed++;
    if (l.alert.state === 'disputed') r.disputed++;
    const s = logState[l.rmKey + '|' + l.leadId];
    if (saIsTodo_(l, s, nowText)) r.due++;
    if (s && s.reminder && s.reminder.at <= nowText) r.remindersDue++;
  });
  entries.forEach(function (e) {
    const r = rows[e.rmKey];
    if (r && (e.kind === 'done' || e.kind === 'plan_done') && e.at.slice(0, 10) === today && r.doneLeads.indexOf(e.leadId) === -1) r.doneToday = r.doneLeads.push(e.leadId); // a lead counts once a day
  });
  return Object.keys(rows).map(function (k) { return rows[k]; });
}
