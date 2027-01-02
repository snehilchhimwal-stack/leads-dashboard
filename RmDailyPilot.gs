// ===== RM daily report - PILOT (2026-12-12, user request) =====
// "I want to create a pilot for RMs directly, starting with a single RM in the Pre Sales team. I want her to get her daily report
// at her email address: starting with Google leads, followed by Meta, Agency, Magnet, Homesfy, SMS, WebEngage, Portal, Referral,
// Telecalling, Databank. Within each, the leads higher in the hierarchy first (Opportunity before Suspect). Also keep an eye on
// Visit Done, Revisit Done, HPOP Done and VC Done." Decided with the owner 2026-12-12:
//   - ONLY the data the existing emails use: the `leads` tab, read by readLeadsTab_ (no new import). So the report covers the RM's
//     leads that are in that tab - the ones given to them or claimed in the last 7 days;
//   - only ACTION-DUE leads (rmPilotDueReasonGs_): below Opportunity, the same SLA checks as the Google emails (primaryIssueGs_);
//     Opportunity and above, which those checks never flag, when nothing was logged on the lead (comment or call) for 24 hours;
//   - every row has the same Suggested Follow-up as the other emails (overnightFollowupHintGs_);
//   - visits: Visit / Revisit / HPOP / VC done, read from the lead's dated comments (the tab has no separate visit field), last 30 days;
//   - its own email, To the RM only. Nothing else in any other email changes.
// Who gets it: script property RM_PILOT_PEOPLE (RM_Hierarchy names, comma-separated - kept out of this public repo).
// SAFETY: until script property RM_PILOT_SEND_TO_RM is 'yes', every report goes to the ops address as a PREVIEW (subject starts
// "[PREVIEW]") - the RM gets nothing.
// SCHEDULE (owner, 2026-12-12): the same cycle as the main emails - 17:00 (the day's list), next day 10:00 (overnight + follow-up of
// the 17:00 list) and 13:00 (follow-up of both). Every send recomputes the list from the leads tab; the 10:00 and 13:00 sends also
// say which leads were already on the earlier list(s) and how many of those were cleared since. The lead ids of each sent list are
// kept in script property RM_PILOT_LISTS (not in this repo) for that comparison.
const RM_PILOT_PEOPLE_PROP_ = 'RM_PILOT_PEOPLE';
const RM_PILOT_SEND_TO_RM_PROP_ = 'RM_PILOT_SEND_TO_RM';
const RM_PILOT_SOURCE_ORDER_ = ['google', 'meta', 'agency', 'magnet', 'homesfy', 'sms', 'webengage', 'portal', 'referral', 'telecalling', 'databank'];
const RM_PILOT_ACTIVITY_ORDER_ = ['Visit Done', 'Revisit Done', 'HPOP Done', 'VC Done'];
const RM_PILOT_NO_UPDATE_HOURS_ = 24;
const RM_PILOT_QUIET_DAYS_ = 7; // the same days as SA_QUIET_DAYS_ of the app (sales-app/Config.gs)
const RM_PILOT_ACTIVITY_DAYS_ = 30;
const RM_PILOT_FRESH_HOURS_ = 48; // 2026-12-19: leads given or claimed this recently get their own first section
// 2026-12-19: the pilot covers ALL the RM's open leads - the import's 7-day rows AND its row_scope Pipeline rows (Opportunity+ leads,
// any assignment date), which readLeadsTab_ keeps apart for every other email. Returns a copy; `data` is not changed. Pure.
function rmPilotWithPipelineRowsGs_(data) {
  const out = {};
  Object.keys(data || {}).forEach(function (k) { out[k] = data[k]; });
  out.dataRows = ((data && data.dataRows) || []).concat((data && data.pipelineRows) || []);
  return out;
}
// A follow-up is still to come in the CRM, so the lead waits for it: not in the email, as it is not overdue in the app. Unless nothing happened on it
// for RM_PILOT_QUIET_DAYS_ days: moving the date forward does not hide a lead nobody works on (owner, 2027-01-02). Pure.
function rmPilotPlannedGs_(row, colIndex, now) {
  const next = parseSlaDateGs_(getVal_(row, colIndex, 'next_followup_at'));
  if (!next || next <= now) return false;
  const last = rmPilotLastUpdateGs_(row, colIndex);
  return !!last && now.getTime() - last.getTime() <= RM_PILOT_QUIET_DAYS_ * 864e5;
}
const EMAIL_LEDGER_JOB_RM_PILOT_ = 'rmPilot';
const RM_PILOT_KIND_ = 'rmpilot'; // once-a-day guard key per slot (wasChReportSentTodayGs_): rmpilot17 / rmpilot10 / rmpilot13
const RM_PILOT_LISTS_PROP_ = 'RM_PILOT_LISTS';
// Slot -> hour (IST, the main emails' times) and how the slot is named in the email.
const RM_PILOT_SLOTS_ = {
  '17': { hour: 17, label: '5 PM', subject: 'Leads To Action - 5 PM', title: 'Your Leads To Action Today' },
  '10': { hour: 10, label: '10 AM', subject: 'Morning: Overnight + Follow-up - 10 AM', title: 'Morning: Overnight + Follow-up' },
  '13': { hour: 13, label: '1 PM', subject: '1 PM Follow-up', title: '1 PM Follow-up' },
};
// ONE trigger at a time (the project already has 18 of Apps Script's 20): a one-time trigger for the next slot. Each run books the
// next slot FIRST, then sends, so a failed send never breaks the chain.
const RM_PILOT_TRIGGER_FN_ = 'sendRmPilotScheduled';
// The earlier lists each slot follows up on, oldest first.
const RM_PILOT_FOLLOWS_ = { '17': [], '10': ['17'], '13': ['17', '10'] };

function rmPilotPeopleGs_() {
  try {
    return String(PropertiesService.getScriptProperties().getProperty(RM_PILOT_PEOPLE_PROP_) || '').split(',')
      .map(function (s) { return s.trim(); }).filter(Boolean);
  } catch (e) { return []; }
}
// True once the owner has approved sending to the RM (RM_PILOT_SEND_TO_RM = 'yes'). Unreadable = false (preview).
function rmPilotSendsToRmGs_() {
  try { return String(PropertiesService.getScriptProperties().getProperty(RM_PILOT_SEND_TO_RM_PROP_) || '').trim().toLowerCase() === 'yes'; }
  catch (e) { return false; }
}

function rmPilotSourceRankGs_(groupSource) {
  const i = RM_PILOT_SOURCE_ORDER_.indexOf(String(groupSource || '').trim().toLowerCase());
  return i === -1 ? RM_PILOT_SOURCE_ORDER_.length : i;
}
// Highest stage first: Booking ... Opportunity, Suspect, Not Updated, then anything unrecognised. Pure.
function rmPilotStageRankGs_(stage) {
  const i = FUNNEL_ORDER_.indexOf(canonicalStage_(stage) || '');
  return i === -1 ? FUNNEL_ORDER_.length : FUNNEL_ORDER_.length - 1 - i;
}
function rmPilotIsClosedGs_(row, colIndex) {
  return isClosedStage_(getVal_(row, colIndex, 'current_stage')) || !!String(getVal_(row, colIndex, 'closing_reason') || '').trim() ||
    !!String(getVal_(row, colIndex, 'lead_closing_reason') || '').trim();
}
// "5 hours" / "3 days". Pure.
function rmPilotAgeTextGs_(hours) {
  const h = Math.floor(hours);
  if (h < 48) return h + ' hours';
  return Math.floor(h / 24) + ' days';
}

// The pilot's OWN SLA (owner decision 2026-12-12) - it changes nothing in the shared SlaEngine rules the other emails use:
//  - "Behind on Today's Calls": the same customer call total as the emails (every RM's calls on the customer, current open leads
//    only), but against 2 calls from 3h to 24h after the customer's first assignment and 4 after that (emails: 5 / 10).
//    Only for leads given or claimed in the last 48 hours (LEAD_LIFECYCLE_HOURS_); an older lead is never "behind on calls".
//  - "Stuck 48h+" is never reported.
//  - Inactive-RM Lead Added, Not Updated and No follow up in last 4 hours are the shared checks, unchanged.
const RM_PILOT_MIN_CALLS_24H_ = 2;
const RM_PILOT_MIN_CALLS_AFTER_ = 4;
function rmPilotSlaFlagsGs_(row, colIndex, now) {
  const flags = computeSlaFlags_(row, colIndex, now, null);
  flags.stageStuck48h = false;
  flags.underCalledToday = false;
  if (!flags.isOpenLead) return flags;
  const created = parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at'));
  if (!created) return flags;
  const leadAgeHours = (now.getTime() - created.getTime()) / 36e5;
  if (leadAgeHours < LEAD_GRACE_HOURS_ || leadAgeHours > LEAD_LIFECYCLE_HOURS_) return flags;
  const own = Number(getVal_(row, colIndex, 'call_attempts')) || 0;
  const grp = SLA_CALL_GROUP_BY_ROW_.get(row) || { total: own, firstAssigned: created };
  const customerAgeHours = (now.getTime() - (grp.firstAssigned || created).getTime()) / 36e5;
  const target = customerAgeHours <= 24 ? RM_PILOT_MIN_CALLS_24H_ : RM_PILOT_MIN_CALLS_AFTER_;
  flags.underCalledToday = Math.max(grp.total, own) < target;
  return flags;
}

