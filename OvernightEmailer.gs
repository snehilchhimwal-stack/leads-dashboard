/**
 * Overnight Emailer — sends a genuinely UNATTENDED daily email per region at
 * 10am IST (overnight leads: assigned, flagged issue, or already reached
 * Opportunity+), then a 1pm IST follow-up on the SAME Gmail thread showing
 * which of the morning's issue leads got resolved (still flagged = shown in
 * red).
 *
 * WHY THIS IS A SEPARATE SCRIPT FROM THE DASHBOARD: every send button in
 * dashboard.html requires a signed-in browser tab open and a human clicking
 * — there is no way for a static, manually-refreshed page to fire anything
 * at a fixed clock time with nobody there. Genuinely unattended sending only
 * works from Google's own servers, which is exactly what Apps Script time
 * triggers are for — same reason MovementTracker.gs's 6-hourly snapshot
 * exists as a separate script rather than something the dashboard does.
 *
 * REQUIRES every other file in this project (see Core.gs's own header for
 * the full list) — this file reuses resolveTabName_/buildColIndex_/getVal_/
 * canonicalStage_/isOppOrAbove_/isOpenLead_/istDayKeyGs_ (Core.gs),
 * computeSlaFlags_/primaryIssueGs_ (SlaEngine.gs),
 * overnightFollowupHintGs_/combinedCommentsTextGs_/overnightStatusLabelGs_
 * (FollowupEngine.gs), and withRetry_/withSendRetry_/readLeadsTab_/
 * resolveRecipientEmailsForRegion_/notifyOpsAlertGs_/
 * notifyLeadSendFailuresGs_/mainRegionForGs_/renderOvernightReportEmailHTML_/
 * passesGoogleNonUtmSearchGs_ (EmailInfra.gs) directly rather than
 * duplicating them, so every script in this project can never silently
 * disagree about what counts as "open," "flagged," or in scope. Install
 * every file before running setupOvernightEmailer.
 *
 * RECIPIENTS: Apps Script has no access to the dashboard's own "Edit region
 * recipients" panel — that list lives only in your browser's localStorage,
 * which a server-side script can never read. This script keeps its OWN
 * recipient list, and — as of RmHierarchy.gs — resolves it PER RM rather
 * than a single fixed address per region: for each region's morning email,
 * every RM who actually had overnight activity gets their real manager
 * chain (A1/TM/RH/CH, from RmHierarchy.gs's RM_Hierarchy + Manager_Directory
 * sheets) resolved into one bucket per distinct primary — a manager with no
 * flagged RM under them that day gets nothing. If an RM's own chain
 * resolves ALL THE WAY to a real CH (Cluster/Commercial Head/City Lead —
 * meaning they genuinely have no A1, TM, or RH configured above them), OR
 * the RM themselves already IS one (personally holding a lead), that RM's
 * leads are NOT bucketed into a normal email addressed to the CH — instead
 * OPS_ALERT_EMAIL_ + CH_LEVEL_EMAIL_ get the SAME full report every normal
 * recipient gets, naming who actually holds each lead, so a human decides
 * how to route them rather than the
 * CH silently receiving the raw report (see notifyChLevelLeadsGs_). The
 * old flat "Region_Recipients" sheet tab (created automatically, pre-filled
 * with all 11 region names, To/Cc left blank) still exists as a FALLBACK: a
 * region only uses it for whichever RMs had no resolvable chain at all
 * (not in RM_Hierarchy, Excluded, or no email in Manager_Directory) — see
 * resolveRecipientEmailsForRegion_ (EmailInfra.gs).
 *
 * ============================== SETUP (one-time) ==============================
 *   1. Same Apps Script project as every other file this project needs —
 *      Core.gs, SlaEngine.gs, FollowupEngine.gs, EmailInfra.gs,
 *      MovementTracker.gs, AllIssuesEmailer.gs, RmHierarchy.gs,
 *      RmHierarchy.private.gs, AND DailyRmIssueLog.gs (Extensions → Apps
 *      Script — every file must be in one project). Add each as a new
 *      file, paste the contents in. RmHierarchy.private.gs lives only on
 *      your machine (see its own header) — it's what makes
 *      Manager_Directory come pre-filled with real emails instead of
 *      every cell starting blank; the rest of this still works without
 *      it, just with more manual fill-in.
 *   2. In the function dropdown, select setupOvernightEmailer, click Run.
 *      Approve the permissions prompt (it needs Gmail send + spreadsheet
 *      read/write). This creates Region_Recipients, Overnight_Log,
 *      RM_Hierarchy and Manager_Directory, and installs the 10am/1pm
 *      triggers.
 *   3. Open Manager_Directory — most rows already have an email auto-filled
 *      from a separate HR roster export (see email_source: "Book7
 *      auto-match" vs "manual") IF RmHierarchy.private.gs was added per
 *      step 1; check the ones still blank and fill those in by hand, one
 *      row per person, already deduped across every RM who reports up to
 *      them. Region_Recipients still exists too, as a fallback: fill in a
 *      To (and optional Cc) for any region where you'd rather keep one
 *      fixed address than resolve per-RM for now, or leave it blank once
 *      Manager_Directory covers that region — see RmHierarchy.gs's own
 *      header for the full picture, including the handful of people whose
 *      manager chain couldn't be fully resolved
 *      from the source export (flagged in RM_Hierarchy's Note column).
 *   4. For the 1pm follow-up to land in the SAME Gmail thread as the 10am
 *      email (rather than as a separate "Re: ..." conversation), enable the
 *      Advanced Gmail Service ONCE: in the Apps Script editor, click
 *      Services (the + next to "Services" in the left sidebar), find
 *      "Gmail API" in the list, click Add. No code change needed — this
 *      just turns on the `Gmail.*` calls sendThreadedGmailReply_ already
 *      makes. Skipping this step is NOT fatal: sendOvernightFollowupEmails
 *      falls back automatically to a plain new message to the same
 *      recipients (correct people, just not guaranteed to thread) and logs
 *      why — see sendThreadedGmailReply_'s own comment.
 *   5. Test BEFORE trusting the daily trigger: run sendOvernightMorningEmailsNow
 *      from the function dropdown, confirm the email arrives correctly, then
 *      run sendOvernightFollowupEmailsNow and confirm the reply lands in the
 *      SAME thread. I cannot execute Apps Script myself to verify this code
 *      the way the dashboard's own JS was tested this session — please run
 *      this manual check yourselves before relying on the automatic 10am/1pm
 *      firing.
 *   6. Known limitation, same as MovementTracker.gs's own trigger: Apps
 *      Script time-of-day triggers fire within a window near the requested
 *      hour (commonly within ~15 minutes), not the exact clock minute.
 * ================================================================================
 */

const OVERNIGHT_START_HOUR_ = 17; // 5 PM the day before
const OVERNIGHT_END_HOUR_ = 9;    // 9 AM on the day of

const OVERNIGHT_LOG_SHEET_ = 'Overnight_Log';

// Fires whenever resolveRecipientBucketsForRms_ finds an RM whose chain
// resolves all the way up to a real CH (Cluster/Commercial Head/City
// Lead), OR the RM themselves already IS one (personally holding a lead
// with nobody below them, or recognized senior leadership like the CEO
// with no RM_Hierarchy row at all) — see that function's own docblock
// for the real production bug this replaces (a CH silently receiving
// the raw overnight-leads report addressed directly to them). Instead:
// sends the SAME full per-RM report every normal recipient gets
// (renderOvernightReportEmailHTML_ — same KPI cards, same Lead ID /
// Status / Suggested Follow-up columns, grouped by whoever ACTUALLY
// holds each lead) to OPS_ALERT_EMAIL_ + CH_LEVEL_EMAIL_ instead of the
// CH directly — a human decision (add a TL/TM/RH in RM_Hierarchy, or
// handle these personally), not something this script should silently
// paper over by emailing the CH directly. Grouped by CH so one region
// with several such gaps sends one email per CH, not one per RM.
// Deliberately no Cc at all — per explicit request, this goes only to
// OPS_ALERT_EMAIL_ + CH_LEVEL_EMAIL_, not leadership (every other alert
// this file sends still Cc's ALWAYS_CC_EMAILS_).
// Sent via GmailApp.createDraft(...).send() wrapped in withSendRetry_ —
// same reliability treatment as every other real per-RM send, since
// this is now a substantive report, not a bare ops ping.
// rmToLeads (RM name -> array of full lead objects, same shape
// sendOneOvernightEmail_ takes) and dateLabel (the "d MMM yyyy" string
// shared with the real per-RM emails this run) — see
// resolveRecipientEmailsForRegion_'s own comment on both; either can be
// omitted (empty leads, or a freshly-computed dateLabel).
function notifyChLevelLeadsGs_(region, chLevelRms, rmToLeads, dateLabel, ledger) {
  if (!chLevelRms.length) return;
  if (CH_LEVEL_REPORT_BUFFER_) { CH_LEVEL_REPORT_BUFFER_.push({ kind: 'overnight', region: region, chLevelRms: chLevelRms, rmToLeads: rmToLeads, extra: { dateLabel: dateLabel }, ledger: ledger }); return; }
  const byCh = groupChLevelRmsByCh_(chLevelRms); // chName -> { chEmail, chRole, rmNames: [] }
  Object.keys(byCh).forEach(function (chName) {
    sendChLevelOvernightReportGs_(chName, byCh[chName].chRole, [{ region: region, rmNames: byCh[chName].rmNames, rmToLeads: rmToLeads }], dateLabel, ledger);
  });
}

// ONE 10:00 CH-level overnight report for one person, covering every region in `parts` - see the buffer (EmailInfra.gs).
// The self-held and reporting-up cases each get their own explanation (a region can have both in the same run).
function sendChLevelOvernightReportGs_(chName, chRole, parts, dateLabel, ledger) {
  const live = chLevelLivePartsGs_(CH_REPORT_KINDS_.overnight, chName, parts, 'notifyChLevelLeadsGs_');
  if (!live.length) return;
  const effectiveDateLabel = dateLabel || Utilities.formatDate(new Date(), 'Asia/Kolkata', 'd MMM yyyy');
  const multi = live.length > 1;
  const regionLabel = live.map(function (x) { return x.region; }).join(', ');
  // 2026-11-23 (user request): no role/designation in any subject - the person's name, then the region(s).
  const subject = '(' + chName + ') ' + regionLabel + ' Google Overnight Leads - ' + effectiveDateLabel;
  const rmNames = [];
  live.forEach(function (x) { x.rmNames.forEach(function (n) { if (rmNames.indexOf(n) === -1) rmNames.push(n); }); });
  const allLeads = [].concat.apply([], live.map(function (x) { return x.g.allLeads; }));
  const rmCount = Array.from(new Set([].concat.apply([], live.map(function (x) { return x.g.rmKeys; })))).length;
  const statusTypeCount = Array.from(new Set(allLeads.map(function (l) { return l.status; }))).length;

  const split = splitSelfAndReportingRmNames_(chName, rmNames);
  const noteParts = [], actionParts = [];
  if (split.selfRmNames.length) {
    noteParts.push(chName + ' is personally holding ' + (allLeads.length === 1 ? 'this lead' : 'these leads') + ' — there\'s nobody below to route it through automatically.');
    actionParts.push('Decide whether ' + chName + ' will handle ' + (allLeads.length === 1 ? 'this' : 'these') + ' personally, or reassign to an RM under them.');
  }
  if (split.reportingRmNames.length) {
    noteParts.push('No A1, TM, or RH configured above ' + split.reportingRmNames.join(', ') + ' — chain resolves all the way up to ' + chName + '.');
    actionParts.push('Add a TL/TM/RH for ' + split.reportingRmNames.join(', ') + ' in RM_Hierarchy, or handle manually.');
  }
  const noteBanner = {
    html: '<div style="background:#fef3c7; border:2px solid #f59e0b; border-radius:8px; padding:12px 16px; margin-bottom:14px; font-family:Arial,Helvetica,sans-serif;">' +
      '<div style="font-weight:700; color:#92400e; font-size:13px;">Sent to Ops — not to ' + esc_(chName) + '</div>' +
      '<div style="color:#78350f; font-size:12.5px; margin-top:4px;">' + esc_(noteParts.join(' ')) + ' ' + esc_(actionParts.join(' ')) + '</div>' +
      '</div>',
    plain: 'NOTE: sent to Ops, not to ' + chName + ' — ' + noteParts.join(' ') + ' ' + actionParts.join(' ') + '\n\n',
  };
  const reportOpts = {
    title: 'Overnight Leads',
    region: regionLabel,
    subtitle: 'CH-level — ' + chName,
    kpis: [
      { value: allLeads.length, label: allLeads.length === 1 ? 'Lead Assigned' : 'Leads Assigned', bg: '#dbeafe', fg: '#2563eb' },
      { value: rmCount, label: rmCount === 1 ? 'RM Affected' : 'RMs Affected', bg: '#e0e7ff', fg: '#4338ca' },
      { value: statusTypeCount, label: statusTypeCount === 1 ? 'Status Type' : 'Status Types', bg: '#fef3c7', fg: '#b45309' },
    ],
    action: "Review and prioritize follow-up on these leads before the rest of today's queue — they came in after hours and may still be waiting on first contact.",
    sections: [].concat.apply([], live.map(function (x) {
      return x.g.rmKeys.map(function (rm) {
        return {
          heading: rm + (multi ? ' — ' + x.region : ''),
          subheading: rm.toLowerCase() === chName.toLowerCase() ? 'Held directly by ' + chName : 'Reports up to ' + chName,
          columns: ['Lead ID', 'Status', 'Suggested Follow-up'],
          rows: x.g.byRM[rm].map(function (l) { return [l.lead_id, l.status, l.followup]; }),
        };
      });
    })),
    footerNote: 'This report is normally addressed to the RM\'s own manager chain — sent here instead because ' + chName + ' has nobody below them to route it through automatically.',
  };
  applyStaleSplitGs_(reportOpts, staleSinceMapGs_(allLeads)); // stale leads are held at the bottom, and the headline count says so
  const html = noteBanner.html + renderOvernightReportEmailHTML_(reportOpts);
  // The plain-text part lists the leads too (email audit P2) — rendered from the same opts as the HTML.
  const plainBody = noteBanner.plain + 'RM(s): ' + rmNames.join(', ') + '\n\n' + plainTextReportGs_(reportOpts);

  // Wrapped in its own try/catch - a failure to send THIS report must never take down the morning-send loop.
  try {
    const chLeadIds = allLeads.map(function (l) { return l.lead_id; });
    const chDay = istDayKeyGs_(new Date());
    emailLedgerTrackSendGs_(ledger, {
      emailId: emailLedgerIdGs_(EMAIL_LEDGER_JOB_CH_OVERNIGHT_, chDay, regionLabel, chRole || 'CH', chName), job: EMAIL_LEDGER_JOB_CH_OVERNIGHT_, dayKey: chDay,
      region: regionLabel, bucketLabel: chName, primaryRole: chRole || 'CH', to: chLevelReportToGs_(), cc: '', subject: subject, leadIds: chLeadIds.map(String),
    }, function () {
      return sendGuardedEmailGs_({
        to: chLevelReportToGs_(), subject: subject, plainBody: plainBody, htmlBody: html,
        leadIds: chLeadIds,
      }, 'send CH-level report (' + chName + ', ' + regionLabel + ')');
    });
    live.forEach(function (x) { markChReportSentGs_(CH_REPORT_KINDS_.overnight, x.region, chName); });
  } catch (e) {
    Logger.log('notifyChLevelLeadsGs_ failed to send its report for ' + chName + ' (' + regionLabel + '): ' + e);
    // OE-05 (audit 2026-10-13): EVERY caught failure alerts. A CH-level report has no recovery job, so this alert is the only signal.
    const ambiguous = !(e && e.blockedByGuard) && isAmbiguousSendErrorGs_(e);
    notifyOpsAlertGs_('CH-level overnight report ' + (e && e.blockedByGuard ? 'BLOCKED' : ambiguous ? 'UNCONFIRMED' : 'FAILED') + ' - ' + regionLabel + ' / ' + chName, [
      String((e && e.message) || e),
      'Leads (' + allLeads.length + '): ' + allLeads.map(function (l) { return l.lead_id; }).join(', '),
      ambiguous
        ? 'The send ended ambiguously - check Gmail Sent for "' + subject + '" before re-sending.'
        : 'CH-level reports have no recovery job: re-send by hand (check Gmail Drafts for "' + subject + '" first).',
    ]);
  }
}

// Yesterday 5 PM IST through today 9 AM IST, as real Date objects — matches
// the dashboard's own "Overnight Leads" window (dashboard.html's
// computeOvernightCohort). `asOf` is the moment this is computed from
// (normally "now"), so the morning run and any manual test run both derive
// the same window from whatever day they're actually run on.
function overnightWindowGs_(asOf) {
  const todayKey = istDayKeyGs_(asOf);
  const todayNineAm = new Date(todayKey + 'T' + pad2Gs_(OVERNIGHT_END_HOUR_) + ':00:00+05:30');
  const yesterday = new Date(asOf.getTime() - 24 * 3600 * 1000);
  const yesterdayKey = istDayKeyGs_(yesterday);
  const yesterdayFivePm = new Date(yesterdayKey + 'T' + pad2Gs_(OVERNIGHT_START_HOUR_) + ':00:00+05:30');
  return { from: yesterdayFivePm, to: todayNineAm };
}

// Split into small independently-retried steps, with a flush() right
// after insertSheet — see ensureRegionRecipientsSheet_'s identical
// comment (EmailInfra.gs). This is the exact function that produced the
// original "Service Spreadsheets timed out" error in production.
// to/cc/subject: the ACTUAL resolved recipients + subject line from the
// 10am send, needed so the 1pm follow-up can send to the same real
// people explicitly — see sendOvernightFollowupEmails' own comment for
// why it can no longer just GmailThread.reply() on thread_id.
// followup_sent_at: added 2026-09-23 (two-checkpoint email lifecycle
// redesign, Step 8/11) — idempotency guard for the 13:00 job's own
// combined reply (Section 1 + Section 2 together, see
// sendCombinedFollowupEmail_'s own comment). A real gap this closes:
// unlike Section 2 (guarded by AllIssues_Log's own checkpoint2_sent_at),
// Section 1's unresolved-lead follow-up had NO per-day-once guard at
// all — a trigger retry (or a manual re-run) the same day resent a
// duplicate threaded reply into the SAME Gmail thread for every
// still-unresolved lead. Design doc Part 9's own contract text said
// "Overnight_Log is untouched" — true only through Step 7; this is the
// one column Step 8 needs to add to actually deliver "a trigger retry
// must reconcile the existing cycle, not create a duplicate email."
// followup_result: added 2026-10-05 (email audit P9 / F12) — what the 13:00 job DID with this row, in words: "sent (threaded
// reply)", "skipped: nothing unresolved", "blocked: ...", "unconfirmed: ...", "failed: ...". Before this, a bucket that was
// skipped because nothing was unresolved and a bucket the job never reached (crash, timeout) both left followup_sent_at blank.
// A blank followup_result on today's row at the end of the day means the 13:00 job never got to this row.
const OVERNIGHT_LOG_HEADERS_ = ['date', 'region', 'thread_id', 'lead_ids_json', 'sent_at', 'to', 'cc', 'subject', 'followup_sent_at', 'followup_result'];

// Writes the 13:00 job's one-line outcome for a row into followup_result. Best-effort (never throws): a lost note must not
// abort the caller's per-bucket loop. In TEST MODE it writes nothing (writeUnlessTestModeGs_).
function writeFollowupResultGs_(logSheet, rowNumber, text, region) {
  try {
    writeUnlessTestModeGs_(function () {
      logSheet.getRange(rowNumber, OVERNIGHT_LOG_HEADERS_.indexOf('followup_result') + 1, 1, 1).setValues([[String(text).slice(0, 500)]]);
    }, 'write followup_result back to Overnight_Log (' + region + ')');
  } catch (logErr) {
    Logger.log('followup_result write failed for ' + region + ' (row ' + rowNumber + '): ' + logErr);
  }
}

// Self-healing header, same pattern as ensureAllIssuesLogSheet_
// (AllIssuesEmailer.gs) — appends any column missing from an EXISTING
// sheet (the live one predates followup_sent_at) rather than requiring a
// manual migration. Append-only: a genuinely new column must be added to
// the END of OVERNIGHT_LOG_HEADERS_, never inserted/reordered, or this
// heal silently misaligns every already-written row's columns.
function ensureOvernightLogSheet_(ss) {
  let sheet = withRetry_(function () { return ss.getSheetByName(OVERNIGHT_LOG_SHEET_); }, 'check for existing Overnight_Log');
  if (!sheet) {
    sheet = withRetry_(function () { return ss.insertSheet(OVERNIGHT_LOG_SHEET_); }, 'insert Overnight_Log');
    SpreadsheetApp.flush();
    withRetry_(function () {
      sheet.getRange(1, 1, 1, OVERNIGHT_LOG_HEADERS_.length).setValues([OVERNIGHT_LOG_HEADERS_]);
      sheet.setFrozenRows(1);
    }, 'write Overnight_Log header');
    return sheet;
  }
  const lastCol = withRetry_(function () { return sheet.getLastColumn(); }, 'read Overnight_Log header width');
  const existingHeaders = lastCol > 0 ? withRetry_(function () { return sheet.getRange(1, 1, 1, lastCol).getValues()[0]; }, 'read Overnight_Log header') : [];
  const existingSet = {};
  existingHeaders.forEach(function (h) { existingSet[String(h || '').trim()] = true; });
  const missing = OVERNIGHT_LOG_HEADERS_.filter(function (h) { return !existingSet[h]; });
  if (missing.length) {
    withRetry_(function () { sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]); }, 'heal Overnight_Log header');
  }
  return sheet;
}

// Builds and sends ONE overnight email — either a real per-A1 bucket
// (subject gets that recipient's name prefixed, since a region can now
// produce several of these and identical subjects would be confusing in
// a shared inbox) or the legacy-fallback catch-all for RMs RM_Hierarchy
// couldn't resolve (prefix is "(Unmatched RMs)" instead). Factored out
// of sendOvernightMorningEmails so that function's per-region loop can
// call this once per bucket instead of once per region.
//
// Subject prefix names the recipient PLAIN when they're a genuine A1
// (the expected/default case — "(Omkar Ghate)"), but adds an explicit
// tier qualifier whenever the bucket's primary is something other than
// an A1 — "(Ayaz Bagwan - TM)", "(Rajkumar Ombase - RH)" — so it's
// immediately obvious from the subject line alone that this recipient is
// standing in because the RM(s) below them have no A1 (or no A1/TM) of
// their own, rather than looking like an ordinary A1's own bucket. A
// bucket's primary is never a CH (see resolveRecipientBucketsForRms_'s
// chLevelRms — those are diverted to notifyChLevelLeadsGs_ instead), so
// no qualifier for that tier is needed here.
// Returns null on success, or { reason } on failure — the caller
// (sendOvernightMorningEmails) uses that to attribute every lead in
// this bucket to the consolidated per-lead "not sent" report (see
// notifyLeadSendFailuresGs_) in addition to the immediate ops alert
// this function still sends below on failure.
// Builds Section 1's ("Overnight") full renderOvernightReportEmailHTML_
// opts (title/region/subtitle/kpis/action/sections/footerNote) from a
// bucket's own leads. Extracted from sendOneOvernightEmail_'s own inline
// object (2026-09-23, two-checkpoint email lifecycle redesign) so BOTH a
// standalone overnight email (sendOneOvernightEmail_, unchanged output)
// and Section 1 of the new combined 10am email
// (sendCombinedMorningEmail_) share the SAME opts-building logic — one
// source of truth for what "Section 1 — Overnight" actually shows, never
// duplicated. Pure function, no behavior change from the extraction
// itself.
function buildOvernightSectionOptsGs_(region, leads, dateLabel, win) {
  const byRM = {}; // RM -> { TL, leads: [] }
  leads.forEach(function (l) {
    if (!byRM[l.RM]) byRM[l.RM] = { TL: l.TL, leads: [] };
    byRM[l.RM].leads.push(l);
  });
  const rmKeys = Object.keys(byRM).sort();
  const statusTypeCount = Array.from(new Set(leads.map(function (l) { return l.status; }))).length;

  const makeRmSection_ = function (rm, rmLeads) {
    return {
      heading: rm, subheading: 'Manager: ' + (rmLeads[0].TL || '—'),
      columns: ['Lead ID', 'Status', 'Suggested Follow-up'],
      rows: rmLeads.map(function (l) { return [l.lead_id, l.status, l.followup]; }),
    };
  };
  const sections = isMultiRegionKeyGs_(region)
    ? sectionsByRegionGs_(leads, function (r, regionLeads) {
      const byRm = {};
      regionLeads.forEach(function (l) { (byRm[l.RM] = byRm[l.RM] || []).push(l); });
      return Object.keys(byRm).sort().map(function (rm) { return makeRmSection_(rm, byRm[rm]); });
    })
    : rmKeys.map(function (rm) { return makeRmSection_(rm, byRM[rm].leads); });

  const opts = Object.assign({
    title: 'Overnight Leads',
    subtitle: Utilities.formatDate(win.from, 'Asia/Kolkata', 'd MMM, h:mm a') + ' – ' + Utilities.formatDate(win.to, 'Asia/Kolkata', 'd MMM, h:mm a') + ' IST',
    kpis: [
      { value: leads.length, label: leads.length === 1 ? 'Lead Assigned' : 'Leads Assigned', bg: '#dbeafe', fg: '#2563eb' },
      { value: rmKeys.length, label: rmKeys.length === 1 ? 'RM Affected' : 'RMs Affected', bg: '#e0e7ff', fg: '#4338ca' },
      { value: statusTypeCount, label: statusTypeCount === 1 ? 'Status Type' : 'Status Types', bg: '#fef3c7', fg: '#b45309' },
    ],
    action: "Review and prioritize follow-up on these leads before the rest of today's queue — they came in after hours and may still be waiting on first contact.",
    sections: sections,
    footerNote: 'Status reflects the CURRENT live sheet as of this run, not frozen at the window end time. Leads already at Opportunity+ or closed are excluded — a follow-up on this same thread will land around 1pm showing which of any flagged leads above are still unresolved.',
  }, regionHeaderOptsGs_(region, leads));
  applyStaleSplitGs_(opts, staleSinceMapGs_(leads)); // stale leads (no update for more than 24 h) are held at the bottom, and the headline count says so
  return opts;
}

