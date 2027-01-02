/**
 * FollowupLog.gs - what people record in the app (tab App_Log). Client updates belong in the CRM and are not typed here.
 * Rows are only ever ADDED, never changed, so two people saving at once cannot overwrite each other. A lead's state is worked out
 * from its rows (saLogState_). Kinds: done ("Action done"; comment = why, empty before 2027-01-02; own_last_at = the RM's newest CRM entry at that moment) |
 * plan_done ("Activity done"; comment = why, ref = which one (saPlanKey_), issue = it in words) | dispute (comment = the
 * reason; facts = what the alert was based on, for the AI check of accepted ones) | dispute_ok / dispute_no (a manager's decision; ref = the dispute) | reminder (ref = the manager it is for, empty = the RM) | reminder_done / reminder_seen (ref = the reminder; seen = the RM's own app showed it once it was due) |
 * flash / flash_end (Important.gs: a manager makes leads flash; leads = which, remind_at = until when, comment = what to do) | flash_mail / flash_mail_failed (the backend's
 * email about it; ref = the flash) | flash_off / flash_on (before 2027-01-02, when every overdue lead flashed; no longer read) | cp_yes / cp_no (a manager checked the CP sign; comment = the sign) |
 * important / important_off (Important.gs: a manager marks leads for an RM; leads = which, comment = why; off with ref 'left' = the app ended it) |
 * team_reminder / team_reminder_end (TeamReminders.gs) | note (follow-ups typed here before 2026-12-29's change; still shown).
 */
function saReadLog_(ss) {
  return saReadTab_(ss, SA_TABS_.log).filter(function (r) { return r.id; }).map(function (r) {
    return {
      id: String(r.id), at: saStamp_(r.at), kind: String(r.kind), rmKey: saPersonKey_(r.rm_key), leadId: saUncell_(r.lead_id),
      comment: saUncell_(r.comment), remindAt: saStamp_(r.remind_at), by: saUncell_(r.by_name), byEmail: String(r.by_email || ''), ref: String(r.ref || ''),
      issue: saUncell_(r.issue), ownLastAt: saStamp_(r.own_last_at), leadIds: saUncell_(r.leads).split('|').filter(Boolean),
    };
  });
}

// { 'rmKey|leadId': { notes: newest first, reminder: { id, at, comment } | null (the RM's own), theirs: { manager: reminder }, flash: { id, by, at, until, note } | null, done: [{ at, by, reason, issue, ownLastAt }] oldest
// first, plansDone: { plan key: [the same] }, dispute: { id, at, issue, reason, by, decision: { ok, by, at, note } | null } | null, cp: { yes, by, sign } | null, important: { id, by, at, note } | null } }.
// 'rmKey|' is the RM as a whole. The newest reminder replaces an older one; answering an alert completes a reminder that is due. Pure.
function saLogState_(entries) {
  const out = {};
  const of = function (e, leadId) {
    const key = e.rmKey + '|' + leadId;
    return out[key] = out[key] || { notes: [], reminder: null, theirs: {}, flash: null, done: [], plansDone: {}, dispute: null, cp: null, important: null };
  };
  entries.forEach(function (e) {
    if (e.kind === 'important' || e.kind === 'important_off') {
      e.leadIds.forEach(function (id) { of(e, id).important = e.kind === 'important' ? { id: e.id, by: e.by, at: e.at, note: e.comment } : null; });
      return;
    }
    if (e.kind === 'flash' || e.kind === 'flash_end') {
      e.leadIds.forEach(function (id) { of(e, id).flash = e.kind === 'flash' ? { id: e.id, by: e.by, at: e.at, until: e.remindAt, note: e.comment } : null; });
      return;
    }
    const s = of(e, e.leadId);
    const closed = { at: e.at, by: e.by, reason: e.comment, issue: e.issue, ownLastAt: e.ownLastAt };
    const answered = function () { if (s.reminder && s.reminder.at <= e.at) s.reminder = null; };
    if (e.kind === 'reminder' && e.ref) s.theirs[e.ref] = { id: e.id, at: e.remindAt, comment: e.comment };
    else if (e.kind === 'reminder_done') {
      if (s.reminder && s.reminder.id === e.ref) s.reminder = null;
      Object.keys(s.theirs).forEach(function (who) { if (s.theirs[who].id === e.ref) delete s.theirs[who]; });
    }
    else if (e.kind === 'reminder_seen') { if (s.reminder && s.reminder.id === e.ref) s.reminder.seen = true; }
    else if (e.kind === 'done') { s.done.push(closed); answered(); }
    else if (e.kind === 'plan_done') (s.plansDone[e.ref] = s.plansDone[e.ref] || []).push(closed);
    else if (e.kind === 'dispute') { s.dispute = { id: e.id, at: e.at, issue: e.issue, reason: e.comment, by: e.by, decision: null }; answered(); }
    else if (e.kind === 'dispute_ok' || e.kind === 'dispute_no') {
      if (s.dispute && s.dispute.id === e.ref && !s.dispute.decision) s.dispute.decision = { ok: e.kind === 'dispute_ok', by: e.by, at: e.at, note: e.comment };
    } else if (e.kind === 'cp_yes' || e.kind === 'cp_no') s.cp = { yes: e.kind === 'cp_yes', by: e.by, sign: e.comment };
    else if (e.kind === 'note' || e.kind === 'reminder') {
      if (e.kind === 'note') s.notes.unshift({ at: e.at, by: e.by, comment: e.comment });
      if (e.remindAt) s.reminder = { id: e.id, at: e.remindAt, comment: e.comment };
      else answered();
    }
  });
  return out;
}

