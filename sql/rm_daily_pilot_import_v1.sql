/*
 * ==============================================================================
 * RM daily report PILOT - Coefficient MySQL import into the tab `rm_pilot`
 * (sheet "Region Wise Leads"). v1, 2026-12-12.
 *
 * Feeds RmDailyPilot.gs, which emails each pilot RM their own daily list.
 * NOTE: no Coefficient parameter tokens (double-curly-brace syntax) anywhere in
 * this file - the import is plain SQL.
 *
 * To add an RM to the pilot: add their CRM user id to `me` below AND their
 * RM_Hierarchy name to the script property RM_PILOT_PEOPLE (RmDailyPilot.gs).
 *   432513 = the first pilot RM (Pre Sales team 2)
 *
 * Two kinds of row (column row_kind), one import:
 *   open      - every lead the RM holds now, stage not Closed: assigned to
 *               them (assign_leads, current assignment) or in their own
 *               bucket (leads.presale_rm_id, no assignment). One row per lead.
 *   activity  - every HPOP Done / Visit Done / Revisit Done / Video Call Done
 *               (internal_status_history.internal_status_id 2 / 4 / 6 / 8) in
 *               the last 30 days, by anyone, on any lead the RM has ever held,
 *               claimed or been presale RM of. Presales visits are usually
 *               logged by the sales RM after handoff (DECISIONS D008), so the
 *               lead need not be in the RM's bucket any more.
 *
 * Privacy: no phone numbers, no customer names (no clients.name), no comment
 * text. Only the latest call status and its time.
 *
 * Header row = row 2 (Coefficient's banner is row 1), data from row 3 - the
 * same layout as the `leads` tab.
 * ==============================================================================
 */

WITH me AS (
    SELECT 432513 AS uid
),

-- Leads held now: current assignment, or own bucket with no assignment
held AS (
    SELECT l.id AS lead_id, al.assign_to AS uid, 'assigned' AS held_as, al.created_at AS held_since
    FROM assign_leads al
    JOIN leads l ON l.assign_id = al.id AND l.deleted_at IS NULL
    WHERE al.assign_to IN (SELECT uid FROM me) AND al.deleted_at IS NULL
    UNION ALL
    SELECT l.id, l.presale_rm_id, 'own bucket', l.updated_at
    FROM leads l
    WHERE l.presale_rm_id IN (SELECT uid FROM me) AND l.assign_id IS NULL AND l.deleted_at IS NULL
),
open_held AS (
    SELECT h.lead_id, h.uid, h.held_as, h.held_since
    FROM held h
    JOIN leads l             ON l.id = h.lead_id
    LEFT JOIN object_stages os ON os.id = l.lead_stage_id
    LEFT JOIN stages st      ON st.id = os.stage_id
    WHERE COALESCE(st.name, '') <> 'Closed'
),

-- Latest call status per open lead
ish_last AS (
    SELECT x.lead_id, x.last_connect, x.last_connect_time
    FROM (
        SELECT h.lead_id, cs.name AS last_connect, h.created_at AS last_connect_time,
               ROW_NUMBER() OVER (PARTITION BY h.lead_id ORDER BY h.created_at DESC, h.id DESC) AS rn
        FROM internal_status_history h
        JOIN open_held o ON o.lead_id = h.lead_id
        LEFT JOIN calling_status cs ON cs.id = h.calling_status
        WHERE h.deleted_at IS NULL
    ) x
    WHERE x.rn = 1
),

-- Calls per open lead, whole life (CRM dialler + device), as in the leads import
crm_calls AS (
    SELECT cl.object_id AS lead_id,
           COUNT(DISTINCT cl.id) AS attempts,
           COUNT(DISTINCT CASE WHEN cd.conversation_duration > 0 THEN cl.id END) AS connected
    FROM engage.call_logs cl
    JOIN open_held o ON o.lead_id = cl.object_id
    LEFT JOIN engage.call_details cd ON cd.call_log_id = cl.id
    WHERE cl.type IN (1, 4) AND cl.deleted_at IS NULL
    GROUP BY cl.object_id
),
device_calls AS (
    SELECT d.lead_id, COUNT(*) AS attempts, SUM(d.duration > 0) AS connected
    FROM engage.device_call_logs d
    JOIN open_held o ON o.lead_id = d.lead_id
    WHERE d.deleted_at IS NULL AND d.call_type = 'Outgoing'
    GROUP BY d.lead_id
),

