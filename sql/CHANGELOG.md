# Leads import (Coefficient) - change history

History moved out of the SQL header on 2026-12-22 (owner: "can v8 be optimized, as it is more than 700 lines").
Text below is the header as it stood in `coefficient_leads_import_v8.sql` at commit 215c958, unchanged.
Newest first. Each version's own file in this folder still carries its header as written then.

**Rule:** every change to the leads import query (`coefficient_leads_import_v*.sql`) adds an entry at the top of this
file in the same commit: date, what changed and why, the owner's request, and how it was tested in Metabase.

## 2027-01-02 - v10_1_leads: the follow-up date of the edited entry; new last column last_rm_call_at

Owner, after the check of every overdue lead against Metabase: "resolve these first": the wrong follow-up date, and calls without a comment.
- next_followup_at, last_log_updated_at: the CRM can save one visit as two entries of the same second and then edits only one. The import took the higher id,
  often the copy nobody edits. Now, within the same second, the entry edited last. Rows, comments and visit columns are unchanged.
- last_rm_call_at (new, last column): the newest call by the RM the CRM has the lead with, else by the row's RM: every outgoing call, and an incoming one that was
  answered. Phone app and dialer. The app and the RM email count it as an update; shared leads stay per RM, so another RM's call does not count.
The scripts also work without the new column. Tested in Metabase against the live query: same 11,913 rows / 9,551 leads and the same checksum over 39 other
columns, 9 s (the live one: 15 s, run first). Follow-up date corrected on 56 leads, never to an earlier one; on 48 it is now still to come. 26 opportunity rows had
a call in the last 24 hours and nothing else.
PASTE `coefficient_leads_import_v10_1_leads_LIVE_2027-01-02.sql` (tab leads). Rollback: `..._LIVE_2026-12-31.sql`.

## 2026-12-31 - v10_1_leads: every call comment, new last column comments_total; v10_3_transcripts: every transcript of every lead of the tab

Owner: a lead commented on 29 and 30 December was shown as not updated for 15 days, then: "ensure that all comments and all call transcripts are read for each lead,
before they are given under overdue or highlighted for anything or activity in both app and email ... if not stop the process".
Cause: once a visit is logged, the CRM keeps later call comments only in `engage.comments` (type 1); `internal_status_history` just gets a new updated_at. The import
read only the history: about 5,900 comments on 734 leads were missing.
- Leads: internal_status_comments now also has the `engage.comments` entries that are not already a history or stage entry (within 10 seconds). It is built without
  GROUP_CONCAT, which cuts at 5,120 characters. comments_total = how many there are.
- Transcripts: Pipeline leads are included (4,172 transcripts were missing); a text over 45,000 characters goes on in call_transcripts_2 and _3; the phone's second
  transcript field is used when the first is empty; transcripts_total = how many there are.
The scripts compare the totals with what they read (EmailInfra.gs, leadsReadCheckGs_). WITHOUT the two total columns they stop, so paste both queries first.
Tested in Metabase: leads, the same 12,509 rows / 9,749 leads and the same checksum over the other columns, 79,587 comments, totals match on every lead, 7.4 s against
5.8 s. Transcripts: 5,716 leads, 13,539 calls, 18.9 million characters (was about 9.9), totals match on every lead, 9.1 s.
Not readable: about 1,550 recorded calls of 30 seconds or more were never transcribed by the CRM.
PASTE `coefficient_leads_import_v10_1_leads_LIVE_2026-12-31.sql` (tab leads) and `coefficient_leads_import_v10_3_transcripts.sql` (tab leads_transcripts).
Rollback for the leads tab: `..._LIVE_2026-12-29.sql`, together with the scripts of before.

## 2026-12-29 - v10_1_leads: one new last column, crm_assigned_rm (rows and RM unchanged)

