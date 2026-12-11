# TAB-004 — Repeat Offenders

| | |
|---|---|
| **Type** | `TAB-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `dashboard.html` `#tab-repeatoffenders` (`#L1128`); `js/tab-repeat-offenders.js` + `js/rm-performance-worker.js` + `js/core-rm-performance.js` + `js/repeat-offenders-pdf.js` |
| **Owner** | Snehil |
| **Component Status** | Active |
| **Record Status** | Closed + Monitored |
| **Last Verified** | 2026-10-19 against commit `94a90c4` - re-read against 4b83dae (SLA rule changes: Not Updated stage-only, "No follow up in last 4 hours", 3 calls a day); 2026-10-19 change note matches the code; tooltip text only |

## Purpose / reason to exist

Accountability leaderboards. It ranks RMs, Regions, and the A1-TM / RH
tiers by `computeRmPerformance()`'s workload-normalized composite score
(empirical-Bayes shrinkage toward a peer average, severity-weighted), so
a manager can see *who is consistently off-SLA* rather than who had one
bad day. Added 2026-09-01 as its own top-level tab. It reads the
`Daily_RM_Issues` / `Movement_Log` history rather than the live `leads`
tab, because "repeat" is a claim about the past, not the present.

## Responsibilities

- Run the RM-performance computation (in a Web Worker,
  `js/rm-performance-worker.js`, to keep the main thread free).
- Render the RM / Region / A1-TM / RH leaderboards plus the "Worst 5 RMs
  by Region" additional breakdown (added this session).
- Independently fetch `RM_Hierarchy` for the display rollup (read-only,
  browser-side — separate from the Apps Script routing read).