-- Every lead the RM has ever been on (for the visit / VC section)
touched AS (
    SELECT al.lead_id, al.assign_to AS uid FROM assign_leads al WHERE al.assign_to IN (SELECT uid FROM me)
    UNION
    SELECT lc.lead_id, lc.user_id FROM lead_claims lc WHERE lc.user_id IN (SELECT uid FROM me)
    UNION
    SELECT l.id, l.presale_rm_id FROM leads l WHERE l.presale_rm_id IN (SELECT uid FROM me)
),
acts AS (
    SELECT t.uid, h.lead_id, lis.name AS activity, COALESCE(h.action_date, h.created_at) AS activity_at,
           COALESCE(NULLIF(TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), ''), 'Unknown') AS activity_by
    FROM internal_status_history h
    JOIN touched t ON t.lead_id = h.lead_id
    JOIN lead_internal_status lis ON lis.id = h.internal_status_id
    LEFT JOIN users u ON u.id = COALESCE(h.created_by, h.user_id)
    WHERE h.deleted_at IS NULL
      AND h.internal_status_id IN (2, 4, 6, 8)
      AND COALESCE(h.action_date, h.created_at) >= CURDATE() - INTERVAL 30 DAY
      AND COALESCE(h.action_date, h.created_at) <  CURDATE() + INTERVAL 1 DAY
)

SELECT
    'open'                                                                         AS row_kind,
    o.uid                                                                          AS rm_id,
    TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, '')))       AS RM,
    o.lead_id,
    o.held_as,
    gs.name                                                                        AS group_source,
    st.name                                                                        AS current_stage,
    p.name                                                                         AS project,
    l.created_at                                                                   AS lead_created_at,
    o.held_since,
    l.followup_date                                                                AS followup_at,
    il.last_connect,
    il.last_connect_time,
    COALESCE(cc.attempts, 0)  + COALESCE(dc.attempts, 0)                           AS call_attempts,
    COALESCE(cc.connected, 0) + COALESCE(dc.connected, 0)                          AS call_connected,
    NULL                                                                           AS activity,
    NULL                                                                           AS activity_at,
    NULL                                                                           AS activity_by
FROM open_held o
JOIN leads l                     ON l.id = o.lead_id
LEFT JOIN users u                ON u.id = o.uid
LEFT JOIN object_stages os       ON os.id = l.lead_stage_id
LEFT JOIN stages st              ON st.id = os.stage_id
LEFT JOIN sources s              ON s.id = l.source_id
LEFT JOIN group_sources gs       ON gs.id = s.group_source_id
LEFT JOIN projects p             ON p.id = l.project_id
LEFT JOIN ish_last il            ON il.lead_id = o.lead_id
LEFT JOIN crm_calls cc           ON cc.lead_id = o.lead_id
LEFT JOIN device_calls dc        ON dc.lead_id = o.lead_id

UNION ALL

SELECT
    'activity',
    a.uid,
    TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))),
    a.lead_id,
    NULL,
    gs.name,
    st.name,
    p.name,
    l.created_at,
    NULL,
    NULL,
    NULL,
    NULL,
    NULL,
    NULL,
    a.activity,
    a.activity_at,
    a.activity_by
FROM acts a
JOIN leads l                     ON l.id = a.lead_id
LEFT JOIN users u                ON u.id = a.uid
LEFT JOIN object_stages os       ON os.id = l.lead_stage_id
LEFT JOIN stages st              ON st.id = os.stage_id
LEFT JOIN sources s              ON s.id = l.source_id
LEFT JOIN group_sources gs       ON gs.id = s.group_source_id
LEFT JOIN projects p             ON p.id = l.project_id;