Owner: lead 2287811 shows another RM's name in the app, then: "i only want lead with current in app, but i need all in [the Sheet], so why change the sql code, can you
not pick the right ones from it?" The assigned RM was nowhere in the import: a Pipeline lead has one row, for its newest claim. crm_assigned_rm = the active user of
`leads.assign_id`; blank when nobody is assigned or that person has left. The app's list (SalesAppQueue.gs) shows a lead under that name. The emails, the dashboard and
the Stale Leads tab do not read it. Same day, never pasted and withdrawn (commit b0379d0): a version that changed the RM of 444 Pipeline rows in the Sheet itself.
Tested in Metabase, old against new: the same 18,413 rows (plus one new lead), the first 49 columns in the same order and unchanged apart from edits made in the CRM
between the two runs, 27 s against 27 s. The name differs from RM on 444 of 2,172 Pipeline leads. v10_5_check_counts: no change needed.
TWO FILES. The live tab does not have `other_lead_visit_done_at` yet (2026-12-24, on hold). `coefficient_leads_import_v10_1_leads_LIVE_2026-12-29.sql` = the live
query plus this column: PASTE that one into Coefficient (tab leads). `coefficient_leads_import_v10_1_leads.sql` has both columns, for later, together with v10_5.

## 2026-12-24 - v10_1_leads: one new column at the end, other_lead_visit_done_at; v10_5_check_counts: 3b gone, 4a narrowed

Owner: the total of all checks must stay under 200 leads. other_lead_visit_done_at = newest visit done on another lead of the same client_id; no customer data is
output. v10_5: 3b is no longer a check; 4a = Opportunity for more than 7 days, no visit status, visit intent on a call of the last 7 days, no visit done on another
lead. A CTE for the other visits made v10_5 fail on a temporary table, so it is a NOT EXISTS there. A version of the same day with was_passed and rm_last_call_at
(commit e929f49) was never pasted: the passed-leads check was dropped again. Tested in Metabase: v10_1 17,417 rows, one per lead x RM, 22 s; v10_5 18 s, 4a 53 and 4b 17, the same as the sheet rules.
PASTE both into Coefficient (tabs leads and leads_check_counts), once, with the last SQL change for current leads.

## 2026-12-24 - v10_4_unassigned: two new columns at the end, pool_same_project_lead and pool_other_project_lead

Owner: "if the lead has Existing lead with same project, and only then remove from this email". For a Meta form, the id of a lead the same person already
has through another Meta form of the window: for the same project, or else for another one. A form without a project takes the project of its campaign's
leads (checked on 22-24 Dec: every campaign had one project). The phone is compared inside the query only. Leads that came in by another route are not seen.
Tested in Metabase: 0.6 s, 405 rows. Of the 33 forms of 22 Dec 18:00 to 23 Dec 18:00, 5 have a lead for the same project and 1 for another. PASTE into
Coefficient (tab leads_unassigned). Without the columns the scripts leave nothing out by project.

## 2026-12-24 - v10_4_unassigned: header comment only

The Meta forms email moved from 18:30 to 10:00 (owner request), so the header now says which refresh feeds it. The query itself is unchanged:
nothing to paste into Coefficient, nothing to test in Metabase.

## 2026-12-23 - v10: the import split into five queries, each with its own tab (replaces v9, which was never in Coefficient)