// STATUS (confirmed 2026-10-03, dead-code audit): superseded in the real
// production send path since 2026-09-23 (`c7e22ae`) — sendOvernightMorningEmails'
// own loop now always goes through sendCombinedMorningEmail_ (FN-275) instead,
// which wraps this same per-region HTML/send logic alongside the Section 2
// (yesterday's 17:00 follow-up) checkpoint. Deliberately KEPT, not an
// oversight: it's still the one place a genuinely standalone, single-region,
// Section-1-only overnight email can be sent by hand (editor "Run", or a
// future manual/ops call) without pulling in Section 2 at all, and
// Tests_OvernightEmailer.gs's Gmail-failure-path coverage (the
// "operation not allowed" / non-standard-error branches) exercises it
// directly rather than via the combined-email wrapper. Not wired to any
// trigger. If this standalone-send capability is ever confirmed unwanted,
// retire this function AND its 2 dedicated Tests_OvernightEmailer.gs blocks
// together, not just one side.
// DEPRECATED (audit OE-07, 2026-10-13): no production caller; kept only for its tests. Its Overnight_Log write is now guarded.
function sendOneOvernightEmail_(ss, logSheet, region, rec, leads, dateLabel, todayKey, now, win) {
  if (!leads.length) return null;

  const byRM = {}; // RM -> { TL, leads: [] } — still needed below for rmKeys.length in the plain-text body
  leads.forEach(function (l) {
    if (!byRM[l.RM]) byRM[l.RM] = { TL: l.TL, leads: [] };
    byRM[l.RM].leads.push(l);
  });
  const rmKeys = Object.keys(byRM).sort();

  const shownRole = emailRoleLabelGs_(rec.bucketLabel, rec.primaryRole); // 2026-10-17: no role for a consolidated person
  const tierQualifier = (shownRole && shownRole !== 'A1') ? ' - ' + shownRole : ''; // the plain-text body line below only
  // 2026-11-23 (user request): no role/designation in any subject ("(Minas Patel) Western Google Overnight Leads - ...").
  const subjectPrefix = rec.bucketLabel ? '(' + rec.bucketLabel + ') ' : '';
  // "Google" names the scope explicitly (every lead in this email passed
  // the group_source==="google" gate in sendOvernightMorningEmails, per
  // explicit request) — kept alongside the region rather than replacing
  // it, so the subject still identifies which region at a glance.
  const subject = subjectPrefix + region + ' Google Overnight Leads - ' + dateLabel;
  // Same bucket label + tier qualifier, just suffix-style for the plain
  // body/log line below rather than the subject's new prefix ordering.
  const bucketNote = rec.bucketLabel ? ' (' + rec.bucketLabel + tierQualifier + ')' : '';
  // Present only when TEST_MODE_OVERRIDE_EMAIL_ is active — the REAL
  // resolved recipient the send is currently suppressing, printed
  // directly in the email itself so a tester can see it without digging
  // through the Executions log (see resolveRecipientEmailsForRegion_'s
  // own comment on originalTo/originalCc).
  const testModeBanner = rec.originalTo ? {
    html: '<div style="background:#fef3c7; border:2px solid #f59e0b; border-radius:8px; padding:12px 16px; margin-bottom:14px; font-family:Arial,Helvetica,sans-serif;">' +
      '<div style="font-weight:700; color:#92400e; font-size:13px;">TEST MODE — real send suppressed</div>' +
      '<div style="color:#78350f; font-size:12.5px; margin-top:4px;">This would really have gone to: <b>' + esc_(rec.originalTo) + '</b>' + (rec.originalCc ? ' (cc: ' + esc_(rec.originalCc) + ')' : ' (no cc)') + '</div>' +
      '</div>',
    plain: 'TEST MODE — real send suppressed. This would really have gone to: ' + rec.originalTo + (rec.originalCc ? ' (cc: ' + rec.originalCc + ')' : ' (no cc)') + '\n\n',
  } : null;

  const sectionOpts = buildOvernightSectionOptsGs_(region, leads, dateLabel, win);
  const html = (testModeBanner ? testModeBanner.html : '') + renderOvernightReportEmailHTML_(sectionOpts);
  // Plain-text part = a one-line count summary + the full lead list, rendered from the same opts as the HTML (email audit P2).
  const plainBody = (testModeBanner ? testModeBanner.plain : '') + 'Overnight leads for ' + region + bucketNote + ' (' + dateLabel + '): ' + leads.length +
    ' still open across ' + rmKeys.length + ' RM(s).\n\n' + plainTextReportGs_(sectionOpts);

  Logger.log('Morning email recipients for ' + region + bucketNote + ': ' + rec.source);
  let sentMessage;
  try {
    // withSendRetry_, not withRetry_ — see its own comment. Only retries
    // a definitive "operation not allowed" rejection (safe: Google
    // explicitly refused it, no ambiguity about whether it went out);
    // any other error (e.g. a genuine timeout, where the send might have
    // actually succeeded and only the confirmation was lost) is a single
    // attempt, surfacing as the "failed" alert below rather than risking
    // a silent duplicate to a real recipient.
    sentMessage = sendGuardedEmailGs_({
      to: rec.to, cc: rec.cc, subject: subject, plainBody: plainBody, htmlBody: html,
      leadIds: leads.map(function (l) { return l.lead_id; }),
    }, 'send morning email (' + region + bucketNote + ')');
  } catch (e) {
    Logger.log('Overnight morning email failed for ' + region + bucketNote + ': ' + e);
    // createDraft(...).send() is two steps chained together — a real
    // production case showed the DRAFT succeeds (Google allows composing)
    // while the immediately-following .send() throws "Gmail operation not
    // allowed" (a Workspace-level send restriction, unrelated to this
    // script's own logic — see this exact case's own postmortem). When
    // that happens, the draft is left sitting in Drafts, unsent, and a
    // manual Send from the Gmail UI works fine since the block is on
    // script-driven sends specifically. Called out explicitly here so the
    // alert is immediately actionable instead of just reporting failure.
    const guardBlocked = !!(e && e.blockedByGuard);
    const isSendBlocked = !guardBlocked && /operation not allowed/i.test(String((e && e.message) || e));
    const failureReason = guardBlocked
      ? 'Email BLOCKED by the send-safety gate — nothing was drafted or sent: ' + e.guardProblems.join('; ')
      : isSendBlocked
      ? 'Gmail send blocked ("operation not allowed") — check Gmail Drafts for a message to ' + rec.to + ' with subject "' + subject + '", it was very likely created successfully and just needs a manual Send'
      : 'Send error: ' + e + ' — check Gmail Drafts too (createDraft() runs before send(), so the draft may already exist)';
    notifyOpsAlertGs_('Morning email failed for ' + region + bucketNote, [
      'Region: ' + region + bucketNote,
      'Intended recipient: ' + rec.to + (rec.cc ? (' (cc: ' + rec.cc + ')') : ''),
      'Leads affected (' + leads.length + '): ' + leads.map(function (l) { return l.lead_id; }).join(', '),
      '',
      'These leads got no automated email this run — the window is fixed to this morning\'s run only, so tomorrow\'s run will NOT retry them.',
      guardBlocked
        ? 'The send-safety gate refused this payload before any draft was created: ' + e.guardProblems.join('; ') + '. Fix the underlying data (recipient address / content) and run the job by hand.'
        : isSendBlocked
        ? 'This looks like a Gmail SEND restriction, not a code error — check Gmail Drafts for a message to ' + rec.to + ' with subject "' + subject + '"; it was very likely created successfully and just needs a manual Send, which works fine since the block is on script-driven sends specifically. If this keeps happening, check Google Workspace Admin Console -> Security -> API Controls -> App Access Control for this Apps Script project.'
        // Any OTHER error here (not the specific "operation not allowed"
        // phrase) still carries the same underlying risk: createDraft()
        // and send() are two steps chained together, so this could be a
        // genuine failure before any draft was ever created, OR the draft
        // could have been created successfully with only send() failing
        // (same situation as the branch above, just a different error
        // text — real production case: "Exception: Not found" from this
        // exact chain, with no draft-restriction keyword to key off of).
        // Check Gmail Drafts to tell which one actually happened.
        : 'Error: ' + e + '. Check Gmail Drafts for a message to ' + rec.to + ' with subject "' + subject + '" before assuming nothing was created — createDraft() succeeding while the chained send() fails looks exactly like this from here.',
    ]);
    return { reason: failureReason };
  }

  const threadId = sentMessage.getThread().getId();
  const issueLog = [];
  leads.forEach(function (l) { if (l.issue) issueLog.push({ lead_id: l.lead_id, RM: l.RM, issueKey: l.issue.key, issueLabel: l.issue.label }); }); // RM: N-3, the 13:00 job re-reads this RM's row
  // appendRowOnceGs_ (EmailInfra.gs, email audit P7 / F10): a retry after a timeout that landed AFTER the row was written must
  // not append a second row — a duplicate row here means a duplicate 13:00 reply into the same thread.
  // OE-07 (audit 2026-10-13): writeUnlessTestModeGs_ — a TEST MODE run must not write a production row (the real 10:00 run
  // would then skip Section 1 for the region) — and a try/catch, since the email has already gone out.
  try {
    writeUnlessTestModeGs_(appendRowOnceGs_(logSheet, [
      todayKey, region, threadId, JSON.stringify(issueLog), istStampGs_(), // sent_at = when the send finished, not the job's start
      rec.to, rec.cc || '', subject,
    ], 2), 'log Overnight_Log row (' + region + bucketNote + ')');
  } catch (logErr) {
    Logger.log('Overnight_Log write failed for ' + region + bucketNote + ' (email itself sent fine): ' + logErr);
  }
  return null;
}

// ============================================================
// Two-checkpoint email lifecycle redesign (Step 6/11) -- see
// docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md for the
// full design. Everything below builds the 10am COMBINED email:
// Section 1 = Overnight (buildOvernightSectionOptsGs_ above, unchanged
// logic), Section 2 = Checkpoint 1 (yesterday's 17:00 AllIssues_Log
// snapshot compared to right now, via computeAllIssuesCheckpointGs_ /
// SlaEngine.gs). sendOneOvernightEmail_ itself is untouched and still
// works standalone -- these are ADDITIVE, composing around it, not a
// replacement.
// ============================================================

// Section 1 placeholder for a union bucket that has Checkpoint 1
// content but no overnight leads today (or Section 1 already went out
// in an earlier, separate run this same day -- see
// alreadyLoggedRegionsToday's own comment below). Same opts shape
// renderOvernightReportEmailHTML_ always expects; empty kpis/sections
// render as nothing, not an error.
function buildOvernightSectionEmptyStateOptsGs_(region, reasonText) {
  return { title: 'Overnight Leads', region: region, subtitle: reasonText, kpis: [], action: '', sections: [], footerNote: '' };
}

// Section 2 placeholder for a union bucket that has overnight leads
// today but nothing pending from yesterday's 17:00 report (the common
// case -- most days, most buckets).
function buildAllIssuesCheckpointEmptyStateOptsGs_(region, checkpointLabel, reasonText) {
  return { title: checkpointLabel, region: region, subtitle: reasonText, kpis: [], action: '', sections: [], footerNote: '' };
}

// Per-lead display text for Checkpoint 1/2's "Current State" column --
// see docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md Part 6
// for what each SlaEngine.gs `state` value means. Deliberately does NOT
// attempt to re-derive a fresh Suggested Follow-up hint the way Section
// 1 does (overnightFollowupHintGs_ needs a Movement_Log baseline entry
// computeAllIssuesCheckpointGs_'s own signature doesn't carry) -- the
// state label itself is the actionable signal here; Section 1's own
// Suggested Follow-up column already covers any lead that's ALSO part
// of tonight's overnight population.
function allIssuesCheckpointStateLabelGs_(entry) {
  switch (entry.state) {
    case 'resolved': return 'Resolved';
    case 'not_found': return 'No longer found on the leads sheet';
    case 'still_open': return 'Still open — ' + entry.currentIssueLabel;
    case 'category_changed': return 'Now: ' + entry.currentIssueLabel;
    case 'escalated': return 'ESCALATED — now: ' + entry.currentIssueLabel;
    case 'reopened': return 'REOPENED — now: ' + entry.currentIssueLabel;
    default: return entry.state;
  }
}

// Builds Section 2's full renderOvernightReportEmailHTML_ opts, grouped
// by RM the same visual way Section 1 is (buildOvernightSectionOptsGs_)
// for consistency, but with its own distinct purple accent (vs Section
// 1's default indigo) so the two are never confused for one continuous
// table even mid-scroll. `snapshotEntries` is the ORIGINAL 17:00
// population for this bucket (has RM/TL/issueLabel per lead);
// `checkpointResults` is computeAllIssuesCheckpointGs_'s output for the
// SAME lead_ids -- joined here by lead_id since the two carry
// complementary fields (design doc Part 7: the comparison engine itself
// doesn't need to know about RM/TL, only the email-rendering layer does).
function buildAllIssuesCheckpointSectionOptsGs_(region, checkpointLabel, originalDateLabel, snapshotEntries, checkpointResults) {
  // N-3 (audit 2026-11-04): match a result to its entry by lead_id + RM (leadRmKeyGs_, SlaEngine.gs), so two RMs' copies of a
  // shared lead each get their own state; a result with no RM (stored before this change) still matches by lead_id alone.
  const resultByKey = {}, resultByLeadId = {};
  checkpointResults.forEach(function (r) {
    if (r.RM) resultByKey[leadRmKeyGs_(r)] = r;
    else resultByLeadId[String(r.lead_id).trim()] = r;
  });
  const resultFor = function (e) { return resultByKey[leadRmKeyGs_(e)] || resultByLeadId[String(e.lead_id).trim()]; };

  const byRM = {}; // RM -> { TL, rows: [] }
  snapshotEntries.forEach(function (entry) {
    const result = resultFor(entry);
    if (!result) return; // computeAllIssuesCheckpointGs_ always returns one entry per input -- defensive only
    if (!allIssuesCheckpointIsActiveGs_(result)) return; // resolved / no longer found: never listed (2026-09-26)
    const rmKey = entry.RM || 'Unassigned';
    if (!byRM[rmKey]) byRM[rmKey] = { TL: entry.TL, rows: [] };
    byRM[rmKey].rows.push([entry.lead_id, canonicalIssueLabelGs_(entry.issueLabel), allIssuesCheckpointStateLabelGs_(result)]); // legacy label -> current (2026-10-19)
  });
  const rmKeys = Object.keys(byRM).sort();

  // Only still-unresolved leads are listed or counted (2026-09-26) — resolved ones are never emailed.
  const activeEntries = snapshotEntries.filter(function (e) { return allIssuesCheckpointIsActiveGs_(resultFor(e)); });
  const stillActiveCount = activeEntries.length;

  const makeRmSection_ = function (rm, rmRows, tl) {
    return {
      heading: rm, subheading: 'Manager: ' + (tl || '—'),
      columns: ['Lead ID', 'Original Issue (17:00)', 'Current State'],
      rows: rmRows,
      accent: { fg: '#6d28d9', headerBg: '#f5f3ff', bg: '#faf9ff' },
    };
  };
  // Futwork: one email spans several regions, so keep each region's RMs together under a region band.
  const sections = isMultiRegionKeyGs_(region)
    ? sectionsByRegionGs_(activeEntries, function (r, regionEntries) {
      const byRm = {};
      regionEntries.forEach(function (e) {
        const k = e.RM || 'Unassigned';
        if (!byRm[k]) byRm[k] = { TL: e.TL, rows: [] };
        byRm[k].rows.push([e.lead_id, canonicalIssueLabelGs_(e.issueLabel), allIssuesCheckpointStateLabelGs_(resultFor(e))]);
      });
      return Object.keys(byRm).sort().map(function (rm) { return makeRmSection_(rm, byRm[rm].rows, byRm[rm].TL); });
    })
    : rmKeys.map(function (rm) { return makeRmSection_(rm, byRM[rm].rows, byRM[rm].TL); });

  return Object.assign({
    title: checkpointLabel,
    subtitle: "Following up on the " + originalDateLabel + ' 17:00 All-Issues report',
    kpis: [
      { value: stillActiveCount, label: stillActiveCount === 1 ? 'Lead Still Unresolved' : 'Leads Still Unresolved', bg: '#fee2e2', fg: '#b91c1c' },
    ],
    action: stillActiveCount ? "The leads below are still unresolved from yesterday's 17:00 report — prioritize the ones still open or newly escalated." : '',
    sections: sections,
    footerNote: "Comparing yesterday's 17:00 All-Issues report against the CURRENT live sheet. Only leads that are still unresolved are listed — resolved leads are not emailed.",
  }, regionHeaderOptsGs_(region, activeEntries));
}

// Composes Section 1 + Section 2 into ONE email body -- two full,
// independent renderOvernightReportEmailHTML_ calls (each keeps its own
// banner/KPIs/action/footer/signature) concatenated with a clear
// divider, rather than changing that shared function's signature (it
// also backs AllIssuesEmailer.gs's own single-section emails, so its
// shape stays exactly as every other caller already expects — design
// doc Part 8's own "wrap, don't modify" plan). Each half is explicitly
// labeled "Section N — <title>" so the two-section contract is visually
// unambiguous even to someone skimming, not just implied by position.
function renderTwoSectionEmailHTML_(section1Opts, section2Opts) {
  const FONT = 'font-family:Arial,Helvetica,sans-serif;';
  const sectionLabel = function (n, title) {
    return '<div style="' + FONT + ' font-size:11px; letter-spacing:1.2px; text-transform:uppercase; font-weight:700; color:#9ca3af; margin:' +
      (n === 1 ? '0 0 6px 0' : '30px 0 6px 0') + ';">Section ' + n + ' — ' + esc_(title) + '</div>';
  };
  const divider = '<div style="margin:22px 0; border-top:2px solid #e5e7eb;"></div>';
  return sectionLabel(1, section1Opts.title) + renderOvernightReportEmailHTML_(section1Opts) +
    divider +
    sectionLabel(2, section2Opts.title) + renderOvernightReportEmailHTML_(section2Opts);
}

// Reads AllIssues_Log for yesterday's (IST) rows that haven't had a
// Checkpoint 1 computed yet (checkpoint1_sent_at blank -- the
// idempotency guard for THIS function; a fuller retry story is Step
// 8/11's job, this is the basic "don't recompute/resend what's already
// done" check). Returns { region -> [{rowNumber, to, cc, bucketLabel,
// primaryRole, snapshotEntries}] } -- rowNumber is the real 1-indexed
// sheet row, needed to write checkpoint1_json/checkpoint1_sent_at back
// onto the EXACT row the snapshot came from (design doc Part 5: one
// wide row per original 17:00 send, not a second table).
// `allIssuesLogSheet` (optional, OE-12 audit 2026-10-13): the AllIssues_Log sheet the caller already ensured — saves a second
// ensure (header read) per run. Omitted, it is ensured here as before.
function loadYesterdaysAllIssuesBucketsGs_(ss, now, allIssuesLogSheet) {
  const yesterdayKey = istDayKeyGs_(new Date(now.getTime() - 24 * 3600 * 1000));
  const logSheet = allIssuesLogSheet || ensureAllIssuesLogSheet_(ss); // AllIssuesEmailer.gs -- already a required file for this project (see this file's own header)
  const lastRow = lastRowRetryGs_(logSheet);
  const byRegion = {};
  if (lastRow < 2) return byRegion;

  // P6 (2026-12-11): only the rows from yesterday on (logTailFromDayGs_, EmailInfra.gs) - the tab is never pruned, and older rows are skipped below anyway.
  const tail = logTailFromDayGs_(logSheet, lastRow, 14, yesterdayKey, 'read AllIssues_Log for Checkpoint 1');
  const rows = tail.rows;
  rows.forEach(function (r, i) {
    const dateCell = r[0];
    const dateKey = dateCell instanceof Date ? istDayKeyGs_(dateCell) : String(dateCell || '');
    if (dateKey !== yesterdayKey) return;
    if (r[11]) return; // checkpoint1_sent_at (col L, 0-indexed 11) already set -- skip, already checkpointed
    const snapshotRaw = r[9]; // issue_snapshot_json, col J, 0-indexed 9
    if (!snapshotRaw) return; // a pre-Step-3 row (or a bucket that somehow logged with no leads) -- nothing to compare
    let snapshotEntries;
    try {
      snapshotEntries = JSON.parse(snapshotRaw);
    } catch (e) {
      Logger.log('loadYesterdaysAllIssuesBucketsGs_: could not parse issue_snapshot_json on AllIssues_Log row ' + (i + tail.firstRowNo) + ' -- skipping this row: ' + e);
      return;
    }
    if (!snapshotEntries || !snapshotEntries.length) return;
    const realRegion = String(r[1] || '').trim();
    if (!realRegion) return;
    // Rows logged before Futwork was consolidated (one per real region, bucket_label 'Futwork') join the single Futwork
    // group, each entry keeping its real region so the email can still show regions as separate bands.
    const isFutworkRow = String(r[2] || '') === FUTWORK_REGION_KEY_;
    const region = isFutworkRow ? FUTWORK_REGION_KEY_ : realRegion;
    if (isFutworkRow) snapshotEntries.forEach(function (e) { if (!e.region) e.region = realRegion; });
    if (!byRegion[region]) byRegion[region] = [];
    byRegion[region].push({
      rowNumber: i + tail.firstRowNo, bucketLabel: String(r[2] || ''), primaryRole: String(r[3] || ''),
      to: String(r[4] || ''), cc: String(r[5] || ''), snapshotEntries: snapshotEntries,
    });
  });
  return byRegion;
}

// 2026-12-11 (user: "why still" - the 11 Dec 10:00 Bangalore digest went to the "Unmatched RMs (backstop)" email for a lead whose
// RM had been fixed at 18:14 the day before). The 10:00 and 13:00 follow-ups reuse the recipient saved on yesterday's 17:00
// AllIssues_Log row, so a routing fix made after 17:00 did not reach them. Run at the start of the 10:00 job, BEFORE
// loadYesterdaysAllIssuesBucketsGs_: every one of yesterday's backstop rows whose Checkpoint 1 is not done yet has its leads'
// RMs resolved again with today's RM_Hierarchy. The leads that now resolve move to a NEW AllIssues_Log row per real recipient
// (same date and region, bucket/role/to/cc as a 17:00 bucket would have, sent_at blank - nothing was sent to them at 17:00,
// thread_id "moved-from-backstop:..." - the row's identity, so a re-run never adds it twice). Both follow-ups already merge
// several rows of one recipient, so the moved leads join that manager's own Checkpoint 1/2.
// The backstop row: leads still unresolved stay in its snapshot (it is followed up as before); when every lead moved, its
// snapshot is kept as the record of what went out at 17:00 and checkpoint1_sent_at is stamped, so neither follow-up sends it
// and the morning audit does not report a gap. Moved only into ordinary buckets: never into a consolidated person's or the
// Futwork bucket (those are keyed to a pseudo-region), never into another "Unmatched RMs" fallback, never for a CH-level RM.
// Fail-soft per row: a row that cannot be resolved again is left exactly as it was. TEST MODE writes nothing (logged only).
// Returns { moved: [{ fromRow, region, to, bucketLabel, leadIds }], rowsChecked }.
function rehomeBackstopAllIssuesRowsGs_(ss, now, logSheet, legacyRecipients, hierarchyData) {
  const out = { moved: [], rowsChecked: 0 };
  const yesterdayKey = istDayKeyGs_(new Date(now.getTime() - 24 * 3600 * 1000));
  const lastRow = lastRowRetryGs_(logSheet);
  if (lastRow < 2) return out;
  const tail = logTailFromDayGs_(logSheet, lastRow, 14, yesterdayKey, 'read AllIssues_Log for the backstop re-route'); // P6: from yesterday on
  const rows = tail.rows;
  const existingIds = {};
  rows.forEach(function (r) { const id = String(r[8] || '').trim(); if (id) existingIds[id] = true; });
  rows.forEach(function (r, i) {
    const rowNumber = i + tail.firstRowNo;
    const dateKey = r[0] instanceof Date ? istDayKeyGs_(r[0]) : String(r[0] || '');
    if (dateKey !== yesterdayKey || String(r[2] || '').trim() !== BACKSTOP_BUCKET_LABEL_ || r[11] || !r[9]) return;
    const region = String(r[1] || '').trim();
    if (!region || isMultiRegionKeyGs_(region) || region === FUTWORK_REGION_KEY_) return;
    let entries;
    try { entries = JSON.parse(r[9]); } catch (e) { return; } // the 10:00 loader reports an unreadable snapshot itself
    if (!entries || !entries.length) return;
    out.rowsChecked++;
    const rmNames = Array.from(new Set(entries.map(function (e) { return String(e.RM || '').trim(); }).filter(Boolean)));
    let resolution;
    try {
      resolution = resolveRecipientEmailsForRegion_(ss, region, rmNames, legacyRecipients, { hierarchyData: hierarchyData });
    } catch (e) {
      Logger.log('Backstop re-route: AllIssues_Log row ' + rowNumber + ' (' + region + ') left as it was - its RMs could not be resolved again: ' + e);
      return;
    }
    const moves = [];
    const movedRm = {};
    (resolution.results || []).forEach(function (rec) {
      const label = String(rec.bucketLabel || '').trim();
      if (!rec.to || !label || label.indexOf('Unmatched RMs') === 0 || label === FUTWORK_REGION_KEY_ || isAllIssuesConsolidatedRecipientGs_(label)) return;
      const rmSet = new Set(rec.rmNames || []);
      const moving = entries.filter(function (e) { return rmSet.has(String(e.RM || '').trim()); });
      if (!moving.length) return;
      moves.push({ rec: rec, entries: moving });
      (rec.rmNames || []).forEach(function (n) { movedRm[n] = true; });
    });
    if (!moves.length) return;
    const remaining = entries.filter(function (e) { return !movedRm[String(e.RM || '').trim()]; });
    const origin = String(r[8] || '').trim() || ('row ' + rowNumber);
    moves.forEach(function (m) {
      const id = 'moved-from-backstop:' + origin + ':' + String(m.rec.to).trim().toLowerCase();
      const leadIds = m.entries.map(function (e) { return String(e.lead_id); });
      if (!existingIds[id]) {
        const row = [r[0], region, m.rec.bucketLabel, m.rec.primaryRole || '', m.rec.to, m.rec.cc || '', m.entries.length, '', id,
          jsonForCellGs_(m.entries, 'issue_snapshot_json (backstop re-route, ' + region + ')')];
        writeUnlessTestModeGs_(appendRowOnceGs_(logSheet, row, 8), 'append the backstop re-route row (' + region + ' -> ' + m.rec.bucketLabel + ')');
        existingIds[id] = true;
      }
      out.moved.push({ fromRow: rowNumber, region: region, to: m.rec.to, bucketLabel: m.rec.bucketLabel, leadIds: leadIds });
      Logger.log('Backstop re-route: ' + region + ' - ' + leadIds.length + ' lead(s) of ' + Array.from(new Set(m.entries.map(function (e) { return e.RM; }))).join(', ') +
        ' moved from yesterday\'s backstop row ' + rowNumber + ' to ' + m.rec.bucketLabel + ' (their RM resolves now).');
    });
    if (remaining.length) {
      writeUnlessTestModeGs_(function () {
        logSheet.getRange(rowNumber, 10, 1, 1).setValue(jsonForCellGs_(remaining, 'issue_snapshot_json (backstop remainder, ' + region + ')'));
      }, 'trim the backstop row ' + rowNumber + ' to its still-unresolved leads');
    } else {
      writeUnlessTestModeGs_(function () { logSheet.getRange(rowNumber, 12, 1, 1).setValue(istStampGs_(now)); },
        'close the backstop row ' + rowNumber + ' (every lead re-routed)');
    }
  });
  return out;
}

