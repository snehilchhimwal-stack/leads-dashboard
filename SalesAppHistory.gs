/**
 * SalesAppHistory.gs - whose history on a client may be shown to whom in the RM / TL app (owner, 2026-12-29).
 *
 * One client (client_id = one phone number) can have several leads, and one lead can be with several RMs, each open or closed for them.
 *   CLOSED: everybody who has the client open may read it, whichever team it was in.
 *   OPEN:   only the RM who has it, and the managers above that RM. A manager never sees what another team's RM did on it.
 * Not certain who somebody is, or whether their lead is closed: not shown.
 *
 * SalesAppQueue.gs calls this while it builds App_Queue. The app (sales-app/History.gs) then joins the open leads of one client per viewer.
 * The advice, the call totals and the channel-partner sign shown to a manager follow the same rule. All pure.
 */
const SALES_APP_HISTORY_NOTES_ = 5;      // newest notes kept per RM and lead
const SALES_APP_CLOSED_LEADS_ = 6;       // newest closed leads kept per client
const SALES_APP_NOTE_CHARS_ = 220;

// The shared column index plus the columns only this feature reads.
function salesAppColIndexGs_(data) {
  const ci = rmPilotColIndexGs_(data), heads = leadsPartHeadsGs_(data.headers);
  ['lead_closed_at', 'lead_closing_comment', 'presale_rm', 'crm_assigned_rm', 'last_visit_status_at', LEADS_UNREAD_COLUMN_GS_].forEach(function (h) { if (heads.indexOf(h) !== -1) ci[h] = heads.indexOf(h); });
  return ci;
}

// function(rmKey) -> { key: true } of the RM's nearest manager and everyone below that manager. Every manager above the RM may see all
// of them, so what is built from this team is safe for each of those managers. No manager on file: only the RM.
function salesAppNearTeamGs_(byRmNameLower) {
  const chains = {}, memo = {};
  Object.keys(byRmNameLower).forEach(function (n) {
    const r = byRmNameLower[n], key = normPersonName_(n);
    chains[key] = [r.tl, r.tm, r.rh, r.ch].map(function (m) { return normPersonName_(m || ''); }).filter(function (m) { return m && m !== key; });
  });
  return function (rmKey) {
    const boss = (chains[rmKey] || [])[0], id = boss || '=' + rmKey;
    if (!memo[id]) {
      memo[id] = {};
      if (boss) {
        memo[id][boss] = true;
        Object.keys(chains).forEach(function (k) { if (chains[k].indexOf(boss) !== -1) memo[id][k] = true; });
      }
    }
    return Object.assign({ [rmKey]: true }, memo[id]);
  };
}

// { client: [{ id, rmKey, rm, open, at, row }] } for the clients asked for: every lead of theirs in the import, one entry per RM and lead (the
// newest copy). Open when any copy is open: an old closed claim must not open up the history of somebody who has the lead again.
function salesAppClientLeadsGs_(rows, colIndex, clientKeys, knownKeys) {
  const out = {}, seen = {};
  rows.forEach(function (row) {
    const client = salesAppClientKeyGs_(row, colIndex);
    const rm = String(getVal_(row, colIndex, 'RM') || '').trim(), id = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!clientKeys[client] || !rm || !id) return;
    const rmKey = salesAppRmKeyGs_(rm, knownKeys), at = parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at')), open = !rmPilotIsClosedGs_(row, colIndex);
    const old = seen[rmKey + '|' + id];
    if (old) {
      if (at && (!old.at || at > old.at)) { old.at = at; old.row = row; }
      old.open = old.open || open;
      return;
    }
    (out[client] = out[client] || []).push(seen[rmKey + '|' + id] = { id: id, rmKey: rmKey, rm: rm, open: open, at: at, row: row });
  });
  return out;
}

// May somebody who sees `team` read what `authorKey` did on lead `id`? Their own team: yes. Otherwise only when it is closed for the author, or
// the whole lead is closed. presales: the person who handed the lead over.
function salesAppMayReadGs_(clientLeads, id, authorKey, team, presales) {
  if (team[authorKey] || (presales && authorKey === presales)) return true;
  const onLead = clientLeads.filter(function (l) { return l.id === id; });
  const own = onLead.filter(function (l) { return l.rmKey === authorKey; })[0];
  return own ? !own.open : onLead.length > 0 && onLead.every(function (l) { return !l.open; });
}

// What the managers above lead `l` may use: { row: the lead's row without the entries they may not read, hidden: true when the lead-wide figures
// (calls, contact, last activity) include another team, elsewhere: another team has this client open on another lead }.
function salesAppManagerHistoryGs_(l, clientLeads, team, colIndex, knownKeys) {
  const presales = String(getVal_(l.row, colIndex, 'presale_rm') || '').trim();
  const presalesKey = presales ? salesAppRmKeyGs_(presales, knownKeys) : '';
  const outside = clientLeads.filter(function (c) { return c.open && !team[c.rmKey]; });
  const may = salesAppOnlyByGs_(l.row, colIndex, function (name, bareStage) { // a bare stage change is on the card anyway
    return bareStage || salesAppMayReadGs_(clientLeads, l.lead_id, salesAppRmKeyGs_(name, knownKeys), team, presalesKey);
  }, outside.some(function (c) { return c.id === l.lead_id; }));
  return { row: may.row, hidden: may.others, elsewhere: outside.length > 0, presales: presalesKey };
}

