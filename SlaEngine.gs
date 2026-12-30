/**
 * SLA Engine — the 5 SLA compliance rules (Inactive-RM Lead Added / Not
 * Updated / No follow up in last 4 hours / Behind on Today's Calls / Stuck 48h+),
 * faithfully ported from dashboard.html's enrichLead, plus the shared
 * priority order for picking "the" issue when a lead qualifies for more
 * than one. Used by MovementTracker.gs (writeSlaHistorySnapshot_, for the
 * automatic SLA_History capture) AND by OvernightEmailer.gs/
 * AllIssuesEmailer.gs (via primaryIssueGs_, to decide which flagged
 * leads get an email and what issue label to show).
 *
 * Split out of MovementTracker.gs/OvernightEmailer.gs (2026-08-28) as
 * part of a full compartmentalization pass — this logic was never
 * specific to either script, just historically defined wherever it was
 * first needed. Moving code between .gs files in the SAME Apps Script
 * project has no functional effect (one shared namespace across every
 * file in a project) — this is a pure organization change.
 *
 * Depends on Core.gs (getVal_, isOpenLead_, canonicalStage_,
 * istDayKeyGs_) and FollowupEngine.gs
 * (latestCommentTimestamp_) — load order
 * between files doesn't matter to Apps Script (see Core.gs's own note),
 * this is just documenting the real dependency.
 *
 * Mirrors dashboard.html's CONFIG values these rules depend on — keep in
 * sync if either changes.
 *
 * ============================== SETUP ==============================
 * Paste this in as its own file, alongside every other file in this
 * project. See Core.gs's own setup note for the full file list.
 * ================================================================================
 */

const LEAD_GRACE_HOURS_ = 3;
const LEAD_LIFECYCLE_HOURS_ = 48;
// 2026-11-02 (user request): "Behind on Today's Calls" is cumulative per CUSTOMER - every RM's calls on the customer count
// together - and must reach 5 within the first 24h after the customer's first assignment and 10 by 48h (and stay >= 10 after).
// It replaced a per-RM daily minimum (MIN_CALLS_PER_DAY_, 3 since 2026-10-19, 5 before), removed 2026-11-18 (lead-check audit F6)
// once nothing read it - its dashboard twin CONFIG.MIN_CALLS_PER_DAY went 2026-11-13 (F1).
const MIN_CALLS_24H_ = 5;
const MIN_CALLS_48H_ = 10;

