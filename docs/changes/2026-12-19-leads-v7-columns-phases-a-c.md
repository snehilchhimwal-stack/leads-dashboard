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

## RM pilot usage email (18:30, plus send-now)
User: "create a new email for reporting [the pilot RM]'s summary at 18:30 also add an option to send it now to me in it, with
only current details". `rmPilotUsageDataGs_` / `rmPilotUsageRenderGs_` / `sendRmPilotUsageReport_` (RmDailyPilot.gs): one email
per pilot RM (script property RM_PILOT_PEOPLE), to the ops address only, sent from the existing 18:30 run
(`sendLeadHighlightSummary`, no new trigger; its own failure is alerted separately and never stops the summary).
`sendRmPilotUsageReportNow()` sends it at any time with what is true right now; `showRmPilotUsageReportNow()` only logs it.
Content: today's cycle (yesterday 5 PM, 10 AM, 1 PM - sent, leads, cleared / carried forward), and the latest list lead by lead
(worked since that email = a call or a dated comment after it; emails in a row). Opens and replies cannot be seen. Leads are
looked up in both the 7-day and the Pipeline rows (the pilot lists hold Opportunity+ leads the import now files as Pipeline).

## RM pilot email: all open leads, last 48 hours first
Phase A had kept the import's Pipeline rows out of the pilot too, which dropped the RM's Opportunity+ leads she had been getting
all week. Owner: "keep them" and "the scope should have all open leads, but more focus on leads that were assigned in last 48 hrs".
The pilot now reads the 7-day AND the Pipeline rows (`rmPilotWithPipelineRowsGs_`; every other email still keeps Pipeline rows
out), and the leads given or claimed in the last 48 hours (`RM_PILOT_FRESH_HOURS_`) come first in their own section (with a
Source column), then the source sections hold the older leads; a new tile counts them. The listing rules (SLA checks below
Opportunity, 24 hours without an update from Opportunity up) are unchanged.

## 2026-12-20: AI summary backup fixed, five new phrases (19 Dec 17:00 alert, user-approved)

- **AI summary backup (phase B2) never fired live.** The import keeps `last_call_summary` on one line
  ("**Client Summary** - **Intent Level**: cold ... - **Deal Blocker**: ..."), but the parser read one field per line.
  Every "**Field**:" now starts its own line first. The AI also often writes "None - call outcome: <what happened>";
  the explanation is now kept instead of dropped. On the 19 Dec sheet, 4,458 of 4,459 summaries now give a verdict.
- **New phrases** (emails and dashboard):
  - "declined interest", "said no no", "drop the plan", "according to profile ... not a client" -> Not Interested
    (a declined *call* still reads as Call Declined).
  - "by mistake ... shared his number" -> Wrong Number.
  - "do call for ..." -> callback (DNP).
  - "not ok with under construction", "nearing handover / possession" -> Requirement Noted (wants a ready home).
