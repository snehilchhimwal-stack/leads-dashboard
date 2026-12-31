/*
 * LEADS IMPORT v10 (2026-12-23), part 3 of 5  ->  sheet tab "leads_transcripts"      Coefficient: every hour, at about :35
 * v10 splits the one large query (v9) into four, so that no single refresh loads the CRM replica for long.
 * Parts: 1 leads, 2 leads_calls, 3 leads_transcripts, 4 leads_unassigned, 5 leads_check_counts (once a day). The scripts join 2 and 3 to 1 by lead_id
 * (EmailInfra.gs joinLeadsPartsGs_, js/core-sheets-fetch.js joinLeadsCalls) and find columns by header name: keep the names. Header in row 2, as in "leads".
 * ROWS: one per lead of the "leads" tab with a transcribed call (2026-12-31: Pipeline leads too). call_transcripts = "2026-12-11 14:05 Phone RM Name
 *   [quality 2.6/5]: text || ...", newest first. A cell holds 50,000 characters, so a longer text goes on in call_transcripts_2 and _3 (45,000 each).
 *   transcripts_total = how many calls that is, so the scripts can check that they read them all.
 * PRIVACY: transcripts are what the customer and the RM said. Keep this tab out of any shared copy. No phone column is read.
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

calls AS (
    SELECT d.lead_id, d.call_date_time AS call_at, 'P' AS src, d.id AS tid,
           d.user_id,
           (SELECT ROUND(AVG(j.score), 2) FROM JSON_TABLE(CASE WHEN JSON_VALID(t.scores) AND JSON_TYPE(t.scores) = 'ARRAY' THEN t.scores ELSE '[]' END,
                   '$[*]' COLUMNS (score DECIMAL(6,2) PATH '$.score')) j WHERE j.score > 0) AS q
    FROM engage.device_call_logs d
    JOIN scope s ON s.lead_id = d.lead_id
    JOIN engage.device_call_transcripts t ON t.device_call_log_id = d.id
    WHERE d.deleted_at IS NULL
    UNION ALL
    SELECT cl.object_id, cd.created_at, 'D', cd.id,
           cd.user_id,
           (SELECT ROUND(AVG(j.score), 2) FROM JSON_TABLE(CASE WHEN JSON_VALID(t.scores) AND JSON_TYPE(t.scores) = 'ARRAY' THEN t.scores ELSE '[]' END,
                   '$[*]' COLUMNS (score DECIMAL(6,2) PATH '$.score')) j WHERE j.score > 0)
    FROM engage.call_logs cl
    JOIN scope s ON s.lead_id = cl.object_id
    JOIN engage.call_details cd ON cd.call_log_id = cl.id
    JOIN engage.call_detail_transcripts t ON t.call_detail_id = cd.id
    WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL
),
ranked AS (
    SELECT c.*, ROW_NUMBER() OVER (PARTITION BY c.lead_id ORDER BY c.call_at DESC, c.src DESC, c.tid DESC) AS rn
    FROM calls c
),
-- One JSON object per lead, keyed by the zero-padded call number: MySQL stores object keys sorted, so '$.*' returns the calls
-- newest first. (GROUP_CONCAT is cut at 5,120 characters on this server; v9's window JSON_ARRAYAGG built every lead's full
-- text once per CALL.)
per_lead AS (
    SELECT r.lead_id, COUNT(*) AS n,
           JSON_EXTRACT(JSON_OBJECTAGG(LPAD(r.rn, 6, '0'),
               TRIM(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                   CONCAT(DATE_FORMAT(r.call_at, '%Y-%m-%d %H:%i'), ' ', IF(r.src = 'P', 'Phone', 'Dialer'), ' ',
                          COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), 'Unknown'),
                          CASE WHEN r.q IS NOT NULL THEN CONCAT(' [quality ', r.q, '/5]') ELSE '' END, ': ',
                          COALESCE(tp.indic_transcript, tp.sarvam_transcript, td.indic_transcript, td.sarvam_transcripts, '')),
                   '\r', ' '), '\n', ' '), CHAR(9), ' '), '|', '/'), '"', ''''), '\\', '/'))), '$.*') AS arr
    FROM ranked r
    LEFT JOIN users u ON u.id = r.user_id
    LEFT JOIN engage.device_call_transcripts tp ON r.src = 'P' AND tp.device_call_log_id = r.tid
    LEFT JOIN engage.call_detail_transcripts td ON r.src = 'D' AND td.call_detail_id = r.tid
    GROUP BY r.lead_id
),
texts AS (
    SELECT p.lead_id, p.n, REPLACE(SUBSTRING(CAST(p.arr AS CHAR), 3, CHAR_LENGTH(CAST(p.arr AS CHAR)) - 4), '", "', ' || ') AS t
    FROM per_lead p
)
SELECT lead_id,
       LEFT(t, 45000)              AS call_transcripts,
       NOW()                       AS refreshed_at,
       SUBSTRING(t, 45001, 45000)  AS call_transcripts_2,
       SUBSTRING(t, 90001, 45000)  AS call_transcripts_3,
       n                           AS transcripts_total
FROM texts;