// The 10:00 combined email's subject — one definition, shared with backfillTodaysOvernightLogRecipientsNow (OE-08, audit
// 2026-10-13: the backfill had kept the pre-2026-09-23 "Google Overnight Leads" format, so its rows named a subject no email had).
function combinedMorningSubjectGs_(bucketLabel, primaryRole, regionDisplay, dateLabel) {
  // 2026-11-23 (user request): no role/designation in any subject. primaryRole is kept in the signature for the callers.
  const subjectPrefix = bucketLabel ? '(' + bucketLabel + ') ' : '';
  return (TEST_MODE_OVERRIDE_EMAIL_ ? '[TEST MODE] ' : '') + subjectPrefix + regionDisplay + ' Google Overnight + Follow-up Digest - ' + dateLabel;
}

// Sends ONE combined email for a union bucket (by recipient email — see
// design doc Part 7) and writes back both halves' own state.
// `section1` is either { rec, leads } (a real today's-overnight bucket,
// same shape sendOneOvernightEmail_ already takes) or null (no overnight
// leads today for this recipient, OR Section 1 already went out
// separately earlier today — see the caller's own
// alreadyLoggedRegionsToday handling). `section2` is either
// { to, cc, bucketLabel, primaryRole, rowNumbers: [...],
// snapshotEntries: [...] } (merged across every yesterday's AllIssues_Log
// row for this SAME recipient — normally exactly one) or null (nothing
// pending from yesterday's 17:00 report).
// Returns null on success, or { reason, section1Leads, section2 } on
// send failure — same shape sendOneOvernightEmail_ returns, so the
// caller's existing failedLeadEntries aggregation needs no changes.
// `leadsData` (optional): the {colIndex, dataRows} the 10:00 job already read — Checkpoint 1 is computed against it instead of
// re-reading the whole leads tab for every bucket (email audit P8 / F8). Omitted, computeAllIssuesCheckpointGs_ reads the tab.
function sendCombinedMorningEmail_(ss, overnightLogSheet, allIssuesLogSheet, region, section1, section2, dateLabel, todayKey, now, win, baselineMap, section1SkippedReason, leadsData, ledgerCtx) {
  const ctx = ledgerCtx || {}; // Email Ops EO-1b: { ledger, emailId } - where this bucket's ledger row is recorded (absent for direct callers)
  // 2026-10-05 email audit (P1/F4): the skip rule below tests `!section1`, so a Section 1 bucket that exists but holds ZERO
  // leads used to count as "has overnight content" — with no active Checkpoint 1 either, a header-only email would go out.
  // A Section 1 with no leads is no Section 1.
  if (section1 && !(section1.leads && section1.leads.length)) section1 = null;
  // TEST MODE: a Section-2-only bucket's `to` is the STORED 17:00 recipient (a real manager) — never route it there.
  const to = TEST_MODE_OVERRIDE_EMAIL_ || (section1 && section1.rec.to) || (section2 && section2.to);
  const cc = TEST_MODE_OVERRIDE_EMAIL_ ? '' : ((section1 && section1.rec.cc) || (section2 && section2.cc) || '');
  const bucketLabel = (section1 && section1.rec.bucketLabel) || (section2 && section2.bucketLabel) || '';
  const primaryRole = (section1 && section1.rec.primaryRole) || (section2 && section2.primaryRole) || '';

  const section1Leads = section1 ? section1.leads : [];
  // `section1SkippedReason` distinguishes two genuinely different facts
  // (design doc Part 2's empty-state rule) — 'already_sent' means real
  // overnight leads existed and already went out in an earlier, separate
  // run today (this bucket is here only because Section 2 has content);
  // 'already_sent_not_to_you' means the region ran earlier today but no
  // Overnight_Log row names THIS recipient (email audit P7 / F16);
  // anything else means there simply were none.
  // 'already_sent_not_to_you' (email audit P7 / F16): the region DID run earlier today, but no Overnight_Log row names this
  // recipient — so claiming "already sent separately" would be false for them. It says only what is known.
  const section1EmptyText = section1SkippedReason === 'already_sent'
    ? "Already sent separately earlier today — see this morning's earlier Overnight email for this team."
    : section1SkippedReason === 'already_sent_not_to_you'
    ? 'No Overnight email to you is recorded for today. This region already had an Overnight run earlier today, so its overnight leads were not re-sent in this run — if you did not receive that email, contact Lead Ops.'
    : 'No overnight leads for your team today.';
  const section1Opts = section1
    ? buildOvernightSectionOptsGs_(region, section1Leads, dateLabel, win)
    : buildOvernightSectionEmptyStateOptsGs_(region, section1EmptyText);

  const checkpointTitle = 'Previous Day 17:00 All-Issues Follow-up — Checkpoint 1';
  let checkpoint1Results = null;
  let activeCheckpoint1Count = 0; // leads STILL UNRESOLVED — the only Checkpoint 1 leads ever emailed (2026-09-26)
  let section2Opts;
  if (section2) {
    checkpoint1Results = computeAllIssuesCheckpointGs_(ss, section2.snapshotEntries, now, baselineMap, leadsData);
    activeCheckpoint1Count = checkpoint1Results.filter(allIssuesCheckpointIsActiveGs_).length;
    const originalDateLabel = Utilities.formatDate(new Date(now.getTime() - 24 * 3600 * 1000), 'Asia/Kolkata', 'd MMM yyyy');
    section2Opts = activeCheckpoint1Count
      ? buildAllIssuesCheckpointSectionOptsGs_(region, checkpointTitle, originalDateLabel, section2.snapshotEntries, checkpoint1Results)
      : buildAllIssuesCheckpointEmptyStateOptsGs_(region, checkpointTitle, "Nothing pending from yesterday's 17:00 report — every flagged lead is already resolved.");
  } else {
    section2Opts = buildAllIssuesCheckpointEmptyStateOptsGs_(region, checkpointTitle, "Nothing pending from yesterday's 17:00 report.");
  }

  const shownRole = emailRoleLabelGs_(bucketLabel, primaryRole); // 2026-10-17: no role for a consolidated person (plain body too)
  const tierQualifier = (shownRole && shownRole !== 'A1') ? ' - ' + shownRole : '';
  // The Futwork email spans several regions — spell them all out (real region names) instead of the pseudo-region key,
  // in the subject and on any empty-state section header.
  const combinedHeaderOpts = regionHeaderOptsGs_(region, section1Leads.concat(section2 ? section2.snapshotEntries : []));
  if (!section1) Object.assign(section1Opts, combinedHeaderOpts);
  if (!section2) Object.assign(section2Opts, combinedHeaderOpts);
  const regionDisplay = combinedHeaderOpts.region;
  const subject = combinedMorningSubjectGs_(bucketLabel, primaryRole, regionDisplay, dateLabel);
  const bucketNote = bucketLabel ? ' (' + bucketLabel + tierQualifier + ')' : '';

  // Section 2's checkpoint1_json/checkpoint1_sent_at write-back — see the long comment where it is called below.
  const writeCheckpoint1State_ = function (emailNote) {
    if (!section2) return;
    // Step 9/11: own try/catch — a write failure here (e.g. an oversized checkpoint1Results blob) must not abort the
    // caller's per-bucket loop for every OTHER region/bucket still left to process.
    try {
      writeUnlessTestModeGs_(function () {
        section2.rowNumbers.forEach(function (rowNumber) {
          allIssuesLogSheet.getRange(rowNumber, 11, 1, 2).setValues([[jsonForCellGs_(checkpoint1Results, 'checkpoint1_json (' + region + bucketNote + ')'), istStampGs_()]]);
        });
      }, 'write checkpoint1_json back to AllIssues_Log (' + region + bucketNote + ')');
    } catch (logErr) {
      Logger.log('checkpoint1_json write failed for ' + region + bucketNote + ' (' + emailNote + '): ' + logErr);
    }
  };

  // Nothing to say (2026-09-26, "no need to send email for resolved status"): no overnight leads AND every Checkpoint 1
  // lead is already resolved -> no email at all. The state is still recorded so the rows are not retried.
  if (!section1 && !activeCheckpoint1Count) {
    writeCheckpoint1State_('no email was needed');
    Logger.log('Combined morning email skipped for ' + region + bucketNote + ': no overnight leads and no Checkpoint 1 lead is still unresolved.');
    emailLedgerResultGs_(ctx.ledger, ctx.emailId, { status: EMAIL_LEDGER_STATUS_.SKIPPED, reason: 'no overnight leads and no Checkpoint 1 lead is still unresolved', leadIds: [] });
    return null;
  }

  if (checkpoint1Results) applyStaleSplitGs_(section2Opts, staleSinceForLeadIdsGs_(checkpoint1Results.map(function (r) { return r.lead_id; }), leadsData, now)); // stale leads are held at the bottom, and the headline count says so
  const html = renderTwoSectionEmailHTML_(section1Opts, section2Opts);
  // One-line summary + both sections as plain text, rendered from the same opts as the HTML (email audit P2).
  const plainBody = 'Combined morning digest for ' + regionDisplay + bucketNote + ' (' + dateLabel + '): Section 1 (Overnight) ' +
    section1Leads.length + ' lead(s)' + staleCountNoteGs_(section1Opts.staleCount) + '; Section 2 (Checkpoint 1) ' + activeCheckpoint1Count + ' unresolved lead(s)' + staleCountNoteGs_(section2Opts.staleCount) + '.\n\n' +
    plainTextTwoSectionGs_(section1Opts, section2Opts);

  // The leads this email counts: Section 1's overnight leads + Checkpoint 1's still-unresolved leads. The send gate checks
  // every one of them is actually in the body that goes out.
  const claimedLeadIds = section1Leads.map(function (l) { return l.lead_id; })
    .concat((checkpoint1Results || []).filter(allIssuesCheckpointIsActiveGs_).map(function (r) { return r.lead_id; }));
  // OE-10 (audit 2026-10-13): the snapshot entries still unresolved now. A failure is reported for these only — a lead already
  // resolved since 17:00 was never going to be in the email, so listing it as "not sent" was false.
  const activeCheckpoint1Ids = {};
  (checkpoint1Results || []).filter(allIssuesCheckpointIsActiveGs_).forEach(function (r) { activeCheckpoint1Ids[String(r.lead_id)] = true; });
  const section2ActiveEntries = section2 ? section2.snapshotEntries.filter(function (e) { return activeCheckpoint1Ids[String(e.lead_id)]; }) : [];

  let sentMessage = null;
  let sendFailureReason = null;
  let sentIds = null; // P5 (2026-12-11): the message/thread ids, fetched from Gmail once and reused for the Overnight_Log row
  emailLedgerAttemptGs_(ctx.ledger, ctx.emailId); // a row left ATTEMPTING = the run died mid-send; the outcome is unknown
  try {
    sentMessage = sendGuardedEmailGs_({ to: to, cc: cc, subject: subject, plainBody: plainBody, htmlBody: html, leadIds: claimedLeadIds }, 'send combined morning email (' + region + bucketNote + ')');
  } catch (e) {
    Logger.log('Combined morning email failed for ' + region + bucketNote + ': ' + e);
    const guardBlocked = !!(e && e.blockedByGuard);
    const isSendBlocked = !guardBlocked && /operation not allowed/i.test(String((e && e.message) || e));
    sendFailureReason = guardBlocked
      ? 'Email BLOCKED by the send-safety gate — nothing was drafted or sent: ' + e.guardProblems.join('; ')
      : isSendBlocked
      ? 'Gmail send blocked ("operation not allowed") — check Gmail Drafts for a message to ' + to + ' with subject "' + subject + '"'
      : 'Send error: ' + e + ' — check Gmail Drafts too (createDraft() runs before send(), so the draft may already exist)';
    notifyOpsAlertGs_('Combined morning email FAILED - ' + region + bucketNote, [
      'Region: ' + region + bucketNote,
      'Intended recipient: ' + to + (cc ? (' (cc: ' + cc + ')') : ''),
      'Section 1 (Overnight) leads (' + section1Leads.length + '): ' + section1Leads.map(function (l) { return l.lead_id; }).join(', '),
      'Section 2 (Checkpoint 1) still-unresolved leads (' + section2ActiveEntries.length + '): ' + (section2ActiveEntries.length ? section2ActiveEntries.map(function (l) { return l.lead_id; }).join(', ') : '(none)'),
      '',
      sendFailureReason,
    ]);
    const errStatus = emailLedgerStatusForErrorGs_(e);
    // 2026-10-16 (O3): an UNCONFIRMED email may have been delivered - its row keeps the leads it carried (FAILED/BLOCKED rows still record none).
    emailLedgerResultGs_(ctx.ledger, ctx.emailId, { status: errStatus, reason: sendFailureReason, leadIds: errStatus === EMAIL_LEDGER_STATUS_.UNCONFIRMED ? claimedLeadIds.map(String) : [] });
  }
  if (!sendFailureReason) {
    // ACCEPTED = Gmail took the message; recorded BEFORE the Overnight_Log write below so a failure there cannot lose the evidence.
    sentIds = emailLedgerSentIdsGs_(sentMessage);
    emailLedgerResultGs_(ctx.ledger, ctx.emailId, { status: EMAIL_LEDGER_STATUS_.ACCEPTED, messageId: sentIds.messageId, threadId: sentIds.threadId, leadIds: claimedLeadIds.map(String) });
  }

  // Overnight_Log row -- SAME columns sendOneOvernightEmail_ always
  // writes, so the EXISTING, unchanged 13:00 Overnight-thread lookup
  // (sendOvernightFollowupEmails_) keeps working regardless of whether
  // this run also carried a Section 2. Written on ANY successful
  // combined send, not just when Section 1 had real content --
  // correction from this function's first version, which only logged
  // when section1 was truthy: that left a Section-2-only bucket (no
  // overnight leads today, but real Checkpoint 1 content) with NO
  // thread reference at all, breaking the design's own "one Gmail
  // thread per bucket per day carries both sections" principle
  // (design doc Part 7) for Checkpoint 2's reply at 13:00. An empty
  // issueLog (Section 1 had nothing) is harmless here --
  // sendOvernightFollowupEmails_'s own Pass 1 already treats a row
  // with `if (!issueLog.length) return;` as "nothing to follow up on
  // for Section 1 specifically", which is exactly correct; Section 2's
  // own follow-up for that same bucket is a separate, independent
  // lookup against AllIssues_Log, not this row's issueLog. A failed
  // send must still NOT be logged (same "no log row = safe to retry"
  // philosophy sendOneOvernightEmail_'s own failure path already
  // relies on).
  if (!sendFailureReason) {
    const issueLog = [];
    section1Leads.forEach(function (l) { if (l.issue) issueLog.push({ lead_id: l.lead_id, RM: l.RM, issueKey: l.issue.key, issueLabel: l.issue.label }); }); // RM: N-3, the 13:00 job re-reads this RM's row
    const threadId = (sentIds && sentIds.threadId) || sentMessage.getThread().getId(); // P5: fetched again only if the first fetch failed
    // Step 9/11: wrapped in its own try/catch, matching
    // sendOneAllIssuesEmail_'s own established precedent for this exact
    // shape of write (AllIssuesEmailer.gs) — this JSON blob is
    // unbounded in size (this bucket's whole overnight population), and
    // an uncaught write failure here (e.g. exceeding Sheets' ~50,000-char
    // cell limit on a very large bucket) would otherwise propagate out of
    // this function and abort sendOvernightMorningEmails_'s per-bucket
    // loop entirely — silently skipping every OTHER region/bucket still
    // left to process that run, even though the email above already sent
    // successfully. Logging is best-effort on top of a real send, not the
    // other way around.
    try {
      // Once-only append (email audit P7 / F10) — see appendRowOnceGs_; thread id (col C) is the row's identity.
      writeUnlessTestModeGs_(appendRowOnceGs_(overnightLogSheet, [
        todayKey, region, threadId, jsonForCellGs_(issueLog, 'Overnight_Log lead_ids_json (' + region + bucketNote + ')'), istStampGs_(), // sent_at = send time (email audit P9 / F12)
        to, cc || '', subject,
      ], 2), 'log Overnight_Log row (' + region + bucketNote + ')');
    } catch (logErr) {
      Logger.log('Overnight_Log write failed for ' + region + bucketNote + ' (email itself sent fine): ' + logErr);
      // OE-03 (audit 2026-10-13): without this row the 13:00 job has no thread to reply into, so NEITHER section of this
      // bucket is followed up — and nothing else says so until OpsAudit at 11:15. Alert now.
      notifyOpsAlertGs_('Overnight_Log row NOT written - ' + region + bucketNote + ' (email itself was sent)', [
        'Region: ' + region + bucketNote,
        'Recipient: ' + to + (cc ? (' (cc: ' + cc + ')') : ''),
        'Subject: ' + subject,
        'Gmail thread: ' + threadId,
        'Error: ' + logErr,
        '',
        'The 10:00 email went out, but its Overnight_Log row was not written, so the 13:00 job will NOT reply into this thread (neither Section 1 nor Checkpoint 2).',
        'Add the row by hand before 13:00 (date, region, thread_id, lead_ids_json, sent_at, to, cc, subject), or follow these leads up manually.',
      ]);
    }
  }

  // Section 2's checkpoint1_json/checkpoint1_sent_at -- written back
  // onto EVERY AllIssues_Log row this bucket's snapshot came from
  // (design doc Part 5: the row IS the state; spans more than one row
  // only in the rare case AllIssuesEmailer.gs logged twice for the same
  // recipient in one run).
  //
  // Changed 2026-10-05 (email audit P5 / F6): written ONLY when the email was delivered. It used to be written even when
  // the send FAILED ("an un-checkpointed row falls out of yesterday's scope anyway"), which recorded Checkpoint 1 as DONE
  // for an email nobody received — and, because loadYesterdaysAllIssuesBucketsGs_ skips any row whose checkpoint1_sent_at
  // is set, a same-day manual re-run could then never deliver it either (a premature success state). Left blank on
  // failure, a re-run the same morning still has this Section 2 to send; if nobody re-runs, the row falls out of
  // "yesterday" scope exactly as it always did. The "no email was needed" path above still records state — that is a
  // genuine, final outcome, not a failure.
  if (!sendFailureReason) writeCheckpoint1State_('email itself sent fine');

  if (sendFailureReason) {
    // section2Leads (OE-10): only the Checkpoint 1 leads still unresolved — the caller reports these, not the whole snapshot.
    return { reason: sendFailureReason, section1Leads: section1Leads, section2: section2, section2Leads: section2ActiveEntries };
  }
  return null;
}

/**
 * 10am run: builds and sends overnight emails, one PER A1 (Team Lead) —
 * never multiple A1s combined into one "To". Scoped to group_source ===
 * "google" ONLY (checked first, before any other filter — see the gate
 * right at the top of the loop below) — this email is explicitly a
 * Google-leads report, per request, and says so in its own subject line
 * ("... Google Overnight Leads ..."). A region with several Team Leads
 * produces several separate emails, each scoped to just that one A1's
 * own RMs' (Google-source) leads; see resolveRecipientBucketsForRms_ for
 * the exact bucketing rule. Only leads that have NOT reached
 * Opportunity+ and are NOT closed are shown — a lead that already
 * converted or closed overnight needs no follow-up action (same scope as
 * the dashboard's own Overnight Leads email, js/tab-movement.js's
 * overnightEmailableLeads, MINUS that one's lack of a source filter).
 * Each lead shown as just Lead ID / current Status / a suggested next
 * action — nothing else. Still separately computes and logs which of
 * these leads are flagged for an SLA issue (Overnight_Log) — that's what
 * the 1pm follow-up re-checks; it isn't part of what this email displays,
 * since "status" here is the lead's funnel stage, not which SLA check
 * fired.
 */
/**
 * Trigger entry point (installed by setupOvernightEmailer — same function
 * name the trigger targets, so renaming the real body below needs no
 * trigger re-registration). Wraps the whole real run in a try/catch: same
 * "a crash before ANY per-region work even starts must alert ops, not
 * fail silently" reasoning as sendAllIssuesEmails' own wrapper
 * (AllIssuesEmailer.gs) — added 2026-08-31 after a real production case
 * of an all-issues run failing with zero visible signal to anyone.
 * Re-thrown after alerting so the Executions log still correctly shows
 * this run as Failed, never silently swallowed.
 */
function sendOvernightMorningEmails() {
  // Held for the whole run (withEmailJobLockGs_, EmailInfra.gs; email audit P4): this job's "already sent today" guard reads
  // log rows that are only written after each send, so an overlapping run (manual + trigger, or a double-fired trigger)
  // would send everything twice.
  withEmailJobLockGs_('sendOvernightMorningEmails', function () {
    try {
      sendOvernightMorningEmails_();
    } catch (e) {
      notifyOpsAlertGs_('sendOvernightMorningEmails crashed — NO overnight morning emails were sent this run', [
        'sendOvernightMorningEmails threw before completing, so nothing was sent for ANY region this run.',
        'Error: ' + (e && e.stack ? e.stack : e),
      ], { immediate: true }); // a whole-job failure: nothing left to confirm (EO-2)
      throw e;
    }
  });
}

