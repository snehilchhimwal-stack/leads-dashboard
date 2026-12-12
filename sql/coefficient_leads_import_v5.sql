/*
 * ==============================================================================
 * LEAD PERFORMANCE & HISTORY REPORT  —  v5 (2026-12-12, call transcripts and call quality)
 * ==============================================================================
 * NOTE: no Coefficient parameter tokens (double-curly-brace syntax) anywhere in
 * this text, comments included.
 *
 * The 29 v1-v4 columns are unchanged (same names, same order); v5 adds 8 at the END.
 * The Apps Script and dashboard readers find columns by header name, so they need no change.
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

scope AS (
    SELECT lead_id FROM claimed
    UNION
    SELECT lead_id FROM assigned
),

-- Status history: one row per lead, full log + newest entry
ish_ranked AS (
    SELECT h.lead_id, h.id, h.created_at, h.calling_status, cst.name AS call_status_name,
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
    SELECT r.lead_id, r.created_at AS last_connect_time, r.comment_clean AS last_comment, cs.name AS last_connect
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
           t.indic_transcript AS tx, t.summary, t.scores, t.visit_intent, t.opp_intent
    FROM engage.device_call_logs d
    JOIN scope s ON s.lead_id = d.lead_id
    JOIN engage.device_call_transcripts t ON t.device_call_log_id = d.id
    WHERE d.deleted_at IS NULL
    UNION ALL
    SELECT cl.object_id, cd.created_at, cd.user_id, 'Dialer',
           COALESCE(t.indic_transcript, t.sarvam_transcripts), t.summary, t.scores, t.visit_intent, t.opp_intent
    FROM engage.call_logs cl
    JOIN scope s ON s.lead_id = cl.object_id
    JOIN engage.call_details cd ON cd.call_log_id = cl.id
    JOIN engage.call_detail_transcripts t ON t.call_detail_id = cd.id
    WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL
),
tx_q AS (
    SELECT x.lead_id, x.call_at, x.summary, x.visit_intent, x.opp_intent,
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
           CASE WHEN JSON_VALID(visit_intent) THEN CASE JSON_UNQUOTE(JSON_EXTRACT(visit_intent, '$.jev.intent')) WHEN 'true' THEN 'Yes' WHEN 'false' THEN 'No' END END AS last_visit_intent,
           CASE WHEN JSON_VALID(opp_intent) THEN CASE JSON_UNQUOTE(JSON_EXTRACT(opp_intent, '$.jev.intent')) WHEN 'true' THEN 'Yes' WHEN 'false' THEN 'No' END END AS last_opp_intent,
           LEFT(REPLACE(SUBSTRING(CAST(arr AS CHAR), 3, CHAR_LENGTH(CAST(arr AS CHAR)) - 4), '", "', ' || '), 45000) AS call_transcripts
    FROM tx_r
    WHERE rn = 1
),
tx_lastq AS (
    SELECT lead_id, q AS last_call_quality FROM tx_r WHERE rq = 1 AND q IS NOT NULL
),
-- One row per (lead, RM)
base AS (
    SELECT c.lead_id, c.userid, c.lead_assigned_at, c.lead_closed_at, c.lead_closing_reason,
           c.lead_closing_comment,
           CASE WHEN c.lead_closing_reason IS NOT NULL THEN c.closing_updated_at END AS closing_reason_at
    FROM claimed c
    UNION ALL
    SELECT a.lead_id, a.userid, a.lead_assigned_at,
           CASE WHEN l.closing_reason IS NOT NULL THEN l.updated_at END,
           l.closing_reason, '',
           CASE WHEN l.closing_reason IS NOT NULL THEN l.updated_at END
    FROM assigned a
    JOIN leads l ON l.id = a.lead_id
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
    tl.call_transcripts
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
WHERE (rpu.id IS NULL OR rpu.id NOT IN (16, 25));