- Export a filter-matching PDF.
- **Same-Day Opp% / 48h Opp% + the combined "doubleFlag" chip** (added
  2026-09-29) — a SEPARATE, parallel conversion-outcome signal joined
  onto every row, not folded into the violation Score/Status. A row
  showing both an elevated Status AND meaningfully-below-peer conversion
  gets a red "+ Low conversion" chip — the strongest available
  "needs coaching" signal this tab has. Full design record:
  `js/core-rm-performance.js`'s own header comment + `HANDOVER.md`
  §9.7.3. Respects this tab's own Source/Sub-source filter exactly like
  every other column — no new/dedicated filter UI was added for this
  (explicit constraint from the request this shipped under: "only work
  with global filters in dashboard").

## Who / what uses it

Regional heads / leadership reviewing sustained RM performance
(`HANDOVER.md` §9).

## Inputs (which in-memory state arrays / filter state it reads)

`movementSnapshots` + `movementFetchState` (`JS-021`); the `RM_Hierarchy`
sheet via its own fetch (`fetchRmHierarchyForRollup`, sets
`rmHierarchyFetchState`); its **own** filter set (Project / Region / TL /
Source / Sub-source / Time range) — deliberately separate from the shared
filter bar since 2026-09-07 (`passesRepeatOffenderFilters()`, *not* the
same predicate as `passesMovementFilters()` — a documented region-filter
gap, `LOGIC_AUDIT.md` Part 1 §4c / Part 4/6).

## Outputs / what it renders

RM / Region / A1-TM / RH leaderboard tables + the per-region worst-5
breakdown into `#tab-repeatoffenders`; a PDF download.

## Data displayed

Per-RM: Avg Flagged (instances ÷ distinct leads), composite score,
"driven by" contributor list, chronic-streak flag; classified vs an
"Insufficient Data" floor (`RM_PERF_MIN_VOLUME_LEADS`). RM / A1-TM / RH
tables show "Below Expectations only, worst first"; the By-Region table
shows *all* regions (live tab) — the PDF shows Below-Expectations-only in
all 4 tables, an intentional divergence (`LOGIC_AUDIT.md` Part 1 §4c).

## Data written / modified

None — read-only tab. (`Daily_RM_Issues` is written by `GS-003`, not
here.)

## Navigation relationships

Reached from `#tabBar`. Gated at render behind
`Promise.all([fetchRmHierarchyForRollup(sheetId), movementLogPromise])`
in `JS-003` (~`#L624`). Shares `computeRmPerformance` and the
`rmHierarchyByNameLower` / `primaryManagerForRm` / `_repeatOffendersRegionKey`
helpers with the PDF module so the two surfaces "can never independently
invent different data" (`LOGIC_AUDIT.md` Part 1 §4c).

## Buttons / actions — `BTN-XXX` sub-table

| ID | Label | Element id | What it does | Invokes (`FN-XXX`) | Confirm/irreversible? | Failure behaviour |
|---|---|---|---|---|---|---|
| BTN-010 | ↻ Recalculate | `#repeatOffendersRecalculateBtn` | Re-runs this report's own computation against its current filters (this report only, not the whole dashboard); **disables Download PDF for the run's duration** and, on completion, (re)populates the canonical result cache `_repeatOffendersLastResult` (Repeat Offenders Architecture Redesign, `a74a65f`/`9dea24a`/`8fa3895`) | worker dispatch → `computeRmPerformanceByRegion` / `computeRmPerformance` (`JS-017` / `JS-008`) | no | shows a progress label; on worker error, prior table stays; Download PDF re-enabled either way |
| BTN-011 | Download PDF | `#repeatOffendersDownloadPdfBtn` | Exports the current filter's tables as a vector PDF, broken out per date, reading **only** the canonical result cache — never a live recompute (Repeat Offenders Architecture Redesign, below) | `downloadRepeatOffendersPdf` (`JS-013`) | no (local download) | **refuses with a status message** in 4 cases: `rmHierarchyFetchState` `loading`/`idle` (added `ddc0097`, leadership-row guard); no cache yet (`!_repeatOffendersLastResult`, "Nothing calculated yet…"); cache is stale — a newer run started but hasn't landed (`cached.runId !== _repeatOffendersRunId`, "Still recalculating…"); inert in a sandboxed viewer |

## Non-button UI elements — `UI-XXX` sub-table

| ID | Element | Behaviour | Invokes (`FN-XXX`) |
|---|---|---|---|
| UI-005 | Project/Region/TL/Source/Sub-source multi-selects + Time range | writes this report's private filter object; `↻ Recalculate` applies | `passesRepeatOffenderFilters` (`JS-022`) |
| UI-006 | progress label | shows worker stage (`byRegion` etc.) | `_REPEAT_OFFENDERS_PROGRESS_LABEL` (`JS-022`) |

## Owning module(s)

`JS-022` (`tab-repeat-offenders.js`, tab render + `RM_Hierarchy` rollup
fetch), `JS-017` (`rm-performance-worker.js`, off-thread compute),
`JS-008` (`core-rm-performance.js`, the engine), `JS-013`
(`repeat-offenders-pdf.js`, export). Reciprocal `Used By: TAB-004` on
each.

## Relevant functions

`renderRepeatOffenders` / `fetchRmHierarchyForRollup` /
`_runRepeatOffendersSynchronously` / `_renderRepeatOffendersResult`
(`JS-022`); worker `done`/progress with the `byRegion` field (`JS-017`);
`computeRmPerformance` / `computeRmPerformanceByRegion` /
`filterRmPerformanceWorst` / `rmPerfIsLeadershipExcluded` /
`rmPerfCanonicalRmName` (`JS-008`); `downloadRepeatOffendersPdf`
(`JS-013`). Detail on those FN sub-tables.

## Important logic / business rules

- Shrinkage / severity constants (`RM_PERF_SHRINKAGE_K`,
  `RM_PERF_RULE_WEIGHTS`, `RM_PERF_MIN_VOLUME_LEADS`,
  `RM_PERF_CHRONIC_STREAK_DAYS`, `RM_PERF_FLAG_RATIO`,
  `RM_PERF_CONCENTRATION_BREADTH_CEILING`, `RM_PERF_CONFIDENCE_THRESHOLD`)
  **must stay numerically identical** to `GS-003`'s `RM_PERF_*_GS_`
  (`LOGIC_AUDIT.md` Part 1 §4b).
- **Added 2026-09-30**: classification is gated on posterior confidence,
  not a raw point estimate — a small-sample RM (a narrow filter can
  collapse per-RM `n` to 5-16 leads) that the old rule would silently
  read as "On Track" despite an improbable-looking rate can now
  genuinely flag as Below Expectations. `RM_PERF_CONFIDENCE_THRESHOLD`
  (0.40) is deliberately **below 0.5** — see its own code comment and
  `HANDOVER.md` §9.7.5 before touching this number. The computed
  confidence % is shown next to the Status chip for an elevated row
  (`rmPerfConfidenceLabel`, `core-rm-performance.js`).
- "RM" excludes A1 / TM / RH / Cluster Head / City Lead / Commercial
  Head roles and the name-based leadership set (`RM_PERF_NON_RM_ROLES`,
  `rmPerfIsLeadershipExcluded`, broadened this session `7ef26db`).
  **Added 2026-09-29**: the same exclusion also drops any Futwork vendor
  agent (name pattern `/futwork/i`) and the account holder/admin 'Snehil
  Chhimwal' (`RM_PERF_VENDOR_NAME_PATTERN`/`RM_PERF_ADMIN_NAME_EXCLUSIONS`,
  `HANDOVER.md` §9.7.4) — entirely, from every rollup this tab renders,
  not just hidden from display.