function sendOvernightMorningEmails_(opts) {
  // 2026-11-25: CH-level reports are collected across regions and sent ONE per person at the end of the run.
  chLevelBufferStartGs_();
  try {
    return sendOvernightMorningEmailsBody_(opts);
  } finally {
    const flushLap = timingLapGs_('10:00 morning');
    chLevelBufferFlushGs_();
    flushLap('send buffered CH-level reports (chLevelBufferFlushGs_)');
  }
}
function sendOvernightMorningEmailsBody_(opts) {
  // opts.onlyEmailIds / opts.onlyRegions (Email Ops EO-9b, recovery only): { ledgerEmailId: true } / { region: true } - re-send just those failed buckets. The
  // region "already sent today" guard is skipped for them, everything is recomputed from the CURRENT data (a lead resolved by now is simply not in the email),
  // and the original run's exclusion rows, CH-level reports and unresolved-recipient reports are not repeated.
  const recoverIds = (opts && opts.onlyEmailIds) || null;
  const recoverRegions = (opts && opts.onlyRegions) || null;
  const recoveredSeen = {}; // recovery only: the targeted email ids that this run produced a bucket for
  const lap = timingLapGs_(recoverIds ? '10:00 recovery' : '10:00 morning'); // measurement only (M1)
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const win = overnightWindowGs_(now);
  // The ONE whole-sheet read of the run (email audit P8 / F8): Section 1's candidates AND every bucket's Checkpoint 1 are
  // judged against this snapshot (passed to sendCombinedMorningEmail_ below).
  const leadsData = readLeadsTab_(ss);
  const { colIndex, dataRows } = leadsData;
  lap('read leads tab (readLeadsTab_)', (dataRows ? dataRows.length : 0) + ' rows');
  // EI-13 (audit 2026-10-13, overnight half): an empty leads tab (a failed import, a renamed tab) looked exactly like a quiet
  // night - no email, no alert. Say so; the run still completes (Checkpoint 1 from yesterday's log can still go out).
  if (!dataRows || !dataRows.length) {
    notifyOpsAlertGs_('10:00 morning run: the leads tab has NO data rows', [
      'readLeadsTab_ returned zero lead rows, so no overnight lead could be emailed this run.',
      'Check the leads tab (import / tab name) — an empty tab is almost never a real quiet night.',
    ]);
  }
  const recipients = loadRegionRecipients_(ss);
  // Loaded ONCE here and threaded through resolveRecipientEmailsForRegion_
  // below (via opts.hierarchyData) instead of letting each region's own
  // call re-load RM_Hierarchy + Manager_Directory from scratch — those are
  // static for the whole run, so re-loading per region (11 regions x 2
  // sheets) was 22 avoidable Sheets calls. See
  // resolveRecipientBucketsForRms_'s own comment (RmHierarchy.gs).
  const hierarchyData = withRetry_(function () { return loadRmHierarchyAndEmails_(ss); }, 'loadRmHierarchyAndEmails_');
  // buildMovementLogMapsGs_ (MovementTracker.gs) reads Movement_Log — the
  // largest sheet in this project — ONCE and derives both maps from that
  // one read, instead of the two separate buildTodayCallBaselineGs_/
  // lastSnapshotBeforeGs_ calls this used to make (each of which did its
  // own full read). Detailed (keeps each entry's snapshot timestamp)
  // feeds noCommentFollowUpGs_ (FollowupEngine.gs) below.
  const movementMaps = withRetry_(function () { return buildMovementLogMapsGs_(ss, now); }, 'buildMovementLogMapsGs_');
  const baselineMap = movementMaps.baselineMap;
  const lastSnapshotMap = movementMaps.lastSnapshotMap;
  leadsData.lastChangeMap = movementMaps.lastChangeMap || {}; // for the stale-lead block (decision D8): Section 2's checkpoint tables are judged against it too
  lap('read recipients + RM hierarchy + Movement_Log maps');

  // Flat candidate list first, deduped by customer identity below, THEN
  // grouped by region — a customer held by more than one RM at once
  // (sibling copies, including across DIFFERENT regions) would otherwise
  // be counted and emailed as if they were unrelated separate leads, with
  // no indication to either recipient that the other copy exists.
  const candidateLeads = [];
  dataRows.forEach(function (row) {
    // D-1 (audit 2026-11-04): the scope gate is shared with the 17:00 job (emailCandidateBaseGs_, EmailInfra.gs) - Google +
    // Sub-source checked FIRST (group_source="Google" AND source_bucket in {Non-UTM, Search}, the scope the subject line names),
    // then assigned inside the overnight window, one of the configured regions, and open (isOpenLead_ also excludes a lead
    // already at Opportunity+, which needs no follow-up).
    const base = emailCandidateBaseGs_(row, colIndex, win);
    if (!base) return;
    const leadId = base.leadId;

    const flags = computeSlaFlags_(row, colIndex, now, baselineMap);
    const issue = primaryIssueGs_(flags); // kept on the lead for Overnight_Log — not shown in the email itself
    const baselineEntry = lastSnapshotMap[leadId]; // per LEAD, not per customer (email audit F18) - call_attempts is a per-lead counter

    candidateLeads.push({
      // 2026-11-02 (user request): one copy per customer PER RM - each RM holding the customer is listed for their own TL/RH.
      identityKey: base.identityKey,
      stageRank: base.stageRank,
      region: base.main, lead_id: leadId, RM: base.RM, TL: base.TL,
      status: overnightStatusLabelGs_(base.stage),
      followup: overnightFollowupHintGs_(row, colIndex, now, baselineEntry),
      issue: issue,
      staleSince: staleSinceOfRowGs_(row, colIndex, leadsData.lastChangeMap, now),
    });
  });

  // Dedup by customer identity (per RM) — keep whichever copy has progressed FURTHEST in the funnel. Shared with the 17:00
  // job (dedupeEmailCandidatesGs_, EmailInfra.gs). Deliberately narrower than the dashboard's full sibling collation.
  const deduped = dedupeEmailCandidatesGs_(candidateLeads);
  const dupedAwayCount = deduped.dupedAwayCount;
  if (dupedAwayCount) {
    Logger.log(dupedAwayCount + ' duplicate customer row(s) (same client_id held by more than one RM, possibly across different regions) collapsed to a single copy each for this run — kept whichever had progressed furthest.');
  }

  // mainRegion -> openLeads[] (each carries its own .issue); Futwork RMs' leads from EVERY region share one 'Futwork' key
  const byRegion = groupEmailLeadsByRegionGs_(deduped.leads, ['lead_id', 'RM', 'TL', 'region', 'status', 'followup', 'issue', 'staleSince']);
  lap('build candidates + dedupe + group by region', candidateLeads.length + ' candidate(s)');

  const logSheet = ensureOvernightLogSheet_(ss);
  const dateLabel = Utilities.formatDate(now, 'Asia/Kolkata', 'd MMM yyyy');
  const todayKey = istDayKeyGs_(now);
  // Evidence trail (Email Ops EO-1b, EmailLedger.gs): null in TEST MODE, DISABLED when the sheets cannot be opened - either way
  // every ledger call below is a no-op and the emails go out exactly as before.
  const ledger = emailLedgerOpenGs_(ss);
  const ledgerJob = EMAIL_LEDGER_JOB_MORNING_;
  // D5 (2026-10-16): the region guard below reads Overnight_Log, which an UNCONFIRMED send or a run killed mid-send never wrote,
  // so a same-day re-run re-sent those buckets. A normal run also skips every bucket the ledger shows as ATTEMPTING / UNCONFIRMED
  // today, and an ACCEPTED one unless it now carries a lead its sent email did not (a later Section 2 for a recipient whose
  // Section 1 already went out is still sent - the documented "Section 2 proceeds separately" path). Same rule as the 17:00 job
  // (AI-3). Not in a recovery, which picks its own targets; empty when the ledger is off.
  const ledgerSentToday = (emailLedgerLiveGs_(ledger) && !recoverIds) ? emailLedgerSentOrMaybeSentTodayGs_(ss, ledgerJob, todayKey, ledger) : {};

  // Two-checkpoint email lifecycle redesign (Step 6/11) — yesterday's
  // 17:00 AllIssues_Log rows still awaiting Checkpoint 1, grouped by
  // region. Loaded ONCE here, same "don't reload per-region" discipline
  // the hierarchy/movement loads above already follow.
  const allIssuesLogSheet = ensureAllIssuesLogSheet_(ss);
  // 2026-12-11: yesterday's backstop leads whose RM resolves by now go to their real manager's follow-up, not the backstop's.
  // Fail-soft: a problem here must never stop the 10:00 emails. Not in a recovery run (the first run already did it).
  if (!recoverIds) {
    try { rehomeBackstopAllIssuesRowsGs_(ss, now, allIssuesLogSheet, recipients, hierarchyData); } catch (e) { Logger.log('Backstop re-route skipped: ' + e); }
  }
  const yesterdaysAllIssuesByRegion = loadYesterdaysAllIssuesBucketsGs_(ss, now, allIssuesLogSheet); // OE-12: the sheet just ensured, not a second ensure
  // OE-01 (audit 2026-10-13), recovery only: today's ledger rows by id. A recovery bucket whose id changed since the failure
  // (the documented fix "correct the address, then recover" changes `to`, which is part of the id) is matched through these.
  const recoveryLedgerToday = recoverIds ? recoveryLedgerRowsTodayGs_(ss, todayKey) : null;
  const recoveredAs = {}; // recovery only: targeted id -> [ids of the recomputed buckets sent in its place]
  const recoveryUnsentByRegion = {}; // recovery only: region -> buckets never planned today that this run did not send (OE-01 alert)

  // Idempotency guard: a region that already has AT LEAST ONE Overnight_Log
  // row dated today is skipped entirely — no re-resolving, no re-sending,
  // no re-alerting. Protects against a rare Apps Script trigger double-fire
  // (a documented platform risk — see MovementTracker.gs/RmHierarchy.gs's
  // own comments on it) or a human manually re-running this alongside the
  // real trigger. Without this, real recipients get duplicate emails,
  // Overnight_Log gets duplicate rows for the same region/day, and the 1pm
  // follow-up then replies into BOTH threads, doubling everything
  // downstream too. Region-level, not per-bucket: a region that only
  // PARTIALLY sent (e.g. one A1's send failed after retries, which already
  // triggers its own "Morning email failed" alert) needs a deliberate
  // manual decision to re-run, not an automatic silent retry of the whole
  // region.
  const alreadyLoggedRegionsToday = {};
  // Region+recipient keys (checkpoint1PendingKeyGs_) that have a today-dated Overnight_Log row — email audit P7 / F16: the
  // region-level guard above says "this region ran", NOT "this recipient got their email", and the label a Section-2-only
  // bucket shows must not claim the second.
  const loggedRecipientsToday = {};
  const priorLastRow = lastRowRetryGs_(logSheet);
  if (priorLastRow >= 2) {
    logTailFromDayGs_(logSheet, priorLastRow, 6, todayKey, 'read Overnight_Log for idempotency check').rows // P6: today's rows only
      .forEach(function (r) {
        const cell = r[0];
        const key = cell instanceof Date ? istDayKeyGs_(cell) : String(cell);
        if (key === todayKey) {
          const loggedRegion = String(r[1] || '').trim();
          alreadyLoggedRegionsToday[loggedRegion] = true;
          loggedRecipientsToday[checkpoint1PendingKeyGs_(loggedRegion, r[5])] = true;
        }
      });
  }

  lap('ledger open + Overnight_Log/AllIssues_Log/Email_Ledger reads');
  // Collected across every region this run, then reported ONCE at the
  // end — see notifyLeadSendFailuresGs_'s own comment for why this is a
  // single consolidated report rather than several small alerts.
  const failedLeadEntries = [];

  // 2026-10-16 (user request): a person in ALL_ISSUES_CONSOLIDATED_RECIPIENTS_ (AllIssuesEmailer.gs) gets ONE 10:00 email, like
  // their one 17:00 email: Section 1 holds their overnight leads from EVERY region (each under its real region band), Section 2
  // the Checkpoint 1 of their consolidated AllIssues_Log row. Their per-region Section 1 buckets are set aside in pass 1 below and
  // re-keyed to their pseudo-region (consolidatedRegionKeyGs_), the key that row already carries - so the ledger id, Overnight_Log
  // row, "already sent today" guard, recovery and the 13:00 reply all see ONE bucket. To = the person; Cc ONLY
  // allIssuesConsolidatedCcGs_() (via consolidatedAllIssuesRecGs_). Everyone else is unchanged.
  const section1ByRegion = {}; // region (or consolidated key) -> { byEmail: { lowercased 'to' -> { rec, leads } }, skippedReason }
  const consolidatedSection1Parts = {}; // lower-cased bucket label -> [{ region, rec, leads }]
  // Recovery of a consolidated email: its ledger row's region is the pseudo-region, so every real region is resolved again to
  // rebuild its Section 1 (pass 2 still sends only the targeted ids).
  const recoverConsolidated = !!recoverRegions && Object.keys(recoverRegions).some(function (rg) { return String(rg).indexOf(CONSOLIDATED_REGION_KEY_PREFIX_) === 0; });

  // ---- Pass 1: Section 1 buckets, per real region (and Futwork). ----
  Object.keys(byRegion).sort().forEach(function (region) {
    if (recoverRegions && !recoverRegions[region] && !(recoverConsolidated && !isMultiRegionKeyGs_(region))) return;
    const openLeads = byRegion[region] || [];
    if (!openLeads.length) return;

    // ---- Section 1 buckets: EXACTLY the existing resolution logic,
    // only skipped when there are no overnight leads at all, or when
    // this region already has a today-dated Overnight_Log row (the
    // EXISTING region-level idempotency guard, unchanged) — in that
    // second case Section 1 already went out in an earlier, separate
    // run today; Section 2 (if any) still proceeds on its own below,
    // via sendCombinedMorningEmail_'s own empty-state handling. ----
    const section1ByEmail = {}; // lowercased 'to' -> { rec, leads }
    // Distinguishes WHY a union bucket ends up with no Section 1 content
    // — "genuinely no overnight leads" vs "leads existed but already
    // went out in an earlier, separate run today" are different facts a
    // reader shouldn't have to guess between (sendCombinedMorningEmail_'s
    // own empty-state text uses this).
    let section1SkippedReason = null;
    { // (no overnight leads = returned above)
      if (alreadyLoggedRegionsToday[region] && !TEST_MODE_OVERRIDE_EMAIL_ && !recoverIds) {
        section1SkippedReason = 'already_sent';
        Logger.log('Section 1 (Overnight) skipped for ' + region + ' — already has an Overnight_Log row dated today (' + todayKey + '). Section 2 (Checkpoint 1), if any, still proceeds separately below.');
        emailLedgerExcludeGs_(ledger, [{ job: ledgerJob, dayKey: todayKey, region: region, kind: 'region', reason: 'Section 1 (overnight) already sent today - the re-run guard skipped ' + openLeads.length + ' lead(s)' }]);
      } else {
        const rmNames = Array.from(new Set(openLeads.map(function (l) { return l.RM; })));
        // RM -> its own full lead objects this region/run (same shape
        // sendOneOvernightEmail_ gets) — notifyChLevelLeadsGs_ needs the
        // real lead_id/status/followup, not just IDs, to send a full
        // per-lead report for CH-held leads; see
        // resolveRecipientEmailsForRegion_'s own comment on opts.rmToLeads.
        const rmToLeads = {};
        openLeads.forEach(function (l) {
          if (!rmToLeads[l.RM]) rmToLeads[l.RM] = [];
          rmToLeads[l.RM].push(l);
        });
        const resolution = resolveRecipientEmailsForRegion_(ss, region, rmNames, recipients, { fireAlerts: !recoverIds, rmToLeads: rmToLeads, dateLabel: dateLabel, hierarchyData: hierarchyData, ledger: ledger });

        // RMs with no resolvable recipient anywhere AND no
        // Region_Recipients fallback either — their leads got no
        // automated email at all this run. To/Cc are genuinely blank
        // here (there was none to compute).
        const unresolvedExclusions = [];
        (recoverIds ? [] : resolution.trulyUnresolved).forEach(function (u) { // a recovery run does not report the original run's unroutable RMs again
          (rmToLeads[u.rmName] || []).forEach(function (l) {
            failedLeadEntries.push({ lead_id: l.lead_id, RM: u.rmName, to: '', cc: '', reason: u.reason });
            unresolvedExclusions.push({ job: ledgerJob, dayKey: todayKey, region: region, kind: 'lead', leadId: l.lead_id, rm: u.rmName, reason: 'no recipient could be resolved: ' + u.reason });
          });
        });
        emailLedgerExcludeGs_(ledger, unresolvedExclusions);

        resolution.results.forEach(function (rec) {
          const rmSet = new Set(rec.rmNames);
          const bucketLeads = openLeads.filter(function (l) { return rmSet.has(l.RM); });
          // originalTo (set only in TEST MODE) keeps the REAL recipient identity as the key, so buckets stay
          // separate and still union with Section 2's stored (real) recipient — same structure as production.
          // 2026-10-16: a consolidated person's bucket is set aside and joined across regions below (never inside Futwork's email).
          if (!isMultiRegionKeyGs_(region) && isAllIssuesConsolidatedRecipientGs_(rec.bucketLabel)) {
            if (bucketLeads.length) {
              const k = String(rec.bucketLabel).trim().toLowerCase();
              (consolidatedSection1Parts[k] = consolidatedSection1Parts[k] || []).push({ region: region, rec: rec, leads: bucketLeads });
            }
            return;
          }
          section1ByEmail[String(rec.originalTo || rec.to || '').trim().toLowerCase()] = { rec: rec, leads: bucketLeads };
        });
      }
    }
    section1ByRegion[region] = { byEmail: section1ByEmail, skippedReason: section1SkippedReason };
  });

  // ---- Consolidated people: ONE Section 1 bucket each, under their pseudo-region. A real region skipped by the re-run guard
  // above contributes none of its leads (its own Overnight_Log row says it already ran today) - same rule as the 17:00 job. ----
  Object.keys(consolidatedSection1Parts).sort().forEach(function (k) {
    const parts = consolidatedSection1Parts[k];
    const rec = consolidatedAllIssuesRecGs_(parts); // To = the person, Cc = ONLY the configured address (TEST MODE: originalTo/originalCc)
    const regionKey = consolidatedRegionKeyGs_(rec.bucketLabel);
    if (recoverRegions && !recoverRegions[regionKey]) return;
    const leads = dedupeByLeadIdGs_([].concat.apply([], parts.map(function (p) { return p.leads; })));
    if (alreadyLoggedRegionsToday[regionKey] && !TEST_MODE_OVERRIDE_EMAIL_ && !recoverIds) {
      Logger.log('Section 1 (Overnight) skipped for ' + regionKey + ' — already has an Overnight_Log row dated today (' + todayKey + ').');
      emailLedgerExcludeGs_(ledger, [{ job: ledgerJob, dayKey: todayKey, region: regionKey, kind: 'region', reason: 'Section 1 (overnight) already sent today - the re-run guard skipped ' + leads.length + ' lead(s)' }]);
      section1ByRegion[regionKey] = { byEmail: {}, skippedReason: 'already_sent' };
      return;
    }
    const byEmail = {};
    byEmail[String(rec.originalTo || rec.to || '').trim().toLowerCase()] = { rec: rec, leads: leads };
    section1ByRegion[regionKey] = { byEmail: byEmail, skippedReason: null };
  });

  lap('pass 1: resolve recipients per region');
  // Region union (design doc Part 7): today's Overnight regions (incl. consolidated people's pseudo-regions) and yesterday's
  // still-pending AllIssues_Log regions are two independently-derived sets, not guaranteed to match — a region can have
  // Checkpoint 1 content pending with zero overnight leads today, or vice versa. Both need to reach the loop below.
  const allRegionsForThisRun = Object.keys(section1ByRegion).concat(Object.keys(yesterdaysAllIssuesByRegion))
    .filter(function (v, i, a) { return a.indexOf(v) === i; }).sort()
    .filter(function (rg) { return !recoverRegions || recoverRegions[rg]; });

  // ---- Pass 2: one combined send per recipient, per region (or consolidated person). ----
  // 2026-10-21: resolved for EVERY region first and planned in ONE write, then sent (the 17:00 job's 20 Oct INTERNAL kill left
  // the regions after it unplanned, so the recovery could not re-send them). A kill at any point now leaves every unsent email
  // PLANNED, which recoverFailedMorningBucketsNow (and the watchdog, by itself) re-sends.
  const preparedRegions = []; // [{ region, section1ByEmail, section2ByEmail, section1SkippedReason, ledgerMeta, unionToSend }] in send order
  allRegionsForThisRun.forEach(function (region) {
    const s1Plan = section1ByRegion[region] || { byEmail: {}, skippedReason: null };
    const section1ByEmail = s1Plan.byEmail;
    const section1SkippedReason = s1Plan.skippedReason;
    const checkpointRows = yesterdaysAllIssuesByRegion[region] || [];

    // ---- Section 2 buckets: yesterday's AllIssues_Log rows for this
    // region, keyed by their OWN STORED recipient — routing frozen at
    // 17:00, never re-resolved (design doc Part 7's answer to "manager
    // changes between checkpoints"). Merges more than one row for the
    // same recipient (rare — AllIssuesEmailer.gs logs one row per bucket
    // per run, so this only matters if that ever logs twice in one day
    // for the same person). ----
    const section2ByEmail = {}; // lowercased 'to' -> { to, cc, bucketLabel, primaryRole, rowNumbers, snapshotEntries }
    checkpointRows.forEach(function (row) {
      const key = String(row.to || '').trim().toLowerCase();
      if (!key) return; // no recipient to send to — shouldn't happen given AllIssuesEmailer.gs's own logging, defensive only
      if (!section2ByEmail[key]) {
        section2ByEmail[key] = { to: row.to, cc: row.cc, bucketLabel: row.bucketLabel, primaryRole: row.primaryRole, rowNumbers: [], snapshotEntries: [] };
      }
      section2ByEmail[key].rowNumbers.push(row.rowNumber);
      section2ByEmail[key].snapshotEntries = dedupeByLeadIdGs_(section2ByEmail[key].snapshotEntries.concat(row.snapshotEntries));
    });

    // ---- Union by recipient email (not bucket label/primary name —
    // the true recipient identity, design doc Part 7) — one combined
    // send per bucket. ----
    const unionEmails = Object.keys(section1ByEmail).concat(Object.keys(section2ByEmail))
      .filter(function (v, i, a) { return a.indexOf(v) === i; });

    const ledgerMeta = {}; // its ledger id is keyed by recipient
    unionEmails.forEach(function (emailKey) {
      const m1 = section1ByEmail[emailKey] || null;
      const m2 = section2ByEmail[emailKey] || null;
      const mTo = (m1 && m1.rec.to) || (m2 && m2.to) || '';
      const mLabel = (m1 && m1.rec.bucketLabel) || (m2 && m2.bucketLabel) || '';
      const mRole = (m1 && m1.rec.primaryRole) || (m2 && m2.primaryRole) || '';
      const mLeadIds = (m1 ? m1.leads.map(function (l) { return String(l.lead_id); }) : []).concat(m2 ? m2.snapshotEntries.map(function (l) { return String(l.lead_id); }) : [])
        .filter(function (v, i, a) { return a.indexOf(v) === i; });
      // D4 (2026-10-16): the subject the send will use (sendCombinedMorningEmail_ builds it the same way), so EmailSweep.gs can attribute a late bounce.
      const mSubject = combinedMorningSubjectGs_(mLabel, mRole, regionHeaderOptsGs_(region, (m1 ? m1.leads : []).concat(m2 ? m2.snapshotEntries : [])).region, dateLabel);
      ledgerMeta[emailKey] = {
        emailId: emailLedgerIdGs_(ledgerJob, todayKey, region, mRole, mLabel, mTo), job: ledgerJob, dayKey: todayKey, region: region,
        bucketLabel: mLabel, primaryRole: mRole, to: mTo, cc: (m1 && m1.rec.cc) || (m2 && m2.cc) || '', subject: mSubject, leadIds: mLeadIds,
      };
    });
    // Recovery: only the buckets the ledger shows as failed are planned and sent; the rest of the region was handled by the original run.
    const unionToSend = recoverIds ? unionEmails.filter(function (k) { return recoverIds[ledgerMeta[k].emailId]; }) : unionEmails.filter(function (k) {
      // D5: a bucket the ledger shows as sent (or possibly sent) today is not sent again; its row is left exactly as it is.
      const prior = ledgerSentToday[ledgerMeta[k].emailId];
      if (!prior) return true;
      if (prior.status === EMAIL_LEDGER_STATUS_.ACCEPTED && ledgerMeta[k].leadIds.some(function (id) { return prior.leadIds.indexOf(id) === -1; })) return true;
      const priorStatus = prior.status;
      Logger.log('Skipping the 10:00 email for ' + region + ' (' + k + ') - already ' + priorStatus + ' today in Email_Ledger (' + ledgerMeta[k].emailId + '); not re-sending.');
      emailLedgerExcludeGs_(ledger, [{ job: ledgerJob, dayKey: todayKey, region: region, kind: 'region', emailId: ledgerMeta[k].emailId, reason: 'already ' + priorStatus + ' today (Email_Ledger) - the re-run guard skipped this email (' + ledgerMeta[k].leadIds.length + ' lead(s))' }]);
      return false;
    });
    if (recoverIds) unionToSend.forEach(function (k) { recoveredSeen[ledgerMeta[k].emailId] = true; });
    if (recoverIds) {
      // OE-01: a bucket never planned today that stands in for a targeted one (same region/role/label, or overlapping leads)
      // is sent too, under its own new id. Any other never-planned bucket is unsent work this run reports below.
      unionEmails.forEach(function (k) {
        if (unionToSend.indexOf(k) !== -1) return;
        const meta = ledgerMeta[k];
        if (!recoveryLedgerToday || recoveryLedgerToday[meta.emailId]) return; // planned earlier today: the original run handled it
        const standIn = morningRecoveryStandInForGs_(recoverIds, recoveryLedgerToday, meta);
        if (standIn) {
          unionToSend.push(k);
          (recoveredAs[standIn] = recoveredAs[standIn] || []).push(meta.emailId);
        } else {
          (recoveryUnsentByRegion[region] = recoveryUnsentByRegion[region] || []).push(meta);
        }
      });
    }
    preparedRegions.push({ region: region, section1ByEmail: section1ByEmail, section2ByEmail: section2ByEmail, section1SkippedReason: section1SkippedReason, ledgerMeta: ledgerMeta, unionToSend: unionToSend });
  });

  lap('pass 2: prepare buckets (section 2 + ledger meta)', preparedRegions.length + ' region(s)');
  emailLedgerPlanGs_(ledger, [].concat.apply([], preparedRegions.map(function (p) { return p.unionToSend.map(function (k) { return p.ledgerMeta[k]; }); })));
  lap('ledger plan write (emailLedgerPlanGs_)');
  const followupPushLeads = []; // P1 (2026-12-11): every issue lead an email below carried, written to Lead_Followups after the loop
  preparedRegions.forEach(function (p) {
    const region = p.region, section1ByEmail = p.section1ByEmail, section2ByEmail = p.section2ByEmail;
    const section1SkippedReason = p.section1SkippedReason, ledgerMeta = p.ledgerMeta;
    p.unionToSend.forEach(function (emailKey) {
      const s1 = section1ByEmail[emailKey] || null;
      const s2 = section2ByEmail[emailKey] || null;
      // One bucket throwing (a bad read/write, an oversize cell) must not stop every OTHER bucket — it is reported
      // like any failed send instead (the consolidated "leads not sent" alert below).
      let failure;
      // The region ran earlier today, but did THIS recipient get an Overnight email? If no row names them, the "Already sent
      // separately earlier today" label would be false for them (their own send failed or went to someone else).
      const bucketSkippedReason = (section1SkippedReason === 'already_sent' && !loggedRecipientsToday[checkpoint1PendingKeyGs_(region, emailKey)])
        ? 'already_sent_not_to_you' : section1SkippedReason;
      try {
        failure = sendCombinedMorningEmail_(ss, logSheet, allIssuesLogSheet, region, s1, s2, dateLabel, todayKey, now, win, baselineMap, bucketSkippedReason, leadsData, { ledger: ledger, emailId: ledgerMeta[emailKey].emailId });
      } catch (bucketErr) {
        Logger.log('Combined morning email threw for ' + region + ' (' + emailKey + '): ' + bucketErr);
        emailLedgerFailIfOpenGs_(ledger, ledgerMeta[emailKey].emailId, 'Unexpected error: ' + bucketErr);
        failure = { reason: 'Unexpected error: ' + bucketErr, section1Leads: s1 ? s1.leads : [], section2: s2 };
      }
      if (!failure) {
        if (s1 && s1.leads) s1.leads.forEach(function (l) { if (l.issue) followupPushLeads.push(l); }); // P1: the leads the 13:00 reply follows up
        return;
      }
      const failedTo = (s1 && s1.rec.to) || (s2 && s2.to) || '';
      const failedCc = (s1 && s1.rec.cc) || (s2 && s2.cc) || '';
      failure.section1Leads.forEach(function (l) {
        failedLeadEntries.push({ lead_id: l.lead_id, RM: l.RM, to: failedTo, cc: failedCc, reason: failure.reason });
      });
      if (failure.section2) {
        // OE-10 (audit 2026-10-13): only the still-unresolved Checkpoint 1 leads (section2Leads). An unexpected throw has no
        // checkpoint result, so the whole snapshot is reported — unknown, so not claimed resolved.
        (failure.section2Leads || failure.section2.snapshotEntries).forEach(function (l) {
          failedLeadEntries.push({ lead_id: l.lead_id, RM: l.RM, to: failedTo, cc: failedCc, reason: failure.reason + ' (Checkpoint 1 follow-up)' });
        });
      }
    });
  });

  lap('send loop (sendCombinedMorningEmail_ per bucket, incl. its ledger + log writes)', preparedRegions.reduce(function (n, p) { return n + p.unionToSend.length; }, 0) + ' bucket(s), ' + failedLeadEntries.length + ' lead(s) failed');
  if (recoverIds) {
    // A targeted bucket that this run did not produce: re-sent under a new id (OE-01: its recipient or routing changed), or - when
    // its region still has leads no email carried today - left as it is and ops are alerted; only when nothing is left unsent is it
    // closed as SKIPPED (its leads were resolved meanwhile). Never left failed without a reason, never closed while leads remain.
    closeUnmatchedRecoveryTargetsGs_(ledger, recoverIds, recoveredSeen, recoveredAs, recoveryLedgerToday, recoveryUnsentByRegion, '10:00',
      'recovery: no bucket with this id was produced - the flagged leads were resolved since the failure, so nothing was re-sent');
  }
  notifyLeadSendFailuresGs_(failedLeadEntries);
  lap('recovery close-out + failure alert');
  // P1 (2026-12-11, user decision): the leads the 13:00 reply will follow up go on Lead_Followups NOW, so the team has until 13:00 to type a suggestion
  // (before, they were put there at 13:00 and waited for for about 100 s). Upsert - a suggestion already typed for a lead stays. Not in TEST MODE; never
  // throws into the run (the emails already went out).
  pushMorningLeadsToFollowupsGs_(ss, followupPushLeads, dataRows, colIndex);
  lap('push the morning leads to Lead_Followups', followupPushLeads.length + ' lead(s)');
  // 2026-11-25 (user request, Akash A Ugale only): his team's overnight other-source leads - its own email (AllIssuesEmailer.gs).
  if (!recoverIds) sendTeamOtherSourcesReportsGs_('overnight', { dataRows: dataRows, colIndex: colIndex, now: now, win: win, hierarchyData: hierarchyData, baselineMap: baselineMap, lastSnapshotMap: lastSnapshotMap, ledger: ledger });
  lap('team other-sources report');
  // 2026-11-26 (user request): the per-project 10:00 reports (AllIssuesEmailer.gs).
  if (!recoverIds) sendProjectReportsGs_('overnight', { dataRows: dataRows, colIndex: colIndex, now: now, win: win, hierarchyData: hierarchyData, baselineMap: baselineMap, lastSnapshotMap: lastSnapshotMap, ledger: ledger });
  lap('per-project reports');
  emailLedgerFinishGs_(ledger, recoverIds ? 'the 10:00 recovery run' : 'the 10:00 morning run');
  lap('ledger finish (emailLedgerFinishGs_)');
  lap.total('before the CH-level flush');
}

const LEAD_FOLLOWUPS_SHEET_ = 'Lead_Followups';

