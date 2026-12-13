# 2026-12-13 - keywords from the 17:00 generic-advice alert

The 17:00 all-issues alert listed 14 leads with NO KEYWORD MATCH. The repeat phrases now classify:

| Phrase seen | Now reads as |
|---|---|
| "cal back" (typo, 3 leads) | DNP (spelling fix `cal` -> `call`) |
| "looking for ready to move", "rtmi"/"rtm", "6 month possession" | Requirement Noted (No Status): `possession`, `ready to move`, `rtmi`, `rtm` added to the property-shape words |
| "already visit <project>" | Already Visited (Other Project) |
| "already having word with someone", "already talking/speaking" | Already With Another RM/CP |
| A note starting "CLOSE." / "CLOSE -" / "CLOSE /" | Not Interested (confirm, then close). Needs the punctuation, so "close to station" is untouched. |

Both copies changed: FollowupEngine.gs (emails) and js/core-outcome-engine.js (dashboard). Shared by the 10:00, 13:00 and 17:00 emails and the dashboard.

Tests: 9 cases each in Tests_FollowupEngine.gs and tests/frontend-harness.html. Local GS 5025/0 (also --tz UTC), harness 351/0, twin-behaviour 0 mismatches.