// Customer (client_id, else lead_id) -> { total, firstAssigned }: total = the sum of call_attempts over the customer's DISTINCT
// lead ids (every RM copy of one lead id carries the same counter, so a lead id counts once - its highest value); firstAssigned =
// the earliest lead_assigned_at of those rows. Built by readLeadsTab_ and looked up per row; a row read any other way (tests,
// a hand-built row) has no entry and falls back to its own counter and assignment time.
let SLA_CALL_GROUP_BY_ROW_ = new WeakMap();
// The customer's pooled calls and the target that applies now ({ total, target }), for the email text; null for an undatable row.
function customerCallProgressGs_(row, colIndex, now) {
  const created = parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at'));
  if (!created) return null;
  const own = Number(getVal_(row, colIndex, 'call_attempts')) || 0;
  const grp = SLA_CALL_GROUP_BY_ROW_.get(row) || { total: own, firstAssigned: created };
  const ageH = (now.getTime() - (grp.firstAssigned || created).getTime()) / 36e5;
  return { total: Math.max(grp.total, own), target: ageH <= 24 ? MIN_CALLS_24H_ : MIN_CALLS_48H_ };
}
// N-4 (audit 2026-11-04, user decision): only the customer's CURRENT leads are pooled - OPEN rows (isOpenLead_) assigned no more
// than LEAD_LIFECYCLE_HOURS_ before the customer's newest open assignment. A closed lead, or an older enquiry of the same customer,
// no longer lends its lifetime call count or its old age to a new lead. A row left out of the pool gets no entry and falls back to
// its own counter and assignment time. An undatable open row is pooled (its age cannot be judged). KEEP IN SYNC with
// js/core-lead-model.js indexCustomerCallTotals.
function indexCustomerCallTotalsGs_(rows, colIndex) {
  const keyOf = function (row) {
    const c = String(getVal_(row, colIndex, 'client_id') || '').trim();
    return c || ('l:' + String(getVal_(row, colIndex, 'lead_id') || '').trim());
  };
  const candidates = {}; // customer key -> [{ row, id, at }]
  rows.forEach(function (row) {
    const id = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!id) return;
    if (!isOpenLead_(getVal_(row, colIndex, 'current_stage'), getVal_(row, colIndex, 'closing_reason'), getVal_(row, colIndex, 'lead_closing_reason'))) return;
    const k = keyOf(row);
    (candidates[k] = candidates[k] || []).push({ row: row, id: id, at: parseSlaDateGs_(getVal_(row, colIndex, 'lead_assigned_at')) });
  });
  Object.keys(candidates).forEach(function (k) {
    const list = candidates[k];
    const newest = list.reduce(function (m, c) { return c.at && (!m || c.at > m) ? c.at : m; }, null);
    const cutoffMs = newest ? newest.getTime() - LEAD_LIFECYCLE_HOURS_ * 36e5 : -Infinity;
    const pooled = list.filter(function (c) { return !c.at || c.at.getTime() >= cutoffMs; });
    const byLead = {};
    let firstAssigned = null;
    pooled.forEach(function (c) {
      byLead[c.id] = Math.max(byLead[c.id] || 0, Number(getVal_(c.row, colIndex, 'call_attempts')) || 0);
      if (c.at && (!firstAssigned || c.at < firstAssigned)) firstAssigned = c.at;
    });
    const total = Object.keys(byLead).reduce(function (s, id) { return s + byLead[id]; }, 0);
    pooled.forEach(function (c) { SLA_CALL_GROUP_BY_ROW_.set(c.row, { total: total, firstAssigned: firstAssigned }); });
  });
}
const FOLLOWUP_REVIEW_HOURS_ = 4;
const WORK_START_HOUR_ = 9;
const WORK_END_HOUR_ = 19;

// SE-2 (2026-10-13): lead_assigned_at / last_connect_time read the way the dashboard's parseDate (js/core-lead-model.js)
// reads them. A real Date cell is used as is (an invalid one is null). A text cell is parsed too, instead of being treated as
// "no date": "YYYY-MM-DD HH:MM[:SS]" (space or T) and a bare "YYYY-MM-DD" are IST wall time (+05:30), and anything else is
// handed to new Date() (which handles an explicit zone such as "...Z" / "+05:30"). Numbers and other types stay null, as before.
function parseSlaDateGs_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return null;
  const dt = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  let d;
  if (dt) d = new Date(dt[1] + '-' + dt[2] + '-' + dt[3] + 'T' + dt[4] + ':' + dt[5] + ':' + (dt[6] || '00') + '+05:30');
  else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) d = new Date(s + 'T00:00:00+05:30');
  else d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