// P1 (2026-12-11): writes the 10:00 email's issue leads to Lead_Followups (see the call in sendOvernightMorningEmailsBody_). `leads` are the email's
// lead objects ({ lead_id, region, RM, issue: { label } }); the comments come from the lead's own row (the same text the 13:00 push writes). Returns how
// many leads were written; 0 in TEST MODE, when there are none, when the tab does not exist, or when the write failed (logged).
function pushMorningLeadsToFollowupsGs_(ss, leads, dataRows, colIndex) {
  if (TEST_MODE_OVERRIDE_EMAIL_ || !leads || !leads.length) return 0;
  try {
    const rowByLeadRm = {};
    (dataRows || []).forEach(function (row) {
      const key = String(getVal_(row, colIndex, 'lead_id') || '').trim() + '|' + String(getVal_(row, colIndex, 'RM') || '').trim().toLowerCase();
      if (!rowByLeadRm[key]) rowByLeadRm[key] = row;
    });
    const entries = leads.map(function (l) {
      const row = rowByLeadRm[String(l.lead_id).trim() + '|' + String(l.RM || '').trim().toLowerCase()];
      return { lead_id: String(l.lead_id), region: l.region, RM: l.RM, issue: canonicalIssueLabelGs_(l.issue.label), comments: row ? combinedCommentsTextGs_(row, colIndex) : '(no comments logged)' };
    });
    return pushUnresolvedToLeadFollowups_(ss, entries) ? entries.length : 0;
  } catch (e) {
    Logger.log('Lead_Followups: the 10:00 leads could not be written (the 13:00 job adds any that are missing): ' + e);
    return 0;
  }
}

// P1 (2026-12-11, user request): the ops email after the 13:00 replies - every lead a reply followed up that had NO typed suggestion in Lead_Followups,
// so it went out with the automatic one. { subject, lines }, or null when every lead had one. buckets = the 13:00 buckets that were sent
// ({ region, to, unresolvedRows: [{ lead_id, RM, issue }] }); suggestions = { lead_id: { suggestion } }. Pure.
function followupSuggestionsPendingLinesGs_(buckets, suggestions) {
  const byRegion = {};
  const seen = {};
  let n = 0;
  (buckets || []).forEach(function (b) {
    (b.unresolvedRows || []).forEach(function (u) {
      const id = String(u.lead_id);
      if ((suggestions || {})[id] || seen[id]) return;
      seen[id] = true;
      n++;
      const region = String(u.region || b.region || '').trim() || '(no region)';
      (byRegion[region] = byRegion[region] || []).push('  ' + id + ' - ' + (u.RM || '(no RM)') + ' - ' + (u.issue || ''));
    });
  });
  if (!n) return null;
  const lines = [n + ' lead(s) in today\'s 13:00 follow-up emails had no typed suggestion in Lead_Followups (column F), so they went out with the automatic one.', ''];
  Object.keys(byRegion).sort().forEach(function (region) {
    lines.push(region + ' (' + byRegion[region].length + ')');
    lines.push.apply(lines, byRegion[region].sort());
    lines.push('');
  });
  lines.push('The 10:00 email puts its leads on Lead_Followups right after it is sent; a suggestion typed in column F before 13:00 goes into the 13:00 reply.');
  return { subject: '13:00 follow-up: ' + n + ' lead(s) went out without a typed suggestion', lines: lines };
}
const FOLLOWUP_WAIT_POLL_MS_ = 20000;
const FOLLOWUP_WAIT_MAX_ATTEMPTS_ = 6; // ~2 minutes total, see waitForFollowupSuggestions_

// Upserts by lead_id into the SAME tab/columns the dashboard's own Generate
// flow uses (js/sheets-writeback.js's pushLeadsToFollowups): A lead_id, B
// region, C RM, D issue, E collated_comments, G updated_at, H own_comments
// — E and H are identical here since there's no sibling-family expansion
// server-side (see combinedCommentsTextGs_, FollowupEngine.gs).
// Deliberately does NOT create the tab if it's missing (the dashboard owns
// creating it — its absence means this feature just hasn't been set up
// yet, not an error) and does NOT clear existing rows first: clearing is
// safe for the dashboard's own Generate cycle because it holds an
// in-memory exclusivity lock (_generateCycleOwner) for the whole
// clear-through-send window, but Apps Script runs as a completely
// separate process with no way to see or respect that lock — clearing
// here could wipe out rows a human is actively reviewing on the
// dashboard at the same moment. An upsert-only write can never destroy
// anything that was already there. Returns false (nothing written) when
// the tab doesn't exist — the caller treats that exactly like "waited
// and nothing came back": send without it.
// opts.onlyMissing (P1, 2026-12-11): add rows only for leads not already on the sheet - a row the 10:00 job wrote is left exactly as it is (its
// updated_at too), so what the team typed against it since 10:00 is read back as it is.
function pushUnresolvedToLeadFollowups_(ss, entries, opts) {
  if (!entries.length) return false;
  const onlyMissing = !!(opts && opts.onlyMissing);
  const sheet = ss.getSheetByName(LEAD_FOLLOWUPS_SHEET_);
  if (!sheet) return false;

  return withRetry_(function () {
    const lastRow = sheet.getLastRow();
    const rowIndexByLeadId = {}; // lead_id -> 0-based offset into existingValues
    const dataRowCount = lastRow >= 2 ? lastRow - 1 : 0;
    // Read the whole existing range ONCE (columns A-H) — perf pass
    // (2026-08-28): the old version wrote each entry with up to 3
    // separate setValues() calls (or one appendRow()), so a run with N
    // unresolved leads cost up to ~3N Sheets round-trips. Reading once,
    // patching the matched rows in memory, and writing back in at most 2
    // batched calls (existing-row updates + new-row appends) does the
    // same upsert in O(1) Sheets calls instead of O(N).
    const existingValues = dataRowCount > 0 ? sheet.getRange(2, 1, dataRowCount, 8).getValues() : [];
    existingValues.forEach(function (r, i) {
      const id = String((r && r[0]) || '').trim();
      if (id) rowIndexByLeadId[id] = i;
    });

    const updatedAt = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss');
    const newRows = [];
    // lead_id -> index into newRows. Changed 2026-10-05 (email audit P7 / F17): the same lead_id twice in `entries` (a lead in
    // two Overnight_Log rows, e.g. a duplicate morning row) used to append TWO rows, because rowIndexByLeadId only knows rows
    // that were already on the sheet. A repeat now updates the row this call is about to append (the later entry wins).
    const newRowIndexByLeadId = {};
    let existingChanged = false;
    entries.forEach(function (e) {
      const idx = rowIndexByLeadId[e.lead_id];
      if (idx === undefined && newRowIndexByLeadId[e.lead_id] !== undefined) {
        newRows[newRowIndexByLeadId[e.lead_id]] = [e.lead_id, e.region, e.RM, e.issue, e.comments, '', updatedAt, e.comments];
        return;
      }
      if (idx !== undefined && onlyMissing) return;
      if (idx !== undefined) {
        // Column F (index 5, "suggested_followup") is deliberately
        // preserved untouched — same as the original's column-skipping
        // writes — that column is filled by a human or the dashboard's
        // own Generate flow, never by this automated push.
        existingValues[idx] = [e.lead_id, e.region, e.RM, e.issue, e.comments, existingValues[idx][5], updatedAt, e.comments];
        existingChanged = true;
      } else {
        newRowIndexByLeadId[e.lead_id] = newRows.length;
        newRows.push([e.lead_id, e.region, e.RM, e.issue, e.comments, '', updatedAt, e.comments]);
      }
    });

    // OE-06 (audit 2026-10-13): column F is never written back. Writing the whole A-H block put back the F value read above, so a
    // suggestion typed into F between that read and this write was overwritten. Two calls (A-E, G-H) skip it entirely.
    if (existingChanged) {
      sheet.getRange(2, 1, existingValues.length, 5).setValues(existingValues.map(function (r) { return r.slice(0, 5); }));
      sheet.getRange(2, 7, existingValues.length, 2).setValues(existingValues.map(function (r) { return r.slice(6, 8); }));
    }
    if (newRows.length) sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, 8).setValues(newRows);
    return true;
  }, 'pushUnresolvedToLeadFollowups_');
}

// Bounded version of the dashboard's own waitForAllFollowups
// (js/sheets-writeback.js) — that one polls with NO timeout because a
// human is sitting there and clicks Cancel when they give up. This runs
// from an unattended trigger with nobody to click anything, and Apps
// Script itself has a hard execution-time ceiling, so it polls a FEW times
// (~2 minutes total) and then proceeds with whatever's there, possibly
// partial, possibly empty — same "send without it" outcome either way.
//
// Returns { lead_id: { suggestion, updatedAt } }, not a bare suggestion
// string — LEADFOLLOWUPS-003 (2026-09-09): a suggestion this reads back
// can be a human-typed value pushUnresolvedToLeadFollowups_ never clears
// (unlike the dashboard's own clear-then-push cycle — see that
// function's own header), so it can be arbitrarily old and get quoted
// into today's 1pm email with zero freshness signal. updatedAt (column
// G) lets the caller show its actual age. See buildFollowupSuggestionLineGs_
// below for where that gets turned into the visible "(typed Xh ago)" text.
// maxAttempts (P1, 2026-12-11): how many reads; the 13:00 job now reads ONCE (the leads are on the sheet since 10:00), so it never sleeps.
function waitForFollowupSuggestions_(ss, leadIds, maxAttempts) {
  const sheet = ss.getSheetByName(LEAD_FOLLOWUPS_SHEET_);
  if (!sheet) return {};
  const attempts = maxAttempts || FOLLOWUP_WAIT_MAX_ATTEMPTS_;
  let lookup = {};
  for (let attempt = 1; attempt <= attempts; attempt++) {
    lookup = withRetry_(function () {
      const lastRow = sheet.getLastRow();
      const out = {};
      if (lastRow < 2) return out;
      sheet.getRange(2, 1, lastRow - 1, 7).getValues().forEach(function (r) {
        const id = String((r && r[0]) || '').trim();
        const suggestion = String((r && r[5]) || '').trim();
        if (id && suggestion) out[id] = { suggestion: suggestion, updatedAt: (r && r[6] instanceof Date) ? r[6] : null };
      });
      return out;
    }, 'read Lead_Followups suggestions (attempt ' + attempt + ')');
    const missing = leadIds.filter(function (id) { return !lookup[id]; });
    Logger.log('[timing] Lead_Followups read: attempt ' + attempt + ' of ' + attempts + ', ' + missing.length + ' of ' + leadIds.length + ' lead(s) still without a typed suggestion');
    if (!missing.length) return lookup;
    if (attempt < attempts) Utilities.sleep(FOLLOWUP_WAIT_POLL_MS_);
  }
  return lookup; // time's up — whatever's filled in, possibly partial, possibly empty
}

// Pure — LEADFOLLOWUPS-003 (2026-09-09). Turns a Lead_Followups
// updated_at Date into the short " (typed Xh ago)" suffix the 1pm email
// appends to a human-typed suggestion (see sendOvernightFollowupEmails_'s
// own use of this, below). Blank string for anything not worth trusting
// as a real age — no Date at all (the row's own G cell couldn't be read,
// see waitForFollowupSuggestions_), or a negative gap (clock skew/bad
// data) — so a broken input never renders a nonsensical caption; it just
// renders no caption, same as the algorithmic-fallback suggestion path
// already does today.
function formatFollowupAgeGs_(updatedAt, now) {
  if (!(updatedAt instanceof Date)) return '';
  const ageHours = (now.getTime() - updatedAt.getTime()) / 36e5;
  if (ageHours < 0) return '';
  if (ageHours < 1) return ' (typed <1h ago)';
  if (ageHours < 48) return ' (typed ' + Math.round(ageHours) + 'h ago)';
  return ' (typed ' + Math.round(ageHours / 24) + 'd ago)';
}

/**
 * Sends a message that lands inside an EXISTING Gmail thread while still
 * controlling exactly who it goes to — something neither of Apps Script's
 * two built-in options can do at once. GmailThread.reply()/replyAll()
 * thread correctly but hard-code the recipient to "the sender of the last
 * message on this thread" (the real wrong-recipient bug described in
 * sendOvernightFollowupEmails' own comment below). A plain
 * GmailApp.createDraft(to, subject, body).send() controls the recipient
 * but sets no RFC822 threading headers, so Gmail only threads it by a
 * subject-text heuristic that does not reliably fire for messages sent
 * this way — confirmed live: a "Re: ..." follow-up landed as its own
 * separate conversation instead of inside the 10am thread.
 *
 * This uses the Advanced Gmail Service (Apps Script editor -> Services
 * (+) -> "Gmail API" — MUST be enabled once for this project, or every
 * call here throws "Gmail is not defined") to send a raw MIME message
 * carrying In-Reply-To/References headers copied from the thread's own
 * last message, PLUS an explicit threadId — the combination Gmail
 * documents as the reliable way to land an arbitrary-recipient message
 * inside a specific existing thread. Throws on any failure (Advanced
 * Service not enabled, thread lookup failure, send failure); the caller
 * decides whether to fall back.
 *
 * The Threads.get read is retried with withRetry_ (a safe, idempotent
 * lookup); the final Messages.send uses the narrower withSendRetry_ —
 * only retries a definitive "operation not allowed" rejection, never an
 * ambiguous timeout that might mean the send already went through. See
 * withSendRetry_'s own comment for the real production case this covers.
 */
// OE-13 (audit 2026-10-13): a raw MIME Subject header must be ASCII. A non-ASCII subject (an em dash, a non-Latin name) is sent
// as one RFC 2047 encoded word — the same approach as sendOpsAlertViaGmailApiGs_ (EmailInfra.gs), copied rather than shared so
// that file stays untouched. Line breaks are collapsed first (prepareOutgoingEmailGs_ already does; this is belt and braces).
function mimeSubjectHeaderValueGs_(subject) {
  const clean = String(subject == null ? '' : subject).replace(/[\r\n]+/g, ' ');
  return /^[\x20-\x7e]*$/.test(clean) ? clean : '=?UTF-8?B?' + Utilities.base64Encode(Utilities.newBlob(clean).getBytes()) + '?=';
}

function sendThreadedGmailReply_(threadId, to, cc, subject, plainBody, htmlBody) {
  // Email Ops EO-13 (decision D9, EmailReroute.gs): the follow-up of a bucket whose address bounced goes to the person next in the hierarchy. The stored recipients (Overnight_Log,
  // AllIssues_Log) stay the original ones; the swap happens here, before the gate, on the payload that is really sent.
  if (typeof emailRerouteApplyGs_ === 'function') {
    const routed = emailRerouteApplyGs_({ to: to, cc: cc, subject: subject, plainBody: plainBody, htmlBody: htmlBody });
    to = routed.to; cc = routed.cc; plainBody = routed.plainBody; htmlBody = routed.htmlBody;
  }
  // Same send-safety gate as every other report email (EmailInfra.gs). This path builds a RAW MIME message by hand, so it
  // is also where an address or subject carrying a line break would become a header-injection / corrupt-header bug —
  // prepareOutgoingEmailGs_ rejects such an address and collapses a line break in the subject before anything is built.
  const prepared = prepareOutgoingEmailGs_({ to: to, cc: cc, subject: subject, plainBody: plainBody, htmlBody: htmlBody });
  if (prepared.problems.length) throw sendBlockedErrorGs_('threaded reply (' + threadId + ')', prepared.problems);
  to = prepared.msg.to; cc = prepared.msg.cc; subject = prepared.msg.subject;
  emailSendBudgetTakeGs_('threaded reply (' + threadId + ')'); // S-3 (audit 2026-11-04): per-run cap + daily quota (EmailInfra.gs)

  const thread = withRetry_(function () {
    return Gmail.Users.Threads.get('me', threadId, { format: 'metadata', metadataHeaders: ['Message-ID'] });
  }, 'read thread for threaded reply (' + threadId + ')');
  const messages = (thread && thread.messages) || [];
  if (!messages.length) throw new Error('Thread ' + threadId + ' has no messages to reply into.');
  const lastMessage = messages[messages.length - 1];
  const headers = (lastMessage.payload && lastMessage.payload.headers) || [];
  const messageIdHeader = headers.filter(function (h) { return String(h.name || '').toLowerCase() === 'message-id'; })[0];
  const originalMessageId = messageIdHeader ? messageIdHeader.value : null;

  const boundary = 'homesfy_' + Utilities.getUuid().replace(/-/g, '');
  // 2026-11-25 (user report): without a From header Gmail shows the account owner's own name on the 13:00 reply, while the 10:00
  // email (GmailApp, options.name) shows "Homesfy Lead Ops". Same sender name here; the address is the script account itself.
  const ownAddress = emailSweepOwnAddressGs_();
  const headerLines = [
    ownAddress ? 'From: "' + EMAIL_SENDER_NAME_GS_ + '" <' + ownAddress + '>' : null,
    'To: ' + to,
    cc ? 'Cc: ' + cc : null,
    'Subject: ' + mimeSubjectHeaderValueGs_(subject), // OE-13: RFC 2047 when non-ASCII
    'MIME-Version: 1.0',
    originalMessageId ? 'In-Reply-To: ' + originalMessageId : null,
    originalMessageId ? 'References: ' + originalMessageId : null,
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
  ].filter(function (l) { return l !== null; });

  const mime = headerLines.join('\r\n') + '\r\n\r\n' +
    '--' + boundary + '\r\n' +
    'Content-Type: text/plain; charset="UTF-8"\r\n\r\n' +
    plainBody + '\r\n\r\n' +
    '--' + boundary + '\r\n' +
    'Content-Type: text/html; charset="UTF-8"\r\n\r\n' +
    htmlBody + '\r\n\r\n' +
    '--' + boundary + '--';

  const raw = Utilities.base64EncodeWebSafe(Utilities.newBlob(mime).getBytes());
  try {
    return withSendRetry_(function () {
      return Gmail.Users.Messages.send({ raw: raw, threadId: threadId }, 'me');
    }, 'send threaded follow-up reply (' + threadId + ')');
  } catch (sendErr) {
    // The send call itself failed. Tag an AMBIGUOUS failure (timeout / server error — the message may have gone out) so the
    // caller does NOT follow it with a second, fallback send; see isAmbiguousSendErrorGs_ (email audit P6 / F7).
    if (sendErr && typeof sendErr === 'object' && isAmbiguousSendErrorGs_(sendErr)) sendErr.sendOutcomeUnknown = true;
    throw sendErr;
  }
}

/**
 * 1pm run: for every region logged earlier TODAY, re-checks each of that
 * morning's issue leads against the CURRENT sheet — still flagged for the
 * SAME issue it had at 10am counts as unresolved (shown in red); anything
 * else (issue cleared, lead closed, lead reached Opportunity+, or the lead
 * can no longer be found at all) is dropped from this follow-up entirely.
 *
 * Sends to the SAME to/cc the 10am email resolved (stored in Overnight_Log
 * at send time), threaded into that SAME thread_id via
 * sendThreadedGmailReply_ (see its own comment above) rather than
 * GmailThread.reply()/replyAll() — real production bug: reply()/replyAll()
 * target "the sender of the last message on this thread," and since every
 * message in this thread was sent BY the script's own account (nobody has
 * replied inbound yet), that "sender" is the SCRIPT ACCOUNT ITSELF, not
 * the real A1 — every follow-up was silently landing back in the script
 * owner's own inbox instead of the real hierarchy. Neither reply() nor
 * replyAll()'s options support overriding "to" (confirmed against
 * Google's own Apps Script reference), so there's no way to fix this by
 * tweaking the reply call. If the Advanced Gmail Service isn't enabled
 * (Services (+) -> "Gmail API" in the Apps Script editor), the threaded
 * send throws and this falls back to a plain new "Re: " message to the
 * stored recipients — correct recipients, just not guaranteed to thread.
 * A row logged before the recipient-storing fix (no stored to/cc/subject)
 * is skipped rather than silently reproducing the old wrong-recipient bug
 * — see the skip check below.
 *
 * Before sending, every still-unresolved lead (across every region) is
 * pushed to Lead_Followups and given a short, bounded wait for a human-
 * typed suggested follow-up in column F — see pushUnresolvedToLeadFollowups_
 * and waitForFollowupSuggestions_ above. Two regions are never worth
 * blocking each other over, so this happens ONCE for every region's
 * unresolved leads together, not once per region.
 */
/**
 * Trigger entry point (installed by setupOvernightEmailer). Same
 * crash-alerts-ops-then-rethrows wrapper as sendOvernightMorningEmails
 * above and sendAllIssuesEmails (AllIssuesEmailer.gs) — see that one's
 * own comment for why this matters.
 */
// ============================================================
// Two-checkpoint email lifecycle redesign (Step 7/11) -- see
// docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md for the
// full design. Everything below builds the 13:00 COMBINED email:
// Section 1 = Overnight Follow-up (sendOvernightFollowupEmails_'s own
// existing Pass 1/Pass 2 classification, unchanged logic), Section 2 =
// Checkpoint 2 (this morning's Checkpoint 1 AllIssues_Log rows compared
// to right now, via computeAllIssuesCheckpointGs_ /
// filterAllIssuesCheckpoint2ForEmailGs_ -- SlaEngine.gs). Unlike Step 6,
// Section 2's bucket set here is ALWAYS a SUBSET of Section 1's own
// `perRegion` set: whenever sendCombinedMorningEmail_ (Step 6) sets
// checkpoint1_json/checkpoint1_sent_at on an AllIssues_Log row, it ALSO
// writes an Overnight_Log row for that SAME recipient in that SAME call
// (see that function's own comment on why its write condition changed to
// `if (!sendFailureReason)`) -- so no separate "union of two
// independently-derived bucket sets" is needed the way Step 6 needed one;
// this just augments the EXISTING perRegion iteration with a lookup.
// NOT always a subset in practice (audit OE-02, 2026-10-13): a 10:00 bucket
// SKIPPED because everything was resolved still records Checkpoint 1 but
// writes no Overnight_Log row (and a failed Overnight_Log append, OE-03,
// does the same), so a lead that reopens by 13:00 has no thread to reply
// into. alertUnconsumedCheckpoint2Gs_ reports those to ops after Pass 2.
// ============================================================

// Section 1 opts extraction -- same pattern as buildOvernightSectionOptsGs_
// (Step 6), pulled out of sendOvernightFollowupEmails_'s own inline object
// so it can be reused unchanged whether or not Section 2 rides alongside it.
function buildOvernightFollowupSectionOptsGs_(region, unresolvedRows) {
  const makeSection_ = function (rows) {
    return {
      heading: 'Still Unresolved', accent: { fg: '#dc2626', headerBg: '#fee2e2', bg: '#fef2f2' },
      columns: ['Lead ID', 'RM', 'Issue', 'Suggested Follow-up'],
      rows: rows.map(function (row) { return [row.lead_id, row.RM || 'Unassigned', row.detail, row.suggestion || '—']; }),
    };
  };
  const opts = Object.assign({
    title: '1pm Follow-up',
    subtitle: "Re-checking this morning's flagged leads",
    kpis: [
      { value: unresolvedRows.length, label: 'Still Unresolved', bg: '#fee2e2', fg: '#dc2626' },
    ],
    sections: isMultiRegionKeyGs_(region)
      ? sectionsByRegionGs_(unresolvedRows, function (r, regionRows) { return [makeSection_(regionRows)]; })
      : [makeSection_(unresolvedRows)],
    footerNote: 'A lead counts as still unresolved only if it’s flagged for the SAME issue it had at 10am — anything else (issue cleared, lead closed, lead reached Opportunity+, or no longer found) is dropped from this follow-up rather than shown here.',
  }, regionHeaderOptsGs_(region, unresolvedRows));
  applyStaleSplitGs_(opts, staleSinceMapGs_(unresolvedRows)); // stale leads (no update for more than 24 h) are held at the bottom, and the headline count says so
  return opts;
}

// Section 1 placeholder for a bucket that has Checkpoint 2 content but
// nothing still unresolved from this morning's flags -- same shape
// renderOvernightReportEmailHTML_ always expects.
function buildOvernightFollowupSectionEmptyStateOptsGs_(region, reasonText) {
  return { title: '1pm Follow-up', region: region, subtitle: reasonText, kpis: [], action: '', sections: [], footerNote: '' };
}

// The lookup key shared by loadTodaysCheckpoint1PendingGs_ (writer) and sendOvernightFollowupEmails_ (reader) — one place,
// so the two can never build it differently. Region + recipient, both trimmed and lower-cased.
function checkpoint1PendingKeyGs_(region, to) {
  return String(region || '').trim().toLowerCase() + '|' + String(to || '').trim().toLowerCase();
}

