# 2026-12-12 - RM daily report pilot (one Pre Sales RM)

## Request and owner decisions

Owner: a daily report emailed directly to an RM, piloted with one Pre Sales RM. Sources in the order Google, Meta, Agency, Magnet,
Homesfy, SMS, WebEngage, Portal, Referral, Telecalling, Databank; higher stages first within each (Opportunity before Suspect); keep an
eye on Visit Done, Revisit Done, HPOP Done and VC Done.

Decided with the owner the same day:
- A new script file in this project, reusing the guarded sender, ledger and tests.
- Only action-due leads.
- Visit section: last 30 days.
- **Only the data the existing emails use** (the `leads` tab). A first version with its own CRM import (`342b574`) was dropped: the
  account cannot create Coefficient imports, and the owner chose not to add a data source.

## What changed

- `RmDailyPilot.gs` (new, `GS-023`) + `Tests_RmDailyPilot.gs`, registered in `Tests_RunAll.gs` and `test/run-gs-tests.js`.
- Action due: below Opportunity, the pilot's own SLA (owner decision, same day): "Behind on Today's Calls" needs 2 calls in the
  first 24h and 4 after, only on leads up to 48h old (emails: 5 / 10, any age); "Stuck 48h+" left out; the other shared checks unchanged. Opportunity and above, nothing
  logged for 24 hours. The other emails' SLA is unchanged.
  Each row carries the shared Suggested Follow-up.
- Visits: read from the dated comments (the tab has no visit field). The visit list and the visit count tiles were taken out of the
  email (owner, same day); nothing visit-related is shown.
- "Your Call Quality" column (owner, same day): the RM's own scored calls on the lead, newest first, with the average, read
  from the leads import v5 `call_transcripts` column. `readLeadsTab_` now also returns the raw header row (additive).
- The pilot's Suggested Follow-up reads every comment AND call transcript (owner, same day; keyword rules, chosen over an AI
  reader): transcripts are added to a copy of the row as dated entries by the caller. Speakers are not labelled RM / customer
  in the transcripts, so the RM's own words are read too. Other emails unchanged.
- Opportunity-and-above rows are highlighted in yellow (owner, same day), via an optional per-row colour (`rowBg`) in the shared
  renderer that no other email uses.
- No change to any existing email, trigger or file behaviour.

## Limits (from using the leads tab only)

- Only leads given to or claimed by the RM in the last 7 days.
- No CRM follow-up date column, so "follow-up overdue" uses the SLA checks, not the date the RM booked.
- A visit counts only when someone wrote it in a comment ("site visit done", "revisit done", "HPOP done", "VC done").

## Safety

- Recipients from script property `RM_PILOT_PEOPLE` (no names in this public repo).
- Preview first: until `RM_PILOT_SEND_TO_RM` = `yes`, the report goes to the ops address only, subject `[PREVIEW] ...`.
- To the RM only, no Cc. Same send gate and ledger as every other report. Stop: `removeRmDailyPilotTrigger()`.
- Schedule (owner, same day): the main emails' cycle - 17:00, next day 10:00 (overnight + follow-up) and 13:00 (follow-up of both),
  once per slot, through one self-rebooking one-time trigger (the project is at 18 of 20 triggers). The follow-ups mark each lead as on the 5 PM / 10 AM list or new, and count how many of each earlier list were cleared.
