# 2026-12-17 — "N/A" / "not available" and plural property words

From the 10:00 generic-advice alert ("Looking for N/A plots." got the generic advice). User-approved.

- **Plurals:** the Requirement Noted rule now knows plots, flats, shops, offices, properties, villas, rowhouses, bungalow(s), land(s). Short words get no typo tolerance, so "plots" never matched "plot".
- **N/A:** "N/A" (and a bare "NA" note) means the customer was not available - RNR (not reached, retry). "N/A plot(s)" / "NA land" is a non-agricultural plot - a requirement.
- **Not available:** a plain "not available" is RNR too, unless it is about inventory ("2bhk not available"). Placed after the conversation rules, so "not available, call tomorrow" stays a callback and "interested but not available for visit" stays Interested; "not available on WhatsApp" and "incoming not available" keep their own outcomes.
- Both twins (`FollowupEngine.gs`, `js/core-outcome-engine.js`); tests in Tests_FollowupEngine.gs and tests/frontend-harness.html.