// When anything last happened on a lead, or null: the newest comment, the last call, the assignment, or the last EDIT of the newest log entry.
// last_rm_call_at (import of 2027-01-02) is the RM's own newest call, also when no comment was written after it (owner, 2027-01-02).
// The edit time matters once a visit is logged: the CRM then keeps later updates on that same entry, whose own date stays that of the visit
// (lead 2287691, 2026-12-31: updated the evening before, yet listed as "No update for 15 days"). Pure.
function rmPilotLastUpdateGs_(row, colIndex) {
  const times = [latestCommentTimestamp_(getVal_(row, colIndex, 'internal_status_comments'), getVal_(row, colIndex, 'stage_comments'))]
    .concat(['last_connect_time', 'last_log_updated_at', 'last_rm_call_at', 'lead_assigned_at'].map(function (c) { return parseSlaDateGs_(getVal_(row, colIndex, c)); }))
    .filter(function (d) { return d instanceof Date && !isNaN(d.getTime()); }).map(function (d) { return d.getTime(); });
  return times.length ? new Date(Math.max.apply(null, times)) : null;
}

// Why this open lead needs action today, or null. Below Opportunity: the pilot's own SLA above (shared priority order).
// Opportunity and above (never flagged by those checks): nothing logged - no comment, no call - for 24 hours, counted from the
// newest comment, the last call, or else when the lead was given. Returns { rank, label }. Pure.
function rmPilotDueReasonGs_(row, colIndex, now) {
  const stage = getVal_(row, colIndex, 'current_stage');
  if (!isOppOrAbove_(stage, getVal_(row, colIndex, 'closing_reason'), getVal_(row, colIndex, 'lead_closing_reason'))) {
    const issue = primaryIssueGs_(rmPilotSlaFlagsGs_(row, colIndex, now));
    if (!issue) return null;
    return { rank: ISSUE_PRIORITY_GS_.indexOf(issue), label: issue.label };
  }
  const last = rmPilotLastUpdateGs_(row, colIndex);
  if (!last) return null;
  const hours = (now.getTime() - last.getTime()) / 36e5;
  if (hours < RM_PILOT_NO_UPDATE_HOURS_) return null;
  return { rank: ISSUE_PRIORITY_GS_.length, label: 'No update for ' + rmPilotAgeTextGs_(hours) };
}

// Visit / Revisit / HPOP / VC done in one comment's text, or ''. Pure.
function rmPilotActivityOfTextGs_(text) {
  const t = String(text || '').toLowerCase();
  if (!/\b(done|completed|complete|conducted)\b/.test(t)) return '';
  if (/\bre-?\s?visit\b/.test(t)) return 'Revisit Done';
  if (/\bhpop\b/.test(t)) return 'HPOP Done';
  if (/\b(vc|video\s*call|video\s*presentation)\b/.test(t)) return 'VC Done';
  if (/\bvisit\b/.test(t)) return 'Visit Done';
  return '';
}
// Every dated "Name: text - YYYY-MM-DD HH:MM" entry of a lead's comments that records a visit / revisit / HPOP / VC as done, at or
// after `from`. Returns [{ activity, at, by }]. Pure.
function rmPilotActivitiesOfRowGs_(row, colIndex, from) {
  const out = [];
  [getVal_(row, colIndex, 'internal_status_comments'), getVal_(row, colIndex, 'stage_comments')].forEach(function (cell) {
    String(cell || '').split(' | ').forEach(function (entry) {
      const m = entry.match(/^\s*([^:]{1,80}):\s*([\s\S]*?)\s-\s(\d{4}-\d\d-\d\d \d\d:\d\d)\s*$/);
      if (!m) return;
      const activity = rmPilotActivityOfTextGs_(m[2]);
      if (!activity) return;
      const at = parseSlaDateGs_(m[3]);
      if (!at || at < from) return;
      out.push({ activity: activity, at: at, by: m[1].trim() });
    });
  });
  return out;
}

// One RM's report content from the leads tab. Returns { due, activities, openCount, counts }: due leads sorted by source (owner's
// order), then stage (highest first), then reason, then lead id; activities newest first, one per lead + kind + day.
// data.colIndex plus `call_transcripts` (leads import v5), found in data.headers - it is not a shared alias because only the
// pilot reads it (the dashboard would flag an alias it never reads). Pure.
function rmPilotColIndexGs_(data) {
  const ci = Object.assign({}, data.colIndex);
  const heads = (data.headers || []).map(function (h) { return String(h || '').trim().toLowerCase(); });
  const i = heads.indexOf('call_transcripts');
  if (i !== -1) ci.call_transcripts = i;
  const s = heads.indexOf('last_call_summary'); // 2026-12-19 (phase B2)
  if (s !== -1 && ci.last_call_summary === undefined) ci.last_call_summary = s;
  const e = heads.indexOf('last_log_updated_at'); // 2026-12-31: see rmPilotLastUpdateGs_
  if (e !== -1) ci.last_log_updated_at = e;
  const k = heads.indexOf('last_rm_call_at'); // 2027-01-02: see rmPilotLastUpdateGs_
  if (k !== -1) ci.last_rm_call_at = k;
  return ci;
}
function rmPilotBuildGs_(rmName, data, now) {
  const me = String(rmName || '').trim().toLowerCase();
  const colIndex = rmPilotColIndexGs_(data);
  const actFrom = new Date(now.getTime() - RM_PILOT_ACTIVITY_DAYS_ * 864e5);
  const byLead = {};
  (data.dataRows || []).forEach(function (row) {
    if (String(getVal_(row, colIndex, 'RM') || '').trim().toLowerCase() !== me) return;
    const id = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!id) return;
    // One lead twice under the same RM (a claim and an assignment): keep the newest copy.
    const at = parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at'));
    const prev = byLead[id];
    if (!prev || (at && (!prev.at || at > prev.at))) byLead[id] = { row: row, at: at };
  });
  const due = [], acts = [], seenAct = {};
  let openCount = 0;
  Object.keys(byLead).forEach(function (id) {
    const row = byLead[id].row;
    const gs = String(getVal_(row, colIndex, 'group_source') || '').trim();
    const source = teamOtherSourceLabelGs_(gs, ''); // one section per main source, so the stage order holds across Google Search / Discovery / Non-UTM
    const stage = String(getVal_(row, colIndex, 'current_stage') || '').trim();
    rmPilotActivitiesOfRowGs_(row, colIndex, actFrom).forEach(function (a) {
      const key = id + '|' + a.activity + '|' + istDayKeyGs_(a.at);
      if (seenAct[key]) return;
      seenAct[key] = true;
      acts.push({ lead_id: id, activity: a.activity, at: a.at, by: a.by, source: source, stage: overnightStatusLabelGs_(stage) });
    });
    if (rmPilotIsClosedGs_(row, colIndex)) return;
    openCount++;
    const reason = rmPilotDueReasonGs_(row, colIndex, now);
    if (!reason || rmPilotPlannedGs_(row, colIndex, now)) return;
    due.push({
      lead_id: id, groupSource: gs, source: source, stage: overnightStatusLabelGs_(stage), stageRank: rmPilotStageRankGs_(stage),
      project: String(getVal_(row, colIndex, 'project') || '').trim(), reason: reason.label, reasonRank: reason.rank,
      followup: overnightFollowupHintGs_(rmPilotRowWithTranscriptsGs_(row, colIndex), colIndex, now, undefined),
      ageHours: byLead[id].at ? (now.getTime() - byLead[id].at.getTime()) / 36e5 : null,
      calls: Math.max((SLA_CALL_GROUP_BY_ROW_.get(row) || { total: 0 }).total, Number(getVal_(row, colIndex, 'call_attempts')) || 0),
      quality: rmPilotCallQualityGs_(row, colIndex),
    });
  });
  due.sort(function (a, b) {
    return rmPilotSourceRankGs_(a.groupSource) - rmPilotSourceRankGs_(b.groupSource) || a.source.localeCompare(b.source) ||
      a.stageRank - b.stageRank || a.reasonRank - b.reasonRank || a.lead_id.localeCompare(b.lead_id);
  });
  acts.sort(function (a, b) { return b.at.getTime() - a.at.getTime() || a.lead_id.localeCompare(b.lead_id); });
  const counts = {};
  RM_PILOT_ACTIVITY_ORDER_.forEach(function (n) { counts[n] = 0; });
  acts.forEach(function (a) { counts[a.activity] = (counts[a.activity] || 0) + 1; });
  return { due: due, activities: acts, openCount: openCount, counts: counts };
}

// Call quality of THIS row's RM's own calls on the lead (owner, 2026-12-12: "every call, newest first", only her calls), read
// from the leads import v5 `call_transcripts` column: entries "YYYY-MM-DD HH:MM Phone|Dialer Name [quality 2.6/5]: text",
// newest first, joined by " || ". Calls by anyone else, and calls not scored, are left out. Pure.
const RM_PILOT_QUALITY_SHOWN_ = 8; // calls listed in the cell; the average covers all of them
function rmPilotCallQualityGs_(row, colIndex) {
  const me = normPersonName_(getVal_(row, colIndex, 'RM'));
  const raw = String(getVal_(row, colIndex, 'call_transcripts') || '');
  const scores = [];
  if (me && raw) raw.split(' || ').forEach(function (e) {
    const m = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} (?:Phone|Dialer) (.+?) \[quality (\d+(?:\.\d+)?)\/5\]: /.exec(e);
    if (m && normPersonName_(m[1]) === me) scores.push(Number(m[2]));
  });
  if (!scores.length) return { scores: [], text: 'Not scored yet' };
  const fmt = function (n) { return (Math.round(n * 10) / 10).toFixed(1); };
  const avg = scores.reduce(function (a, b) { return a + b; }, 0) / scores.length;
  const shown = scores.slice(0, RM_PILOT_QUALITY_SHOWN_).map(fmt).join(' → ') +
    (scores.length > RM_PILOT_QUALITY_SHOWN_ ? ' → +' + (scores.length - RM_PILOT_QUALITY_SHOWN_) + ' earlier' : '');
  return { scores: scores, text: scores.length > 1 ? shown + ' (avg ' + fmt(avg) + ')' : shown + ' / 5' };
}

