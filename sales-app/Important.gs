/**
 * Important.gs - "Mark as important": a manager marks one or many leads of the RMs below them. A marked lead stays on top of the RM's list until a
 * manager above the RM takes the mark off, or it leaves the open list. The RM cannot take it off.
 * The app ends a mark itself once the lead is off the RM's open list, so an old one does not return with the lead (saEndLeftMarks_).
 * Saved in App_Log as one row per RM (kind important / important_off; comment = why; leads = "id|id|id").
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

// req: { leads: [{ rmKey, leadId }], on, text }. Leads that already are as asked, or left the list since the page was loaded, are skipped.
function saSetImportant_(ss, session, req) {
  const on = !!req.on, note = on ? saCheckText_(req.text, '') : '', onList = {}, byRm = {};
  const state = saLogState_(saReadLog_(ss));
  saReadQueue_(ss).leads.forEach(function (l) { onList[l.rmKey + '|' + l.leadId] = true; });
  let known = 0;
  (Array.isArray(req.leads) ? req.leads : []).forEach(function (l) {
    const rmKey = saKey_(l && l.rmKey), leadId = String((l && l.leadId) || '').trim(), key = rmKey + '|' + leadId;
    saRequireManagerOf_(session, rmKey);
    if (!onList[key]) return;
    known++;
    if (!!(state[key] && state[key].important) === on) return;
    byRm[rmKey] = byRm[rmKey] || [];
    if (byRm[rmKey].indexOf(leadId) === -1) byRm[rmKey].push(leadId);
  });
  if (!known) throw saFail_('None of these leads is on the list any more. Refresh and try again.');
  if (!Object.keys(byRm).length && on) throw saFail_('Already marked important. Refresh to see it.');
  Object.keys(byRm).forEach(function (rmKey) {
    saAppendLog_(ss, session, { kind: on ? 'important' : 'important_off', rm_key: rmKey, comment: note, leads: byRm[rmKey].join('|') });
  });
}