// The newest answer with a reason that the CRM has confirmed since, so that the reason can still be read: { at, by, reason, issue } or null. A manager's reason on an
// activity may be about work the RM may not see, so the RM gets only their own. Pure.
function saClosedBefore_(lead, s, plans, isManager) {
  const open = plans.map(function (p) { return p.closed && p.closed.at; }).concat(lead.alert.at || '');
  const byPlan = Object.keys(s.plansDone || {}).reduce(function (all, k) { return all.concat(s.plansDone[k]); }, []).filter(function (c) { return isManager || saPersonKey_(c.by) === lead.rmKey; });
  const last = (s.done || []).concat(byPlan).filter(function (c) { return c.reason && open.indexOf(c.at) === -1; }).sort(function (a, b) { return a.at < b.at ? 1 : -1; })[0];
  return last ? { at: last.at, by: last.by, reason: last.reason, issue: last.issue } : null;
}

// Whose reminder: '' = the RM's own; else the manager who pressed it. A manager's never replaces the RM's, and the RM does not see it.
function saReminderFor_(session, rmKey) { return session.selfKeys.indexOf(rmKey) !== -1 ? '' : session.selfKeys[0] || session.email; }
function saMyReminder_(s, session, rmKey) {
  const who = saReminderFor_(session, rmKey);
  return (s && (who ? s.theirs[who] : s.reminder)) || null;
}
// When the person's next reminder comes due, '' if none: the page then loads again by itself. Pure.
function saNextReminder_(leads, logState, session, now) {
  return leads.map(function (l) { return saMyReminder_(logState[l.rmKey + '|' + l.leadId], session, l.rmKey); })
    .filter(function (r) { return r && r.at > saStamp_(now); }).map(function (r) { return r.at; }).sort()[0] || '';
}

function saAppendLog_(ss, session, entry) {
  if (session.readOnly && entry.kind !== 'dev_note') throw saFail_('You are looking at ' + session.name + "'s screen. Go back to Myself to change something.");
  let sheet = ss.getSheetByName(SA_TABS_.log);
  if (!sheet) {
    sheet = ss.insertSheet(SA_TABS_.log);
    sheet.getRange(1, 1, sheet.getMaxRows(), SA_LOG_HEADERS_.length).setNumberFormat('@');
    sheet.getRange(1, 1, 1, SA_LOG_HEADERS_.length).setValues([SA_LOG_HEADERS_]);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastColumn() < SA_LOG_HEADERS_.length) { // made before a column was added
    sheet.getRange(1, 1, sheet.getMaxRows(), SA_LOG_HEADERS_.length).setNumberFormat('@');
    sheet.getRange(1, 1, 1, SA_LOG_HEADERS_.length).setValues([SA_LOG_HEADERS_]);
  }
  const row = Object.assign({ id: Utilities.getUuid(), at: saStamp_(new Date()), by_name: session.actorName, by_email: session.email }, entry);
  sheet.appendRow(SA_LOG_HEADERS_.map(function (h) { return saCell_(row[h] === undefined ? '' : row[h]); }));
}

// Checks a text typed in the page. needed: the message when it is empty ('' = may be empty).
function saCheckText_(text, needed) {
  const t = String(text || '').trim();
  if (!t && needed) throw saFail_(needed);
  if (t.length > SA_COMMENT_MAX_) throw saFail_('Keep the text under ' + SA_COMMENT_MAX_ + ' characters.');
  return t;
}
// The deadline of a team reminder.
function saCheckDeadline_(text, now) {
  const at = saTime_(text);
  if (!at) throw saFail_('Choose a valid date and time.');
  if (at <= now) throw saFail_('Choose a time in the future.');
  if (at - now > SA_DEADLINE_MAX_DAYS_ * 864e5) throw saFail_('Choose a time within the next ' + SA_DEADLINE_MAX_DAYS_ + ' days.');
  return saStamp_(at);
}