// Owner, 2026-12-12: the pilot's Suggested Follow-up reads the call transcripts too, with the same keyword rules as the
// comments. Returns a COPY of the row whose internal_status_comments also carry each transcript as a dated entry by the caller
// ("Name: Call transcript: text - YYYY-MM-DD HH:MM"), so the shared history engine reads them like comments (outcome, BHK,
// budget, area...). The shared engine and every other email are unchanged. Left out: an unscored transcript under 300 chars
// (mostly network messages, "your call has been forwarded", which would read as a conversation). Each transcript is cut to
// 3,000 chars to keep the keyword matching quick. The transcript speakers are not labelled RM / customer, so the RM's own
// words are read too. Pure.
const RM_PILOT_TX_MIN_CHARS_ = 300, RM_PILOT_TX_MAX_CHARS_ = 3000;
// 2026-12-19 (phase B2): the verdict lines of the AI call summary (last_call_summary - the NEWEST transcribed call): why it was
// not rated, intent level, deal blocker, commitments, next step. "Reason" lines and everything else (they quote the customer)
// are left out, and empty values ("None", "Not mentioned") too. One line, no pipes, at most 400 chars - read by the keyword
// rules only when the transcript itself matches none (historyEntryOutcomeGs_), never shown. Pure.
const RM_PILOT_AI_SUMMARY_FIELDS_RE_ = /^\s*[-*]*\s*\**\s*(not rated|intent level|deal blocker|commitments|expected next step|next step proposed|call outcome)\s*\**\s*:\s*\**\s*(.*)$/i;
function rmPilotAiSummaryVerdictGs_(summary) {
  const out = [];
  // 2026-12-20 (19 Dec 17:00 alert): the import keeps the whole summary on ONE line - "**Client Summary** - **Intent Level**: cold
  // *Reason*: ... - **Deal Blocker**: ..." - so every "**Field**:" starts a new line here first (a summary with real line breaks
  // reads the same). Before this the fallback never found a field.
  String(summary || '').replace(/\s+-\s+(?=\*\*)/g, '\n').replace(/(\*\*[A-Za-z][^*:\n]{1,40}\*\*\s*:)/g, '\n$1').split(/\r?\n/).forEach(function (line) {
    const m = RM_PILOT_AI_SUMMARY_FIELDS_RE_.exec(line);
    if (!m) return;
    // "None - Call outcome: client has already booked a flat": the AI often says None and then explains - keep the explanation.
    const v = m[2].replace(/\*+/g, '').replace(/\s*reason\s*:.*$/i, '').replace(/^\s*(none|n\/?a)\b(?=\s*[-.,;:\u2013\u2014(]|\s+[a-z])[\s\-.,;:\u2013\u2014(]*/i, '')
      .replace(/\b(call\s+outcome|rm\s+summary)\s*:\s*/gi, '').replace(/[|\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!v || /^(none|n\/?a|not\s+(explicitly\s+)?mentioned|none\s+mentioned|nil|-)\.?$/i.test(v)) return;
    out.push(v);
  });
  return out.join('; ').slice(0, 400);
}
// 2026-12-28 (28 Dec 17:00 alert, lead 2301893; Snehil: "Ask for one more call"): an unscored call under 300 chars is skipped (mostly network
// messages), but when it is the NEWEST call and the AI heard "not interested" on it, the refusal was lost and an older call decided the
// advice. It is now added as "refused on a short call" (never the transcript itself). Earlier short calls where somebody's turn opens with a
// no are added too, so a second refusal reads as final. The RM's own clear note on the same call still wins. Pure.
const RM_PILOT_SHORT_NO_RE_ = /Speaker[^:]{0,4}:\s*(?:नहीं|नही|नाही|no\b)|\bnot\s+interested\b/i;
function rmPilotShortRefusalsGs_(row, colIndex, calls, aiVerdict, noteTimes) {
  const isShort = function (c) { return c && !c.scored && c.text.length < RM_PILOT_TX_MIN_CHARS_; };
  if (!isShort(calls[0]) || !historyAiSaysNoGs_(aiVerdict)) return [];
  const logged = historyEntriesGs_(getVal_(row, colIndex, 'internal_status_comments'), getVal_(row, colIndex, 'stage_comments'));
  const out = [];
  let newer = null;
  calls.forEach(function (c, i) {
    if (!isShort(c) || (i > 0 && !RM_PILOT_SHORT_NO_RE_.test(c.text))) return;
    const t0 = rmPilotMinutesGs_(c.at);
    if (newer != null && newer - t0 <= RM_PILOT_SAME_CALL_MINS_) return; // the same call recorded twice, or a call-back at once
    const inCall = function (t) { return t >= t0 && t <= t0 + RM_PILOT_SAME_CALL_MINS_; };
    if (noteTimes.some(function (n) { return inCall(n.t) && !n.unclear; })) return;
    newer = t0;
    // A bare "[Call Connected]" or an unclear note logged for this call must not outrank it: the entry goes a minute after them.
    const at = logged.reduce(function (max, e) {
      const t = rmPilotMinutesGs_(String(e.ts).slice(0, 16));
      return e.statusKind !== 'noreach' && inCall(t) ? Math.max(max, t + 1) : max;
    }, t0);
    const iso = new Date(at * 60000).toISOString();
    out.push(c.by + ': Call transcript: client refused on a short call - ' + iso.slice(0, 10) + ' ' + iso.slice(11, 16));
  });
  return out;
}
// 2026-12-30 (30 Dec 10:00 and 13:00 alerts, lead 2303606): the client said only "Hello" and the RM asked "2-3 BHK क्या देख रहे हो?" - the RM's
// own question was read as the client's requirement. True when one of exactly two speakers said nothing but hello, the other spoke last and in
// at most 3 turns, and the call is under 600 chars. Kept this narrow because the speaker labels are not always right. Pure.
const RM_PILOT_HELLO_MAX_CHARS_ = 600;
function rmPilotOnlyHelloGs_(text) {
  const t = String(text || '');
  if (t.length >= RM_PILOT_HELLO_MAX_CHARS_) return false;
  const turns = [];
  t.replace(/(Speaker-?\s?\d*)\s*:\s*([\s\S]*?)(?=Speaker-?\s?\d*\s*:|$)/g, function (_m, who, said) {
    if (turns.length && turns[turns.length - 1].who === who) turns[turns.length - 1].n++;
    else turns.push({ who: who, n: 1 });
    turns[turns.length - 1].said = (turns[turns.length - 1].said || '') + ' ' + said;
    return '';
  });
  const names = turns.map(function (x) { return x.who; }).filter(function (w, i, all) { return all.indexOf(w) === i; });
  if (names.length !== 2) return false;
  const last = turns[turns.length - 1].who;
  const other = names[0] === last ? names[1] : names[0];
  const of = function (w) { return turns.filter(function (x) { return x.who === w; }); };
  const greetingOnly = of(other).every(function (x) { return !x.said.replace(/hello|हेलो|हैलो|हलो|[\s.,!?।\-]/gi, ''); });
  return greetingOnly && of(last).reduce(function (n, x) { return n + x.n; }, 0) <= 3;
}
const RM_PILOT_CUT_CALL_MINS_ = 5;
// True when neither the transcript nor the AI verdict says what came of the call. Pure.
function rmPilotSaysNothingGs_(text, aiVerdict) {
  const o = historyEntryOutcomeGs_({ comment: text + (aiVerdict ? HISTORY_AI_MARK_GS_ + aiVerdict + ']]' : '') });
  return o === 'Update' || o === 'No Real Update';
}
function rmPilotRowWithTranscriptsGs_(row, colIndex) {
  const raw = String(getVal_(row, colIndex, 'call_transcripts') || '');
  const ci = colIndex.internal_status_comments;
  if (!raw || ci == null || ci === -1) return row;
  if (/: Call transcript: /.test(String(row[ci] == null ? '' : row[ci]))) return row; // 2026-12-15: already merged (every email now does it)
  // 2026-12-15 (16 Dec 13:00 alert): the RM's own worded note on the SAME call wins over its transcript. A transcript is timed at
  // the call's start and the note is logged after it, so a worded comment (3+ words besides [tags]) dated from the call's start
  // to 30 minutes after it means the RM already said what happened - that transcript is skipped.
  const noteTimes = rmPilotWordedNoteTimesGs_(row, colIndex);
  let added = [];
  const recs = []; // the transcripts added, for the recorded-twice check below
  let cuts = null; // minutes at which the RM logged a cut call; read only when a transcript says nothing
  const cutTimes = function () {
    if (!cuts) {
      cuts = historyEntriesGs_(getVal_(row, colIndex, 'internal_status_comments'), getVal_(row, colIndex, 'stage_comments'))
        .filter(function (e) { return e.outcome === 'Call Declined' || e.outcome === 'Disconnected'; }).map(function (e) { return rmPilotMinutesGs_(String(e.ts).slice(0, 16)); });
    }
    return cuts;
  };
  // 2026-12-19 (phase B2): the AI summary belongs to the NEWEST call, which is the first transcript in the list.
  const aiVerdict = rmPilotAiSummaryVerdictGs_(getVal_(row, colIndex, 'last_call_summary'));
  raw.split(' || ').forEach(function (e, idx) {
    const m = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) (?:Phone|Dialer) (.+?)( \[quality \d+(?:\.\d+)?\/5\])?: ([\s\S]*)$/.exec(e);
    if (!m) return;
    const text = m[4].replace(/\s+/g, ' ').trim();
    if (!m[3] && text.length < RM_PILOT_TX_MIN_CHARS_) return;
    const t0 = rmPilotMinutesGs_(m[1]);
    const sameCall = noteTimes.filter(function (n) { return n.t >= t0 && n.t <= t0 + RM_PILOT_SAME_CALL_MINS_; });
    if (sameCall.length) {
      // 2026-12-23 (17:00 alert, user-approved; lead 2301259): the note says nothing the engine knows, but the AI heard a clear no on
      // this call - the AI verdict alone is added, a minute after the note, so it decides. "Cold" is not enough; the transcript stays out.
      if (idx === 0 && historyAiSaysNoGs_(aiVerdict) && HISTORY_STOP_GS_[inferOutcomeGs_(aiVerdict)] && sameCall.every(function (n) { return n.unclear; })) {
        const after = new Date((Math.max.apply(null, sameCall.map(function (n) { return n.t; })) + 1) * 60000).toISOString();
        added.push(m[2].replace(/:/g, ' ').trim() + ': Call transcript: .' + HISTORY_AI_MARK_GS_ + aiVerdict + ']] - ' + after.slice(0, 10) + ' ' + after.slice(11, 16));
      }
      return;
    }
    // Only when the transcript has no real result of its own, and the AI did not hear a reason to stop.
    const hello = rmPilotOnlyHelloGs_(text) && ['Update', 'No Real Update', 'Requirement Noted (No Status)'].indexOf(inferOutcomeGs_(text)) !== -1 &&
      !(idx === 0 && aiVerdict && HISTORY_STOP_GS_[inferOutcomeGs_(aiVerdict)]);
    const helloEntry = m[2].replace(/:/g, ' ').trim() + ': ' + HISTORY_HELLO_ONLY_GS_ + ', call disconnected - ' + m[1];
    if (hello && added.indexOf(helloEntry) !== -1) return; // the same call stored twice counts once
    // 2027-01-02 (17:00 alert, lead 2265172): the client cut the call after the greeting and the RM logged it ("[Call Declined] call disc"). When the
    // transcript says nothing either, it is that cut call - not a new talk that hides what the client said before ("not looking for property").
    if (!hello && rmPilotSaysNothingGs_(text, idx === 0 ? aiVerdict : '') && cutTimes().some(function (t) { return t >= t0 && t <= t0 + RM_PILOT_CUT_CALL_MINS_; })) return;
    recs.push({ i: added.length, key: m[1] + '|' + m[2], text: text.slice(0, RM_PILOT_TX_MAX_CHARS_), hello: hello });
    if (hello) {
      added.push(helloEntry);
      return;
    }
    added.push(m[2].replace(/:/g, ' ').trim() + ': Call transcript: ' + text.slice(0, RM_PILOT_TX_MAX_CHARS_).replace(/\|/g, '/') +
      (idx === 0 && aiVerdict ? HISTORY_AI_MARK_GS_ + aiVerdict + ']]' : '') + ' - ' + m[1]);
  });
  // 2026-12-30 (30 Dec 10:00 alert, lead 2282803): one call can be stored twice (same caller, same minute), and the copy that says nothing
  // ("Hello. How are you?") hid the one where the customer said "already bought". When one copy is clear, the unclear ones are left out.
  const drop = {};
  recs.forEach(function (r) {
    const copies = recs.filter(function (o) { return o.key === r.key; });
    if (copies.length < 2) return;
    const unclear = function (o) { return o.hello || ['Update', 'No Real Update'].indexOf(inferOutcomeGs_(o.text)) !== -1; };
    if (unclear(r) && copies.some(function (o) { return !unclear(o); })) drop[r.i] = true;
  });
  added = added.filter(function (_e, i) { return !drop[i]; });
  const calls = raw.split(' || ').map(function (e) {
    const m = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) (?:Phone|Dialer) (.+?)( \[quality \d+(?:\.\d+)?\/5\])?: ([\s\S]*)$/.exec(e);
    return m && { at: m[1], by: m[2].replace(/:/g, ' ').trim(), scored: !!m[3], text: m[4].replace(/\s+/g, ' ').trim() };
  });
  rmPilotShortRefusalsGs_(row, colIndex, calls, aiVerdict, noteTimes).forEach(function (e) { added.push(e); });
  if (!added.length) return row;
  const copy = row.slice();
  const own = String(row[ci] == null ? '' : row[ci]).trim();
  copy[ci] = (own ? own + ' | ' : '') + added.join(' | ');
  return copy;
}

// Minutes since the epoch for "YYYY-MM-DD HH:MM" (timezone-free: both sides use the sheet's own clock). Pure.
const RM_PILOT_SAME_CALL_MINS_ = 30;
function rmPilotMinutesGs_(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(String(s || '').trim());
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) / 60000 : NaN;
}
// The times of the lead's worded comments ("Name: text - YYYY-MM-DD HH:MM", 3+ words once [Ringing]-style tags are removed),
// from both comment columns. Bare stage changes ("Suspect", "Not Updated") are not worded. Each is { t: minutes, unclear: no
// keyword matches it }. Pure.
function rmPilotWordedNoteTimesGs_(row, colIndex) {
  const out = [];
  ['internal_status_comments', 'stage_comments'].forEach(function (k) {
    String(getVal_(row, colIndex, k) || '').split(' | ').forEach(function (e) {
      const m = /^[^:]+:\s*([\s\S]*?)\s-\s(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*$/.exec(e.trim());
      if (!m || /^Call transcript:/.test(m[1])) return;
      const words = m[1].replace(/\[[^\]]*\]/g, ' ').trim().split(/\s+/).filter(Boolean);
      if (words.length >= 3) out.push({ t: rmPilotMinutesGs_(m[2]), unclear: inferOutcomeGs_(m[1]) === 'Update' });
    });
  });
  return out;
}