// Faithful port of the 5 SLA rules dashboard.html's enrichLead computes —
// see that function for the canonical definitions this must stay
// traceable back to. Only computes what SLA_History needs (isOpenLead +
// the 5 rules), not the many other fields enrichLead also derives purely
// for the dashboard's own UI (sibling pooling, multi-agent detection, etc.)
// DR-10 (2026-10-13): KEEP IN SYNC with DailyRmIssueLog.gs computeRmPerfEligibilityGs_, which copies this function's
// open / dated / grace / 48h eligibility - a change to those gates here must be made there too. Both read lead_assigned_at /
// last_connect_time through parseSlaDateGs_ (that copy via rmPerfDateCellGs_ since 2026-10-15, SE-2), so a text date cell is
// read the same way on both sides.
function computeSlaFlags_(row, colIndex, now, baselineMap) {
  const stage = getVal_(row, colIndex, 'current_stage');
  const closingReason = getVal_(row, colIndex, 'closing_reason');
  const leadClosingReason = getVal_(row, colIndex, 'lead_closing_reason');
  const isOpenLead = isOpenLead_(stage, closingReason, leadClosingReason);

  const flags = {
    isOpenLead: isOpenLead,
    inactiveRmNewLead: false, isNotUpdated: false, followupOverdue: false,
    underCalledToday: false, stageStuck48h: false,
  };
  if (!isOpenLead) return flags;

  const createdRaw = getVal_(row, colIndex, 'lead_assigned_at');
  const created = parseSlaDateGs_(createdRaw); // SE-2
  if (!created) return flags; // undatable — no rule can fire, same as enrichLead's ageHours=null path

  const ageHours = (now.getTime() - created.getTime()) / 36e5;
  const pastGrace = ageHours >= LEAD_GRACE_HOURS_;
  const isUnder48h = ageHours <= LEAD_LIFECYCLE_HOURS_;
  const past48h = ageHours > LEAD_LIFECYCLE_HOURS_;
  const isCreatedToday = istDayKeyGs_(created) === istDayKeyGs_(now);

  // Inactive-RM Lead Added — deliberately no grace period (the problem is
  // the assignment, not RM speed). getVal_ already returns real `false`
  // for a checkbox-typed cell (only '' on a truly null/undefined value —
  // see its own comment), so `|| ''` here would silently swallow that
  // `false` into an empty string that reads as "unknown" below instead
  // of "inactive" — same fix as dashboard.html's enrichLead().
  const rmActiveRawVal = getVal_(row, colIndex, 'rm_is_active');
  const rmActiveRaw = String(rmActiveRawVal != null ? rmActiveRawVal : '').trim().toLowerCase();
  const rmIsInactive = ['false', 'no', 'inactive', '0', 'n'].indexOf(rmActiveRaw) !== -1;
  flags.inactiveRmNewLead = isCreatedToday && rmIsInactive;

  // Leads Pending Beyond 48 Hours.
  flags.stageStuck48h = past48h && pastGrace;

  const connectTimeRaw = getVal_(row, colIndex, 'last_connect_time');
  const connectDate = parseSlaDateGs_(connectTimeRaw); // SE-2
  const hasConnected = !!connectDate || !!String(getVal_(row, colIndex, 'last_connect') || '').trim();

  // Not Updated — open lead, past the 3h grace, canonical stage text is
  // 'not updated'. Nothing else. (2026-10-19, user request: the old second
  // branch — "never connected past the 10-business-minute window", which
  // fired regardless of stage text and inside the grace — was removed.)
  //
  // Deliberately NOT gated on isUnder48h (2026-09-03 fix — real data check
  // found ~40% of leads whose stage is STILL literally "Not Updated" were
  // over 48h old and had silently stopped being counted here, because the
  // old `isUnder48h &&` gate cut them off the instant they crossed 48h —
  // even though nothing about them had changed. They didn't vanish, they
  // just started being reported ONLY as stageStuck48h instead, which
  // doesn't distinguish "still sitting at the CRM's default untouched
  // stage" from any other 48h+-stuck lead — exactly the gap a Repeat
  // Offenders user noticed (a genuinely neglected lead never builds up
  // more than ~2 nights of "Not Updated" history before this gate silently
  // reclassified it). Now isNotUpdated and stageStuck48h can both be true
  // for the same lead at once; ISSUE_PRIORITY_GS_ picks isNotUpdated first
  // (it outranks stageStuck48h), so a lead whose stage still literally
  // reads "Not Updated" is reported as that — not silently absorbed into
  // Stuck — no matter how old it gets. This changes what
  // AllIssuesEmailer.gs/OvernightEmailer.gs report for such leads (now
  // "Not Updated" instead of "Stuck 48h+") — an intentional, requested
  // side effect, not an oversight.
  flags.isNotUpdated = pastGrace && canonicalStage_(stage) === 'not updated';

  // No follow up in last 4 hours (key followupOverdue; label was "Follow-up
  // Overdue" until 2026-10-19). Staleness is measured from the LATEST of the
  // last comment and the last call. The leads data has no last-call-attempt
  // timestamp column, so last_connect_time stands in for "last call". With
  // neither, the clock runs from assignment (ageHours), as before.
  // Gates kept: under 48h, past grace, connected.
  const internalComments = getVal_(row, colIndex, 'internal_status_comments');
  const stageComments = getVal_(row, colIndex, 'stage_comments');
  const lastCommentAt = latestCommentTimestamp_(internalComments, stageComments);
  const lastTouchMs = Math.max(lastCommentAt ? lastCommentAt.getTime() : -Infinity, connectDate ? connectDate.getTime() : -Infinity);
  const followupStaleHours = lastTouchMs !== -Infinity ? (now.getTime() - lastTouchMs) / 36e5 : ageHours;
  flags.followupOverdue = isUnder48h && pastGrace && hasConnected && followupStaleHours > FOLLOWUP_REVIEW_HOURS_;

  // Behind on Today's Calls (key underCalledToday; label kept so stored rows still match).
  // 2026-11-02 (user request): cumulative per CUSTOMER - every RM's calls on the customer count together - against 5 within 24h
  // of the customer's first assignment and 10 after that (MIN_CALLS_24H_ / MIN_CALLS_48H_). It replaced the per-RM "3 calls
  // today" check (whose since-midnight baseline/comment-count logic of 2026-10-01 and F18 went with it). The customer totals
  // come from readLeadsTab_ (indexCustomerCallTotalsGs_); a row read any other way falls back to its own counter and age.
  // baselineMap is no longer read by this function; the parameter stays so no caller has to change.
  const callAttempts = Number(getVal_(row, colIndex, 'call_attempts')) || 0;
  const grp = SLA_CALL_GROUP_BY_ROW_.get(row) || { total: callAttempts, firstAssigned: created };
  const customerAgeHours = (now.getTime() - (grp.firstAssigned || created).getTime()) / 36e5;
  const callTarget = customerAgeHours <= 24 ? MIN_CALLS_24H_ : MIN_CALLS_48H_;
  flags.underCalledToday = pastGrace && Math.max(grp.total, callAttempts) < callTarget;

  return flags;
}

