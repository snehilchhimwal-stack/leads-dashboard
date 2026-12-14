# 2026-12-14 - new outcome: No Matching Option

The 10:00 generic-advice alert had one lead whose note was "looking plot in <area> ... not any option, already suggested 2 options". The engine read only the requirement half (Requirement Noted (No Status)) and sent "Call and log where this stands".

New outcome **No Matching Option**, checked just before Requirement Noted:
- "no / not any / don't have any / no other [matching|suitable|such] option(s) / inventory" (not "no option but to ...")
- "suggested / pitched / gave / given [N] [other|alternate|alternative] option(s)"

Advice: "Ask if a suggested option works, else close it (nothing matches)". Why-line phrase: "nothing matching, alternatives suggested".

Both copies: FollowupEngine.gs and js/core-outcome-engine.js (rule, suggestion text, conversation phrase, conversation action). Used by the 10:00, 13:00 and 17:00 emails and the dashboard.

Tests: 5 cases + 1 action check in Tests_FollowupEngine.gs, 5 in tests/frontend-harness.html (including the "no option but to wait" negative). Local GS 5032/0 (also --tz UTC), harness 356/0, twin-behaviour 0 mismatches.
