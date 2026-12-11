# SHEET-025 - Email_Reroutes

| | |
|---|---|
| **Type** | `SHEET-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | Google Sheet, tab `Email_Reroutes` |
| **Owner** | Snehil |
| **Component Status** | Active (created by the first bounce after `GS-022` is pasted) |
| **Record Status** | Closed + Monitored |
| **Last Verified** | 2026-10-15 against commit `1f51394` - 90-day retention added (audit 2026-10-13 EL-6, `7ef68d3`) |

## Purpose / reason to exist

The list of email addresses that bounced and who receives their mail instead (decision D9: the person next in the hierarchy, or the ops address when nobody is above). While a row is in
force, every report email addressed to the dead address - the 10:00 and 13:00 follow-ups and the next day's 17:00 email as much as the bounced one - goes to the replacement, with a banner
(`GS-022`). The row is also the visible reminder that an address needs fixing in `Manager_Directory`.

## Data stored

Per row: `created_at`, `expires_at` (created + 14 days), `dead_email`, `dead_name`, `new_email`, `new_name`, `new_role`, `via` (`hierarchy` or `ops fallback`), `source_email_id` (the ledger
email that proved it), `source_job`, `status` (`ACTIVE` or `ENDED`), `note` (`cc only` when only a Cc address bounced).

## Source of the data

`GS-022` `emailRerouteRecordGs_`, called by the bounce sweep (`GS-017`) the first time it sees a bounce for an address that has no row in force. Written only by code, except that a person may edit
`status` to `ENDED` (or run `endAllEmailReroutesNow()`) to stop a redirect early. TEST MODE writes nothing.

## Destination / consumers

Every outgoing report email (through `sendGuardedEmailGs_` and `sendThreadedGmailReply_`), the bounce sweep (to match a bounce to the address an email really went to), and the 16:30 report
("Re-routed addresses in force", and "Re-routes ended today": since 2026-12-11 every row ENDED that IST day, not only those the 16:30 review ended).

## Columns / fields

See "Data stored"; exact list: `EmailReroute.gs` `EMAIL_REROUTE_HEADERS_`. Addresses are internal manager addresses.

## Writers

| Writer | `FN-XXX` | Mode |
|---|---|---|
| `GS-022` | `emailRerouteRecordGs_` (FN-429) | append one row |
| a person | the `status` cell, or `endAllEmailReroutesNow()` | mark `ENDED` |
| `GS-022` | `emailRerouteDailyReviewGs_` (FN-558), daily before the 16:30 report or by hand with `reviewEmailReroutesNow()` | renew (`expires_at`) or end (`status` ENDED, `expires_at` = now) a row in force; appends `d MMM: <reason>` to `note` |

## Readers

| Reader | `FN-XXX` | Notes |
|---|---|---|
| `GS-022` | `emailRerouteEntriesCachedGs_` (FN-429) | at most once per two minutes of a run |
| `GS-016` | `cycleReportRerouteRowsGs_`, `cycleReportReroutesEndedTodayGs_` (FN-557) | for the 16:30 report: rows in force, and (since 2026-12-11, B3) every row ENDED today |

## Automation / triggers touching it

The bounce checks (10:30, 13:30, 15:30, 17:30; `GS-017`) write it; every send reads it.

## Apps Script functions touching it

`GS-022`: `emailRerouteReadEntriesGs_`, `emailRerouteRecordGs_`, `endAllEmailReroutesNow`, `showEmailReroutesNow`, `emailRerouteDailyReviewGs_` / `reviewEmailReroutesNow`; `GS-016`: `cycleReportRerouteRowsGs_`, `cycleReportReroutesEndedTodayGs_`.

## Data Lifecycle

- **Data Type:** historical (one row per dead address per 14 days; a handful a month).
- **Retention Period:** 90 days since the 2026-10-13 audit fix EL-6 (`7ef68d3`, pending paste) - `EMAIL_LEDGER_RETENTION_DAYS_`, the same window as `Email_Ledger`.
- **Enforced By:** `pruneEmailOpsTabsGs_` (`GS-015`), run by the 16:30 cycle report (`GS-016`) after its email; fail-open per tab (a missing tab, an unrecognised header or a failed archive leaves the tab alone); TEST MODE prunes nothing.
- **Archive / Delete Behavior:** the leading rows older than the window are archived to a Drive CSV first, then removed (`emailLedgerPruneLeadingGs_`, the ledger's own prune).
- **Sensitivity:** internal manager names and email addresses; no lead data.

## Sensitivity & operational importance (DOC-038)

- **Operational importance:** **MEDIUM** - a wrong `ACTIVE` row redirects a person's mail; a missing one only means a bounce is not yet escalated.
- **Data sensitivity:** contact emails of internal managers (the same the ledger and `Manager_Directory` already hold).
- **Reason:** it changes who receives report emails.

## Risks of changing this tab's structure

`GS-022` reads and writes the 12 columns positionally and refuses to write into a tab whose header it does not recognise (`emailLedgerEnsureSheetGs_`): never reorder or rename a column. Setting a row's
`status` to anything but `ACTIVE` ends it. Editing `new_email` redirects to that address.

## Relationships to other tabs

Built from `SHEET-019` (the bounced ledger row) and `SHEET-006` / `SHEET-007` (who is above the dead person); the copy it causes is a row in `SHEET-019`.

## Important logic / business rules

`RULE-068`..`RULE-071` in `GS-022`.

## Exceptions & error handling

An unreadable tab reads as empty (emails go to their original addresses): `GS-022` `EXC-142`.

## Related documentation

`docs/_planning/EMAIL_OPS_SYSTEM_AUDIT.md` (D9); `docs/EMAIL_OPS_OPERATING_MANUAL.md`; `HANDOVER.md` section 4.3.5.

## Relationships

- **Depends On:** `GS-022`, `EXT-001`
- **Used By:** `GS-016`, `GS-022`
- **Related:** `SHEET-006`, `SHEET-007`, `SHEET-019`

## Source of truth

The live tab; header authored in `EmailReroute.gs` (`EMAIL_REROUTE_HEADERS_`).

## Validation

- **Method:** `Tests_EmailReroute.gs` (create, no duplicate, expiry, end, cache, an unreadable tab), mutation-proved.
- **Evidence:** `.github/workflows/test.yml`.
- **Status:** Validated 2026-10-10 (locally); live behaviour proven by the first bounce.

## Version / change reference

**2026-10-10** (`ec19415`): tab created. **Not live until pasted.**

**2026-10-15** (`7ef68d3`, audit 2026-10-13 EL-6): the tab now has 90-day retention - `pruneEmailOpsTabsGs_` (`GS-015`), called by the 16:30 cycle report after its email, archives rows older than `EMAIL_LEDGER_RETENTION_DAYS_` to Drive and removes them; fail-open per tab. Also in `7ef68d3` (ER-2/ER-6): `endAllEmailReroutesNow` now writes `expires_at` (the moment it ended the row), ENDED rows count as history up to that time, and the sweep does not recreate a re-route when a row for that address (ENDED included) is newer than the bounce. **Not live until pasted.**

**2026-12-11** (cleanup plan Phase 6, B3 + B4; `../changes/2026-12-11-phase6-bugs.md`): the daily review (`GS-022` FN-558, added 2026-12-09; manual `reviewEmailReroutesNow()`) is now listed as a writer. The 16:30 report's "Re-routes ended today" section lists every row whose `status` is ENDED and `expires_at` is today (IST), including rows ended earlier that day by hand (`GS-016` FN-557); the reason shown is the note's last entry when it is dated today, else "ended by hand". No change to the tab's columns.

## Revalidation trigger

The header constant changes; the meaning of `status`, `via` or `note` changes.

## Handover relationship

`HANDOVER.md` section 4.3.5.

## Lifecycle / retention

90 days, archived to Drive first, enforced by `pruneEmailOpsTabsGs_` (`GS-015`) from the 16:30 cycle report since `7ef68d3` (audit EL-6, pending paste). Before that: none.

## Next action

After a month, look at how many rows there are and whether any address was redirected for a transient reason (a full mailbox).

## Closure evidence

Record created with the feature; `docs/INDEX.md` `SHEET-025`.
