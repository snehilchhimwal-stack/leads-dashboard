/** Views.gs - shapes what each screen shows. Pure: no sheet reads, and callers pass only leads this session may see. */

// The leads of the RMs in rmKeys ({ key: anything }) with their notes, reminder and whether a manager stopped the flashing (for the lead,
// or for the whole RM: rmFlashOff), in the queue's order (most urgent first).
function saTodoView_(leads, logState, rmKeys) {
  return leads.filter(function (l) { return Object.prototype.hasOwnProperty.call(rmKeys, l.rmKey); }).map(function (l) {
    const s = logState[l.rmKey + '|' + l.leadId] || { notes: [], reminder: null, flashOff: null };
    return Object.assign({}, l, { notes: s.notes.slice(0, SA_NOTES_PER_LEAD_), reminder: s.reminder, flashOff: s.flashOff, rmFlashOff: saRmFlashOff_(logState, l.rmKey) });
  });
}
function saRmFlashOff_(logState, rmKey) { return (logState[rmKey + '|'] || {}).flashOff || null; }

// One row per RM for the team table. people: { key: { name, role, team } }.
function saTeamView_(people, leads, entries, logState, now) {
  const rows = {};
  Object.keys(people).forEach(function (k) {
    rows[k] = { key: k, name: people[k].name, role: people[k].role, team: people[k].team, open: 0, due: 0, urgent: 0, remindersDue: 0, loggedToday: 0, lastLogAt: '',
      flashOff: saRmFlashOff_(logState, k) };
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