// Email options (renderOvernightReportEmailHTML_ / plainTextReportGs_). Pure.
// follow (optional, 10:00 / 13:00): { slot, earlier: [{ label, ids }] } - adds a "Since" column and the cleared counts.
const RM_PILOT_OPP_ROW_BG_ = '#fef08a'; // yellow
function rmPilotReportOptsGs_(rmName, built, follow) {
  const due = built.due;
  const slot = (follow && follow.slot) || '17';
  const earlier = (follow && follow.earlier) || [];
  const sinceOf = function (id) {
    for (let i = 0; i < earlier.length; i++) if (earlier[i].ids.indexOf(id) !== -1) return 'On ' + earlier[i].label + ' list';
    return earlier.length ? 'New since ' + earlier[earlier.length - 1].label : '';
  };
  const dueIds = due.map(function (l) { return String(l.lead_id); });
  const cleared = earlier.map(function (e) {
    const done = e.ids.filter(function (id) { return dueIds.indexOf(id) === -1; }).length;
    return { label: e.label, done: done, total: e.ids.length };
  });
  // 2026-12-19 (owner: "the scope should have all open leads, but more focus on leads that were assigned in last 48 hrs"): the leads
  // given or claimed in the last 48 hours come first, in their own section; every other lead stays in its source section below.
  const isFresh = function (l) { return l.ageHours != null && l.ageHours <= RM_PILOT_FRESH_HOURS_; };
  const fresh = due.filter(isFresh);
  const bySource = {}, sources = [];
  due.filter(function (l) { return !isFresh(l); }).forEach(function (l) { if (!bySource[l.source]) { bySource[l.source] = []; sources.push(l.source); } bySource[l.source].push(l); });
  const opps = due.filter(function (l) { return isOppOrAbove_(l.stage); }).length;
  const freshSection = fresh.length ? [{
    heading: 'Assigned in the last ' + RM_PILOT_FRESH_HOURS_ + ' hours - start here', subheading: fresh.length + (fresh.length === 1 ? ' lead' : ' leads'),
    columns: ['Lead ID', 'Source', 'Stage', 'Project', 'Issue', 'Your Call Quality'].concat(earlier.length ? ['Since'] : [], ['Suggested Follow-up']),
    rows: fresh.map(function (l) {
      const q = (l.quality && l.quality.text) || 'Not scored yet';
      return [l.lead_id, l.source, l.stage, l.project, l.reason, q].concat(earlier.length ? [sinceOf(String(l.lead_id))] : [], [l.followup]);
    }),
    rowBg: fresh.map(function (l) { return isOppOrAbove_(l.stage) ? RM_PILOT_OPP_ROW_BG_ : ''; }),
  }] : [];
  const sections = freshSection.concat(sources.map(function (src) {
    const ls = bySource[src];
    return {
      heading: src, subheading: ls.length + (ls.length === 1 ? ' lead' : ' leads'),
      columns: ['Lead ID', 'Stage', 'Project', 'Issue', 'Your Call Quality'].concat(earlier.length ? ['Since'] : [], ['Suggested Follow-up']),
      rows: ls.map(function (l) {
        const q = (l.quality && l.quality.text) || 'Not scored yet';
        return [l.lead_id, l.stage, l.project, l.reason, q].concat(earlier.length ? [sinceOf(String(l.lead_id))] : [], [l.followup]);
      }),
      // Opportunity and above highlighted in yellow (owner, 2026-12-12).
      rowBg: ls.map(function (l) { return isOppOrAbove_(l.stage) ? RM_PILOT_OPP_ROW_BG_ : ''; }),
    };
  }));
  // (The "Visits, Revisits, HPOP and VC Done" list was removed from the email at the owner's request, 2026-12-12.)
  const clearedText = cleared.map(function (c) { return 'from the ' + c.label + ' list ' + c.done + ' of ' + c.total + ' cleared'; }).join(' · ');
  const kpis = [
    { value: due.length, label: due.length === 1 ? 'Lead To Action' : 'Leads To Action', bg: '#dbeafe', fg: '#2563eb' },
    { value: fresh.length, label: 'Assigned In Last ' + RM_PILOT_FRESH_HOURS_ + 'h', bg: '#fef3c7', fg: '#b45309' },
  ];
  cleared.forEach(function (c) { kpis.push({ value: c.done + ' / ' + c.total, label: 'Cleared From ' + c.label + ' List', bg: '#dcfce7', fg: '#15803d' }); });
  return {
    title: RM_PILOT_SLOTS_[slot].title,
    region: rmName,
    subtitle: 'Every lead source · ' + built.openCount + ' open lead' + (built.openCount === 1 ? '' : 's') + ', ' + due.length + ' need action' +
      (fresh.length ? ' (' + fresh.length + ' assigned in the last ' + RM_PILOT_FRESH_HOURS_ + ' hours)' : '') +
      (clearedText ? ' · ' + clearedText : ''),
    kpis: kpis.concat([
      { value: opps, label: 'Opportunities Waiting', bg: '#e0e7ff', fg: '#4338ca' },
    ]), // visit tiles removed at the owner's request, 2026-12-12
    action: due.length ? (fresh.length ? 'Start with the leads assigned in the last ' + RM_PILOT_FRESH_HOURS_ + ' hours (first section), then work down the rest: ' : 'Work down the list from the top: ') +
      'each source starts with your highest-stage leads. Follow the suggested next step and log the outcome on the lead.'
      : 'Nothing needs action right now - every open lead passes the SLA checks or has a follow-up planned, and every other opportunity was updated in the last 24 hours.',
    sections: sections,
    footerNote: 'Sent only to ' + rmName + ' (pilot), at 5 PM, 10 AM and 1 PM. Covers all your open leads in the leads tab - those given or claimed in the last 7 days and your ' +
      'Opportunity-and-above pipeline. Leads given or claimed in the last ' + RM_PILOT_FRESH_HOURS_ + ' hours are listed first. ' +
      'Below Opportunity a lead is listed when it fails one of the Operations SLA checks; Opportunity and above when nothing was logged on it for ' +
      RM_PILOT_NO_UPDATE_HOURS_ + ' hours. A lead with a follow-up still to come in the CRM is left out until then, unless nothing happened on it for ' +
      RM_PILOT_QUIET_DAYS_ + ' days. Sources in the order Google, Meta, Agency, Magnet, Homesfy, SMS, WebEngage, Portal, Referral, Telecalling, ' +
      'Databank; within each, the highest stage first; Opportunity and above in yellow. Your Call Quality = your own scored calls ' +
      'on the lead, newest first. The suggested follow-up reads every comment and call transcript on the lead.',
  };
}
function rmPilotSubjectGs_(rmName, dateLabel, preview, slot) {
  return (preview ? '[PREVIEW] ' : '') + '(' + rmName + ') ' + RM_PILOT_SLOTS_[slot || '17'].subject + ' - ' + dateLabel;
}
// Which slot a run at `now` is: from 15:00 the 5 PM list, before 12:00 the 10 AM one, else 1 PM (IST). Pure.
function rmPilotSlotOfGs_(now) {
  const h = Math.floor(((now.getTime() / 36e5 + 5.5) % 24 + 24) % 24); // IST hour (IST has no daylight saving)
  return h >= 15 ? '17' : h < 12 ? '10' : '13';
}
// The saved lists: { '<region>|<name lower>': { '17': { at, ids }, '10': { at, ids }, ... } }. Unreadable = {}.
function rmPilotReadListsGs_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(RM_PILOT_LISTS_PROP_) || '{}') || {}; } catch (e) { return {}; }
}
// The earlier lists this slot follows up on: the 5 PM list of the last 24 hours, and (for 13:00) today's 10 AM list. Pure.
function rmPilotEarlierListsGs_(lists, key, slot, now) {
  const mine = (lists && lists[key]) || {};
  const today = istDayKeyGs_(now);
  return RM_PILOT_FOLLOWS_[slot].map(function (s) {
    const l = mine[s];
    if (!l || !Array.isArray(l.ids) || !(l.at > 0) || l.at > now.getTime()) return null;
    const fresh = s === '17' ? now.getTime() - l.at <= 24 * 36e5 : istDayKeyGs_(new Date(l.at)) === today;
    return fresh ? { slot: s, label: RM_PILOT_SLOTS_[s].label, ids: l.ids.map(String) } : null;
  }).filter(Boolean);
}
// Records the list just sent. Never throws (a lost record only means the next send shows no "Since").
function rmPilotSaveListGs_(key, slot, now, ids) {
  try {
    const lists = rmPilotReadListsGs_();
    lists[key] = lists[key] || {};
    lists[key][slot] = { at: now.getTime(), ids: ids };
    PropertiesService.getScriptProperties().setProperty(RM_PILOT_LISTS_PROP_, JSON.stringify(lists));
  } catch (e) { Logger.log('RM pilot: could not save the ' + slot + ' list (' + e + ').'); }
}

