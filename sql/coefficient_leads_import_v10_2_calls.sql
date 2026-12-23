/*
 * LEADS IMPORT v10 (2026-12-23), part 2 of 5  ->  sheet tab "leads_calls"      Coefficient: every hour, at about :30
 * v10 splits the one large query (v9) into four, so that no single refresh loads the CRM replica for long.
 * Parts: 1 leads, 2 leads_calls, 3 leads_transcripts, 4 leads_unassigned, 5 leads_check_counts (once a day). The scripts join 2 and 3 to 1 by lead_id
 * (EmailInfra.gs joinLeadsPartsGs_, js/core-sheets-fetch.js joinLeadsCalls) and find columns by header name: keep the names. Header in row 2, as in "leads".
 * ROWS: one per lead of the "leads" tab with at least one transcribed call. No row = no transcribed call.
 * Left out against v9, no script reads them: the ten q_* scores, last_call_coaching, visit_intent_reason, opp_intent_reason.
 * PRIVACY: last_call_summary is AI text about the call and can mention the customer. No phone column is read.
 * No Coefficient parameter tokens (double-curly-brace syntax) anywhere, comments included.
 * Every change gets an entry at the top of sql/CHANGELOG.md in the same commit.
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

-- The leads of the "leads" tab, once each. Same rules as part 1 (claimed / assigned / pipe_*) - change both together.
scope_all AS (
    SELECT lc.lead_id
    FROM lead_claims lc
    JOIN leads l ON l.id = lc.lead_id AND l.deleted_at IS NULL
    WHERE lc.user_id IN (SELECT child_id FROM FilterTeam)
      AND lc.created_at >= CURDATE() - INTERVAL 6 DAY
    UNION
    SELECT al.lead_id
    FROM assign_leads al
    JOIN leads l ON l.id = al.lead_id AND l.assign_id = al.id AND l.deleted_at IS NULL
    WHERE al.assign_to IN (SELECT child_id FROM FilterTeam)
      AND al.deleted_at IS NULL
      AND al.created_at >= CURDATE() - INTERVAL 6 DAY
    UNION
    SELECT l.id                                                                        -- Pipeline leads
    FROM object_stages curr
    JOIN leads l ON l.lead_stage_id = curr.id AND l.deleted_at IS NULL AND l.closing_reason IS NULL
    LEFT JOIN assign_leads al ON al.id = l.assign_id AND al.deleted_at IS NULL
                             AND al.assign_to IN (SELECT child_id FROM FilterTeam)
    WHERE curr.stage_id IN (3, 4, 5, 6, 15)
      AND curr.created_at >= CURDATE() - INTERVAL 30 DAY                                -- PIPELINE_DAYS
      AND (al.id IS NOT NULL
           OR EXISTS (SELECT 1 FROM lead_claims lc WHERE lc.lead_id = l.id AND lc.deleted_at IS NULL
                        AND lc.user_id IN (SELECT child_id FROM FilterTeam)))
),
scope AS (                                             -- without the regions part 1 leaves out
    SELECT a.lead_id
    FROM scope_all a
    JOIN leads l            ON l.id = a.lead_id
    LEFT JOIN projects p    ON p.id = l.project_id
    LEFT JOIN regions reg   ON reg.id = p.region_id
    WHERE reg.parent_region_id IS NULL OR reg.parent_region_id NOT IN (16, 25)
),

-- One row per transcribed call: keys, quality and verdicts only. The transcript text is never read here.
-- q = mean of the call's filled-in 1-5 scores; vi / oi = visit / opportunity intent, last 7 days only: the reasoning AI
-- ($.ollama) when it gave a verdict, else the yes/no AI ($.jev).
calls AS (
    SELECT d.lead_id, d.call_date_time AS call_at, 'P' AS src, d.id AS tid, d.user_id AS caller_id,
           CASE WHEN d.call_date_time >= NOW() - INTERVAL 7 DAY THEN
              (SELECT j.type FROM JSON_TABLE(CASE WHEN JSON_VALID(t.scores) AND JSON_TYPE(t.scores) = 'ARRAY' THEN t.scores ELSE '[]' END,
                      '$[*]' COLUMNS (type VARCHAR(64) PATH '$.type', score DECIMAL(6,2) PATH '$.score')) j
                WHERE j.score > 0 ORDER BY j.score, j.type LIMIT 1) END AS weak_7d,
           (SELECT ROUND(AVG(j.score), 2) FROM JSON_TABLE(CASE WHEN JSON_VALID(t.scores) AND JSON_TYPE(t.scores) = 'ARRAY' THEN t.scores ELSE '[]' END,
                   '$[*]' COLUMNS (score DECIMAL(6,2) PATH '$.score')) j WHERE j.score > 0) AS q,
           CASE WHEN d.call_date_time >= NOW() - INTERVAL 7 DAY AND JSON_VALID(t.visit_intent) THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.visit_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(t.visit_intent, '$.jev.intent'))) = 'true' END AS vi,
           CASE WHEN d.call_date_time >= NOW() - INTERVAL 7 DAY AND JSON_VALID(t.opp_intent)   THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.opp_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(t.opp_intent, '$.jev.intent'))) = 'true' END AS oi
    FROM engage.device_call_logs d
    JOIN scope s ON s.lead_id = d.lead_id
    JOIN engage.device_call_transcripts t ON t.device_call_log_id = d.id
    WHERE d.deleted_at IS NULL
    UNION ALL
    SELECT cl.object_id, cd.created_at, 'D', cd.id, COALESCE(cd.user_id, cl.user_id),
           CASE WHEN cd.created_at >= NOW() - INTERVAL 7 DAY THEN
              (SELECT j.type FROM JSON_TABLE(CASE WHEN JSON_VALID(t.scores) AND JSON_TYPE(t.scores) = 'ARRAY' THEN t.scores ELSE '[]' END,
                      '$[*]' COLUMNS (type VARCHAR(64) PATH '$.type', score DECIMAL(6,2) PATH '$.score')) j
                WHERE j.score > 0 ORDER BY j.score, j.type LIMIT 1) END,
           (SELECT ROUND(AVG(j.score), 2) FROM JSON_TABLE(CASE WHEN JSON_VALID(t.scores) AND JSON_TYPE(t.scores) = 'ARRAY' THEN t.scores ELSE '[]' END,
                   '$[*]' COLUMNS (score DECIMAL(6,2) PATH '$.score')) j WHERE j.score > 0) AS q,
           CASE WHEN cd.created_at >= NOW() - INTERVAL 7 DAY AND JSON_VALID(t.visit_intent) THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.visit_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(t.visit_intent, '$.jev.intent'))) = 'true' END AS vi,
           CASE WHEN cd.created_at >= NOW() - INTERVAL 7 DAY AND JSON_VALID(t.opp_intent)   THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(t.opp_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(t.opp_intent, '$.jev.intent'))) = 'true' END AS oi
    FROM engage.call_logs cl
    JOIN scope s ON s.lead_id = cl.object_id
    JOIN engage.call_details cd ON cd.call_log_id = cl.id
    JOIN engage.call_detail_transcripts t ON t.call_detail_id = cd.id
    WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL
),
ranked AS (
    SELECT c.*,
           ROW_NUMBER() OVER (PARTITION BY c.lead_id ORDER BY c.call_at DESC, c.src, c.tid DESC)                  AS rn,
           ROW_NUMBER() OVER (PARTITION BY c.lead_id, (c.q IS NULL) ORDER BY c.call_at DESC, c.src, c.tid DESC)   AS rq
    FROM calls c
),
per_lead AS (
    SELECT lead_id,
           COUNT(*)                                             AS calls_transcribed,
           COUNT(q)                                             AS calls_scored,
           ROUND(AVG(q), 2)                                     AS call_quality_avg,
           COALESCE(SUM(q < 2), 0)                              AS low_quality_calls,
           MAX(CASE WHEN vi = 1 THEN call_at END)               AS visit_intent_call_7d,
           MAX(CASE WHEN vi = 1 AND oi = 1 THEN call_at END)    AS both_intents_call_7d,
           MAX(CASE WHEN rn = 1 AND src = 'P' THEN tid END)     AS last_p,       -- newest call
           MAX(CASE WHEN rn = 1 AND src = 'D' THEN tid END)     AS last_d,
           MAX(CASE WHEN rq = 1 THEN q END)                     AS last_call_quality,
           MAX(CASE WHEN rq = 1 AND q IS NOT NULL AND src = 'P' THEN tid END) AS scored_p,   -- newest SCORED call
           MAX(CASE WHEN rq = 1 AND q IS NOT NULL AND src = 'D' THEN tid END) AS scored_d
    FROM ranked
    GROUP BY lead_id
),
by_caller AS (   -- who made each scored call of the last 7 days: about one in three was not made by the lead's RM of today
    SELECT c.lead_id, CAST(JSON_ARRAYAGG(JSON_ARRAY(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), c.q, c.weak_7d)) AS CHAR) AS scored_calls_7d
    FROM calls c
    JOIN users u ON u.id = c.caller_id
    WHERE c.q IS NOT NULL AND c.weak_7d IS NOT NULL
    GROUP BY c.lead_id
),
newest AS (
    SELECT p.*,
           COALESCE(tp.summary, td.summary)            AS summary,
           COALESCE(tp.visit_intent, td.visit_intent)  AS visit_intent,
           COALESCE(tp.opp_intent, td.opp_intent)      AS opp_intent,
           COALESCE(sp.scores, sd.scores)              AS scores
    FROM per_lead p
    LEFT JOIN engage.device_call_transcripts tp ON tp.device_call_log_id = p.last_p
    LEFT JOIN engage.call_detail_transcripts td ON td.call_detail_id = p.last_d
    LEFT JOIN engage.device_call_transcripts sp ON sp.device_call_log_id = p.scored_p
    LEFT JOIN engage.call_detail_transcripts sd ON sd.call_detail_id = p.scored_d
)

SELECT
    n.lead_id,
    n.calls_transcribed,
    n.calls_scored,
    n.call_quality_avg,
    n.last_call_quality,
    CASE WHEN JSON_VALID(n.visit_intent) THEN CASE COALESCE(JSON_UNQUOTE(JSON_EXTRACT(n.visit_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(n.visit_intent, '$.jev.intent'))) WHEN 'true' THEN 'Yes' WHEN 'false' THEN 'No' END END AS last_visit_intent,
    CASE WHEN JSON_VALID(n.opp_intent) THEN CASE COALESCE(JSON_UNQUOTE(JSON_EXTRACT(n.opp_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(n.opp_intent, '$.jev.intent'))) WHEN 'true' THEN 'Yes' WHEN 'false' THEN 'No' END END AS last_opp_intent,
    n.low_quality_calls,
    CASE (SELECT j.type FROM JSON_TABLE(CASE WHEN JSON_VALID(n.scores) AND JSON_TYPE(n.scores) = 'ARRAY' THEN n.scores ELSE '[]' END,
                  '$[*]' COLUMNS (type VARCHAR(64) PATH '$.type', score DECIMAL(6,2) PATH '$.score')) j
           WHERE j.score > 0 ORDER BY j.score, j.type LIMIT 1)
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
    END                                                AS last_call_weakest_area,
    n.visit_intent_call_7d,
    n.both_intents_call_7d,
    NOW()                                              AS refreshed_at,
    LEFT(TRIM(REPLACE(REPLACE(REPLACE(COALESCE(n.summary, ''), '\r', ' '), '\n', ' '), '|', '/')), 2000) AS last_call_summary,   -- the dashboard reads A2:L, up to the column before this one
    bc.scored_calls_7d                                 -- [[caller, score, weakest area], ...] for the call quality list in the emails
FROM newest n
LEFT JOIN by_caller bc ON bc.lead_id = n.lead_id;
