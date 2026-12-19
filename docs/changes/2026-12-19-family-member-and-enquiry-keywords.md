# 2026-12-19 - Two keyword fixes from the 10:00 generic-advice alert

User-approved ("Apply both"). Same change in `FollowupEngine.gs` and its twin `js/core-outcome-engine.js`.

1. **New outcome: Family Member Answered.** A family word (mom, father, wife, son, ...) directly before
   picked / answered / received / attended / told / said - e.g. "Cx mom told to text in wps his son will reply".
   Advice: send the WhatsApp they asked for today, then call the customer directly. Placed after the callback (DNP)
   rule, so "said call back tomorrow" stays a callback; "said his son will decide" does not fire it.
2. **Requirement Noted (No Status)** now also takes "inquired / enquired / enquiry for|about|regarding <something>"
   (e.g. "Inquired for <project> <area>"). Still the last rule, so "enquired ..., not interested" stays Not Interested.

Not fixable by keyword: one lead had only a call transcript, with 2 calls dialled and none logged.

Tests: +5 cases in `Tests_FollowupEngine.gs` and `tests/frontend-harness.html`. Local GS 5200/0 (also UTC),
harness 436/0, twin / single-path / catalog checks clean, live runAllTests 5200/0.

## Follow-up the same day: "DS" = Details Shared

User: "DS means details shared". `signals: ['ds']` added to the Details Shared rule in both copies. Like
"details shared, will call tomorrow", a note with DS plus a callback reads as Details Shared (call within 24 hours).
+2 tests. Local GS 5202/0 (also UTC), harness 438/0, twin check clean, live runAllTests 5202/0.