// The newest notes in a row, newest first: [[time, who, text]]. Bare stage changes and the CRM's own notes are left out (historyEntriesGs_).
function salesAppNotesGs_(row, colIndex) {
  return historyEntriesGs_(getVal_(row, colIndex, 'internal_status_comments'), getVal_(row, colIndex, 'stage_comments')).slice(-SALES_APP_HISTORY_NOTES_).reverse().map(function (e) {
    const text = [e.status, e.comment].filter(Boolean).join(': ');
    return [e.ts, e.loggedBy, text.length > SALES_APP_NOTE_CHARS_ ? text.slice(0, SALES_APP_NOTE_CHARS_ - 3) + '...' : text];
  });
}

// The client's closed leads, newest first: [{ lead, rm, project, at, reason, comment, notes }]. On a lead that is still open for somebody else, only
// what the RM who closed it wrote.
function salesAppClosedLeadsGs_(clientLeads, colIndex, knownKeys) {
  return clientLeads.filter(function (c) { return !c.open; }).map(function (c) {
    const cell = function (k) { return String(getVal_(c.row, colIndex, k) || '').trim(); };
    const stillOpen = clientLeads.some(function (o) { return o.id === c.id && o.open; });
    const closedAt = parseSlaDateGs_(getVal_(c.row, colIndex, 'lead_closed_at'));
    const row = stillOpen ? salesAppOnlyByGs_(c.row, colIndex, function (name) { return salesAppRmKeyGs_(name, knownKeys) === c.rmKey; }).row : c.row;
    const reason = cell('lead_closing_reason') || cell('closing_reason');
    return {
      lead: c.id, rm: c.rm, project: cell('project'), at: closedAt ? istFormatGs_(closedAt, 'yyyy-MM-dd HH:mm') : '',
      reason: /within 7 days/i.test(reason) ? 'Closed by the CRM: not an opportunity within 7 days' : reason,
      comment: cell('lead_closing_comment').slice(0, SALES_APP_NOTE_CHARS_), notes: salesAppNotesGs_(row, colIndex),
    };
  }).sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : a.lead < b.lead ? 1 : -1; }).slice(0, SALES_APP_CLOSED_LEADS_);
}

// "Assigned" is a word for a Suspect or Not Updated lead only (owner, 2026-12-30, lead 2304078: "can be assigned in suspect and not updated only, not in
// opportunity"). The CRM keeps an RM's name on later stages too; that still decides whose list the lead is on, it only gets no label. Pure.
function salesAppStageCanBeAssignedGs_(stage) {
  return ['suspect', 'not updated'].indexOf(canonicalStage_(stage)) !== -1;
}

// Fills the history fields of every open lead in the list. rows: every row of the import.
function salesAppAddHistoryGs_(leads, rows, colIndex, byRmNameLower, knownKeys) {
  const clientKeys = {}, nearTeam = salesAppNearTeamGs_(byRmNameLower);
  leads.forEach(function (l) { l.client_key = salesAppClientKeyGs_(l.row, colIndex); clientKeys[l.client_key] = true; });
  const clients = salesAppClientLeadsGs_(rows, colIndex, clientKeys, knownKeys), signs = salesAppCpSignsGs_(rows, colIndex, clientKeys, knownKeys), closed = {};
  leads.forEach(function (l) {
    const all = clients[l.client_key] || [], team = nearTeam(l.rm_key), mgr = salesAppManagerHistoryGs_(l, all, team, colIndex, knownKeys);
    if (!l.own.others && all.some(function (c) { return c.open && c.id === l.lead_id && c.rmKey !== l.rm_key; })) {
      l.own = salesAppOwnHistoryGs_(l.row, colIndex, l.rm_key, knownKeys, true);
      l.shared = true;
    }
    const known = colIndex.crm_assigned_rm !== undefined, assignedTo = known ? String(getVal_(l.row, colIndex, 'crm_assigned_rm') || '').trim() : '';
    l.assigned = known ? !!assignedTo && salesAppRmKeyGs_(assignedTo, knownKeys) === l.rm_key && salesAppStageCanBeAssignedGs_(getVal_(l.row, colIndex, 'current_stage')) : '';
    l.holders = !known || assignedTo ? '' : all.filter(function (c) { return c.open && c.id === l.lead_id; }).length;
    l.managerRow = mgr.row;
    l.presales_key = mgr.presales;
    l.may_read = function (authorKey) { return salesAppMayReadGs_(all, l.lead_id, authorKey, team, mgr.presales); }; // SalesAppActivities.gs
    l.hide_totals = mgr.hidden;
    if (mgr.elsewhere) l.calls = Number(getVal_(l.row, colIndex, 'call_attempts')) || 0; // not the client's total over every RM
    const sign = (signs[l.client_key] || []).filter(function (s) { return !s.by || salesAppMayReadGs_(all, s.id, s.by, team, s.id === l.lead_id ? mgr.presales : ''); })
      .sort(function (a, b) { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; })[0];
    l.cp_flag = sign ? sign.text : '';
    l.own_history = JSON.stringify(salesAppNotesGs_(l.own.row, colIndex));
    if (!closed[l.client_key]) closed[l.client_key] = JSON.stringify(salesAppClosedLeadsGs_(all, colIndex, knownKeys));
    l.closed_history = closed[l.client_key];
  });
}
