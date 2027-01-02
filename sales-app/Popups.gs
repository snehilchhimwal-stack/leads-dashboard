/**
 * Popups.gs - what the pop-up alerts are about (owner, 2026-12-29). Pure. How many are shown, and when: ClientPopups.html.
 *
 * mine: the RM's (or TL's) own leads. team: a manager's "Team leads" list. Only leads this session may see.
 * [{ kind, team, items: [{ id, rmKey, rm, leadId, client, issue, note }], some }]. The items are exactly the leads the pop-up opens. some: its filter alone would
 * show more (leads whose flashing was stopped). id changes when the
 * same lead needs attention again for a new reason, so that it is announced again.
 */
function saPopups_(leads, logState, session, messages, missed, now) {
  const self = session.selfKeys[0] || '', nowText = saStamp_(now), groups = {}, order = [], stopped = {};
  const add = function (kind, team, l, ref, note) {
    const key = (team ? 'team ' : '') + kind;
    if (!groups[key]) order.push(groups[key] = { kind: kind, team: team, items: [] });
    groups[key].items.push({ id: [key, l.rmKey, l.leadId, ref].join('|'), rmKey: l.rmKey, rm: l.rm, leadId: l.leadId, client: l.client, issue: l.issue, note: note || '', by: l.by });
  };
  const reopened = function (l, s, team) { // activities that were closed, but the CRM still has them
    if (s.plansDone) saPlans_(l, session, now, s).forEach(function (p) { if (p.closed && p.closed.state === 'failed') add('planfailed', team, l, p.closed.at, p.what); });
  };
  leads.forEach(function (l) {
    const s = logState[l.rmKey + '|' + l.leadId] || {}, a = l.alert;
    const overdue = l.urgent && !s.flashOff && !saRmFlashOff_(logState, l.rmKey); // a manager who stopped the flashing also stopped the pop-up
    const silent = l.urgent && !overdue;
    if (self && l.rmKey === self) {
      if (silent) stopped['overdue'] = true;
      if (s.reminder && s.reminder.at <= nowText) add('reminder', false, l, s.reminder.id, s.reminder.comment);
      if (s.important) add('important', false, Object.assign({}, l, { by: s.important.by }), s.important.id, s.important.note);
      if (a.state === 'failed') add('failed', false, l, a.at);
      reopened(l, s, false);
      if (a.state === 'rejected') add('rejected', false, l, a.id, a.decision.note);
      if (overdue) add('overdue', false, l, l.issueSince);
    }
    if (!session.isManager || !(session.seesAll || Object.prototype.hasOwnProperty.call(session.visible, l.rmKey))) return;
    if (silent) stopped['team overdue'] = true;
    const mine = l.rmKey !== self && saMyReminder_(s.theirs ? s : null, session, l.rmKey);
    if (mine && mine.at <= nowText) add('reminder', true, l, mine.id, mine.comment);
    if (a.state === 'disputed' && saIsManagerOf_(session, l.rmKey)) add('disputed', true, l, a.id, a.reason);
    if (a.state === 'failed') add('failed', true, l, a.at);
    if (l.rmKey !== self) reopened(l, s, true);
    if (overdue) add('overdue', true, l, l.issueSince);
  });
  Object.keys(stopped).forEach(function (key) { if (groups[key]) groups[key].some = true; });
  missed.forEach(function (p) {
    p.leads.forEach(function (m) { add('missed', true, { rmKey: p.key, rm: p.name, leadId: m.leadId, client: m.client, issue: '' }, m.at, m.comment); });
  });
  messages.filter(function (r) { return r.left.length; }).forEach(function (r) { // one pop-up per message, about all its leads
    order.push({ kind: 'message', team: false, ref: r.id, by: r.by, text: r.text, until: r.until, count: r.left.length, items: [{ id: 'message|' + r.id }] });
  });
  return order;
}
