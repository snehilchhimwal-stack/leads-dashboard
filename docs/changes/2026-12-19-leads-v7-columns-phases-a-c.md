# 2026-12-19 - Using the leads import v7 columns (phases A, B1, B2, C1, C2)

User: "check lead tabs, It has changed a lot, Use all the columns as discussed to improve email, and monitoring", then
"Build all but in phases". The leads tab now has 66 columns and two row scopes (`row_scope`): "7 days" (as before) and
"Pipeline" (Opportunity+ leads that entered the stage in the last 30 days, any assignment date - ~2,200 rows, nearly all
assigned more than 7 days ago).

## Phase A - nothing existing changes because of the Pipeline rows
`isPipelineScopeRowGs_` / `splitPipelineRowsGs_` (Core.gs). Pipeline rows are dropped by `readLeadsTab_` (every email; they
come back separately as `pipelineRows`), the movement snapshot (`readSnapshotLeadRowsGs_`), the cycle report's assignment
count and the dashboard (`fetchAndRender`). An import without `row_scope` keeps every row. RmHierarchy / RmHierarchySync
(protected) were checked and need no change: the audit is read-only and the leaver check counts open leads only.

## Phase B1 - extra lines in every follow-up (10:00, 13:00, 17:00 emails and the dashboard)
`leadSignalLinesGs_` / `leadSignalLines`, appended after the history-based advice (`overnightFollowupHintGs_`,
`suggestedFollowUp` -> `suggestedFollowUpBase`): visit Arranged but the date passed (update / reschedule); visit due within
3 days (confirm, unless the advice already says so); AI buying intent on a lead before Opportunity; AI visit intent with no
visit on record; CRM follow-up date passed with no call since; repeat enquiries. Closed / booked leads get none. Only the
AI's Yes/No is used - never its words.

## Phase B2 - AI summary as the fallback for recordings with no keyword
The newest transcript entry carries the verdict lines of `last_call_summary` (not rated / intent level / deal blocker /
commitments / next step; "Reason" lines dropped) after a ` [[AI: ` marker (`rmPilotAiSummaryVerdictGs_`). The transcript's
own words are read first; only when they match no keyword does the AI verdict decide (`historyEntryOutcomeGs_`, twin in
the dashboard). Never shown.

## Phases C1 / C2 - lead monitor sections in the 18:30 summary (ops only)
`leadMonitorDataGs_` / `leadMonitorRenderGs_` (CycleReport.gs): Pipeline watch (no call 7+ / 14+ days, CRM follow-up
passed), closure review (closed in the last 24 h although the AI heard buying / visit intent), call quality by RM
(average AI score, low-quality calls, most common weakest area; RMs with 5+ scored leads), presales handover before vs
after the visit (last 7 days), reopened / reactivated open leads. Lead ids, RM names, stages, dates, reasons and scores only.

Not done here: the dashboard reads columns A:AZ only, so columns past AZ (most q_* scores, coaching, intent reasons) are
not on the dashboard yet.