// Reads AllIssues_Log for TODAY's (IST) rows that already have a
// Checkpoint 1 (checkpoint1_sent_at dated today -- i.e. this morning's
// 10am run) but no Checkpoint 2 yet (checkpoint2_sent_at blank -- the
// idempotency guard for THIS function, same role checkpoint1_sent_at
// plays for loadYesterdaysAllIssuesBucketsGs_). Keyed by REGION + recipient
// email (checkpoint1PendingKeyGs_) -- changed 2026-10-05 (email audit P3/F1):
// it used to be keyed by email alone, so a recipient covering several
// regions got every region's Checkpoint 2 in each region's reply. The caller
// looks these up per-bucket against `perRegion`'s own region + `to` (see
// this block's own header comment). Returns
// { key -> {rowNumbers, to, cc, bucketLabel, primaryRole,
// snapshotEntries (original 17:00), checkpoint1Entries (this morning's
// Checkpoint 1 result -- the PRIOR checkpoint computeAllIssuesCheckpointGs_
// needs as its own input, design doc Part 4: the function accepts its own
// output shape)} }.
// `allIssuesLogSheet` (optional, OE-12 audit 2026-10-13): the sheet the caller already has — see loadYesterdaysAllIssuesBucketsGs_.
function loadTodaysCheckpoint1PendingGs_(ss, now, allIssuesLogSheet) {
  const todayKey = istDayKeyGs_(now);
  const logSheet = allIssuesLogSheet || ensureAllIssuesLogSheet_(ss);
  const lastRow = lastRowRetryGs_(logSheet);
  const byEmail = {};
  if (lastRow < 2) return byEmail;

  // P6 (2026-12-11): Checkpoint 1 is stamped this morning only on rows dated yesterday (the 17:00 cycle it follows up), so the rows from the day before
  // yesterday on are enough - one day of margin.
  const tail = logTailFromDayGs_(logSheet, lastRow, 14, istDayKeyGs_(new Date(now.getTime() - 2 * 24 * 3600 * 1000)), 'read AllIssues_Log for Checkpoint 2');
  const rows = tail.rows;
  rows.forEach(function (r, i) {
    const checkpoint1SentAtCell = r[11]; // checkpoint1_sent_at, col L, 0-indexed 11
    if (!checkpoint1SentAtCell) return; // Checkpoint 1 not done yet -- nothing for Checkpoint 2 to build on
    const checkpoint1Key = checkpoint1SentAtCell instanceof Date ? istDayKeyGs_(checkpoint1SentAtCell) : String(checkpoint1SentAtCell || '').slice(0, 10);
    if (checkpoint1Key !== todayKey) return; // Checkpoint 1 happened on a different day -- not this morning's run
    if (r[13]) return; // checkpoint2_sent_at, col N, 0-indexed 13 -- already set, skip
    const snapshotRaw = r[9]; // issue_snapshot_json, col J
    const checkpoint1Raw = r[10]; // checkpoint1_json, col K
    if (!snapshotRaw || !checkpoint1Raw) return;
    let snapshotEntries, checkpoint1Entries;
    try {
      snapshotEntries = JSON.parse(snapshotRaw);
      checkpoint1Entries = JSON.parse(checkpoint1Raw);
    } catch (e) {
      Logger.log('loadTodaysCheckpoint1PendingGs_: could not parse JSON on AllIssues_Log row ' + (i + tail.firstRowNo) + ' -- skipping this row: ' + e);
      return;
    }
    if (!checkpoint1Entries || !checkpoint1Entries.length) return;
    if (String(r[2] || '') === FUTWORK_REGION_KEY_ && String(r[1] || '') !== FUTWORK_REGION_KEY_) {
      snapshotEntries.forEach(function (e) { if (!e.region) e.region = String(r[1] || '').trim(); }); // legacy per-region Futwork row
    }
    const to = String(r[4] || '').trim();
    if (!to) return;
    // Confirmed in production, 1 Oct 2026: one CH-level recipient received three 13:00 replies (Thane/SoBo/Central), each ~36 KB
    // and within a few bytes of the others; the Central thread's Checkpoint 1 had listed 7 leads at 10:05 and its 13:04
    // reply listed 68. A recipient who covers several regions has one AllIssues_Log row — and one Overnight_Log thread —
    // PER region; each region's reply must carry only that region's own Checkpoint 2. Legacy per-region Futwork rows
    // (bucket_label 'Futwork') join the one Futwork group, exactly as loadYesterdaysAllIssuesBucketsGs_ does for Checkpoint 1.
    const rowRegionKey = String(r[2] || '') === FUTWORK_REGION_KEY_ ? FUTWORK_REGION_KEY_ : String(r[1] || '').trim();
    const key = checkpoint1PendingKeyGs_(rowRegionKey, to);
    if (!byEmail[key]) {
      byEmail[key] = { to: to, cc: String(r[5] || ''), bucketLabel: String(r[2] || ''), primaryRole: String(r[3] || ''), rowNumbers: [], snapshotEntries: [], checkpoint1Entries: [] };
    }
    byEmail[key].rowNumbers.push(i + tail.firstRowNo);
    // Deduped by lead_id: every row sharing a recipient already holds the FULL merged Checkpoint 1 list, so a plain
    // concat repeated each lead once per row (and pushed one cell past Sheets' 50,000-character limit on 2026-09-25).
    byEmail[key].snapshotEntries = dedupeByLeadIdGs_(byEmail[key].snapshotEntries.concat(snapshotEntries));
    byEmail[key].checkpoint1Entries = dedupeByLeadIdGs_(byEmail[key].checkpoint1Entries.concat(checkpoint1Entries));
  });
  return byEmail;
}

// Sends ONE combined 13:00 email for a bucket (by recipient email -- same
// principle as sendCombinedMorningEmail_) and writes back Checkpoint 2's
// own state. `section1UnresolvedRows` is Pass 1's own classification
// output for this region (already computed above, suggestions already
// filled in by the caller). `section2Input` is either
// { to, cc, bucketLabel, primaryRole, rowNumbers, snapshotEntries,
// checkpoint1Entries } (from loadTodaysCheckpoint1PendingGs_) or null
// (nothing pending from this morning's Checkpoint 1 for this recipient).
// Threads into `threadId` via the EXISTING sendThreadedGmailReply_ (with
// its existing plain-fallback) -- unlike Step 6, there is no separate
// "resolve recipient" step here, since BOTH sections' recipients are
// already frozen (Section 1 from Overnight_Log, Section 2 from
// AllIssues_Log) -- routing was decided once, either this morning or
// yesterday at 17:00, never re-derived here.
// `leadsData` (optional): the {colIndex, dataRows} the 13:00 job already read — Checkpoint 2 is computed against it instead of
// re-reading the whole leads tab for every bucket (email audit P8 / F8), so it is judged against the same moment as Section 1.
function sendCombinedFollowupEmail_(ss, overnightLogSheet, overnightLogRowNumber, allIssuesLogSheet, region, threadId, sendTo, sendCc, subject, testModeBanner, section1UnresolvedRows, section2Input, now, baselineMap, leadsData, ledgerCtx) {
  const ctx = ledgerCtx || {}; // Email Ops EO-1b: { ledger, emailId } - where this reply's ledger row is recorded (absent for direct callers)
  const section1Opts = section1UnresolvedRows.length
    ? buildOvernightFollowupSectionOptsGs_(region, section1UnresolvedRows)
    : buildOvernightFollowupSectionEmptyStateOptsGs_(region, 'Nothing still unresolved from this morning — all clear.');

  const checkpointTitle = 'Previous Day 17:00 All-Issues Follow-up — Checkpoint 2';
  let checkpoint2Results = null;
  let section2Opts;
  if (section2Input) {
    const rawCheckpoint2 = computeAllIssuesCheckpointGs_(ss, section2Input.checkpoint1Entries, now, baselineMap, leadsData);
    checkpoint2Results = filterAllIssuesCheckpoint2ForEmailGs_(section2Input.checkpoint1Entries, rawCheckpoint2);
    const originalDateLabel = Utilities.formatDate(new Date(now.getTime() - 24 * 3600 * 1000), 'Asia/Kolkata', 'd MMM yyyy');
    section2Opts = checkpoint2Results.length
      ? buildAllIssuesCheckpointSectionOptsGs_(region, checkpointTitle, originalDateLabel, section2Input.snapshotEntries, checkpoint2Results)
      : buildAllIssuesCheckpointEmptyStateOptsGs_(region, checkpointTitle, "Nothing still unresolved from yesterday's 17:00 report.");
  } else {
    section2Opts = buildAllIssuesCheckpointEmptyStateOptsGs_(region, checkpointTitle, "Nothing pending from this morning's Checkpoint 1.");
  }

  // Section 2's checkpoint2_json/checkpoint2_sent_at write-back — see the long comment where it is called below.
  const writeCheckpoint2State_ = function (emailNote) {
    if (!section2Input) return;
    // Step 9/11: own try/catch — same reasoning as sendCombinedMorningEmail_'s checkpoint1_json write. A failure here
    // must not abort the caller's per-bucket loop for every OTHER bucket still left this run.
    try {
      writeUnlessTestModeGs_(function () {
        section2Input.rowNumbers.forEach(function (rowNumber) {
          allIssuesLogSheet.getRange(rowNumber, 13, 1, 2).setValues([[jsonForCellGs_(checkpoint2Results, 'checkpoint2_json (' + region + ')'), istStampGs_()]]);
        });
      }, 'write checkpoint2_json back to AllIssues_Log (' + region + ')');
    } catch (logErr) {
      Logger.log('checkpoint2_json write failed for ' + region + ' (' + emailNote + '): ' + logErr);
    }
  };

  // Nothing unresolved in EITHER section (2026-09-26, "no need to send email for resolved status") -> no reply at all.
  // Checkpoint 2 is still recorded; followup_sent_at stays blank, exactly like a bucket with nothing to follow up on.
  const activeCheckpoint2Count = checkpoint2Results ? checkpoint2Results.length : 0;
  if (!section1UnresolvedRows.length && !activeCheckpoint2Count) {
    writeCheckpoint2State_('no reply was needed');
    writeFollowupResultGs_(overnightLogSheet, overnightLogRowNumber, 'skipped: nothing unresolved', region);
    Logger.log('1pm follow-up skipped for ' + region + ' (thread ' + threadId + '): nothing is still unresolved.');
    emailLedgerResultGs_(ctx.ledger, ctx.emailId, { status: EMAIL_LEDGER_STATUS_.SKIPPED, reason: 'nothing is still unresolved in either section', leadIds: [] });
    return;
  }

  if (checkpoint2Results) applyStaleSplitGs_(section2Opts, staleSinceForLeadIdsGs_(checkpoint2Results.map(function (r) { return r.lead_id; }), leadsData, now)); // stale leads are held at the bottom, and the headline count says so
  const html = (testModeBanner ? testModeBanner.html : '') + renderTwoSectionEmailHTML_(section1Opts, section2Opts);
  // One-line summary + both sections as plain text, rendered from the same opts as the HTML (email audit P2).
  // 2026-10-16: a consolidated person's pseudo-region key ('Multi-region: <name>') is never shown - their real regions are.
  const plainRegion = String(region || '').indexOf(CONSOLIDATED_REGION_KEY_PREFIX_) === 0
    ? regionHeaderOptsGs_(region, section1UnresolvedRows.concat(section2Input ? section2Input.snapshotEntries : [])).region : region;
  const plainBody = (testModeBanner ? testModeBanner.plain : '') + '1pm follow-up for ' + plainRegion + ': Section 1 (Overnight Follow-up) ' +
    section1UnresolvedRows.length + ' still unresolved' + staleCountNoteGs_(section1Opts.staleCount) + '; Section 2 (Checkpoint 2) ' + activeCheckpoint2Count + ' unresolved lead(s)' + staleCountNoteGs_(section2Opts.staleCount) + '.\n\n' +
    plainTextTwoSectionGs_(section1Opts, section2Opts);

  // The send-safety gate runs ONCE here, on the exact payload both send paths below would use, with the leads this email
  // counts (Section 1's still-unresolved + Checkpoint 2's still-unresolved): an email that is empty, has a bad recipient,
  // or whose body is missing a lead it counts is not sent by EITHER path — and nothing is marked as sent, so fixing the
  // cause and running sendOvernightFollowupEmailsNow again today retries this bucket.
  const claimedLeadIds = section1UnresolvedRows.map(function (row) { return row.lead_id; })
    .concat((checkpoint2Results || []).map(function (r) { return r.lead_id; }));
  const gate = prepareOutgoingEmailGs_({ to: sendTo, cc: sendCc, subject: subject, plainBody: plainBody, htmlBody: html, leadIds: claimedLeadIds });
  if (gate.problems.length) {
    Logger.log('1pm follow-up BLOCKED for ' + region + ' (thread ' + threadId + '): ' + gate.problems.join('; '));
    notifyOpsAlertGs_('1pm follow-up BLOCKED by the send-safety gate for ' + region, [
      'Region: ' + region,
      'Thread: ' + threadId,
      'Intended recipient: ' + sendTo + (sendCc ? (' (cc: ' + sendCc + ')') : ''),
      'Section 1 still-unresolved leads (' + section1UnresolvedRows.length + '): ' + section1UnresolvedRows.map(function (row) { return row.lead_id; }).join(', '),
      'Section 2 Checkpoint 2 leads (' + (section2Input ? section2Input.checkpoint1Entries.length : 0) + '): ' + (section2Input ? section2Input.checkpoint1Entries.map(function (e) { return e.lead_id; }).join(', ') : '(none)'),
      '',
      'The reply was not drafted or sent: ' + gate.problems.join('; ') + '.',
      'Nothing was marked as sent, so running sendOvernightFollowupEmailsNow again TODAY (after fixing the cause) will retry this bucket.',
    ]);
    writeFollowupResultGs_(overnightLogSheet, overnightLogRowNumber, 'blocked: ' + gate.problems.join('; '), region);
    emailLedgerResultGs_(ctx.ledger, ctx.emailId, { status: EMAIL_LEDGER_STATUS_.BLOCKED, reason: 'blocked by the send-safety gate: ' + gate.problems.join('; '), leadIds: [] });
    return;
  }

  // The alert body shared by the failure and unconfirmed paths: who, which thread, which leads.
  const alertLines = function (headline) {
    return [
      'Region: ' + region,
      'Thread: ' + threadId,
      'Intended recipient: ' + sendTo + (sendCc ? (' (cc: ' + sendCc + ')') : ''),
      'Section 1 still-unresolved leads (' + section1UnresolvedRows.length + '): ' + section1UnresolvedRows.map(function (row) { return row.lead_id; }).join(', '),
      'Section 2 Checkpoint 2 leads (' + (section2Input ? section2Input.checkpoint1Entries.length : 0) + '): ' + (section2Input ? section2Input.checkpoint1Entries.map(function (e) { return e.lead_id; }).join(', ') : '(none)'),
      '',
    ].concat(headline);
  };

  // outcome (email audit P6 / F7): 'sent' (delivered), 'unconfirmed' (the send call failed AMBIGUOUSLY — a timeout / server
  // error that does not prove the email was NOT delivered), or 'failed' (definitely not delivered). Only 'failed' leaves the
  // bucket retryable; 'sent' and 'unconfirmed' both count as "this bucket's reply is done" below.
  //
  // sendThreadedGmailReply_ retries its own send step internally (withSendRetry_ — only a definitive rejection, never an
  // ambiguous timeout). The plain fallback below used to follow ANY threaded error — including a timeout where the message
  // may already have been delivered, so it could deliver a second copy. It now follows only a DEFINITE failure.
  let outcome = 'failed';
  let resultNote = 'failed'; // the one-line outcome written to Overnight_Log.followup_result (email audit P9 / F12)
  let sentIds = { messageId: '', threadId: threadId }; // the evidence the ledger keeps of an accepted reply
  let ledgerStatus = EMAIL_LEDGER_STATUS_.FAILED;
  emailLedgerAttemptGs_(ctx.ledger, ctx.emailId); // a row left ATTEMPTING = the run died mid-send; the outcome is unknown
  try {
    const threadedResp = sendThreadedGmailReply_(threadId, sendTo, sendCc || '', subject, plainBody, html);
    if (threadedResp && threadedResp.id) sentIds = { messageId: String(threadedResp.id), threadId: String(threadedResp.threadId || threadId) };
    outcome = 'sent';
    resultNote = 'sent (threaded reply)';
  } catch (threadErr) {
    if (threadErr && threadErr.sendOutcomeUnknown) {
      outcome = 'unconfirmed';
      resultNote = 'unconfirmed: the threaded send ended ambiguously (' + threadErr + ') — no second copy sent';
      Logger.log('Threaded send for ' + region + ' (thread ' + threadId + ') ended in an UNCONFIRMED state (' + threadErr + ') — not sending a fallback copy.');
    } else if (threadErr && threadErr.blockedByGuard) {
      Logger.log('Threaded send for ' + region + ' (thread ' + threadId + ') was blocked by the send-safety gate: ' + threadErr);
      ledgerStatus = EMAIL_LEDGER_STATUS_.BLOCKED;
      resultNote = 'blocked: ' + String((threadErr && threadErr.message) || threadErr);
      notifyOpsAlertGs_('1pm follow-up BLOCKED by the send-safety gate for ' + region, alertLines([String(threadErr.message || threadErr)]));
    } else {
      Logger.log('Threaded send failed for ' + region + ' (thread ' + threadId + ') — falling back to a new message that will NOT auto-thread into the 10am email. Likely cause: the "Gmail API" Advanced Service isn\'t enabled yet (Apps Script editor -> Services (+)). Error: ' + threadErr);
      try {
        const fallbackMsg = sendGuardedEmailGs_({ to: sendTo, cc: sendCc, subject: subject, plainBody: plainBody, htmlBody: html, leadIds: claimedLeadIds }, 'send fallback follow-up (' + region + ')');
        sentIds = emailLedgerSentIdsGs_(fallbackMsg);
        outcome = 'sent';
        resultNote = 'sent (fallback: a new message, not threaded — the threaded send failed: ' + threadErr + ')';
      } catch (fallbackErr) {
        outcome = isAmbiguousSendErrorGs_(fallbackErr) ? 'unconfirmed' : 'failed';
        resultNote = (outcome === 'unconfirmed' ? 'unconfirmed: the fallback send ended ambiguously (' : 'failed: neither send worked (') + fallbackErr + ')';
        Logger.log('Overnight follow-up reply ' + (outcome === 'unconfirmed' ? 'ended UNCONFIRMED' : 'failed entirely') + ' for ' + region + ' (thread ' + threadId + ', to ' + sendTo + '): ' + fallbackErr);
        if (outcome === 'failed') {
          notifyOpsAlertGs_('1pm follow-up failed for ' + region, alertLines([
            'No follow-up email went out for this bucket this run — neither the threaded send nor the plain fallback succeeded. Nothing was marked as sent (followup_sent_at and checkpoint2_sent_at stay blank), so running sendOvernightFollowupEmailsNow again TODAY will retry this bucket, Section 2 included; the scheduled 13:00 job will not (it only reads today\'s rows, and tomorrow\'s run starts from tomorrow\'s).',
            'Error: ' + fallbackErr,
          ]));
        }
      }
    }
    if (outcome === 'unconfirmed') {
      notifyOpsAlertGs_('1pm follow-up UNCONFIRMED for ' + region, alertLines([
        'The send call failed in a way that does not prove the email was NOT delivered (a timeout / server error). NO second copy was sent. Check Gmail Sent for a reply in thread ' + threadId + ' to ' + sendTo + '.',
        'This bucket is marked "unconfirmed" in Overnight_Log.followup_sent_at so it is not re-sent automatically; if the reply really is missing, clear that cell and AllIssues_Log\'s checkpoint2_sent_at for the row(s), then run sendOvernightFollowupEmailsNow.',
      ]));
    }
  }
  const replyDone = outcome !== 'failed';
  // P7 (2026-12-11): when the reply went out (or may have), followup_result is written below together with followup_sent_at - the two cells sit side by side
  // (columns I-J), so one write and one flush instead of two. A definite failure still writes only the note, here.
  if (!replyDone) writeFollowupResultGs_(overnightLogSheet, overnightLogRowNumber, resultNote, region);
  // The ledger keeps the delivery evidence separately from the Overnight_Log note: ACCEPTED (with the Gmail ids), UNCONFIRMED (the
  // send ended ambiguously - may have gone), BLOCKED (the gate refused) or FAILED.
  emailLedgerResultGs_(ctx.ledger, ctx.emailId, outcome === 'sent'
    ? { status: EMAIL_LEDGER_STATUS_.ACCEPTED, messageId: sentIds.messageId, threadId: sentIds.threadId, leadIds: claimedLeadIds.map(String) }
    : { status: outcome === 'unconfirmed' ? EMAIL_LEDGER_STATUS_.UNCONFIRMED : ledgerStatus, reason: resultNote, leadIds: outcome === 'unconfirmed' ? claimedLeadIds.map(String) : [] }); // O3 (2026-10-16): an UNCONFIRMED reply keeps its leads

  // checkpoint2_json/checkpoint2_sent_at -- changed 2026-10-05 (email audit P5 / F6): written ONLY when the reply was
  // delivered (or is unconfirmed — attempted and possibly delivered, so it must not be re-sent without a human looking). It
  // used to be written "even on a total send failure", recording Checkpoint 2 as DONE for an email nobody received; because
  // loadTodaysCheckpoint1PendingGs_ skips any row whose checkpoint2_sent_at is set, the same-day re-run the failure alert
  // asks for would then send a reply WITHOUT Section 2. (The "no reply was needed" path above still records state — a
  // genuine, final outcome.) A definite failure leaves BOTH this and followup_sent_at blank.
  if (replyDone) writeCheckpoint2State_('reply itself sent fine');

  // followup_sent_at (Overnight_Log col I) -- Step 8/11's idempotency
  // guard for the WHOLE combined reply (Section 1 + Section 2 together,
  // since Step 7 made them ride in one email). Written on success — and as "unconfirmed <time>" when delivery is unknown
  // (still truthy, so Pass 1 will not auto-resend it). A definite failure stays blank and retryable (a same-day re-run's
  // Pass 1 skips a row only when this column is truthy).
  if (replyDone) {
    // Step 9/11: own try/catch, consistent with every other write in this
    // function — even though this value is a small fixed-width timestamp
    // (never at real risk of the oversized-cell class of failure the
    // JSON writes above guard against), a failure here for any OTHER
    // reason must not abort the caller's per-bucket loop for every other
    // bucket still left this run either. The reply already went out; a
    // lost followup_sent_at write is NOT harmless (corrected, audit OE-11,
    // 2026-10-13): a same-day re-run or recovery would send Section 1 a
    // SECOND time into the same thread, so ops are alerted to stamp it.
    try {
      writeUnlessTestModeGs_(function () {
        const stamp = istStampGs_(); // the real send time, not the job's start time (email audit P9 / F12)
        overnightLogSheet.getRange(overnightLogRowNumber, 9, 1, 2).setValues([[outcome === 'unconfirmed' ? 'unconfirmed ' + stamp : stamp, String(resultNote).slice(0, 500)]]);
      }, 'write followup_sent_at + followup_result back to Overnight_Log (' + region + ')');
    } catch (logErr) {
      Logger.log('followup_sent_at write failed for ' + region + ' (reply itself ' + outcome + '): ' + logErr);
      writeFollowupResultGs_(overnightLogSheet, overnightLogRowNumber, resultNote, region); // P7: the note on its own (best-effort, never throws)
      notifyOpsAlertGs_('1pm follow-up: followup_sent_at NOT written - ' + region + ' (reply itself ' + outcome + ')', alertLines([
        'Error: ' + logErr,
        'Overnight_Log row ' + overnightLogRowNumber + ', column I (followup_sent_at) is still blank, so a same-day re-run of sendOvernightFollowupEmailsNow (or a recovery) would send this reply AGAIN into the same thread. Type the send time into that cell by hand before re-running anything.',
      ]));
    }
  }
}

function sendOvernightFollowupEmails() {
  // Held for the whole run, same reason as sendOvernightMorningEmails (see withEmailJobLockGs_, EmailInfra.gs; email audit P4).
  withEmailJobLockGs_('sendOvernightFollowupEmails', function () {
    try {
      sendOvernightFollowupEmails_();
    } catch (e) {
      notifyOpsAlertGs_('sendOvernightFollowupEmails crashed — NO 1pm follow-up emails were sent this run', [
        'sendOvernightFollowupEmails threw before completing, so no follow-up thread was updated for ANY region this run.',
        'Error: ' + (e && e.stack ? e.stack : e),
      ], { immediate: true }); // a whole-job failure: nothing left to confirm (EO-2)
      throw e;
    }
  });
}

