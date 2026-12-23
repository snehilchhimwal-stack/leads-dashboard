/*
 * ==============================================================================
 * LEAD PERFORMANCE & HISTORY REPORT  -  v9 (2026-12-23)       feeds the sheet tab "leads"
 * ==============================================================================
 * NOTE: no Coefficient parameter tokens (double-curly-brace syntax) anywhere in
 * this text, comments included.
 * Change history (v1-v9, with the tests behind each change): sql/CHANGELOG.md.
 * !! EVERY CHANGE TO THIS QUERY gets an entry at the top of sql/CHANGELOG.md in the SAME commit: date, what changed
 * !! and why, the owner's request, and how it was tested in Metabase. Keep this header short - history goes there.
 *
 * ROWS - row_scope says which kind:
 *   '7 days'   the team's claims / current assignments made in the last 7 days (incl. today); one row per lead x RM
 *   'Pipeline' the team's open leads whose CURRENT stage is Opportunity+ (3, 4, 5, 6, 15), entered in the last
 *              30 days (PIPELINE_DAYS), not already a 7-day row; owner = active claim, else current assignment
 *   'Unassigned' digital CRM leads, last 7 days (UNOWNED_DAYS), open, with no assignment, presales RM or active claim
 *   'Meta pool'  Meta form leads (fb_ad_leads, is_added 0 / 77) from the last 7 days that never became a CRM lead;
 *              lead_id blank, pool_id set
 * COLUMNS - 80. The 37 v1-v5 columns keep their names and order; later ones are appended at the end
 *   (v6 +25, v7 +2, v8 +7, v9 +7). Readers find columns by header name.
 *
 * !! DEPLOY ORDER (v8): the readers that keep ONLY '7 days' rows (Core.gs splitPipelineRowsGs_,
 * !! js/core-fetch-and-render.js, CycleReport.gs; commit 215c958, live 2026-12-22) must be live before this
 * !! query is in Coefficient - otherwise Unassigned / Meta pool rows reach the emails.
 * PRIVACY: Meta pool rows output no customer name, phone, e-mail or form answer. v9 READS fb_ad_leads.phone inside
 *   pool_src only, to tell a repeat form from the same person and an empty phone field; it outputs Yes / No, never
 *   the number. call_transcripts / intent reasons are AI
 *   text about calls and can mention the customer.
 * TUNING: windows are marked PIPELINE_DAYS / UNOWNED_DAYS in comments below. Test run 2026-12-23: v9 36 s, v8 50 s (row counts only).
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
    SELECT h.lead_id, h.id, h.created_at, h.updated_at, h.calling_status, cst.name AS call_status_name, h.followup_date,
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
           r.followup_date AS next_followup_at,  -- v6
           r.updated_at AS last_log_updated_at   -- v9: the CRM keeps editing a visit-status entry in place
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
-- v9: newest call of the last 7 days with visit intent, and with BOTH intents (tx_last holds only the newest call). Same
-- verdict as tx_last: the reasoning AI ($.ollama), else the yes/no AI ($.jev). Reads the
-- transcript tables again WITHOUT the transcript text: going through tx_calls made the whole query about 10 s slower.
tx_7d AS (
    SELECT lead_id,
           MAX(CASE WHEN vi = 'true' THEN call_at END)                  AS visit_intent_call_7d,
           MAX(CASE WHEN vi = 'true' AND oi = 'true' THEN call_at END)  AS both_intents_call_7d
    FROM (
        SELECT lead_id, call_at,
               CASE WHEN JSON_VALID(visit_intent) THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(visit_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(visit_intent, '$.jev.intent'))) END AS vi,
               CASE WHEN JSON_VALID(opp_intent)   THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(opp_intent, '$.ollama.intent')),   JSON_UNQUOTE(JSON_EXTRACT(opp_intent, '$.jev.intent')))   END AS oi
        FROM (
            SELECT d.lead_id, d.call_date_time AS call_at, t.visit_intent, t.opp_intent
            FROM engage.device_call_logs d
            JOIN scope s ON s.lead_id = d.lead_id
            JOIN engage.device_call_transcripts t ON t.device_call_log_id = d.id
            WHERE d.deleted_at IS NULL AND d.call_date_time >= NOW() - INTERVAL 7 DAY
            UNION ALL
            SELECT cl.object_id, cd.created_at, t.visit_intent, t.opp_intent
            FROM engage.call_logs cl
            JOIN scope s ON s.lead_id = cl.object_id
            JOIN engage.call_details cd ON cd.call_log_id = cl.id
            JOIN engage.call_detail_transcripts t ON t.call_detail_id = cd.id
            WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL AND cd.created_at >= NOW() - INTERVAL 7 DAY
        ) t
    ) c
    GROUP BY lead_id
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

-- v9: every Meta form of the window, for the Meta pool flags. ph = last 10 digits of the phone: compared only, never output
pool_src AS (
    SELECT x.id, x.ph = '' AS phone_empty,
           CASE WHEN x.ph <> '' THEN LEAD(x.created_at) OVER (PARTITION BY x.ph ORDER BY x.created_at, x.id) END AS next_same_person_at,
           CASE WHEN x.cid <> 0 THEN MAX(CASE WHEN x.st IN (1, 2, 78, 79) THEN x.created_at END) OVER (PARTITION BY x.cid) END AS campaign_last_processed_at
    FROM (SELECT f.id, f.created_at, COALESCE(f.campaign_id, 0) AS cid, CAST(f.is_added AS UNSIGNED) AS st,
                 RIGHT(REGEXP_REPLACE(COALESCE(f.phone, ''), '[^0-9]', ''), 10) AS ph
          FROM fb_ad_leads f
          WHERE f.deleted_at IS NULL AND f.created_at >= CURDATE() - INTERVAL 6 DAY) x   -- UNOWNED_DAYS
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
    NULL                                                                           AS pool_campaign,      -- v8
    t7.visit_intent_call_7d,                                                                              -- v9
    t7.both_intents_call_7d,                                                                              -- v9
    il.last_log_updated_at,                                                                               -- v9
    NULL                                                                           AS pool_campaign_id,   -- v9
    NULL                                                                           AS pool_repeat_2min,   -- v9
    NULL                                                                           AS pool_later_processed, -- v9
    NULL                                                                           AS pool_phone_empty    -- v9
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
LEFT JOIN tx_7d t7               ON t7.lead_id = b.lead_id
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
    COALESCE(rpu.name, 'Unassigned'), NULL, reg.name, l.id, '', NULL,   -- region, rm_region, project_region, lead_id, RM, TL
    NULL, NULL, p.name, NULL, l.created_at, NULL, NULL, NULL, NULL,   -- rm_role, rm_is_active, project, client, lead_created_at, lead_assigned_at, opp_at, lead_closed_at, lead_closing_reason
    NULL, gs.name,   -- lead_closing_comment, group_source
    CASE
             WHEN LOWER(utm.utm_term) LIKE '%search%' OR LOWER(utm.utm_content) LIKE '%search%'
               OR LOWER(utm.utm_medium) LIKE '%search%' OR LOWER(l.chat_source) LIKE '%search%'      THEN 'Search'
             WHEN LOWER(utm.utm_term) LIKE '%discovery%' OR LOWER(utm.utm_content) LIKE '%discovery%'
               OR LOWER(utm.utm_medium) LIKE '%discovery%' OR LOWER(utm.utm_term) LIKE '%demandgen%'
               OR LOWER(utm.utm_content) LIKE '%demandgen%' OR LOWER(utm.utm_medium) LIKE '%demandgen%'
               OR LOWER(l.chat_source) LIKE '%discovery%' OR LOWER(l.chat_source) LIKE '%demandgen%' THEN 'Discovery'
             ELSE 'Non-UTM' END,   -- source_bucket
    st.name, l.client_id, NULL, uo.last_activity_at, NULL, NULL, NULL,   -- current_stage, client_id, last_connect, last_connect_time, last_comment, internal_status_comments, stage_comments
    NULL, 0, 0, 0, 0, 0, NULL, NULL, NULL, NULL, NULL, NULL, 'Unassigned',   -- closing_reason, call_attempts, call_count, duration, calls_transcribed, calls_scored, call_quality_avg, last_call_quality, last_call_summary, last_visit_intent, last_opp_intent, call_transcripts, row_scope
    CASE WHEN l.is_presale = 1 THEN 'Yes' ELSE 'No' END,   -- is_presale_lead
    NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 0, NULL, NULL,   -- presale_rm, sales_handover_at, handover_vs_visit, next_followup_at, last_visit_status, last_visit_status_at, last_visit_date, first_visit_done_at, visits_done, was_reopened, was_reactivated
    0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,   -- repeat_enquiries, q_opening, q_profiling_pitch, q_objection_handling, q_engagement, q_next_step, q_requirement, q_tone, q_confidence, q_clarity, q_client
    0, NULL, NULL, NULL, NULL, os.created_at, 'Yes', uo.first_assigned_at,   -- low_quality_calls, last_call_weakest_area, last_call_coaching, visit_intent_reason, opp_intent_reason, current_stage_at, is_digital, first_assigned_at
    'Yes', NULL, NULL, NULL,   -- is_primary_row, pool_id, pool_status, pool_campaign
    NULL, NULL, NULL, NULL, NULL, NULL, NULL   -- v9: visit_intent_call_7d, both_intents_call_7d, last_log_updated_at, pool_campaign_id, pool_repeat_2min, pool_later_processed, pool_phone_empty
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
    COALESCE(rpu.name, 'Unassigned'), NULL, reg.name, NULL, '', NULL,   -- region, rm_region, project_region, lead_id, RM, TL
    NULL, NULL, p.name, NULL, f.created_at, NULL, NULL, NULL, NULL,   -- rm_role, rm_is_active, project, client, lead_created_at, lead_assigned_at, opp_at, lead_closed_at, lead_closing_reason
    NULL, COALESCE(NULLIF(f.platform, ''), 'meta'), NULL, NULL, NULL,   -- lead_closing_comment, group_source, source_bucket, current_stage, client_id
    NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,   -- last_connect, last_connect_time, last_comment, internal_status_comments, stage_comments, closing_reason, call_attempts, call_count, duration, calls_transcribed, calls_scored
    NULL, NULL, NULL, NULL, NULL, NULL, 'Meta pool', NULL, NULL, NULL,   -- call_quality_avg, last_call_quality, last_call_summary, last_visit_intent, last_opp_intent, call_transcripts, row_scope, is_presale_lead, presale_rm, sales_handover_at
    NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,   -- handover_vs_visit, next_followup_at, last_visit_status, last_visit_status_at, last_visit_date, first_visit_done_at, visits_done, was_reopened, was_reactivated, repeat_enquiries, q_opening
    NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,   -- q_profiling_pitch, q_objection_handling, q_engagement, q_next_step, q_requirement, q_tone, q_confidence, q_clarity, q_client, low_quality_calls, last_call_weakest_area
    NULL, NULL, NULL, NULL, 'Yes', NULL, 'Yes', f.id,   -- last_call_coaching, visit_intent_reason, opp_intent_reason, current_stage_at, is_digital, first_assigned_at, is_primary_row, pool_id
    CASE CAST(f.is_added AS UNSIGNED) WHEN 0 THEN 'Not processed' WHEN 77 THEN 'In auto-call queue' END,   -- pool_status
    LEFT(REPLACE(REPLACE(f.campaign_name, '|', '/'), '\n', ' '), 200),   -- pool_campaign
    NULL, NULL, NULL,   -- visit_intent_call_7d, both_intents_call_7d, last_log_updated_at
    CAST(NULLIF(f.campaign_id, 0) AS CHAR),   -- pool_campaign_id (text: 18 digits, a sheet number would round it)
    CASE WHEN ps.next_same_person_at < f.created_at + INTERVAL 2 MINUTE THEN 'Yes' ELSE 'No' END,   -- pool_repeat_2min: the same person's form came again
    CASE WHEN ps.campaign_last_processed_at > f.created_at THEN 'Yes' ELSE 'No' END,   -- pool_later_processed: a later form of the campaign was handled
    CASE WHEN ps.phone_empty THEN 'Yes' ELSE 'No' END   -- pool_phone_empty
FROM fb_ad_leads f
LEFT JOIN pool_src ps            ON ps.id = f.id
LEFT JOIN projects p             ON p.id = f.project_id
LEFT JOIN regions reg            ON reg.id = p.region_id
LEFT JOIN region_parents rpu     ON rpu.id = reg.parent_region_id
WHERE f.deleted_at IS NULL
  AND f.lead_id IS NULL
  AND f.created_at >= CURDATE() - INTERVAL 6 DAY                                       -- UNOWNED_DAYS
  AND CAST(f.is_added AS UNSIGNED) IN (0, 77)
  AND (rpu.id IS NULL OR rpu.id NOT IN (16, 25));
