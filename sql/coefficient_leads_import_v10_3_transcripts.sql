/*
 * LEADS IMPORT v10 (2026-12-23), part 3 of 5  ->  sheet tab "leads_transcripts"      Coefficient: every hour, at about :35
 * v10 splits the one large query (v9) into four, so that no single refresh loads the CRM replica for long.
 * Parts: 1 leads, 2 leads_calls, 3 leads_transcripts, 4 leads_unassigned, 5 leads_check_counts (once a day). The scripts join 2 and 3 to 1 by lead_id
 * (EmailInfra.gs joinLeadsPartsGs_, js/core-sheets-fetch.js joinLeadsCalls) and find columns by header name: keep the names. Header in row 2, as in "leads".
 * ROWS: one per '7 days' lead of the "leads" tab with a transcribed call. Pipeline leads are left out: v9 built their text and
 *   then blanked it. call_transcripts = "2026-12-11 14:05 Phone RM Name [quality 2.6/5]: text || ...", newest first, cut at
 *   45,000 characters (a cell holds 50,000).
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
    SELECT r.lead_id,
           JSON_EXTRACT(JSON_OBJECTAGG(LPAD(r.rn, 6, '0'),
               TRIM(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(
                   CONCAT(DATE_FORMAT(r.call_at, '%Y-%m-%d %H:%i'), ' ', IF(r.src = 'P', 'Phone', 'Dialer'), ' ',
                          COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), 'Unknown'),
                          CASE WHEN r.q IS NOT NULL THEN CONCAT(' [quality ', r.q, '/5]') ELSE '' END, ': ',
                          COALESCE(tp.indic_transcript, td.indic_transcript, td.sarvam_transcripts, '')),
                   '\r', ' '), '\n', ' '), CHAR(9), ' '), '|', '/'), '"', ''''), '\\', '/'))), '$.*') AS arr
    FROM ranked r
    LEFT JOIN users u ON u.id = r.user_id
    LEFT JOIN engage.device_call_transcripts tp ON r.src = 'P' AND tp.device_call_log_id = r.tid
    LEFT JOIN engage.call_detail_transcripts td ON r.src = 'D' AND td.call_detail_id = r.tid
    GROUP BY r.lead_id
)

SELECT p.lead_id,
       LEFT(REPLACE(SUBSTRING(CAST(p.arr AS CHAR), 3, CHAR_LENGTH(CAST(p.arr AS CHAR)) - 4), '", "', ' || '), 45000) AS call_transcripts,
       NOW() AS refreshed_at
FROM per_lead p;
