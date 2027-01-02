# GS-023 - RmDailyPilot.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `RmDailyPilot.gs` |
| **Owner** | Snehil |
| **Component Status** | Pilot |
| **Record Status** | Draft |
| **Last Verified** | 2026-12-12 - local suite (4 clock variants) and 6 mutations |

## Purpose / reason to exist

Owner request 2026-12-12: a daily report sent **directly to an RM**, starting with one Pre Sales RM. It lists the RM's open leads that
need action, every lead source, in the owner's source order (Google, Meta, Agency, Magnet, Homesfy, SMS, WebEngage, Portal, Referral,
Telecalling, Databank, then anything else), the highest stage first inside each source (Opportunity and above in
yellow). The visit list and tiles asked for at first were later taken out of the email by the owner.

Owner decision: **only the data the existing emails use** - the `leads` tab via `readLeadsTab_`. No new import. So the report covers the
RM's leads in that tab: those given to them or claimed in the last 7 days.

## Responsibilities

- Decide why a lead is due (`rmPilotDueReasonGs_`). Below Opportunity: the pilot's OWN SLA (`rmPilotSlaFlagsGs_`, owner decision
  2026-12-12) - the shared checks with two changes: "Behind on Today's Calls" needs 2 calls from 3h to 24h after the customer's
  first assignment and 4 after that, only on leads up to 48h old (customer call total as in the emails; emails need 5 / 10), and "Stuck 48h+" is never reported.
  "No update" also counts the RM's own newest call without a comment (`last_rm_call_at`, 2027-01-02).
  Inactive-RM, Not Updated and No follow up in last 4 hours are unchanged. The shared `SlaEngine.gs` rules are not touched.
  Opportunity and above (never flagged by those checks): nothing logged - comment or call - for 24 hours.
- Leave out a lead whose CRM follow-up (`next_followup_at`) is still to come, unless nothing happened on it for 7 days
  (`rmPilotPlannedGs_`, owner 2027-01-02; the app leaves it out of overdue by the same date). It still counts as open.
- Usage email: a lead is "worked" after a call, a dated comment, a change, or when the RM closed it. A claim moved to another RM or
  closed by the CRM itself (`RM_PILOT_CRM_CLOSED_RE_`) is counted apart: neither worked nor "not touched".
- Build one RM's list (`rmPilotBuildGs_`): each lead once (newest copy), closed leads (stage or closing reason) left out, sorted source
  -> stage (highest first) -> reason -> lead id, each with the shared Suggested Follow-up (`overnightFollowupHintGs_`).
- Visits (`rmPilotActivitiesOfRowGs_`): the tab has no visit field, so dated comment entries that say a visit / revisit / HPOP / VC was
  done, last 30 days, once per lead + kind + day. Not shown any more: the list and the count tiles were taken out of the email
  (owner, 2026-12-12). A "Your Call Quality" column lists the RM's OWN scored calls on the lead, newest first, with the
  average (`rmPilotCallQualityGs_`, from the leads import v5 `call_transcripts` column, found by header via `rmPilotColIndexGs_`).
  The pilot's Suggested Follow-up also reads the call transcripts (owner, 2026-12-12, keyword rules): `rmPilotRowWithTranscriptsGs_`
  hands the shared engine a COPY of the row with each transcript added as a dated entry by its caller (unscored ones under 300
  chars left out, each cut to 3,000 chars). The shared engine and other emails are unchanged.
  Opportunity-and-above rows are yellow (`rowBg`, an optional renderer field only the pilot uses).
- Render through the shared `renderOvernightReportEmailHTML_` / `plainTextReportGs_` and send (`rmPilotSendOneGs_`) through
  `sendGuardedEmailGs_` and the ledger (job `rmPilot`), once a day (`wasChReportSentTodayGs_`, kind `rmpilot`).

## Safety: preview until approved

Recipients: script property `RM_PILOT_PEOPLE` (RM_Hierarchy names, comma-separated, kept out of the public repo). Until script property
`RM_PILOT_SEND_TO_RM` is `yes`, every report goes to the ops address with a `[PREVIEW]` subject. With `yes` it goes To the RM's own
RM_Hierarchy address only (no Cc); an RM without an address is an error that alerts ops.

## Trigger schedule

Same cycle as the main emails (owner, 2026-12-12): 17:00 (the day's list), next day 10:00 (overnight + follow-up of the 17:00
list) and 13:00 (follow-up of both), IST. The project already has 18 of Apps Script's 20 triggers, so the pilot holds ONE one-time
trigger (`sendRmPilotScheduled`): each run books the next slot first, then sends (a booking failure alerts ops and still sends).
Start or restart with `setupRmDailyPilotTrigger()`; stop with `removeRmDailyPilotTrigger()`. Each send recomputes the list; the 10:00 and 13:00 sends
add a "Since" column (on the 5 PM / 10 AM list, or new) and "cleared from each earlier list" counts, using the lead ids of the sent
lists kept in script property `RM_PILOT_LISTS` (preview and live kept apart). Once per slot per day (kinds `rmpilot17` /
`rmpilot10` / `rmpilot13`). Not watched by the watchdog, no script lock.

## Significant functions - `FN-XXX` sub-table

| ID | Function | Inputs | Outputs | Side effects | Calls | Called by | Reusable or feature-specific |
|---|---|---|---|---|---|---|---|
| FN-562 | `rmPilotDueReasonGs_(row, colIndex, now)` / `rmPilotSlaFlagsGs_` | a leads row | `{ rank, label }` or null | none | `computeSlaFlags_`, `primaryIssueGs_` (`GS-012`), `isOppOrAbove_` (`GS-002`) | FN-563 | specific |
| FN-563 | `rmPilotBuildGs_(rmName, data, now)` | RM name, `readLeadsTab_` data | `{ due, activities, openCount, counts }` | none | FN-562, `overnightFollowupHintGs_` (`GS-005`) | FN-565 | specific |
| FN-564 | `rmPilotReportOptsGs_(rmName, built, follow)` | FN-563's result, earlier lists | email options | none | - | FN-565 | specific |
| FN-565 | `rmPilotSendOneGs_(personName, ctx)` / `sendRmDailyPilot(slot)` | name, data, hierarchy, ledger, slot | outcome text | one email, ledger row, once-per-slot mark, saved list; ops alert on failure | `sendGuardedEmailGs_` (`GS-004`), `emailLedgerTrackSendGs_` (`GS-015`), `lookupRmChain_` (`GS-011`) | trigger | specific |

## Failure / error behaviour

Never throws. Unreadable leads tab: ops alert, nothing sent. An RM with no leads in the tab: logged, nothing sent.

## Relationships

Depends on `GS-002`, `GS-004`, `GS-011`, `GS-015`. Used by `GS-024` (helpers).

## Version / change reference

- 2026-12-12 - created (pilot, one RM). Change record `docs/changes/2026-12-12-rm-daily-pilot.md`.

**2026-12-30** (owner: only the current RM in the emails; `docs/changes/2026-12-30-current-rm-in-emails.md`): the RM's list is read through `readEmailLeadsGs_`: only leads the CRM has assigned to that RM (or to nobody).
