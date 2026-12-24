# Stale Leads: checks redefined, new email look, Meta forms email (2026-12-23)

Owner request: review each check on real leads, so that only leads really missed are listed. Status: built and tested, NOT live.

## Rules
The rules are in the header of `WastedLeads.gs`. The groups inside 4a and 4b are in `WASTED_GROUPS_GS_`.

Leads listed, 23 Dec 15:57: 1a 0, 1b 69, 2 13, 3a 23, 3b 168, 4a 328, 4n 24, 4b 33 (658 rows, 589 CRM leads).

Note-reading rules were checked against leads read by hand: visit done 6 of 6, customer says no 7 of 7 (4a) and 8 of 8 (4b), new day 8 of 8,
visit fixed 15 of 17, no real conversation 15 of 19. None of 97 positive / call-later leads was flagged. The same leads were used to
tune the rules, so new wording may be missed.

## Emails
- Stale leads email (owner only): same look as the All-Issues follow-up email. The Top 15 RMs table is removed (owner request).
- Meta forms email to Anirban Shee: moved to 10:00 on 24 Dec, see "Meta forms email at 10:00" below. First version: forms of 18:00 yesterday to
  18:00 today still not processed, repeats within 2 minutes left out.
  Off until `META_FORMS_EMAIL_LIVE_GS_` is true. Sent by the first watchdog run at or after 18:25, once a day.

## Go-live order (changed with the split import, v10)
LIVE since 23 Dec, 17:24 IST (cd9accc; all 54 editor files checked by hash after a reload). The owner retired the old import (its tab is now
called `delete`) and added all five parts at once, so steps 2 to 5 were done together. First live build: 1b 69/70, 2 11/11, 3a 23/23, 3b 185/189,
4a 366/364, 4b 21/19 (tab/MySQL). The watchdog runs every 30 minutes; the Claude task `wasted-leads-mysql-check` is paused. Step 6 done the same
evening: the owner saw the preview (37 forms) and said "Turn it on"; the Meta forms email to Anirban is live.
1. DONE 23 Dec: the four queries timed at full size (sql/CHANGELOG.md).
2. Add three Coefficient imports into new tabs `leads_calls`, `leads_transcripts`, `leads_unassigned` (header in row 2), hourly: `leads_unassigned` :20,
   `leads` :25, `leads_calls` :30, `leads_transcripts` :35. Not near :00 or :06, when the emails and the watchdog read the tabs.
   v8 keeps running in `leads`; nothing reads the new tabs yet.
3. Save the scripts (`EmailInfra.gs`, `MovementTracker.gs`, `CycleReport.gs`, `WastedLeads.gs`, `OvernightEmailer.gs`, `AllIssuesEmailer.gs`,
   `OpsAudit.gs`, `RmDailyPilot.gs`, tests) and publish the dashboard. They read both the
   single import and the split one.
4. Replace the query of `leads` with `v10_1_leads`. Roll back = paste v8 again.
5. Add the import `leads_check_counts` (`v10_5_check_counts`, once a day at 12:00), then switch off the Claude task `wasted-leads-mysql-check`.
6. Send the owner a preview (`sendMetaFormsEmailPreviewNow`), then set `META_FORMS_EMAIL_LIVE_GS_` to true.
7. For a send close to 18:30, the watchdog runs every 30 minutes (owner agreed 23 Dec): run `setupEmailJobWatchdogTrigger` once after saving, and `leads_unassigned` must refresh just after 18:00.

## Meta forms email at 10:00 (owner, 24 Dec)
Owner: "sending this email will miss leads un processed after 6, we should send it next day at 10 am". It now goes out at the first watchdog run at or
after 09:55, from 25 Dec, with the forms received up to 09:00 that day and still not processed. Each email starts where the last one stopped
(script property `META_FORMS_COVERED_TO`), so a day without an email loses no form. The first one starts at 23 Dec 18:00: the forms before that were
sent by hand on 24 Dec. `leads_unassigned` must refresh between 09:00 and 10:00; the email waits for it until 13:00.

