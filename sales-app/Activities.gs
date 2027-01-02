/**
 * Activities.gs - what is planned on the leads, and when: the Activities tab and the managers' summary pop-up (owner, 2026-12-31). Pure.
 *
 * Kinds: visit, revisit, vc and hpop (the CRM has it as "Arranged"), comment and call (a visit only proposed in a comment or a call; the backend's
 * SalesAppActivities.gs finds those). Plain follow-ups are not activities (owner). An RM gets ownPlans, the managers above them teamPlans.
 * The periods overlap on purpose: a visit tomorrow is also this week. Days are IST and compare as text.
 */
const SA_PERIODS_ = ['missed', 'missedweek', 'missed15', 'missedmonth', 'today', 'noday', 'tomorrow', 'weekend', 'week', 'nextweek'];

// { period: [first day, last day] }. "Last month" is the last 30 days, so that last week is always in it (owner). A week runs from Monday to Sunday; on a Saturday or Sunday "this weekend" is the one going on.
function saPeriodDays_(today) {
  const add = function (n) { return new Date(Date.parse(today + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); };
  const monday = -((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7);
  return { missed: ['', add(-1)], missedweek: [add(monday - 7), add(monday - 1)], missed15: [add(-15), add(-1)], missedmonth: [add(-30), add(-1)], today: [today, today], noday: [today, add(monday + 6)], tomorrow: [add(1), add(1)], weekend: [add(monday + 5), add(monday + 6)], week: [add(monday), add(monday + 6)], nextweek: [add(monday + 7), add(monday + 13)] };
}
// Missed: the last possible day is over. Today, tomorrow and the weekend: planned for exactly then, so "will come next week" is not a visit today (owner).
// No day fixed: a plan over several days ("next week", "this weekend") that is going on or starts by Sunday; the tab shows these under Today as well (owner).
// A week: any day in common, so that a plan without an exact day is always in one of the two.
function saPeriodsOf_(from, to, days) {
  return SA_PERIODS_.filter(function (p) {
    const first = days[p][0], last = days[p][1];
    if (p.indexOf('missed') === 0) return to >= first && to <= last;
    if (p === 'noday') return from < to && from <= last && to >= first;
    return p === 'week' || p === 'nextweek' ? from <= last && to >= first : from >= first && to <= last;
  });
}
// The CRM's names: Visit, Revisit, HPOP, Video Presentation.
function saActivityKind_(what) {
  return /re-?\s?visit/i.test(what) ? 'revisit' : /hpop/i.test(what) ? 'hpop' : /video|\bvc\b/i.test(what) ? 'vc' : 'visit';
}

// Which activity a "Close activity" was about. A new date, or a new proposal, is a new activity.
function saPlanKey_(p) { return [p.k, p.what, p.from, p.to, p.time || '', p.said || ''].join('~').replace(/[|>]/g, ' '); }
// What became of closing it: null = never closed, else { state: waiting (no newer CRM data yet) | failed (the CRM still has it, so it is open again), at, by, reason,
// times, noNew: nothing new from the RM in the CRM }. When the CRM shows it as done, moved or cancelled, the backend no longer lists it at all. Pure.
function saPlanClosed_(lead, closes) {
  if (!closes || !closes.length) return null;
  const last = closes[closes.length - 1];
  return { state: saChecked_(lead.dataAt, last.at) ? 'failed' : 'waiting', at: last.at, by: last.by, reason: last.reason, times: closes.length, noNew: !(lead.ownLastAt > last.ownLastAt) };
}

// The planned activities of one lead for this session: [{ key, kind, what, from, to, time, by, said, call, text, periods, closed }]: at most one from
// the CRM and one proposal. crm: is it in the CRM? One that was closed is in no period until it is checked. s: the lead's part of saLogState_.
function saPlans_(lead, session, now, s) {
  const days = saPeriodDays_(saStamp_(now).slice(0, 10));
  return saParseList_(saIsManagerOf_(session, lead.rmKey) ? lead.teamPlans : lead.ownPlans).map(function (p) {
    const key = saPlanKey_(p);
    return { key: key, closed: saPlanClosed_(lead, s && s.plansDone && s.plansDone[key]), kind: p.k === 'visit' ? saActivityKind_(String(p.what)) : p.call ? 'call' : 'comment', crm: p.k === 'visit', what: String(p.what), from: String(p.from), to: String(p.to), time: String(p.time || ''), by: String(p.by || ''), said: String(p.said || ''), text: String(p.text || '') };
  }).map(function (p) { return Object.assign(p, { periods: p.closed && p.closed.state === 'waiting' ? [] : saPeriodsOf_(p.from, p.to, days) }); });
}

// The managers' summary pop-up: [] when nothing is planned, else one group with the number of leads per period: in the CRM, in a comment, in a call. Counts exactly what the
// Activities tab lists. One a day: its id is the day.
function saSchedulePopup_(leads, session, now, logState) {
  const counts = {};
  leads.forEach(function (l) {
    if (!session.seesAll && !Object.prototype.hasOwnProperty.call(session.visible, l.rmKey)) return;
    saPlans_(l, session, now, logState[l.rmKey + '|' + l.leadId]).forEach(function (p) {
      p.periods.forEach(function (period) { counts[period] = counts[period] || { crm: 0, comment: 0, call: 0 }; counts[period][p.crm ? 'crm' : p.kind]++; });
    });
  });
  if (!session.isManager || !Object.keys(counts).length) return [];
  return [{ kind: 'schedule', team: true, counts: counts, items: [{ id: 'schedule|' + saStamp_(now).slice(0, 10) }] }];
}