```text
Owner: "the SQL query v9 is putting too much pressure on metabase, need to break it down" -> "write the four queries, but all need to be
refreshed each hour" -> "ensure that all email and monitoring scripts can read from fragmented queries".
  v10_1_leads -> leads               v9 without the call-transcript and Meta form columns; visits read from ish_ranked, not a second time
  v10_2_calls -> leads_calls         one row per lead: summary, intents, quality. Never reads the transcript text
  v10_3_transcripts -> leads_transcripts   7-day leads only (v9 built the text of Pipeline leads too, then blanked it)
  v10_4_unassigned -> leads_unassigned     no-owner leads and Meta forms
  v10_5_check_counts -> leads_check_counts   once a day, 12:00: the noon check ("we can instead run a query and make it part5 in sql 10th version")
  leads_calls also has scored_calls_7d: who made each scored call of the last 7 days, its score and weakest area ("Call quality score must go
  in email, especially highlighting those with poor performance"). 1,137 of 3,598 scored calls were not made by the lead's present RM.
Left out, read by no script: the ten q_* scores, last_call_coaching, visit_intent_reason, opp_intent_reason.
Metabase, 23 Dec 16:10-16:30, windows cut to today (7-day rows) / 1 day (Pipeline), compared with v9 lead by lead:
  calls: 283 leads, all 11 columns equal. transcripts: 196 leads, 195 equal, 1 the same length but different text (not traced; probably two
  calls at the same minute in another order). leads: 747 rows; the first run had 2 differences on leads being edited, the second none.
  Time at that size: 2.7 s, 0.6 s, 1.1 s, 0.1 s.
Full size, 23 Dec about 16:30 (owner: "run the full-size test in Metabase now"), one query at a time with an aggregate wrapper:
  first run: leads 38.2 s, calls 14.5 s, transcripts 6.1 s, unassigned 0.4 s. 13 s of the leads query was one step, pipe_assigned: MySQL
  started from every assignment the team ever had. Rewritten with STRAIGHT_JOIN (pipeline leads first): the same 682 leads with the
  same RM and assignment time (checksum equal), 1.3 s instead of 17.1 s in that comparison.
  after it: leads 3.5 s and 4.8 s, calls 1.2 s, transcripts 1.4 s, unassigned 0.2 s (repeat runs can be quicker than the first of an hour).
  Rows: leads 9,413 (7 days 7,284, Pipeline 2,129), calls 3,883, transcripts 2,503, unassigned 433 (167 Meta forms).
  Not done: a lead-by-lead comparison of the whole old and new leads query at full size (it passed the 60 s limit); totals moved only a
  few rows between the runs, as leads change. The wrapper does not send the rows out, so Coefficient's own refresh will take longer.
Part 5: 37.5 s at first, because the totals were worked out once per check; with one `totals` step 12.3 s and 11.1 s, counts equal (leads that
changed in between aside). 1a 0, 1b 70, 2 18, 3a 23, 3b 191, 4a 373, 4b 21 at 16:43. It replaces wasted_leads_check_counts_v2.sql (never committed).
leads_calls with scored_calls_7d: 17.9 s the first time, then 1.8 s; 3,888 leads, 2,531 scored calls by 157 callers, 118 of them with 5 or more.
Refresh times: unassigned :20, leads :25, calls :30, transcripts :35 - clear of the email runs at :00 and the watchdog at about :06.
```

## 2026-12-23 - v9: 7 new columns for the redefined Stale Leads checks (73 -> 80)

```text
Owner reviewed every stale-leads check on real leads, then: "Yes, skip both" (go-ahead to build).
Added at the end, in all three parts (blank where not applicable):
  visit_intent_call_7d, both_intents_call_7d  newest call of the last 7 days with visit intent / with visit AND opportunity intent
  last_log_updated_at   when the newest log was last edited: the CRM edits a visit-status entry in place, its created time is stale
  pool_campaign_id, pool_repeat_2min, pool_later_processed, pool_phone_empty   Meta pool rows only
pool_src compares the last 10 digits of fb_ad_leads.phone to find a repeat form within 2 minutes; the number is never output.
Metabase, 23 Dec, with aggregate wrapper: v9 36.0 s, v8 50.3 s. 7 days 7,229 rows (4,517 primary), Pipeline 2,134, Unassigned 263,
Meta pool 167; last_call_summary / last_visit_intent filled on as many leads as in v8. Repeats 98, the same as a hand count.
Deploy order: paste v9 into Coefficient BEFORE the new WastedLeads.gs is saved (without these columns 3a, 4a and 1b miss leads).
```

## 2026-12-23 - draft wasted_leads_check_counts_v2.sql, never committed: now part 5 of v10 (v10_5_check_counts)

```text
Counts for the 12:00 comparison under the new rules; v1 stays until go-live. Compare with the tab's "Comparable with MySQL" column.
Metabase, 23 Dec, 38 s: 1a 0, 1b 70, 2 13, 3a 23, 3b 171, 4a 313, 4b 17. The script's rules on v9 rows fetched some minutes earlier:
0, 69, 13, 23, 167, 313, 17.
```

## 2026-12-22 - new: wasted_leads_check_counts_v1.sql (not the leads import; same scope)

