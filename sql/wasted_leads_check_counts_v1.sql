/* Wasted-lead check counts v1 (2026-12-22) - Coefficient import into the `Wasted_Leads_MySQL` tab of Region Wise Leads.
 * One row per check: check, leads, counted_at. WastedLeads.gs compares these with the counts it builds from the leads tab
 * (leads import v8) and logs every difference in `Wasted_Leads_History` (owner: "keep history when it was not same as
 * metabase").
 * SAME SCOPE as leads import v8 (team tree under 5022 + 35083, 7-day assignments, 30-day Opportunity+ pipeline, unowned
 * digital leads, Meta pool) and the SAME definitions (Presales Team/WASTED_LEADS_PLAN.md section 4), computed straight from
 * the CRM tables - so a difference means the sheet's logic or its import is off, or the two refreshed at different times.
 * Digital sources, open leads (stage not Booked / Cancel / Closed, no closing reason), project region parent not 16 / 25.
 * 4a here = no visit status at all; the sheet splits that into 4a + 4n (visit only in a comment / call), and compares the sum.
 * The scope CTEs (TeamCTE .. scope) are copied from coefficient_leads_import_v8.sql - change both together.
 * Counts only: no customer data. Change log: sql/CHANGELOG.md.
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

unowned AS (
    SELECT l.id AS lead_id
    FROM leads l
    JOIN sources s         ON s.id = l.source_id AND s.digital = 1
    JOIN object_stages os  ON os.id = l.lead_stage_id
    WHERE l.deleted_at IS NULL
      AND l.created_at >= CURDATE() - INTERVAL 6 DAY
      AND l.closing_reason IS NULL
      AND os.stage_id NOT IN (7, 8, 9)
      AND l.assign_id IS NULL
      AND l.presale_rm_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM lead_claims c WHERE c.lead_id = l.id AND c.deleted_at IS NULL)
),

-- Every lead the sheet holds, once: open, digital, region not excluded
lead_set AS (
    SELECT l.id AS lead_id, l.created_at, os.stage_id, os.created_at AS stage_at,
           (u.lead_id IS NOT NULL) AS is_unowned
    FROM (SELECT lead_id FROM scope UNION SELECT lead_id FROM unowned) a
    JOIN leads l              ON l.id = a.lead_id AND l.deleted_at IS NULL AND l.closing_reason IS NULL
    JOIN sources s            ON s.id = l.source_id AND s.digital = 1
    JOIN object_stages os     ON os.id = l.lead_stage_id AND os.stage_id NOT IN (7, 8, 9)
    LEFT JOIN projects p      ON p.id = l.project_id
    LEFT JOIN regions reg     ON reg.id = p.region_id
    LEFT JOIN region_parents rpu ON rpu.id = reg.parent_region_id
    LEFT JOIN unowned u       ON u.lead_id = l.id
    WHERE (rpu.id IS NULL OR rpu.id NOT IN (16, 25))
),

last_log AS (
    SELECT h.lead_id, MAX(h.created_at) AS last_at
    FROM internal_status_history h JOIN lead_set ls ON ls.lead_id = h.lead_id
    WHERE h.deleted_at IS NULL
    GROUP BY h.lead_id
),

visit_last AS (
    SELECT x.lead_id, x.name, x.action_date
    FROM (
        SELECT h.lead_id, lis.name, h.action_date,
               ROW_NUMBER() OVER (PARTITION BY h.lead_id ORDER BY h.created_at DESC, h.id DESC) AS rv
        FROM internal_status_history h
        JOIN lead_set ls             ON ls.lead_id = h.lead_id
        JOIN lead_internal_status lis ON lis.id = h.internal_status_id
        WHERE h.deleted_at IS NULL AND h.internal_status_id IS NOT NULL
    ) x
    WHERE x.rv = 1
),

-- Newest transcribed call (phone or dialer) of each Suspect lead: both intents
tx_last AS (
    SELECT y.lead_id, y.visit_intent, y.opp_intent
    FROM (
        SELECT t.lead_id, t.visit_intent, t.opp_intent,
               ROW_NUMBER() OVER (PARTITION BY t.lead_id ORDER BY t.call_at DESC) AS rn
        FROM (
            SELECT d.lead_id, d.call_date_time AS call_at, tr.visit_intent, tr.opp_intent
            FROM engage.device_call_logs d
            JOIN lead_set ls ON ls.lead_id = d.lead_id AND ls.stage_id = 10
            JOIN engage.device_call_transcripts tr ON tr.device_call_log_id = d.id
            WHERE d.deleted_at IS NULL
            UNION ALL
            SELECT cl.object_id, cd.created_at, tr.visit_intent, tr.opp_intent
            FROM engage.call_logs cl
            JOIN lead_set ls ON ls.lead_id = cl.object_id AND ls.stage_id = 10
            JOIN engage.call_details cd ON cd.call_log_id = cl.id
            JOIN engage.call_detail_transcripts tr ON tr.call_detail_id = cd.id
            WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL
        ) t
    ) y
    WHERE y.rn = 1
),

per_lead AS (
    SELECT ls.lead_id, ls.is_unowned,
           (ls.stage_id = 1 AND ls.created_at < NOW() - INTERVAL 30 MINUTE)                       AS c2,
           (ls.stage_id = 10
            AND JSON_VALID(tx.visit_intent) AND JSON_VALID(tx.opp_intent)
            AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(tx.visit_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(tx.visit_intent, '$.jev.intent'))) = 'true'
            AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(tx.opp_intent, '$.ollama.intent')),   JSON_UNQUOTE(JSON_EXTRACT(tx.opp_intent, '$.jev.intent')))   = 'true') AS c3a,
           (ls.stage_id = 10 AND ls.created_at < NOW() - INTERVAL 72 HOUR
            AND GREATEST(COALESCE(ll.last_at, ls.stage_at), ls.stage_at) < NOW() - INTERVAL 48 HOUR) AS c3b,
           (ls.stage_id = 3 AND ls.stage_at < NOW() - INTERVAL 3 DAY AND vl.lead_id IS NULL)       AS c4a,
           (vl.name LIKE '%Arranged%' AND DATE(vl.action_date) < CURDATE())                        AS c4b
    FROM lead_set ls
    LEFT JOIN last_log ll   ON ll.lead_id = ls.lead_id
    LEFT JOIN visit_last vl ON vl.lead_id = ls.lead_id
    LEFT JOIN tx_last tx    ON tx.lead_id = ls.lead_id
)

SELECT '1a' AS `check`, SUM(is_unowned) AS leads, NOW() AS counted_at FROM per_lead
UNION ALL SELECT '1b', COUNT(*), NOW()
    FROM fb_ad_leads f
    LEFT JOIN projects p         ON p.id = f.project_id
    LEFT JOIN regions reg        ON reg.id = p.region_id
    LEFT JOIN region_parents rpu ON rpu.id = reg.parent_region_id
    WHERE f.deleted_at IS NULL AND f.lead_id IS NULL
      AND f.created_at >= CURDATE() - INTERVAL 6 DAY
      AND CAST(f.is_added AS UNSIGNED) IN (0, 77)
      AND (rpu.id IS NULL OR rpu.id NOT IN (16, 25))
UNION ALL SELECT '2',  SUM(c2),  NOW() FROM per_lead
UNION ALL SELECT '3a', SUM(c3a), NOW() FROM per_lead
UNION ALL SELECT '3b', SUM(c3b), NOW() FROM per_lead
UNION ALL SELECT '4a', SUM(c4a), NOW() FROM per_lead
UNION ALL SELECT '4b', SUM(c4b), NOW() FROM per_lead
