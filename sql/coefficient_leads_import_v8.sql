/*
 * ==============================================================================
 * LEAD PERFORMANCE & HISTORY REPORT  —  v8 (2026-12-22 DRAFT: + wasted-lead columns; v7: visit / opp intent reasons; v6: pipeline leads, visits, presales, call-quality areas)
 * ==============================================================================
 * NOTE: no Coefficient parameter tokens (double-curly-brace syntax) anywhere in
 * this text, comments included.
 *
 * The 37 v1-v5 columns are unchanged (same names, same order); v6 adds 25 at the END; v7 adds 2 more at the END;
 * v8 adds 7 more at the END (73 in all) and two new kinds of row.
 *
 * WHAT CHANGED FROM v7 (v8, 2026-12-22, DRAFT - not yet in Coefficient; plan: Presales Team/WASTED_LEADS_PLAN.md)
 *  !! DEPLOY ORDER: the Apps Script + dashboard change that reads ONLY row_scope '7 days' rows (Core.gs
 *  !! splitPipelineRowsGs_, js/core-fetch-and-render.js, CycleReport.gs) must be LIVE before this query goes into
 *  !! Coefficient. Before it, readers dropped only 'Pipeline' rows, so the new rows would reach today's emails.
 *  A. NEW ROWS (row_scope):
 *    'Unassigned' - a CRM lead from a digital source (sources.digital = 1), created in the last 7 days (incl. today,
 *                   UNOWNED_DAYS), open (no closing reason; stage not Booked / Cancel / Closed), with NO current
 *                   assignment (leads.assign_id), NO presales RM (leads.presale_rm_id) and NO active claim
 *                   (lead_claims.deleted_at IS NULL). Whole company, not only the team. RM blank; region from the
 *                   project. last_connect_time = newest status-history entry; call / visit columns blank or 0.
 *                   Accountable person: the A1 of the lead's region (region -> A1 map kept in the sheet).
 *    'Meta pool'  - a Meta form lead (fb_ad_leads) from the last 7 days that never became a CRM lead (lead_id IS
 *                   NULL, not deleted) and is still waiting: is_added 0 = not processed, 77 = waiting in the
 *                   auto-call queue (codes from the CRM source: calling.service.js, fbAdLead.service.js,
 *                   report.service.js; 78 lead created, 2 duplicate, 3 invalid number, 4 blacklisted are left out).
 *                   Agency campaigns are INCLUDED (owner choice 22 Dec: all digital sources). lead_id is BLANK on
 *                   these rows - pool_id carries the fb_ad_leads id. Checked 22 Dec: unprocessed pool leads have
 *                   no project, so their region is 'Unassigned' and pool_campaign is the only clue to it.
 *                   PRIVACY: no customer name, phone, e-mail or form answer is read - only id, is_added, lead_id,
 *                   project_id, platform, campaign_name, created_at, deleted_at.
 *  B. NEW COLUMNS (at the end, after opp_intent_reason):
 *    current_stage_at   - when the lead entered its CURRENT stage (object_stages row of leads.lead_stage_id).
 *                         opp_at is the FIRST Opportunity; this is "time in the stage it is in now".
 *    is_digital         - Yes / No from sources.digital (checked 22 Dec: Agency, Clone, google, meta, portal,
 *                         webengage and most sms / homesfy / magnet sources are digital = 1).
 *    first_assigned_at  - the first time ANYONE got the lead: earliest assign_leads or lead_claims row, any
 *                         user, deleted rows included. lead_created_at -> first_assigned_at is the TL's (A1's)
 *                         share of a Not Updated wait; first_assigned_at -> now is the RM's.
 *    is_primary_row     - Yes on exactly one row per lead (open row first, then the newest assignment), so
 *                         checks can count leads, not lead x RM rows. A lead claimed by two RMs in 7 days, or
 *                         reaching the tab twice, has one Yes. A lead that is Unassigned now but had a claim
 *                         released this week: its Unassigned row is the Yes.
 *    pool_id / pool_status / pool_campaign - Meta pool rows only (fb_ad_leads id; 'Not processed' or
 *                         'In auto-call queue'; campaign name, first 200 chars). Blank on every other row.
 *  TESTED 2026-12-22 in Metabase (DBReplica-homesfy), read-only, counts only, FULL windows (7 days / 30 days),
 *  on the v7 lead selection with the four new columns (the v7 columns themselves are unchanged):
 *    7 days: 7,378 rows, 5,101 leads, is_primary_row Yes 5,101; Pipeline: 2,145 rows = 2,145 leads, Yes 2,145.
 *    current_stage_at and first_assigned_at filled on every row; never before lead_created_at; first_assigned_at
 *    never after lead_assigned_at. is_digital Yes on 6,842 / 7,378 and 1,857 / 2,145.
 *    Average wait from creation to first owner: 98 min (7-day rows), 87 min (Pipeline rows).
 *    first_owner adds roughly 10 s to the run (grouped join; a correlated-subquery form added ~17 s).
 *
 * WHAT CHANGED FROM v6 (v7, 2026-12-17, owner request: "why these leads were considered opp or visit intent")
 *  visit_intent_reason / opp_intent_reason - from the SAME newest transcribed call as last_visit_intent /
 *  last_opp_intent. Each call's intent JSON carries two AI verdicts: $.jev.intent (true/false, no reason)
 *  and $.ollama {intent, reason} (on ~78% of calls, checked 17 Dec on the newest 2,000 phone calls).
 *  OWNER CHOICE (2026-12-17): last_visit_intent / last_opp_intent now come from the reasoning AI
 *  ($.ollama.intent) when it gave a verdict, else from $.jev.intent as in v5/v6 - so the Yes/No always
 *  matches its reason. The reason column reads "<verdict>: <reason>", e.g. "Yes: ...". Blank when the
 *  newest call has no ollama verdict. First 500 chars; line breaks and pipes removed.
 *  NOTE: the reason is AI text about the call and can mention the customer, like call_transcripts already does.
 *  TESTED 2026-12-17 in Metabase (DBReplica-homesfy), read-only, aggregates only, windows cut to today / 1 day:
 *  1,040 rows; visit intent on 409, visit reason on 355; opp intent on 377, opp reason on 323; longest reason 280 chars.
 *  The two AIs differ more on visit (jev Yes 27 vs ollama Yes 58) than on opp (196 vs 200; 10 rows disagree).
 *  RE-TESTED after the owner choice (same windows): 1,042 rows; visit intent 412 (Yes 58), opp intent 380 (Yes 202);
 *  0 rows where the Yes/No differs from the verdict at the start of its reason.
 * The Apps Script and dashboard readers find columns by header name, so they need no change.
 *
 * WHAT CHANGED FROM v5 (v6, 2026-12-17, DRAFT - not yet in Coefficient)
 *  A. MORE ROWS - "Pipeline" leads. Besides the 7-day rows (unchanged), the team's
 *     open leads whose CURRENT stage is Opportunity / Decision Delayed / Pipeline /
 *     Gross EOI (stage ids 3, 4, 5, 6, 15) and who ENTERED that stage in the last
 *     30 days (PIPELINE_DAYS below), whatever their assignment date. Owner = the
 *     active claim (lead_claims.deleted_at IS NULL) if any, else the current
 *     assignment (leads.assign_id). Checked 17 Dec: most claimed leads have NO
 *     assign_id (1,539 of 1,896 claims in 3 days), so claims need their own branch.
 *     Without the 30-day limit this is ~7,700 Opportunity leads, many years old.
 *     Pipeline rows are never "open" for the SLA rules (isOpenLead_ is false at
 *     Opportunity+), so the 10:00 / 13:00 / 17:00 issue emails do not change.
 *     Pipeline rows leave call_transcripts blank to keep the sheet small.
 *     New column row_scope = '7 days' or 'Pipeline' so any reader can tell them apart.
 *  B. Visits (internal_status_history.internal_status_id -> lead_internal_status).
 *     Checked 17 Dec on 30 days of rows: action_date is filled on every visit row;
 *     on "... Arranged" rows it is the PLANNED visit date (607 of 705 in the future),
 *     on "... Done" rows the date it happened; followup_date = next follow-up.
 *       last_visit_status, last_visit_status_at, last_visit_date,
 *       first_visit_done_at, visits_done
 *  C. Presales / sales.
 *       is_presale_lead (leads.is_presale), presale_rm (leads.presale_rm_id),
 *       sales_handover_at - first assignment to the row's RM when that RM is not the
 *                           presales RM (blank for presales-held or never-presales leads),
 *       handover_vs_visit - 'Before visit' / 'After visit' / blank
 *  D. Follow-up and history.
 *       next_followup_at (followup_date on the NEWEST status row - leads.followup_date is
 *       empty on every lead, checked 17 Dec on 6,735 leads), was_reopened (Reopen stage 16 ever),
 *       was_reactivated (assign_leads type 'reactivation' ever), repeat_enquiries
 *       (duplicate_leads rows)
 *  E. Call quality by area - average over the lead's scored calls, 1-5, read BY TYPE
 *     with JSON_TABLE (not by array position: 15 of ~2,950 calls in 7 days had 9 scores).
 *       q_opening, q_profiling_pitch, q_objection_handling, q_engagement, q_next_step,
 *       q_requirement, q_tone, q_confidence, q_clarity, q_client
 *     plus low_quality_calls (calls with quality under 2/5),
 *       last_call_weakest_area (lowest area on the newest scored call),
 *       last_call_coaching (actionable_coaching.areas_for_improvement of the newest call
 *                           that has it, items joined with ' ; ', first 1,000 chars).
 *     The scores' own 'reason' text is NOT imported: it quotes customers by name.
 *
 * TESTED 2026-12-17 in Metabase (DBReplica-homesfy), read-only, aggregates only:
 *  - EXPLAIN of the full query: OK (every table and column resolves).
 *  - Full run with the 7-day window cut to today: 4 s; every new column fills.
 *  - Pipeline window at 30 days: 2,968 Pipeline rows (vs ~640 7-day rows for one day).
 *    7-day rows are a few thousand, so the sheet grows by roughly 3,000 rows.
 *  - FIX 2026-12-17 after the first Coefficient refresh: tx_weak no longer joins tx_r (that join
 *    blanked last_call_summary / last_visit_intent / last_opp_intent / call_transcripts on every row
 *    at full size, though not on small test windows).
 *  - The FULL query passes Metabase's 60 s gateway limit, so it could not be timed
 *    there; time the first Coefficient refresh. If it is too slow, lower PIPELINE_DAYS.
 *
 * WHAT CHANGED FROM v4 (v5, 2026-12-12, owner request)
 *  Eight columns added at the end, from the AI call transcripts (Metabase db 3):
 *  engage.device_call_transcripts (phone calls, via device_call_logs.id) and
 *  engage.call_detail_transcripts (dialer calls, via call_details.id -> call_logs).
 *  Joined through call ids only - no phone column is read or joined.
 *    calls_transcribed  - transcribed calls on the lead, whole life
 *    calls_scored       - of those, calls with AI quality scores
 *    call_quality_avg   - average call quality, 1-5 (each call = mean of its filled-in 1-5 scores:
 *                         opening, profiling/pitch, objection handling, engagement, next step,
 *                         requirement, tone, confidence, clarity, client)
 *    last_call_quality  - quality of the newest scored call
 *    last_call_summary  - AI summary of the newest transcribed call (first 2,000 chars)
 *    last_visit_intent / last_opp_intent - Yes / No from the newest transcribed call
 *    call_transcripts   - every transcript, NEWEST FIRST, one per call:
 *                         "2026-12-11 14:05 Phone RM Name [quality 2.6/5]: text || ..."
 *                         capped at 45,000 chars (Sheets' cell limit is 50,000), so the oldest
 *                         calls drop off a very long list. Built with JSON_ARRAYAGG, not
 *                         GROUP_CONCAT, because the server cuts GROUP_CONCAT at 5,120 chars.
 *                         Double quotes become ' and backslashes / so the JSON wrapper strips cleanly.
 *
 * WHAT CHANGED FROM v3 (v4, 2026-11-25)
 *  `region` came from the OWNER's CRM profile first, the project only as a
 *  fallback. A lead parked on a system account (CRM role "Admin", e.g. user
 *  5001 "Mukesh Mishra Admin", profile region Thane) was therefore labelled
 *  with that account's region, whatever the project: lead 2282761 (Purva Star
 *  Reach Kochi, Bangalore 1) was emailed as Thane on 24 Nov. Now, when the
 *  owner's role is Admin, `region` comes from the PROJECT first. Every other
 *  lead is unchanged. rm_region still shows the owner's own profile region.
 *
 * WHAT CHANGED FROM v2 (v3, 2026-11-20)
 *  Each status entry now carries the call status the RM picked in the CRM, in
 *  square brackets before the comment:
 *      "Name: [Busy] Talking to someone else - 2026-11-18 11:16"
 *      "Name: [Ringing] - 2026-11-19 10:43"          (call logged with no comment)
 *  24% of status entries (30 days to 20 Nov) have a call status but no comment;
 *  without the status those calls were invisible to the follow-up logic, and a
 *  note like "Talking to someone else" (status Busy) read as a conversation.
 *  Statuses: Ringing, Busy, Call Declined, Not Reachable, Followup Missed,
 *  Invalid No (not reached / stop) and Call Connected, Connected On Whatsapp
 *  (a real conversation). Entries with no status keep the v2 shape.
 *  last_comment / last_connect / last_connect_time are unchanged.
 *  Readers that understand the bracket: FollowupEngine.gs (emails) and
 *  js/core-outcome-engine.js (dashboard), both able to read v2 too.
 *  Newest 50 entries per lead (was 60) so the longer entries still fit the
 *  server's 5120-char group_concat_max_len.
 *
 * WHAT CHANGED FROM v1 (all checked on Metabase, 20 Nov 2026)
 *  1. internal_status_comments is built the SAME way for claimed and directly
 *     assigned leads: "Name: comment - YYYY-MM-DD HH:MM", oldest first.
 *     v1's direct branch used ish.action_date, which is NULL on 98.6% of status
 *     rows, and had no name — so every directly assigned lead reached the sheet
 *     as "comment -  | comment - ", newest first, unparseable by the SLA engine.
 *  2. last_comment / last_connect / last_connect_time come from the NEWEST
 *     status row. v1 selected them un-aggregated inside a GROUP BY, so MySQL
 *     returned an arbitrary (in practice the oldest) row — they froze at the
 *     first call.
 *  3. Directly assigned leads: only the CURRENT assignment (al.id = l.assign_id).
 *     v1 joined every assign_leads row, so 1,059 of 4,297 rows (25%) were
 *     copies for RMs the lead had already been moved away from.
 *  4. Directly assigned leads are windowed on the ASSIGNMENT date, like claims.
 *     v1 windowed on lead creation, so 1,487 older leads reassigned to the team
 *     this week were missing.
 *  5. Status history, stage history and call stats are aggregated per lead in
 *     their own CTEs (no row fan-out across ish x os x claims).
 *  6. Calls are counted per LEAD (device_call_logs.lead_id), over the lead's
 *     whole life; v1 counted device calls per client, only on the client's
 *     newest lead, and only inside the 7-day window.
 *  7. Comment text has line breaks and "|" removed so one comment can never
 *     split into two entries; stage dates are HH:MM (v1 had :SS, which the
 *     parser rejects).
 *  8. The region-parent exclusion keeps leads with no project region
 *     (v1's NOT IN silently dropped NULLs).
 * ==============================================================================
 */

