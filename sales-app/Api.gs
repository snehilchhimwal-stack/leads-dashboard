/**
 * Api.gs - the ONLY functions the page can call. Google lets the page run any function in this project whose name does not end in
 * "_", so every other function in every file must end in "_". The harness fails if another public one appears.
 */
function doGet() {
  return HtmlService.createTemplateFromFile('Page').evaluate().setTitle('Sales to-do')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
// Used by Page.html to pull in the style and script files.
function saInclude_(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }
function saOpen_() { return SpreadsheetApp.openById(SA_SHEET_ID_); }

// Everything one screen needs. req: { viewAs, rmKey } - rmKey empty = my own list, '*' = everyone I may see.
function salesAppLoad(req) {
  return saRespond_(function () {
    const r = req || {}, ss = saOpen_(), now = new Date();
    const session = saSession_(ss, r.viewAs);
    const all = r.rmKey === '*' && session.isManager;
    const rmKey = all ? '' : r.rmKey ? saKey_(r.rmKey) : session.selfKeys[0] || '';
    if (rmKey) saRequireRm_(session, rmKey);

    const queue = saReadQueue_(ss), entries = saReadLog_(ss), logState = saLogState_(entries);
    const people = Object.assign({}, session.visible);
    if (session.seesAll) queue.leads.forEach(function (l) { // RMs with leads but no RM_Hierarchy row
      if (!people[l.rmKey]) people[l.rmKey] = { key: l.rmKey, name: l.rm, role: 'Not in RM_Hierarchy', team: '' };
    });
    const team = session.isManager ? saTeamView_(people, queue.leads, entries, logState, now) : [];
    return {
      now: saStamp_(now), builtAt: queue.builtAt,
      me: { name: session.name, role: session.role, key: session.selfKeys[0] || '', isManager: session.isManager, isAdmin: session.isAdmin, viewAs: session.viewAs },
      rm: all ? { key: '*', name: 'All RMs', flashOff: null }
        : rmKey ? { key: rmKey, name: people[rmKey] ? people[rmKey].name : rmKey, flashOff: saRmFlashOff_(logState, rmKey) } : null,
      leads: saTodoView_(queue.leads, logState, all ? people : rmKey ? { [rmKey]: true } : {}),
      team: team,
      everyone: session.isAdmin ? session.people.map(function (p) { return { key: p.key, name: p.name, role: p.role }; }) : [],
    };
  });
}

// Records a follow-up, with an optional reminder. req: { viewAs, rmKey, leadId, comment, remindAt }.
function salesAppLogFollowUp(req) {
  return saRespond_(function () {
    const r = req || {}, ss = saOpen_();
    const session = saSession_(ss, r.viewAs);
    const lead = saRequireLead_(ss, session, r);
    const checked = saCheckFollowUp_(r, new Date());
    saAppendLog_(ss, session, { kind: 'note', rm_key: lead.rmKey, lead_id: lead.leadId, comment: checked.comment, remind_at: checked.remindAt });
    return true;
  });
}

// Marks a lead's reminder as done. req: { viewAs, rmKey, leadId, reminderId }.
function salesAppReminderDone(req) {
  return saRespond_(function () {
    const r = req || {}, ss = saOpen_();
    const session = saSession_(ss, r.viewAs);
    const lead = saRequireLead_(ss, session, r);
    const state = saLogState_(saReadLog_(ss))[lead.rmKey + '|' + lead.leadId];
    if (!state || !state.reminder || state.reminder.id !== String(r.reminderId)) return true; // already done, or replaced
    saAppendLog_(ss, session, { kind: 'reminder_done', rm_key: lead.rmKey, lead_id: lead.leadId, ref: state.reminder.id });
    return true;
  });
}

// A manager stops or restarts the flashing of one lead, or (no leadId) of every lead of one RM. The leads stay listed.
// req: { viewAs, rmKey, leadId, on }.
function salesAppSetFlashing(req) {
  return saRespond_(function () {
    const r = req || {}, ss = saOpen_();
    const session = saSession_(ss, r.viewAs), rmKey = saKey_(r.rmKey);
    saRequireManagerOf_(session, rmKey);
    const leadId = r.leadId ? saRequireLead_(ss, session, r).leadId : '';
    const state = saLogState_(saReadLog_(ss))[rmKey + '|' + leadId];
    if (!!(state && state.flashOff) === !r.on) return true; // already so
    saAppendLog_(ss, session, { kind: r.on ? 'flash_on' : 'flash_off', rm_key: rmKey, lead_id: leadId });
    return true;
  });
}

// Emails a screenshot and a comment to the developer. req: { viewAs, comment, image (data URL), screen }.
function salesAppShareWithDev(req) {
  return saRespond_(function () {
    const r = req || {}, ss = saOpen_();
    saShareWithDev_(ss, saSession_(ss, r.viewAs), r);
    return true;
  });
}

// The lead a request names, only if this session may see its RM and that RM really has it.
function saRequireLead_(ss, session, req) {
  const rmKey = saKey_(req.rmKey), leadId = String(req.leadId || '').trim();
  saRequireRm_(session, rmKey);
  const lead = saReadQueue_(ss).leads.filter(function (l) { return l.rmKey === rmKey && l.leadId === leadId; })[0];
  if (!lead) throw saFail_('That lead is no longer on this list. Refresh and try again.');
  return lead;
}
