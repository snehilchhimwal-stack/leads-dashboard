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

// What the folded line on the card says; the history itself follows when it is opened (salesAppHistory). null: there is nothing to open.
// { closed: how many, others: the other RMs with an open lead, more: this RM's other open leads, rm }
function saHistoryLine_(history) {
  const mine = history.open[0], others = history.open.slice(1).map(function (p) { return p.rm; }), more = mine.leads.length - 1;
  if (!history.closed.length && !others.length && !more && !mine.leads[0].notes.length) return null;
  return { closed: history.closed.length, others: others, more: more, rm: mine.rm };
}

// ---- Nobody assigned in the CRM: is the lead with one RM or shared? (owner, 2026-12-30: "only visible to TL") ----
function saLeadIndex_(leads) {
  const byLead = {};
  leads.forEach(function (l) { (byLead[l.leadId] = byLead[l.leadId] || []).push(l); });
  return byLead;
}
// {} for an RM and for an assigned lead; else { unassigned: { names: the other RMs this manager may see, away: also with somebody they may not see } }.
// An RM of another team is never named.
function saUnassigned_(lead, byLead, session) {
  if (!lead.holders || !saIsManagerOf_(session, lead.rmKey)) return {};
  const seen = byLead[lead.leadId].filter(function (o) { return session.seesAll || Object.prototype.hasOwnProperty.call(session.visible, o.rmKey); });
  const names = seen.filter(function (o) { return o.rmKey !== lead.rmKey; }).map(function (o) { return o.rm; });
  return { unassigned: { names: names.filter(function (n, i) { return names.indexOf(n) === i; }), away: lead.holders > seen.length } };
}
