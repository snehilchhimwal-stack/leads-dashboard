/**
 * TeamReminders.gs - "Remind team" (owner, 2027-01-02: the only way a manager puts leads in front of their RMs; "Mark as important" and flashing are gone).
 * A manager writes one message about one or many leads. For SA_TEAM_REMINDER_HOURS_ those leads are red and on top of each RM's list, with the message. Then it is
 * over, and the backend emails the manager the progress per person (salesAppReminderMailsGs_ in SalesAppQueue.gs).
 * Saved in App_Log as one row per RM (kind team_reminder; ref = the reminder's id, the same for every RM; remind_at = until when; leads = "id|id|id").
 * team_reminder_end (same ref) takes it down for everybody: no email. team_reminder_mail (same ref): the email went out.
 *
 * Nobody ticks a lead off: it counts as done when the RM writes on it in the CRM or calls after the reminder, or when it is no longer on the RM's open list
 * (closed, or given to someone else).
 */
// [{ id, at, by, byEmail, text, until, over, rmKey, leadIds, left: [leadIds not done] }], newest first: the running ones, and those that wait for their email. leads: the list of the RMs this session sees.
// listRead: false = the list could not be read (without it: an empty list means that). Pure.
function saTeamReminders_(entries, leads, now, listRead) {
  const nowText = saStamp_(now), oldest = saStamp_(new Date(now.getTime() - SA_TEAM_REMINDER_WAIT_HOURS_ * 36e5)), ended = {}, byLead = {};
  entries.forEach(function (e) { if (e.kind === 'team_reminder_end' || e.kind === 'team_reminder_mail') ended[e.ref] = true; });
  leads.forEach(function (l) { byLead[l.rmKey + '|' + l.leadId] = l; });
  return entries.filter(function (e) { return e.kind === 'team_reminder' && !ended[e.ref] && e.remindAt >= oldest; }).map(function (e) {
    const left = e.leadIds.filter(function (id) {
      const l = byLead[e.rmKey + '|' + id];
      return l ? !(l.ownWorkAt > e.at) : !(listRead === undefined ? leads.length : listRead); // a list that could not be read does not mean that everything is done
    });
    return { id: e.ref, at: e.at, by: e.by, byEmail: e.byEmail, text: e.comment, until: e.remindAt, over: e.remindAt <= nowText, rmKey: e.rmKey, leadIds: e.leadIds, left: left };
  }).reverse();
}

// The running reminder a lead still has to be worked on for, the newest one, or null. Pure.
function saReminded_(s, lead, nowText) {
  return ((s && s.asks) || []).filter(function (a) { return a.until > nowText && !(lead.ownWorkAt > a.at); }).pop() || null;
}
// As the card and the lists show it: not while an answer of the RM is being checked or decided, so "Action done" takes the lead off the top. Pure.
function saAsked_(s, lead, nowText) {
  return lead.alert && (lead.alert.state === 'waiting' || lead.alert.state === 'disputed') ? null : saReminded_(s, lead, nowText);
}

// On top of one RM's list: the running reminders that still have leads to do.
function saRemindersForRm_(reminders, rmKey) {
  return reminders.filter(function (r) { return r.rmKey === rmKey && !r.over && r.left.length; }).map(function (r) {
    return { id: r.id, at: r.at, by: r.by, text: r.text, until: r.until, total: r.leadIds.length, left: r.left };
  });
}

// For a manager: each reminder with its progress per RM. Only the RMs below this manager, whoever sent it. people: { key: { name } }.
function saRemindersSent_(reminders, people, session) {
  const out = [], byId = {};
  reminders.filter(function (r) { return saIsManagerOf_(session, r.rmKey); }).forEach(function (r) {
    if (!byId[r.id]) out.push(byId[r.id] = { id: r.id, at: r.at, by: r.by, text: r.text, until: r.until, over: r.over, canEnd: !r.over && saMayEnd_(session, r), rms: [] });
    byId[r.id].rms.push({ key: r.rmKey, name: people[r.rmKey] ? people[r.rmKey].name : r.rmKey, total: r.leadIds.length, left: r.left });
  });
  return out;
}
function saMayEnd_(session, reminder) { return !session.readOnly && (session.isAdmin || reminder.byEmail === session.email); }

// Saves a reminder. req: { leads: [{ rmKey, leadId }], text }. Leads that left the list since the page was loaded, or that have a running reminder, are skipped.
function saRemindTeam_(ss, session, req) {
  const now = new Date(), nowText = saStamp_(now), text = saCheckText_(req.text, 'Write a message for the team.');
  const entries = saReadLog_(ss), state = saLogState_(entries), leads = saReadQueue_(ss, saKeysOf_(session)).leads, onList = {}, byRm = {};
  let known = 0;
  leads.forEach(function (l) { onList[l.rmKey + '|' + l.leadId] = l; });
  (Array.isArray(req.leads) ? req.leads : []).forEach(function (l) {
    const rmKey = saKey_(l && l.rmKey), leadId = String((l && l.leadId) || '').trim(), key = rmKey + '|' + leadId;
    saRequireManagerOf_(session, rmKey);
    if (!onList[key]) return;
    known++;
    if (saReminded_(state[key], onList[key], nowText)) return;
    byRm[rmKey] = byRm[rmKey] || [];
    if (byRm[rmKey].indexOf(leadId) === -1) byRm[rmKey].push(leadId);
  });
  if (!known) throw saFail_('None of these leads is on the list any more. Refresh and try again.');
  if (!Object.keys(byRm).length) throw saFail_('These leads already have a reminder running. Refresh to see it.');
  const mine = {};
  saTeamReminders_(entries, leads, now).forEach(function (r) { if (r.byEmail === session.email && !r.over) mine[r.id] = true; });
  if (Object.keys(mine).length >= SA_TEAM_REMINDERS_MAX_) throw saFail_('You already have ' + SA_TEAM_REMINDERS_MAX_ + ' team reminders running. End one first.');
  const id = Utilities.getUuid(), until = saStamp_(new Date(now.getTime() + SA_TEAM_REMINDER_HOURS_ * 36e5));
  Object.keys(byRm).forEach(function (rmKey) {
    saAppendLog_(ss, session, { kind: 'team_reminder', rm_key: rmKey, comment: text, remind_at: until, ref: id, leads: byRm[rmKey].join('|') });
  });
}

// Takes a reminder down for everybody. Only who sent it, or an admin.
function saEndTeamReminder_(ss, session, id) {
  const reminder = saTeamReminders_(saReadLog_(ss), [], new Date()).filter(function (r) { return r.id === id && !r.over; })[0];
  if (!reminder) return; // already over
  if (!saMayEnd_(session, reminder)) throw saFail_('Only the person who sent this reminder can end it.');
  saAppendLog_(ss, session, { kind: 'team_reminder_end', ref: id });
}
