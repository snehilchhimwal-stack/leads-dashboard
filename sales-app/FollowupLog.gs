/**
 * FollowupLog.gs - what people record in the app (tab App_Log): follow-up comments and reminders.
 * Rows are only ever ADDED, never changed, so two people saving at once cannot overwrite each other. A lead's state is worked out
 * from its rows (saLogState_). Kinds: note (a comment, maybe with a reminder) | reminder_done (ref = the note that set it) |
 * flash_off / flash_on (a manager; no lead_id = every lead of that RM).
 */
function saReadLog_(ss) {
  return saReadTab_(ss, SA_TABS_.log).filter(function (r) { return r.id; }).map(function (r) {
    return {
      id: String(r.id), at: saStamp_(r.at), kind: String(r.kind), rmKey: String(r.rm_key), leadId: saUncell_(r.lead_id),
      comment: saUncell_(r.comment), remindAt: saStamp_(r.remind_at), by: saUncell_(r.by_name), ref: String(r.ref || ''),
    };
  });
}

// { 'rmKey|leadId': { notes: newest first, reminder: { id, at, comment } | null, flashOff: { by, at } | null } }; 'rmKey|' is the RM as a whole. The newest reminder replaces an older one; a
// comment added once a reminder is due also completes it. Pure.
function saLogState_(entries) {
  const out = {};
  entries.forEach(function (e) {
    const s = out[e.rmKey + '|' + e.leadId] = out[e.rmKey + '|' + e.leadId] || { notes: [], reminder: null, flashOff: null };
    if (e.kind === 'flash_off') { s.flashOff = { by: e.by, at: e.at }; return; }
    if (e.kind === 'flash_on') { s.flashOff = null; return; }
    if (e.kind === 'reminder_done') { if (s.reminder && s.reminder.id === e.ref) s.reminder = null; return; }
    if (e.kind !== 'note') return;
    s.notes.unshift({ at: e.at, by: e.by, comment: e.comment });
    if (e.remindAt) s.reminder = { id: e.id, at: e.remindAt, comment: e.comment };
    else if (s.reminder && s.reminder.at <= e.at) s.reminder = null;
  });
  return out;
}

function saAppendLog_(ss, session, entry) {
  let sheet = ss.getSheetByName(SA_TABS_.log);
  if (!sheet) {
    sheet = ss.insertSheet(SA_TABS_.log);
    sheet.getRange(1, 1, sheet.getMaxRows(), SA_LOG_HEADERS_.length).setNumberFormat('@');
    sheet.getRange(1, 1, 1, SA_LOG_HEADERS_.length).setValues([SA_LOG_HEADERS_]);
    sheet.setFrozenRows(1);
  }
  const row = Object.assign({ id: Utilities.getUuid(), at: saStamp_(new Date()), by_name: session.actorName, by_email: session.email }, entry);
  sheet.appendRow(SA_LOG_HEADERS_.map(function (h) { return saCell_(row[h] === undefined ? '' : row[h]); }));
}

// Checks a comment and an optional reminder time from the page. Returns { comment, remindAt }.
function saCheckFollowUp_(req, now) {
  const comment = String(req.comment || '').trim();
  if (!comment) throw saFail_('Write what happened before saving.');
  if (comment.length > SA_COMMENT_MAX_) throw saFail_('Keep the comment under ' + SA_COMMENT_MAX_ + ' characters.');
  if (!req.remindAt) return { comment: comment, remindAt: '' };
  const at = saTime_(req.remindAt);
  if (!at) throw saFail_('Choose a valid reminder date and time.');
  if (at <= now) throw saFail_('Choose a reminder time in the future.');
  if (at - now > SA_REMINDER_MAX_DAYS_ * 864e5) throw saFail_('Choose a reminder within the next year.');
  return { comment: comment, remindAt: saStamp_(at) };
}
