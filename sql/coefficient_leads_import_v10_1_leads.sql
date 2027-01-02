/*
 * LEADS IMPORT v10 (2026-12-23), part 1 of 5  ->  sheet tab "leads"      Coefficient: every hour, at about :25
 * v10 splits the one large query (v9) into four, so that no single refresh loads the CRM replica for long.
 * Parts: 1 leads, 2 leads_calls, 3 leads_transcripts, 4 leads_unassigned, 5 leads_check_counts (once a day). The scripts join 2 and 3 to 1 by lead_id
 * (EmailInfra.gs joinLeadsPartsGs_, js/core-sheets-fetch.js joinLeadsCalls) and find columns by header name: keep the names. Header in row 2, as in "leads".
 * ROWS: row_scope '7 days' = the team's claims / current assignments of the last 7 days, one row per lead x RM;
 *   'Pipeline' = the team's open leads in Opportunity+ entered in the last 30 days. Unowned leads and Meta forms are in part 4.
 * COLUMNS: v9's, same names and order, without the call-transcript columns (parts 2 and 3) and the Meta form columns (part 4).
 *   Last one since 2026-12-24, for the Stale Leads checks: other_lead_visit_done_at.
 *   crm_assigned_rm (2026-12-29) = who the CRM has the lead assigned to now, blank for nobody or someone who left. RM stays the
 *   claimer / assignee of the row. The RM / TL app lists a lead under crm_assigned_rm (SalesAppQueue.gs).
 *   comments_total (2026-12-31) = entries in internal_status_comments, so the scripts can check they read them all.
 *   last_rm_call_at (2027-01-02, last column) = newest call by the RM the CRM has the lead with (else the row's RM), with or without a comment.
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
ish_ranked AS (
    SELECT h.lead_id, h.id, h.created_at, h.updated_at, h.calling_status, cst.name AS call_status_name, h.followup_date,
           h.internal_status_id, h.action_date,
           TRIM(REPLACE(REPLACE(REPLACE(COALESCE(h.comment, ''), '\r', ' '), '\n', ' '), '|', '/')) AS comment_clean,
           COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), 'Unknown') AS by_name,
           ROW_NUMBER() OVER (PARTITION BY h.lead_id ORDER BY h.created_at DESC, h.id DESC) AS rn,
           -- 2027-01-02: the CRM can save one visit as two entries of the same second and then edits only one of them: that one is current
           ROW_NUMBER() OVER (PARTITION BY h.lead_id ORDER BY h.created_at DESC, h.updated_at DESC, h.id DESC) AS r_edit
    FROM internal_status_history h
    JOIN scope s ON s.lead_id = h.lead_id
    LEFT JOIN users u ON u.id = COALESCE(h.created_by, h.user_id)
    LEFT JOIN calling_status cst ON cst.id = h.calling_status
    WHERE h.deleted_at IS NULL
),
-- 2026-12-31: EVERY comment of a lead. Once a visit is logged, the CRM keeps the later call comments in engage.comments only, and just edits the
-- visit's own entry above. So: the status history, plus each comment that is neither in it nor a stage change (those are in stage_comments).
log_all AS (
    SELECT lead_id, id, created_at, by_name, call_status_name, comment_clean, 0 AS extra
    FROM ish_ranked
    UNION ALL
    SELECT c.object_id, c.id, c.created_at,
           COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), 'Unknown'),
           NULLIF(TRIM(c.calling_status), ''),
           TRIM(REPLACE(REPLACE(REPLACE(COALESCE(c.comments, ''), '\r', ' '), '\n', ' '), '|', '/')), 1
    FROM engage.comments c
    JOIN scope s ON s.lead_id = c.object_id
    LEFT JOIN users u ON u.id = c.user_id
    WHERE c.type = 1 AND c.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM internal_status_history h WHERE h.lead_id = c.object_id AND h.deleted_at IS NULL
                        AND h.created_at BETWEEN c.created_at - INTERVAL 10 SECOND AND c.created_at + INTERVAL 10 SECOND)
      AND NOT EXISTS (SELECT 1 FROM object_stages o WHERE o.object_id = c.object_id AND o.deleted_at IS NULL
                        AND o.created_at BETWEEN c.created_at - INTERVAL 10 SECOND AND c.created_at + INTERVAL 10 SECOND)
),
log_ranked AS (
    SELECT a.*, ROW_NUMBER() OVER (PARTITION BY lead_id ORDER BY created_at, extra, id) AS n_asc,
           ROW_NUMBER() OVER (PARTITION BY lead_id ORDER BY (extra = 0 OR call_status_name IS NOT NULL) DESC, created_at DESC, extra DESC, id DESC) AS rn
    FROM log_all a
),
-- Oldest first. Built as JSON (keys sorted), because GROUP_CONCAT is cut at 5,120 characters on this server. comments_total: how many there are, so
-- that the scripts can check that they read them all.
ish_agg AS (
    SELECT t.lead_id, t.comments_total,
           LEFT(REPLACE(SUBSTRING(CAST(t.arr AS CHAR), 3, CHAR_LENGTH(CAST(t.arr AS CHAR)) - 4), '", "', ' | '), 49000) AS internal_status_comments
    FROM (
        SELECT lead_id, COUNT(*) AS comments_total,
               JSON_EXTRACT(JSON_OBJECTAGG(LPAD(n_asc, 6, '0'),
                   REPLACE(REPLACE(REGEXP_REPLACE(CONCAT(by_name, ': ',
                               CASE WHEN call_status_name IS NULL THEN comment_clean
                                    WHEN comment_clean = '' THEN CONCAT('[', call_status_name, ']')
                                    ELSE CONCAT('[', call_status_name, '] ', comment_clean) END,
                               ' - ', DATE_FORMAT(created_at, '%Y-%m-%d %H:%i')), '[[:cntrl:]]', ' '), '"', ''''), '\\', '/')), '$.*') AS arr
        FROM log_ranked
        GROUP BY lead_id
    ) t
),
ish_last AS (
    SELECT n.lead_id, n.created_at AS last_connect_time, n.comment_clean AS last_comment, n.call_status_name AS last_connect,
           r.followup_date AS next_followup_at,  -- v6
           r.updated_at AS last_log_updated_at   -- v9: the CRM keeps editing a visit-status entry in place
    FROM log_ranked n
    LEFT JOIN ish_ranked r ON r.lead_id = n.lead_id AND r.r_edit = 1
    WHERE n.rn = 1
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

-- 2027-01-02: newest call of each RM on the lead. Every outgoing call, and an incoming one that was answered.
rm_calls AS (
    SELECT x.lead_id, x.user_id, MAX(x.at) AS last_call_at
    FROM (
        SELECT d.lead_id, d.user_id, d.call_date_time AS at
        FROM engage.device_call_logs d
        JOIN scope s ON s.lead_id = d.lead_id
        WHERE d.deleted_at IS NULL AND (d.call_type = 'Outgoing' OR d.duration > 0)
        UNION ALL
        SELECT cl.object_id, COALESCE(cd.user_id, cl.user_id), COALESCE(cd.created_at, cl.created_at)
        FROM engage.call_logs cl
        JOIN scope s ON s.lead_id = cl.object_id
        LEFT JOIN engage.call_details cd ON cd.call_log_id = cl.id
        WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL
    ) x
    WHERE x.at <= NOW()
    GROUP BY x.lead_id, x.user_id
),

-- v6: visits (Visit / Revisit / HPOP / Video Presentation, Arranged or Done)
visit_rows AS (
    SELECT h.lead_id, h.created_at, h.action_date, h.internal_status_id, lis.name,   -- v10: from ish_ranked, not a second read
           ROW_NUMBER() OVER (PARTITION BY h.lead_id ORDER BY h.created_at DESC, h.id DESC) AS rv
    FROM ish_ranked h
    JOIN lead_internal_status lis ON lis.id = h.internal_status_id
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

-- Leads of this tab that are ALSO in the "leads_unassigned" tab (no owner now): their row there is the primary one.
-- Same conditions as part 4 - change both together.
unowned AS (
    SELECT l.id AS lead_id
    FROM scope sc
    JOIN leads l           ON l.id = sc.lead_id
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
),

-- 2026-12-24: newest visit DONE on ANOTHER lead of the same customer, whoever owns that lead
other_visit AS (
    SELECT s.lead_id, MAX(COALESCE(h.action_date, h.created_at)) AS other_lead_visit_done_at
    FROM scope s
    JOIN leads l                   ON l.id = s.lead_id
    JOIN leads l2                  ON l2.client_id = l.client_id AND l2.id <> l.id AND l2.deleted_at IS NULL
    JOIN internal_status_history h ON h.lead_id = l2.id AND h.deleted_at IS NULL AND h.internal_status_id IN (2, 4, 6, 8)
    GROUP BY s.lead_id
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
    curr_os.created_at                                                             AS current_stage_at,   -- v8
    CASE WHEN s.digital = 1 THEN 'Yes' ELSE 'No' END                               AS is_digital,         -- v8
    fo.first_assigned_at,                                                                                 -- v8
    -- its Unassigned row is the primary one. NOT an EXISTS subquery here: in the same CASE as the ROW_NUMBER() below,
    -- MySQL returned EXISTS = false for every row (tested 22 Dec: 226 leads with two Yes rows); the join is correct.
    CASE WHEN uoj.lead_id IS NOT NULL THEN 'No'
         WHEN ROW_NUMBER() OVER (PARTITION BY b.lead_id
                                 ORDER BY (b.lead_closed_at IS NULL) DESC, b.lead_assigned_at DESC, b.userid) = 1
         THEN 'Yes' ELSE 'No' END                                                  AS is_primary_row,     -- v8
    il.last_log_updated_at,                                                                               -- v9
    NOW()                                                                          AS refreshed_at,       -- v10
    ov.other_lead_visit_done_at,                                                                          -- 2026-12-24
    NULLIF(TRIM(CONCAT(COALESCE(uac.first_name, ''), ' ', COALESCE(uac.last_name, ''))), '') AS crm_assigned_rm,   -- 2026-12-29
    COALESCE(ia.comments_total, 0)                                                  AS comments_total,    -- 2026-12-31
    rc.last_call_at                                                                AS last_rm_call_at     -- 2027-01-02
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
LEFT JOIN users upr              ON upr.id = l.presale_rm_id
LEFT JOIN assign_leads ac        ON ac.id = l.assign_id AND ac.deleted_at IS NULL
LEFT JOIN users uac              ON uac.id = ac.assign_to AND uac.is_active = 1
LEFT JOIN rm_calls rc            ON rc.lead_id = b.lead_id AND rc.user_id = COALESCE(uac.id, b.userid)
LEFT JOIN assign_first af        ON af.lead_id = b.lead_id AND af.assign_to = b.userid
LEFT JOIN visit_agg va           ON va.lead_id = b.lead_id
LEFT JOIN visit_rows vl          ON vl.lead_id = b.lead_id AND vl.rv = 1
LEFT JOIN lead_flags lf          ON lf.lead_id = b.lead_id
LEFT JOIN first_owner fo         ON fo.lead_id = b.lead_id
LEFT JOIN unowned uoj            ON uoj.lead_id = b.lead_id
LEFT JOIN other_visit ov         ON ov.lead_id = b.lead_id
WHERE (rpu.id IS NULL OR rpu.id NOT IN (16, 25));
