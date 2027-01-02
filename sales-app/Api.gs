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
// This web app's own address, for the links that open in a new tab. '' when Google does not give it: the links then open in the same tab.
function saAppUrl_() {
  try { return ScriptApp.getService().getUrl() || ''; } catch (e) { console.error('saAppUrl_: ' + e.message); return ''; }
}
function saOpen_() { return SpreadsheetApp.openById(SA_SHEET_ID_); }

// Everything one screen needs, except the text of the client histories (salesAppHistory). req: { viewAs, rmKey, orTeam } - rmKey empty = my own list,
// '*' = everyone I may see. orTeam: a manager without leads of their own gets everyone at once, so that the first screen takes one load and not two.
function salesAppLoad(req) {
  return saRespond_(function () {
    const took = saStopwatch_('load');
    const r = req || {}, ss = saOpen_(), now = new Date();
    took('open');
    const session = saSession_(ss, r.viewAs);
    took('people');
    const all = session.isManager && (r.rmKey === '*' || (!r.rmKey && !!r.orTeam));
    const rmKey = all ? '' : r.rmKey ? saKey_(r.rmKey) : session.selfKeys[0] || '';
    if (rmKey) saRequireRm_(session, rmKey);
    // One region at a time: only its leads are read, plus those of the person asked for and the signed-in person's own.
    const regions = saRegions_(session), byRegion = regions.length > 0 && r.region !== undefined; // undefined: a page from before this existed
    const region = byRegion && regions.indexOf(r.region) !== -1 ? r.region : '', notListed = region === SA_NOT_LISTED_;
    const people = byRegion ? saRegionPeople_(session, region) : Object.assign({}, session.visible);
    const queue = saReadQueue_(ss, !byRegion || notListed ? saKeysOf_(session) : Object.keys(people).concat(rmKey || [], session.selfKeys));
    took(queue.kept ? 'queue (kept)' : 'queue');

    const entries = saReadLog_(ss), logState = saLogState_(entries);
    took('log');
    saMarkSeen_(ss, session, all ? session.selfKeys[0] || '' : rmKey, queue.leads, logState, now); // the pop-up shows it on every screen
    if (session.seesAll && (!byRegion || notListed)) queue.leads.forEach(function (l) { // RMs with leads but no RM_Hierarchy row
      if (!session.visible[l.rmKey]) people[l.rmKey] = { key: l.rmKey, name: l.rm, role: SA_NOT_LISTED_, team: '' };
    });
    const leads = saWithAlerts_(queue.leads, logState);
    const inTeam = function (x) { return !byRegion || Object.prototype.hasOwnProperty.call(people, x.rmKey); }, teamLeads = leads.filter(inTeam); // the signed-in person's own leads can be in another region
    const shown = byRegion ? Object.assign({}, session, { seesAll: false, visible: people }) : session;
    const team = session.isManager ? saTeamView_(people, teamLeads, entries, logState, now, byRegion ? saHeadsElsewhere_(session, people) : {}) : [];
    const reminders = saTeamReminders_(entries, queue.leads, now, !!queue.builtAt), missed = session.isManager ? saMissedReminders_(teamLeads, logState, session, now) : [];
    const answer = {
      appUrl: session.isManager ? saAppUrl_() : '',
      now: saStamp_(now), builtAt: queue.builtAt, dataAt: queue.dataAt,
      me: { name: session.name, role: session.role, key: session.selfKeys[0] || '', isManager: session.isManager, isAdmin: session.isAdmin, viewAs: session.viewAs, readOnly: session.readOnly, team: session.team, ownKey: session.ownKey, ownView: session.ownView },
      rm: all ? { key: '*', name: 'All RMs' }
        : rmKey ? { key: rmKey, name: people[rmKey] ? people[rmKey].name : rmKey } : null,
      regions: byRegion ? regions : [], region: region, // [] = nothing to choose; '' = not chosen yet
      leads: saTodoView_(leads, logState, all ? people : rmKey ? { [rmKey]: true } : {}, session, now),
      team: team,
      teamsOpen: session.seesAll ? saTeamsOpen_(session) : null,
      missed: missed,
      nextReminder: saNextReminder_(leads, logState, session, now),
      planDays: saPeriodDays_(saStamp_(now).slice(0, 10)), // the dates the Activities tab shows
      popups: saPopups_(leads, logState, shown, session.selfKeys.length ? saRemindersForRm_(reminders, session.selfKeys[0]) : [], missed, now).concat(saSchedulePopup_(teamLeads, session, now, logState)),
      reminders: { mine: saRemindersForRm_(reminders, rmKey), sent: session.isManager ? saRemindersSent_(reminders.filter(inTeam), people, session) : [] },
      everyone: session.viewable.map(function (p) { // the "View as" list. under: the managers above who are in this list too
        return { key: p.key, name: p.name, role: p.role, team: p.team, rank: p.rank, under: p.chain.filter(function (k) { return session.viewable.some(function (v) { return v.key === k; }); }) };
      }),
    };
    took('work', true);
    return answer;
  });
}

