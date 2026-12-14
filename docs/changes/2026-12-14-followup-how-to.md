# 2026-12-14 - follow-up actions say HOW to follow up

User: "advice is fine, what about how client should ideally followup, Like call back later at time discussed with client,
already with RM - confirm with TL and close or keep following up". Approved the full table: "Yes, apply all".
Both copies changed identically (FollowupEngine.gs HISTORY_CONV_ACTION_GS_ / HISTORY_STOP_ACTION_GS_, js/core-outcome-engine.js).

| Outcome | New action (bold first line of the follow-up) |
|---|---|
| Callback (DNP) | "Call back <day/time from the note>, the time agreed with the client"; no time in the note: "Call back at the time agreed with the client; if no time was fixed, call before 12 pm tomorrow and agree one" |
| Already With Another RM/CP | Confirm with your TL who owns this customer: if another RM/CP has them, close it; if not, keep following up |
| Interested | Share details on WhatsApp and fix a site-visit date in the same call |
| Visit Arranged | Confirm the visit a day before and again 2 hours before; send the location pin on WhatsApp |
| Visit Completed | Call for feedback today: if positive, discuss unit, price and booking; if not, ask what didn't fit |
| Considering | Call again in 2-3 days and ask what is holding the decision (family, budget, location) |
| Budget Concern | Confirm their real budget, then offer a better-fit option or payment plan |
| Details Shared | Call within 24 hours for feedback on the details and propose a site visit |
| Loan In Process | Check the loan status every 3-4 days until it is sanctioned |
| Out of Station | Ask their return date and call back that day; meanwhile share details on WhatsApp |
| Requirement Noted (No Status) | Share 2-3 matching options on WhatsApp and fix a site visit |

New helper historyCallbackWhen / historyCallbackWhenGs_: day (tomorrow, weekday, next week) + clock ("4 pm", "after 6") or part
of day from the note. A bare number needs after/by/around/at/before and must not be followed by days/weeks/months/bhk/lakh/cr.
