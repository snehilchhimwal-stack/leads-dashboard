# 2026-12-18 - Five keyword fixes from the 17:00 generic-advice alert

Trigger: 17:00 all-issues alert (13 NO KEYWORD MATCH, 4 other generic). Owner approved all five fixes.

Changes are in both engines (`FollowupEngine.gs` and `js/core-outcome-engine.js`), kept in sync:

1. **Considering:** "will only get back" and "will only call and get back" now match. The rule allows up to 3 words between "will" and "get back".
2. **Not Interested** (early rule): "not actively exploring", "not exploring", "not planning any", "if any requirement arises/comes".
3. **Needs Cross-Team Routing:** "number/lead/contact/details shared/passed/transferred/forwarded with/to <x> team", e.g. "Number share with west team".
4. **Switched Off:** typo variants "not constable" and "not contable" of "not contactable".
5. **Do Not Disturb:** "delete/remove my/his/her/their (contact/mobile/phone) number/no/details/data".

Not changed: "DS" (meaning not confirmed yet). Leads with call transcripts only, where the real problem is unlogged calls.

Tests: 7 new cases in each suite, including a check that plain "will get back" is unchanged.
- GS: 5194/0 locally (also with UTC) and 5194/0 live.
- Dashboard harness: 431/0.
- Twin check, single-path check and catalog are all clean.
