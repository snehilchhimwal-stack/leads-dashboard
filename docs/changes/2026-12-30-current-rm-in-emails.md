# 2026-12-30 - the emails list a lead under its current RM only

**Request (owner):** "show only the current RM in the emails too", after the same change in the RM / TL app (2026-12-29).

**Rule:** the leads tab has a row for every RM who claimed a lead; `crm_assigned_rm` is who the CRM has it assigned to. `readEmailLeadsGs_`
(`EmailInfra.gs`) = `readLeadsTab_` + `currentRmLeadsGs_`, which uses the app's rule (`salesAppCurrentRmRowsGs_`): other RMs' open rows are left
out; an RM with no row of their own gets a copy of the newest open one, with the TL and region of their newest other lead. Unchanged: nobody
assigned or the person left, the assigned RM closed it, and an import without the column.

| Email | Change |
|---|---|
| 10:00, 13:00, 17:00 issue emails, CH, project and team reports | read through `readEmailLeadsGs_` |
| "Leads To Action" (RM pilot), 18:30 lead summary | the same |
| Follow-up on a lead that moved since the earlier email | stays in the same manager's email (decision of 2026-12-11), shown once, under the RM who has it now (`nowRM` / `nowTL`, `SlaEngine.gs`) |
| Stale Leads | the email shows no RM names; the `Stale_Leads` tab's RM and TL columns name the current RM. Checks, regions and counts unchanged (the MySQL noon check compares them) |

**This narrows the decision of 2026-11-02 / 11-03** ("a lead held by several RMs is listed for each of them"): now only while nobody is assigned.
One customer with different leads under different RMs is still listed for each of them.

**Not changed:** the Sheet, the dashboard and the summaries sent from it, Movement_Log snapshots, the RM issue log, the app, the re-route
review, the calls rule (it still pools the calls of every RM). So an email can list fewer rows than the dashboard for the same moment.

**Measured on the import of 2026-12-30, about 13:30:** 444 of 16,337 7-day rows left out, 123 made for the assigned RM; in the issue emails'
own scope 201 open rows become 198 (7 out, 4 in).

**Tests:** `Tests_AllIssuesEmailer.gs` (block "current RM", runs the real 10:00, 13:00 and 17:00 jobs), `Tests_WastedLeads.gs`. 14 of 14 deliberate breaks caught.