// Sends one RM's report for one slot. ctx: { data, now, hierarchyData, ledger, slot }. Returns a short outcome. Throws on a send failure.
function rmPilotSendOneGs_(personName, ctx) {
  const slot = ctx.slot || rmPilotSlotOfGs_(ctx.now);
  const toRm = rmPilotSendsToRmGs_();
  const guardRegion = toRm ? 'rm' : 'preview';
  if (wasChReportSentTodayGs_(RM_PILOT_KIND_ + slot, guardRegion, personName)) return 'already sent today (' + RM_PILOT_SLOTS_[slot].label + ')';
  const me = lookupRmChain_((ctx.hierarchyData && ctx.hierarchyData.byRmNameLower) || {}, personName);
  const realTo = me && String(me.email || '').trim();
  if (toRm && !realTo) throw new Error(personName + ' has no RM_Hierarchy row with an email');
  const built = rmPilotBuildGs_(personName, ctx.data, ctx.now);
  if (!built.openCount && !built.activities.length) return 'no leads for ' + personName + ' in the leads tab - nothing sent';
  const listKey = guardRegion + '|' + String(personName).trim().toLowerCase();
  const earlier = rmPilotEarlierListsGs_(rmPilotReadListsGs_(), listKey, slot, ctx.now);
  const opts = rmPilotReportOptsGs_(personName, built, { slot: slot, earlier: earlier });
  const dateLabel = Utilities.formatDate(ctx.now, 'Asia/Kolkata', 'd MMM yyyy');
  const preview = !toRm || !!TEST_MODE_OVERRIDE_EMAIL_;
  const subject = rmPilotSubjectGs_(personName, dateLabel, preview, slot);
  const to = TEST_MODE_OVERRIDE_EMAIL_ || (toRm ? realTo : opsAlertEmailGs_());
  const day = istDayKeyGs_(ctx.now);
  const leadIds = built.due.map(function (l) { return String(l.lead_id); });
  emailLedgerTrackSendGs_(ctx.ledger, {
    emailId: emailLedgerIdGs_(EMAIL_LEDGER_JOB_RM_PILOT_, day, guardRegion, 'RM', personName + ' ' + slot, to), job: EMAIL_LEDGER_JOB_RM_PILOT_, dayKey: day,
    region: guardRegion, bucketLabel: personName + ' ' + RM_PILOT_SLOTS_[slot].label, primaryRole: 'RM', to: to, cc: '', subject: subject, leadIds: leadIds,
  }, function () {
    return sendGuardedEmailGs_({ to: to, subject: subject, plainBody: plainTextReportGs_(opts), htmlBody: renderOvernightReportEmailHTML_(opts), leadIds: leadIds },
      'send RM pilot report (' + personName + ')');
  });
  markChReportSentGs_(RM_PILOT_KIND_ + slot, guardRegion, personName);
  if (!TEST_MODE_OVERRIDE_EMAIL_ || ctx.saveList) rmPilotSaveListGs_(listKey, slot, ctx.now, leadIds);
  return (preview ? 'preview sent' : 'sent to the RM') + ' (' + RM_PILOT_SLOTS_[slot].label + '): ' + built.due.length + ' lead(s) to action, ' + built.activities.length + ' visit/VC entr(ies)';
}