// The client history of one lead, when somebody opens it on the card (History.gs decides what is in it). req: { viewAs, rmKey, leadId }.
function salesAppHistory(req) {
  return saRespond_(function () {
    const r = req || {}, ss = saOpen_();
    const session = saSession_(ss, r.viewAs), leads = saReadQueue_(ss, saKeysOf_(session)).leads;
    return saHistory_(saRequireLead_(ss, session, r, leads), saHistoryIndex_(leads), session);
  });
}

// "Action done", with what was done: the RM, or a manager above them. Checked against the next CRM data (Alerts.gs). req: { viewAs, rmKey, leadId, text }.
function salesAppMarkDone(req) {
  return saSave_(function () {
    const c = saAlertCall_(req);
    if (c.lead.alert.state === 'waiting') return true; // pressed twice
    if (!c.lead.due) throw saFail_('This lead has nothing to do right now.');
    if (c.lead.alert.state === 'disputed') throw saFail_('The RM disagreed with this alert. A manager decides that first.');
    const reason = saCheckText_(c.req.text, 'Write what was done.');
    saAppendLog_(c.ss, c.session, { kind: 'done', rm_key: c.lead.rmKey, lead_id: c.lead.leadId, comment: reason, issue: c.lead.issue, own_last_at: c.lead.ownLastAt });
    return true;
  });
}

// "Activity done", with what happened: the RM, or a manager above them, for an activity they can see. Checked like an alert (saPlanClosed_). req: { viewAs, rmKey, leadId, plan: its key, text }.
function salesAppClosePlan(req) {
  return saSave_(function () {
    const r = req || {}, ss = saOpen_(), session = saSession_(ss, r.viewAs), lead = saRequireLead_(ss, session, r);
    const plan = saPlans_(lead, session, new Date(), saLogState_(saReadLog_(ss))[lead.rmKey + '|' + lead.leadId]).filter(function (p) { return p.key === String(r.plan || ''); })[0];
    if (!plan) throw saFail_('This activity has changed. Refresh and look again.');
    if (plan.closed && plan.closed.state === 'waiting') return true; // pressed twice
    const reason = saCheckText_(r.text, 'Write what happened.');
    saAppendLog_(ss, session, { kind: 'plan_done', rm_key: lead.rmKey, lead_id: lead.leadId, comment: reason, ref: plan.key, issue: plan.what + ', ' + plan.from, own_last_at: lead.ownLastAt });
    return true;
  });
}

// The RM disagrees with an alert; a manager decides. req: { viewAs, rmKey, leadId, text }.
function salesAppDisagree(req) {
  return saSave_(function () {
    const c = saAlertCall_(req);
    saRequireSelf_(c.session, c.lead.rmKey);
    const reason = saCheckText_(c.req.text, 'Write why you disagree.');
    if (!c.lead.due) throw saFail_('This lead has no alert to disagree with.');
    if (c.lead.alert.state === 'disputed') throw saFail_('Your manager has not decided on the last disagreement yet.');
    saAppendLog_(c.ss, c.session, { kind: 'dispute', rm_key: c.lead.rmKey, lead_id: c.lead.leadId, issue: c.lead.issue, comment: reason, facts: saAlertFacts_(c.lead) });
    return true;
  });
}

