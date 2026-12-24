/*
 * LEADS IMPORT v10 (2026-12-23), part 5 of 5  ->  sheet tab "leads_check_counts"      Coefficient: once a day, 12:00 noon
 *
 * The noon check of the Stale Leads tab: the number of leads in each check, counted straight in MySQL. One row per check: check,
 * leads, counted_at. The script (WastedLeads.gs) compares each new count once with the tab, logs differences in Stale_Leads_History
 * and shows the result in the 13:00 and 17:00 Stale Leads emails. No email waits for this tab. Replaces wasted_leads_check_counts_v2.sql.
 * Rules as redefined with the owner on 2026-12-23 (WastedLeads.gs header). Compare with the tab's column "Comparable with MySQL",
 * NOT with "Leads": groups decided from the wording of an RM's note (4n, and part of 4a / 4b) can't be counted in SQL, and check 5 (passed leads) is not counted here.
 *   4a here = not started by the current RM, or follow-up overdue and 48 h silent, or visit intent on a call of the last 7 days;
 *           never when the customer already has a visit done on another lead (2026-12-24)
 *   4b here = arranged day passed, follow-up overdue and nothing updated for 48 h
 * The scope CTEs (TeamCTE .. scope) are copied from coefficient_leads_import_v10_1_leads.sql - change both together.
 * Counts only: no customer data (fb_ad_leads.phone is compared inside the query, never output). Change log: sql/CHANGELOG.md.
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
    SELECT l.id AS lead_id, curr.created_at AS stage_at, l.assign_id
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
-- v10: STRAIGHT_JOIN keeps MySQL on "pipeline leads first, then their assignment". Left to itself it started from every
-- assignment the team ever had: 13 s of the import's 38 s (23 Dec), against under 1 s.
pipe_assigned AS (
    SELECT pl.lead_id, al.assign_to AS userid, al.created_at AS lead_assigned_at
    FROM pipe_leads pl
    STRAIGHT_JOIN assign_leads al ON al.id = pl.assign_id AND al.deleted_at IS NULL
    STRAIGHT_JOIN FilterTeam ft   ON ft.child_id = al.assign_to
    LEFT JOIN pipe_claimed pc     ON pc.lead_id = pl.lead_id AND pc.rn = 1
    WHERE pc.lead_id IS NULL
),

scope AS (
    SELECT lead_id FROM scope7
    UNION
    SELECT lead_id FROM pipe_claimed WHERE rn = 1
    UNION
    SELECT lead_id FROM pipe_assigned
),

-- Status history: one row per lead, full log + newest entry

unowned AS (   -- never given to anyone: an RM who had the lead once has closed it (owner, 2026-12-23)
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
      AND NOT EXISTS (SELECT 1 FROM lead_claims c  WHERE c.lead_id = l.id)
      AND NOT EXISTS (SELECT 1 FROM assign_leads a WHERE a.lead_id = l.id)
),

-- When the lead reached its CURRENT owner in the team: active claim first, else the current assignment
owner_at AS (
    SELECT s.lead_id,
           COALESCE((SELECT MAX(lc.created_at) FROM lead_claims lc
                      WHERE lc.lead_id = s.lead_id AND lc.deleted_at IS NULL AND lc.closing_reason IS NULL
                        AND lc.user_id IN (SELECT child_id FROM FilterTeam)),
                    (SELECT al.created_at FROM leads l JOIN assign_leads al ON al.id = l.assign_id AND al.deleted_at IS NULL
                      WHERE l.id = s.lead_id AND al.assign_to IN (SELECT child_id FROM FilterTeam))) AS assigned_at
    FROM scope s
),

-- Every lead the sheet holds, once: open, digital, region not excluded, with an owner or never given to anyone
lead_set AS (
    SELECT l.id AS lead_id, l.created_at, os.stage_id, os.created_at AS stage_at, o.assigned_at, gs.name AS group_source,
           (u.lead_id IS NOT NULL) AS is_unowned
    FROM (SELECT lead_id FROM owner_at WHERE assigned_at IS NOT NULL UNION SELECT lead_id FROM unowned) a
    JOIN leads l              ON l.id = a.lead_id AND l.deleted_at IS NULL AND l.closing_reason IS NULL
    JOIN sources s            ON s.id = l.source_id AND s.digital = 1
    LEFT JOIN group_sources gs ON gs.id = s.group_source_id
    JOIN object_stages os     ON os.id = l.lead_stage_id AND os.stage_id NOT IN (7, 8, 9)
    LEFT JOIN projects p      ON p.id = l.project_id
    LEFT JOIN regions reg     ON reg.id = p.region_id
    LEFT JOIN region_parents rpu ON rpu.id = reg.parent_region_id
    LEFT JOIN unowned u       ON u.lead_id = l.id
    LEFT JOIN owner_at o      ON o.lead_id = l.id
    WHERE (rpu.id IS NULL OR rpu.id NOT IN (16, 25))
),

last_log AS (   -- newest log: when it was last edited (the CRM edits a visit-status entry in place), and its follow-up date
    SELECT x.lead_id, GREATEST(x.created_at, COALESCE(x.updated_at, x.created_at)) AS last_at, x.followup_date
    FROM (
        SELECT h.lead_id, h.created_at, h.updated_at, h.followup_date,
               ROW_NUMBER() OVER (PARTITION BY h.lead_id ORDER BY h.created_at DESC, h.id DESC) AS rn
        FROM internal_status_history h JOIN lead_set ls ON ls.lead_id = h.lead_id
        WHERE h.deleted_at IS NULL
    ) x
    WHERE x.rn = 1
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

-- Calls of the last 7 days with visit intent / both intents (Suspect and Opportunity leads)
intent_7d AS (
    SELECT t.lead_id, MAX(t.vi = 'true') AS visit_yes, MAX(t.vi = 'true' AND t.oi = 'true') AS both_yes
    FROM (
        SELECT c.lead_id,
               CASE WHEN JSON_VALID(c.visit_intent) THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(c.visit_intent, '$.ollama.intent')), JSON_UNQUOTE(JSON_EXTRACT(c.visit_intent, '$.jev.intent'))) END AS vi,
               CASE WHEN JSON_VALID(c.opp_intent)   THEN COALESCE(JSON_UNQUOTE(JSON_EXTRACT(c.opp_intent, '$.ollama.intent')),   JSON_UNQUOTE(JSON_EXTRACT(c.opp_intent, '$.jev.intent')))   END AS oi
        FROM (
            SELECT d.lead_id, tr.visit_intent, tr.opp_intent
            FROM engage.device_call_logs d
            JOIN lead_set ls ON ls.lead_id = d.lead_id AND ls.stage_id IN (3, 10)
            JOIN engage.device_call_transcripts tr ON tr.device_call_log_id = d.id
            WHERE d.deleted_at IS NULL AND d.call_date_time >= NOW() - INTERVAL 7 DAY
            UNION ALL
            SELECT cl.object_id, tr.visit_intent, tr.opp_intent
            FROM engage.call_logs cl
            JOIN lead_set ls ON ls.lead_id = cl.object_id AND ls.stage_id IN (3, 10)
            JOIN engage.call_details cd ON cd.call_log_id = cl.id
            JOIN engage.call_detail_transcripts tr ON tr.call_detail_id = cd.id
            WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL AND cd.created_at >= NOW() - INTERVAL 7 DAY
        ) c
    ) t
    GROUP BY t.lead_id
),

-- Not Updated leads that were called at least once, by anyone
called AS (
    SELECT d.lead_id FROM engage.device_call_logs d JOIN lead_set ls ON ls.lead_id = d.lead_id AND ls.stage_id = 1
    WHERE d.deleted_at IS NULL AND d.call_type = 'Outgoing'
    UNION
    SELECT cl.object_id FROM engage.call_logs cl JOIN lead_set ls ON ls.lead_id = cl.object_id AND ls.stage_id = 1
    WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL
),

flags AS (
    SELECT ls.*, vl.name AS visit_status, vl.action_date, ll.last_at,
           (ll.last_at IS NOT NULL AND (ls.assigned_at IS NULL OR ll.last_at >= ls.assigned_at))        AS started,
           (GREATEST(COALESCE(ll.last_at, ls.stage_at), ls.stage_at) < NOW() - INTERVAL 48 HOUR)       AS silent,
           (ll.followup_date IS NULL OR ll.followup_date < NOW())                                      AS overdue,
           COALESCE(i.visit_yes, 0) AS visit_yes, COALESCE(i.both_yes, 0) AS both_yes,
           (c.lead_id IS NOT NULL) AS was_called
    FROM lead_set ls
    LEFT JOIN last_log ll   ON ll.lead_id = ls.lead_id
    LEFT JOIN visit_last vl ON vl.lead_id = ls.lead_id
    LEFT JOIN intent_7d i   ON i.lead_id = ls.lead_id
    LEFT JOIN called c      ON c.lead_id = ls.lead_id
),

per_lead AS (
    SELECT f.lead_id, f.is_unowned,
           (f.stage_id = 1 AND f.created_at < NOW() - INTERVAL 30 MINUTE AND NOT f.was_called
            AND COALESCE(f.group_source, '') <> 'Clone')                                               AS c2,
           (f.stage_id = 10 AND f.both_yes)                                                            AS c3a,
           (f.stage_id = 10 AND f.created_at < NOW() - INTERVAL 72 HOUR AND f.started AND f.silent AND f.overdue) AS c3b,
           (f.stage_id = 3 AND f.stage_at < NOW() - INTERVAL 7 DAY AND f.visit_status IS NULL
            AND (NOT f.started OR (f.overdue AND f.silent) OR f.visit_yes)
            -- the customer has a visit DONE on another lead: no second one is needed (2026-12-24). As a CTE of its own MySQL failed on a temporary table.
            AND NOT EXISTS (SELECT 1 FROM leads l
                            JOIN leads l2 ON l2.client_id = l.client_id AND l2.id <> l.id AND l2.deleted_at IS NULL
                            JOIN internal_status_history h ON h.lead_id = l2.id AND h.deleted_at IS NULL AND h.internal_status_id IN (2, 4, 6, 8)
                            WHERE l.id = f.lead_id))                                                   AS c4a,
           (f.visit_status LIKE '%Arranged%' AND DATE(f.action_date) < CURDATE() AND f.overdue
            AND f.last_at < NOW() - INTERVAL 48 HOUR)                                                  AS c4b
    FROM flags f
),

-- One pass over the leads for all checks: read check by check, MySQL worked the whole list out again each time (37 s against 12 s)
totals AS (
    SELECT COALESCE(SUM(is_unowned), 0) AS n1a, COALESCE(SUM(c2), 0) AS n2, COALESCE(SUM(c3a), 0) AS n3a, COALESCE(SUM(c3b), 0) AS n3b,
           COALESCE(SUM(c4a), 0) AS n4a, COALESCE(SUM(c4b), 0) AS n4b
    FROM per_lead
),

-- Meta forms: a form is a repeat when the same person's form comes again within 2 minutes (phone compared only, never output)
pool_src AS (
    SELECT x.id, CASE WHEN x.ph <> '' AND LEAD(x.created_at) OVER (PARTITION BY x.ph ORDER BY x.created_at, x.id) < x.created_at + INTERVAL 2 MINUTE
                      THEN 1 ELSE 0 END AS is_repeat
    FROM (SELECT id, created_at, RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', ''), 10) AS ph
          FROM fb_ad_leads WHERE deleted_at IS NULL AND created_at >= CURDATE() - INTERVAL 6 DAY) x
)

SELECT '1a' AS `check`, n1a AS leads, NOW() AS counted_at FROM totals
UNION ALL SELECT '1b', COUNT(*), NOW()
    FROM fb_ad_leads f
    JOIN pool_src ps             ON ps.id = f.id AND ps.is_repeat = 0
    LEFT JOIN projects p         ON p.id = f.project_id
    LEFT JOIN regions reg        ON reg.id = p.region_id
    LEFT JOIN region_parents rpu ON rpu.id = reg.parent_region_id
    WHERE f.deleted_at IS NULL AND f.lead_id IS NULL
      AND f.created_at >= CURDATE() - INTERVAL 6 DAY
      AND CAST(f.is_added AS UNSIGNED) IN (0, 77)
      AND (rpu.id IS NULL OR rpu.id NOT IN (16, 25))
UNION ALL SELECT '2', n2, NOW() FROM totals
UNION ALL SELECT '3a', n3a, NOW() FROM totals
UNION ALL SELECT '3b', n3b, NOW() FROM totals
UNION ALL SELECT '4a', n4a, NOW() FROM totals
UNION ALL SELECT '4b', n4b, NOW() FROM totals