- Per-region worst-5 uses `REPEAT_OFFENDERS_REGION_RM_CAP = 5`, a
  region-scoped peer average, and only lists regions with ≥1 rankable RM
  (`computeRmPerformanceByRegion`).
- Region-filter gap: this tab's region filter does **not** run through
  `effectiveRegion()`'s Loan-source inference (`LOGIC_AUDIT.md` Part 1
  §4c, flagged Part 4/6).
- **Canonical result cache** (Repeat Offenders Architecture Redesign,
  `docs/_planning/REPEAT_OFFENDERS_ARCHITECTURE_REVIEW.md`, `a74a65f`/
  `9dea24a`/`8fa3895`, 2026-09-12): real bug fixed — the PDF export used
  to independently re-run `computeRmPerformance`/`computeRmPerformanceByRegion`
  a second, synchronous time at click time, while the live tab's own
  calculation runs asynchronously via `JS-017`'s Worker (up to ~12–15s at
  real data volume). A filter/range change during that window could make
  the PDF compute against different inputs than what was still on
  screen. Fix: `_renderRepeatOffendersResult` (`JS-022`) now populates
  `_repeatOffendersLastResult = { runId, computedAtWall, computedFrom:
  {filters, dateKeys, range, now, hierarchyMissing}, rm, region, a1tm,
  rh, byRegion, stageCounts }` exactly once per completed run;
  `downloadRepeatOffendersPdf` (`JS-013`) reads **only** this cache —
  every table AND every header line (filter summary, date range) traces
  back to one cached object, never a live global read at export time.
  `runId` (compared against the live `_repeatOffendersRunId` counter)
  lets the export tell "this cache is current" from "a newer run is in
  flight" via one integer comparison, no separate in-flight flag needed.

## Exceptions & error handling

`EXC` (on `JS-013`): `RM_Hierarchy` fetch in flight at PDF-gen time →
refuse + "Still loading RM_Hierarchy — try again in a moment" status
message, user retries once loaded. No completed calculation yet (fresh
load) → "Nothing calculated yet…" refuse. A newer run in flight when
Download PDF is clicked (cache present but stale) → "Still
recalculating…" refuse — the canonical-cache guard above. Worker failure
leaves the last good table on screen (and the last good cache, so
Download PDF still exports the last successful result).

## Architecture relationship

`DASH-001`. Consumes `DATA-002` (SLA-flag pipeline history) and
`DATA-004` (Movement snapshot pipeline).

## Related documentation

`HANDOVER.md` §9 (the whole Repeat Offenders subsystem + the Time-range
gotcha); `OPS_CHECKLIST.md` (worst-performer methodology drift);
`LOGIC_AUDIT.md` Part 1 §4b/§4c, Part 3 §3.6.

## Relationships

- **Depends On:** `JS-003` (render gate), `JS-008`, `JS-013`, `JS-014`
  (`mainRegionFor`), `JS-017`, `JS-021` (`movementSnapshots`), `JS-022`,
  `SHEET-002` (`Movement_Log`),
  `SHEET-006` (`RM_Hierarchy`), `EXT-004` (jsPDF), `DATA-004`
- **Used By:** `DASH-001`
- **Related:** `GS-003` (the `.gs` console mirror of the same scoring),
  `TAB-007` (shared `movementSnapshots` source)

