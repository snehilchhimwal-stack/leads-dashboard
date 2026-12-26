# Stale leads: at most 200 leads (2026-12-24)

Owner: "total of all leads must not be 200, what are some issues we can live with without effecting the overall performance", then "remove passed lead".
Replaces most of 2026-12-24-passed-leads-and-visit-elsewhere.md, live for a few hours the same day.

What open leads became in the next 30 days (snapshots of 10 Oct and 10 Nov 2026, digital leads up to 60 days old):

| Lead | Leads | Booked |
|---|---|---|
| Opportunity, visited in the last 14 days | 716 | 34 (4.7%) |
| Opportunity, visited longer ago | 1,184 | 15 (1.3%) |
| Opportunity, no visit, overdue and silent 48 h | 739 | 2 (0.3%) |
| Suspect, overdue and silent 48 h | 18,249 | 1 |

A silent lead may also book rarely because nobody called it, so these rates do not prove such leads are worthless.

Listed, in this order of priority: 6 (visit in the last 14 days, overdue and silent: push for a revisit), 4b, 4n (kept at the owner's request), 1a, 2, 3a, 4a (visit intent on a call, no visit), 6b (visit longer ago, overdue and silent).
`WASTED_MAX_LEADS_GS_` = 200: the last checks are cut first, and the email and the tab say how many were left out. Meta forms (1b) do not count.
Dropped: 3b, 5 (passed leads), the other 4a groups.
6b was added on 2026-12-26, when the owner put this live "with older visits included": older visits fill the places the other checks leave free, newest visit first,
and are the first to be cut. The email's "more leads are not listed" line says how many did not fit.

The email holds only "By check" and "By region" (owner, same day). The leads, the call quality list and the noon check stay in the Stale_Leads tab; the email
names the noon check only when a count differs by more than 10%.