// Which of the 5 SLA checks to report as "the" issue when more than one
// fires — same priority order ISSUE_PRIORITY uses on the dashboard.
const ISSUE_PRIORITY_GS_ = [
  { key: 'inactiveRmNewLead', label: 'Inactive-RM Lead Added' },
  { key: 'isNotUpdated', label: 'Not Updated' },
  { key: 'followupOverdue', label: 'No follow up in last 4 hours' },
  { key: 'underCalledToday', label: "Behind on Today's Calls" },
  { key: 'stageStuck48h', label: 'Stuck 48h+' },
];
// Labels that were renamed. Stored rows (AllIssues_Log snapshots, Overnight
// issue logs, Daily_RM_Issues.issue_label) keep the old text, so every
// reader that compares or shows a stored label maps it through
// canonicalIssueLabelGs_ first. 2026-10-19: "Follow-up Overdue" became
// "No follow up in last 4 hours".
const LEGACY_ISSUE_LABELS_GS_ = {
  'Follow-up Overdue': 'No follow up in last 4 hours',
};
function canonicalIssueLabelGs_(label) {
  return Object.prototype.hasOwnProperty.call(LEGACY_ISSUE_LABELS_GS_, label) ? LEGACY_ISSUE_LABELS_GS_[label] : label;
}
function primaryIssueGs_(flags) {
  for (let i = 0; i < ISSUE_PRIORITY_GS_.length; i++) {
    if (flags[ISSUE_PRIORITY_GS_[i].key]) return ISSUE_PRIORITY_GS_[i];
  }
  return null;
}

