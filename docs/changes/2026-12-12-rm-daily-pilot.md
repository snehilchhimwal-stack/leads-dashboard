# 2026-12-12 - RM daily report pilot (one Pre Sales RM)

## Request and owner decisions

Owner: a daily report emailed directly to an RM, piloted with one Pre Sales RM. Sources in the order Google, Meta, Agency, Magnet,
Homesfy, SMS, WebEngage, Portal, Referral, Telecalling, Databank; higher stages first within each (Opportunity before Suspect); keep an
eye on Visit Done, Revisit Done, HPOP Done and VC Done.

Decided with the owner the same day:
- Build route: a second Coefficient import + a new script file in this project (reuses the guarded sender, ledger and tests).
- Which leads: only action-due leads, not every open lead.
- Visit section: the last 30 days.
- Data source: the CRM schema already documented in this repo and the existing sheet; no Metabase queries.

## What changed

- `sql/rm_daily_pilot_import_v1.sql` (new): one import, two row kinds - the RM's open leads (every source, any age) and the visit / VC
  events of the last 30 days on any lead they have worked. No phone numbers, customer names or comment text.
- `RmDailyPilot.gs` (new, `GS-023`) + `Tests_RmDailyPilot.gs` (new), registered in `Tests_RunAll.gs` and `test/run-gs-tests.js`.
- No change to any existing email, trigger or file behaviour.

## Safety

- Preview first: until script property `RM_PILOT_SEND_TO_RM` = `yes`, the report goes to the ops address only, subject `[PREVIEW] ...`.
- To the RM only, no Cc. Once a day. Through the same send gate and ledger as every other report.
- Stop: `removeRmDailyPilotTrigger()`.

## Verification

- Local suite 4947 passed / 0 failed in four clock variants (normal, UTC, 00:00:20, 23:58).
- Five mutations, each caught: no source order, no stage order, send-to-RM by default, no overdue rule, no-contact rule ignoring a booked follow-up.
- Static checks clean (registration, name lookups, follow-up single path, runtime parity, catalog).

## Still to do (owner)

1. Create the Coefficient import into a new tab `rm_pilot` with the SQL, scheduled daily before 09:30.
2. Set script property `RM_PILOT_PEOPLE` to the RM's RM_Hierarchy name. Paste the files live, run `sendRmDailyPilotNow()` once for a preview, approve it.
3. Set `RM_PILOT_SEND_TO_RM` = `yes` and run `setupRmDailyPilotTrigger()`.