```text
Owner: "okay build it, keep history when it was not same as metabase". Coefficient import into Wasted_Leads_MySQL: one
count per wasted-lead check (1a 1b 2 3a 3b 4a 4b) straight from the CRM tables, with v8's scope CTEs copied in.
WastedLeads.gs compares it with the Wasted_Leads tab and logs each difference in Wasted_Leads_History.
Metabase, 22 Dec 16:36: 18.5 s; 1a 245, 1b 141, 2 304, 3a 18, 3b 1158, 4a 1678, 4b 157. Sheet spot check at the same
time: 3a 18 (match). If v8's scope CTEs change, change this file too.
```

## 2026-12-22 - v8 clean-up: history moved here, padding compacted (no change to the query)

```text
Owner: "can v8 be optimized, as it is more than 700 lines" -> "do changes 1 and 2 and check in metabase".
1. The v1-v8 change history moved from the SQL header into this file; the header is now a short summary
   (rows, columns, deploy order, privacy, tuning).
2. The Unassigned / Meta pool branches list several values per line, each line labelled with its columns
   (was one line per column).
895 -> ~610 lines. Proof of no change: with comments removed and whitespace ignored, the query text before and
after is identical (23,586 characters each). Full run in Metabase after the clean-up: 43.3 s; 7 days 7,502 rows /
5,165 leads, Pipeline 2,139, Unassigned 243, Meta pool 132; one primary row per lead (7,306 leads).
Not done (offered, not chosen): computing the call-quality score from tx_area instead of 20 JSON_EXTRACTs.
```

## v8 - full-run test after the merge (2026-12-22)

```text
Full v8 in Metabase (all windows as in Coefficient): 44-46 s. 7 days 7,389 rows / 5,107 leads, Pipeline 2,145,
Unassigned 228, Meta pool 133; is_primary_row Yes on exactly one row per lead; transcripts still fill.
is_primary_row uses LEFT JOIN unowned, not EXISTS: an EXISTS subquery in the same CASE as ROW_NUMBER() returned
false for every row (226 leads had two Yes rows).
```

## WHAT CHANGED FROM v7 (v8, 2026-12-22, DRAFT - not yet in Coefficient; plan: Presales Team/WASTED_LEADS_PLAN.md)

