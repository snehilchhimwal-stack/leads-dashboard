# Stale leads: passed leads called within 30 minutes, visits pushed for a revisit (2026-12-24)

Owner's rules:

1. **New check 5.** A lead passed to a new RM must be called within 30 working minutes (10:30 to 19:00, every day). Passed at 18:50 means due at 10:50 the next
   day. Listed until the new RM calls. Only leads passed from `WASTED_PASSED_FROM_GS_` on. A call up to 30 minutes before the pass counts (call first, then
   claim). A lead already in check 2 or in 4a "not started" is not listed twice. Not part of the noon comparison.
2. **New check 6.** "All visits must be pushed for revisit": an Opportunity whose customer has a visit, HPOP or video call done, on this lead or on another
   one, however long ago, with no visit arranged and no revisit done. Two lists: follow-up overdue, and push on the next follow-up. A customer whose visit
   was on another lead is here, no longer in 4a / 4n. Not part of the noon comparison.
3. **4a** starts after 7 days in Opportunity (3 before). 4n stays at 3 days.

Needs the new columns of `sql/coefficient_leads_import_v10_1_leads.sql`; without them check 5 lists nothing and check 6 only sees visits on the
lead itself. `v10_5_check_counts.sql` follows 4a.
Tests: `Tests_WastedLeads.gs`. Files: `WastedLeads.gs`, the two queries, `sql/CHANGELOG.md`.