// Two-checkpoint email lifecycle redesign (Step 4/11 -- see
// docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md Part 6 for
// the full state model this implements) -- compares a set of "prior"
// per-lead entries against the CURRENT live leads tab and returns one
// {lead_id, state, currentIssueLabel, currentStatus} per entry.
//
// `priorEntries` deliberately accepts EITHER shape this function's own
// two callers use, so it is reused VERBATIM for both checkpoints rather
// than copy-pasted:
//   - a raw AllIssues_Log issue_snapshot_json array (Checkpoint 1's
//     input) -- each entry has `issueLabel` directly, no `state` field
//     at all, since it was never itself a checkpoint result;
//   - this function's OWN previous return value (Checkpoint 2's input)
//     -- each entry has `state` + `currentIssueLabel` instead.
// allIssuesCheckpointPriorLabel_/allIssuesCheckpointPriorWasActive_
// below normalize over that difference; nothing else in this function
// needs to know which shape it was actually handed.
//
// `state` is one of:
//   'not_found'       -- the lead_id no longer exists in the leads tab.
//   'resolved'        -- closed / past Opportunity+ / no longer flagged
//                        by computeSlaFlags_+primaryIssueGs_. Disappearing
//                        from a read is NEVER treated as resolved on its
//                        own -- that is 'not_found', a different state,
//                        per the design doc's explicit "disappearance !=
//                        resolution" rule.
//   'still_open'      -- open, flagged, SAME issue label as the prior entry.
//   'category_changed'-- open, flagged, DIFFERENT issue label, and the
//                        new one is not higher-priority than the old one.
//   'escalated'        -- same as category_changed, but the new issue
//                        outranks the old one in ISSUE_PRIORITY_GS_ (a
//                        display distinction only -- no new SLA rule).
//   'reopened'         -- the PRIOR entry was itself 'resolved' or
//                        'not_found', but the lead is open and flagged
//                        again now. Only ever reachable when this
//                        function is called with another checkpoint's
//                        own output as `priorEntries` (Checkpoint 2+) --
//                        a raw 17:00 snapshot entry is by definition
//                        always an active issue, so Checkpoint 1 itself
//                        can never produce this state, but the check
//                        stays in this ONE shared function rather than
//                        being bolted on one level up at Checkpoint 2.
//
// `baselineMap` is passed straight through to computeSlaFlags_, which no
// longer reads it: since 2026-11-02 "Behind on Today's Calls" is a
// cumulative per-customer count, not a delta against a since-midnight
// Movement_Log baseline. The parameter stays so the 10:00 / 13:00 callers
// need not change (2026-11-18, lead-check audit F6: this comment still
// described the retired baseline branch).
function allIssuesCheckpointPriorLabel_(entry) {
  return canonicalIssueLabelGs_(entry.state !== undefined ? entry.currentIssueLabel : entry.issueLabel);
}
function allIssuesCheckpointPriorWasActive_(entry) {
  return entry.state !== 'resolved' && entry.state !== 'not_found';
}
// `leadsData` (optional, the {colIndex, dataRows} object readLeadsTab_ returns) — email audit P8 / F8: a job that already read
// the leads tab passes ITS snapshot here, so a 10:00 / 13:00 run does ONE whole-sheet read instead of one per bucket (~30; the
// 3 Oct 13:00 run took 663 s), and every bucket — Section 1 and Section 2 of the same email — is judged against the SAME moment
// of a sheet that is re-imported underneath the run. Omitted (or not a usable {colIndex, dataRows}), it reads the tab itself,
// exactly as before.
// N-3 (audit 2026-11-04): since a shared customer is emailed once PER RM (3b8f3cf), a logged entry must be re-evaluated on ITS
// RM's row, not on whichever copy of the lead_id comes first. Returns entry -> row: the row with the same lead_id AND RM (trimmed,
// case-insensitive) when there is one, else the first row with that lead_id (an RM renamed or moved since the entry was logged,
// or an entry with no RM), else null. wantedIds (optional Set of lead_id strings) limits what is indexed.
function leadRowFinderGs_(dataRows, colIndex, wantedIds) {
  const byId = {}, byIdRm = {};
  dataRows.forEach(function (row) {
    const id = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!id || (wantedIds && !wantedIds.has(id))) return;
    if (!byId[id]) byId[id] = row; // first match wins (a later duplicate never overwrites it)
    const k = id + '|' + String(getVal_(row, colIndex, 'RM') || '').trim().toLowerCase();
    if (!byIdRm[k]) byIdRm[k] = row;
  });
  return function (entry) {
    const id = String(entry && entry.lead_id != null ? entry.lead_id : '').trim();
    const rm = String((entry && entry.RM) || '').trim().toLowerCase();
    return (rm && byIdRm[id + '|' + rm]) || byId[id] || null;
  };
}