## Source of truth

`dashboard.html` `#tab-repeatoffenders`; `js/tab-repeat-offenders.js`,
`js/rm-performance-worker.js`, `js/core-rm-performance.js`,
`js/repeat-offenders-pdf.js` at `HEAD`.

## Validation

- **Method:** read of the four owning modules + `#tab-repeatoffenders`
  markup at `c82ec67`; cross-check `LOGIC_AUDIT.md` Part 1 §4b/§4c + Part
  3 §3.6; the RM-exclusion and per-region-worst-5 behaviour was
  hand-verified this session against live data (the alias / leadership /
  PDF-race fixes `fef04b0`, `7ef26db`, `812a3cb`, `8d9acbc`, `ddc0097`).
  Revalidated 2026-09-17 against the Repeat Offenders Architecture
  Redesign (`a74a65f`/`9dea24a`/`8fa3895`) — read the current
  `_repeatOffendersLastResult` cache mechanism directly in
  `js/tab-repeat-offenders.js` and `js/repeat-offenders-pdf.js`; `JS-013`
  and `JS-022`'s own records were already revalidated at `9e55e36`
  (2026-09-15) but this umbrella record and `EXT-004` had not been
  cascaded — closing that gap now (`check-catalog.py` check D).
- **Evidence:** `LOGIC_AUDIT.md` Part 3 §3.6; the session's fix commits;
  `tests/frontend-harness.html` (RM-performance compute path);
  `docs/_planning/REPEAT_OFFENDERS_ARCHITECTURE_REVIEW.md` (the redesign
  rationale, Parts 1–5).
- **Status:** Validated 2026-09-17.

## Version / change reference

Verified at `a74a65f`; record created by DOC-026, revalidated 2026-09-17
for the Repeat Offenders Architecture Redesign (canonical result cache
closing the PDF/live-tab compute race). The scoring engine grew
materially this session (`js/core-rm-performance.js` 485L → 869L) — new
record reflects the post-session state.

**2026-10-19** (user request, SLA rule changes - see `GS-012` 2026-10-19): Repeat Offenders: the score tooltips name "No follow up in last 4 hours"; Not Updated eligibility is `pastGrace` only (`JS-008`). History is keyed by rule key, so old days still count under the same rule.

**2026-12-11** (`Daily_RM_Issues` census retired, cleanup plan Q1; `../changes/2026-12-11-census-retirement.md`): `SHEET-003` (`Daily_RM_Issues`) removed from Depends On (archived and deleted; this tab has not read it since 2026-09-04); `## Lifecycle / retention` now names `Movement_Log`.

## Revalidation trigger

Any commit touching `js/tab-repeat-offenders.js`,
`js/rm-performance-worker.js`, `js/core-rm-performance.js`, or
`js/repeat-offenders-pdf.js`; any `RM_PERF_*` constant changes value
(also requires the `RM_PERF_*_GS_` twin to change); `RM_PERF_NON_RM_ROLES`
membership changes; `#tab-repeatoffenders` button set changes; the
`_repeatOffendersLastResult` cache shape changes.

## Handover relationship

`HANDOVER.md` §9 covers this subsystem in depth, including the Time-range
gotcha. Current as of 2026-09-09 (it predates this session's engine
growth by one day — a methodology change here should refresh §9). A
scoring-constant change must update both `HANDOVER.md` §6 (duplication
pairs) and §9.

## Lifecycle / retention

N/A — code. Its history source is `Movement_Log` (`SHEET-002`, 7 days); `SHEET-003` (`Daily_RM_Issues`) was retired 2026-12-11.

## Next action

none — Closed + Monitored.

## Closure evidence

Record committed for DOC-026; `docs/INDEX.md` `TAB-004` → `Closed +
Monitored`, `Last Verified` 2026-09-10; `BTN-010`/`BTN-011` rows added;
validation evidence as above. No `docs/changes/` record (DOC-026).
Revalidated 2026-09-17: `Last Verified` bumped to `a74a65f`; `BTN-010`/
`BTN-011` rows and Important logic / Exceptions sections updated for the
canonical result cache; `docs/INDEX.md` row bumped to match.