// Sends every pilot RM's report for `slot` ('17' / '10' / '13'; anything else = the slot of the current time). Never throws: a
// failure is logged and ops are alerted. Trigger handlers below pass the slot (a trigger passes an event object, not a slot).
function sendRmDailyPilot(slotArg) {
  const people = rmPilotPeopleGs_();
  if (!people.length) { Logger.log('RM pilot: script property ' + RM_PILOT_PEOPLE_PROP_ + ' is empty - nobody to send to.'); return; }
  const now = new Date();
  const slot = RM_PILOT_SLOTS_[slotArg] ? slotArg : rmPilotSlotOfGs_(now);
  const waitProps = PropertiesService.getScriptProperties();
  if (emailJobMustWaitGs_('')) { // the leads import is late or missing: the watchdog sends this slot later (rmPilotResumeWaitingGs_)
    waitProps.setProperty(RM_PILOT_WAITING_PROP_, istDayKeyGs_(now) + '|' + slot);
    Logger.log('RM pilot: ' + RM_PILOT_SLOTS_[slot].label + ' waits for the leads import.');
    return;
  }
  waitProps.deleteProperty(RM_PILOT_WAITING_PROP_);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let data, hierarchyData, ledger = null;
  try {
    data = rmPilotWithPipelineRowsGs_(readEmailLeadsGs_(ss)); // each lead under its current RM
    hierarchyData = withRetry_(function () { return loadRmHierarchyAndEmails_(ss); }, 'loadRmHierarchyAndEmails_ (RM pilot)');
    try { ledger = emailLedgerOpenGs_(ss); } catch (ledgerErr) { Logger.log('RM pilot: email ledger unavailable (' + ledgerErr + ') - sending without it.'); }
  } catch (e) {
    Logger.log('RM pilot: could not read its data: ' + e);
    notifyOpsAlertGs_('RM pilot report FAILED - could not read its data', [String((e && e.message) || e)]);
    return;
  }
  people.forEach(function (personName) {
    try {
      Logger.log('RM pilot (' + personName + '): ' + rmPilotSendOneGs_(personName, { data: data, now: now, hierarchyData: hierarchyData, ledger: ledger, slot: slot }));
    } catch (e) {
      Logger.log('RM pilot report for ' + personName + ' failed: ' + e);
      notifyOpsAlertGs_('RM pilot report ' + (e && e.blockedByGuard ? 'BLOCKED' : 'FAILED') + ' - ' + personName, [String((e && e.message) || e)]);
    }
  });
}
// Watchdog: sends the slot that waited for the leads import. A slot is given up, with an alert, when the next slot has begun (5 PM: from 18:30).
const RM_PILOT_WAITING_PROP_ = 'RM_PILOT_WAITING';
function rmPilotResumeWaitingGs_(now) {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty(RM_PILOT_WAITING_PROP_);
  if (!raw) return null;
  const day = raw.split('|')[0], slot = raw.split('|')[1];
  if (day !== istDayKeyGs_(now) || slot !== rmPilotSlotOfGs_(now) || istFormatGs_(now, 'HH:mm') >= '18:30') {
    props.deleteProperty(RM_PILOT_WAITING_PROP_);
    notifyOpsAlertGs_('URGENT: RM pilot report NOT sent - ' + RM_PILOT_SLOTS_[slot].label + ' on ' + day, ['It waited for the leads import, which was not updated in time.'], { immediate: true });
    return 'missed';
  }
  sendRmDailyPilot(slot); // checks the import again; still late = keeps waiting
  return props.getProperty(RM_PILOT_WAITING_PROP_) ? 'waiting' : 'sent';
}
function sendRmDailyPilotNow() { sendRmDailyPilot(); }

// The next slot strictly after `now` + 5 minutes: { slot, at } at 10:00, 13:00 or 17:00 IST, today or tomorrow. Pure.
function rmPilotNextSlotGs_(now) {
  const day = 864e5, ist = 5.5 * 36e5;
  const midnight = Math.floor((now.getTime() + ist) / day) * day - ist; // today's IST midnight
  const from = now.getTime() + 5 * 6e4;
  const cands = [];
  [0, 1].forEach(function (d) { ['10', '13', '17'].forEach(function (s) { cands.push({ slot: s, at: new Date(midnight + d * day + RM_PILOT_SLOTS_[s].hour * 36e5) }); }); });
  return cands.filter(function (c) { return c.at.getTime() > from; })[0];
}
// Replaces the pilot's trigger(s) with one one-time trigger for the next slot. Returns that slot.
function rmPilotBookNextGs_(now) {
  const mine = rmPilotTriggerFnsGs_();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (mine.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t); });
  const next = rmPilotNextSlotGs_(now);
  ScriptApp.newTrigger(RM_PILOT_TRIGGER_FN_).timeBased().after(Math.max(6e4, next.at.getTime() - now.getTime())).create();
  return next;
}
// Trigger handler: book the next slot, then send this one (the slot of the time it runs). Never throws.
function sendRmPilotScheduled() {
  const now = new Date();
  try {
    const next = rmPilotBookNextGs_(now);
    Logger.log('RM pilot: next send booked for ' + Utilities.formatDate(next.at, 'Asia/Kolkata', 'd MMM HH:mm') + ' IST.');
  } catch (e) {
    Logger.log('RM pilot: could not book the next send: ' + e);
    notifyOpsAlertGs_('RM pilot - could not book the next send', [String((e && e.message) || e), 'Run setupRmDailyPilotTrigger() to restart the schedule.']);
  }
  sendRmDailyPilot(rmPilotSlotOfGs_(now));
}

// Counts only - no lead ids, names or numbers. Why the list is as long as it is: by issue, issue x stage, lead age, calls and
// source. Pure (returns log lines).
function rmPilotBreakdownGs_(built) {
  const count = function (keyFn) {
    const m = {};
    built.due.forEach(function (l) { const k = keyFn(l); m[k] = (m[k] || 0) + 1; });
    return Object.keys(m).sort(function (a, b) { return m[b] - m[a] || a.localeCompare(b); }).map(function (k) { return k + ' ' + m[k]; }).join(', ');
  };
  const issue = function (l) { return /^No update for /.test(l.reason) ? 'No update 24h+ (Opportunity and above)' : l.reason; };
  const age = function (l) { return l.ageHours == null ? 'age unknown' : l.ageHours < 24 ? 'under 24h' : l.ageHours < 48 ? '24-48h' : l.ageHours < 96 ? '2-4 days' : '4-7 days'; };
  const calls = function (l) { return l.calls <= 0 ? '0 calls' : l.calls === 1 ? '1 call' : l.calls <= 3 ? '2-3 calls' : l.calls <= 9 ? '4-9 calls' : '10+ calls'; };
  return [
    'Leads to action: ' + built.due.length + ' of ' + built.openCount + ' open',
    'By issue: ' + count(issue),
    'By issue and stage: ' + count(function (l) { return issue(l) + ' / ' + l.stage; }),
    'By lead age: ' + count(age),
    'By issue and age: ' + count(function (l) { return issue(l) + ' / ' + age(l); }),
    'By customer calls: ' + count(calls),
    'By source: ' + count(function (l) { return l.source; }),
  ];
}
// Run by hand from the editor: logs the breakdown for each pilot RM. Sends nothing, writes nothing.
function rmPilotBreakdownNow() {
  const now = new Date();
  const data = rmPilotWithPipelineRowsGs_(readEmailLeadsGs_(SpreadsheetApp.getActiveSpreadsheet()));
  rmPilotPeopleGs_().forEach(function (personName, i) {
    Logger.log('RM pilot breakdown, person ' + (i + 1) + ':\n' + rmPilotBreakdownGs_(rmPilotBuildGs_(personName, data, now)).join('\n'));
  });
}

// The pilot's own trigger handlers, current and earlier designs (all removed on setup / remove).
function rmPilotTriggerFnsGs_() {
  return [RM_PILOT_TRIGGER_FN_, 'sendRmDailyPilot', 'sendRmPilot17', 'sendRmPilot10', 'sendRmPilot13'];
}
// Starts (or restarts) the schedule: one one-time trigger for the next of 10:00 / 13:00 / 17:00 IST; each run books the next.
function setupRmDailyPilotTrigger() {
  const next = rmPilotBookNextGs_(new Date());
  Logger.log('RM pilot schedule started: next send ' + RM_PILOT_SLOTS_[next.slot].label + ', ' + Utilities.formatDate(next.at, 'Asia/Kolkata', 'd MMM HH:mm') + ' IST.');
}
// Stops the pilot: removes its triggers. Nothing else to undo.
function removeRmDailyPilotTrigger() {
  const mine = rmPilotTriggerFnsGs_();
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) { if (mine.indexOf(t.getHandlerFunction()) !== -1) { ScriptApp.deleteTrigger(t); n++; } });
  Logger.log('RM pilot: removed ' + n + ' trigger(s).');
}

// =====================================================================================================================================
// 2026-12-19 (user: "create a new email for reporting [the pilot RM]'s summary at 18:30 also add an option to send it now to me in it,
// with only current details"): the PILOT USAGE email - one per pilot RM, to the ops address only, sent by the 18:30 job
// (sendLeadHighlightSummary, CycleReport.gs - no new trigger). sendRmPilotUsageReportNow() sends it at any time with what is true
// right now; showRmPilotUsageReportNow() only logs it.
// Opens and replies cannot be seen from Apps Script, so "usage" = what happened to the leads the emails listed:
//   - today's cycle (yesterday 5 PM, today 10 AM, 1 PM): sent or not, leads, carried forward vs cleared between them;
//   - the LATEST list, lead by lead: worked since that email (a call or a dated comment after it) or not, and how many emails in a
//     row it has been on. Lead ids, stages and sources only. Closing the lead is work too (owner, 2027-01-02: 7 leads closed after the 5 PM
//     email were reported as "Not touched"); a claim moved to another RM or closed by the CRM itself is neither.
// Evidence: Email_Ledger rows of job rmPilot (ACCEPTED) and today's leads tab.
const RM_PILOT_USAGE_SENT_PROPERTY_ = 'RM_PILOT_USAGE_SENT_DAY';
const RM_PILOT_USAGE_LOOKBACK_DAYS_ = 8;
const RM_PILOT_USAGE_CYCLE_ = [
  { key: 's17', slot: '17', dayOffset: -1, label: '5 PM (yesterday)' },
  { key: 's10', slot: '10', dayOffset: 0, label: '10 AM' },
  { key: 's13', slot: '13', dayOffset: 0, label: '1 PM' },
];

