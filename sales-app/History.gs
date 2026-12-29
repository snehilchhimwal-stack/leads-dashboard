/**
 * History.gs - the history of one client on a card. Pure.
 *
 * Closed leads of the client: for everybody who has the client. Open leads: per RM, and only of RMs this session may see - so an RM gets their own,
 * a TL each of their RMs, and nobody another team's. The backend (SalesAppHistory.gs) already keeps anything else out of App_Queue.
 */
function saHistoryIndex_(leads) {
  const byClient = {};
  leads.forEach(function (l) { if (l.clientKey) (byClient[l.clientKey] = byClient[l.clientKey] || []).push(l); });
  return byClient;
}
function saParseList_(text) {
  try { const v = JSON.parse(text || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
}
const saNotes_ = function (list) { return list.map(function (n) { return { at: String(n[0]), by: String(n[1]), text: String(n[2]) }; }); };

// { closed: [{ leadId, rm, project, at, reason, comment, notes }], open: [{ rm, leads: [{ leadId, project, stage, notes }] }] }, this lead's RM first.
function saHistory_(lead, byClient, session) {
  const groups = {}, order = [];
  [lead].concat((byClient[lead.clientKey] || []).filter(function (o) { return o.rmKey !== lead.rmKey || o.leadId !== lead.leadId; })).forEach(function (o) {
    if (!session.seesAll && !Object.prototype.hasOwnProperty.call(session.visible, o.rmKey)) return;
    if (!groups[o.rmKey]) order.push(groups[o.rmKey] = { rm: o.rm, leads: [] });
    groups[o.rmKey].leads.push({ leadId: o.leadId, project: o.project, stage: o.stage, notes: saNotes_(saParseList_(o.ownHistory)) });
  });
  return {
    closed: saParseList_(lead.closedHistory).map(function (c) {
      return { leadId: c.lead, rm: c.rm, project: c.project, at: c.at, reason: c.reason, comment: c.comment, notes: saNotes_(c.notes || []) };
    }),
    open: order,
  };
}
