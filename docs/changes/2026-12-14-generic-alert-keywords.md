# 2026-12-14 - keywords from the 17:00 generic-advice alert

The 14 Dec 17:00 all-issues alert listed 7 distinct notes with NO KEYWORD MATCH. Approved: "Yes, add them".
Both copies changed identically (FollowupEngine.gs, js/core-outcome-engine.js).

| Note shape | Now classified as | Change |
|---|---|---|
| "in touch other rm" | Already With Another RM/CP | signals 'in touch other', 'touch other rm' |
| "already had discussion with some(one) from our team" | Already With Another RM/CP | signal 'already had discussion'; test: had discussion with some/someone/other/another/our |
| "Not right time to discuss" | DNP (callback) | signals 'not right time', 'not the right time', 'not a good time' ... |
| "he is in office" / "she is outside" | Busy | test (not "outside india / city / station") |
| "comming on next weekend" | Visit Arranged | spelling comming -> coming; test: coming (on) (this/next) weekend/saturday/sunday |
| "asked for the details" | Interested | signals 'asked for (the) details', 'wants details' ... |

Guards tested: "had discussion with wife" is not Already-With; "visit our office" and "outside india" are not Busy.