// A manager's decision on it, always with a comment. req: { viewAs, rmKey, leadId, disputeId, accept, text }.
function salesAppDecide(req) {
  return saSave_(function () {
    const c = saAlertCall_(req);
    saRequireManagerOf_(c.session, c.lead.rmKey);
    const note = saCheckText_(c.req.text, 'Write a comment for your decision.');
    if (c.lead.alert.state !== 'disputed' || c.lead.alert.id !== String(c.req.disputeId)) throw saFail_('This was already decided, or the alert has changed. Refresh and look again.');
    saAppendLog_(c.ss, c.session, { kind: c.req.accept ? 'dispute_ok' : 'dispute_no', rm_key: c.lead.rmKey, lead_id: c.lead.leadId, comment: note, ref: c.lead.alert.id });
    return true;
  });
}

// A manager checked the "possible channel partner" sign. req: { viewAs, rmKey, leadId, sign, yes }.
function salesAppCheckCp(req) {
  return saSave_(function () {
    const c = saAlertCall_(req);
    saRequireManagerOf_(c.session, c.lead.rmKey);
    if (!c.lead.cpFlag || c.lead.cpFlag !== c.req.sign) throw saFail_('This sign has changed. Refresh and look again.');
    saAppendLog_(c.ss, c.session, { kind: c.req.yes ? 'cp_yes' : 'cp_no', rm_key: c.lead.rmKey, lead_id: c.lead.leadId, comment: c.lead.cpFlag });
    return true;
  });
}

// "Remind me": reminds the person who pressed it, in SA_REMINDER_MINUTES_ (whose it is: saMyReminder_). req: { viewAs, rmKey, leadId, text }.
function salesAppSetReminder(req) {
  return saSave_(function () {
    const c = saAlertCall_(req);
    const at = saStamp_(new Date(Date.now() + SA_REMINDER_MINUTES_ * 6e4)), note = saCheckText_(c.req.text, '');
    saAppendLog_(c.ss, c.session, { kind: 'reminder', rm_key: c.lead.rmKey, lead_id: c.lead.leadId, comment: note, remind_at: at, ref: saReminderFor_(c.session, c.lead.rmKey) });
    return true;
  });
}

// Marks the person's own reminder on a lead as done. req: { viewAs, rmKey, leadId, reminderId }.
function salesAppReminderDone(req) {
  return saSave_(function () {
    const r = req || {}, ss = saOpen_();
    const session = saSession_(ss, r.viewAs);
    const lead = saRequireLead_(ss, session, r);
    const mine = saMyReminder_(saLogState_(saReadLog_(ss))[lead.rmKey + '|' + lead.leadId], session, lead.rmKey);
    if (!mine || mine.id !== String(r.reminderId)) return true; // already done, or replaced
    saAppendLog_(ss, session, { kind: 'reminder_done', rm_key: lead.rmKey, lead_id: lead.leadId, ref: mine.id });
    return true;
  });
}

// A manager's message to the RMs about some of their leads for SA_TEAM_REMINDER_HOURS_ (TeamReminders.gs). req: { viewAs, leads: [{ rmKey, leadId }], text }.
function salesAppRemindTeam(req) {
  return saSave_(function () {
    const r = req || {}, ss = saOpen_();
    saRemindTeam_(ss, saSession_(ss, r.viewAs), r);
    return true;
  });
}

// Takes a team reminder down. req: { viewAs, id }.
function salesAppEndTeamReminder(req) {
  return saSave_(function () {
    const r = req || {}, ss = saOpen_();
    saEndTeamReminder_(ss, saSession_(ss, r.viewAs), String(r.id || ''));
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

// { req, ss, session, lead } of a request about one lead's alert, with the alert's state as the screens show it.
function saAlertCall_(req) {
  const r = req || {}, ss = saOpen_();
  const session = saSession_(ss, r.viewAs), lead = saRequireLead_(ss, session, r);
  return { req: r, ss: ss, session: session, lead: saWithAlerts_([lead], saLogState_(saReadLog_(ss)))[0] };
}

// The lead a request names, only if this session may see its RM and that RM really has it. leads: the queue, if it was read already.
function saRequireLead_(ss, session, req, leads) {
  const rmKey = saKey_(req.rmKey), leadId = String(req.leadId || '').trim();
  saRequireRm_(session, rmKey);
  const lead = (leads || saReadQueue_(ss, [rmKey]).leads).filter(function (l) { return l.rmKey === rmKey && l.leadId === leadId; })[0];
  if (!lead) throw saFail_('That lead is no longer on this list. Refresh and try again.');
  return lead;
}
