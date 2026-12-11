# SHEET-004 — Lead_Followups

| | |
|---|---|
| **Type** | `SHEET-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | Google Sheet, tab `Lead_Followups` |
| **Owner** | Snehil |
| **Component Status** | Active |
| **Record Status** | Closed + Monitored |
| **Last Verified** | 2026-10-05 against commit `6acea29` — email audit P7: one row per lead id within a single backend push (see `## Version / change reference`) |

## Purpose / reason to exist

The **human-review bridge** for region-email follow-up suggestions. Both
the dashboard's Generate cycle (`JS-016`) and `OvernightEmailer.gs`
(`GS-010`) push the qualifying flagged leads here, then wait for a
person to write a real next-action into **column F** before the email
goes out; if nobody reviews in time, the algorithmic suggestion is used
with an "UNREVIEWED" label. It exists so the automated emails carry
human-checked follow-ups where possible, and so the review happens in
one shared place both runtimes see.

## Reason to exist

A scheduled email can't ask a person "is this the right next step?" in
line — this tab is the asynchronous inbox where that review happens, and
the `updated_at` column (G) is what `LeadFollowupsStaleness.gs` and the
dashboard use to flag a row that's been sitting unreviewed too long.

## Data stored

One row per flagged lead in the current cycle. **Cleared at the start of
every Generate cycle** and re-populated.

## Source of the data

Cols A–E, G, H written by `JS-018` `pushLeadsToFollowups` (dashboard
cycle) and `GS-010` `pushUnresolvedToLeadFollowups_` (overnight cycle).
**Column F is written only by a human** editing the sheet.

## Destination / consumers

`JS-016` / `JS-018` `waitForAllFollowups` (poll col F) → the dashboard
Generate cycle. `GS-010` `waitForFollowupSuggestions_` (poll col F) →
the overnight cycle. `GS-007` `LeadFollowupsStaleness.gs` reads col G for
its amber/red conditional formatting.

## Columns / fields

| Col | Name | Type | Meaning | Notes |
|---|---|---|---|---|
| A | `lead_id` | text | the lead | upsert key |
| B | `region` | text | `mainRegion` \| `region` | |
| C | `RM` | text | assigned RM | |
| D | `issue` | text | the SLA issue key | |
| E | `collated_comments` | text | merged family comment history | script-written |
| F | `suggested_followup` | text | **the human's next-action** | **never written by any script** — left blank on push |
| G | `updated_at` | datetime | last script write to this row; since 2026-12-11 (B1) the overnight push (`GS-010` FN-235) leaves it as it is on a row that already holds a suggestion in F | drives staleness (amber 12h / red 24h — `GS-007`) and the 13:00 reply's "(typed Xh ago)" caption (`GS-010` FN-237) |
| H | `own` (own-comments) | text | the RM's own comment text | script-written |

Ranges: `js/sheets-writeback.js` writes `A:E`, `G:G`, `H:H` and reads
`A2:G` (`#L226`–`#L230`, `#L773`).

## Writers

| Writer | Which `FN-XXX` | Mode |
|---|---|---|
| `JS-018` | `pushLeadsToFollowups` (FN-124) | upsert cols A–E, G, H |
| `JS-018` | `clearLeadFollowupsTab` (FN-125) | clear data rows (start of each cycle) |
| `GS-010` | `pushUnresolvedToLeadFollowups_` (FN-235) | upsert (overnight cycle: the 10:00 push, and at 13:00 only missing leads via `addMissingLeadFollowupsGs_`, FN-556; neither writes in TEST MODE) |
| *(a human)* | — | column F only |

## Readers

| Reader | Which `FN-XXX` | For |
|---|---|---|
| `JS-018` | `waitForAllFollowups` (FN-127) | poll col F during the dashboard cycle |
| `GS-010` | `waitForFollowupSuggestions_` (FN-235) | poll col F during the overnight cycle |
| `GS-007` | conditional-format rules (FN-216/217) | flag stale rows by col G |

## Automation / triggers touching it

Written by the on-demand Generate button (`BTN-002`/`BTN-003`,
`BTN-016`) and the `OvernightEmailer.gs` 10:00 trigger. No trigger of
its own.

## Apps Script functions touching it

`pushUnresolvedToLeadFollowups_`, `addMissingLeadFollowupsGs_`, `waitForFollowupSuggestions_`,
`formatFollowupAgeGs_` (`GS-010`); `buildLeadFollowupsStalenessRuleSpecs_`,
`setupLeadFollowupsStalenessFormatting` (`GS-007`).

## Data Lifecycle (DOC-019 — completed by `DOC-036`, 2026-09-10)

- **Data Type:** temporary (cleared and re-populated each Generate
  cycle).
- **Retention Period:** **no time-based retention — `TBD` whether stale
  rows persist between cycles.** No `prune*_` function touches this tab
  (grep at `9cafa68`). `clearLeadFollowupsTab` wipes all data rows at
  the **start** of every Generate cycle — that is a per-cycle reset, not
  a retention policy. Whether a row for a lead that resolves *between*
  cycles is ever cleared before the next Generate is unconfirmed. Feeds
  `DOC-037`.
- **Enforced By:** `clearLeadFollowupsTab` (`JS-018` FN-125) — cycle
  reset, not a prune. No time-based enforcer.
- **Archive / Delete Behavior:** rows overwritten / cleared at the next
  cycle start, never archived.
- **Sensitivity:** operational (RM comment context) — `DOC-038` for the
  operational-importance classification (an automated flow depends on
  it — the `GS-010` overnight cycle + `GS-007` formatting).

## Sensitivity & operational importance (DOC-038)

