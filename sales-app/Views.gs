/** Views.gs - shapes what each screen shows. Pure: no sheet reads, and callers pass only leads this session may see. */

// One RM's leads with their notes and reminder, in the queue's order (most urgent first).
function saTodoView_(leads, logState, rmKey) {
  return leads.filter(function (l) { return l.rmKey === rmKey; }).map(function (l) {
    const s = logState[rmKey + '|' + l.leadId] || { notes: [], reminder: null };
    return Object.assign({}, l, { notes: s.notes.slice(0, SA_NOTES_PER_LEAD_), reminder: s.reminder });
  });
}

// One row per RM for the team table. people: { key: { name, role, team } }.
function saTeamView_(people, leads, entries, logState, now) {
  const rows = {};
  Object.keys(people).forEach(function (k) {
    rows[k] = { key: k, name: people[k].name, role: people[k].role, team: people[k].team, open: 0, due: 0, urgent: 0, remindersDue: 0, loggedToday: 0, lastLogAt: '' };
  });
  const nowText = saStamp_(now), today = nowText.slice(0, 10);
  leads.forEach(function (l) {
    const r = rows[l.rmKey];
    if (!r) return;
    r.open++;
    if (l.due) r.due++;
    if (l.urgent) r.urgent++;
    const s = logState[l.rmKey + '|' + l.leadId];
    if (s && s.reminder && s.reminder.at <= nowText) r.remindersDue++;
  });
  entries.forEach(function (e) {
    const r = rows[e.rmKey];
    if (!r || e.kind !== 'note') return;
    if (e.at.slice(0, 10) === today) r.loggedToday++;
    if (e.at > r.lastLogAt) r.lastLogAt = e.at;
  });
  return Object.keys(rows).map(function (k) { return rows[k]; });
}