WITH RECURSIVE TeamCTE AS (
    SELECT child_id, parent_id, 1 AS level
    FROM team_mappings
    WHERE parent_id = 5022 AND deleted_at IS NULL
    UNION ALL
    SELECT t.child_id, t.parent_id, r.level + 1
    FROM team_mappings t
    JOIN TeamCTE r ON t.parent_id = r.child_id
    WHERE r.level < 15 AND t.deleted_at IS NULL
),
FilterTeam AS (
    SELECT child_id FROM TeamCTE
    UNION
    SELECT 35083
),

-- Claims by the team made in the last 7 days (incl. today)
claimed AS (
    SELECT lc.id AS claim_id, lc.lead_id, lc.user_id AS userid,
           lc.created_at AS lead_assigned_at, lc.deleted_at AS lead_closed_at,
           lc.closing_reason AS lead_closing_reason, lc.comment AS lead_closing_comment,
           lc.updated_at AS closing_updated_at
    FROM lead_claims lc
    JOIN leads l ON l.id = lc.lead_id AND l.deleted_at IS NULL
    WHERE lc.user_id IN (SELECT child_id FROM FilterTeam)
      AND lc.created_at >= CURDATE() - INTERVAL 6 DAY
      AND lc.created_at <  CURDATE() + INTERVAL 1 DAY
),