// The latest dated stamp ('yyyy-MM-dd HH:mm') in a comment trail, as a Date (IST), or null. Pure.
function rmPilotLastCommentAtGs_(text) {
  let best = null;
  String(text || '').replace(/(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/g, function (m, d, h, mi) {
    const at = new Date(d + 'T' + h + ':' + mi + ':00+05:30');
    if (!isNaN(at.getTime()) && (!best || at > best)) best = at;
    return m;
  });
  return best;
}

// Closing reasons the CRM writes itself: the RM did nothing.
const RM_PILOT_CRM_CLOSED_RE_ = /^(moved claim|the lead has not been converted|clos(ing|ed) (this )?lead as )/i;
// What one RM's own row says: { at: when it was given, call: their newest call, closed: null or { at, byCrm } }. Pure.
function rmPilotUsageOwnGs_(row, colIndex, heads) {
  const i = heads.indexOf('lead_closed_at'), reason = String(getVal_(row, colIndex, 'lead_closing_reason') || '').trim();
  return { at: parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at')), call: parseSlaDateGs_(getVal_(row, colIndex, 'last_rm_call_at')),
    closed: rmPilotIsClosedGs_(row, colIndex) ? { at: i === -1 ? null : parseSlaDateGs_(row[i]), byCrm: !reason || RM_PILOT_CRM_CLOSED_RE_.test(reason) } : null };
}

// Pure. input: { person, ledgerRows: [Email_Ledger rows as objects], leads: { id: { stage, source, lastCall, lastComment, own: { rm name: rmPilotUsageOwnGs_ } } }, now }.
function rmPilotUsageDataGs_(input) {
  const now = input.now;
  const today = istDayKeyGs_(now);
  const dayOf = function (off) { return istDayKeyGs_(new Date(now.getTime() + off * 864e5)); };
  const person = String(input.person || '').trim();
  const pl = person.toLowerCase();
  // every accepted pilot email of this person, oldest first
  const sends = (input.ledgerRows || []).filter(function (r) {
    return r.job === EMAIL_LEDGER_JOB_RM_PILOT_ && String(r.status || '') === EMAIL_LEDGER_STATUS_.ACCEPTED &&
      String(r.bucket_label || '').toLowerCase().indexOf(pl + ' ') === 0;
  }).map(function (r) {
    let ids = [];
    try { ids = JSON.parse(String(r.lead_ids_json || '[]')).map(String); } catch (e) { ids = []; }
    const lab = String(r.bucket_label).slice(person.length).trim();
    const slot = Object.keys(RM_PILOT_SLOTS_).filter(function (s) { return RM_PILOT_SLOTS_[s].label === lab; })[0] || '';
    const at = r.finished_at instanceof Date ? r.finished_at : null;
    return { day: emailLedgerDayKeyOfGs_(r.cycle_day), slot: slot, at: at, ids: ids, preview: String(r.region || '') === 'preview' };
  }).filter(function (s) { return s.slot && s.at && s.at <= now; })
    .sort(function (a, b) { return a.at - b.at; });
  const cycle = RM_PILOT_USAGE_CYCLE_.map(function (c) {
    const day = dayOf(c.dayOffset);
    const hit = sends.filter(function (s) { return s.day === day && s.slot === c.slot; }).pop();
    return { key: c.key, label: c.label, day: day, sent: !!hit, at: hit ? hit.at : null, ids: hit ? hit.ids : [] };
  });
  const step = function (a, b) {
    if (!a.sent || !b.sent) return null;
    const next = {}; b.ids.forEach(function (id) { next[id] = true; });
    const kept = a.ids.filter(function (id) { return next[id]; }).length;
    return { from: a.label, to: b.label, prev: a.ids.length, carried: kept, cleared: a.ids.length - kept, added: b.ids.filter(function (id) { return a.ids.indexOf(id) === -1; }).length };
  };
  const steps = [step(cycle[0], cycle[1]), step(cycle[1], cycle[2])].filter(Boolean);
  const latest = sends.length ? sends[sends.length - 1] : null;
  const rows = latest ? latest.ids.map(function (id) {
    let streak = 0;
    for (let i = sends.length - 1; i >= 0 && sends[i].ids.indexOf(id) !== -1; i--) streak++;
    const l = (input.leads || {})[id];
    const own = (l && l.own && l.own[normPersonName_(person)]) || {}, closed = own.closed || null;
    const last = l ? [l.lastCall, l.lastComment, own.call, closed && !closed.byCrm ? closed.at : null].filter(function (d) { return d instanceof Date; }).sort(function (a, b) { return b - a; })[0] || null : null;
    const worked = !!(last && last > latest.at) || !!(closed && !closed.byCrm); // it was open in the email, so a closure came after the data of that email
    return { id: id, inTab: !!l, stage: l ? l.stage : '', source: l ? l.source : '', streak: streak, lastActivity: last, closed: closed,
      worked: worked, gone: !!closed && !worked, workedToday: !!(last && istDayKeyGs_(last) === today) };
  }).sort(function (a, b) { return (a.worked - b.worked) || (b.streak - a.streak) || (a.id < b.id ? -1 : 1); }) : [];
  return {
    person: person, today: today, cycle: cycle, steps: steps,
    latest: latest ? { label: RM_PILOT_SLOTS_[latest.slot].label, day: latest.day, at: latest.at, preview: latest.preview, count: latest.ids.length } : null,
    rows: rows,
    worked: rows.filter(function (r) { return r.worked; }).length,
    untouched: rows.filter(function (r) { return r.inTab && !r.worked && !r.gone; }).length,
    gone: rows.filter(function (r) { return r.gone; }).length,
    notInTab: rows.filter(function (r) { return !r.inTab; }).length,
    longStreak: rows.filter(function (r) { return r.streak >= 5 && !r.closed; }).length,
  };
}

// Pure: { subject, plainBody, html } for one person's usage data.
function rmPilotUsageRenderGs_(d, now) {
  const FONT = 'font-family:Arial,Helvetica,sans-serif;';
  const fmt = function (at, p) { return at ? Utilities.formatDate(at, 'Asia/Kolkata', p) : ''; };
  const dayLabel = fmt(now, 'd MMM');
  const subject = 'RM pilot usage - ' + d.person + ' - ' + dayLabel + ' (as of ' + fmt(now, 'HH:mm') + ')';
  const pct = function (n, t) { return t ? Math.round(100 * n / t) + '%' : '-'; };
  const cycleLines = d.cycle.map(function (c) { return c.label + ': ' + (c.sent ? c.ids.length + ' lead(s), sent ' + fmt(c.at, 'HH:mm') : 'not sent'); });
  const stepLines = d.steps.map(function (s) { return s.from + ' -> ' + s.to + ': ' + s.cleared + ' of ' + s.prev + ' cleared, ' + s.carried + ' carried forward, ' + s.added + ' new'; });
  const head = d.latest ? 'Latest email: ' + d.latest.label + ' ' + fmt(d.latest.at, 'd MMM HH:mm') + (d.latest.preview ? ' (preview only - the RM did not get it)' : '') + ' with ' + d.latest.count + ' lead(s). Since then: ' +
    d.worked + ' worked (' + pct(d.worked, d.latest.count) + '), ' + d.untouched + ' not touched' + (d.gone ? ', ' + d.gone + ' moved to another RM or closed by the CRM' : '') + (d.notInTab ? ', ' + d.notInTab + ' no longer in the leads tab' : '') + '. ' +
    d.longStreak + ' open lead(s) have been on 5+ emails in a row.' : 'No pilot email has been sent yet.';
  const closedText = function (r, p) { return (r.gone ? 'moved to another RM or closed by the CRM' : 'closed') + (r.closed.at ? ' ' + fmt(r.closed.at, p) : ''); };
  const rowText = function (r) {
    return r.id + ' | ' + (r.inTab ? r.stage + ' | ' + r.source : 'not in the leads tab now') + ' | on ' + r.streak + ' email(s) in a row | ' +
      (r.closed ? closedText(r, 'd MMM HH:mm') : r.worked ? 'worked ' + fmt(r.lastActivity, 'd MMM HH:mm') : r.lastActivity ? 'not touched since (last ' + fmt(r.lastActivity, 'd MMM HH:mm') + ')' : 'no activity on record');
  };
  const plain = ['RM pilot usage - ' + d.person + ' - ' + dayLabel + ' (as of ' + fmt(now, 'HH:mm') + ' IST)', '', head, '', "Today's cycle:"].concat(cycleLines, stepLines, ['', 'Latest list, not touched first:'],
    d.rows.map(rowText), ['', 'Opens and replies cannot be seen from Apps Script - "worked" = a call, a dated comment or a change on the lead after the email was sent, or the RM closed it. Source: Email_Ledger and the leads tab.']);
  const card = function (v, label, bg, fg) {
    return '<td width="25%" style="padding:4px;"><div style="background:' + bg + '; border-radius:8px; padding:10px 6px; text-align:center; ' + FONT + '"><div style="font-size:22px; font-weight:700; color:' + fg + ';">' + v + '</div>' +
      '<div style="font-size:11px; color:#4b5563;">' + esc_(label) + '</div></div></td>';
  };
  const cards = d.latest ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;"><tr>' +
    card(d.latest.count, 'on the ' + d.latest.label + ' list', '#e0e7ff', '#3730a3') + card(d.worked, 'worked since', '#dcfce7', '#047857') +
    card(d.untouched, 'not touched', '#fee2e2', '#b91c1c') + card(d.longStreak, 'open, on 5+ emails in a row', '#fef3c7', '#92400e') + '</tr></table>' : '';
  const cell = function (v, style) { return '<td style="padding:3px 6px; color:#1f2937; ' + (style || '') + FONT + '">' + v + '</td>'; };
  const cycleHtml = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb; border-collapse:collapse; font-size:12px; margin-top:6px;">' +
    '<tr style="background:#eef2ff;">' + ['Email', 'Leads', 'Sent at', 'Cleared from previous', 'Carried forward'].map(function (h) { return '<td style="padding:4px 6px; color:#4338ca; font-size:10px; text-transform:uppercase; font-weight:700; ' + FONT + '">' + h + '</td>'; }).join('') + '</tr>' +
    d.cycle.map(function (c, i) {
      const s = i ? d.steps.filter(function (x) { return x.to === c.label; })[0] : null;
      return '<tr style="border-top:1px solid #f3f4f6;">' + cell(esc_(c.label)) + cell(c.sent ? c.ids.length : '-') + cell(c.sent ? fmt(c.at, 'd MMM HH:mm') : '<span style="color:#b91c1c;">not sent</span>') +
        cell(s ? '<b style="color:#047857;">' + s.cleared + '</b> of ' + s.prev : '-') + cell(s ? '<b style="color:#b91c1c;">' + s.carried + '</b>' : '-') + '</tr>';
    }).join('') + '</table>';
  const listHtml = d.rows.length ? '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb; border-collapse:collapse; font-size:12px; margin-top:6px;">' +
    '<tr style="background:#eef2ff;">' + ['Lead', 'Stage', 'Source', 'Emails in a row', 'Since the email'].map(function (h) { return '<td style="padding:4px 6px; color:#4338ca; font-size:10px; text-transform:uppercase; font-weight:700; ' + FONT + '">' + h + '</td>'; }).join('') + '</tr>' +
    d.rows.map(function (r) {
      const status = r.closed ? '<span style="color:' + (r.gone ? '#6b7280' : '#047857') + '; font-weight:700;">' + esc_(closedText(r, 'd MMM HH:mm').replace(/^./, function (x) { return x.toUpperCase(); })) + '</span>' :
        r.worked ? '<span style="color:#047857; font-weight:700;">Worked ' + fmt(r.lastActivity, 'd MMM HH:mm') + '</span>' :
        !r.inTab ? '<span style="color:#6b7280;">Not in the leads tab now</span>' :
        '<span style="color:#b91c1c; font-weight:700;">Not touched</span>' + (r.lastActivity ? ' <span style="color:#6b7280;">(last ' + fmt(r.lastActivity, 'd MMM HH:mm') + ')</span>' : '');
      return '<tr style="border-top:1px solid #f3f4f6;' + (!r.worked && !r.gone && r.inTab ? ' background:#fff7f7;' : '') + '">' + cell(esc_(r.id)) + cell(esc_(r.stage || '-')) + cell(esc_(r.source || '-')) +
        cell(r.streak, r.streak >= 5 ? 'font-weight:700; color:#b45309; ' : '') + cell(status) + '</tr>';
    }).join('') + '</table>' : '';
  const html = '<div style="' + FONT + ' max-width:680px; margin:0 auto; background:#ffffff; color:#1f2937;">' +
    '<div style="background:#4338ca; padding:20px 24px;"><div style="color:#c7d2fe; font-size:11px; letter-spacing:1.4px; text-transform:uppercase; font-weight:700; margin-bottom:6px; ' + FONT + '">Lead Funnel · RM Pilot Usage</div>' +
    '<div style="color:#ffffff; font-size:21px; font-weight:700; margin-bottom:4px; ' + FONT + '">' + esc_(d.person) + ' - ' + esc_(dayLabel) + '</div>' +
    '<div style="color:#e0e7ff; font-size:12.5px; ' + FONT + '">As of ' + esc_(fmt(now, 'HH:mm')) + ' IST · what happened to the leads the pilot emails listed</div></div>' +
    '<div style="margin-top:10px; font-size:13px; color:#374151; ' + FONT + '">' + esc_(head) + '</div>' + cards +
    '<div style="margin-top:18px; font-size:14px; font-weight:700; ' + FONT + '">Today\'s cycle</div>' + cycleHtml +
    (d.rows.length ? '<div style="margin-top:18px; font-size:14px; font-weight:700; ' + FONT + '">Latest list (' + esc_(d.latest.label) + ') - not touched first</div>' + listHtml : '') +
    '<div style="margin-top:16px; font-size:10.5px; color:#9ca3af; ' + FONT + '">Opens and replies cannot be seen from Apps Script - "worked" = a call, a dated comment or a change on the lead after the email was sent, or the RM closed it. Source: Email_Ledger and the leads tab. To get this email again with the latest details, run sendRmPilotUsageReportNow in the script editor.</div>' +
    '</div>';
  return { subject: subject, plainBody: plain.join('\n'), html: html };
}

// Reads the evidence and builds one email per pilot RM. Read-only.
function buildRmPilotUsageReportsGs_(ss, now) {
  const people = rmPilotPeopleGs_();
  if (!people.length) return [];
  const ledger = ss.getSheetByName(EMAIL_LEDGER_SHEET_);
  const ledgerRows = ledger ? emailLedgerReadRowsGs_(ledger, EMAIL_LEDGER_HEADERS_, istDayKeyGs_(new Date(now.getTime() - RM_PILOT_USAGE_LOOKBACK_DAYS_ * 864e5))) : [];
  const tab = readLeadsTab_(ss);
  const colIndex = rmPilotColIndexGs_(tab), heads = (tab.headers || []).map(function (h) { return String(h || '').trim().toLowerCase(); });
  const leads = {}, owned = {};
  // The pilot lists can hold Opportunity+ leads that the import now files as row_scope Pipeline (readLeadsTab_ keeps those apart), so
  // both sets are looked up here - otherwise those leads would read as "not in the leads tab".
  (tab.dataRows || []).concat(tab.pipelineRows || []).forEach(function (row) {
    const id = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!id) return;
    const newest = function (list) { return list.filter(Boolean).sort(function (a, b) { return b - a; })[0] || null; };
    const lastCall = newest([parseSlaDateGs_(getVal_(row, colIndex, 'last_connect_time')), parseSlaDateGs_(getVal_(row, colIndex, 'last_log_updated_at'))]);
    const lastComment = newest([rmPilotLastCommentAtGs_(getVal_(row, colIndex, 'internal_status_comments')), rmPilotLastCommentAtGs_(getVal_(row, colIndex, 'stage_comments'))]);
    const key = normPersonName_(getVal_(row, colIndex, 'RM')), own = rmPilotUsageOwnGs_(row, colIndex, heads), owns = (owned[id] = owned[id] || {});
    if (!owns[key] || (own.at && (!owns[key].at || own.at > owns[key].at))) owns[key] = own; // the newest copy, as in the email
    const prev = leads[id];
    const cand = { stage: overnightStatusLabelGs_(String(getVal_(row, colIndex, 'current_stage') || '').trim()),
      source: teamOtherSourceLabelGs_(String(getVal_(row, colIndex, 'group_source') || '').trim(), ''), lastCall: lastCall, lastComment: lastComment, own: owns };
    if (!prev) { leads[id] = cand; return; }
    if (lastCall && (!prev.lastCall || lastCall > prev.lastCall)) prev.lastCall = lastCall;
    if (lastComment && (!prev.lastComment || lastComment > prev.lastComment)) prev.lastComment = lastComment;
  });
  return people.map(function (person) {
    const data = rmPilotUsageDataGs_({ person: person, ledgerRows: ledgerRows, leads: leads, now: now });
    const out = rmPilotUsageRenderGs_(data, now);
    out.data = data;
    return out;
  });
}