function sendOvernightFollowupEmails_(opts) {
  // opts.onlyEmailIds (Email Ops EO-9b, recovery only): { ledgerEmailId: true } - re-send just those failed replies. Everything is recomputed from the CURRENT data;
  // a reply is only retried while its Overnight_Log followup_sent_at is still blank (a delivered or unconfirmed one is never sent twice).
  const recoverIds = (opts && opts.onlyEmailIds) || null;
  const recoveredSeen = {}; // recovery only: the targeted email ids that this run found a pending reply for
  const lap = timingLapGs_(recoverIds ? '13:00 recovery' : '13:00 follow-up'); // measurement only (M1)
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const todayKey = istDayKeyGs_(now);
  // OE-01 (audit 2026-10-13), recovery only - same matching as the 10:00 recovery (see recoveryLedgerRowsTodayGs_).
  const recoveryLedgerToday = recoverIds ? recoveryLedgerRowsTodayGs_(ss, todayKey) : null;
  const recoveredAs = {};
  const recoveryUnsentByRegion = {};
  // D6 (2026-10-16): followup_sent_at (the guard in Pass 1) is never written by a run killed mid-send, so a same-day re-run re-sent
  // an ATTEMPTING reply. A normal run also skips every reply the ledger shows as ACCEPTED / ATTEMPTING / UNCONFIRMED today (the
  // 17:00 rule, AI-3); the skips are recorded as exclusions once the ledger is open below. Not in a recovery; empty in TEST MODE.
  const ledgerSentToday = recoverIds ? {} : emailLedgerSentOrMaybeSentTodayGs_(ss, EMAIL_LEDGER_JOB_FOLLOWUP_, todayKey);
  const ledgerSkipped = []; // exclusion rows for the replies skipped on the ledger's account
  const logSheet = ensureOvernightLogSheet_(ss);
  const lastRow = lastRowRetryGs_(logSheet);
  if (lastRow < 2) return;

  // 9 columns, not 8 — col I (index 8) is followup_sent_at (Step 8/11's
  // idempotency guard, see ensureOvernightLogSheet_'s own comment).
  // P6 (2026-12-11): only today's rows (logTailFromDayGs_, EmailInfra.gs) - the tab is never pruned, and only today's rows are used below.
  const logTail = logTailFromDayGs_(logSheet, lastRow, 9, todayKey, 'read Overnight_Log');
  const logRows = logTail.rows;
  lap('read Overnight_Log + ledger guard', logRows.length + ' rows');
  // Column A was written as a plain "yyyy-MM-dd" string (todayKey), but
  // Sheets auto-detects strings that look like dates and silently stores
  // the cell as a real Date instead — read back, that comes through here
  // as a JS Date object, not the original string. A bare String(r[0]) on
  // that Date never equals todayKey (real production symptom: this always
  // returned zero rows, so the whole function silently no-op'd on every
  // run). Normalize through istDayKeyGs_ for a Date cell, same as every
  // other date-key comparison in this codebase (e.g. MovementTracker.gs).
  // rowNumber captured alongside each row (index + 2, header is row 1) —
  // needed to write followup_sent_at back onto the EXACT row a combined
  // reply came from, same pattern AllIssues_Log's own checkpoint columns
  // already use.
  const todaysRuns = logRows
    .map(function (r, i) { return { r: r, rowNumber: i + logTail.firstRowNo }; })
    .filter(function (entry) {
      const cell = entry.r[0];
      const key = cell instanceof Date ? istDayKeyGs_(cell) : String(cell);
      return key === todayKey;
    });
  if (!todaysRuns.length) return;

  // The ONE whole-sheet read of the run (email audit P8 / F8) — Section 1's classification AND every bucket's Checkpoint 2 use it.
  const leadsData = readLeadsTab_(ss);
  const { colIndex, dataRows } = leadsData;
  lap('read leads tab (readLeadsTab_)', (dataRows ? dataRows.length : 0) + ' rows');
  // buildMovementLogMapsGs_ (MovementTracker.gs) reads Movement_Log ONCE
  // and derives both maps from that one read — see
  // sendOvernightMorningEmails' identical comment above. Detailed feeds
  // noCommentFollowUpGs_.
  const movementMaps = withRetry_(function () { return buildMovementLogMapsGs_(ss, now); }, 'buildMovementLogMapsGs_');
  const baselineMap = movementMaps.baselineMap;
  const lastSnapshotMap = movementMaps.lastSnapshotMap;
  leadsData.lastChangeMap = movementMaps.lastChangeMap || {}; // for the stale-lead block (decision D8)
  lap('read Movement_Log maps');
  const rowFor = leadRowFinderGs_(dataRows, colIndex); // N-3 (audit 2026-11-04): the logged entry's own RM row first (SlaEngine.gs)
  // Pass 1: classify every region's issue leads into resolved/unresolved
  // WITHOUT sending anything yet — every region's still-unresolved leads
  // get pushed to Lead_Followups and waited on together, once, below.
  const perRegion = []; // { region, threadId, to, cc, subject, rowNumber, resolvedRows, unresolvedRows }
  todaysRuns.forEach(function (entry) {
    const run = entry.r;
    const rowNumber = entry.rowNumber;
    // Step 8/11 idempotency guard: followup_sent_at (col I) already set
    // means the combined 13:00 reply for this bucket already went out
    // today — skip the row entirely (classification, Lead_Followups
    // push, AND send), so a trigger retry or manual re-run reconciles
    // with the existing cycle instead of resending a duplicate reply
    // into the same thread. Set on a successful send, and as "unconfirmed
    // <time>" when delivery is unknown (see sendCombinedFollowupEmail_'s own
    // comment) — a row whose send definitely failed stays blank here and IS
    // retried on the next run. AllIssues_Log's checkpoint2 columns follow
    // the same rule since 2026-10-05 (email audit P5 / F6); they are no
    // longer written on failure (comment corrected, audit OE-14, 2026-10-13).
    if (run[8] && !TEST_MODE_OVERRIDE_EMAIL_) return;
    const region = run[1];
    const threadId = run[2];
    const to = String(run[5] || '').trim();
    const cc = String(run[6] || '').trim();
    const subject = String(run[7] || '').trim();
    let issueLog;
    try { issueLog = JSON.parse(run[3] || '[]'); } catch (e) { issueLog = []; }
    if (!recoverIds) {
      // D6: skipped like a row with followup_sent_at set (classification, Lead_Followups push and send); the row is left as it is.
      const sentId = emailLedgerIdGs_(EMAIL_LEDGER_JOB_FOLLOWUP_, todayKey, run[1], '', '', to);
      const priorStatus = ledgerSentToday[sentId] ? ledgerSentToday[sentId].status : '';
      if (priorStatus) {
        Logger.log('Skipping the 13:00 reply for ' + region + ' (' + to + ') - already ' + priorStatus + ' today in Email_Ledger (' + sentId + '); not re-sending.');
        ledgerSkipped.push({ job: EMAIL_LEDGER_JOB_FOLLOWUP_, dayKey: todayKey, region: region, kind: 'region', emailId: sentId, reason: 'already ' + priorStatus + ' today (Email_Ledger) - the re-run guard skipped this reply (' + (Array.isArray(issueLog) ? issueLog.length : 0) + ' lead(s))' });
        return;
      }
    }
    // OE-01 (audit 2026-10-13): set when this row is NOT a targeted id and was never planned today - it is either the stand-in
    // for a targeted reply whose id changed (its `to` was corrected in Overnight_Log by hand), or unsent work to report.
    let recoveryLeftoverId = '';
    if (recoverIds) {
      const recId = emailLedgerIdGs_(EMAIL_LEDGER_JOB_FOLLOWUP_, todayKey, run[1], '', '', to);
      if (recoverIds[recId]) {
        recoveredSeen[recId] = true;
      } else {
        if (!recoveryLedgerToday || recoveryLedgerToday[recId]) return; // recovery: only the replies the ledger shows as failed
        const standIn = followupRecoveryStandInForGs_(recoverIds, recoveryLedgerToday, region, subject,
          (Array.isArray(issueLog) ? issueLog : []).map(function (e) { return String(e && e.lead_id); }));
        if (standIn) (recoveredAs[standIn] = recoveredAs[standIn] || []).push(recId);
        else recoveryLeftoverId = recId;
      }
    }
    // Deliberately NOT an early-return on an empty issueLog (unlike this
    // block's pre-Step-7 version) — this row still needs to reach
    // `perRegion` so Pass 2 can look it up by `to` and find its threadId,
    // even with zero Section 1 content: a bucket that got a Section-2-only
    // combined 10am email (sendCombinedMorningEmail_, Step 6's own fix)
    // logs an Overnight_Log row with an empty issueLog on purpose, and
    // that row's thread is exactly where a real, pending Checkpoint 2
    // needs to reply. issueLog.forEach below is a no-op on an empty array,
    // so resolvedRows/unresolvedRows simply stay empty — no behavior
    // change for the ordinary case where issueLog really is empty AND
    // nothing is pending from Checkpoint 1 (Pass 2's own union-aware
    // guard still skips sending anything for that bucket).
    const resolvedRows = [];
    const unresolvedRows = [];
    issueLog.forEach(function (entry) {
      const row = rowFor(entry);
      if (!row) { resolvedRows.push({ lead_id: entry.lead_id, RM: '', stage: '(not found)', detail: 'No longer in sheet' }); return; }
      const recheck = recheckLoggedLeadGs_(row, colIndex, now, baselineMap); // D-1: the same re-check as the 17:00 checkpoints (SlaEngine.gs)
      const stage = recheck.stage;
      const RM = recheck.RM;
      if (recheck.oppOrAbove) { resolvedRows.push({ lead_id: entry.lead_id, RM: RM, stage: stage, detail: 'Reached Opportunity+' }); return; }
      if (!recheck.open) { resolvedRows.push({ lead_id: entry.lead_id, RM: RM, stage: stage, detail: 'Closed' }); return; }
      const flags = recheck.flags;
      if (flags[entry.issueKey]) {
        const baselineEntry = lastSnapshotMap[String(entry.lead_id === null || entry.lead_id === undefined ? '' : entry.lead_id).trim()]; // per LEAD (email audit F18)
        // Real region of THIS lead (the log row's region can be the 'Futwork' pseudo-region) — used for the region bands
        // and the Lead_Followups push.
        const leadRegion = isMultiRegionKeyGs_(region) ? (mainRegionForGs_(getVal_(row, colIndex, 'region')) || region) : region;
        unresolvedRows.push({ lead_id: entry.lead_id, RM: RM, stage: stage, detail: 'Still: ' + canonicalIssueLabelGs_(entry.issueLabel), region: leadRegion, issue: canonicalIssueLabelGs_(entry.issueLabel), sourceRow: row, baselineEntry: baselineEntry, staleSince: staleSinceOfRowGs_(row, colIndex, leadsData.lastChangeMap, now) });
      } else {
        resolvedRows.push({ lead_id: entry.lead_id, RM: RM, stage: stage, detail: 'Resolved (' + canonicalIssueLabelGs_(entry.issueLabel) + ')' });
      }
    });
    if (recoveryLeftoverId) {
      // Not sent by the recovery (it matches no failed reply); reported only when it still has unresolved leads (OE-01).
      if (unresolvedRows.length) {
        (recoveryUnsentByRegion[String(region || '').trim()] = recoveryUnsentByRegion[String(region || '').trim()] || [])
          .push({ emailId: recoveryLeftoverId, to: to, bucketLabel: subject, leadIds: unresolvedRows.map(function (u) { return String(u.lead_id); }) });
      }
      return;
    }
    perRegion.push({ region: region, threadId: threadId, to: to, cc: cc, subject: subject, rowNumber: rowNumber, resolvedRows: resolvedRows, unresolvedRows: unresolvedRows });
  });

  lap('pass 1: classify logged leads', perRegion.length + ' bucket(s)');
  const allUnresolved = [];
  perRegion.forEach(function (r) { allUnresolved.push.apply(allUnresolved, r.unresolvedRows); });
  let suggestionByLeadId = {};
  if (allUnresolved.length) {
    const pushEntries = allUnresolved.map(function (r) {
      return { lead_id: r.lead_id, region: r.region, RM: r.RM, issue: r.issue, comments: combinedCommentsTextGs_(r.sourceRow, colIndex) };
    });
    // P1 (2026-12-11, user decision): the 10:00 job already put these leads on Lead_Followups right after the morning email, so the team had until
    // now to type a suggestion. Here only a lead missing from the sheet is added (the 10:00 push failed, or a dashboard Generate cleared the tab), and
    // the sheet is read ONCE - no waiting. The reply goes out either way; a lead with nothing typed gets the automatic suggestion, as before, and is
    // listed in one ops email after the replies (followupSuggestionsPendingLinesGs_).
    try { pushUnresolvedToLeadFollowups_(ss, pushEntries, { onlyMissing: true }); } catch (pushErr) { Logger.log('Lead_Followups: could not add the missing leads - reading what is there: ' + pushErr); }
    lap('add missing leads to Lead_Followups', allUnresolved.length + ' lead(s)');
    suggestionByLeadId = waitForFollowupSuggestions_(ss, allUnresolved.map(function (r) { return r.lead_id; }), 1);
    lap('read typed suggestions once (waitForFollowupSuggestions_)', Object.keys(suggestionByLeadId).length + ' suggestion(s) found');
  }

  // ---- Section 2: this morning's Checkpoint 1 rows still awaiting
  // Checkpoint 2, keyed by recipient email — see this block's own header
  // comment above buildOvernightFollowupSectionOptsGs_ for why this is
  // always a SUBSET of perRegion's own buckets, not an independent union
  // the way Step 6 needed. ----
  const allIssuesLogSheet = ensureAllIssuesLogSheet_(ss);
  const checkpoint1PendingByEmail = loadTodaysCheckpoint1PendingGs_(ss, now, allIssuesLogSheet); // OE-12: the sheet just ensured
  lap('read AllIssues_Log checkpoint 1 pending');

  // Evidence trail (Email Ops EO-1b, EmailLedger.gs): null in TEST MODE, DISABLED when the sheets cannot be opened - either way
  // every ledger call below is a no-op and the replies go out exactly as before. Every bucket reply is recorded as PLANNED in ONE
  // write before the first send; a bucket already known to have nothing to send (nothing unresolved, no stored recipient) is
  // recorded directly as SKIPPED. The pre-pass mirrors the Section 2 hand-out of the loop below without changing any state of it.
  const ledger = emailLedgerOpenGs_(ss);
  emailLedgerExcludeGs_(ledger, ledgerSkipped); // D6: the replies Pass 1 skipped because the ledger shows them sent today
  {
    const consumedForLedger = {};
    emailLedgerPlanGs_(ledger, perRegion.map(function (r) {
      const pendingKey = checkpoint1PendingKeyGs_(r.region, r.to);
      const s2ForLedger = (r.to && !consumedForLedger[pendingKey]) ? (checkpoint1PendingByEmail[pendingKey] || null) : null;
      if (s2ForLedger) consumedForLedger[pendingKey] = true;
      r.ledgerId = emailLedgerIdGs_(EMAIL_LEDGER_JOB_FOLLOWUP_, todayKey, r.region, '', '', r.to);
      const nothingToSend = !r.unresolvedRows.length && !s2ForLedger;
      return {
        emailId: r.ledgerId, job: EMAIL_LEDGER_JOB_FOLLOWUP_, dayKey: todayKey, region: r.region, bucketLabel: '', primaryRole: '',
        to: r.to, cc: r.cc, subject: r.subject,
        leadIds: r.unresolvedRows.map(function (u) { return String(u.lead_id); }).concat(s2ForLedger ? s2ForLedger.checkpoint1Entries.map(function (e) { return String(e.lead_id); }) : [])
          .filter(function (v, i, a) { return a.indexOf(v) === i; }),
        initialStatus: nothingToSend ? EMAIL_LEDGER_STATUS_.SKIPPED : (!r.to ? EMAIL_LEDGER_STATUS_.SKIPPED : ''),
        initialReason: nothingToSend ? 'nothing unresolved in either section' : (!r.to ? 'no stored recipient (the row predates the recipient-storing fix)' : ''),
      };
    }));
  }

  lap('ledger open + plan write');
  // Pass 2: send, now that suggestions (if any came back in time) are known.
  // Same renderOvernightReportEmailHTML_ shell the 10am email uses (see its
  // own comment). Red "Still Unresolved" only — same scoping as the
  // dashboard's own Stalled Leads section, which shows only what's
  // currently outstanding, not a resolved/unresolved comparison. A bucket
  // with nothing still unresolved AND nothing pending from Checkpoint 1
  // gets no follow-up reply at all, same reasoning as the morning email
  // dropping Opportunity+/closed leads entirely rather than showing them
  // as a separate "already handled" list.
  const followupBucketFailures = [];
  const threwBuckets = []; // P1: buckets whose reply threw - their leads are not listed as "went out without a suggestion"
  // Region+recipient keys already handed to a reply this run (email audit P3). loadTodaysCheckpoint1PendingGs_ is read
  // once, before this loop, so without this a second Overnight_Log row for the SAME region+recipient (a duplicate morning
  // row) would carry the same Section 2 again in a second reply.
  const section2Consumed = {};
  perRegion.forEach(function (r) {
    const pendingKey = checkpoint1PendingKeyGs_(r.region, r.to);
    const section2Input = (r.to && !section2Consumed[pendingKey]) ? (checkpoint1PendingByEmail[pendingKey] || null) : null;
    if (section2Input) section2Consumed[pendingKey] = true;
    if (!r.unresolvedRows.length && !section2Input) {
      // nothing in EITHER section — nothing to send. Recorded (email audit P9 / F12): "skipped" is a result, not a blank.
      writeFollowupResultGs_(logSheet, r.rowNumber, 'skipped: nothing unresolved', r.region);
      if (recoverIds) emailLedgerResultGs_(ledger, r.ledgerId, { status: EMAIL_LEDGER_STATUS_.SKIPPED, reason: 'recovery: nothing is still unresolved in either section - nothing was re-sent', leadIds: [] });
      return;
    }
    if (!r.to) {
      // This row predates the recipient-storing fix (Overnight_Log only
      // had 5 columns, no to/cc/subject) — GmailThread.reply() on
      // threadId alone would just reproduce the wrong-recipient bug this
      // whole rewrite exists to fix, so skip rather than silently repeat
      // it. Resolves itself the next time sendOvernightMorningEmails runs
      // and logs a row with the new columns filled in.
      Logger.log('Skipping follow-up for ' + r.region + ' (thread ' + r.threadId + '): no stored recipient — this row predates the recipient-storing fix.');
      writeFollowupResultGs_(logSheet, r.rowNumber, 'skipped: no stored recipient (this row predates the recipient-storing fix)', r.region);
      return;
    }
    // Prefer the dashboard's own richer, sibling-pooled suggestion
    // (waitForFollowupSuggestions_ above, up to ~2 minutes) when it came
    // back in time; otherwise fall back to the SAME keyword engine the
    // 10am email uses (overnightFollowupHintGs_) instead of leaving this
    // blank — previously a slow/absent dashboard response meant this
    // column just showed "—" with nothing actionable in it. A human
    // suggestion gets its own age appended (LEADFOLLOWUPS-003,
    // 2026-09-09, formatFollowupAgeGs_ above) — pushUnresolvedToLeadFollowups_
    // never clears Lead_Followups, so this text can be arbitrarily old;
    // the algorithmic fallback is always computed fresh right here, so it
    // never needs (or gets) an age caption of its own.
    r.unresolvedRows.forEach(function (row) {
      const human = suggestionByLeadId[row.lead_id];
      row.suggestion = human
        ? human.suggestion + formatFollowupAgeGs_(human.updatedAt, now)
        : overnightFollowupHintGs_(row.sourceRow, colIndex, now, row.baselineEntry);
    });

    // TEST_MODE_OVERRIDE_EMAIL_ redirects the morning send, but r.to/r.cc
    // here come straight from whatever was ALREADY STORED in
    // Overnight_Log — if that row was logged by a REAL (non-test) morning
    // run, sending this follow-up under test mode would otherwise reach
    // the real people, defeating the whole point of the override. Same
    // "never reach a real recipient during a test run" guarantee as the
    // morning path, applied here explicitly since this function reads
    // stored recipients rather than re-resolving them. section2Input's own
    // `to` is always the SAME address (see the header comment above
    // buildOvernightFollowupSectionOptsGs_), so this single override
    // covers both sections.
    const sendTo = TEST_MODE_OVERRIDE_EMAIL_ || r.to;
    const sendCc = TEST_MODE_OVERRIDE_EMAIL_ ? undefined : (r.cc || undefined);
    const testModeBanner = TEST_MODE_OVERRIDE_EMAIL_ ? {
      html: '<div style="background:#fef3c7; border:2px solid #f59e0b; border-radius:8px; padding:12px 16px; margin-bottom:14px; font-family:Arial,Helvetica,sans-serif;">' +
        '<div style="font-weight:700; color:#92400e; font-size:13px;">TEST MODE — real send suppressed</div>' +
        '<div style="color:#78350f; font-size:12.5px; margin-top:4px;">This would really have gone to: <b>' + esc_(r.to) + '</b>' + (r.cc ? ' (cc: ' + esc_(r.cc) + ')' : ' (no cc)') + '</div>' +
        '</div>',
      plain: 'TEST MODE — real send suppressed. This would really have gone to: ' + r.to + (r.cc ? ' (cc: ' + r.cc + ')' : ' (no cc)') + '\n\n',
    } : null;

    const subject = 'Re: ' + (r.subject || (r.region + ' Google Overnight Leads'));
    // One bucket throwing (2026-09-25: an oversize checkpoint cell) must not stop every OTHER bucket's follow-up.
    try {
      sendCombinedFollowupEmail_(ss, logSheet, r.rowNumber, allIssuesLogSheet, r.region, r.threadId, sendTo, sendCc, subject, testModeBanner, r.unresolvedRows, section2Input, now, baselineMap, leadsData, { ledger: ledger, emailId: r.ledgerId });
    } catch (bucketErr) {
      Logger.log('Combined follow-up threw for ' + r.region + ' (thread ' + r.threadId + '): ' + bucketErr);
      emailLedgerFailIfOpenGs_(ledger, r.ledgerId, 'unexpected error: ' + bucketErr);
      writeFollowupResultGs_(logSheet, r.rowNumber, 'failed: unexpected error: ' + bucketErr, r.region);
      followupBucketFailures.push(r.region + ' — ' + r.subject + ' — to ' + r.to + ': ' + bucketErr);
      threwBuckets.push(r);
    }
  });
  lap('send loop (sendCombinedFollowupEmail_ per bucket, incl. its ledger + log writes)', perRegion.length + ' bucket(s), ' + followupBucketFailures.length + ' threw');
  if (followupBucketFailures.length) {
    notifyOpsAlertGs_('1pm follow-up: ' + followupBucketFailures.length + ' bucket(s) failed — every other bucket was still sent', followupBucketFailures);
  }
  if (!recoverIds) alertUnconsumedCheckpoint2Gs_(ss, checkpoint1PendingByEmail, section2Consumed, now, baselineMap, leadsData); // OE-02
  // P1 (2026-12-11, user request): one email to ops listing the leads whose 13:00 reply went out with no typed suggestion. Not on a recovery run.
  if (!recoverIds) {
    try {
      const pendingLines = followupSuggestionsPendingLinesGs_(perRegion.filter(function (r) { return r.to && threwBuckets.indexOf(r) === -1; }), suggestionByLeadId);
      if (pendingLines) sendOpsAlertNowGs_(pendingLines.subject, pendingLines.lines);
    } catch (pendErr) { Logger.log('Follow-up suggestions pending email not sent: ' + pendErr); }
  }
  lap('failure alert + unconsumed checkpoint 2 alert');
  if (recoverIds) {
    // A targeted reply that this run found nothing pending for (its row was already sent, or is gone): closed with the reason, never left failed without one -
    // unless it was re-sent under a new id, or its region still has a reply nobody sent (OE-01: then it is left as it is and ops are alerted).
    closeUnmatchedRecoveryTargetsGs_(ledger, recoverIds, recoveredSeen, recoveredAs, recoveryLedgerToday, recoveryUnsentByRegion, '13:00',
      'recovery: no pending 13:00 reply with this id was found (it was already sent or its Overnight_Log row is gone), so nothing was re-sent');
  }
  // 2026-11-25 (user request, Akash A Ugale only): the 13:00 reply to his team's other-source 10:00 email (AllIssuesEmailer.gs).
  if (!recoverIds) sendTeamOtherFollowupsGs_({ dataRows: dataRows, colIndex: colIndex, now: now, baselineMap: baselineMap, lastSnapshotMap: lastSnapshotMap, ledger: ledger });
  lap('team other-sources follow-up');
  // 2026-11-26 (user request): the per-project 13:00 replies (AllIssuesEmailer.gs).
  if (!recoverIds) sendProjectFollowupsGs_({ dataRows: dataRows, colIndex: colIndex, now: now, baselineMap: baselineMap, lastSnapshotMap: lastSnapshotMap, ledger: ledger });
  lap('per-project follow-ups');
  emailLedgerFinishGs_(ledger, recoverIds ? 'the 13:00 recovery run' : 'the 13:00 follow-up run');
  lap('ledger finish (emailLedgerFinishGs_)');
  lap.total();
}

// ---- Recovery of failed 10:00 and 13:00 emails (Email Ops EO-9b; plan decisions D3/D5; spec rules 4 and 6) ----
// Same idea as the 17:00 recovery (AllIssuesEmailer.gs, EO-9): re-send exactly the emails the ledger shows as FAILED or BLOCKED today - never UNCONFIRMED (it may
// have been delivered), never an ACCEPTED one - after re-checking everything from the current data, and only until a late-send cutoff; after that nothing is sent late.
// The 10:00 cutoff (12:45 IST) leaves the 13:00 job able to thread its reply into a recovered morning email; the 13:00 cutoff (16:00 IST) leaves the 16:30 report and the
// 17:00 job a clean slate. A bucket whose leads were resolved meanwhile is closed as SKIPPED with the reason. Manual entry points only - no trigger.
// ---- OE-01 (audit 2026-10-13): recovery when a failed email's id no longer matches ----
// The 10:00/13:00 ids contain the recipient address, so the documented fix for a BLOCKED email ("correct the address, then
// recover") produced a bucket with a NEW id: the recovery skipped it and closed the old id as SKIPPED - leads never sent, no
// alert. Now a recomputed bucket that was never planned today can stand in for a targeted one in the same region (10:00: same
// role + bucket label, i.e. the id minus the address; 13:00: same stored subject; either: overlapping lead ids, which a ledger
// row still holds while PLANNED - a FAILED/BLOCKED row's lead list is blanked by its result write). Anything left unmatched
// while its region still has unsent leads is alerted, not closed.

// Today's Email_Ledger rows by email id (read-only). null when the sheet cannot be read: the recovery then matches exact ids only.
function recoveryLedgerRowsTodayGs_(ss, dayKey) {
  try {
    const byId = {};
    emailLedgerReadRowsGs_(ss.getSheetByName(EMAIL_LEDGER_SHEET_), EMAIL_LEDGER_HEADERS_, dayKey).forEach(function (r) {
      const id = String(r.email_id == null ? '' : r.email_id).trim();
      if (id && emailLedgerDayKeyOfGs_(r.cycle_day) === dayKey) byId[id] = r;
    });
    return byId;
  } catch (e) {
    Logger.log('Recovery: could not read today\'s Email_Ledger rows - matching by exact id only: ' + e);
    return null;
  }
}

function recoveryLedgerLeadIdsGs_(row) {
  let ids;
  try { ids = JSON.parse(String((row && row.lead_ids_json) || '[]')); } catch (e) { ids = []; }
  return Array.isArray(ids) ? ids.map(String) : [];
}

// The targeted ids of `job` in `region` (by the ledger row's own region).
function recoveryTargetsInRegionGs_(recoverIds, ledgerToday, job, region) {
  const want = String(region || '').trim();
  return Object.keys(recoverIds).filter(function (id) {
    const row = ledgerToday[id];
    return row && row.job === job && String(row.region || '').trim() === want;
  });
}

function recoveryLeadOverlapTargetGs_(targets, ledgerToday, leadIds) {
  const mine = {};
  (leadIds || []).forEach(function (l) { mine[String(l)] = true; });
  return targets.filter(function (id) { return recoveryLedgerLeadIdsGs_(ledgerToday[id]).some(function (l) { return mine[l]; }); })[0] || '';
}

// 10:00: the targeted id `meta` (a recomputed bucket never planned today) stands in for, or ''.
function morningRecoveryStandInForGs_(recoverIds, ledgerToday, meta) {
  const targets = recoveryTargetsInRegionGs_(recoverIds, ledgerToday, meta.job, meta.region);
  const identity = emailLedgerIdGs_(meta.job, meta.dayKey, meta.region, meta.primaryRole, meta.bucketLabel); // the id without the address
  const sameBucket = targets.filter(function (id) { return id === identity || id.indexOf(identity + '|') === 0; })[0];
  return sameBucket || recoveryLeadOverlapTargetGs_(targets, ledgerToday, meta.leadIds);
}

// 13:00: the targeted reply an Overnight_Log row (never planned today) stands in for, or ''. The ledger row keeps the stored subject.
function followupRecoveryStandInForGs_(recoverIds, ledgerToday, region, subject, leadIds) {
  const targets = recoveryTargetsInRegionGs_(recoverIds, ledgerToday, EMAIL_LEDGER_JOB_FOLLOWUP_, region);
  const sameSubject = subject ? targets.filter(function (id) { return String(ledgerToday[id].subject || '').trim() === subject; })[0] : '';
  return sameSubject || recoveryLeadOverlapTargetGs_(targets, ledgerToday, leadIds);
}

// Closes every targeted id this recovery did not re-send under its own id: SKIPPED "re-sent as <new id>" when a stand-in went
// out; left as it is + ONE ops alert per region when the region still has unsent buckets; otherwise SKIPPED with resolvedReason.
// unsentByRegion: region -> [{ emailId, to, bucketLabel, leadIds }].
function closeUnmatchedRecoveryTargetsGs_(ledger, recoverIds, recoveredSeen, recoveredAs, ledgerToday, unsentByRegion, label, resolvedReason) {
  const alertByRegion = {};
  Object.keys(recoverIds).forEach(function (id) {
    if (recoveredSeen[id]) return; // re-sent under its own id: that send recorded the outcome
    if (recoveredAs[id] && recoveredAs[id].length) {
      emailLedgerResultGs_(ledger, id, { status: EMAIL_LEDGER_STATUS_.SKIPPED, reason: 'recovery: re-sent as ' + recoveredAs[id].join(', ') + ' - the recipient or routing changed since the failure (that row holds the outcome)', leadIds: [] });
      return;
    }
    const row = ledgerToday ? ledgerToday[id] : null;
    const region = row ? String(row.region || '').trim() : '';
    if (region && unsentByRegion[region] && unsentByRegion[region].length) {
      (alertByRegion[region] = alertByRegion[region] || []).push(id + ' (' + row.status + ', to ' + (row.to || '?') + ')');
      return; // left FAILED/BLOCKED/PLANNED: its leads are still not sent
    }
    emailLedgerResultGs_(ledger, id, { status: EMAIL_LEDGER_STATUS_.SKIPPED, reason: resolvedReason, leadIds: [] });
  });
  Object.keys(alertByRegion).forEach(function (region) {
    notifyOpsAlertGs_(label + ' recovery: failed email(s) could not be matched - ' + region, [
      'Failed email(s) in ' + region + ', NOT re-sent and left as they are: ' + alertByRegion[region].join('; '),
      '',
      'This recovery found email(s) in ' + region + ' that no run sent today but that could not be matched to the failed one(s) - the recipient, role or bucket most likely changed since the failure:',
    ].concat(unsentByRegion[region].map(function (u) {
      return '  - to ' + (u.to || '(none)') + (u.bucketLabel ? ' (' + u.bucketLabel + ')' : '') + ': leads ' + (u.leadIds.length ? u.leadIds.join(', ') : '(none listed)');
    })).concat([
      '',
      'Nothing was sent for them. Follow these leads up by hand. A later recovery will report the failed row(s) again until they are dealt with.',
    ]));
  });
}