// D-1 (audit 2026-11-04, user request "13:00 should share the same path"): the re-check of a lead an earlier email already
// reported, shared by the 17:00 checkpoints (computeAllIssuesCheckpointGs_, run at 10:00 and 13:00) and the 13:00 follow-up of
// the 10:00 email (OvernightEmailer.gs). Find the row with leadRowFinderGs_ first; this reads its current state:
// { stage (trimmed), RM (trimmed, '' when blank), oppOrAbove, open (isOpenLead_, false for Opportunity+ too), flags (the SLA
// flags now, only computed for an open lead, else null) }.
function recheckLoggedLeadGs_(row, colIndex, now, baselineMap) {
  const stage = String(getVal_(row, colIndex, 'current_stage') || '').trim();
  const closingReason = getVal_(row, colIndex, 'closing_reason');
  const leadClosingReason = getVal_(row, colIndex, 'lead_closing_reason');
  const open = isOpenLead_(stage, closingReason, leadClosingReason);
  return {
    stage: stage,
    RM: String(getVal_(row, colIndex, 'RM') || '').trim(),
    oppOrAbove: isOppOrAbove_(stage, closingReason, leadClosingReason),
    open: open,
    flags: open ? computeSlaFlags_(row, colIndex, now, baselineMap) : null,
  };
}

function computeAllIssuesCheckpointGs_(ss, priorEntries, now, baselineMap, leadsData) {
  if (!priorEntries || !priorEntries.length) return [];
  const wantedIds = new Set(priorEntries.map(function (e) { return String(e.lead_id == null ? '' : e.lead_id).trim(); }));
  const { colIndex, dataRows } = (leadsData && leadsData.colIndex && leadsData.dataRows) ? leadsData : readEmailLeadsGs_(ss);
  const rowFor = leadRowFinderGs_(dataRows, colIndex, wantedIds); // N-3: the entry's own RM row first

  const priorityIndexOf = function (label) {
    for (let i = 0; i < ISSUE_PRIORITY_GS_.length; i++) {
      if (ISSUE_PRIORITY_GS_[i].label === canonicalIssueLabelGs_(label)) return i;
    }
    return -1;
  };

  const nowWith = [];
  return priorEntries.map(function (entry, i) {
    const row = rowFor(entry);
    if (row) nowWith[i] = { RM: String(getVal_(row, colIndex, 'RM') || '').trim(), TL: String(getVal_(row, colIndex, 'TL') || '').trim() };
    if (!row) return { lead_id: entry.lead_id, state: 'not_found', currentIssueLabel: null, currentStatus: null };

    const recheck = recheckLoggedLeadGs_(row, colIndex, now, baselineMap); // shared with the 13:00 job (D-1)
    const stage = recheck.stage;
    const currentStatus = overnightStatusLabelGs_(stage);
    if (!recheck.open) return { lead_id: entry.lead_id, state: 'resolved', currentIssueLabel: null, currentStatus: currentStatus };

    const issue = primaryIssueGs_(recheck.flags);
    if (!issue) return { lead_id: entry.lead_id, state: 'resolved', currentIssueLabel: null, currentStatus: currentStatus };

    if (!allIssuesCheckpointPriorWasActive_(entry)) {
      return { lead_id: entry.lead_id, state: 'reopened', currentIssueLabel: issue.label, currentStatus: currentStatus };
    }
    const priorLabel = allIssuesCheckpointPriorLabel_(entry);
    if (issue.label === priorLabel) {
      return { lead_id: entry.lead_id, state: 'still_open', currentIssueLabel: issue.label, currentStatus: currentStatus };
    }
    const wasRank = priorityIndexOf(priorLabel);
    const isRank = priorityIndexOf(issue.label);
    // 2026-11-13 (lead-check logic audit F5): a move into ANY higher-priority label is escalated. The SE-1 exemption of
    // 2026-10-13 ("a move INTO Behind on Today's Calls is never escalated") existed because that rule then counted calls
    // since IST midnight against a full-day minimum, so at 10:00 / 13:00 most leads read as behind merely because the day
    // had started. Since 2026-11-02 the rule is cumulative from the customer's first assignment (computeSlaFlags_), so a
    // 10:00 "Behind" is a real deficit and the exemption had no rationale left (it could only ever soften Stuck 48h+ ->
    // Behind, a move that now needs the customer's pooled calls to FALL, e.g. a sibling lead closing out of the pool).
    const escalated = wasRank !== -1 && isRank !== -1 && isRank < wasRank; // lower index = higher priority
    return { lead_id: entry.lead_id, state: escalated ? 'escalated' : 'category_changed', currentIssueLabel: issue.label, currentStatus: currentStatus };
  }).map(function (result, i) {
    // N-3: a result keeps its entry's RM, so the next checkpoint (which is fed these results) and the section builder
    // (leadRmKeyGs_) match it to the same RM's copy of a shared lead.
    const rm = priorEntries[i] && priorEntries[i].RM;
    if (rm) result.RM = rm;
    // 2026-12-30 (owner: only the current RM in the emails): the lead's row is under another RM now, so the email names that RM.
    const at = nowWith[i];
    if (rm && at && at.RM && normPersonName_(at.RM) !== normPersonName_(rm)) { result.nowRM = at.RM; result.nowTL = at.TL; }
    return result;
  });
}

