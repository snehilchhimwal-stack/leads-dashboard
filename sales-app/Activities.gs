/**
 * Activities.gs - what is planned on the leads, and when: the Activities tab and the managers' summary pop-up (owner, 2026-12-31). Pure.
 *
 * Three kinds: visit (a visit, revisit, video call or HPOP the CRM has as "Arranged"), followup (the CRM follow-up date) and proposed (only mentioned in a
 * comment or call; the backend's SalesAppActivities.gs finds those). An RM gets ownPlans, the managers above them teamPlans.
 * The periods overlap on purpose: a visit tomorrow is also this week. Days are IST and compare as text.
 */
const SA_PERIODS_ = ['missed', 'today', 'tomorrow', 'weekend', 'week', 'nextweek'];

// { period: [first day, last day] }. A week runs from Monday to Sunday; on a Saturday or Sunday "this weekend" is the one going on.
function saPeriodDays_(today) {
  const add = function (n) { return new Date(Date.parse(today + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); };
  const monday = -((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7);
  return { missed: ['', add(-1)], today: [today, today], tomorrow: [add(1), add(1)], weekend: [add(monday + 5), add(monday + 6)], week: [add(monday), add(monday + 6)], nextweek: [add(monday + 7), add(monday + 13)] };
}
// Missed: the last possible day is over. Otherwise any day in common.
function saPeriodsOf_(from, to, days) {
  return SA_PERIODS_.filter(function (p) { return p === 'missed' ? to <= days.missed[1] : from <= days[p][1] && to >= days[p][0]; });
}

// The planned activities of one lead for this session: [{ kind, what, from, to, time, by, said, call, text, periods }], at most one per kind.
function saPlans_(lead, session, now) {
  const days = saPeriodDays_(saStamp_(now).slice(0, 10));
  const list = saParseList_(saIsManagerOf_(session, lead.rmKey) ? lead.teamPlans : lead.ownPlans).map(function (p) {
    return { kind: p.k === 'visit' ? 'visit' : 'proposed', what: String(p.what), from: String(p.from), to: String(p.to), time: String(p.time || ''), by: String(p.by || ''), said: String(p.said || ''), call: !!p.call, text: String(p.text || '') };
  });
  if (lead.followupAt) list.push({ kind: 'followup', what: 'Follow-up', from: lead.followupAt.slice(0, 10), to: lead.followupAt.slice(0, 10), time: lead.followupAt.slice(11) });
  return list.map(function (p) { return Object.assign(p, { periods: saPeriodsOf_(p.from, p.to, days) }); });
}

// The managers' summary pop-up: [] when nothing is planned, else one group with the number of leads per period and kind. Counts exactly what the
// Activities tab lists. One a day: its id is the day.
function saSchedulePopup_(leads, session, now) {
  const counts = {};
  leads.forEach(function (l) {
    if (!session.seesAll && !Object.prototype.hasOwnProperty.call(session.visible, l.rmKey)) return;
    saPlans_(l, session, now).forEach(function (p) {
      p.periods.forEach(function (period) { counts[period] = counts[period] || { visit: 0, followup: 0, proposed: 0 }; counts[period][p.kind]++; });
    });
  });
  if (!session.isManager || !Object.keys(counts).length) return [];
  return [{ kind: 'schedule', team: true, counts: counts, items: [{ id: 'schedule|' + saStamp_(now).slice(0, 10) }] }];
}