Same day, second change. Owner: remove a form whose person has an
existing lead for the same project, "and only then"; the body holds only a summary, the forms go in a CSV attachment. `metaFormsSplitGs_` decides, the
email says how many were left out and why. Forms that later forms of their campaign overtook stay in: the owner first asked to
leave them out, then to put them back, because OTHER people's forms were processed, not these (none of the 12 on the 22-23 Dec list had a lead
through another form). Their reason now reads "missed: this form was not processed, later forms of its campaign were" (was "skipped: ...").
Previews to the owner only: `sendMetaFormsEmailPreviewNow` (next email), `sendMetaFormsHandListPreviewNow` (22 Dec 18:00 to 23 Dec 18:00).

## Reading the split import
`joinLeadsPartsGs_` (EmailInfra.gs) adds the other tabs' columns to each `leads` row by lead id. Used by `readLeadsTab_` (all emails, RM pilot, cycle
report, comment loggers), `readSnapshotLeadRowsGs_` (snapshot) and `buildWastedLeads_`; the dashboard has `joinLeadsCalls`. The other readers
(RM hierarchy audit and sync, Movement_Log prune, freshness) only use columns that stay in `leads`.

## Emails wait until all four queries are updated
Owner, 23 Dec: "If a tab is late or missing, email will give me a urgent email, and will wait till all queries are updated."
- Late = not refreshed for over 90 minutes (one hourly refresh missed). Missing = no tab, or still empty when looked at again after a minute.
  All four tabs count for every email, also those an email does not read. The old single import never waits.
- Ops get an URGENT email when a tab becomes late or missing (seen by the hourly watchdog), and again when an email job starts to wait.
- The 10:00, 13:00 and 17:00 jobs are recorded as `waiting`; the watchdog starts them once all tabs are fresh, until the existing late-send
  limits 12:45, 16:00 and 18:30. After the limit they are not sent that day and ops are told. Automatic re-sends of failed emails wait too.
- RM pilot: waits until its next slot begins (5 PM: until 18:30). Stale Leads: the slot is tried again every 30 minutes, until the next slot
  begins. Meta forms: waits until 13:00.
- The watchdog runs every 30 minutes, so a waiting email starts within about 30 minutes of the tabs being fine.
- Not held: the 16:30 cycle report (it names the late tab and turns AMBER), the 18:30 lead highlight summary, the snapshot, ops alerts.

## Noon check
`leads_check_counts` holds MySQL's own count per check. The first build after a new count compares it with the tab, once; a count older than
90 minutes is not compared. Differences go to `Stale_Leads_History`; the 13:00 and 17:00 Stale Leads emails show the result, mark a difference
over 10% (and over 3 leads), and say so when the check did not run. No email waits for this tab.

## Call quality
Owner: "Call quality score must go in email, especially highlighting those with poor performance". `callQualityByCallerGs_` (EmailInfra.gs): AI score
1-5, calls of the last 7 days, counted for the person who made the call; 5+ scored calls to be listed. Needs coaching = average below 2.25, or
a third or more of the calls below 2 (20 of 118 callers on 23 Dec; average of all calls 2.35). Limits confirmed by the
owner on 23 Dec. The email goes to the owner only. Shown in the Stale Leads email (only those who need coaching), in the Stale_Leads tab (everyone) and in the 18:30
summary, which until now scored the lead's RM. All score types rate the RM, `client` too (owner, 23 Dec).

## Backup and clean-up jobs
Checked against the split: Movement_Log (archive to Drive, then remove), Comment_History, Unmatched_Comments_Log, the email ledger and the RM
hierarchy backups work on their own tabs. What they need from the leads tab (lead id, RM, stage, closing reason) stays in `leads`. The snapshot
compares 23 stored columns to see if a lead changed; none comes from the new tabs, so a late leads_calls can't make every lead look changed.
Nothing removes rows from the import tabs: Coefficient rewrites them on each refresh.

## Open questions for management
- Must a new RM call leads passed to them, how soon, and who checks? (left out of 2 and 3b until answered)
- Does an Opportunity need its own visit when the customer has a visit on another lead?