```text
 !! DEPLOY ORDER: the Apps Script + dashboard change that reads ONLY row_scope '7 days' rows (Core.gs
 !! splitPipelineRowsGs_, js/core-fetch-and-render.js, CycleReport.gs) must be LIVE before this query goes into
 !! Coefficient. Before it, readers dropped only 'Pipeline' rows, so the new rows would reach today's emails.
 A. NEW ROWS (row_scope):
   'Unassigned' - a CRM lead from a digital source (sources.digital = 1), created in the last 7 days (incl. today,
                  UNOWNED_DAYS), open (no closing reason; stage not Booked / Cancel / Closed), with NO current
                  assignment (leads.assign_id), NO presales RM (leads.presale_rm_id) and NO active claim
                  (lead_claims.deleted_at IS NULL). Whole company, not only the team. RM blank; region from the
                  project. last_connect_time = newest status-history entry; call / visit columns blank or 0.
                  Accountable person: the A1 of the lead's region (region -> A1 map kept in the sheet).
   'Meta pool'  - a Meta form lead (fb_ad_leads) from the last 7 days that never became a CRM lead (lead_id IS
                  NULL, not deleted) and is still waiting: is_added 0 = not processed, 77 = waiting in the
                  auto-call queue (codes from the CRM source: calling.service.js, fbAdLead.service.js,
                  report.service.js; 78 lead created, 2 duplicate, 3 invalid number, 4 blacklisted are left out).
                  Agency campaigns are INCLUDED (owner choice 22 Dec: all digital sources). lead_id is BLANK on
                  these rows - pool_id carries the fb_ad_leads id. Checked 22 Dec: unprocessed pool leads have
                  no project, so their region is 'Unassigned' and pool_campaign is the only clue to it.
                  PRIVACY: no customer name, phone, e-mail or form answer is read - only id, is_added, lead_id,
                  project_id, platform, campaign_name, created_at, deleted_at.
 B. NEW COLUMNS (at the end, after opp_intent_reason):
   current_stage_at   - when the lead entered its CURRENT stage (object_stages row of leads.lead_stage_id).
                        opp_at is the FIRST Opportunity; this is "time in the stage it is in now".
   is_digital         - Yes / No from sources.digital (checked 22 Dec: Agency, Clone, google, meta, portal,
                        webengage and most sms / homesfy / magnet sources are digital = 1).
   first_assigned_at  - the first time ANYONE got the lead: earliest assign_leads or lead_claims row, any
                        user, deleted rows included. lead_created_at -> first_assigned_at is the TL's (A1's)
                        share of a Not Updated wait; first_assigned_at -> now is the RM's.
   is_primary_row     - Yes on exactly one row per lead (open row first, then the newest assignment), so
                        checks can count leads, not lead x RM rows. A lead claimed by two RMs in 7 days, or
                        reaching the tab twice, has one Yes. A lead that is Unassigned now but had a claim
                        released this week: its Unassigned row is the Yes.
   pool_id / pool_status / pool_campaign - Meta pool rows only (fb_ad_leads id; 'Not processed' or
                        'In auto-call queue'; campaign name, first 200 chars). Blank on every other row.
 TESTED 2026-12-22 in Metabase (DBReplica-homesfy), read-only, counts only, FULL windows (7 days / 30 days),
 on the v7 lead selection with the four new columns (the v7 columns themselves are unchanged):
   7 days: 7,378 rows, 5,101 leads, is_primary_row Yes 5,101; Pipeline: 2,145 rows = 2,145 leads, Yes 2,145.
   current_stage_at and first_assigned_at filled on every row; never before lead_created_at; first_assigned_at
   never after lead_assigned_at. is_digital Yes on 6,842 / 7,378 and 1,857 / 2,145.
   Average wait from creation to first owner: 98 min (7-day rows), 87 min (Pipeline rows).
   first_owner adds roughly 10 s to the run (grouped join; a correlated-subquery form added ~17 s).
```

## WHAT CHANGED FROM v6 (v7, 2026-12-17, owner request: "why these leads were considered opp or visit intent")

```text
 visit_intent_reason / opp_intent_reason - from the SAME newest transcribed call as last_visit_intent /
 last_opp_intent. Each call's intent JSON carries two AI verdicts: $.jev.intent (true/false, no reason)
 and $.ollama {intent, reason} (on ~78% of calls, checked 17 Dec on the newest 2,000 phone calls).
 OWNER CHOICE (2026-12-17): last_visit_intent / last_opp_intent now come from the reasoning AI
 ($.ollama.intent) when it gave a verdict, else from $.jev.intent as in v5/v6 - so the Yes/No always
 matches its reason. The reason column reads "<verdict>: <reason>", e.g. "Yes: ...". Blank when the
 newest call has no ollama verdict. First 500 chars; line breaks and pipes removed.
 NOTE: the reason is AI text about the call and can mention the customer, like call_transcripts already does.
 TESTED 2026-12-17 in Metabase (DBReplica-homesfy), read-only, aggregates only, windows cut to today / 1 day:
 1,040 rows; visit intent on 409, visit reason on 355; opp intent on 377, opp reason on 323; longest reason 280 chars.
 The two AIs differ more on visit (jev Yes 27 vs ollama Yes 58) than on opp (196 vs 200; 10 rows disagree).
 RE-TESTED after the owner choice (same windows): 1,042 rows; visit intent 412 (Yes 58), opp intent 380 (Yes 202);
 0 rows where the Yes/No differs from the verdict at the start of its reason.
The Apps Script and dashboard readers find columns by header name, so they need no change.
```

## WHAT CHANGED FROM v5 (v6, 2026-12-17, DRAFT - not yet in Coefficient)