// opts.force: send even if already sent today (the Now function). opts.now: tests. Sends to the ops address only.
function sendRmPilotUsageReport_(opts) {
  const o = opts || {};
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = o.now || new Date();
  const day = istDayKeyGs_(now);
  if (!o.force && !TEST_MODE_OVERRIDE_EMAIL_) {
    let sentDay = '';
    try { sentDay = PropertiesService.getScriptProperties().getProperty(RM_PILOT_USAGE_SENT_PROPERTY_) || ''; } catch (e) { sentDay = ''; }
    if (sentDay === day) { Logger.log('RM pilot usage email for ' + day + ' was already sent - not sending again (use sendRmPilotUsageReportNow to send it on purpose).'); return []; }
  }
  const built = buildRmPilotUsageReportsGs_(ss, now);
  if (!built.length) { Logger.log('RM pilot usage: script property ' + RM_PILOT_PEOPLE_PROP_ + ' is empty - nothing to report.'); return []; }
  const to = TEST_MODE_OVERRIDE_EMAIL_ || opsAlertEmailGs_();
  built.forEach(function (b) {
    sendGuardedEmailGs_({ to: to, subject: (TEST_MODE_OVERRIDE_EMAIL_ ? '[TEST MODE] ' : '') + b.subject, plainBody: b.plainBody, htmlBody: b.html }, 'send the RM pilot usage email');
    Logger.log('RM pilot usage email sent: ' + b.subject);
  });
  if (!TEST_MODE_OVERRIDE_EMAIL_ && !o.force) {
    try { PropertiesService.getScriptProperties().setProperty(RM_PILOT_USAGE_SENT_PROPERTY_, day); } catch (e2) { Logger.log('Could not record the RM pilot usage email as sent: ' + e2); }
  }
  return built;
}

// Sends the usage email NOW, to the ops address, with what is true right now. Safe at any time.
function sendRmPilotUsageReportNow() { sendRmPilotUsageReport_({ force: true }); }

// Logs the usage email as it would be sent right now. Sends nothing.
function showRmPilotUsageReportNow() {
  buildRmPilotUsageReportsGs_(SpreadsheetApp.getActiveSpreadsheet(), new Date()).forEach(function (b) { Logger.log(b.subject); Logger.log(b.plainBody); });
}