// OE-02 (audit 2026-10-13): this morning's Checkpoint 1 rows that no 13:00 reply carried (no Overnight_Log thread for that
// region + recipient - the 10:00 bucket was SKIPPED as all-resolved, or its Overnight_Log append failed). If any lead is unresolved
// again now (e.g. reopened), ops are told - there is no thread to reply into. Best-effort: never throws.
function alertUnconsumedCheckpoint2Gs_(ss, pendingByKey, consumed, now, baselineMap, leadsData) {
  try {
    const lines = [];
    Object.keys(pendingByKey || {}).forEach(function (key) {
      if (consumed[key]) return;
      const p = pendingByKey[key];
      const active = filterAllIssuesCheckpoint2ForEmailGs_(p.checkpoint1Entries, computeAllIssuesCheckpointGs_(ss, p.checkpoint1Entries, now, baselineMap, leadsData));
      if (!active.length) return;
      lines.push('- ' + key.split('|')[0] + ' / to ' + p.to + (p.bucketLabel ? ' (' + p.bucketLabel + ')' : '') + ': ' +
        active.map(function (r) { return r.lead_id + ' (' + allIssuesCheckpointStateLabelGs_(r) + ')'; }).join(', '));
    });
    if (!lines.length) return;
    notifyOpsAlertGs_('1pm follow-up: ' + lines.length + ' Checkpoint 2 bucket(s) have unresolved leads but no 10:00 thread', [
      'These recipients had a Checkpoint 1 this morning but no Overnight_Log row today (the 10:00 email was skipped because everything was resolved then, or its Overnight_Log row was not written), so no 13:00 reply was sent:',
    ].concat(lines).concat(['', 'Follow these leads up by hand.']));
  } catch (e) {
    Logger.log('alertUnconsumedCheckpoint2Gs_ failed (no effect on the replies already sent): ' + e);
  }
}

const MORNING_LATE_CUTOFF_HOUR_ = 12;
const MORNING_LATE_CUTOFF_MINUTE_ = 45;
const FOLLOWUP_LATE_CUTOFF_HOUR_ = 16;
const FOLLOWUP_LATE_CUTOFF_MINUTE_ = 0;
const EMAIL_RECOVERY_MORNING_JOB_ = 'recoverMorningBuckets';
const EMAIL_RECOVERY_FOLLOWUP_JOB_ = 'recoverFollowupBuckets';

// opts.now (tests), opts.force (past the cutoff on purpose). Return { targets, cutoff, ran }.
function recoverFailedMorningBuckets_(opts) {
  return emailRecoverBucketsGs_({
    job: EMAIL_LEDGER_JOB_MORNING_, label: '10:00', cutoffHour: MORNING_LATE_CUTOFF_HOUR_, cutoffMinute: MORNING_LATE_CUTOFF_MINUTE_,
    forceName: 'recoverFailedMorningBucketsForceNow', run: function (ids, regions) { sendOvernightMorningEmails_({ onlyEmailIds: ids, onlyRegions: regions }); },
  }, opts);
}

function recoverFailedFollowupBuckets_(opts) {
  return emailRecoverBucketsGs_({
    job: EMAIL_LEDGER_JOB_FOLLOWUP_, label: '13:00', cutoffHour: FOLLOWUP_LATE_CUTOFF_HOUR_, cutoffMinute: FOLLOWUP_LATE_CUTOFF_MINUTE_,
    forceName: 'recoverFailedFollowupBucketsForceNow', run: function (ids) { sendOvernightFollowupEmails_({ onlyEmailIds: ids }); },
  }, opts);
}

function recoverFailedMorningBucketsNow() {
  return withEmailJobLockGs_(EMAIL_RECOVERY_MORNING_JOB_, function () { recoverFailedMorningBuckets_({}); });
}

function recoverFailedMorningBucketsForceNow() {
  return withEmailJobLockGs_(EMAIL_RECOVERY_MORNING_JOB_, function () { recoverFailedMorningBuckets_({ force: true }); });
}

function recoverFailedFollowupBucketsNow() {
  return withEmailJobLockGs_(EMAIL_RECOVERY_FOLLOWUP_JOB_, function () { recoverFailedFollowupBuckets_({}); });
}

function recoverFailedFollowupBucketsForceNow() {
  return withEmailJobLockGs_(EMAIL_RECOVERY_FOLLOWUP_JOB_, function () { recoverFailedFollowupBuckets_({ force: true }); });
}

// ONE-OFF: backfills to/cc/subject into TODAY's Overnight_Log rows that
// predate the recipient-storing fix (see sendOvernightFollowupEmails'
// own comment) — run this right after pasting an updated file, to make
// today's already-sent morning emails' rows followupable without
// re-sending a duplicate morning email. Reconstructs each row's RM list
// from lead_ids_json (looking each lead_id's RM up in the current leads
// tab) and re-resolves recipients through the SAME
// resolveRecipientEmailsForRegion_ every real send goes through, so the
// backfilled to/cc matches exactly what the original 10am send would
// have produced (assuming RM_Hierarchy/Manager_Directory haven't changed
// since). NOTE: lead_ids_json only ever holds leads flagged for an SLA
// issue that morning, not every overnight lead — a region whose flagged
// lead's own RM isn't resolvable via RM_Hierarchy (and has no
// Region_Recipients fallback) still won't get a backfilled recipient
// here, even if the original send resolved fine from a broader RM set.
// Safe to run more than once — a row that already has a stored `to` is
// left untouched. NAMED WITHOUT A TRAILING UNDERSCORE, unlike its
// original name — see debugFollowupStatusNow's own comment for why.
// DEPRECATED (audit OE-08, 2026-10-13): an obsolete one-off — every row has stored to/cc/subject since the recipient-storing fix.
function backfillTodaysOvernightLogRecipientsNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const todayKey = istDayKeyGs_(now);
  const dateLabel = Utilities.formatDate(now, 'Asia/Kolkata', 'd MMM yyyy');
  const logSheet = ensureOvernightLogSheet_(ss);
  const lastRow = lastRowRetryGs_(logSheet);
  if (lastRow < 2) { Logger.log('Overnight_Log is empty — nothing to backfill.'); return; }

  const logRows = withRetry_(function () { return logSheet.getRange(2, 1, lastRow - 1, 8).getValues(); }, 'read Overnight_Log for backfill');
  const { colIndex, dataRows } = readLeadsTab_(ss);
  const rmByLeadId = {};
  dataRows.forEach(function (row) {
    const leadId = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (leadId) rmByLeadId[leadId] = String(getVal_(row, colIndex, 'RM') || '').trim() || 'Unassigned';
  });
  const legacyRecipients = loadRegionRecipients_(ss);
  // Loaded ONCE, same reasoning as the real send paths (see
  // resolveRecipientBucketsForRms_'s own comment) — this loop can touch
  // several rows/regions, each of which used to independently reload
  // RM_Hierarchy + Manager_Directory from scratch.
  const hierarchyData = withRetry_(function () { return loadRmHierarchyAndEmails_(ss); }, 'loadRmHierarchyAndEmails_');

  let filled = 0, skippedAlready = 0, skippedNoRms = 0, skippedUnresolved = 0;
  logRows.forEach(function (r, i) {
    const cell = r[0];
    const key = cell instanceof Date ? istDayKeyGs_(cell) : String(cell);
    if (key !== todayKey) return;
    if (String(r[5] || '').trim()) { skippedAlready++; return; } // already has a stored `to`

    const region = r[1];
    let issueLog;
    try { issueLog = JSON.parse(r[3] || '[]'); } catch (e) { issueLog = []; }
    const rmNames = Array.from(new Set(issueLog.map(function (entry) { return rmByLeadId[entry.lead_id]; }).filter(Boolean)));
    if (!rmNames.length) {
      skippedNoRms++;
      // Named explicitly rather than just counted — this means every
      // lead_id in this row's issueLog came back "not found" in the
      // current leads tab (rmByLeadId has no entry for it), most likely
      // because the lead was deleted, merged, or its id changed since
      // this morning. Since the same lookup happens in
      // sendOvernightFollowupEmails/debugFollowupStatusNow, those leads
      // would show as "resolved (no longer in sheet)" there too — this
      // row very likely has nothing left to actually follow up on anyway.
      Logger.log('Backfill for ' + region + ' row ' + (i + 2) + ' (thread ' + r[2] + '): no resolvable RM — every lead_id in this row\'s issueLog (' +
        issueLog.map(function (e) { return e.lead_id; }).join(', ') + ') is no longer found in the current leads tab.');
      return;
    }

    // No opts passed — fireAlerts stays false, so re-running this backfill
    // (safe/idempotent by design) can't also re-fire a real CH-level or
    // "no recipient" alert every time.
    const recEmails = resolveRecipientEmailsForRegion_(ss, region, rmNames, legacyRecipients, { hierarchyData: hierarchyData }).results;
    if (!recEmails.length) { skippedUnresolved++; return; }
    if (recEmails.length > 1) {
      Logger.log('Backfill for ' + region + ' row ' + (i + 2) + ' resolved to ' + recEmails.length + ' buckets instead of 1 — using the first; the RM list reconstructed from lead_ids_json may not exactly match the original bucket.');
    }
    const rec = recEmails[0];
    // The real 10:00 send's subject (combinedMorningSubjectGs_, OE-08) — a
    // backfilled row's subject must match what the real send produced. (A
    // Futwork row shows the pseudo-region key, not the real region names.)
    const subject = combinedMorningSubjectGs_(rec.bucketLabel, rec.primaryRole, region, dateLabel);

    const rowNum = i + 2;
    // OE-08: TEST MODE writes nothing (writeUnlessTestModeGs_), like every other production log write.
    writeUnlessTestModeGs_(function () {
      logSheet.getRange(rowNum, 6, 1, 3).setValues([[rec.to, rec.cc || '', subject]]);
    }, 'backfill Overnight_Log row ' + rowNum);
    filled++;
  });

  Logger.log('Backfill done: ' + filled + ' row(s) filled, ' + skippedAlready + ' already had a recipient, ' +
    skippedNoRms + ' had no resolvable RM, ' + skippedUnresolved + ' had no resolvable recipient at all.');
}

// ---- One-time setup — run this once from the editor ----
function setupOvernightEmailer() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureRegionRecipientsSheet_(ss);
  ensureOvernightLogSheet_(ss);
  setupRmHierarchy(); // RmHierarchy.gs — creates RM_Hierarchy + Manager_Directory

  ScriptApp.getProjectTriggers().forEach(function (t) {
    const fn = t.getHandlerFunction();
    if (fn === 'sendOvernightMorningEmails' || fn === 'sendOvernightFollowupEmails') {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger('sendOvernightMorningEmails').timeBased().atHour(10).nearMinute(0).everyDays(1).create();
  ScriptApp.newTrigger('sendOvernightFollowupEmails').timeBased().atHour(13).nearMinute(0).everyDays(1).create();

  Logger.log(
    'Overnight Emailer installed: morning email ~10am IST, follow-up reply ~1pm IST. ' +
    'Recipients are resolved per-RM from RM_Hierarchy + Manager_Directory (fill in emails there) ' +
    'with Region_Recipients as a fallback while that fills in — leads of an RM with neither go to the CH-level backstop address (CH_LEVEL_EMAIL_), not dropped.'
  );
}

// Run manually (function dropdown) to test without waiting for the trigger.
function sendOvernightMorningEmailsNow() { sendOvernightMorningEmails(); }
function sendOvernightFollowupEmailsNow() { sendOvernightFollowupEmails(); }

// ONE-OFF DIAGNOSTIC — writes one row per TODAY's overnight-eligible lead
// whose Suggested Follow-up would be noCommentFollowUpGs_'s "no comment
// added" branch (owner-filtered — see latestOutcomeGs_'s own comment) —
// i.e. no usable comment text, only whatever call_attempts/baseline
// comparison text applies — into a fresh "Debug_NoIssueLeads" sheet tab —
// the actual comment history behind each one, so it can be reviewed (or
// File -> Download -> CSV'd) rather than guessed at. This does NOT mean
// something's wrong; the morning email lists every still-open overnight
// lead regardless of flag status (see sendOvernightMorningEmails' own
// comment), so a lead whose owner simply hasn't logged anything yet
// legitimately lands here. This tool exists so that can be CONFIRMED
// against the real comment text for each one, rather than taken on
// faith. Read-only against the leads tab; only touches its own new
// debug sheet tab, safe to re-run any time (always replaces it fresh).
function downloadNoIssueLeadsNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const win = overnightWindowGs_(now);
  const { colIndex, dataRows } = readLeadsTab_(ss);
  const lastSnapshotMap = withRetry_(function () { return lastSnapshotBeforeGs_(ss, now); }, 'lastSnapshotBeforeGs_');

  const headers = [
    'lead_id', 'RM', 'TL', 'region', 'group_source', 'current_stage', 'lead_assigned_at',
    'last_connect', 'last_connect_time', 'internal_status_comments', 'stage_comments',
  ];
  const rows = [];
  dataRows.forEach(function (row) {
    const leadId = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!leadId) return;
    // OE-04 (audit 2026-10-13): the SAME scope as the real morning email (Google + Non-UTM/Search), not Google-only.
    if (!passesGoogleNonUtmSearchGs_(getVal_(row, colIndex, 'group_source'), getVal_(row, colIndex, 'source_bucket'))) return;
    const createdRaw = getVal_(row, colIndex, 'lead_assigned_at');
    const created = createdRaw instanceof Date ? createdRaw : null;
    if (!created || created < win.from || created > win.to) return;
    const rawRegion = getVal_(row, colIndex, 'region');
    const main = mainRegionForGs_(rawRegion);
    if (!main) return;
    const stage = String(getVal_(row, colIndex, 'current_stage') || '').trim();
    const closingReason = getVal_(row, colIndex, 'closing_reason');
    const leadClosingReason = getVal_(row, colIndex, 'lead_closing_reason');
    if (isOppOrAbove_(stage, closingReason, leadClosingReason)) return;
    if (!isOpenLead_(stage, closingReason, leadClosingReason)) return;

    const baselineEntry = lastSnapshotMap[leadId]; // per LEAD (email audit F18)
    const hint = overnightFollowupHintGs_(row, colIndex, now, baselineEntry);
    if (hint.indexOf('No comment added') === -1) return; // only the leads landing on the no-usable-comment branch

    rows.push([
      leadId,
      String(getVal_(row, colIndex, 'RM') || '').trim() || 'Unassigned',
      String(getVal_(row, colIndex, 'TL') || '').trim(),
      main,
      String(getVal_(row, colIndex, 'group_source') || '').trim(),
      stage,
      created,
      String(getVal_(row, colIndex, 'last_connect') || '').trim(),
      getVal_(row, colIndex, 'last_connect_time'),
      String(getVal_(row, colIndex, 'internal_status_comments') || '').trim(),
      String(getVal_(row, colIndex, 'stage_comments') || '').trim(),
    ]);
  });

  const sheetName = 'Debug_NoIssueLeads';
  let sheet = ss.getSheetByName(sheetName);
  if (sheet) { withRetry_(function () { ss.deleteSheet(sheet); }, 'delete old Debug_NoIssueLeads'); SpreadsheetApp.flush(); }
  sheet = withRetry_(function () { return ss.insertSheet(sheetName); }, 'insert Debug_NoIssueLeads');
  SpreadsheetApp.flush();
  withRetry_(function () {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }, 'write Debug_NoIssueLeads header');
  if (rows.length) withRetry_(function () { sheet.getRange(2, 1, rows.length, headers.length).setValues(rows); }, 'write Debug_NoIssueLeads rows');

  Logger.log('Wrote ' + rows.length + ' lead(s) with no owner-logged comment (today\'s overnight window) to the "' + sheetName + '" sheet tab — open it, review the last two columns\' real comment text, then File -> Download -> CSV if you want to export it.');
}

// ONE-OFF DIAGNOSTIC — run this from the function dropdown, then View →
// Logs (or Executions → click the run → View log) to see exactly why no
// 1pm follow-up went out today. Read-only: sends nothing, writes nothing.
// Walks the EXACT same logic sendOvernightFollowupEmails does, but logs
// every decision point instead of silently skipping, so it's possible to
// see which specific branch is producing "nothing to send" — no rows
// logged for today at all, a row with no stored recipient, or a region
// where every one of this morning's flagged leads has genuinely already
// resolved.
// NAMED WITHOUT A TRAILING UNDERSCORE ON PURPOSE, unlike every other
// helper in this file — Apps Script's editor treats a trailing underscore
// as "private" and silently omits it from the Run/Debug function dropdown
// (confirmed: none of this file's real _-suffixed helpers show up there
// either). Every other function meant to be run manually from the editor
// (setupOvernightEmailer, sendOvernightMorningEmailsNow, etc.) already
// follows this same no-underscore convention for exactly this reason.
function debugFollowupStatusNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const todayKey = istDayKeyGs_(now);
  Logger.log('=== debugFollowupStatusNow — today (IST) = ' + todayKey + ', run at ' + Utilities.formatDate(now, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss') + ' ===');

  const logSheet = ensureOvernightLogSheet_(ss);
  const lastRow = lastRowRetryGs_(logSheet);
  if (lastRow < 2) { Logger.log('Overnight_Log has NO rows at all (lastRow=' + lastRow + '). The 10am morning email has never logged anything in this sheet — check whether sendOvernightMorningEmails has ever run (Executions log).'); return; }

  const logRows = withRetry_(function () { return logSheet.getRange(2, 1, lastRow - 1, 9).getValues(); }, 'debug: read Overnight_Log');
  Logger.log('Overnight_Log has ' + logRows.length + ' total row(s). Last 3 rows\' date cells: ' +
    logRows.slice(-3).map(function (r) { const c = r[0]; return c instanceof Date ? istDayKeyGs_(c) + ' (Date)' : JSON.stringify(c) + ' (' + typeof c + ')'; }).join(', '));

  const todaysRuns = logRows.filter(function (r) {
    const cell = r[0];
    const key = cell instanceof Date ? istDayKeyGs_(cell) : String(cell);
    return key === todayKey;
  });
  Logger.log('Rows matching TODAY (' + todayKey + '): ' + todaysRuns.length);
  if (!todaysRuns.length) {
    Logger.log('No row in Overnight_Log is dated today. Either sendOvernightMorningEmails has not run yet today, or it ran but every region had zero overnight leads (nothing to log). Check Executions for sendOvernightMorningEmails\' most recent run.');
    return;
  }

  const { colIndex, dataRows } = readLeadsTab_(ss);
  const baselineMap = withRetry_(function () { return buildTodayCallBaselineGs_(ss, now); }, 'debug: buildTodayCallBaselineGs_');
  // Read-only: the existing AllIssues_Log only (never ensured/created here) — OE-04.
  const allIssuesLogForDebug = ss.getSheetByName(ALL_ISSUES_LOG_SHEET_);
  const checkpoint1Pending = allIssuesLogForDebug ? loadTodaysCheckpoint1PendingGs_(ss, now, allIssuesLogForDebug) : {};
  const byLeadId = {};
  dataRows.forEach(function (row) {
    const leadId = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (leadId) byLeadId[leadId] = row;
  });

  todaysRuns.forEach(function (run, idx) {
    const region = run[1];
    const threadId = run[2];
    const to = String(run[5] || '').trim();
    const cc = String(run[6] || '').trim();
    const subject = String(run[7] || '').trim();
    const followupSentAt = run[8];
    Logger.log('--- Row ' + (idx + 1) + '/' + todaysRuns.length + ': region=' + region + ', thread=' + threadId + ' ---');
    Logger.log('  stored to="' + to + '"  cc="' + cc + '"  subject="' + subject + '"' + (to ? '' : '  <<< EMPTY — this row predates the recipient-storing fix, or resolveRecipientEmailsForRegion_ returned nothing for it. sendOvernightFollowupEmails SKIPS this row entirely (see its own comment). Run backfillTodaysOvernightLogRecipientsNow to fix today\'s rows, or wait for tomorrow\'s fresh 10am run.'));
    Logger.log('  followup_sent_at=' + (followupSentAt ? JSON.stringify(followupSentAt) + '  <<< already sent today — sendOvernightFollowupEmails SKIPS this row entirely (Step 8/11 idempotency guard)' : '(blank — not yet sent, or a prior attempt failed and will be retried)'));

    let issueLog;
    try { issueLog = JSON.parse(run[3] || '[]'); } catch (e) { issueLog = []; }
    Logger.log('  issueLog: ' + issueLog.length + ' lead(s) flagged this morning: ' + issueLog.map(function (e) { return e.lead_id + '(' + e.issueLabel + ')'; }).join(', '));
    // OE-04 (audit 2026-10-13): the 13:00 job also replies for this morning's Checkpoint 1 (Section 2) — a row with nothing
    // flagged in Section 1 can still get a reply, so report that too.
    const pendingCp2 = checkpoint1Pending[checkpoint1PendingKeyGs_(region, to)];
    Logger.log('  Checkpoint 2 (Section 2): ' + (pendingCp2 ? pendingCp2.checkpoint1Entries.length + ' lead(s) from this morning\'s Checkpoint 1 still pending for this region + recipient — the 13:00 job re-checks these even if Section 1 is empty' : 'nothing pending for this region + recipient'));
    if (!issueLog.length) { Logger.log('  Nothing flagged in Section 1 this morning for this region' + (pendingCp2 ? ' — only Checkpoint 2 (above) can produce a reply.' : ' — correctly nothing to follow up on.')); return; }

    let resolvedCount = 0, unresolvedCount = 0;
    const detail = [];
    const rmNamesInLog = [];
    issueLog.forEach(function (entry) {
      const row = byLeadId[entry.lead_id];
      if (!row) { resolvedCount++; detail.push(entry.lead_id + ': resolved (no longer in sheet)'); return; }
      const rm = String(getVal_(row, colIndex, 'RM') || '').trim() || 'Unassigned';
      rmNamesInLog.push(rm);
      const stage = String(getVal_(row, colIndex, 'current_stage') || '').trim();
      const closingReason = getVal_(row, colIndex, 'closing_reason');
      const leadClosingReason = getVal_(row, colIndex, 'lead_closing_reason');
      if (isOppOrAbove_(stage, closingReason, leadClosingReason)) { resolvedCount++; detail.push(entry.lead_id + ' (RM: ' + rm + '): resolved (reached Opportunity+, stage="' + stage + '")'); return; }
      if (!isOpenLead_(stage, closingReason, leadClosingReason)) { resolvedCount++; detail.push(entry.lead_id + ' (RM: ' + rm + '): resolved (closed, stage="' + stage + '")'); return; }
      const flags = computeSlaFlags_(row, colIndex, now, baselineMap);
      if (flags[entry.issueKey]) {
        unresolvedCount++;
        detail.push(entry.lead_id + ' (RM: ' + rm + '): STILL UNRESOLVED (' + entry.issueLabel + ', stage="' + stage + '")');
      } else {
        resolvedCount++;
        detail.push(entry.lead_id + ' (RM: ' + rm + '): resolved (issue "' + entry.issueLabel + '" no longer flagged, stage="' + stage + '")');
      }
    });
    detail.forEach(function (d) { Logger.log('    ' + d); });
    Logger.log('  => resolved=' + resolvedCount + ', unresolved=' + unresolvedCount +
      (unresolvedCount > 0 && to ? '  -> a follow-up SHOULD send for this region' :
        unresolvedCount > 0 && !to ? '  -> would send, but SKIPPED because stored `to` is empty (see above)' :
        '  -> correctly nothing to send (everything already resolved)'));

    // When `to` is empty, show EXACTLY why recipient resolution comes up
    // short for this bucket's RM(s) — same call resolveRecipientEmailsForRegion_
    // (and backfillTodaysOvernightLogRecipientsNow) makes, but logging the
    // per-RM chain/email lookup instead of just a pass/fail count, so it's
    // obvious which specific manager needs an email filled into
    // Manager_Directory (or which region needs a Region_Recipients
    // fallback) rather than just knowing "something's missing."
    if (!to && rmNamesInLog.length) {
      const uniqueRms = Array.from(new Set(rmNamesInLog));
      const hierarchyData = withRetry_(function () { return loadRmHierarchyAndEmails_(ss); }, 'debug: loadRmHierarchyAndEmails_');
      Logger.log('  Recipient resolution trace for ' + region + ' (RMs from this row\'s issueLog: ' + uniqueRms.join(', ') + '):');
      uniqueRms.forEach(function (rmName) {
        // lookupRmChain_ (RmHierarchy.gs) — same exact-then-role-suffix-
        // stripped fallback the real resolution uses, so this trace can
        // never disagree with what a real send would actually do.
        const chain = lookupRmChain_(hierarchyData.byRmNameLower, rmName);
        if (!chain) { Logger.log('    ' + rmName + ': NOT FOUND in RM_Hierarchy at all (even after trying with a trailing role/position suffix stripped) — this RM\'s row is missing there entirely.'); return; }
        if (chain.excluded) { Logger.log('    ' + rmName + ': found in RM_Hierarchy but marked Excluded.'); return; }
        // Mirrors resolveRecipientBucketsForRms_ (RmHierarchy.gs) exactly.
        const primaryName = chain.tl || chain.tm || chain.rh || chain.ch || '';
        if (!primaryName) { Logger.log('    ' + rmName + ': found in RM_Hierarchy, but has no TL/TM/RH/CH on record at all.'); return; }
        const primaryEmail = managerEmailByNameGs_(hierarchyData.emailByManagerNameLower, primaryName);
        if (!primaryEmail) { Logger.log('    ' + rmName + ': reports to "' + primaryName + '", but that manager has NO EMAIL in Manager_Directory yet — fill it in there to fix this.'); return; }
        // A CH-tier primary is a NORMAL bucket recipient now (per
        // explicit correction) — chLevelRms is reserved for someone AT
        // leadership/CH level THEMSELVES personally holding the lead,
        // not an ordinary RM whose chain merely resolves up to one. So
        // this always resolves fine and should NOT be the reason this
        // row is unresolved.
        Logger.log('    ' + rmName + ': resolves fine (-> ' + primaryName + ' <' + primaryEmail + '>) - should NOT be the reason this row is unresolved; re-check the output of backfillTodaysOvernightLogRecipientsNow for this region.');
      });
      const legacy = loadRegionRecipients_(ss)[region];
      Logger.log('  Region_Recipients fallback for ' + region + ': ' + (legacy ? ('to="' + legacy.to + '" cc="' + legacy.cc + '"') : 'not configured (blank)'));
    }
  });
  Logger.log('=== end debugFollowupStatusNow ===');
}
