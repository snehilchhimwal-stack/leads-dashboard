/**
 * Important.gs - "Mark as important": a manager marks one or many leads of the RMs below them. A marked lead stays on top of the RM's list until a
 * manager above the RM takes the mark off, or it leaves the open list. The RM cannot take it off.
 * The app ends a mark itself once the lead is off the RM's open list, so an old one does not return with the lead (saEndLeftMarks_).
 *
 * "Flash for 3 hours" (owner, 2027-01-02): nothing flashes by itself any more, only what a manager chose. It ends when the RM works on the lead (a CRM entry or a
 * call), when a manager stops it, or after SA_FLASH_HOURS_. The leads not worked on by then are emailed to that manager (salesAppFlashMailGs_ in the backend).
 * Saved in App_Log as one row per RM (kind flash / flash_end, and important / important_off; comment = why; leads = "id|id|id").
 */
// Called on every load. Only on a list built after the mark was made; an empty list could not be read and says nothing.
function saEndLeftMarks_(ss, session, queue, logState) {
  if (session.readOnly || !queue.leads.length) return;
  const onList = {}, byRm = {};
  queue.leads.forEach(function (l) { onList[l.rmKey + '|' + l.leadId] = true; });
  Object.keys(logState).forEach(function (key) {
    const m = logState[key].important;
    if (!m || onList[key] || queue.builtAt <= m.at) return;
    const rmKey = key.slice(0, key.lastIndexOf('|'));
    (byRm[rmKey] = byRm[rmKey] || []).push(key.slice(rmKey.length + 1));
    logState[key].important = null;
  });
  try {
    Object.keys(byRm).forEach(function (rmKey) {
      saAppendLog_(ss, session, { kind: 'important_off', rm_key: rmKey, leads: byRm[rmKey].join('|'), ref: 'left', by_name: 'The app' });
    });
  } catch (e) { console.error(String(e)); } // the list must still open
}

// The leads of a request that are on the list, by RM: { rmKey: [lead ids] }. Throws for an RM this session does not manage, or when none is on the list any more.
// skip(state of the lead, the lead): already as asked.
function saManagedLeads_(ss, session, list, skip) {
  const onList = {}, byRm = {}, state = saLogState_(saReadLog_(ss));
  saReadQueue_(ss).leads.forEach(function (l) { onList[l.rmKey + '|' + l.leadId] = l; });
  let known = 0;
  (Array.isArray(list) ? list : []).forEach(function (l) {
    const rmKey = saKey_(l && l.rmKey), leadId = String((l && l.leadId) || '').trim(), key = rmKey + '|' + leadId;
    saRequireManagerOf_(session, rmKey);
    if (!onList[key]) return;
    known++;
    if (skip(state[key] || {}, onList[key])) return;
    byRm[rmKey] = byRm[rmKey] || [];
    if (byRm[rmKey].indexOf(leadId) === -1) byRm[rmKey].push(leadId);
  });
  if (!known) throw saFail_('None of these leads is on the list any more. Refresh and try again.');
  return byRm;
}
// req: { leads: [{ rmKey, leadId }], on, text }. Leads that already are as asked, or left the list since the page was loaded, are skipped.
function saSetImportant_(ss, session, req) {
  const on = !!req.on, note = on ? saCheckText_(req.text, '') : '';
  const byRm = saManagedLeads_(ss, session, req.leads, function (s) { return !!s.important === on; });
  if (!Object.keys(byRm).length && on) throw saFail_('Already marked important. Refresh to see it.');
  Object.keys(byRm).forEach(function (rmKey) {
    saAppendLog_(ss, session, { kind: on ? 'important' : 'important_off', rm_key: rmKey, comment: note, leads: byRm[rmKey].join('|') });
  });
}

// The flash of a lead that is still on, or null. Not while an answer of the RM is being checked or decided. Pure.
function saFlash_(s, lead, nowText) {
  const f = s && s.flash, answered = !!lead.alert && (lead.alert.state === 'waiting' || lead.alert.state === 'disputed');
  return f && !answered && f.until > nowText && !(lead.ownWorkAt > f.at) ? f : null;
}
// req: as for saSetImportant_; text: what the RM should do.
function saSetFlashing_(ss, session, req, now) {
  const on = !!req.on, note = on ? saCheckText_(req.text, '') : '', nowText = saStamp_(now);
  if (on && Array.isArray(req.leads) && req.leads.length > SA_FLASH_MAX_) throw saFail_('Choose at most ' + SA_FLASH_MAX_ + ' leads at a time.');
  const byRm = saManagedLeads_(ss, session, req.leads, function (s, l) { return !!saFlash_(s, l, nowText) === on; });
  if (!Object.keys(byRm).length && on) throw saFail_('Already flashing. Refresh to see it.');
  Object.keys(byRm).forEach(function (rmKey) {
    saAppendLog_(ss, session, { kind: on ? 'flash' : 'flash_end', rm_key: rmKey, comment: note, leads: byRm[rmKey].join('|'), remind_at: on ? saStamp_(new Date(now.getTime() + SA_FLASH_HOURS_ * 36e5)) : '' });
  });
}