```text
 A. MORE ROWS - "Pipeline" leads. Besides the 7-day rows (unchanged), the team's
    open leads whose CURRENT stage is Opportunity / Decision Delayed / Pipeline /
    Gross EOI (stage ids 3, 4, 5, 6, 15) and who ENTERED that stage in the last
    30 days (PIPELINE_DAYS below), whatever their assignment date. Owner = the
    active claim (lead_claims.deleted_at IS NULL) if any, else the current
    assignment (leads.assign_id). Checked 17 Dec: most claimed leads have NO
    assign_id (1,539 of 1,896 claims in 3 days), so claims need their own branch.
    Without the 30-day limit this is ~7,700 Opportunity leads, many years old.
    Pipeline rows are never "open" for the SLA rules (isOpenLead_ is false at
    Opportunity+), so the 10:00 / 13:00 / 17:00 issue emails do not change.
    Pipeline rows leave call_transcripts blank to keep the sheet small.
    New column row_scope = '7 days' or 'Pipeline' so any reader can tell them apart.
 B. Visits (internal_status_history.internal_status_id -> lead_internal_status).
    Checked 17 Dec on 30 days of rows: action_date is filled on every visit row;
    on "... Arranged" rows it is the PLANNED visit date (607 of 705 in the future),
    on "... Done" rows the date it happened; followup_date = next follow-up.
      last_visit_status, last_visit_status_at, last_visit_date,
      first_visit_done_at, visits_done
 C. Presales / sales.
      is_presale_lead (leads.is_presale), presale_rm (leads.presale_rm_id),
      sales_handover_at - first assignment to the row's RM when that RM is not the
                          presales RM (blank for presales-held or never-presales leads),
      handover_vs_visit - 'Before visit' / 'After visit' / blank
 D. Follow-up and history.
      next_followup_at (followup_date on the NEWEST status row - leads.followup_date is
      empty on every lead, checked 17 Dec on 6,735 leads), was_reopened (Reopen stage 16 ever),
      was_reactivated (assign_leads type 'reactivation' ever), repeat_enquiries
      (duplicate_leads rows)
 E. Call quality by area - average over the lead's scored calls, 1-5, read BY TYPE
    with JSON_TABLE (not by array position: 15 of ~2,950 calls in 7 days had 9 scores).
      q_opening, q_profiling_pitch, q_objection_handling, q_engagement, q_next_step,
      q_requirement, q_tone, q_confidence, q_clarity, q_client
    plus low_quality_calls (calls with quality under 2/5),
      last_call_weakest_area (lowest area on the newest scored call),
      last_call_coaching (actionable_coaching.areas_for_improvement of the newest call
                          that has it, items joined with ' ; ', first 1,000 chars).
    The scores' own 'reason' text is NOT imported: it quotes customers by name.

TESTED 2026-12-17 in Metabase (DBReplica-homesfy), read-only, aggregates only:
 - EXPLAIN of the full query: OK (every table and column resolves).
 - Full run with the 7-day window cut to today: 4 s; every new column fills.
 - Pipeline window at 30 days: 2,968 Pipeline rows (vs ~640 7-day rows for one day).
   7-day rows are a few thousand, so the sheet grows by roughly 3,000 rows.
 - FIX 2026-12-17 after the first Coefficient refresh: tx_weak no longer joins tx_r (that join
   blanked last_call_summary / last_visit_intent / last_opp_intent / call_transcripts on every row
   at full size, though not on small test windows).
 - The FULL query passes Metabase's 60 s gateway limit, so it could not be timed
   there; time the first Coefficient refresh. If it is too slow, lower PIPELINE_DAYS.
```

## WHAT CHANGED FROM v4 (v5, 2026-12-12, owner request)

