# 2027-01-02 - Follow-up dates: app, RM email and usage email agree

Owner request: "fix both and align, with the 7-day exception", for all RMs and teams. Found by comparing one RM's usage email with the app.

| Where | Before | Now |
|---|---|---|
| App (`SalesAppQueue.gs`, `salesAppFollowupAtGs_`) | A lead handed over today was overdue at once when the earlier RM's follow-up date had passed | A date from before `lead_assigned_at` counts as none; the normal limits run from the hand-over |
| 18:30 summary (`CycleReport.gs`, `leadMonitorDataGs_`) | Counted the same old dates as passed | Same rule as the app |
| RM email (`RmDailyPilot.gs`, `rmPilotPlannedGs_`) | Listed leads with a follow-up still to come | Leaves them out, unless nothing happened on the lead for 7 days |
| RM usage email (`RmDailyPilot.gs`) | A lead the RM closed after the email was "Not touched" | Closed by the RM = worked. Moved to another RM or closed by the CRM = counted apart |

Not changed: the Google lead emails. They judge calls and updates, not the follow-up date, and a future date must not hide an under-called
new lead from the managers. Who receives the RM email is not changed either.

Tests: `Tests_SalesAppQueue.gs` ("handed over"), `Tests_CycleReport.gs` ("monitor C1"), `Tests_RmDailyPilot.gs` ("planned", "usage"). Six
deliberate breaks of these rules were each caught.
