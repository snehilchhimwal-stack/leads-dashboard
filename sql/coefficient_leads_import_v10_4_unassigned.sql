/*
 * LEADS IMPORT v10 (2026-12-23), part 4 of 5  ->  sheet tab "leads_unassigned"      Coefficient: every hour, at about :20
 * v10 splits the one large query (v9) into four, so that no single refresh loads the CRM replica for long.
 * Parts: 1 leads, 2 leads_calls, 3 leads_transcripts, 4 leads_unassigned, 5 leads_check_counts (once a day). The scripts join 2 and 3 to 1 by lead_id
 * (EmailInfra.gs joinLeadsPartsGs_, js/core-sheets-fetch.js joinLeadsCalls) and find columns by header name: keep the names. Header in row 2, as in "leads".
 * ROWS: row_scope 'Unassigned' = open digital CRM leads of the last 7 days with no assignment, presales RM or active claim;
 *   'Meta pool' = Meta forms (fb_ad_leads, is_added 0 / 77) of the last 7 days that never became a CRM lead (pool_id set).
 * Read by the Stale Leads tab and the Meta forms email only. The first refresh after 09:00 feeds that email.
 * PRIVACY: fb_ad_leads.phone is compared inside pool_src (repeat form, empty field) and never output. No other customer field is read.
 * pool_same_project_lead / pool_other_project_lead: a lead the same person already has through another Meta form of the window. A form without a
 *   project takes the project of its campaign's leads.
 * No Coefficient parameter tokens (double-curly-brace syntax) anywhere, comments included.
 * Every change gets an entry at the top of sql/CHANGELOG.md in the same commit.
 */

-- Every Meta form of the window, for the Meta pool flags. ph = last 10 digits of the phone: compared only, never output
WITH pool_src AS (
    SELECT x.id, x.ph = '' AS phone_empty,
           CASE WHEN x.ph <> '' THEN LEAD(x.created_at) OVER (PARTITION BY x.ph ORDER BY x.created_at, x.id) END AS next_same_person_at,
           CASE WHEN x.cid <> 0 THEN MAX(CASE WHEN x.st IN (1, 2, 78, 79) THEN x.created_at END) OVER (PARTITION BY x.cid) END AS campaign_last_processed_at,
           CASE WHEN x.ph <> '' AND x.fp IS NOT NULL THEN MAX(x.crm_lead_id) OVER (PARTITION BY x.ph, COALESCE(x.lead_project, x.fp)) END AS same_project_lead,
           CASE WHEN x.ph <> '' THEN MAX(x.crm_lead_id) OVER (PARTITION BY x.ph) END AS any_project_lead
    FROM (SELECT f.id, f.created_at, COALESCE(f.campaign_id, 0) AS cid, CAST(f.is_added AS UNSIGNED) AS st,
                 RIGHT(REGEXP_REPLACE(COALESCE(f.phone, ''), '[^0-9]', ''), 10) AS ph,
                 l.id AS crm_lead_id, l.project_id AS lead_project,
                 COALESCE(f.project_id, CASE WHEN COALESCE(f.campaign_id, 0) <> 0 THEN MAX(l.project_id) OVER (PARTITION BY f.campaign_id) END) AS fp
          FROM fb_ad_leads f
          LEFT JOIN leads l ON l.id = f.lead_id AND l.deleted_at IS NULL
          WHERE f.deleted_at IS NULL AND f.created_at >= CURDATE() - INTERVAL 6 DAY) x   -- UNOWNED_DAYS
),

-- Digital CRM leads with no owner. Same conditions as `unowned` in part 1 - change both together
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
)

SELECT
    'Unassigned'                                       AS row_scope,
    COALESCE(rpu.name, 'Unassigned')                   AS region,
    reg.name                                           AS project_region,
    l.id                                               AS lead_id,
    ''                                                 AS RM,
    p.name                                             AS project,
    l.created_at                                       AS lead_created_at,
    gs.name                                            AS group_source,
    st.name                                            AS current_stage,
    os.created_at                                      AS current_stage_at,
    uo.last_activity_at                                AS last_connect_time,
    (SELECT COUNT(*) FROM engage.device_call_logs d WHERE d.lead_id = l.id AND d.deleted_at IS NULL AND d.call_type = 'Outgoing')
      + (SELECT COUNT(*) FROM engage.call_logs c WHERE c.object_id = l.id AND c.type IN (1, 4) AND c.deleted_at IS NULL)
                                                       AS call_attempts,
    'Yes'                                              AS is_digital,
    uo.first_assigned_at                               AS first_assigned_at,
    'Yes'                                              AS is_primary_row,
    NULL                                               AS pool_id,
    NULL                                               AS pool_status,
    NULL                                               AS pool_campaign,
    NULL                                               AS pool_campaign_id,
    NULL                                               AS pool_repeat_2min,
    NULL                                               AS pool_later_processed,
    NULL                                               AS pool_phone_empty,
    NOW()                                              AS refreshed_at,
    NULL                                               AS pool_same_project_lead,
    NULL                                               AS pool_other_project_lead
FROM unowned uo
JOIN leads l                     ON l.id = uo.lead_id
JOIN object_stages os            ON os.id = l.lead_stage_id
JOIN stages st                   ON st.id = os.stage_id
LEFT JOIN sources s              ON s.id = l.source_id
LEFT JOIN group_sources gs       ON gs.id = s.group_source_id
LEFT JOIN projects p             ON p.id = l.project_id
LEFT JOIN regions reg            ON reg.id = p.region_id
LEFT JOIN region_parents rpu     ON rpu.id = reg.parent_region_id
WHERE (rpu.id IS NULL OR rpu.id NOT IN (16, 25))

UNION ALL
SELECT
    'Meta pool', COALESCE(rpu.name, 'Unassigned'), reg.name, NULL, '', p.name, f.created_at,
    COALESCE(NULLIF(f.platform, ''), 'meta'), NULL, NULL, NULL, NULL, 'Yes', NULL, 'Yes', f.id,
    CASE CAST(f.is_added AS UNSIGNED) WHEN 0 THEN 'Not processed' WHEN 77 THEN 'In auto-call queue' END,       -- pool_status
    LEFT(REPLACE(REPLACE(f.campaign_name, '|', '/'), '\n', ' '), 200),                                         -- pool_campaign
    CAST(NULLIF(f.campaign_id, 0) AS CHAR),                                  -- text: 18 digits, a sheet number would round it
    CASE WHEN ps.next_same_person_at < f.created_at + INTERVAL 2 MINUTE THEN 'Yes' ELSE 'No' END,              -- repeat form
    CASE WHEN ps.campaign_last_processed_at > f.created_at THEN 'Yes' ELSE 'No' END,                           -- skipped
    CASE WHEN ps.phone_empty THEN 'Yes' ELSE 'No' END,
    NOW(),
    ps.same_project_lead,
    CASE WHEN ps.same_project_lead IS NULL THEN ps.any_project_lead END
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