```text
 Eight columns added at the end, from the AI call transcripts (Metabase db 3):
 engage.device_call_transcripts (phone calls, via device_call_logs.id) and
 engage.call_detail_transcripts (dialer calls, via call_details.id -> call_logs).
 Joined through call ids only - no phone column is read or joined.
   calls_transcribed  - transcribed calls on the lead, whole life
   calls_scored       - of those, calls with AI quality scores
   call_quality_avg   - average call quality, 1-5 (each call = mean of its filled-in 1-5 scores:
                        opening, profiling/pitch, objection handling, engagement, next step,
                        requirement, tone, confidence, clarity, client)
   last_call_quality  - quality of the newest scored call
   last_call_summary  - AI summary of the newest transcribed call (first 2,000 chars)
   last_visit_intent / last_opp_intent - Yes / No from the newest transcribed call
   call_transcripts   - every transcript, NEWEST FIRST, one per call:
                        "2026-12-11 14:05 Phone RM Name [quality 2.6/5]: text || ..."
                        capped at 45,000 chars (Sheets' cell limit is 50,000), so the oldest
                        calls drop off a very long list. Built with JSON_ARRAYAGG, not
                        GROUP_CONCAT, because the server cuts GROUP_CONCAT at 5,120 chars.
                        Double quotes become ' and backslashes / so the JSON wrapper strips cleanly.
```

## WHAT CHANGED FROM v3 (v4, 2026-11-25)

```text
 `region` came from the OWNER's CRM profile first, the project only as a
 fallback. A lead parked on a system account (CRM role "Admin", e.g. user
 5001 "Mukesh Mishra Admin", profile region Thane) was therefore labelled
 with that account's region, whatever the project: lead 2282761 (Purva Star
 Reach Kochi, Bangalore 1) was emailed as Thane on 24 Nov. Now, when the
 owner's role is Admin, `region` comes from the PROJECT first. Every other
 lead is unchanged. rm_region still shows the owner's own profile region.
```

## WHAT CHANGED FROM v2 (v3, 2026-11-20)

```text
 Each status entry now carries the call status the RM picked in the CRM, in
 square brackets before the comment:
     "Name: [Busy] Talking to someone else - 2026-11-18 11:16"
     "Name: [Ringing] - 2026-11-19 10:43"          (call logged with no comment)
 24% of status entries (30 days to 20 Nov) have a call status but no comment;
 without the status those calls were invisible to the follow-up logic, and a
 note like "Talking to someone else" (status Busy) read as a conversation.
 Statuses: Ringing, Busy, Call Declined, Not Reachable, Followup Missed,
 Invalid No (not reached / stop) and Call Connected, Connected On Whatsapp
 (a real conversation). Entries with no status keep the v2 shape.
 last_comment / last_connect / last_connect_time are unchanged.
 Readers that understand the bracket: FollowupEngine.gs (emails) and
 js/core-outcome-engine.js (dashboard), both able to read v2 too.
 Newest 50 entries per lead (was 60) so the longer entries still fit the
 server's 5120-char group_concat_max_len.
```

## WHAT CHANGED FROM v1 (all checked on Metabase, 20 Nov 2026)

```text
 1. internal_status_comments is built the SAME way for claimed and directly
    assigned leads: "Name: comment - YYYY-MM-DD HH:MM", oldest first.
    v1's direct branch used ish.action_date, which is NULL on 98.6% of status
    rows, and had no name — so every directly assigned lead reached the sheet
    as "comment -  | comment - ", newest first, unparseable by the SLA engine.
 2. last_comment / last_connect / last_connect_time come from the NEWEST
    status row. v1 selected them un-aggregated inside a GROUP BY, so MySQL
    returned an arbitrary (in practice the oldest) row — they froze at the
    first call.
 3. Directly assigned leads: only the CURRENT assignment (al.id = l.assign_id).
    v1 joined every assign_leads row, so 1,059 of 4,297 rows (25%) were
    copies for RMs the lead had already been moved away from.
 4. Directly assigned leads are windowed on the ASSIGNMENT date, like claims.
    v1 windowed on lead creation, so 1,487 older leads reassigned to the team
    this week were missing.
 5. Status history, stage history and call stats are aggregated per lead in
    their own CTEs (no row fan-out across ish x os x claims).
 6. Calls are counted per LEAD (device_call_logs.lead_id), over the lead's
    whole life; v1 counted device calls per client, only on the client's
    newest lead, and only inside the 7-day window.
 7. Comment text has line breaks and "|" removed so one comment can never
    split into two entries; stage dates are HH:MM (v1 had :SS, which the
    parser rejects).
 8. The region-parent exclusion keeps leads with no project region
    (v1's NOT IN silently dropped NULLs).
```