-- Current assignment to the team made in the last 7 days, not already a claim above
assigned AS (
    SELECT al.lead_id, al.assign_to AS userid, al.created_at AS lead_assigned_at
    FROM assign_leads al
    JOIN leads l ON l.id = al.lead_id AND l.assign_id = al.id AND l.deleted_at IS NULL
    WHERE al.assign_to IN (SELECT child_id FROM FilterTeam)
      AND al.deleted_at IS NULL
      AND al.created_at >= CURDATE() - INTERVAL 6 DAY
      AND al.created_at <  CURDATE() + INTERVAL 1 DAY
      AND NOT EXISTS (SELECT 1 FROM claimed c WHERE c.lead_id = al.lead_id)
),

scope7 AS (
    SELECT lead_id FROM claimed
    UNION
    SELECT lead_id FROM assigned
),

-- v6: Pipeline leads - current stage Opportunity+ entered in the last 30 days (PIPELINE_DAYS),
-- not already a 7-day row. Owner = active claim first, else the current assignment.
pipe_leads AS (
    SELECT l.id AS lead_id, curr.created_at AS stage_at
    FROM leads l
    JOIN object_stages curr ON curr.id = l.lead_stage_id
    WHERE l.deleted_at IS NULL
      AND l.closing_reason IS NULL
      AND curr.stage_id IN (3, 4, 5, 6, 15)
      AND curr.created_at >= CURDATE() - INTERVAL 30 DAY          -- PIPELINE_DAYS
      AND NOT EXISTS (SELECT 1 FROM scope7 s7 WHERE s7.lead_id = l.id)
),
pipe_claimed AS (
    SELECT lc.lead_id, lc.user_id AS userid, lc.created_at AS lead_assigned_at,
           lc.closing_reason AS lead_closing_reason, lc.comment AS lead_closing_comment,
           lc.updated_at AS closing_updated_at,
           ROW_NUMBER() OVER (PARTITION BY lc.lead_id ORDER BY lc.created_at DESC, lc.id DESC) AS rn
    FROM lead_claims lc
    JOIN pipe_leads pl ON pl.lead_id = lc.lead_id
    WHERE lc.deleted_at IS NULL
      AND lc.user_id IN (SELECT child_id FROM FilterTeam)
),
pipe_assigned AS (
    SELECT al.lead_id, al.assign_to AS userid, al.created_at AS lead_assigned_at
    FROM pipe_leads pl
    JOIN leads l ON l.id = pl.lead_id
    JOIN assign_leads al ON al.id = l.assign_id AND al.deleted_at IS NULL
    WHERE al.assign_to IN (SELECT child_id FROM FilterTeam)
      AND NOT EXISTS (SELECT 1 FROM pipe_claimed pc WHERE pc.lead_id = pl.lead_id AND pc.rn = 1)
),

scope AS (
    SELECT lead_id FROM scope7
    UNION
    SELECT lead_id FROM pipe_claimed WHERE rn = 1
    UNION
    SELECT lead_id FROM pipe_assigned
),

-- Status history: one row per lead, full log + newest entry
ish_ranked AS (
    SELECT h.lead_id, h.id, h.created_at, h.calling_status, cst.name AS call_status_name, h.followup_date,
           TRIM(REPLACE(REPLACE(REPLACE(COALESCE(h.comment, ''), '\r', ' '), '\n', ' '), '|', '/')) AS comment_clean,
           COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), 'Unknown') AS by_name,
           ROW_NUMBER() OVER (PARTITION BY h.lead_id ORDER BY h.created_at DESC, h.id DESC) AS rn
    FROM internal_status_history h
    JOIN scope s ON s.lead_id = h.lead_id
    LEFT JOIN users u ON u.id = COALESCE(h.created_by, h.user_id)
    LEFT JOIN calling_status cst ON cst.id = h.calling_status
    WHERE h.deleted_at IS NULL
),
ish_agg AS (
    SELECT lead_id,
           GROUP_CONCAT(CONCAT(by_name, ': ',
                               CASE WHEN call_status_name IS NULL THEN comment_clean
                                    WHEN comment_clean = '' THEN CONCAT('[', call_status_name, ']')
                                    ELSE CONCAT('[', call_status_name, '] ', comment_clean) END,
                               ' - ', DATE_FORMAT(created_at, '%Y-%m-%d %H:%i'))
                        ORDER BY created_at, id SEPARATOR ' | ') AS internal_status_comments
    FROM ish_ranked
    WHERE rn <= 50   -- newest 50 entries: the server's group_concat_max_len is 5120 chars, and an
                     -- oldest-first list that overflows would lose the NEWEST entries, not the oldest
    GROUP BY lead_id
),
ish_last AS (
    SELECT r.lead_id, r.created_at AS last_connect_time, r.comment_clean AS last_comment, cs.name AS last_connect,
           r.followup_date AS next_followup_at   -- v6
    FROM ish_ranked r
    LEFT JOIN calling_status cs ON cs.id = r.calling_status
    WHERE r.rn = 1
),

-- Stage history: one row per lead
stage_agg AS (
    SELECT os.object_id AS lead_id,
           GROUP_CONCAT(CONCAT(COALESCE(NULLIF(TRIM(CONCAT(COALESCE(ua.first_name, ''), ' ', COALESCE(ua.last_name, ''))), ''), 'Unknown'), ': ',
                               st.name,
                               CASE WHEN TRIM(COALESCE(os.comments, '')) <> ''
                                    THEN CONCAT(' / ', TRIM(REPLACE(REPLACE(REPLACE(os.comments, '\r', ' '), '\n', ' '), '|', '/')))
                                    ELSE '' END,
                               ' - ', DATE_FORMAT(os.created_at, '%Y-%m-%d %H:%i'))
                        ORDER BY os.id SEPARATOR ' | ') AS stage_comments,
           MIN(CASE WHEN os.stage_id = 3 THEN os.created_at END) AS opp_at
    FROM object_stages os
    JOIN scope s ON s.lead_id = os.object_id
    LEFT JOIN users ua ON ua.id = os.user_id
    LEFT JOIN stages st ON st.id = os.stage_id
    WHERE os.deleted_at IS NULL
    GROUP BY os.object_id
),