- **Operational importance:** **CRITICAL** — an unattended backend job breaks or mis-routes if this tab is broken/missing.
- **Data sensitivity:** merged RM comment history (free text) + resolved recipient context.
- **Reason:** `GS-010`'s overnight cycle writes and polls it (column F) to build the 10:00/13:00 region emails, and `GS-007` formats it for a human reading the raw sheet — a broken tab breaks the overnight follow-up flow.

## Risks of changing this tab's structure

**Column F is a hard contract** — no script may write it; a change that
does silently overwrites human review. The `updated_at` column position
(G) is anchored by `GS-007`'s conditional-format rules — moving it
requires re-running `setupLeadFollowupsStalenessFormatting()`. Every
consumer's staleness tolerance is mapped in
`LEAD_FOLLOWUPS_STALENESS.md` — a new reader/writer must be added there
in the same change (`CLAUDE.md`'s explicit rule).

## Relationships to other tabs

Populated from `SHEET-001` (`leads`, via the enriched issue set). Not
fed by any other tab. Feeds the region emails (not a tab).

## Important logic / business rules

The 3-phase Generate cycle (`JS-016` FN-111), the `_generateCycleOwner`
mutex (`JS-018` FN-126) preventing the two runtimes clobbering it, the
never-write-F rule, and the unguarded cross-runtime overlap window
(`LOGIC_AUDIT.md` Part 7 §18 MEDIUM #3).

## Exceptions & error handling

A partial write is re-runnable (upsert by `lead_id`). Concurrent Generate
cycles are mutex-blocked intra-runtime; cross-runtime overlap is
unguarded (MEDIUM #3). The Date-vs-string coercion class (real historical
bug) is why writes use `RAW`.

## Related documentation

`HANDOVER.md` §3 step 5; **`LEAD_FOLLOWUPS_STALENESS.md`** (every
consumer + its tolerance); `LOGIC_AUDIT.md` Part 3 §3.8, Part 7 §18
MEDIUM #3; `CLAUDE.md`.

## Relationships

- **Depends On:** `JS-018`, `GS-010` (the writers), `SHEET-001`
  (`leads`), `EXT-001`
- **Used By:** `TAB-003`, `TAB-007`, `JS-016`, `JS-018`, `JS-021`,
  `GS-007`, `GS-010`, `DATA-003`, `DATA-005`
- **Related:** `SHEET-011` (`Send_Log` — records the email that this
  bridge fed)

## Source of truth

The live `Lead_Followups` tab; the A–H column layout is defined
implicitly by `js/sheets-writeback.js`'s write ranges and
`OvernightEmailer.gs`'s `#L171` comment (`C RM, D issue, E
collated_comments, F suggested_followup, G updated_at`).

## Validation

- **Method:** column layout read from the write ranges in
  `js/sheets-writeback.js` (`#L226`–`#L230`) + the `OvernightEmailer.gs`
  `#L171` comment at `c82ec67`; cross-check `LOGIC_AUDIT.md` Part 3 §3.8
  + `LEAD_FOLLOWUPS_STALENESS.md`. Exercised by `tests/frontend-harness.html`
  (mocked `Lead_Followups` I/O) and `Tests_OvernightEmailer.gs`.
- **Evidence:** `LEAD_FOLLOWUPS_STALENESS.md`; `LOGIC_AUDIT.md` Part 3
  §3.8; `tests/frontend-harness.html`.
- **Status:** Validated 2026-09-10 (non-lifecycle); lifecycle `TBD`
  (`DOC-036`).

## Version / change reference

Verified at `c82ec67`; record created by `DOC-032`.

**2026-10-05** (`6acea29`, email audit P7 — `docs/_planning/EMAIL_AUDIT.md` F17): the backend push (`GS-010` FN-235) no longer appends two rows when one `lead_id` appears twice in the same push; the later entry wins. Rows the sheet already holds twice (from before this change) are not cleaned up, and the upsert still keys on the LAST such row.

**2026-12-11** (cleanup plan Phase 6, B1 + B2, owner-approved; `../changes/2026-12-11-phase6-bugs.md`): B1 - when the overnight push (`GS-010` FN-235) updates an existing row that already holds a typed suggestion (column F not blank), it keeps that row's `updated_at` (column G) instead of stamping the push time, so the 13:00 reply's "(typed Xh ago)" caption no longer shows an older suggestion as "typed <1h ago". A row with no suggestion is stamped as before. Side effect: such a row's G is no longer refreshed by each push, so the staleness colouring (`GS-007`, 12 h / 24 h on G) can mark it amber or red. B2 - the 13:00 "add only missing leads" step (`addMissingLeadFollowupsGs_`, FN-556) writes nothing in TEST MODE.

## Revalidation trigger

The A–H column layout changes; anything writes column F; the `updated_at`
column moves (needs `GS-007` setup re-run); a new consumer is added
(update `LEAD_FOLLOWUPS_STALENESS.md`); the clear-then-repopulate cycle
model changes.

## Handover relationship

`HANDOVER.md` §3 step 5 covers the write-back path;
`LEAD_FOLLOWUPS_STALENESS.md` is the dedicated map. Current as of
2026-09-09. A structural or consumer change must update both in the same
commit.

## Lifecycle / retention

`TBD` — deferred to `DOC-036`. Effectively per-cycle (cleared each
Generate run); confirm the between-cycle persistence behaviour.

## Next action

`DOC-036` — confirm retention/archival semantics and sensitivity.

## Closure evidence

Record committed for `DOC-032`; `docs/INDEX.md` `SHEET-004` → `Closed +
Monitored` (non-lifecycle scope), `Last Verified` 2026-09-10; column
layout sourced from the write ranges, not approximated; Data Lifecycle
`TBD` per `DOC-032` boundary.
