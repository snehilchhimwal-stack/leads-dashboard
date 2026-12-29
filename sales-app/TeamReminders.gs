/**
 * TeamReminders.gs - "Remind team": a manager writes one message about a set of leads, and each RM sees it on top of their own list with
 * only their own leads. Saved in App_Log as one row per RM (kind team_reminder; ref = the reminder's id, the same for every RM;
 * remind_at = the deadline; leads = "id|id|id"). team_reminder_end (same ref) takes it down for everybody.
 *
 * Nobody ticks a lead off: it counts as done when the RM updates it in the CRM after the reminder, or when it is no longer on the RM's
 * open list (closed, or given to someone else). A reminder stays until SA_TEAM_REMINDER_KEEP_DAYS_ after its deadline.
 */
// [{ id, at, by, byEmail, text, until, rmKey, leadIds, left: [leadIds not done] }] still running, newest first. leads: the whole list. Pure.
function saTeamReminders_(entries, leads, now) {
  const oldest = saStamp_(new Date(now.getTime() - SA_TEAM_REMINDER_KEEP_DAYS_ * 864e5));
  const ended = {}, byLead = {};
  entries.forEach(function (e) { if (e.kind === 'team_reminder_end') ended[e.ref] = true; });
  leads.forEach(function (l) { byLead[l.rmKey + '|' + l.leadId] = l; });
  return entries.filter(function (e) { return e.kind === 'team_reminder' && !ended[e.ref] && e.remindAt >= oldest; }).map(function (e) {
    const left = e.leadIds.filter(function (id) {
      const l = byLead[e.rmKey + '|' + id];
      return l ? !(l.ownLastAt > e.at) : !leads.length; // an empty list means it could not be read, not that everything is done
    });
    return { id: e.ref, at: e.at, by: e.by, byEmail: e.byEmail, text: e.comment, until: e.remindAt, rmKey: e.rmKey, leadIds: e.leadIds, left: left };
  }).reverse();
}

// On top of one RM's list: the reminders that still have leads to do.
function saRemindersForRm_(reminders, rmKey) {
  return reminders.filter(function (r) { return r.rmKey === rmKey && r.left.length; }).map(function (r) {
    return { id: r.id, at: r.at, by: r.by, text: r.text, until: r.until, total: r.leadIds.length, left: r.left };
  });
}

// For a manager: each reminder with its progress per RM. Only the RMs below this manager, whoever sent it. people: { key: { name } }.
function saRemindersSent_(reminders, people, session) {
  const out = [], byId = {};
  reminders.filter(function (r) { return saIsManagerOf_(session, r.rmKey); }).forEach(function (r) {
    if (!byId[r.id]) out.push(byId[r.id] = { id: r.id, at: r.at, by: r.by, text: r.text, until: r.until, canEnd: saMayEnd_(session, r), rms: [] });
    byId[r.id].rms.push({ key: r.rmKey, name: people[r.rmKey] ? people[r.rmKey].name : r.rmKey, total: r.leadIds.length, left: r.left });
  });
  return out;
}
function saMayEnd_(session, reminder) { return !session.readOnly && (session.isAdmin || reminder.byEmail === session.email); }

// Saves a reminder. req: { leads: [{ rmKey, leadId }], remindAt, text }.
function saRemindTeam_(ss, session, req) {
  const now = new Date(), text = saCheckText_(req.text, 'Write a message for the team.'), until = saCheckDeadline_(req.remindAt, now);
  const leads = saReadQueue_(ss).leads, onList = {}, byRm = {};
  leads.forEach(function (l) { onList[l.rmKey + '|' + l.leadId] = true; });
  (Array.isArray(req.leads) ? req.leads : []).forEach(function (l) {
    const rmKey = saKey_(l && l.rmKey), leadId = String((l && l.leadId) || '').trim();
    saRequireManagerOf_(session, rmKey);
    if (!onList[rmKey + '|' + leadId]) return; // closed or moved since the page was loaded
    byRm[rmKey] = byRm[rmKey] || [];
    if (byRm[rmKey].indexOf(leadId) === -1) byRm[rmKey].push(leadId);
  });
  if (!Object.keys(byRm).length) throw saFail_('None of these leads is on the list any more. Refresh and try again.');
  const mine = {};
  saTeamReminders_(saReadLog_(ss), leads, now).forEach(function (r) { if (r.byEmail === session.email) mine[r.id] = true; });
  if (Object.keys(mine).length >= SA_TEAM_REMINDERS_MAX_) throw saFail_('You already have ' + SA_TEAM_REMINDERS_MAX_ + ' team reminders running. End one first.');
  const id = Utilities.getUuid();
  Object.keys(byRm).forEach(function (rmKey) {
    saAppendLog_(ss, session, { kind: 'team_reminder', rm_key: rmKey, comment: text, remind_at: until, ref: id, leads: byRm[rmKey].join('|') });
  });
}

// Takes a reminder down for everybody. Only who sent it, or an admin.
function saEndTeamReminder_(ss, session, id) {
  const reminder = saTeamReminders_(saReadLog_(ss), [], new Date()).filter(function (r) { return r.id === id; })[0];
  if (!reminder) return; // already ended
  if (!saMayEnd_(session, reminder)) throw saFail_('Only the person who sent this reminder can end it.');
  saAppendLog_(ss, session, { kind: 'team_reminder_end', ref: id });
}