-- Calls per lead, whole life of the lead
crm_calls AS (
    SELECT cl.object_id AS lead_id,
           COUNT(DISTINCT cl.id) AS attempts,
           COUNT(DISTINCT CASE WHEN cd.conversation_duration > 0 THEN cl.id END) AS connected,
           COALESCE(SUM(cd.conversation_duration), 0) AS talk
    FROM engage.call_logs cl
    JOIN scope s ON s.lead_id = cl.object_id
    LEFT JOIN engage.call_details cd ON cd.call_log_id = cl.id
    WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL
    GROUP BY cl.object_id
),
device_calls AS (
    SELECT d.lead_id,
           COUNT(*) AS attempts,
           SUM(d.duration > 0) AS connected,
           COALESCE(SUM(d.duration), 0) AS talk
    FROM engage.device_call_logs d
    JOIN scope s ON s.lead_id = d.lead_id
    WHERE d.deleted_at IS NULL AND d.call_type = 'Outgoing'
    GROUP BY d.lead_id
),

-- v5: AI call transcripts + quality, one row per transcribed call
tx_calls AS (
    SELECT d.lead_id, d.call_date_time AS call_at, d.user_id, 'Phone' AS via,
           t.indic_transcript AS tx, t.summary, t.scores, t.visit_intent, t.opp_intent,
           CONCAT('P', d.id) AS call_key, t.actionable_coaching AS coach
    FROM engage.device_call_logs d
    JOIN scope s ON s.lead_id = d.lead_id
    JOIN engage.device_call_transcripts t ON t.device_call_log_id = d.id
    WHERE d.deleted_at IS NULL
    UNION ALL
    SELECT cl.object_id, cd.created_at, cd.user_id, 'Dialer',
           COALESCE(t.indic_transcript, t.sarvam_transcripts), t.summary, t.scores, t.visit_intent, t.opp_intent,
           CONCAT('D', cd.id), t.actionable_coaching
    FROM engage.call_logs cl
    JOIN scope s ON s.lead_id = cl.object_id
    JOIN engage.call_details cd ON cd.call_log_id = cl.id
    JOIN engage.call_detail_transcripts t ON t.call_detail_id = cd.id
    WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL
),
tx_q AS (
    SELECT x.lead_id, x.call_at, x.call_key, x.summary, x.visit_intent, x.opp_intent,
           COALESCE(NULLIF(TRIM(CONCAT(COALESCE(ux.first_name, ''), ' ', COALESCE(ux.last_name, ''))), ''), 'Unknown') AS by_name, x.via, x.tx,
           -- call quality = mean of the call's scores that are filled in (1-5); a blank or 0 score is "not scored"
           CASE WHEN JSON_VALID(x.scores) AND JSON_TYPE(x.scores) = 'ARRAY' THEN ROUND((
                  GREATEST(COALESCE(CAST(JSON_EXTRACT(x.scores, '$[0].score') AS DECIMAL(6,2)), 0), 0)
                + GREATEST(COALESCE(CAST(JSON_EXTRACT(x.scores, '$[1].score') AS DECIMAL(6,2)), 0), 0)
                + GREATEST(COALESCE(CAST(JSON_EXTRACT(x.scores, '$[2].score') AS DECIMAL(6,2)), 0), 0)
                + GREATEST(COALESCE(CAST(JSON_EXTRACT(x.scores, '$[3].score') AS DECIMAL(6,2)), 0), 0)
                + GREATEST(COALESCE(CAST(JSON_EXTRACT(x.scores, '$[4].score') AS DECIMAL(6,2)), 0), 0)
                + GREATEST(COALESCE(CAST(JSON_EXTRACT(x.scores, '$[5].score') AS DECIMAL(6,2)), 0), 0)
                + GREATEST(COALESCE(CAST(JSON_EXTRACT(x.scores, '$[6].score') AS DECIMAL(6,2)), 0), 0)
                + GREATEST(COALESCE(CAST(JSON_EXTRACT(x.scores, '$[7].score') AS DECIMAL(6,2)), 0), 0)
                + GREATEST(COALESCE(CAST(JSON_EXTRACT(x.scores, '$[8].score') AS DECIMAL(6,2)), 0), 0)
                + GREATEST(COALESCE(CAST(JSON_EXTRACT(x.scores, '$[9].score') AS DECIMAL(6,2)), 0), 0)
                ) / NULLIF(
                  (COALESCE(CAST(JSON_EXTRACT(x.scores, '$[0].score') AS DECIMAL(6,2)), 0) > 0)
                + (COALESCE(CAST(JSON_EXTRACT(x.scores, '$[1].score') AS DECIMAL(6,2)), 0) > 0)
                + (COALESCE(CAST(JSON_EXTRACT(x.scores, '$[2].score') AS DECIMAL(6,2)), 0) > 0)
                + (COALESCE(CAST(JSON_EXTRACT(x.scores, '$[3].score') AS DECIMAL(6,2)), 0) > 0)
                + (COALESCE(CAST(JSON_EXTRACT(x.scores, '$[4].score') AS DECIMAL(6,2)), 0) > 0)
                + (COALESCE(CAST(JSON_EXTRACT(x.scores, '$[5].score') AS DECIMAL(6,2)), 0) > 0)
                + (COALESCE(CAST(JSON_EXTRACT(x.scores, '$[6].score') AS DECIMAL(6,2)), 0) > 0)
                + (COALESCE(CAST(JSON_EXTRACT(x.scores, '$[7].score') AS DECIMAL(6,2)), 0) > 0)
                + (COALESCE(CAST(JSON_EXTRACT(x.scores, '$[8].score') AS DECIMAL(6,2)), 0) > 0)
                + (COALESCE(CAST(JSON_EXTRACT(x.scores, '$[9].score') AS DECIMAL(6,2)), 0) > 0)
                , 0), 2) END AS q
    FROM tx_calls x
    LEFT JOIN users ux ON ux.id = x.user_id
),
tx_r AS (
    SELECT q.*,
           ROW_NUMBER() OVER (PARTITION BY q.lead_id ORDER BY q.call_at DESC) AS rn,
           ROW_NUMBER() OVER (PARTITION BY q.lead_id, (q.q IS NULL) ORDER BY q.call_at DESC) AS rq,
           JSON_ARRAYAGG(TRIM(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
               CONCAT(DATE_FORMAT(q.call_at, '%Y-%m-%d %H:%i'), ' ', q.via, ' ', q.by_name,
                      CASE WHEN q.q IS NOT NULL THEN CONCAT(' [quality ', q.q, '/5]') ELSE '' END, ': ', COALESCE(q.tx, '')),
               '\r', ' '), '\n', ' '), CHAR(9), ' '), '|', '/'), '"', ''''), '\\', '/')))
               OVER (PARTITION BY q.lead_id ORDER BY q.call_at DESC ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS arr
    FROM tx_q q
),
tx_agg AS (
    SELECT lead_id, COUNT(*) AS calls_transcribed, COUNT(q) AS calls_scored, ROUND(AVG(q), 2) AS call_quality_avg
    FROM tx_r
    GROUP BY lead_id
),
tx_last AS (
    SELECT lead_id,
           LEFT(TRIM(REPLACE(REPLACE(REPLACE(COALESCE(summary, ''), '\r', ' '), '\n', ' '), '|', '/')), 2000) AS last_call_summary,
           -- v7: the reasoning AI ($.ollama) when it gave a verdict, else the yes/no AI ($.jev) as before
           CASE WHEN JSON_VALID(visit_intent) THEN CASE COALESCE(JSON_UNQUOTE(JSON_EXTRACT(visit_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(visit_intent, '$.jev.intent'))) WHEN 'true' THEN 'Yes' WHEN 'false' THEN 'No' END END AS last_visit_intent,
           -- v7: the reasoning AI ($.ollama) when it gave a verdict, else the yes/no AI ($.jev) as before
           CASE WHEN JSON_VALID(opp_intent) THEN CASE COALESCE(JSON_UNQUOTE(JSON_EXTRACT(opp_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(opp_intent, '$.jev.intent'))) WHEN 'true' THEN 'Yes' WHEN 'false' THEN 'No' END END AS last_opp_intent,
           -- v7: the reasoning AI's verdict + reason (see header)
           CASE WHEN JSON_VALID(visit_intent) AND JSON_EXTRACT(visit_intent, '$.ollama.reason') IS NOT NULL THEN
                LEFT(TRIM(REPLACE(REPLACE(REPLACE(CONCAT(
                    CASE JSON_UNQUOTE(JSON_EXTRACT(visit_intent, '$.ollama.intent')) WHEN 'true' THEN 'Yes' WHEN 'false' THEN 'No' ELSE '?' END, ': ',
                    JSON_UNQUOTE(JSON_EXTRACT(visit_intent, '$.ollama.reason'))), '\r', ' '), '\n', ' '), '|', '/')), 500) END AS visit_intent_reason,
           CASE WHEN JSON_VALID(opp_intent) AND JSON_EXTRACT(opp_intent, '$.ollama.reason') IS NOT NULL THEN
                LEFT(TRIM(REPLACE(REPLACE(REPLACE(CONCAT(
                    CASE JSON_UNQUOTE(JSON_EXTRACT(opp_intent, '$.ollama.intent')) WHEN 'true' THEN 'Yes' WHEN 'false' THEN 'No' ELSE '?' END, ': ',
                    JSON_UNQUOTE(JSON_EXTRACT(opp_intent, '$.ollama.reason'))), '\r', ' '), '\n', ' '), '|', '/')), 500) END AS opp_intent_reason,
           LEFT(REPLACE(SUBSTRING(CAST(arr AS CHAR), 3, CHAR_LENGTH(CAST(arr AS CHAR)) - 4), '", "', ' || '), 45000) AS call_transcripts
    FROM tx_r
    WHERE rn = 1
),
tx_lastq AS (
    SELECT lead_id, q AS last_call_quality FROM tx_r WHERE rq = 1 AND q IS NOT NULL
),
-- v6: call quality by area, read by type (not by array position)
tx_area AS (
    SELECT x.lead_id, x.call_key, x.call_at, jt.type, jt.score
    FROM tx_calls x,
         JSON_TABLE(CASE WHEN JSON_VALID(x.scores) AND JSON_TYPE(x.scores) = 'ARRAY' THEN x.scores ELSE '[]' END,
                    '$[*]' COLUMNS (type VARCHAR(64) PATH '$.type', score DECIMAL(6,2) PATH '$.score')) jt
    WHERE jt.score > 0
),
tx_area_agg AS (
    SELECT lead_id,
           ROUND(AVG(CASE WHEN type = 'call_opening_cordiality'              THEN score END), 2) AS q_opening,
           ROUND(AVG(CASE WHEN type = 'client_profiling_pitch'               THEN score END), 2) AS q_profiling_pitch,
           ROUND(AVG(CASE WHEN type = 'objection_handling_subject_knowledge' THEN score END), 2) AS q_objection_handling,
           ROUND(AVG(CASE WHEN type = 'client_engagement'                    THEN score END), 2) AS q_engagement,
           ROUND(AVG(CASE WHEN type = 'cta_next_step'                        THEN score END), 2) AS q_next_step,
           ROUND(AVG(CASE WHEN type = 'addressed_requirement'                THEN score END), 2) AS q_requirement,
           ROUND(AVG(CASE WHEN type = 'tone'                                 THEN score END), 2) AS q_tone,
           ROUND(AVG(CASE WHEN type = 'confidence'                           THEN score END), 2) AS q_confidence,
           ROUND(AVG(CASE WHEN type = 'clarity'                              THEN score END), 2) AS q_clarity,
           ROUND(AVG(CASE WHEN type = 'client'                               THEN score END), 2) AS q_client
    FROM tx_area
    GROUP BY lead_id
),
tx_low AS (
    SELECT lead_id, SUM(q < 2) AS low_quality_calls FROM tx_q WHERE q IS NOT NULL GROUP BY lead_id
),
-- Lowest area on the newest scored call. Built from tx_area ONLY: an earlier draft joined tx_r here,
-- and at full size MySQL then returned tx_last empty to the final join (summary, intents and
-- transcripts all blank on every row - first Coefficient refresh, 17 Dec). Do not join tx_r here.
tx_weak AS (
    SELECT a.lead_id, a.type,
           ROW_NUMBER() OVER (PARTITION BY a.lead_id ORDER BY a.call_at DESC, a.call_key, a.score ASC, a.type) AS rw
    FROM tx_area a
),
tx_coach AS (
    SELECT lead_id,
           LEFT(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
               CAST(JSON_EXTRACT(coach, '$.areas_for_improvement') AS CHAR),
               '", "', ' ; '), '["', ''), '"]', ''), '\n', ' '), '|', '/'), 1000) AS last_call_coaching,
           ROW_NUMBER() OVER (PARTITION BY lead_id ORDER BY call_at DESC) AS rc
    FROM tx_calls
    WHERE JSON_VALID(coach) AND JSON_LENGTH(coach, '$.areas_for_improvement') > 0
),

-- v6: visits (Visit / Revisit / HPOP / Video Presentation, Arranged or Done)
visit_rows AS (
    SELECT h.lead_id, h.created_at, h.action_date, h.internal_status_id, lis.name,
           ROW_NUMBER() OVER (PARTITION BY h.lead_id ORDER BY h.created_at DESC, h.id DESC) AS rv
    FROM internal_status_history h
    JOIN scope s ON s.lead_id = h.lead_id
    JOIN lead_internal_status lis ON lis.id = h.internal_status_id
    WHERE h.deleted_at IS NULL AND h.internal_status_id IS NOT NULL
),
visit_agg AS (
    SELECT lead_id,
           MIN(CASE WHEN internal_status_id IN (2, 4, 6, 8) THEN COALESCE(action_date, created_at) END) AS first_visit_done_at,
           SUM(internal_status_id IN (2, 4, 6, 8)) AS visits_done
    FROM visit_rows
    GROUP BY lead_id
),

-- v6: first assignment of each lead to each RM (for the presales -> sales handover time)
assign_first AS (
    SELECT al.lead_id, al.assign_to, MIN(al.created_at) AS first_at
    FROM assign_leads al
    JOIN scope s ON s.lead_id = al.lead_id
    WHERE al.deleted_at IS NULL
    GROUP BY al.lead_id, al.assign_to
),
lead_flags AS (
    SELECT s.lead_id,
           EXISTS (SELECT 1 FROM object_stages o WHERE o.object_id = s.lead_id AND o.stage_id = 16
                     AND o.deleted_at IS NULL)                                              AS was_reopened,
           EXISTS (SELECT 1 FROM assign_leads a WHERE a.lead_id = s.lead_id AND a.type = 'reactivation'
                     AND a.deleted_at IS NULL)                                              AS was_reactivated,
           (SELECT COUNT(*) FROM duplicate_leads d WHERE d.lead_id = s.lead_id AND d.deleted_at IS NULL) AS repeat_enquiries
    FROM scope s
),

-- v8: first time anyone got the lead (assignment or claim, any user)
first_owner AS (
    SELECT o.lead_id, MIN(o.at) AS first_assigned_at
    FROM (
        SELECT a.lead_id, a.created_at AS at FROM assign_leads a JOIN scope s ON s.lead_id = a.lead_id
        UNION ALL
        SELECT c.lead_id, c.created_at       FROM lead_claims  c JOIN scope s ON s.lead_id = c.lead_id
    ) o
    GROUP BY o.lead_id
),

-- v8: unowned digital leads (row_scope 'Unassigned') - see header
unowned AS (
    SELECT l.id AS lead_id,
           (SELECT MAX(h.created_at) FROM internal_status_history h
             WHERE h.lead_id = l.id AND h.deleted_at IS NULL)                          AS last_activity_at,
           (SELECT MIN(o.at) FROM (SELECT a.created_at AS at FROM assign_leads a WHERE a.lead_id = l.id
                                   UNION ALL
                                   SELECT c.created_at FROM lead_claims c WHERE c.lead_id = l.id) o) AS first_assigned_at
    FROM leads l
    JOIN sources s         ON s.id = l.source_id AND s.digital = 1
    JOIN object_stages os  ON os.id = l.lead_stage_id
    WHERE l.deleted_at IS NULL
      AND l.created_at >= CURDATE() - INTERVAL 6 DAY                                   -- UNOWNED_DAYS
      AND l.closing_reason IS NULL
      AND os.stage_id NOT IN (7, 8, 9)
      AND l.assign_id IS NULL
      AND l.presale_rm_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM lead_claims c WHERE c.lead_id = l.id AND c.deleted_at IS NULL)
),

-- One row per (lead, RM)
base AS (
    SELECT c.lead_id, c.userid, c.lead_assigned_at, c.lead_closed_at, c.lead_closing_reason,
           c.lead_closing_comment,
           CASE WHEN c.lead_closing_reason IS NOT NULL THEN c.closing_updated_at END AS closing_reason_at,
           '7 days' AS row_scope
    FROM claimed c
    UNION ALL
    SELECT a.lead_id, a.userid, a.lead_assigned_at,
           CASE WHEN l.closing_reason IS NOT NULL THEN l.updated_at END,
           l.closing_reason, '',
           CASE WHEN l.closing_reason IS NOT NULL THEN l.updated_at END,
           '7 days'
    FROM assigned a
    JOIN leads l ON l.id = a.lead_id
    UNION ALL
    SELECT pc.lead_id, pc.userid, pc.lead_assigned_at, NULL, pc.lead_closing_reason, pc.lead_closing_comment,
           CASE WHEN pc.lead_closing_reason IS NOT NULL THEN pc.closing_updated_at END,
           'Pipeline'
    FROM pipe_claimed pc
    WHERE pc.rn = 1
    UNION ALL
    SELECT pa.lead_id, pa.userid, pa.lead_assigned_at, NULL, NULL, '', NULL, 'Pipeline'
    FROM pipe_assigned pa
)

SELECT
    CASE WHEN r.name = 'Admin'                                                    -- v4: a system account's own region says
         THEN COALESCE(rpu.name, rp.name, 'Unassigned')                          -- nothing about the lead - use the project's
         ELSE COALESCE(rp.name, rpu.name, 'Unassigned') END                      AS region,
    re.name                                                                        AS rm_region,
    reg.name                                                                       AS project_region,
    b.lead_id,
    TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, '')))       AS RM,
    (SELECT GROUP_CONCAT(DISTINCT TRIM(CONCAT(COALESCE(ut.first_name, ''), ' ', COALESCE(ut.last_name, ''))) SEPARATOR ', ')
       FROM team_mappings tm JOIN users ut ON ut.id = tm.parent_id
      WHERE tm.child_id = b.userid AND tm.deleted_at IS NULL)                      AS TL,
    r.name                                                                         AS rm_role,
    u.is_active                                                                    AS rm_is_active,
    p.name                                                                         AS project,
    cl.name                                                                        AS client,
    l.created_at                                                                   AS lead_created_at,
    b.lead_assigned_at,
    sa.opp_at,
    b.lead_closed_at,
    b.lead_closing_reason,
    b.lead_closing_comment,
    gs.name                                                                        AS group_source,
    CASE
        WHEN LOWER(utm.utm_term) LIKE '%search%' OR LOWER(utm.utm_content) LIKE '%search%'
          OR LOWER(utm.utm_medium) LIKE '%search%' OR LOWER(l.chat_source) LIKE '%search%'      THEN 'Search'
        WHEN LOWER(utm.utm_term) LIKE '%discovery%' OR LOWER(utm.utm_content) LIKE '%discovery%'
          OR LOWER(utm.utm_medium) LIKE '%discovery%' OR LOWER(utm.utm_term) LIKE '%demandgen%'
          OR LOWER(utm.utm_content) LIKE '%demandgen%' OR LOWER(utm.utm_medium) LIKE '%demandgen%'
          OR LOWER(l.chat_source) LIKE '%discovery%' OR LOWER(l.chat_source) LIKE '%demandgen%' THEN 'Discovery'
        ELSE 'Non-UTM'
    END                                                                            AS source_bucket,
    curr_st.name                                                                   AS current_stage,
    l.client_id,
    il.last_connect,
    il.last_connect_time,
    il.last_comment,
    ia.internal_status_comments,
    sa.stage_comments,
    CASE WHEN b.lead_closing_reason IS NOT NULL
         THEN CONCAT(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ': ', b.lead_closing_reason,
                     ' - ', COALESCE(DATE_FORMAT(b.closing_reason_at, '%Y-%m-%d %H:%i'), ''))
    END                                                                            AS closing_reason,
    COALESCE(cc.attempts, 0)  + COALESCE(dc.attempts, 0)                           AS call_attempts,
    COALESCE(cc.connected, 0) + COALESCE(dc.connected, 0)                          AS call_count,
    COALESCE(cc.talk, 0)      + COALESCE(dc.talk, 0)                               AS duration,
    COALESCE(ta.calls_transcribed, 0)                                              AS calls_transcribed,
    COALESCE(ta.calls_scored, 0)                                                   AS calls_scored,
    ta.call_quality_avg,
    tq.last_call_quality,
    tl.last_call_summary,
    tl.last_visit_intent,
    tl.last_opp_intent,
    CASE WHEN b.row_scope = 'Pipeline' THEN NULL ELSE tl.call_transcripts END     AS call_transcripts,
    -- v6 columns (all appended; v1-v5 columns above unchanged)
    b.row_scope,
    CASE WHEN l.is_presale = 1 THEN 'Yes' ELSE 'No' END                            AS is_presale_lead,
    NULLIF(TRIM(CONCAT(COALESCE(upr.first_name, ''), ' ', COALESCE(upr.last_name, ''))), '') AS presale_rm,
    CASE WHEN l.presale_rm_id IS NOT NULL AND b.userid <> l.presale_rm_id THEN af.first_at END AS sales_handover_at,
    CASE WHEN l.presale_rm_id IS NULL OR b.userid = l.presale_rm_id OR af.first_at IS NULL THEN NULL
         WHEN va.first_visit_done_at IS NULL OR af.first_at < va.first_visit_done_at THEN 'Before visit'
         ELSE 'After visit' END                                                    AS handover_vs_visit,
    il.next_followup_at,
    vl.name                                                                        AS last_visit_status,
    vl.created_at                                                                  AS last_visit_status_at,
    vl.action_date                                                                 AS last_visit_date,
    va.first_visit_done_at,
    COALESCE(va.visits_done, 0)                                                    AS visits_done,
    CASE WHEN lf.was_reopened THEN 'Yes' ELSE 'No' END                             AS was_reopened,
    CASE WHEN lf.was_reactivated THEN 'Yes' ELSE 'No' END                          AS was_reactivated,
    COALESCE(lf.repeat_enquiries, 0)                                               AS repeat_enquiries,
    qa.q_opening, qa.q_profiling_pitch, qa.q_objection_handling, qa.q_engagement, qa.q_next_step,
    qa.q_requirement, qa.q_tone, qa.q_confidence, qa.q_clarity, qa.q_client,
    COALESCE(tlo.low_quality_calls, 0)                                             AS low_quality_calls,
    CASE tw.type
         WHEN 'call_opening_cordiality'              THEN 'Opening'
         WHEN 'client_profiling_pitch'               THEN 'Profiling / pitch'
         WHEN 'objection_handling_subject_knowledge' THEN 'Objection handling'
         WHEN 'client_engagement'                    THEN 'Engagement'
         WHEN 'cta_next_step'                        THEN 'Next step'
         WHEN 'addressed_requirement'                THEN 'Requirement'
         WHEN 'tone'                                 THEN 'Tone'
         WHEN 'confidence'                           THEN 'Confidence'
         WHEN 'clarity'                              THEN 'Clarity'
         WHEN 'client'                               THEN 'Client'
         ELSE tw.type END                                                          AS last_call_weakest_area,
    tc.last_call_coaching,
    tl.visit_intent_reason,                     -- v7
    tl.opp_intent_reason,                       -- v7
    curr_os.created_at                                                             AS current_stage_at,   -- v8
    CASE WHEN s.digital = 1 THEN 'Yes' ELSE 'No' END                               AS is_digital,         -- v8
    fo.first_assigned_at,                                                                                 -- v8
    -- its Unassigned row is the primary one. NOT an EXISTS subquery here: in the same CASE as the ROW_NUMBER() below,
    -- MySQL returned EXISTS = false for every row (tested 22 Dec: 226 leads with two Yes rows); the join is correct.
    CASE WHEN uoj.lead_id IS NOT NULL THEN 'No'
         WHEN ROW_NUMBER() OVER (PARTITION BY b.lead_id
                                 ORDER BY (b.lead_closed_at IS NULL) DESC, b.lead_assigned_at DESC, b.userid) = 1
         THEN 'Yes' ELSE 'No' END                                                  AS is_primary_row,     -- v8
    NULL                                                                           AS pool_id,            -- v8
    NULL                                                                           AS pool_status,        -- v8
    NULL                                                                           AS pool_campaign       -- v8
FROM base b
JOIN leads l                     ON l.id = b.lead_id
LEFT JOIN users u                ON u.id = b.userid
LEFT JOIN roles r                ON r.id = u.role_id
LEFT JOIN user_meta um           ON um.user_id = u.id
LEFT JOIN regions re             ON re.id = um.region_id
LEFT JOIN region_parents rp      ON rp.id = re.parent_region_id
LEFT JOIN projects p             ON p.id = l.project_id
LEFT JOIN regions reg            ON reg.id = p.region_id
LEFT JOIN region_parents rpu     ON rpu.id = reg.parent_region_id
LEFT JOIN object_stages curr_os  ON curr_os.id = l.lead_stage_id
LEFT JOIN stages curr_st         ON curr_st.id = curr_os.stage_id
LEFT JOIN sources s              ON s.id = l.source_id
LEFT JOIN group_sources gs       ON gs.id = s.group_source_id
LEFT JOIN clients cl             ON cl.id = l.client_id
LEFT JOIN utms utm               ON utm.id = l.utm_id
LEFT JOIN ish_agg ia             ON ia.lead_id = b.lead_id
LEFT JOIN ish_last il            ON il.lead_id = b.lead_id
LEFT JOIN stage_agg sa           ON sa.lead_id = b.lead_id
LEFT JOIN crm_calls cc           ON cc.lead_id = b.lead_id
LEFT JOIN device_calls dc        ON dc.lead_id = b.lead_id
LEFT JOIN tx_agg ta              ON ta.lead_id = b.lead_id
LEFT JOIN tx_last tl             ON tl.lead_id = b.lead_id
LEFT JOIN tx_lastq tq            ON tq.lead_id = b.lead_id
LEFT JOIN users upr              ON upr.id = l.presale_rm_id
LEFT JOIN assign_first af        ON af.lead_id = b.lead_id AND af.assign_to = b.userid
LEFT JOIN visit_agg va           ON va.lead_id = b.lead_id
LEFT JOIN visit_rows vl          ON vl.lead_id = b.lead_id AND vl.rv = 1
LEFT JOIN lead_flags lf          ON lf.lead_id = b.lead_id
LEFT JOIN first_owner fo         ON fo.lead_id = b.lead_id
LEFT JOIN unowned uoj            ON uoj.lead_id = b.lead_id
LEFT JOIN tx_area_agg qa         ON qa.lead_id = b.lead_id
LEFT JOIN tx_low tlo             ON tlo.lead_id = b.lead_id
LEFT JOIN tx_weak tw             ON tw.lead_id = b.lead_id AND tw.rw = 1
LEFT JOIN tx_coach tc            ON tc.lead_id = b.lead_id AND tc.rc = 1
WHERE (rpu.id IS NULL OR rpu.id NOT IN (16, 25))

-- v8: row_scope 'Unassigned' - open digital CRM leads with no owner (see header). Same 73 columns, same order.
UNION ALL
SELECT
    COALESCE(rpu.name, 'Unassigned'),                            -- region
    NULL,                                                        -- rm_region
    reg.name,                                                    -- project_region
    l.id,                                                        -- lead_id
    '',                                                          -- RM
    NULL,                                                        -- TL
    NULL,                                                        -- rm_role
    NULL,                                                        -- rm_is_active
    p.name,                                                      -- project
    NULL,                                                        -- client
    l.created_at,                                                -- lead_created_at
    NULL,                                                        -- lead_assigned_at
    NULL,                                                        -- opp_at
    NULL,                                                        -- lead_closed_at
    NULL,                                                        -- lead_closing_reason
    NULL,                                                        -- lead_closing_comment
    gs.name,                                                     -- group_source
    CASE
             WHEN LOWER(utm.utm_term) LIKE '%search%' OR LOWER(utm.utm_content) LIKE '%search%'
               OR LOWER(utm.utm_medium) LIKE '%search%' OR LOWER(l.chat_source) LIKE '%search%'      THEN 'Search'
             WHEN LOWER(utm.utm_term) LIKE '%discovery%' OR LOWER(utm.utm_content) LIKE '%discovery%'
               OR LOWER(utm.utm_medium) LIKE '%discovery%' OR LOWER(utm.utm_term) LIKE '%demandgen%'
               OR LOWER(utm.utm_content) LIKE '%demandgen%' OR LOWER(utm.utm_medium) LIKE '%demandgen%'
               OR LOWER(l.chat_source) LIKE '%discovery%' OR LOWER(l.chat_source) LIKE '%demandgen%' THEN 'Discovery'
             ELSE 'Non-UTM' END, -- source_bucket
    st.name,                                                     -- current_stage
    l.client_id,                                                 -- client_id
    NULL,                                                        -- last_connect
    uo.last_activity_at,                                         -- last_connect_time
    NULL,                                                        -- last_comment
    NULL,                                                        -- internal_status_comments
    NULL,                                                        -- stage_comments
    NULL,                                                        -- closing_reason
    0,                                                           -- call_attempts
    0,                                                           -- call_count
    0,                                                           -- duration
    0,                                                           -- calls_transcribed
    0,                                                           -- calls_scored
    NULL,                                                        -- call_quality_avg
    NULL,                                                        -- last_call_quality
    NULL,                                                        -- last_call_summary
    NULL,                                                        -- last_visit_intent
    NULL,                                                        -- last_opp_intent
    NULL,                                                        -- call_transcripts
    'Unassigned',                                                -- row_scope
    CASE WHEN l.is_presale = 1 THEN 'Yes' ELSE 'No' END,         -- is_presale_lead
    NULL,                                                        -- presale_rm
    NULL,                                                        -- sales_handover_at
    NULL,                                                        -- handover_vs_visit
    NULL,                                                        -- next_followup_at
    NULL,                                                        -- last_visit_status
    NULL,                                                        -- last_visit_status_at
    NULL,                                                        -- last_visit_date
    NULL,                                                        -- first_visit_done_at
    0,                                                           -- visits_done
    NULL,                                                        -- was_reopened
    NULL,                                                        -- was_reactivated
    0,                                                           -- repeat_enquiries
    NULL,                                                        -- q_opening
    NULL,                                                        -- q_profiling_pitch
    NULL,                                                        -- q_objection_handling
    NULL,                                                        -- q_engagement
    NULL,                                                        -- q_next_step
    NULL,                                                        -- q_requirement
    NULL,                                                        -- q_tone
    NULL,                                                        -- q_confidence
    NULL,                                                        -- q_clarity
    NULL,                                                        -- q_client
    0,                                                           -- low_quality_calls
    NULL,                                                        -- last_call_weakest_area
    NULL,                                                        -- last_call_coaching
    NULL,                                                        -- visit_intent_reason
    NULL,                                                        -- opp_intent_reason
    os.created_at,                                               -- current_stage_at
    'Yes',                                                       -- is_digital
    uo.first_assigned_at,                                        -- first_assigned_at
    'Yes',                                                       -- is_primary_row
    NULL,                                                        -- pool_id
    NULL,                                                        -- pool_status
    NULL                                                        -- pool_campaign
FROM unowned uo
JOIN leads l                     ON l.id = uo.lead_id
JOIN object_stages os            ON os.id = l.lead_stage_id
JOIN stages st                   ON st.id = os.stage_id
LEFT JOIN sources s              ON s.id = l.source_id
LEFT JOIN group_sources gs       ON gs.id = s.group_source_id
LEFT JOIN utms utm               ON utm.id = l.utm_id
LEFT JOIN projects p             ON p.id = l.project_id
LEFT JOIN regions reg            ON reg.id = p.region_id
LEFT JOIN region_parents rpu     ON rpu.id = reg.parent_region_id
WHERE (rpu.id IS NULL OR rpu.id NOT IN (16, 25))

-- v8: row_scope 'Meta pool' - Meta form leads that never became a CRM lead (see header). No customer field is read.
UNION ALL
SELECT
    COALESCE(rpu.name, 'Unassigned'),                            -- region
    NULL,                                                        -- rm_region
    reg.name,                                                    -- project_region
    NULL,                                                        -- lead_id
    '',                                                          -- RM
    NULL,                                                        -- TL
    NULL,                                                        -- rm_role
    NULL,                                                        -- rm_is_active
    p.name,                                                      -- project
    NULL,                                                        -- client
    f.created_at,                                                -- lead_created_at
    NULL,                                                        -- lead_assigned_at
    NULL,                                                        -- opp_at
    NULL,                                                        -- lead_closed_at
    NULL,                                                        -- lead_closing_reason
    NULL,                                                        -- lead_closing_comment
    COALESCE(NULLIF(f.platform, ''), 'meta'),                    -- group_source
    NULL,                                                        -- source_bucket
    NULL,                                                        -- current_stage
    NULL,                                                        -- client_id
    NULL,                                                        -- last_connect
    NULL,                                                        -- last_connect_time
    NULL,                                                        -- last_comment
    NULL,                                                        -- internal_status_comments
    NULL,                                                        -- stage_comments
    NULL,                                                        -- closing_reason
    NULL,                                                        -- call_attempts
    NULL,                                                        -- call_count
    NULL,                                                        -- duration
    NULL,                                                        -- calls_transcribed
    NULL,                                                        -- calls_scored
    NULL,                                                        -- call_quality_avg
    NULL,                                                        -- last_call_quality
    NULL,                                                        -- last_call_summary
    NULL,                                                        -- last_visit_intent
    NULL,                                                        -- last_opp_intent
    NULL,                                                        -- call_transcripts
    'Meta pool',                                                 -- row_scope
    NULL,                                                        -- is_presale_lead
    NULL,                                                        -- presale_rm
    NULL,                                                        -- sales_handover_at
    NULL,                                                        -- handover_vs_visit
    NULL,                                                        -- next_followup_at
    NULL,                                                        -- last_visit_status
    NULL,                                                        -- last_visit_status_at
    NULL,                                                        -- last_visit_date
    NULL,                                                        -- first_visit_done_at
    NULL,                                                        -- visits_done
    NULL,                                                        -- was_reopened
    NULL,                                                        -- was_reactivated
    NULL,                                                        -- repeat_enquiries
    NULL,                                                        -- q_opening
    NULL,                                                        -- q_profiling_pitch
    NULL,                                                        -- q_objection_handling
    NULL,                                                        -- q_engagement
    NULL,                                                        -- q_next_step
    NULL,                                                        -- q_requirement
    NULL,                                                        -- q_tone
    NULL,                                                        -- q_confidence
    NULL,                                                        -- q_clarity
    NULL,                                                        -- q_client
    NULL,                                                        -- low_quality_calls
    NULL,                                                        -- last_call_weakest_area
    NULL,                                                        -- last_call_coaching
    NULL,                                                        -- visit_intent_reason
    NULL,                                                        -- opp_intent_reason
    NULL,                                                        -- current_stage_at
    'Yes',                                                       -- is_digital
    NULL,                                                        -- first_assigned_at
    'Yes',                                                       -- is_primary_row
    f.id,                                                        -- pool_id
    CASE CAST(f.is_added AS UNSIGNED) WHEN 0 THEN 'Not processed' WHEN 77 THEN 'In auto-call queue' END, -- pool_status
    LEFT(REPLACE(REPLACE(f.campaign_name, '|', '/'), '\n', ' '), 200) -- pool_campaign
FROM fb_ad_leads f
LEFT JOIN projects p             ON p.id = f.project_id
LEFT JOIN regions reg            ON reg.id = p.region_id
LEFT JOIN region_parents rpu     ON rpu.id = reg.parent_region_id
WHERE f.deleted_at IS NULL
  AND f.lead_id IS NULL
  AND f.created_at >= CURDATE() - INTERVAL 6 DAY                                       -- UNOWNED_DAYS
  AND CAST(f.is_added AS UNSIGNED) IN (0, 77)
  AND (rpu.id IS NULL OR rpu.id NOT IN (16, 25));
