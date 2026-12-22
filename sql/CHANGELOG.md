# Leads import (Coefficient) - change history

History moved out of the SQL header on 2026-12-22 (owner: "can v8 be optimized, as it is more than 700 lines").
Text below is the header as it stood in `coefficient_leads_import_v8.sql` at commit 215c958, unchanged.
Newest first. Each version's own file in this folder still carries its header as written then.

**Rule:** every change to the leads import query (`coefficient_leads_import_v*.sql`) adds an entry at the top of this
file in the same commit: date, what changed and why, the owner's request, and how it was tested in Metabase.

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
