/**
 * MissedReminders.gs - a "Remind me" that comes due while the RM's app is not open is shown to the RM's direct manager instead
 * (owner, 2026-12-29). The RM's own app reports each due reminder it shows (App_Log kind reminder_seen); one still not shown
 * SA_MISSED_MINUTES_ after it was due counts as missed, until the RM opens the app or the reminder is done.
 */
// Called on every load. Only the RM's own app counts, never a manager's look or "view as".
function saMarkSeen_(ss, session, rmKey, leads, logState, now) {
  if ((session.viewAs && !session.ownView) || !rmKey || session.selfKeys.indexOf(rmKey) === -1) return;
  leads.filter(function (l) { return l.rmKey === rmKey; }).forEach(function (l) {
    const s = logState[l.rmKey + '|' + l.leadId], due = s && s.reminder;
    if (!due || due.seen || due.at > saStamp_(now)) return;
    try {
      saAppendLog_(ss, session, { kind: 'reminder_seen', rm_key: l.rmKey, lead_id: l.leadId, ref: due.id });
      due.seen = true;
    } catch (e) { console.error(String(e)); } // the list must still open
  });
}

// The nearest person above in the app (the chain runs TL, TM, RH, CH), '' if none. Pure.
function saDirectManager_(people, rmKey) {
  const inApp = {};
  people.forEach(function (p) { inApp[p.key] = p; });
  return ((inApp[rmKey] || { chain: [] }).chain.filter(function (k) { return k !== rmKey && inApp[k]; })[0]) || '';
}

// [{ key, name, leads: [{ leadId, client, at, comment }] }] of the RMs directly below this session (an admin: of everyone). Pure.
function saMissedReminders_(leads, logState, session, now) {
  const by = saStamp_(new Date(now.getTime() - SA_MISSED_MINUTES_ * 6e4)), out = {};
  leads.forEach(function (l) {
    const s = logState[l.rmKey + '|' + l.leadId], due = s && s.reminder;
    if (!due || due.seen || due.at > by || !saIsManagerOf_(session, l.rmKey)) return;
    if (!session.seesAll && session.selfKeys.indexOf(saDirectManager_(session.people, l.rmKey)) === -1) return;
    const p = session.visible[l.rmKey];
    out[l.rmKey] = out[l.rmKey] || { key: l.rmKey, name: p ? p.name : l.rm, leads: [] };
    out[l.rmKey].leads.push({ leadId: l.leadId, client: l.client, at: due.at, comment: due.comment });
  });
  return Object.keys(out).map(function (k) { return out[k]; });
}