// N-1/N-2/N-3 (audit 2026-11-04): a shared customer is emailed once PER RM, so "the same lead" means the same lead_id under the
// same RM. Entries without an RM key on the lead_id alone, as before.
function leadRmKeyGs_(e) {
  return String(e && e.lead_id != null ? e.lead_id : '').trim() + '|' + String((e && e.RM) || '').trim().toLowerCase();
}

// Two-checkpoint email lifecycle redesign (Step 5/11 -- see the design
// doc's Part 6/8: "Part 6's incremental diff is a second pass over this
// same function's output plus the prior checkpoint"). Checkpoint 2 is
// produced by calling computeAllIssuesCheckpointGs_ AGAIN, with
// Checkpoint 1's own result array as `priorEntries` (already proven to
// work by Tests_SlaEngine.gs's own "reused on its own output" case) --
// that call alone is the full comparison, nothing new needed there.
// What IS new here is deciding which of THOSE results are worth a
// human seeing again at 13:00, since blindly showing the whole
// population a second time would be exactly the "recreate the 17:00
// table" the design doc explicitly says not to do.
//
// The rule (changed 2026-09-26 at the user's request -- "no need to send
// email for resolved status, only if not resolved"): show ONLY leads that
// are still genuinely active (still_open/category_changed/escalated, even
// with an UNCHANGED label -- an unresolved SLA breach staying unresolved
// all day is itself the news, same reasoning the EXISTING Overnight
// Follow-up already applies: "still flagged for the SAME issue =
// unresolved, shown in red", never suppressed for being unchanged) or
// reopened after appearing resolved at the prior checkpoint. A lead that
// is resolved / no longer found is never shown -- including one that was
// newly resolved this leg, which used to be listed once as news.
//
// `checkpoint1Entries`: Checkpoint 1's own result array (what
// computeAllIssuesCheckpointGs_ returned when first called with the raw
// 17:00 issue_snapshot_json) -- i.e. checkpoint1_json's parsed content.
// `checkpoint2Results`: computeAllIssuesCheckpointGs_'s output from
// calling it a second time with `checkpoint1Entries` as its own
// `priorEntries` argument -- the caller computes this (not done inside
// this function). The caller persists this function's OUTPUT (the still-
// unresolved leads that were emailed) to checkpoint2_json (col M), not the
// full raw array: keeping resolved leads out also keeps that cell small (a
// 2026-09-25 oversized checkpoint2 write crashed the 13:00 job).
// checkpoint1_json (col K) still records every lead's state, resolved included.
function filterAllIssuesCheckpoint2ForEmailGs_(checkpoint1Entries, checkpoint2Results) {
  // 2026-09-26: only leads that are STILL UNRESOLVED are ever emailed — a lead that just got resolved is no longer
  // "news" (previously shown once as Resolved). checkpoint1Entries is kept in the signature for the existing callers.
  return (checkpoint2Results || []).filter(allIssuesCheckpointIsActiveGs_);
}

// A checkpoint result is "active" (worth emailing about) only while its lead still has an open SLA issue; resolved and
// not_found never trigger an email and are never listed in one.
function allIssuesCheckpointIsActiveGs_(result) {
  return !!result && result.state !== 'resolved' && result.state !== 'not_found';
}
