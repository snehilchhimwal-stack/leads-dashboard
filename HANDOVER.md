# Handover — Leads Dashboard

This document is for whoever takes this project over. It explains what the
system is, how the code is organized, exactly which permissions/credentials
are needed and how to get them, and how to run the test suite. It does not
duplicate what the code comments already say in detail — where a file's own
header comment covers something thoroughly, this doc points at it instead of
repeating it.

**For a per-component lookup** ("what does this exact file / function / tab
/ Sheet do, what depends on it") see **`docs/INDEX.md`** — the living
component catalog (`DOCUMENTATION_PROJECT_PLAN.md`). This file is the
narrative; `docs/` is the reference; `LOGIC_AUDIT.md` is the frozen
2026-09-07 audit. As of 2026-09-10 the catalog is **built** — every JS
module, `.gs` module, tab, button, Sheet tab, integration, and key data
flow has a record (`docs/INDEX.md` master table); `docs/INDEX.md` →
"Maintaining this catalog" has the guides for keeping it current, and
`docs/_planning/OPEN_ITEMS.md` tracks what the build could not resolve
(including this file's own §9.7 staleness).

Written 2026-08-31, updated 2026-10-19 (§4.3.4, pinned user-confirmed changes and the PENDING IN HR LIVE report section; §4.3.9, SLA rule changes: Not Updated, "No follow up in last 4 hours", 3 calls a day), 2026-10-16 (§4.3.4, removing confirmed leavers with `removeRmHierarchyLeaversNow`; §4.3.7, email lifecycle defect fixes and the live deploy of the 2026-10-13 audit fixes), 2026-10-15 (§4.3.6, the 2026-10-13 Apps Script audit fixes; §4.3.5 stale count tile and follow-up tracker rule) and 2026-10-09 (§4.3.5, the Email Operations System - the per-email ledger, held alerts, the 16:30 cycle report and the bounce/reply sweep).
This file went a full week
(2026-09-02 → 2026-09-09) without a single update despite real
architectural changes landing in that window — the RM Performance
redesign's alias/leadership-exclusion fixes, the region-wise worst-5-RM
breakdown, the OpsChecklistRunner/LeadFollowupsStaleness subsystems, and
the CI-001–CI-005 documentation-coverage check itself — even though the
very next sentence already said not to let that happen. That gap is
exactly what prompted "CONSOLIDATED" (To-Do Dashboard, 2026-09-09): **this
file's own architecture-relevant sections (§1–§3) are the living,
continuously-updated architecture description for this project, until
`docs/RELATIONSHIP_MAP.md` + the component records
(`DOCUMENTATION_PROJECT_PLAN.md` Phase 2/3) exist to take that job over** —
not a full narrative backfill of the missed week (a separate, larger
undertaking, deliberately not attempted in this same pass; see
`CLAUDE.md`'s Testing section and `.github/workflows/test.yml` for the new
CI check that now WARNS when this file goes stale for too long, precisely
because stating the rule alone already proved insufficient once).
If something below goes stale, fix this file in the same commit that
changes the thing it describes.

---

## 1. What this is

A lead-operations dashboard for Homesfy's first-sale (developer/builder)
real-estate leads, built on top of one Google Sheet. It has two independent
halves that never talk to each other directly — they only share the same
Google Sheet as a data layer:

1. **The dashboard** (`dashboard.html` + `js/*.js`) — a static, client-only
   web page (no server, no build step) hosted on GitHub Pages. A signed-in
   user's browser reads the Sheet directly via the Google Sheets API, renders
   every tab, and can write back to the Sheet (snapshots, follow-up queue,
   SLA history) and send region-summary emails via Gmail — all from that
   browser tab, all requiring a human present.

2. **The Apps Script backend** (`Core.gs`, `SlaEngine.gs`,
   `FollowupEngine.gs`, `EmailInfra.gs`, `MovementTracker.gs`,
   `OvernightEmailer.gs`, `AllIssuesEmailer.gs`, `RmHierarchy.gs`,
   `RmHierarchy.private.gs`, `UnmatchedCommentLogger.gs`, `DailyRmIssueLog.gs`,
   `OpsChecklistRunner.gs`, `LeadFollowupsStaleness.gs` — 13 production `.gs`
   files; see the §2 table and §9) — a script bound to
   the same Google Sheet, running on Google's own servers on a fixed
   schedule. It exists specifically for the things a static page can't do
   unattended: snapshotting the sheet 4×/day (00:00/06:00/12:00/18:00 IST)
   and sending automatic emails at fixed clock times, whether or not anyone
   has the dashboard open.

Because these are genuinely separate runtimes (browser JS vs. Apps Script),
several pieces of business logic are **intentionally duplicated** — e.g. the
comment-classification keyword rules exist once in `js/core-outcome-engine.js`
(`OUTCOME_RULES`) and once in `FollowupEngine.gs`
(`OUTCOME_RULES_GS_`), because Apps Script cannot `import` a browser file.
Any change to shared logic (SLA rules, comment classification, stage
ordering) must be made **in both places** or the dashboard and the automatic
emails will silently disagree. See §6 for the current list of duplicated
pairs.

---

## 2. Repository layout

Deployed at `github.com/snehilchhimwal-stack/leads-dashboard` (GitHub Pages).
**Pages source (confirmed 2026-09-10, `t-tf-5ad22d8e4c2e`):** "Deploy from
a branch" — branch **`master`**, folder **`/` (root)**. Evidence: the
auto-generated `pages-build-deployment` workflow (`dynamic/pages/…`, the
branch-deploy signature) runs green on `master`;
`https://snehilchhimwal-stack.github.io/leads-dashboard/dashboard.html`,
`/js/core-foundation.js` and `/HANDOVER.md` all return 200. There is **no
`index.html`** — the entry URL is `…/leads-dashboard/dashboard.html`.

| File | Role |
|---|---|
| `dashboard.html` | The page shell: `<style>` block (dark theme), all markup/tab containers, the sign-in gate UI, and `<script src>` tags loading the `js/*.js` files below **in order** (order matters — see §3). |
| `js/core-*.js` (9 load first; 10 exist) | Loaded first, in this order: `core-foundation.js` (CONFIG, ISSUE_PRIORITY, IST date helpers) → `core-sheets-fetch.js` (HEADER_ALIASES, the `leads`/`issueLeads`/`filterState` module state, Sheets API v4 read + gviz parsing) → `core-auth.js` (the sign-in gate, `GATE_SCOPE`) → `core-lead-model.js` (stage classifiers + `enrichLead`, the single source of truth for a lead's derived state — SLA flags, stage, funnel position) → `core-collation.js` (multi-RM-copy dedup/collation display) → `core-outcome-engine.js` (comment classification, `OUTCOME_RULES`/`inferOutcome`) → `core-fetch-and-render.js` (`fetchAndRender` itself) → `core-ui.js` (generic UI chrome: `esc`, loading overlay, alert cards) → `core-filters.js` (`applyFiltersAndRender`, the filter-bar UI). Formerly one `js/core.js` file (3,120 lines) — split in the 2026-09 modularity refactor (pure code motion, no logic changed; see git history). Everything else still depends on this whole group exactly as it depended on the single file before — order AMONG the 9 mostly doesn't matter (see `core-foundation.js`'s own header comment for why), but all 9 must load before every other `js/*.js` file below. A 10th `core-*.js` file, `core-rm-performance.js`, loads *later* — interleaved among the tab files at position 16 of 24 — which is harmless because nothing at parse time calls into it. |
| `js/tab-audit.js` | Audit tab — "when was a lead last touched." |
| `js/tab-tracking.js` | Tracking tab — issue-count-over-time chart, cohort comparison. |
| `js/tab-oppmonitor.js` | Opp Monitor tab (added 2026-09-18) — Google Non-UTM/Search Same-day/48h Opp% workflow: a 12-step checklist + Period/Month results tables reading two externally-populated Sheet tabs (`Opp_Monitor_Period`/`Month`, no writer in this codebase). As of 2026-09-21 also computes the same metrics LIVE from `leads`' new `opp_at` column for any slot without an official row yet (tagged "Live", never overriding a real one) — see `TAB-009`/`JS-025`. The one tab hiding the shared filter bar. |
| `js/tab-rmtimeline.js` | RM Timeline tab — per-RM daily calendar and day timeline. |
| `js/tab-movement.js` | Movement tab — reads the `Movement_Log` sheet tab that `MovementTracker.gs` populates; stalled leads, overnight cohort, RM stall leaderboard, time-to-Opportunity. |
| `js/tab-repeat-offenders.js` | Repeat Offenders tab (own top-level tab, added 2026-09-01) — reads `Movement_Log` since 2026-09-04 (it read the `Daily_RM_Issues` tab before that; the tab was retired 2026-12-11); RM/A1-TM/RH/Region leaderboards ranked by the empirical-Bayes composite RM-performance score (`computeRmPerformance`, `js/core-rm-performance.js`), which **replaced** the old "Avg Flagged" ratio in the §9.7 redesign. See §9 for the whole subsystem, including a real Time-range filtering gotcha worth reading before touching this file. |
| `js/tab-morning.js` | Morning Brief tab — 10 summary cards, all backed by data other tabs already compute (no new logic). **Since 2026-10-03:** the tab button is removed from `#tabBar` (`dashboard.html`) at the user's request ("not really useful") — the panel, render function, and checkpoint re-calls are all untouched and still run harmlessly into a DOM node nobody can navigate to; see `TAB-001`. |
| `js/reports-build.js` / `js/reports-gmail.js` / `js/reports-ui.js` | Formerly one `js/reports.js` file (2,246 lines) — split in the 2026-09 modularity refactor (pure code motion; see git history). `reports-build.js` builds report content (region grouping, email templates); `reports-gmail.js` is the real one-click Gmail-API send flow (separate OAuth grant — see §4); `reports-ui.js` is the mailto flow + all render/copy/download UI, and loads LAST of the three (see its own header comment for why). |
| `js/sheets-writeback.js` | Every write path back to the Sheet: on-demand Movement_Log snapshot, `Lead_Followups`, `SLA_History`, `Daily_Cohort_History`, and (added 2026-10-03, dead-code-audit follow-up Part 3) `Feature_Usage` — per-tab client-side usage tracking (`recordComponentUsage`), read by `OpsChecklistRunner.gs`'s weekly stale-component check (Part 4, below). |
| `js/overview-distribution-people-ops.js` | The main Overview: `renderAll()` orchestrator, tab switching, KPI/trend/RM-score tables, Operations issue lists (the 5 SLA checks), CSV export. |
| `js/main.js` | Loaded last. Just the couple of top-level bootstrap calls that must run after every other file has defined its functions. |
| `Core.gs` | Apps Script shared foundation — row parsing/stage classification, ported from `js/core.js`. Every other `.gs` file depends on it. |
| `SlaEngine.gs` | The 5 SLA rules, ported from `enrichLead` in `js/core.js`. |
| `FollowupEngine.gs` | Comment classification + Suggested Follow-up text, ported from `js/core.js`'s `OUTCOME_RULES`/`inferOutcome`. |
| `EmailInfra.gs` | Shared email plumbing: retry wrappers, the leads-tab reader, region-name mapping, ops alerting, the HTML email template. |
| `MovementTracker.gs` | The 4x/day (00:00/06:00/12:00/18:00 IST) snapshot trigger — writes `Movement_Log` and `SLA_History` rows. |
| `OvernightEmailer.gs` | **Since 2026-09-24 (two-checkpoint email lifecycle redesign — full design: `docs/_planning/EMAIL_LIFECYCLE_TWO_CHECKPOINT_REDESIGN.md`):** the 10:00 IST and 13:00 IST sends are each now a COMBINED email — Section 1 is the original overnight-leads / still-unresolved content (unchanged logic), Section 2 is a follow-up on yesterday's 17:00 `AllIssues_Log` report (`AllIssuesEmailer.gs`): "Checkpoint 1" at 10:00, "Checkpoint 2" (incremental vs Checkpoint 1) at 13:00, both riding the SAME Gmail thread as Section 1 rather than a separate reply chain. `sendOneOvernightEmail_` (the pre-redesign standalone send) was retired on 2026-12-11 (cleanup plan Phase 5, Q3) — `sendCombinedMorningEmail_`/`sendCombinedFollowupEmail_` are the only entry points. **Since 2026-09-26 ("no email for resolved status"):** Section 2 lists ONLY leads still unresolved (a lead that resolved is never listed, even the moment it resolves), and a bucket with nothing unresolved in either section gets no email at all — its `checkpoint1_json`/`checkpoint2_json` is still recorded so the row is not re-checked, but `Overnight_Log` gets no row at 10:00 and `followup_sent_at` stays blank at 13:00 (it records a send). The one rule lives in `allIssuesCheckpointIsActiveGs_` (`SlaEngine.gs`). |
| `AllIssuesEmailer.gs` | 17:00 IST daily email covering all 5 Operations SLA checks for Google Non-UTM/Search leads assigned in the last 3 calendar days. **Since 2026-09-24:** also persists a JSON snapshot of what it sent (`issue_snapshot_json`, `AllIssues_Log`) — the state `OvernightEmailer.gs`'s two checkpoints above compare against. |
| `RmHierarchy.gs` | Resolves each RM's manager chain (A1/TM/RH/CH) from the HR export, so issue emails route to the right specific managers. |
| `RmHierarchy.private.gs` | **Not in git** (see §4.3) — the raw `[name, email]` table `RmHierarchy.gs` looks employees up in. |
| `RmHierarchySync.gs` | **Added 2026-10-08.** Nightly (~23:15 IST) sync of `RM_Hierarchy` / `Manager_Directory` from the company HR roster sheet — applies the unambiguous changes (once switched on), emails a report of the rest. Report-only until `enableRmHierarchySyncApplyNow()`. See §4.3.4 (`GS-014`). |
| `EmailLedger.gs` | **Added 2026-10-09.** The per-email evidence trail (Email Ops EO-1a): `Email_Ledger` (one row per bucket email, PLANNED -> ACCEPTED/FAILED/UNCONFIRMED/BLOCKED, with the Gmail message + thread ids) and `Email_Ledger_Exclusions` (every lead/region left out, with the reason). Wired into the 17:00 job; fail-open. See §4.3.5 (`GS-015`). |
| `CycleReport.gs` | **Added 2026-10-09.** The daily 16:30 report (Email Ops EO-8): one email to Snehil covering the whole cycle since the previous day's 17:00 - emails by final status, what was left out, incidents, what needs attention, readiness for 17:00. Built only from the evidence tabs. See §4.3.5 (`GS-016`). |
| `EmailSweep.gs` | **Added 2026-10-09; four checks a day since 2026-10-10.** The bounce/reply sweep (Email Ops EO-5): the full sweep near 15:30 plus bounce-only checks near 10:30, 13:30 and 17:30; checks the last 3 days' accepted emails for delivery-failure messages (and, in the full sweep, replies in their threads), fills the ledger's `bounce_status` / `reply_status` / `swept_at`, alerts on a new bounce and hands every bounce to `EmailReroute.gs`. See §4.3.5 (`GS-017`). |
| `EmailReroute.gs` | **Added 2026-10-10.** Bounce escalation (Email Ops EO-13, decision D9): a bounced email - and that bucket's follow-ups - goes to the person next in the hierarchy (the ops address when nobody is above). The `Email_Reroutes` tab, the redirect inside `sendGuardedEmailGs_` / `sendThreadedGmailReply_`, the re-send of the bounced email. See §4.3.5 (`GS-022`, `SHEET-025`). |
| `OpsAudit.gs` | **Added 2026-10-09.** The three silent audit passes (Email Ops EO-3 / EO-4), about 11:15 (the 10:00 emails), 14:00 (the 13:00 replies) and 18:00 (the 17:00 emails): compare the ledger with the older working logs (`Overnight_Log`, `AllIssues_Log`) the NEXT job relies on; silent when they agree, ONE ops alert when they do not. See §4.3.5 (`GS-018`). |
| `DailyChecklist.gs` | **Added 2026-10-09.** The daily checklist A-K (Email Ops EO-6): eleven stages evaluated from evidence with a GREEN / AMBER / RED / GREY flag each, shown in the 16:30 report and stored in `Daily_Checklist`. No trigger of its own. See §4.3.5 (`GS-019`). |
| `FollowupTracker.gs` | **Added 2026-10-09.** The follow-up tracker (Email Ops EO-7): for each 17:00 bucket of the report's cycle, where Checkpoint 1 (the 10:00 email) and Checkpoint 2 (the 13:00 reply) stand - COMPLETED / NOT_NEEDED / BLOCKED / OVERDUE / DUE / FUTURE - and whether the 17:00 email bounced (STOP) or got a reply; shown in the 16:30 report and stored in `Followup_Tracker`. No trigger of its own. See §4.3.5 (`GS-020`). |
| `SalesAppQueue.gs`, `SalesAppHistory.gs`, `SalesAppActivities.gs`, `SalesAppKpi.gs`, `sales-app/` | **Added 2026-12-29.** The RM / TL to-do app: its hourly list, whose client history may be shown to whom (`GS-026`), planned and proposed activities (`GS-027`), KPI history, and the separate web-app project. See §5 (`GS-024`, `GS-025`). |
| `StaleLeads.gs` | **Added 2026-10-10.** Stale leads (decision D8): a lead with no update at all for more than 24 hours, whenever it was created, is shown in a separate block at the bottom of every automatic email. Judged from the `Movement_Log` content-hash history. No trigger of its own. See §4.3.5 (`GS-021`). |
| `UnmatchedCommentLogger.gs` | Logs every RM comment the classification keywords fail to match, into `Unmatched_Comments_Log`, for periodic human review. Since 2026-09-29 also age-prunes (30 days, regardless of review status) alongside the pre-existing manual `clearReviewedUnmatchedCommentsNow()`. |
| `InteractionHistoryLogger.gs` | Logs every open lead's genuinely NEW owner-logged comment (any outcome) into `Comment_History` — a forward-capture interaction-history dataset, no dashboard reader. Since 2026-09-29 age-prunes at 30 days (was unbounded-by-design before that). |
| `DailyRmIssueLog.gs` | Nightly (22:50 IST) full-company SLA-issue census — feeds `js/tab-repeat-offenders.js`. Added 2026-09-01. See §9 — this one has real operational quirks (unbounded nightly row growth, a real incident where a run took ~8min and wrote nothing) worth knowing before you're debugging it live. |
| `OpsChecklistRunner.gs` | Weekly (Monday ~9am IST) automated summary email — 5 of `OPS_CHECKLIST.md`'s periodic checks reduced to a pass/fail an unattended script can judge: RM-hierarchy gaps, `Manager_Directory` email gaps, `Movement_Log` freshness, the workbook's shared 10M-cell budget (added 2026-09-28), and (added 2026-10-03, dead-code-audit follow-up Part 4) a 30-day stale-dashboard-tab check against `Feature_Usage` (written by `js/sheets-writeback.js`'s Part 3 client-side usage tracking) — a tab the browser side has never recorded a visit to is reported separately as "too early to tell" until `Feature_Usage` itself has existed for 30+ days, then promoted into the same flagged bucket (see `GS-009`'s own doc record / `checkStaleComponents_`'s header comment for why). Sends EVERY week, issues or not, on purpose (see §8). Added 2026-09-09. |
| `LeadFollowupsStaleness.gs` | One-time conditional-formatting setup — highlights any `Lead_Followups` row amber/red once its `updated_at` (column G) is 12h/24h old, so a person directly opening the sheet (the actual surface of the lead 2229674 incident) can't miss a stale row. See `LEAD_FOLLOWUPS_STALENESS.md`. No trigger — applies immediately when run. Added 2026-09-09. |
| `Tests_*.gs` | The Apps Script mock test suite — see §7. |
| ~~`working files on 28th for automatic email/`~~ | **Moved out of the repo folder on 2026-11-05** (audit 2026-11-04 Stage 6) to the sibling folder `Leads Dashboard - old copies (not for Apps Script)\`: an untracked, non-authoritative snapshot of five `.gs` files from mid-development whose functions would silently override the live ones if ever pasted into the Apps Script project. The root-level `.gs` files are always the source of truth. |
| `design/live-ops-redesign.html` | A standalone visual mockup from an earlier exploration pass — not wired to real data, not part of the live app. |

**Load order matters** for the `<script src>` tags in `dashboard.html`.
The real order (24 `<script src>` tags as of 2026-09-21, one more than the
23 this section stated from 2026-09-18 through 2026-09-20 — a new tab file
was added `TAB-XXX`-side but this list was never updated for it, exactly
the kind of drift `test/check-catalog.py` check O only partially catches,
since it samples rather than fully diffing) is: the **9 `core-*.js`
files** in the order listed above → `tab-audit.js` → `tab-tracking.js` →
`tab-oppmonitor.js` → `tab-rmtimeline.js` → `tab-movement.js` →
`tab-repeat-offenders.js` →
`core-rm-performance.js` → `repeat-offenders-pdf.js` → `tab-morning.js` →
`reports-build.js` → `reports-gmail.js` → `reports-ui.js` →
`sheets-writeback.js` → `overview-distribution-people-ops.js` → `main.js`.
(A 25th file, `js/rm-performance-worker.js`, is not a `<script>` tag —
`tab-repeat-offenders.js` loads it with `new Worker()`.) Read
`dashboard.html`'s own tag list as the authority. These are classic
`<script>` tags (no modules, no bundler) sharing one global scope — a
function or `let`/`const` defined in one file is a bare global every later
file can call directly. If you add a new `js/*.js` file, add its
`<script src>` tag in the right position (after whatever it depends on,
before `main.js`) **and update this list in the same commit** — it's a
prose description with nothing mechanically checking it stays accurate
beyond `check-catalog.py`'s check O sample.

The `.gs` files work the same way inside one Apps Script project: **every
file in an Apps Script project shares one global namespace**, regardless of
filename. The split into `Core.gs`/`SlaEngine.gs`/etc. is purely
organizational (see each file's own header comment) — it has zero effect on
how the code runs. There is no `appsscript.json` checked into this repo; the
authoritative manifest lives inside the Sheet's own bound Apps Script
project (see §4.3).

---

## 3. How the dashboard works (browser side)

1. **Sign-in gate** (`js/core-auth.js`, `#authGate` in `dashboard.html`) — the
   page shows nothing until the user authorizes. Requests `GATE_SCOPE`
   (`.../auth/spreadsheets` + `.../auth/userinfo.email`) via Google
   Identity Services' token client. Nothing loads without this.
2. User pastes/confirms the **Sheet ID or URL** (`#sheetIdInput` — defaults
   to the production sheet, see §4.1) and clicks fetch. `fetchAndRender()`
   pulls the leads tab (a single fixed name, `TAB_NAME_OVERRIDE` in
   `Core.gs` on the Apps Script side / the `#tabNameInput` field in
   `js/core-fetch-and-render.js` on the browser side — currently `leads`;
   earlier versions of this project auto-detected a rotating monthly tab
   name, but the sheet no longer rotates), parses every row through
   `HEADER_ALIASES` (`js/core-sheets-fetch.js`) → `enrichLead()`
   (`js/core-lead-model.js`, called from `applyFiltersAndRender` in
   `js/core-filters.js`), and calls `renderAll()`.
3. `renderAll()` (in `overview-distribution-people-ops.js`) renders **every**
   tab in one pass — tab switching afterward is a pure `display:none` toggle
   on pre-rendered DOM, not a re-render.
4. **Region email reports** (`js/reports-build.js`/`js/reports-gmail.js`/`js/reports-ui.js`) — generates the same report
   content per region as `OvernightEmailer.gs`/`AllIssuesEmailer.gs` build
   automatically, but on demand from the browser. Sending requires a
   **second, separate** OAuth grant (`GMAIL_SCOPE`, `gmail.send` — see
   §4.2) — deliberately kept separate from the read/write Sheets grant so a
   user can browse the dashboard without ever being asked for send
   permission.
5. **Write-back paths** (`js/sheets-writeback.js`) — an on-demand
   Movement_Log snapshot button/auto-checkbox, plus the machinery that
   pushes unresolved issue leads into `Lead_Followups` and appends
   `SLA_History`/`Daily_Cohort_History` rows. All reuse the Sheets-write
   token from step 1 (no separate grant needed).

---

## 4. Permissions & credentials — what's needed, and how to get it

This is the section a new maintainer needs first. There are **four separate
things** that gate this system, and they are not all controlled by the same
person.

### 4.1 Google Sheet access

The data lives in one Google Sheet
(`1QmYB1VqLMisiQXoed6-vSQqgA9nroGIMHsBInZafKGU` — the default baked into
`#sheetIdInput` in `dashboard.html`). Whoever takes this over needs **Editor**
access to that Sheet, from whoever currently owns/shares it — that's the same
access needed to:
- Open **Extensions → Apps Script** on it (where the `.gs` backend actually
  runs — see §4.3), and
- Have the dashboard's write-back paths succeed (a Viewer-only Google account
  can sign in and read the dashboard fine, but every write — snapshot,
  follow-up push, SLA history — will fail with a permissions error).

Regional heads/team leads who only need to *read* the dashboard and generate
(not send) reports can work with Viewer access to the Sheet; anyone expected
to use the write-back buttons or maintain the Apps Script needs Editor.

### 4.2 Google Cloud OAuth Client ID

Both browser-side consent flows — the sign-in gate (§3 step 1) and the Gmail
send grant (§3 step 4) — share **one** OAuth 2.0 Client ID from one Google
Cloud project:

```
888792607049-4u0ok266girae40pt4o1m74uhn08rg19.apps.googleusercontent.com
```

(`DEFAULT_CLIENT_ID` in `js/reports-gmail.js`, line ~42 — also the value the
sign-in gate falls back to via `getGmailClientId()`.) They're deliberately
one Client ID requesting two different scopes on two separate
`initTokenClient()` calls, not two separate apps.

**To get access to this**, you need to be added as a member/editor on the
underlying Google Cloud project in the [Google Cloud
Console](https://console.cloud.google.com/) — ask whoever set this project up
(check the Cloud project's IAM page for current owners) to add your Google
account. From there:
- **APIs & Services → Credentials** — this is where the Client ID above
  lives, and where you'd rotate/regenerate it if it were ever compromised.
- **APIs & Services → OAuth consent screen** — controls which Google
  accounts can even see a consent prompt (internal vs. external/testing
  mode, and the explicit test-user list if it's still in "Testing" publish
  status — an account not on that list will be refused before ever seeing a
  consent screen).
- **Authorized JavaScript origins** on the Client ID's own settings — must
  list the exact origin the dashboard is served from (the GitHub Pages URL).
  If the dashboard is ever moved to a new domain/URL, this must be updated
  or every sign-in will fail.
- **Enabled APIs** — Google Sheets API and Gmail API must both be enabled on
  this Cloud project for the two scopes above to work.

If you ever need a **different** Client ID (e.g. spinning up a project under
new ownership), the only two places to change it are `DEFAULT_CLIENT_ID` in
`js/reports-gmail.js` and telling users to clear/replace their locally-saved one —
each browser also lets a user override it manually via the "one-time setup"
input fields (`#gateClientIdInput`, `#gmailClientIdInput`), stored in that
browser's own `localStorage` under the key `gsl_gmail_client_id`. Changing
the constant does not retroactively update anyone's already-saved override.

### 4.3 Apps Script project (the automated backend)

There is **no CI, no `clasp`, no automated deploy** for the `.gs` files.
The authoritative running copy lives inside the Sheet itself:
**Extensions → Apps Script** (requires Editor access to the Sheet, §4.1).
Deploying a change today is manual: edit the file in this repo, then copy
its full contents over the matching file in the Apps Script editor, save,
and (if you touched anything with a time trigger) re-run that file's
`setupXxx()` function once.

**One file is never in this git repo, on purpose:**
`RmHierarchy.private.gs` (see `.gitignore` and the file's own header) — it
holds a real internal employee-name → email lookup table sourced from an HR
export. It must exist in the Apps Script project alongside every other file
(RM hierarchy routing silently falls back to a generic per-region address
without it — nothing crashes, it just degrades). **Get this file directly
from the outgoing maintainer, out of band from git** (e.g. a direct file
transfer), never by pushing it to GitHub.

**First-run authorization**: the first time any Apps Script function that
touches Gmail/Sheets/Triggers is run from the Apps Script editor (including
the one-time `setupXxx()` calls below), Google will show its own
"this app wants to..." authorization dialog to whichever Google account is
running it. That account must accept it, and must be the account with Editor
access to the Sheet — there's no separate credential to request here, it
rides on the Sheet-editor account's own Google login.

**One-time setup functions** — each installs its own time-based trigger(s),
safe to re-run (each clears its own prior trigger before reinstalling, so
re-running after an edit never leaves a duplicate):

| Run this function... | ...from this file | Installs |
|---|---|---|
| `setupMovementTracking()` | `MovementTracker.gs` | 4 daily triggers at 00:00, 06:00, 12:00, 18:00 IST (`SNAPSHOT_HOURS_`) → `snapshotPeriodic` → snapshot + SLA_History row (core capture first, optional phases inside an 840 s budget, run record watched by `emailJobWatchdog` - §4.3.4 P16). Also removes any stale legacy `snapshotEvening` trigger. |
| `setupOvernightEmailer()` | `OvernightEmailer.gs` | Daily triggers at 10:00 IST (`sendOvernightMorningEmails`) and 13:00 IST (`sendOvernightFollowupEmails`, same Gmail thread). **Since 2026-09-24:** each of these is now a combined send — Section 1 (unchanged) + Section 2 (a Checkpoint on yesterday's 17:00 `AllIssuesEmailer.gs` report — see §2's own row for the full picture). Also calls `setupRmHierarchy()` — one run of this sets up `RM_Hierarchy`/`Manager_Directory` sheet tabs too. |
| `setupAllIssuesEmailTrigger()` | `AllIssuesEmailer.gs` | One daily trigger at 17:00 IST (`ALL_ISSUES_RUN_HOUR_`) → `sendAllIssuesEmails`. |
| `setupEmailJobWatchdogTrigger()` | `EmailInfra.gs` | **Added 2026-10-05 (email audit P9).** ONE hourly trigger → `emailJobWatchdog`, which alerts `OPS_ALERT_EMAIL_` when a 10:00 / 13:00 / 17:00 email job did not run, did not finish, or failed (§4.3.4, P9). Run it once after pasting `EmailInfra.gs`. Every 30 minutes since 2026-12-23. **Since 2026-12-29** its last step also rebuilds the RM / TL app's list (`buildSalesAppQueueScheduled`, `SalesAppQueue.gs`), isolated from the emails. |
| `setupOpsAuditTriggers()` | `OpsAudit.gs` | **Added 2026-10-09 (Email Ops EO-3 / EO-4).** THREE daily triggers near 11:15, 14:00 and 18:00 IST → `auditMorningEmails`, `auditFollowupEmails`, `auditAllIssuesEmails` (run records watched by the hourly watchdog; no job lock). Run once after pasting `OpsAudit.gs`. |
| ~~`setupDailyRmIssueLog()`~~ | `DailyRmIssueLog.gs` | **Retired 2026-12-11** (cleanup plan Q1): the 22:50 `captureDailyRmIssues` census is gone and the function was removed. `backupDailyRmIssuesTabNow()` (run once by hand first) copies the whole tab into a new spreadsheet in the Drive archive folder; then `retireDailyRmIssuesTabNow()` (refuses without that backup) removes the trigger, archives the whole `Daily_RM_Issues` tab to Drive (`Leads Dashboard Archive/Daily_RM_Issues`) and deletes the tab. A leftover trigger firing `captureDailyRmIssues` only deletes itself. Do not re-create it. |
| `setupWeeklyOpsChecklistTrigger()` | `OpsChecklistRunner.gs` | One weekly trigger, Monday ~9:00 IST → `runWeeklyOpsChecklistNow`, emailing `OPS_ALERT_EMAIL_` a summary of `OPS_CHECKLIST.md`'s 5 automatable checks (added 2026-10-03: a 30-day stale-dashboard-tab check against `Feature_Usage`). Sends every week regardless of outcome — see §8. |
| `setupRmHierarchy()` | `RmHierarchy.gs` | **No trigger** — creates the `RM_Hierarchy` / `Manager_Directory` sheet tabs and seeds them from `RM_HIERARCHY_RAW_` / `RmHierarchy.private.gs`. Called as a side-effect of `setupOvernightEmailer()`, but also separately runnable to (re)build just those two tabs (`GS-011`). **Since 2026-10-01:** `rebuildRmHierarchy()` (the function this calls under the hood when re-run) now automatically runs `auditUnresolvedRms_`/`auditManagerDirectoryEmailGaps_` at the end of every rebuild and logs the result — see §4.3.2. |
| `setupRmHierarchySync()` | `RmHierarchySync.gs` | **Added 2026-10-08.** One daily trigger near 23:15 IST → `syncRmHierarchyNightly` (shares the email jobs' lock, run record and the hourly watchdog). Report-only until `enableRmHierarchySyncApplyNow()` is run. See §4.3.4. |
| `setupEmailCycleReportTrigger()` | `CycleReport.gs` | **Added 2026-10-09.** One daily trigger near 16:30 IST → `sendEmailCycleReport` (keeps a run record watched by the hourly watchdog, deadline 17:00; takes NO job lock, so it can never make the 17:00 job skip). Run it once after pasting `CycleReport.gs`; `showEmailCycleReportNow()` previews the report in the log without sending. See §4.3.5. |
| `setupEmailSweepTrigger()` | `EmailSweep.gs` | **Added 2026-10-09; four triggers since 2026-10-10 (re-run it once).** Daily triggers near 15:30 IST → `sweepEmailBouncesAndReplies` (the full sweep) and near 10:30 / 13:30 / 17:30 → `sweepBouncesAfterMorning` / `sweepBouncesAfterFollowup` / `sweepBouncesAfterAllIssues` (bounce-only); it removes the old 15:45 trigger. Each keeps a run record watched by the hourly watchdog (deadlines 16:00, 11:00, 14:00, 18:00); none takes a job lock. `showEmailSweepPlanNow()` shows what it would check, without reading mail. See §4.3.5. |
| `setupLeadFollowupsStalenessFormatting()` | `LeadFollowupsStaleness.gs` | **No trigger** — applies the amber/red conditional formatting to `Lead_Followups` (a row 12h/24h stale on its `updated_at` column). Runs immediately; re-run only if the rule changes (`GS-007`, `LEAD_FOLLOWUPS_STALENESS.md`). |

The **full, source-verified trigger set** (schedules, handlers, timezone
pins) is `docs/architecture/apps-script-triggers.md`.

None of these have a menu/`onOpen()` — they only run from the Apps Script
editor's function dropdown (select the function name, click Run), by a human
with Editor access.

**Config constants a new maintainer will likely need to update** (these are
real people — update on personnel change). **Since 2026-10-07 (email audit P13)
the repository holds only each role's NAME; the address is looked up from the
git-ignored `RmHierarchy.private.gs` employee table at run time** (the repo is
public). A personnel change is therefore two edits: the name constant here (or
`LEADERSHIP_NAMES_` in `RmHierarchy.gs`), and a row for that person in
`RmHierarchy.private.gs`. After any paste, run **`showEmailConfigNow()`** — it
logs where each address comes from and lists anything unresolved (the hourly
watchdog alerts about the same thing once a day):

| Constant | File | Current value | Purpose |
|---|---|---|---|
| `OPS_ALERT_EMAIL_` (blank) / `OPS_ALERT_NAME_` | `EmailInfra.gs` | name `Snehil Chhimwal` — address from the private table; the variable is blank in the repo and only a test/override | Where ops/failure alerts (e.g. a send failure) go. Read via `opsAlertEmailGs_()`. If the private table has no row for that name, alerts fall back to the workbook owner (and the watchdog says so). |
| `CH_LEVEL_EMAIL_` (blank) / `CH_LEVEL_NAME_` | `EmailInfra.gs` | name `Ashish Ivlekar` — address from the private table (read via `chLevelEmailGs_()`; falls back to the ops address if absent) | Fallback CH-level routing address — used both for a real top-of-org person personally holding a lead, and (since 2026-09-01) as the last-resort backstop when an RM name doesn't resolve anywhere (departed employee, unaliased spelling variant) AND that region has no `Region_Recipients` fallback configured either, so a broken chain still reaches someone instead of the lead being silently dropped. See `resolveRecipientEmailsForRegion_`'s own comment (`EmailInfra.gs`). |
| `ALWAYS_CC_EMAILS_` (null) / `LEADERSHIP_NAMES_` | `RmHierarchy.gs` | names `Ashish Kukreja`, `Saurabh Mishra` — addresses from the private table (read via `alwaysCcEmailsGs_()`; a name with no row is skipped, not blanked) | CC'd on every region issue email, regardless of region — **except** the `CH_LEVEL_EMAIL_` backstop above when NEITHER `RM_Hierarchy` nor `Region_Recipients` resolves an RM at all (fixed 2026-09-24, real production case — see `EmailInfra.gs`'s own comment on `resolveRecipientEmailsForRegion_`): that specific "couldn't route this at all" email deliberately excludes leadership, matching the sibling CH-level-personally-holds-a-lead backstop's own long-standing rule. |
| `FUTWORK_ROUTE_EMAIL_` (blank) / `FUTWORK_ROUTE_NAME_` | `EmailInfra.gs` | name `Snehil Chhimwal` — address from the private table (read via `futworkRouteEmailGs_()`; falls back to the ops address if absent) | The ONLY recipient for any RM whose name contains "Futwork" (tele-calling vendor agents, added 2026-09-25) — ONE `Futwork` email per job across ALL regions (each region a separate band, every region spelled out at the top and in the subject), no Cc, bypassing `RM_Hierarchy`, `Region_Recipients`, the `CH_LEVEL_EMAIL_` backstop and `ALWAYS_CC_EMAILS_`. Applied inside `resolveRecipientEmailsForRegion_`, so both the 17:00 and 10:00 emails inherit it. |
| `REGION_PNL_HEAD_CC_` | `EmailInfra.gs` | `{ Hyderabad, Bangalore } -> 'Mukesh Mishra'; { Thane, 'Navi Mumbai' } -> 'Shitij Kaushal'` (NAMES, not addresses) | The P&L head Cc'd on every automatic email for that region (added 2026-09-26 for Hyderabad/Bangalore, extended 2026-09-30 to Thane/Navi Mumbai, from the HR export's P&L column). The address is looked up by name in Manager_Directory at send time (this repo is public, so no address is committed) - if Manager_Directory has no address for the name, no Cc is added and a line is logged. Applied where `resolveRecipientEmailsForRegion_` builds each bucket's Cc, so the 17:00, 10:00 and 13:00 emails all carry it; the 10:00 Section-2-only and 13:00 sends reuse the Cc STORED at 17:00 / 10:00, so a NEW region reaches them from the next 17:00 run. Not applied to the CH-level backstop or the Futwork email. |
| `TEST_MODE_OVERRIDE_EMAIL_` | `EmailInfra.gs` | `''` (empty) | Safety valve: if set to a real address, **every** real send (not just tests) redirects there instead of real recipients. Leave empty in production; useful for a live smoke-test without running the mock suite. |

Also worth knowing: **console-only utilities**, callable from the Apps
Script/browser console with no button in the UI (confirmed intentional,
not an oversight) — `debugDailyCohortEvidence()` (`js/tab-tracking.js`).
(`OvernightEmailer.gs`'s `downloadNoIssueLeadsNow()` / `debugFollowupStatusNow()`
were removed on 2026-12-11, cleanup plan Phase 5 Q2.)

**Manual run functions** (Apps Script function dropdown, no trigger of their
own; listed 2026-12-11, cleanup plan Phase 6 B4):
- `reviewEmailReroutesNow()` (`EmailReroute.gs`, `GS-022` FN-558) - runs the
  daily re-route review now: renews each `Email_Reroutes` row whose person
  still has open leads or still manages someone in `RM_Hierarchy`, ends the
  rest, and logs what it did. The 16:30 cycle report runs the same review
  just before it builds the report; rows a hand run ended earlier the same
  day are still listed in that report's "Re-routes ended today" section.
  TEST MODE writes nothing.
- `runSnapshotCatchupNow()` (`MovementTracker.gs`, `GS-008` FN-559) - queues
  every snapshot catch-up step (the prunes, the cohort history, the comment
  logs) and runs the catch-up at once, e.g. after a killed or skipped
  snapshot. Safe at any time (every step is idempotent; it stands down while
  a snapshot is running). Read its Executions log.
- `sendProjectReportsNow()` (`AllIssuesEmailer.gs`, `GS-001` FN-560) - sends
  only the per-project 17:00 "Leads With Issue" emails, now, under the email
  job lock. A project already sent today is skipped, and one sent by this is
  skipped by the next scheduled 17:00 run.
`clearSlaHistory()` / `backfillSlaHistoryFromMovementLog()`
(`js/core-filters.js` / `js/sheets-writeback.js`) and the equivalent pair
for `Daily_Cohort_History` (`js/sheets-writeback.js`) are no longer
console-only — Tracking → SLA History Maintenance / Daily Cohort History
have real buttons for both now — but both stay callable from the console
too. `removeEarlyCorruptedMovementLogDataNow()` (`MovementTracker.gs`,
added 2026-09-17, run once, **removed 2026-12-11** in cleanup plan Phase 5
Q2; its code is in git tag `backup/pre-phase5-2026-12-11`) was a one-time cleanup for the Sep 2026 `Movement_Log`
data-loss incident (see §8) — backs up only the rows about to be removed,
as a Drive CSV file (`Movement_Log_removed_rows_<timestamp>.csv`), then
drops every row snapshotted before 12 Sep 2026 IST. Deliberately **not**
a full-sheet duplicate: `sheet.copyTo()` throws `"This operation is not
supported"` on a sheet this large, and a plain-values full duplicate then
throws `"This action would increase the number of cells in the workbook
above the limit of 10000000 cells"` — both because any full duplicate of
a ~100k-row sheet competes for the same finite per-workbook cell budget
the live data already needs room in. It was never wired to any trigger
or button — remediation for one specific incident, not standing
functionality — and it is gone now; the lesson above still applies.

**The full-sheet-duplicate bug above was real, not hypothetical** — the
FIRST version of this function (`9413f6a`, 2026-09-17 ~11:15 IST) shipped
with exactly that full-sheet-duplicate backup, was run live, and did push
the workbook toward its cell ceiling; fixed 20 minutes later (`834d7ea`).
The fix landed same-day, but the one backup tab the buggy version had
already created (`Movement_Log_backup_2026-09-17_1115`) was never
deleted — it sat costing 2,860,000 cells (29% of the workbook) for 11
days until the cell-budget diagnostic (§9.3, below) found it 2026-09-28.
Removed by the one-off `removeStaleMovementLogBackupTabNow()`
(`MovementTracker.gs`; itself removed 2026-12-11), same archive-then-delete discipline, once
confirmed via direct read that the tab genuinely held nothing but that
one incident's duplicate data and nothing in this project ever reads it.

**Which `.gs` files are actually live (2026-09-25).** Nothing in git records
what has been pasted into the editor, so `docs/STALENESS_TRACKER.md` carries
a per-file **deploy register** (last commit confirmed pasted, and when).
`python3 test/check-staleness.py` compares it against `git log` and flags any
`.gs` commit newer than its confirmed paste as PENDING. Refresh the register
by reading the live editor directly (`python3 test/match-live-gs.py`, hashes
taken in Chrome — procedure in the tracker) rather than from memory. **The live
project is the "Dashboard Google Leads" one owned by Sakshi Sonawane**; two
identically named projects under Snehil's own account are stale 2026-09-12
copies, so pasting into them changes nothing. The same tracker and script also catch drifted
`#Lnn` anchors in `docs/` records, stale stated facts in `CLAUDE.md`/this file,
and overdue recurring chores; the recurring `[Stale Sweep]` To-Do tasks
(1st/11th/21st of each month) work through it.

### 4.3.1 Standing Drive-CSV archival (2026-09-21) — every prune, not just a one-off

`archiveRowsToDriveCsv_` (`Core.gs`) generalizes
`removeEarlyCorruptedMovementLogDataNow`'s one-off backup pattern above (that
function was removed 2026-12-11) into
something both `pruneMovementLog_` (`MovementTracker.gs`) and
`pruneDailyRmIssueLog_` (`DailyRmIssueLog.gs`) now call automatically, every
single time either function actually drops rows past its retention window —
not a manual/one-time thing. Everything lands in ONE shared Drive folder,
**"Leads Dashboard Archive"** (`ARCHIVE_ROOT_FOLDER_`, created on first use,
in whichever Google account owns the nightly trigger — i.e. whoever last ran
`setupMovementTracking()`/`setupDailyRmIssueLog()`), with a subfolder per
table (`Movement_Log`, `Daily_RM_Issues`). Each archived file's name encodes
the ACTUAL row-date range it covers, not just when the archive ran — e.g.
`Movement_Log_rows_2026-09-01_to_2026-09-07_archived_2026-09-21_225003.csv`
— so what's inside is readable without opening the file. A single
append-only ledger, `archive_log.csv`, sits in the root folder itself
(`archived_at,table,filename,row_date_range,row_count` — one line per
archive event across BOTH tables) as one place to see the full archive
history without browsing subfolders. Every archive also logs its Drive URL
via `Logger.log`, visible in that run's execution log.

Same zero-cell-cost reasoning as the one-off version: a Drive file's size
has nothing to do with the workbook's 10,000,000-cell ceiling, so this turns
"7 days retained in-workbook" into "kept indefinitely, just not counted
against that ceiling." Reading it back is a script job (parse the relevant
CSV, or check `archive_log.csv` first to find which file covers a given
date), not a live formula/filter — this is a cold archive, not a second live
table. No new trigger or setup function needed; it rides inside the two
prune functions' existing nightly call sites.

### 4.3.2 RM_Hierarchy rebuild now self-audits for coverage gaps (2026-10-01)

**Why:** `OPS_CHECKLIST.md`'s "RM hierarchy routing" section has always said
to run `auditUnresolvedRmsNow()` and `auditManagerDirectoryEmailGapsNow()`
"immediately after any RM-roster or org-chart change" — but that was a
manual reminder, easy to skip, and nothing enforced it. Real incident: the
2026-10-01 Pre Sales team (Manisha rathod, Rajesh Muni, Jagruti Borude,
Nishant Lambe, Shivani Pathak, Suresh Rajoriya, Priya Chaubey) had 25-498
real leads each — a meaningful share genuinely `google`/Non-UTM/Search, so
a real `AllIssuesEmailer.gs`/`OvernightEmailer.gs` send WOULD have hit
them — with literally no `RM_Hierarchy` row at all, for an unknown stretch
of time before this was found by hand while investigating an unrelated
"wrong manager shown in an email" report. Both audit functions already
existed and would have caught this instantly; nobody had separately run
either one since this team started appearing in the `leads` tab.

**Fix:** `rebuildRmHierarchy()` (`RmHierarchy.gs`) now calls a new
`logPostRebuildCoverageAudit_(ss)` at the end of every rebuild — it runs
`auditUnresolvedRms_` and `auditManagerDirectoryEmailGaps_` (the SAME
tested functions the standalone `*Now()` wrappers call, not a
reimplementation) and logs a plain "COVERAGE GAP: ..." or "Coverage
check: all clear" line either way, same "always report, don't wait for a
threshold" philosophy `OpsChecklistRunner.gs`'s weekly email already uses
(a missing report is itself the alarm). Each half is independently
try/caught — `rebuildRmHierarchy()` has already finished writing the sheet
by the time this runs, so a transient read problem on `leads` or
`Manager_Directory` logs a note instead of making the rebuild itself look
like it failed. Net effect: **any session (human or Claude) that adds,
removes, or re-points a row in `RM_HIERARCHY_RAW_` and then runs
`rebuildRmHierarchy()` — which is the normal way to apply that change —
automatically sees the coverage report in the same execution log, with no
separate step to remember.** `OPS_CHECKLIST.md`'s two checklist items stay
listed (they're still useful to run standalone, anytime, not just after a
rebuild) but now note this automatic side-effect.

### 4.3.3 Per-manager cc overrides — restricted cc + loan-team routing (2026-10-01 / 2026-10-03)

**Why:** Two routing requests, both from the user directly, both scoped to
the SAME place — `resolveRecipientBucketsForRms_`'s final per-bucket cc
step (`RmHierarchy.gs`) — rather than the Rajesh Muni/Manisha rathod CC
restriction and the loan-team routing change feeling unrelated enough to
scatter across the file.

**Restricted cc (`c80fabc`, 2026-10-01):** Rajesh Muni and Manisha
rathod's (the Pre Sales team leads, §4.3.2 above) issue emails must cc
ONLY Snehil Chhimwal — never the standing leadership cc
(`ALWAYS_CC_EMAILS_`, Ashish Kukreja/Saurabh Mishra) or anything else
their own chain would otherwise pull in. `RESTRICTED_CC_PRIMARY_NAMES_`
(`GS-011` CFG-080) is checked by name against the resolved bucket's own
key; when it matches, `ccSet` is hard-replaced with just Snehil's looked-up
email — a replacement, not a conditional skip of `ALWAYS_CC_EMAILS_`
alone, so it stays correct even if either person's row later grows a real
rh/ch.

**Loan-team routing (`ca7802c`, 2026-10-03):** a loan-team RM's issue
email (Mayur Panjari's reports — `GS-011` CFG-054's 'Loan' region rows)
must go straight to Mayur Panjari as primary, bypassing any tl/tm/rh in
between (6 of the 17 loan-team rows carry `tl:'Zahid Shaikh'`, the Loan
team's own A1), with no cc at all. `LOAN_TEAM_CH_NAME_` (`GS-011`
CFG-081) is checked against the REPORTING RM's own `chain.ch` — not the
resolved primary's — before the normal `tl‖tm‖rh‖ch` cascade runs, so it
can override which tier becomes primary, not just filter cc afterward.
Also closed the one gap in the user's full 16-name loan-BDM roster:
`Mohd Ali Abdul Gaffar` (distinct from the already-present `Mohd Ali
Khan`) added to `RM_HIERARCHY_RAW_`; a 16th name, "Mohammad Azar Izhar
Ansari", confirmed a typo for the already-known "Mohammad Azaz Izhar
Ansari" (3 existing spelling-alias rows already route to Mayur Panjari).

**Both confirmed scoped to Google Non-UTM/Search leads only — already
true for free, no extra filtering code needed.** `resolveRecipientBucketsForRms_`
has exactly two real callers that ever route a per-RM issue email —
`AllIssuesEmailer.gs`'s `sendAllIssuesEmails_` (`GS-001`) and
`OvernightEmailer.gs`'s `sendOvernightMorningEmails`/
`sendOvernightFollowupEmails` (`GS-010`) — and BOTH gate every candidate
lead through `passesGoogleNonUtmSearchGs_` (`EmailInfra.gs`) before an RM
name is ever collected to pass into this function at all. Confirmed by
auditing every `.gs` file that sends mail at all
(`DailyRmIssueLog.gs`'s `reportRmPerformanceNow` only `Logger.log`s,
sends nothing) — there is no third, non-Google-scoped path either
override could leak onto. A useful side effect worth knowing: this whole
project's entire automated per-lead SLA-issue email system has never
covered anything but Google Non-UTM/Search leads — a non-Google lead's
SLA issue currently has no automatic email path at all, only the
dashboard's own live view.

**Verified:** `Tests_RmHierarchy.gs` — 5 assertions for the restricted-cc
override, 7 for the loan-team override, both the same self-contained-mock
+ temporary-reassignment pattern already established by the file's own
`TM_STILL_CC_` test (synthetic names; real names referenced only where
the production code itself hardcodes them — 'Snehil Chhimwal', the loan
team's shape). Full suite 1232/1232 via `run-gs-tests-headless.py`.

### 4.3.4 Email audit (2026-10-05) — the outgoing-email safety gate and what follows it

The full audit, plan (P1–P14) and re-audit live in **`docs/_planning/EMAIL_AUDIT.md`** — read that
for the findings (F1–F25) and their evidence. This section records only what is now *true of the
code*, one bullet per plan step as each lands.

- **P1 — every report email goes through one gate.** `sendGuardedEmailGs_` (`EmailInfra.gs`) is now
  the ONLY place a report email is drafted and sent (`GmailApp.createDraft` appears nowhere else in
  the emailers; ops alerts keep using `GmailApp.sendEmail` on purpose so an alert can always go out).
  It validates the exact payload first (`prepareOutgoingEmailGs_`): a syntactically valid To (and
  Cc), a non-blank subject (CR/LF collapsed), a non-whitespace plain body, an HTML body with visible
  text, and — for report emails — a non-empty list of claimed lead ids that **all appear in the HTML
  body** (the plain-text part is a one-line stub until P2, so it is only checked for being non-blank).
  A failure throws `blockedByGuard` *before any draft exists*; each caller's existing failure path
  turns that into an ops alert ("…BLOCKED by the send-safety gate…" or "Email BLOCKED by the
  send-safety gate — nothing was drafted or sent: <reasons>") and a "not sent" entry, and **nothing
  is marked as sent**. The 13:00 follow-up runs the gate once on the payload both of its paths
  (threaded reply, plain fallback) would send; the threaded sender also re-validates and collapses
  CR/LF, since it builds a raw MIME message by hand. `sendCombinedMorningEmail_` now treats a
  Section 1 with no leads as no Section 1, and both CH-level reports skip silently when they would
  carry zero leads. If a BLOCKED alert fires, fix the named cause (a bad cell in `Manager_Directory`
  / `Region_Recipients`, or a content/count mismatch that is a code bug) and run the job's `…Now`
  function by hand — the 13:00 job can be re-run the same day because a blocked reply writes no state.
- **P2 — the plain-text part is a real email, not a stub.** Every report email's plain-text body is
  now rendered from the *same opts object* as its HTML (`plainTextFromReportOptsGs_` /
  `plainTextReportGs_` / `plainTextTwoSectionGs_`, `EmailInfra.gs`): title, region, KPIs, action,
  every section's heading + table rows, footer, one signature — so a text-only client or a phone
  preview shows the leads, and the two parts cannot describe different content. Each email still
  opens with its old one-line count summary. The gate (P1) now requires every counted lead id in
  the plain text **and** the HTML. A missing table cell now renders blank in both parts (it used to
  print the word "undefined" in the HTML).
- **P3 — each region's 13:00 reply carries only its own Checkpoint 2.** `loadTodaysCheckpoint1PendingGs_`
  (`OvernightEmailer.gs`) is now keyed by **region + recipient** (`checkpoint1PendingKeyGs_`), and
  `sendOvernightFollowupEmails_` looks it up with the Overnight_Log row's own region and uses each
  key once per run. Before, it was keyed by recipient email alone, so a manager who covers several
  regions got every region's Checkpoint 2 in *each* region's thread — confirmed in production on 1
  Oct 2026 (the Central thread listed 7 leads at 10:05 and 68 at 13:04; the Thane, SoBo and Central
  replies were all ~36 KB). Legacy per-region Futwork rows still join the single `Futwork` group.
- **P4 — the three email jobs cannot overlap.** `sendOvernightMorningEmails`, `sendOvernightFollowupEmails`
  and `sendAllIssuesEmails` each run inside `withEmailJobLockGs_` (`EmailInfra.gs`), one script-wide
  `LockService` lock held for the whole run. Their "already sent today?" guards read log rows that
  are written only *after* each send, so two overlapping runs (a manual `…Now` during the schedule,
  a double-fired trigger, a slow run still going) would both send to everyone. A second job waits up
  to 30 s, then **skips and alerts ops** ("`<job>` SKIPPED — another email job was still running"); a
  skipped job is **not** retried — run its `…Now` function by hand once the other has finished.
  **It fails open:** only a clear "someone else holds the lock" skips a job; if the lock service
  itself errors, the job runs without the lock and ops get "`<job>` ran WITHOUT its overlap lock" —
  a broken lock must never silently stop all three daily emails. If Apps Script asks to
  re-authorize the first time you run a job after pasting this, approve it.
- **P5 — a checkpoint is "done" only when its email was delivered.** `checkpoint1_json` /
  `checkpoint1_sent_at` (10:00) and `checkpoint2_json` / `checkpoint2_sent_at` (13:00) used to be
  written even when the send **failed**; the loaders skip any row whose stamp is set, so the same-day
  re-run the failure alert asks for could never deliver that Section 2 (the 13:00 re-run replied
  *without* it). Now a definite failure leaves **both** the checkpoint stamp and `followup_sent_at`
  blank, so running `sendOvernightMorningEmailsNow` / `sendOvernightFollowupEmailsNow` again the same
  day retries that bucket, Section 2 included. A deliberate "nothing to send" outcome is still
  recorded (that is a final result, not a failure). The scheduled jobs still do **not** retry — the
  13:00 job reads only today's rows — and the 13:00 failure alert now says exactly that (it used to
  claim "retried on the next run").
- **P6 — no second copy after an ambiguous 13:00 send.** The 13:00 reply is sent by the Advanced Gmail
  Service into the 10:00 thread, with a plain `GmailApp` send as a fallback. The fallback used to
  follow *any* threaded error — including a timeout or "server error", where the message may already
  have been delivered, so it could deliver a duplicate. Now `isAmbiguousSendErrorGs_` (`EmailInfra.gs`)
  classifies the error: a **definite** refusal (bad argument, "operation not allowed", quota, "Not
  found") still falls back; an **ambiguous** one (timeout, internal/server/backend error, 5xx,
  network) sends **nothing more**, marks the bucket `unconfirmed <time>` in
  `Overnight_Log.followup_sent_at` (so it is not re-sent automatically), records Checkpoint 2, and
  alerts ops "1pm follow-up UNCONFIRMED for <region>". **To resolve an UNCONFIRMED alert:** look in
  Gmail Sent for a reply in that thread; if it is missing, clear that cell *and* the row(s)'
  `checkpoint2_sent_at` in `AllIssues_Log`, then run `sendOvernightFollowupEmailsNow`.
- **P9 — the logs say what happened and when, and a dead job gets noticed.** On 2 Oct the 13:00 job
  ended `Failed` with a platform "server error occurred" and nothing told anyone (its own alert never
  arrived; no check asked "did today's jobs run?"). Five changes:
  (1) *Run records.* Each of the three jobs writes `running` → `completed` / `failed` into Script
  Properties (`EMAIL_JOB_RUN_<job>`, latest run only) from inside `withEmailJobLockGs_`. A job the
  platform kills never writes its ending, so its record stays `running`. A quiet day is a `completed`
  run, so it never false-alarms the way "no log rows today" would. `showEmailJobRunsNow()` logs them.
  (2) *Watchdog.* ONE new hourly trigger runs `emailJobWatchdog`; for each job whose deadline (scheduled
  hour + 30 min) has passed it reports **never started** (no record for today), **stuck** (still
  `running` 35+ min after it started — it died) or **failed** (with the error). One alert per job per day
  per problem; the first alert arrives within about an hour of the deadline. **Install it once:** paste
  `EmailInfra.gs`, then run `setupEmailJobWatchdogTrigger()` (safe to re-run). After fixing a problem, run
  the job by hand (`…Now`) — a completed record silences the watchdog.
  **Automatic recovery (2026-10-21):** for a **stuck** or **failed** 10:00 / 13:00 / 17:00 job the watchdog also runs that
  job's recovery itself (`recoverFailedMorningBucketsNow` / `recoverFailedFollowupBucketsNow` / `recoverFailedAllIssuesBucketsNow`,
  via `emailJobAutoRecoverGs_`), once per day per problem, and mails ops the outcome. It only re-sends PLANNED / FAILED / BLOCKED
  emails, under the job lock and the late-send cutoff; ATTEMPTING / UNCONFIRMED still need a human check of Gmail Sent. A job
  that **never started** is not recovered (nothing was planned) - run it by hand.
  (3) *Real send times.* `Overnight_Log.sent_at` / `followup_sent_at` and `AllIssues_Log.checkpoint1_sent_at`
  / `checkpoint2_sent_at` are stamped when the row is written (`istStampGs_`), not with the job's start
  time (3 Oct: a reply sent 13:12 was stamped 13:01:49).
  (4) *`Overnight_Log.followup_result` (new column J, appended — the sheet heals itself on the next run).*
  What the 13:00 job did with the row: `sent (threaded reply)`, `sent (fallback: a new message, not
  threaded …)`, `skipped: nothing unresolved`, `skipped: no stored recipient …`, `blocked: …`,
  `unconfirmed: …`, `failed: …`. A **blank** result on today's row after 13:30 means the job never got to
  it. `followup_sent_at` keeps its meaning (the "already sent" guard) and is still blank for a skip.
  (5) *Ops alerts retry.* `notifyOpsAlertGs_` tries GmailApp twice (3 s apart), then the Advanced Gmail
  Service (already authorized), and only then gives up (logged). A job that starts with
  `TEST_MODE_OVERRIDE_EMAIL_` set now alerts ops ("ran in TEST MODE") and writes no run record.
  No new OAuth scope is needed (Script Properties and the Advanced Gmail Service are already covered).
- **P10 — CH-level reports go once a day.** A CH-level report (a Cluster/Commercial Head or leader personally
  holding leads, or an RM whose chain resolves all the way up to one) goes to OPS + the CH-level address, but
  it was never logged — and the 10:00 / 17:00 region guards only read log rows. A region with **only**
  CH-level leads never gets a row, so **every re-run of the job re-sent the same report** (a region with a
  normal bucket as well was protected by that bucket's row). `wasChReportSentTodayGs_` / `markChReportSentGs_`
  (`EmailInfra.gs`) now keep one Script Property per report type (`EMAIL_CH_REPORTS_overnight` for the 10:00
  report, `EMAIL_CH_REPORTS_allissues` for the 17:00 one) holding today's `region|CH` keys; it is replaced
  when the IST day changes, so it never grows. The key is recorded only after a **successful** send (a failed
  send is retried by a same-day re-run). It is same-day only, like the region guards: a re-run recovers a
  failure, it does not pick up leads that arrived later. It **fails open** (an unreadable/unwritable record
  means the report may be re-sent, never withheld) and TEST MODE neither reads nor writes it. To force a
  re-send the same day, delete that property in Project Settings → Script properties.
- **P11 — the dashboard's own Gmail send has the same last-line gate (browser, `js/reports-gmail.js`).**
  `performGmailSend` — the one place every dashboard send funnels through (the single "Send via Gmail"
  button and both bulk flows) — used to hand whatever it was given straight to the Gmail API: nothing
  checked that a recipient was a real address, that the subject/body had any content, or that a line break
  hidden in a Region-recipients cell or a subject could not become an extra header (`buildRawEmail` pastes
  `to`/`cc`/subject into the MIME header block). `prepareGmailSend` now runs first and **blocks** the send
  — nothing reaches the Gmail API, no "Sent ✓" state, no `Send_Log` row — when: neither To nor Cc holds an
  address; any To/Cc address is malformed (the same shape the Apps Script gate uses); the subject is empty;
  the plain-text body is empty; or the HTML body has no visible text. A line break in the subject is
  *collapsed to a space* (the send still goes). A single send shows a red **"Blocked ✗"** button (tooltip =
  why) and an alert; a bulk send finishes the rest and reports "n blocked by the safety check". It does
  **not** check lead ids the way the backend gate does: a browser report carries a lead *count*, and a
  combined report can legitimately count zero in its numbered sections. Live as soon as GitHub Pages
  deploys this push (no Apps Script paste). Kept in parity with `EmailInfra.gs` — see §6.
- **P12 — `withRetry_` retries the platform's own "server error occurred".** `withRetry_` (`EmailInfra.gs`)
  wraps every Sheets read/write the email jobs make and retries only errors that are Google's own transient
  hiccups (`timed out`, `service (spreadsheets|gmail|error)`, `internal error`). The platform's wording for a
  transient failure — *"We're sorry, a server error occurred. Please wait a bit and try again."* — matched
  none of them, so the first such error from a Sheets call aborted the whole job; that is very likely what
  ended the 2 Oct 13:00 run `Failed`. It is now in the shared list (`TRANSIENT_ERROR_RE_`): the same 4
  attempts / 2 s + 4 s + 6 s backoff. Safe to retry because the log appends inside the wrapper are once-only
  (P7) and the other writes are idempotent. Deliberately narrow — only `server error occurred`, not the
  generic "please wait a bit" — so a permanent refusal (quota, permission) is still thrown on the first
  attempt. A blip longer than ~12 s still fails the job; that is what P9's watchdog is for.
- **P13 — the corporate addresses are no longer in the public repository.** `EmailInfra.gs` / `RmHierarchy.gs`
  held five corporate addresses as string literals (the ops address, the CH-level address, the Futwork route,
  and the two leadership Cc addresses) in a **public** GitHub repo. The code now keeps each role's **name**
  (`OPS_ALERT_NAME_`, `CH_LEVEL_NAME_`, `FUTWORK_ROUTE_NAME_`, `LEADERSHIP_NAMES_`) and looks the address up
  from `RmHierarchy.private.gs` — the git-ignored employee table you already paste beside `RmHierarchy.gs`,
  which already holds all of these people — at the moment it is needed (never at load time, per the load-order
  rule in `lookupEmployeeEmail_`). Read an address only through `opsAlertEmailGs_()` / `chLevelEmailGs_()` /
  `futworkRouteEmailGs_()` / `alwaysCcEmailsGs_()` / `leadershipEmailByNameGs_()`; the old variables
  (`OPS_ALERT_EMAIL_` …) are now blank/null **overrides** that only the tests assign. **No new file to paste, no
  new Script Property** — but `RmHierarchy.private.gs` is now needed for ops alerts and leadership Cc as well as
  routing. If it is absent or a person has no row, nothing is dropped silently: ops alerts fall back to the
  workbook owner, CH-level and Futwork mail to the ops address, a leadership Cc is skipped, and the hourly
  watchdog alerts once a day naming exactly what is unresolved (`emailConfigProblemsGs_`). **After pasting:
  run `showEmailConfigNow()` and read the Executions log.** Not changed: the addresses still exist in
  this repository's earlier commits (git history) — removing them from history means rewriting it and
  force-pushing, which was deliberately NOT done (it breaks every clone and open PR, and the addresses are
  ordinary corporate mailboxes). The test suite's third address is now a plus-address of the maintainer's own
  gmail instead of a colleague's corporate address.
- **P14 — deployed 2026-10-07.** Steps P1–P13 are live: the six production files (`EmailInfra.gs`,
  `OvernightEmailer.gs`, `AllIssuesEmailer.gs`, `RmHierarchy.gs`, `SlaEngine.gs`, `OpsChecklistRunner.gs`)
  were verified equal to the repo by hash after a server reload (`docs/STALENESS_TRACKER.md` sweep log has
  the method). **Still to do by hand: run `setupEmailJobWatchdogTrigger()` once, after midnight and before
  ~10:00 IST** (run earlier in the day it flags the jobs that ran before run records existed as "did not run"),
  then `showEmailConfigNow()` should still say `Every configured address resolves.` The five changed
  `Tests_*.gs` files and the never-pasted `Tests_EmailLifecycleFullCycle.gs` are not in the live project, so
  `runAllTests()` fails there with a ReferenceError (true before this work) — optional to fix.
  Rollback: paste the previous version of any of the six files back (`git show <old-sha>:<file>`; the old
  shas are in the tracker's sweep log). The new `Overnight_Log` column and the Script Properties may stay.
- **P15 — "calls so far today" is measured per LEAD, not per customer (F18).** `call_attempts` is a per-*lead*
  lifetime counter: every RM copy of one lead id carries the identical value (0 of 1,852 multi-row leads
  differed), but a customer's several leads (one `client_id`, different `lead_id`s) each carry their own. The
  baseline maps (`_readMovementLogRowsGs_` -> `buildTodayCallBaselineGs_` / `lastSnapshotBeforeGs_` /
  `buildMovementLogMapsGs_`, `MovementTracker.gs`) were keyed by `client_id`, so a lead was compared with
  whichever sibling's snapshot came first. On the live data (open Google Non-UTM leads, 7 Oct): 37 of 764 had a
  different baseline and 3 were wrongly NOT flagged "Behind on Today's Calls" (lead 2246693: 17 attempts, own
  baseline 19 = 0 calls today; the shared key held 7 = "10 calls today"); none was wrongly flagged. Everything
  now keys by **lead id**, in both runtimes (§6): `computeSlaFlags_`, the three emailer lookups behind the
  no-comment follow-up text (`OvernightEmailer.gs` x3 - morning, 13:00 reply, the debug download -
  `AllIssuesEmailer.gs`), and in the dashboard `buildTodayCallBaseline` / `lastSnapshotBefore`
  (`js/tab-movement.js`), `enrichLead` (via `callsTodayFromBaseline`, `js/core-lead-model.js`),
  `noCommentFollowUp` (via `lastSnapshotForLead`, `js/core-outcome-engine.js`) and Stalled-Leads detection
  (a lead is compared only with its own snapshots). A *merged* customer record (several leads) carries each
  lead's own counter (`callAttemptsByLeadId`, built in `fetchAndRender`'s merge) and takes the best per-lead
  delta, because its `call_attempts` is the max over its leads. Deliberately unchanged: everything that is
  about the *customer* (cohort history, `buildMovementHistories`, the one-row-per-customer `identityKey`
  collapse in the emails). No data is migrated - every `Movement_Log` row already carries its `lead_id`. Takes
  effect for the emails when `MovementTracker.gs`, `SlaEngine.gs`, `OvernightEmailer.gs` and
  `AllIssuesEmailer.gs` are pasted; the dashboard side is live when GitHub Pages deploys the push.
- **P16 — `snapshotPeriodic` stays inside the 30-minute limit (F23).** It hit the limit three times in five days
  (1,802-1,803 s on 1 Oct 00:18, 2 Oct 18:51, 4 Oct 06:08) and several other runs took 12-29 minutes. Its
  snapshots are the "calls so far today" baseline behind every email, so a killed run left the history
  without that capture and nothing said so. The cost was `Movement_Log` (~48K rows x 26 columns): four
  full-width reads per run (SLA baseline, hash lookup, prune, cohort history) and - with a 7-day window and
  ~1.7K rows appended per run - a prune that **rewrote the whole sheet on nearly every run**. Now: (1) the
  readers read only the columns they use (`_readMovementLogColumnsGs_`; 3-4 of 27 columns); (2) `pruneMovementLog_`
  reads just the `snapshot_at` column and, when the expired rows are a contiguous prefix (the normal case),
  archives those rows to Drive and removes them with ONE `deleteRows` - nothing is rewritten or cleared; any
  other shape (an out-of-order row, a blank cell, every row expired) falls back to the old full rewrite;
  (3) the **core capture** (hash lookup + append) runs first and its `Movement_Log_Runs` row is written right
  after it, then the optional phases (SLA_History, the two loggers, prune, the two prunes, cohort history) each
  start only while the run is inside `SNAPSHOT_OPTIONAL_PHASE_DEADLINE_SECONDS_` (840 s) - a skipped phase is
  idempotent, the next run does it; a failing prune still fails the run, but only after the run record is
  complete; (4) the log carries `[timing]` lines (where the time went); `Movement_Log_Runs` gained `total_s`
  and `skipped_phases` (a row with `total_s` blank is a run killed after its capture); (5) `snapshotPeriodic`
  leaves a run record in Script Properties (`EMAIL_JOB_RUN_snapshotPeriodic`) and the hourly watchdog
  (`snapshotRunProblemsGs_`) alerts once per run when it is stuck past 35 minutes, failed, overdue (no run for
  more than 8 hours) or finished having skipped phases. **Not measured live** - the speed-up is expected from
  the reads/writes removed, not yet observed: after the first scheduled runs read the `[timing]` lines and
  `Movement_Log_Runs.total_s` (expect minutes, not tens of minutes, and an empty `skipped_phases`). The
  watchdog trigger (`setupEmailJobWatchdogTrigger`, see P14) must be installed for the alerts to fire.
- **P17 — the comment prunes had been failing silently; a failed snapshot step is now emailed (2026-10-07).**
  `Comment_History` held 6,369 rows (oldest 32.8 days) and `Unmatched_Comments_Log` 2,134 (oldest 34.8) past their 30-day
  retention. Both prunes prove their Drive archive before deleting by counting the CSV's lines - but a comment with a line
  break is ONE record on several lines (the writer quotes it), so 102 multi-line comments made the count 6,518 against 6,369
  and the prune threw `Drive archive holds ... refusing to prune`. That throw was only written to the log, so nobody knew.
  Fixed: `countCsvRecordsGs_` (`Core.gs`) counts RECORDS (quote-aware); both prunes use it. **Alerting:** every optional step of
  `snapshotOpenLeads_` that throws is now emailed to ops (`alertSnapshotPhaseFailuresGs_`), at most once per day per step,
  listed in `Movement_Log_Runs.failed_phases` and in the run record; a `Movement_Log` prune failure is emailed AND still
  fails the execution. New column `Movement_Log_Runs.phase_s` shows where each run's time went. Not changed: the
  `Movement_Log` prune itself was not failing - with a 7-day window it simply had nothing expired when last run. The first run
  after the paste archives and removes the ~8,500 expired comment rows. Earlier failed attempts probably left duplicate archive
  CSVs in the Drive archive folders (harmless).
- **P18 — duplicate prune archives stopped; `Daily_RM_Issues` never drops a row for lack of a date (2026-10-08).**
  *Duplicates:* a prune archives, proves the archive, then deletes. When the proof or a later sheet write failed, the files stayed in
  Drive and the next run (4 a day) wrote another identical copy - 32 extra archives sat in Drive from 2026-10-03 (14 in
  `Comment_History`, 18 in `Unmatched_Comments_Log`; moved to the Drive trash 2026-10-08). Now `archiveRowsToDriveCsv_` reuses an
  identical existing file, `archiveChunksVerifiedGs_` (`Core.gs`) proves the archive and trashes the files it just made if the proof
  fails, and the `archive_log.csv` row is written only after the rows are gone. Used by the `Comment_History`,
  `Unmatched_Comments_Log` and `Daily_RM_Issues` prunes; `Movement_Log` gets the reuse through the shared writer.
  *`unknown-dates`:* from 2026-10-02 every nightly `Daily_RM_Issues` archive (~600 KB) was filed `unknown-dates` - the `date`,
  `captured_at` and `lead_assigned_at` cells of those rows read back blank and the prune compared a blank date as older than the
  window, so it archived and deleted them. Nothing reads this tab (the dashboard moved to `Movement_Log` on 2026-09-05), so there
  was no user-visible effect, only a thin, undated audit trail. **The cause was found later the same day (P18c, below).** Fix: an undated row is given a date (its `captured_at`, else the next dated row's, else the previous
  one's, else today's) and written back instead of being dropped; the date columns are read back after the capture write and the
  prune rewrite and re-written (as text if a plain re-write still reads blank); the prune writes kept rows first, clears only the
  tail, and proves its archive before deleting. Nothing is emailed - what was seen goes to the `DAILY_RM_ISSUE_DIAG` Script Property
  (`showDailyRmIssueDiagNow()`). The 6 existing `unknown-dates` archives cannot be re-dated from the files; nights still in
  `Movement_Log` (1 Oct onward) can be rebuilt with `backfillOneDayFromMovementLog_`, which skips a day that already has a dated row.
  *`lead_assigned_at` refill (P18b, same day):* On 2026-10-08 the newest night kept `lead_assigned_at` on 505 of 505 rows, the night before on 75 of 674, 5 Oct on 5 of 41 and 4 Oct on 0 of 2, while the Leads tab (6,680 of 6,680) and every `Movement_Log` snapshot of 1-7 Oct have it for every lead - so the cell is lost after the row is written, not at the source. After every prune, any remaining row with a lead id and no value is filled from the
  lead's own record - that day's `Movement_Log` snapshot, else the Leads tab today, else the lead's latest snapshot. Fill only (a populated
  cell is never touched), nothing is emailed, the observation goes to `DAILY_RM_ISSUE_DIAG`. The capture hands the prune its own Leads read
  (the tab is read once a night) and the column is re-asserted after the rewrite. `refillDailyRmIssueAssignedAtNow()` does it on demand.
  *The cause, and the real size of the tab (P18c, same day):* Found by running the refill live on 2026-10-08: the Sheets query endpoint (gviz) only sees the first ~1,200 rows of this tab, which is why earlier counts ("1,222 rows", "no undated row in the morning") were wrong. `reportWorkbookCellUsageNow()` shows the tab at 13,877 rows: the nightly capture writes ~10,000 rows (in 5,000-row chunks) and kept the date, `captured_at` and `lead_assigned_at` of only its last, small chunk (505 rows for 7 Oct); the rest read back blank - and a single `lead_assigned_at` written as a Date read back blank too - while the same values written as text in a plain-text column stuck every time. The `unknown-dates` archives are those ~5,000-row chunks, dropped the next night because a blank date compared as older than the window. Fix: the capture and the prune rewrite convert Date cells of columns
  A, I and M to IST text and format the range as plain text before writing, and the persist step writes one span per column. **Consequence:**
  the old behaviour deleted the ~10,000 blank-dated rows every night; now they keep their date and age out after 7 days, so the tab holds about
  7 nights x ~10,000 rows (+~1.5M cells; the workbook was at 5.37M of 10M on 2026-10-08). The live refill (stopped from the Executions page
  after ~7 minutes - the per-run persist was too slow, since fixed) filled `lead_assigned_at` on 585 -> 1,187 of the 1,222 rows the query endpoint
  could see; 35 have no source. **Do not count rows with a Sheets query (`gviz`) on this tab** - use `reportWorkbookCellUsageNow()` or an Apps Script read.
- **P19 — `snapshotPeriodic` cannot starve its maintenance, and its per-lead loops make no service calls (2026-10-14).** Real incident: the 14 Oct 06:08 run took 946 s and skipped the four maintenance steps (Movement_Log prune, Comment_History prune, Unmatched_Comments_Log prune, Daily_Cohort_History persist) - the watchdog said "skipped work to stay inside its time limit". What the data said (`Movement_Log_Runs.phase_s` for all runs since 9 Oct, and that run's `[timing]` log): the leads-tab read (6 s) and the Movement_Log hash read (35 s) were normal, but every per-lead step ran 3-10x slower than its median (core capture 266 s vs 88; SLA_History write 261 vs 75; Unmatched scan 56 vs 14; Comment_History log 360 vs 61), and 4 of the 21 runs since 9 Oct took over 600 s. Those are the loops that call `Utilities.formatDate` once per date per lead (about 20k calls hashing the leads), twice per lead plus once per dated comment entry (about 50k calls, the leads tab holds ~28,000 such entries) computing SLA flags, and once per existing row of Comment_History / Unmatched_Comments_Log - so a platform whose per-call latency rises multiplies exactly that work. It was not data volume (7,326 leads, 655 changed). **What changed:** (1) `istFormatGs_` (`Core.gs`) formats IST dates by arithmetic (IST has no daylight saving); `istDayKeyGs_`, the content hash's three date fields and the two comment-log dedup loops use it - output byte-identical to the service (anything outside 1946..9999, an invalid or non-Date value or another pattern still goes to the real service), so no lead's hash changes and nothing re-appends; `_leadContentHashViaServiceGs_` keeps the old hash as a reference. (2) `benchmarkSnapshotCostNow()` is a read-only function that proves the formatter, the hash and the SLA flags against the REAL service on ~1,000 real leads and prints the per-call and per-lead cost - **run it once after pasting and read the `RESULT` lines (every mismatch count must be 0)**. (3) `Movement_Log_Runs.phase_s`'s core entry now reads `core capture (read, hash, append) 266s [read 6s, hash lookup 35s, hashing 190s, append 35s]`. (4) A run that skips maintenance for budget records it as OWED (Script Property `SNAPSHOT_MAINTENANCE_OWED`); the NEXT run does the maintenance straight after its core capture, before the SLA_History / comment steps, so it waits at most one run. (5) The hourly watchdog no longer alerts on a single maintenance skip; it alerts when a DATA step (SLA_History write, the comment scan/log) was skipped, or maintenance has been owed for 2 runs in a row or 12 h. (6) `businessMinutesBetweenGs_` advances its cursor forward-only and stops after 4,000 passes (it used to end only because each pass reached the next IST midnight, so a wrong day key at a day boundary would have hung the snapshot and every email job - found because the formatter mutation tests hung instead of failing). Not changed: the 840 s budget (it still leaves ~16 minutes for the slowest phase) and the trigger set (19 of the 20 triggers Google allows per user per script are in use, so the job was not split in two). **Deploy:** paste `Core.gs`, `MovementTracker.gs`, `InteractionHistoryLogger.gs`, `UnmatchedCommentLogger.gs` and the changed `Tests_*.gs`; no trigger changed. Records: `GS-002` FN-438, `GS-008` FN-439/FN-440, `GS-006`, `GS-013`.
- **P7 — log rows written once, same-address buckets merged, a truthful "already sent" label, no
  duplicate `Lead_Followups` rows.** Four small defects, one change each:
  (1) *Once-only log appends (F10).* Every `Overnight_Log` / `AllIssues_Log` append runs inside a retry
  wrapper, and Sheets can write the row and *then* time out — the retry used to append a second
  identical row (a duplicate `Overnight_Log` row = a duplicate 13:00 reply into the same thread).
  `appendRowOnceGs_` (`EmailInfra.gs`) makes the write a closure: its first attempt just appends (no
  extra read), a retry first looks for its own thread id in the last 100 rows and does nothing if it
  is already there. (2) *Same-address buckets merge (F9).* Two resolved buckets on one address (e.g. a
  `Region_Recipients` fallback equal to an A1's own address) used to overwrite each other in the 10:00
  job — the first bucket's leads were never emailed and never reported as "not sent".
  `mergeBucketsByAddressGs_` now merges them inside `resolveRecipientEmailsForRegion_` (union of RM
  names and Cc, first bucket's label/role kept), so the 10:00 *and* 17:00 jobs both get one bucket.
  The Futwork bucket is added after the merge and stays separate. (3) *Truthful label (F16).* The
  10:00 region guard says "this region ran today", not "this recipient got their email"; a
  Section-2-only recipient with no `Overnight_Log` row of their own used to be told "Already sent
  separately earlier today". They now get "No Overnight email to you is recorded for today… contact
  Lead Ops". (4) *No duplicate `Lead_Followups` rows (F17, duplicate half only).*
  `pushUnresolvedToLeadFollowups_` appended one row per repeated lead id (e.g. a lead in two
  `Overnight_Log` rows); a repeat now updates the pending row (later entry wins). Not changed: the
  stale-read rewrite of column F (millisecond window, noted in the audit) and the 17:00 Section-1
  region guard, which is still per-region by design.
- **P8 — one leads-tab read per job.** `computeAllIssuesCheckpointGs_` (`SlaEngine.gs`) used to call
  `readLeadsTab_` itself, so the 10:00 and 13:00 jobs re-read the whole leads tab once **per bucket**
  (~30 reads — the 3 Oct 13:00 run took 663 s) *and* judged each bucket, and Section 1 vs Section 2 of
  one email, against a different moment of a sheet that is re-imported underneath a 4–11 minute run.
  It now takes an optional fifth argument `leadsData` (the `{colIndex, dataRows}` `readLeadsTab_`
  returns); `sendOvernightMorningEmails_` / `sendOvernightFollowupEmails_` pass the snapshot they
  already read at the start (through `sendCombinedMorningEmail_` / `sendCombinedFollowupEmail_`'s new
  optional last parameter). Omitted, or not a usable `{colIndex, dataRows}`, it reads the tab exactly
  as before, so any other caller is unaffected. Behaviour change to know about: Section 2 is now
  judged against the job's *start-of-run* sheet, not the sheet as it is minutes later — consistent
  with Section 1, and the same moment for every bucket. The per-bucket scan of the in-memory rows to
  find the wanted lead ids is unchanged (cheap next to a Sheets read). The 17:00 job already read
  once and is unchanged.

### 4.3.4 Nightly RM-hierarchy sync from the HR roster sheet (2026-10-08)

**Why:** the hierarchy used to be refreshed by hand (export "HR Live", `test/refresh-rm-hierarchy.py`, paste `RmHierarchy.gs`, run
`rebuildRmHierarchy()`), and that lapsed twice — a new Cluster Head missing for ~13 days, three RMs routed to a manager who had left three
months earlier. `RmHierarchySync.gs` (`GS-014`) does the unambiguous part of that routine every night and reports the rest.
Plan and decisions: `docs/_planning/RM_HIERARCHY_NIGHTLY_SYNC.md`.

**What it does:** at ~23:15 IST it opens the HR roster sheet (`RMSYNC_HR_SHEET_ID_`, first tab; the script owner's account needs link
access — set to "Anyone in Homesfy"), checks the header cells at the fixed positions the Python scripts use (name 1, role 2, team 15,
exit 17, current chain 6/8/10/12, mail 35 — it stops if they moved or fewer than 250 people are listed), and compares it with the live
`RM_Hierarchy` / `Manager_Directory` tabs. Auto-applied (when apply is on): new sales-track joiners whose whole chain resolves to known
tiers; a stale TL/TM/RH/CH when the person's current chain has exactly one name whose role maps to that field; blank manager emails;
missing managers in `Manager_Directory`. Only reported: everything ambiguous (with a suggested value when the whole chain resolves),
people it could not place, and **possible leavers — never removed** (someone absent from the HR sheet, or with an Exit date; reported on
first sight and again each Monday until a person says remove). More than 25 changes in a night are held. Both tabs are backed up to Drive
(`RM_Hierarchy_sync_backup`, `Manager_Directory_sync_backup`) before any write.

**Old spellings (added the same day):** the leads sheet and `RM_Hierarchy` still carry old spellings and labels of people who ARE in the HR sheet ("Atharva P Belose" for "Atharva Belose", "Sourabh Sareen Pnl", "Mamtaben S 1 Account"); 9 of the first report's 19 "possible leavers" were these. A row missing from the HR sheet by exact name is now recognised as an old spelling when exactly one current HR person is a near match (`GS-014` RULE-042) and is listed once under "OLD SPELLINGS OF CURRENT STAFF" (with the matched person's employee code) instead of as a leaver; ambiguous or exited-only matches stay leavers, with the similar names shown. Nothing is changed or removed either way. Removing a row while leads are still assigned to that name sends those leads' emails to the region fallback, so reassign the leads first.

**Removing confirmed leavers (2026-10-16):** when a person confirms that someone on the POSSIBLE LEAVERS list has left, take the rows out of `RM_HIERARCHY_RAW_` (so a rebuild cannot restore them), list the names in `RMSYNC_CONFIRMED_LEAVERS_` (`RmHierarchySync.gs`), paste, and run `removeRmHierarchyLeaversNow()` once. It backs the live tab up to Drive (`RM_Hierarchy_sync_backup`, `before_leaver_removal_<day>`), removes only rows whose name matches exactly (case/spaces ignored), and is safe to re-run. It first checks the leads tab for OPEN leads still assigned to each name: such a person is NOT removed and their lead ids are logged - reassign them, then run it again, or run `removeRmHierarchyLeaversForceNow()` to remove anyway (those leads then go to the region fallback). `Manager_Directory` rows and other rows naming them as manager are only reported. The sync stops listing them because they are no longer in the tab, and their remembered report items are dropped. First batch: Jitendra Phulwaria, Atharva Belose, Atharva P Belose.

**Pinned user-confirmed changes (2026-10-19):** when a person confirms a change BEFORE the HR roster shows it (a reassignment, a leaver HR still lists), add an entry to `RMSYNC_PINNED_OVERRIDES_` (`RmHierarchySync.gs`; a manager pin has the exact `tl/tm/rh/ch` and the old manager in `was`, a leaver pin is `{ name, leaver: true }` and the name also goes in `RMSYNC_CONFIRMED_LEAVERS_`), make the same edit in `RM_HIERARCHY_RAW_`, paste, run `applyRmHierarchyReassignmentsNow()` (backs the tab up, writes exact-name rows, safe to re-run, TEST MODE writes nothing) and then, for leavers, `removeRmHierarchyLeaversNow()`. While HR Live disagrees the sync never reverts a pinned row (apply mode too), never re-adds a confirmed leaver, and its report lists every pin under **PENDING IN HR LIVE** (HR's value vs ours) **every night** - such a night always sends the report; once HR matches, the pin is listed once under **NOW MATCHES HR** and goes quiet (delete the entry then). First case: Thane TM Sanket Yadav left (bounced 2026-10-19); Mohit Manwani -> A1 Ganesh Saroj, Riyan Jamadar and Tisha Valecha -> A1 Mayuresh Jadhav (`GS-014` `RULE-092`).

**Unmatched RMs - catching and clearing the backstop (2026-12-11):** (1) one name rule for every hierarchy lookup (`lookupRmChain_` / `managerEmailByNameGs_`, guarded by `test/check-name-lookups.py`); (2) `warnUnmatchedRmsGs_` emails ops the RMs whose leads would go to the "Unmatched RMs (backstop)" email - at 16:30 (before the 17:00 report) and after this sync - with the reason and the fix; (3) the 10:00 job first moves yesterday's backstop leads whose RM resolves by now to their manager's follow-up (`rehomeBackstopAllIssuesRowsGs_`, `GS-010`), so a fix made after 17:00 reaches the next morning's email instead of a day later.

**Report:** emailed to Snehil Chhimwal, Sushil Kannojiya and Ashish Ivlekar (addresses resolved by name from the private employee table,
else from the person's HR row) on nights with something to say.

**Switching on:** report-only by default — the report says "would be applied". After a few reports look right, run
`enableRmHierarchySyncApplyNow()`; `disableRmHierarchySyncApplyNow()` turns it off; `showRmHierarchySyncPlanNow()` logs the full plan
(the email truncates long lists); `showRmHierarchySyncStatusNow()` shows the mode and last run.

**IMPORTANT — `rebuildRmHierarchy()` now refuses to run once the sync is applying** (or has ever applied): the live tab is then the source
of truth and `RM_HIERARCHY_RAW_` is only the seed, so rebuilding from it would silently undo every synced change. Use
`rebuildRmHierarchyForce()` to override on purpose. `test/refresh-rm-hierarchy.py` remains for the by-hand path.

**Failure:** a structural problem (no access to the HR sheet, changed layout, tiny roster, missing tab) throws — ops is alerted, Executions
shows Failed, nothing is written, and the hourly watchdog also flags a night it did not run (`emailJobScheduleGs_`).

### 4.3.5 Email Operations System - the per-email ledger (2026-10-09, part EO-1a)

Plan, audit and decisions: `docs/_planning/EMAIL_OPS_SYSTEM_AUDIT.md` (goal `g-tf-d895943847` in the To-Do Dashboard; decisions D1-D5 in its
section 0: one 16:30 cycle report to Snehil only, errors emailed only after the rest of the job is confirmed sent, drop only the defective lead,
Leads tab refreshes ~every 2 h, late-send cutoff 18:30). What exists so far is **EO-1a** (the ledger and the 17:00 job) and **EO-1b** (the 10:00 and 13:00 jobs and both CH-level reports, wired the same way: since 2026-10-21 every bucket of the run (all regions + consolidated people) PLANNED in ONE write before the first send - after the 20 Oct 17:04 run was killed mid-Thane by a platform `Error code INTERNAL` and the regions after it, never planned, could not be recovered - ATTEMPTING, then the outcome with the Gmail ids; a bucket with nothing to say ends `SKIPPED`; the 10:00/13:00 ids carry the recipient).

**Why.** Every older log is written only after a successful send, so the system knew what went out and could not know what should have gone out
and did not. `EmailLedger.gs` (`GS-015`) records each 17:00 bucket email from the moment it is planned: `PLANNED` for the **whole run** in one write before the first send (since 2026-10-21; it was per region),
`ATTEMPTING` just before the send, then `ACCEPTED` (Gmail's `send()` returned a message - **not** "delivered" or "opened", Apps Script cannot see
either), `FAILED` (definite error), `UNCONFIRMED` (a timeout-class error - the message may have gone) or `BLOCKED` (the send gate refused). A row
stuck in `PLANNED`/`ATTEMPTING` means the run died before/during the send. Leads or regions that did not go out are in `Email_Ledger_Exclusions`
with the reason (unroutable RM, defective lead, duplicate id, the same-day re-run guard).

**Per-lead isolation.** A lead with no id, a control character or over-long id, or no reason for contact is left out and recorded; a second copy of
a lead id is left out but is NOT reported as unsent (its first copy was). When the send gate objects to specific leads (counted but missing from a
body - `prepareOutgoingEmailGs_` now returns `missingLeadIds`, the refusal carries `err.missingLeadIds`), only those are dropped and the rest of the
bucket is resent once; they appear in the "Leads NOT sent" report and in the exclusions sheet. If the gate objects to every lead, the bucket is
`BLOCKED` as before.

**The ledger is evidence, not a gate.** Every call is fail-open: a ledger error is counted and reported by ONE ops note at the end of the job, and the
email proceeds. A sheet whose columns are not recognised is never written into (the ledger disables itself). TEST MODE never writes. Retention
90 days (archived to Drive first, `pruneEmailLedgerGs_`).

**Alerts are now held until the rest of the job is confirmed sent (EO-2, decision D2).** Inside `sendAllIssuesEmails`, `sendOvernightMorningEmails` and
`sendOvernightFollowupEmails`, `notifyOpsAlertGs_` (`EmailInfra.gs`) writes every alert to the new `Incident_Log` tab at once (status `HELD`) and
sends it only after the job has ended, as ONE message that opens with `CONFIRMATION: N bucket email(s) were handled in this run - A accepted by
Gmail, ...` (taken from the ledger; "accepted" is not "delivered"). A single held alert keeps its own subject; several become one
`<job>: N alerts from this run` message. A whole-job crash (the three `... crashed` alerts) is sent immediately, because there is nothing left to
confirm. If a job is killed before it can send what it holds, the hourly watchdog finds `HELD` incidents older than 45 minutes and sends them as
"Held alert(s) released" (`releaseHeldIncidentsGs_`). Alerts outside an email job (the watchdog, the nightly sync, the snapshot jobs) are sent at
once as before, and are also recorded in `Incident_Log`. Severity is a guess from the subject (CRITICAL = a whole job crashed / did not run).
`Incident_Log` is created on the first alert after the paste; read it directly. It is pruned: after its email the 16:30 cycle report archives
rows older than 90 days (`EMAIL_LEDGER_RETENTION_DAYS_`) to Drive and removes them (`pruneEmailOpsTabsGs_`, `EmailLedger.gs`; since `7ef68d3`), the
same for `Email_Reroutes`, `Daily_Report`, `Daily_Checklist` and `Followup_Tracker`; TEST MODE prunes nothing.

**The 16:30 cycle report (EO-8, `CycleReport.gs`, `GS-016`).** One email a day to the ops address (Snehil only) near 16:30 IST, covering the
cycle that began at the previous day's 16:30 (so yesterday's 17:00 send, today's 10:00 and 13:00 emails and the CH-level reports): a table of
emails by job and final status (planned / accepted / skipped / failed / unconfirmed / blocked / unfinished / leads sent), a "Needs attention"
table, what was left out and why, the incidents of the cycle, and "Ready for 17:00?" (recipient-address problems, held alerts). The subject
says `all clear (N of M emails accepted by Gmail)`, `K need attention (...)` or `no emails recorded in this cycle`. It is sent when
everything is fine as well as when it is not, once per IST day (`sendEmailCycleReportNow()` sends again on purpose). Errors still arrive on their
own, earlier, after their run (above); the report is the daily summary. It cannot yet show bounces, replies or the age of the Leads tab, and says
so; delivery and opens cannot be seen from Apps Script at all. After pasting, run `setupEmailCycleReportTrigger()` once.

**Leads-tab freshness and the daily row (EO-10 / EO-8b).** The "Ready for 17:00?" table now shows the Leads tab's freshness, judged from the newest lead assignment time (the tab refreshes about
every other hour and has no last-imported cell): up to 3 h GREEN, over 3 h AMBER, over 5 h RED (`LEADS_FRESH_AMBER_HOURS_` = 3 / `LEADS_FRESH_RED_HOURS_` = 5). AMBER or RED is listed
under "Needs attention" and means the report is not all clear. The rules live in `EmailInfra.gs` (`GS-004` FN-408). It is a warning in this report only - no email is changed or held for it (that is NOT what a *stale lead* is; see below).
A tab that cannot be read, or has no assignment times, is shown as UNKNOWN. The report also stores one `Daily_Report` row per day (counts, all-clear, freshness) for tracking over time.

**Stale leads (decision D8, 2026-10-10).** A *stale lead* is a lead with **no update at all for more than 24 hours** - no stage change, no comment added, no call-count increase, nothing - **no matter when it was created or assigned**. Every automatic email (the 17:00 bucket and CH-level emails, the 10:00 combined email and CH-level overnight report, the 13:00 reply) lists its stale leads in a **separate red block at the very bottom**, headed "Stale leads - no update for more than 24 hours", oldest first, with the time each last changed. They are still in the email (every lead it counts stays in its body, so the send-safety gate, the ledger and the counts are unaffected) and nothing about who receives it changes; an email whose leads are all stale is still sent, holding only that block. **Stale count tile (2026-10-13, `e8d33f8`):** because the headline count still includes the stale leads, every email that moves stale leads to the bottom block now says so next to the headline count - a second KPI tile reads "n of these are stale - listed at the bottom" - and the plain-text summaries add "(n of them stale, listed at the bottom)" (`applyStaleSplitGs_` / `staleCountNoteGs_`, `GS-021`). Real case: Niraj Patil's 10:00/13:00 emails said 2 leads over a table of 1. How it is judged (`StaleLeads.gs`, `GS-021`): the snapshot job writes a `Movement_Log` row for a lead only when its tracked content (stage, comments, call counts, connect time, RM...) differs from its latest row, so the latest row's time is the last observed change; a lead is stale when its live content still matches that row and the row is more than 24 h old. A lead that changed after the last snapshot, a lead with no history and any error all mean "not stale" (the email is then exactly as before). Since the 2026-10-13 audit fixes (`2146e13`, MT-01/SL-01) the 7-day `Movement_Log` prune keeps each live lead's newest row however old it is, so a quiet lead no longer loses its history (and its stale date) every 7 days; a lead with several live rows (one per RM) is stale only when every row is (SL-02). The snapshot runs four times a day, so a lead quiet for 24-30 h may be shown a snapshot later, never earlier. The dashboard's own manual "Generate region emails" flow and its "Stalled Leads" section use older rules and are unchanged. (The 2026-10-09 "Data freshness notice" for a stale *Leads tab* was withdrawn: the tab's freshness is only a 16:30 report warning again.)

**Bounces and replies (EO-5, `EmailSweep.gs`, `GS-017`).** The full sweep near 15:30 IST (before the cycle report) looks at the emails Gmail accepted in the last
3 days (at least 10 minutes old) and fills the ledger's `bounce_status`, `reply_status` and `swept_at`; since decision D9 three bounce-only checks (near 10:30, 13:30 and 17:30, 30 minutes after each email job) do the bounce part alone. A **bounce** is matched to an email only when the
delivery-failure message names one of its recipients and either quotes its subject or arrived within 15 minutes of the send; each NEW bounce raises
one ops alert (HIGH: a manager did not get the email - now stating what was done, see below). A **reply** is any later message in the
email's thread from someone other than the sending account. `NO_BOUNCE_SEEN` means only that no bounce message was found - **never "delivered"**; a failed
search or an unreadable thread is recorded as `UNKNOWN`, not as clean. The 16:30 report shows a "Bounces and replies" section and lists bounced emails
under "Needs attention". After pasting, run `setupEmailSweepTrigger()` once.

**Bounce escalation (decision D9, 2026-10-10 - `EmailReroute.gs`, `GS-022`, `SHEET-025`).** When an email bounces it goes to **the person next in the hierarchy; if nobody is above, to Snehil** - the bounced email itself and that bucket's later follow-ups.
The sweep, after writing the statuses, hands every bounced ledger row to `emailRerouteHandleBouncesGs_`: for each bounced address with no row in force it adds one to the **`Email_Reroutes`** tab (the dead address, its replacement - the dead person's own TL, TM, RH or CH row, the first with an email in `Manager_Directory`, else the ops address - and 14 days), and for a bounced **To** address it re-sends the original email from its own Gmail message (`message_id` in the ledger) to the replacement, once, inside the late-send window of its job (17:00 until 18:30, 10:00 until 12:45, 13:00 until 16:00 - decision D5; 3 hours for a copy that itself bounces), recorded as a ledger row of job `reroute` with id `RR|<original email id>`. A bounce of a **Cc** address only changes the Cc. From then on `sendGuardedEmailGs_` and `sendThreadedGmailReply_` - the only two functions that put a report email on the wire - replace a dead To/Cc just before the safety gate (`emailRerouteApplyGs_`; fail-open: any error, TEST MODE or no row in force leaves the message untouched) and put an amber banner in front of the body; `AllIssues_Log`, `Overnight_Log` and the ledger keep the ORIGINAL address, so the audits and the tracker are unaffected, and the ledger row of a redirected send says so in `status_reason`. A replacement that bounces gets its own row (one level up); the chain ends at the ops address and is capped at 6. The 16:30 report lists "Re-routed addresses in force" and counts re-routed bounces; checklist stage J is AMBER for a bounce that was re-routed, RED for one that was not; the follow-up tracker reads `REROUTED` instead of `STOP`. Every bounced row is looked at on every check, so a step that failed (the hierarchy could not be read, the send failed) is retried until the window closes; a copy left ACCEPTED / UNCONFIRMED / ATTEMPTING is never repeated. `showEmailReroutesNow()` lists what is in force; `endAllEmailReroutesNow()` ends every row. The dashboard's manual "Generate region emails" flow does not re-route.

**Recovering a failed 17:00 bucket (EO-9).** A plain re-run of the 17:00 job cannot re-send one failed bucket when its sibling buckets in the same region went out (the "region already sent
today" guard skips the whole region). `recoverFailedAllIssuesBucketsNow()` (`AllIssuesEmailer.gs`) re-sends exactly the buckets today's ledger shows as `FAILED` or `BLOCKED` - never
`UNCONFIRMED` / `ATTEMPTING` (they may have been delivered; check Gmail Sent first), never `ACCEPTED` - and also the buckets a run that died never reached (`PLANNED`: nothing was attempted) - after re-checking everything from the current data: a lead that is resolved by now is not
in the email, and a bucket with nothing left is closed as `SKIPPED` with the reason. It works until **18:30 IST** (decision D5); after that it sends nothing, and
`recoverFailedAllIssuesBucketsForceNow()` sends on purpose. The siblings, the exclusions and the CH-level reports of the original run are not repeated. Its alerts are held until the run ends like the three email jobs'.

**Recovering a failed 10:00 email or 13:00 reply (EO-9b).** The same idea on the same shared driver (`EmailLedger.gs`, `GS-015` FN-409): `recoverFailedMorningBucketsNow()` re-sends just the failed, blocked or never-attempted 10:00 emails until **12:45 IST**
(so the 13:00 reply can still thread into them) and `recoverFailedFollowupBucketsNow()` just the failed 13:00 replies until **16:00 IST**; `...ForceNow()` sends past the cutoff on purpose. The 10:00 recovery bypasses the region "already sent today" guard for the
targeted bucket only and repeats no sibling, CH-level report, exclusion row or unroutable-RM report of the original run; the 13:00 recovery retries a reply only while its `Overnight_Log` `followup_sent_at` is still blank, so a delivered or unconfirmed reply is never
sent twice, and a `SKIPPED` sibling is not sent late. A target whose leads were resolved meanwhile is closed as `SKIPPED` with the reason. Both go through the job lock and hold their alerts like the original jobs (`GS-010` FN-410).

**Silent audits (EO-3 / EO-4, `OpsAudit.gs`, `GS-018`).** About 11:15, 14:00 and 18:00 IST (each after its email job, before its recovery cutoff) an audit compares the ledger with the working logs the next job relies on, and is **silent when they agree**. It sends ONE alert to the ops address
(severity = the worst finding) only for: `UNFINISHED` (a bucket left PLANNED/ATTEMPTING), `ACCEPTED_WITHOUT_LOG` (accepted by Gmail but no `Overnight_Log`/`AllIssues_Log` row - the next job would skip it), `LOG_WITHOUT_LEDGER` (a log row with no ledger evidence, or no ledger rows at all),
`DUPLICATE_LOG` (a possible double send), `CHECKPOINT1_GAP` (yesterday's 17:00 bucket still has no Checkpoint 1 stamp and no failure on record) and `FOLLOWUP_GAP` (a 10:00 bucket the 13:00 job never reached). A job still running is *deferred*, a job with no run record is *skipped* - neither alerts (the watchdog owns those).
An audit never blocks, re-sends or edits anything, takes no job lock, and leaves a `EMAIL_AUDIT_LAST_<job>` Script Property for the daily report. `showEmailAuditNow()` previews all three without sending or recording. After pasting run `setupOpsAuditTriggers()` once.

**Daily checklist (EO-6, `DailyChecklist.gs`, `GS-019`).** The 16:30 report now ends with a "Daily checklist (A-K)" table: A start of day (the watchdog's view of the job run records), B the Leads tab, C leads dropped with a reason, D no lead without a reason for contact, E the 10:00 emails, F the 13:00 checkpoint, G the silent audits of the 10:00 emails and 13:00 replies, H 17:00 preparation, I 17:00 send and verification (with the 17:00 audit), J bounces and replies, K the end-of-day reconciliation. Each row has a flag and its evidence: **GREEN** done and supported, **AMBER** look at it *or the evidence is missing* (never reported as a failure), **RED** a failure is on record, **GREY** not applicable. A planned or attempted email never counts as done (unfinished = RED). The rows are stored in `Daily_Checklist` (eleven a day, replaced on a same-day re-send). Fail-open both ways: if it cannot be built the report is as before. `showDailyChecklistNow()` previews it. No `setupXxx()`.

**Follow-up tracker (EO-7, `FollowupTracker.gs`, `GS-020`).** The 16:30 report also lists, for the 17:00 buckets of its cycle, where each follow-up stands: Checkpoint 1 (the 10:00 email) and Checkpoint 2 (the 13:00 reply) are each **COMPLETED** (accepted by Gmail, or stamped in `AllIssues_Log`), **NOT_NEEDED** (nothing was left to follow up), **BLOCKED** (a failure, a gate refusal, an *unconfirmed* send or a run that died is on record - Checkpoint 2 is also blocked when Checkpoint 1 did not happen, since there is no 10:00 thread to reply in), **OVERDUE** (30 minutes past its hour with nothing recorded), **DUE** or **FUTURE**. The ledger outranks the log stamp. **Once Checkpoint 1 is NOT_NEEDED (nothing was left after 17:00), Checkpoint 2 is NOT_NEEDED too** whatever the 13:00 records say, unless a 13:00 email really went out (ACCEPTED or a log stamp - then COMPLETED); the 13:00 job only replies to buckets the 10:00 job sent, so its silence used to read as a false OVERDUE (2026-10-11/12; fixed `e8d33f8`, 2026-10-13). A **bounced** 17:00 email marks its row **STOP** (the recipient never received it); a reply is shown but flags nothing. STOP is a status for a human - nothing here changes what the 10:00 and 13:00 jobs send. The report shows a counts table and a red "needing attention" table; the rows are stored in `Followup_Tracker` (one block per report day, replaced on a same-day re-send). If `AllIssues_Log` cannot be read the report says the follow-ups are not tracked (missing evidence). Fail-open; `showFollowupTrackerNow()` previews it; no `setupXxx()`.

**Check it live:** run `showEmailLedgerTodayNow()` (read-only) after a 17:00 run. Both tabs create themselves on the first run after the paste.

**Operating manual** (daily routine, the 16:30 report, flags and severities, the fault-isolation matrix, sample records): `docs/EMAIL_OPS_OPERATING_MANUAL.md`.

**Not live until pasted:** `EmailLedger.gs` (new), `AllIssuesEmailer.gs`, `EmailInfra.gs`, `Tests_EmailLedger.gs` (new), `Tests_Mocks.gs`,
`Tests_RunAll.gs`, `OvernightEmailer.gs`, plus `CycleReport.gs`, `Tests_CycleReport.gs`, `EmailSweep.gs`, `Tests_EmailSweep.gs`, `OpsAudit.gs`, `Tests_OpsAudit.gs`, `DailyChecklist.gs`, `Tests_DailyChecklist.gs`, `FollowupTracker.gs`, `Tests_FollowupTracker.gs`, `StaleLeads.gs` and `Tests_StaleLeads.gs` (new), `EmailLedger.gs`, `CycleReport.gs`, `MovementTracker.gs`, `EmailInfra.gs` and `Tests_EmailInfra.gs`; the ledger and held alerts need no `setupXxx()`, the cycle report needs `setupEmailCycleReportTrigger()` once, the sweep `setupEmailSweepTrigger()` once and the audits `setupOpsAuditTriggers()` once. EO-2 adds nothing new to paste beyond these files (`Incident_Log` creates itself). Every part of the plan is now built; what remains is deployment.

### 4.3.6 Apps Script code audit (2026-10-13) - fixes in the code, live since 2026-10-16 (§4.3.7)

A read-only audit of the whole Apps Script project (report: `docs/_planning/CODE_AUDIT_2026-10-13_APPS_SCRIPT.md`; its `## Status (2026-10-15)` table says, per finding, DONE / PARTIAL / SKIPPED and the commit). The fixes were made on six branches and merged into `master` (`bd27cc2`..`a7d9e12`, follow-up `1f51394`), each with regression tests and a finding-ID comment at the change. **None is live until the changed `.gs` files and their `Tests_*.gs` are pasted** (`docs/STALENESS_TRACKER.md` deploy register lists them); no trigger changed, so no `setupXxx()` re-run is needed. The behaviour changes worth knowing:

- **10:00 / 13:00 (`0e9f31d`, OvernightEmailer):** recovery after fixing an address now finds the re-routed bucket (stand-in matching) and alerts on any target it cannot match (OE-01); a Checkpoint 2 lead with no 10:00 thread alerts (OE-02); silent catches (Overnight_Log append after a send, `followup_sent_at` write) now alert (OE-03/OE-11); an empty leads tab alerts (EI-13); column F of `Lead_Followups` is never written (OE-06); non-ASCII subjects are RFC 2047 encoded in raw MIME (OE-13).
- **17:00 + email infra (`09eb9ca`):** every CH-level report failure alerts, with "re-send by hand" (AI-2/OE-05 - there is still no automatic recovery for CH-level reports); the "already sent today" guard also reads `Email_Ledger` (AI-3); a recovery run no longer re-sends the all-regions "Leads NOT sent" report (AI-1); that report falls back to a plain ops alert if it cannot be sent (EI-1); empty leads tab alerts (EI-13); region lookup is case/spacing-insensitive (EI-8, lookup side only); P&L-head addresses are checked by the config watchdog (EI-11).
- **Email Ops modules (`7ef68d3`):** the 16:30 report covers exactly yesterday 16:30 to today 16:30 even when its trigger fires early (CR-1, it could start the day before yesterday); the sweep keeps a `BOUNCED` status when a bounce search fails (ES-1) and re-checks the row before writing (ES-2/3); a manually ended re-route is not recreated by the next sweep, and addresses match on boundaries (ER-2/ER-3); duplicate ledger plans no longer stay PLANNED forever (EL-1); `Incident_Log`, `Email_Reroutes`, `Daily_Report`, `Daily_Checklist` and `Followup_Tracker` now have 90-day retention, archived to Drive, run by the 16:30 report (EL-6); the manual's flag colours now match the code (DC-2).
- **Snapshot (`2146e13`):** the 7-day `Movement_Log` prune keeps each live lead's newest row however old (MT-01/SL-01 - before, a quiet lead lost its history and its stale date every 7 days); snapshot and prune take a script lock and size the shrink from a fresh read (MT-03); one shared read serves the hash lookup and the SLA_History baseline (MT-04, partial).
- **Logs (`450565a`):** `Daily_RM_Issues` backfills rebuild each lead's latest row as of the cutoff and capture days forward-fill the last known row, in GS and the dashboard twin (DR-01/DR-02); a completion marker (Script Property `DAILY_RM_ISSUE_DONE`) lets a partly written night be completed by a re-run (DR-03); pruned comments are no longer re-logged into `Comment_History` / `Unmatched_Comments_Log` (IH-01/UC-01), and reviewed unmatched comments a human cleared are remembered in the new hidden tab `Unmatched_Comments_Cleared` (`SHEET-026`).
- **Engines (`8ef279d`):** short outcome signal words (`declining`, `broker`, `ringing`) match exactly and `to let` only as a property type, in both runtimes (FE-1..3); text date cells parse like the dashboard's `parseDate` (SE-2); a checkpoint move into "Behind on Today's Calls" is `category_changed`, not `escalated` (SE-1); archive reuse skips trashed Drive files (CO-1); one failing weekly ops check no longer aborts the whole weekly email (OC-1).

Deliberately not done: AI-11, MT-07, MT-08, MT-10, MT-12, OC-2, OA-1, OA-2, OE-09/EI-7, OE-16, DC-1, SE-4, AI-8/10/12/13 (reasons in the status table).

### 4.3.7 Email lifecycle E2E fixes (2026-10-16 IST) - live since 2026-10-16

**Live deploy, 2026-10-16:** the 2026-10-13 audit fixes (§4.3.6) were pasted into the live editor; `runAllTests` there: **3749 passed, 0 failed**. The live end-to-end test `runLiveE2E` (`Tests_E2E_Live.gs`, run by hand only, never part of `runAllTests`) passed **11/11**, with its cleanup verified (`verifyLiveE2ECleanup`). The `docs/STALENESS_TRACKER.md` deploy register is refreshed only from live hashes (`test/match-live-gs.py`), not from this note.

**Fixes after that deploy** (report: `docs/_planning/EMAIL_E2E_COVERAGE_2026-10-16.md` §7-8; tests: `Tests_EmailLifecycleMatrix.gs`). **Not live until `AllIssuesEmailer.gs`, `OvernightEmailer.gs`, `EmailLedger.gs`, `EmailSweep.gs`, `CycleReport.gs`, `DailyChecklist.gs` and the changed `Tests_*.gs` are pasted**; no trigger changed.
- **D1:** a ledger plan write that landed but reported an error left the row PLANNED, and the recovery re-sent the delivered email. The plan now re-reads the ledger tail and finds its rows by `email_id`.
- **D2:** recovery decides per `email_id`. An id with any ACCEPTED, UNCONFIRMED or ATTEMPTING row is never re-sent, even when a stale FAILED copy exists.
- **D4:** the 17:00 and 10:00 ledger rows now record the subject that was sent, so a bounce more than 15 minutes late is attributed. A 13:00 reply's bounce (`Re: <subject>`) is still not counted on the 10:00 row (D3).
- **Cycle window:** the 16:30 report's window is `[start, end)`, so a row at exactly 16:30:00 counts once. The daily checklist's audit window works the same way.
- **UNCONFIRMED rows** keep their `lead_ids_json` (the email may have gone). FAILED and BLOCKED rows still record none.
- **Sweep:** the earliest matching bounce time is recorded, and a recorded earlier time is never replaced by a later one.
- **D5/D6 (fixed after the 6ca53d2 deploy; live 2026-10-16 ~17:24 IST, runAllTests 3999/0):** a same-day manual re-run of the 10:00 or 13:00 job now skips every email whose `Email_Ledger` row today is ATTEMPTING or UNCONFIRMED, and an ACCEPTED one (10:00: unless it now carries a lead it did not; a later Section 2 still goes), like the 17:00 job (AI-3). Each skip is logged and recorded in `Email_Ledger_Exclusions`; the row is left for a human to check. FAILED buckets are still re-sent by a re-run. Files to paste: `OvernightEmailer.gs`, `EmailLedger.gs`, `Tests_EmailLifecycleMatrix.gs`.

### 4.3.8 One 17:00, one 10:00 and one 13:00 email per person for Rajesh Muni / Manisha rathod / Snehil Chhimwal (2026-10-16/17 IST)

- **What:** `ALL_ISSUES_CONSOLIDATED_RECIPIENTS_` (`AllIssuesEmailer.gs`) lists people whose 17:00 All-Issues buckets are combined across regions into ONE email (Futwork-style pseudo-region `Multi-region: <name>`; region bands; regions in the subject). Cc is ONLY Snehil Chhimwal (`ALL_ISSUES_CONSOLIDATED_CC_NAME_`, resolved by name) - no per-region/leadership/P&L-head/`EXTRA_CC_FOR_RM_` Cc. Add or remove a person by editing that list; `RmHierarchy*.gs` untouched.
- **Downstream (10:00/13:00, same day, follow-up commit):** the same people get ONE 10:00 email like everyone else's combined morning email: Section 1 = their overnight leads from ALL regions (each under its real region band), then Section 2 = Checkpoint 1 of the consolidated row. `sendOvernightMorningEmails_` sets their per-region Section 1 buckets aside and re-keys them to `consolidatedRegionKeyGs_`, so the email has one `Overnight_Log` row (thread/To/Cc/subject), one `Email_Ledger` id, and the D5/"already sent today" guards and recovery all treat it as one bucket. The 13:00 job sends ONE reply into that thread (Section 1 follow-up, then Checkpoint 2). To = the person, Cc ONLY Snehil (`consolidatedAllIssuesRecGs_`). Everyone else unchanged.
- **Files to paste:** `OvernightEmailer.gs` (+ `Tests_EmailLifecycleFullCycle.gs`, `Tests_EmailLedger.gs`); `AllIssuesEmailer.gs` changed by one comment only. The 17:00 part (`AllIssuesEmailer.gs`, `EmailInfra.gs`) is live since a21a10c. No trigger change.
- **Snehil Chhimwal (2026-10-17, user request):** added to the list. His buckets are the leads whose chain resolves to him (Rajesh/Manisha personally holding a lead - their `rh` is Snehil); their S1s stay in Rajesh's/Manisha's buckets (each RM lands in exactly one bucket), so nothing is absorbed or double-sent. His own emails: To him, **no Cc** (the configured Cc is himself; `consolidatedAllIssuesRecGs_` skips it by name and by address). **No role label** in any consolidated person's 17:00/10:00/13:00 email (`emailRoleLabelGs_`; his `RM_Hierarchy` row still says "City Lead" and is unchanged - it is Rajesh's/Manisha's reporting chain). Ledger ids keep the role, so they are unchanged. Rajesh's/Manisha's 10:00 subject loses its role qualifier too (only shown for non-A1 roles).
- **What Snehil still gets, unchanged (out of scope):** Cc on Rajesh's and Manisha's consolidated emails; the Futwork email (To him, one per job); ops alerts, "Leads NOT sent" reports, the 16:30 cycle report, bounce re-routes and RM_Hierarchy sync reports (he is the ops address); CH-level reports (to ops + Ashish Ivlekar) - including "Snehil Chhimwal (City Lead) google Leads With Issue ..." when he personally holds a flagged lead (City Lead with a blank chain = top of org), which still shows the role.
- **Paste (2026-10-17):** `AllIssuesEmailer.gs`, `OvernightEmailer.gs`, `Tests_EmailLifecycleFullCycle.gs`. Paste before 17:00 so the next 10:00 reads a consolidated 17:00 row; pasted later, the first 10:00 still sends Section-2-only per-region emails from the old per-region rows (role-less subjects already).
- **CH-level reports, no role (2026-10-17, user request):** the 10:00 (`notifyChLevelLeadsGs_`) and 17:00 (`notifyChLevelIssuesGs_`) CH-level reports drop the role label ("City Lead" etc.) from the subject - the only place it was rendered; HTML/plain bodies never carried it - when a REAL recipient (`chLevelReportRealToGs_`, pre-TEST-MODE-override) is in `CH_REPORT_NO_ROLE_EMAILS_` (`EmailInfra.gs`, = snehil.chhimwal@gmail.com, case-insensitive) via `chLevelReportRoleGs_`. Ledger ids/primaryRole unchanged; other recipients unchanged. Tests: `Tests_AllIssuesEmailer.gs` "CH-level no-role recipient" (mocks empty the list by default). Paste: `EmailInfra.gs`, `AllIssuesEmailer.gs`, `OvernightEmailer.gs`, `Tests_AllIssuesEmailer.gs`, `Tests_Mocks.gs`.

### 4.3.9 SLA rule changes (2026-10-19 IST, user request) - live since 2026-10-19 ~13:53 IST (runAllTests 4165/0)

Three rule changes, made in the Apps Script code, the dashboard JS, the RM Performance eligibility mirrors, the tests and the docs together (§6 pairs):

- **Not Updated** is now only: open lead, at least 3 h since assignment (grace), canonical stage `not updated`. The old second branch ("never connected past the 10-business-minute window", which fired inside the grace whatever the stage text said) is gone - from `computeSlaFlags_` (`SlaEngine.gs`), `enrichLead` (`js/core-lead-model.js`, the `neverConnectedPastWindow` field is removed), and the eligibility mirrors `computeRmPerfEligibilityGs_` / `RM_PERF_RULES_GS_` (`DailyRmIssueLog.gs`) and `RM_PERF_RULES` (`js/core-rm-performance.js`), where Not Updated is now eligible on `pastGrace` alone. `FIRST_CONTACT_SLA_MINUTES_` was removed from `SlaEngine.gs` (nothing else used it); the dashboard's `CONFIG.FIRST_CONTACT_SLA_MINUTES` stays for the dashboard-only "Not Connected in 10 Minutes" card. Effect: a fresh lead that nobody has reached is no longer emailed as Not Updated during its first 3 h, and a never-connected lead whose stage is already past "Not Updated" is no longer Not Updated at all.
- **"Follow-up Overdue" is renamed "No follow up in last 4 hours"** (the rule key `followupOverdue` is unchanged, so stored history keyed by rule stays readable). It now measures from the **later** of the last comment and the last call. The leads data has **no last-call-attempt timestamp column** (`HEADER_ALIASES_` has only `call_attempts` / `call_count` counters), so `last_connect_time` is used as the call time. With neither, the clock runs from assignment, as before. Gates kept: under 48 h, past grace, connected.
- **Behind on Today's Calls**: minimum 3 calls a day (was 5) - `MIN_CALLS_PER_DAY_` and `CONFIG.MIN_CALLS_PER_DAY`, plus every UI/email text that said 5.

**Stored labels.** AllIssues_Log snapshots (and Overnight issue logs) written before today say "Follow-up Overdue", and the checkpoints compare labels. `SlaEngine.gs` now has `LEGACY_ISSUE_LABELS_GS_` + `canonicalIssueLabelGs_`: `computeAllIssuesCheckpointGs_` maps the prior label (and its priority rank) through it, so tomorrow's 10:00 / 13:00 Checkpoint 1/2 read yesterday's "Follow-up Overdue" as the same issue (`still_open`, not `category_changed`), and the checkpoint/13:00 email rows show the new label. `Daily_RM_Issues.issue_label` keeps the old text on old rows; nothing reads that column for logic (readers key on `issue_key`), and the dashboard's Repeat Offenders / Tracking tabs key on rule keys and show the current label. If a label is ever renamed again, add the old text to `LEGACY_ISSUE_LABELS_GS_`.

**Tests:** `Tests_SlaEngine.gs` (new rule cases, legacy-label checkpoint cases), `Tests_DailyRmIssueLog.gs` (eligibility), fixtures in `Tests_AllIssuesEmailer.gs` / `Tests_CycleReport.gs` / `Tests_EmailLedger.gs` (their Not Updated lead now uses the stage text), expected labels in `Tests_EmailLifecycleFullCycle.gs` / `Tests_OvernightEmailer.gs`; `tests/frontend-harness.html` section 2i-a2 is the JS twin. **Paste:** `SlaEngine.gs`, `DailyRmIssueLog.gs`, `AllIssuesEmailer.gs`, `OvernightEmailer.gs`, `FollowupEngine.gs` (comment only) and the changed `Tests_*.gs` files; paste before 17:00 so the 17:00 run and the next morning's checkpoints use the same rules. The dashboard goes live on push (GitHub Pages, §4.4).

### 4.4 GitHub repo access

Push access to `github.com/snehilchhimwal-stack/leads-dashboard` is needed to
change `dashboard.html`/`js/*.js` (the deployed frontend) or to keep this
repo's copies of the `.gs` files in sync with what's actually pasted into the
Apps Script editor. Ask the current repo owner to add the new maintainer as
a collaborator. **GitHub Pages source: "Deploy from a branch", `master` / `/`
(root)** — confirmed 2026-09-10 (see §2); a push to `master` that touches
`dashboard.html` / `js/*.js` is live within a minute or two of the
`pages-build-deployment` run finishing.

---

### 4.3.10 The core issue rules - current reference (as of 2026-10-19 IST)

The ONE place that states the rules the emails and the dashboard apply today (code: `SlaEngine.gs` `computeSlaFlags_` / `ISSUE_PRIORITY_GS_`; twin `js/core-lead-model.js` `enrichLead` / `ISSUE_PRIORITY`; eligibility mirrors `DailyRmIssueLog.gs` `RM_PERF_RULES_GS_` and `js/core-rm-performance.js` `RM_PERF_RULES`). Change all of them together.

**Scope:** `group_source` = `google` AND `source_bucket` = `Non-UTM` or `Search` (`passesGoogleNonUtmSearchGs_`); the lead is **open** (`isOpenLead_`) and has a parseable `lead_assigned_at`. The 17:00 email covers leads assigned in the last 3 calendar days, plus (since 2026-11-18, audit F8) open leads of days 4-7 that are stale, in its stale block only (`ALL_ISSUES_STALE_DAYS_BACK_` = 6, RULE-093 in `GS-001`).

**Constants:** grace `LEAD_GRACE_HOURS_` = 3 h; lifecycle `LEAD_LIFECYCLE_HOURS_` = 48 h; follow-up window `FOLLOWUP_REVIEW_HOURS_` = 4 h; call targets `MIN_CALLS_24H_` = 5 and `MIN_CALLS_48H_` = 10 (since 2026-11-02; `MIN_CALLS_PER_DAY_` = 3 is no longer the rule).

**The five issues, in priority order** (a lead is reported once, under the FIRST that matches):

| # | Issue (key) | Fires when |
|---|---|---|
| 1 | Inactive-RM Lead Added (`inactiveRmNewLead`) | assigned **today** and the RM is inactive (`rm_is_active` = false/no/0/inactive/n). No grace. |
| 2 | Not Updated (`isNotUpdated`) | stage text is still **"Not Updated"** and the lead is >= 3 h old. Nothing else. |
| 3 | No follow up in last 4 hours (`followupOverdue`) | 3-48 h old, connected, and **more than 4 h** since the LATER of the last comment and the last call. There is no call-attempt timestamp column, so `last_connect_time` is the call time; with neither, the clock runs from assignment. |
| 4 | Behind on Today's Calls (`underCalledToday`) | **Since 2026-11-02:** >= 3 h old and the **customer's** calls from every RM together (sum of `call_attempts` over the customer's distinct lead ids; customer = `client_id`, else `lead_id`) are **under 5 within 24 h** of the customer's first assignment, or **under 10 after that**. Built by `indexCustomerCallTotalsGs_` (readLeadsTab_) / `indexCustomerCallTotals` (dashboard). Replaced the per-RM "3 calls today". The dashboard's MERGED customer record (several copies of one customer) is judged on the same current pool - the newest pooled copy's figures, else the primary copy's own - and never on a closed or older copy's counter (`customerCallStampForGroup`, 2026-11-18, audit F4 (3)). |
| 5 | Stuck 48h+ (`stageStuck48h`) | more than 48 h old and still open. |

**Manager left (2026-11-03, RM sync):** a possible leaver who is still somebody's TL/TM/RH/CH is listed at the TOP of the nightly sync email, with each team member's current HR Live chain, EVERY night until the team no longer points to them, and the subject starts with "ACTION NEEDED" (`plan.managersLeft`). Before this it was listed once and then only in the Monday reminder, which is how Sanket Yadav and Sachin Rana were missed. The sync still never moves such a team by itself (the tier cannot be told from HR Live); a person confirms and Claude pins it.

**Hyderabad / leavers (2026-11-13, RM sync):** Cluster Head Zoya Fathima, Loan BDM Angad Yadav and Western S1 Lovkesh Pandey left (user-confirmed, all gone from HR Live). Zoya's team moved to new joiner RH Rahul Attada (HR Live H6608, Hyderabad; CH Mukesh Mishra kept), except Balamurali Sivakumar, who now reports to RH Romen Singh in Bangalore (user; HR Live still shows Rahul Attada). Manager pins gained two optional fields: `team` (the row's team is written too; the pin only matches HR when HR's Team agrees) and `add: true` with `team` + `role` (applyRmHierarchyReassignmentsNow appends the row when the person has none - Rahul Attada's own HR chain is blank, so the nightly sync cannot add him). A pinned CH is no longer required to appear in HR when HR's CH/CL column is blank for that person (`hasCh` on the parsed HR person): that is why the four Bangalore pins (Sangam S, Praveen R, Rahul Singh, Mhd Haseebulla) were listed every night although HR Live matched their TL/RH row by row - those four pins were removed. Seven S1s still on the live tab under Zoya (Maagathoti Adilakshmi, Vadlapudi Divya, G Anand Kumar, G Kumar, Peddapally Shivaji, Tharun Chalumuri, Rajesh Gugulothu) are NOT in HR Live; the user then confirmed six of them left (G Anand Kumar = G Kumar) - leaver pins, rows removed; Peddapally Shivaji is KEPT: it is the leads-sheet name of current Peddapally Veera Shivaji (56 leads, new ones assigned 2026-11-13). Run order after pasting: previewRmHierarchyChangesNow (dry run - both steps in test mode, nothing written, logs what would change and who is refused for open leads), then applyRmHierarchyReassignmentsNow, then removeRmHierarchyLeaversNow.

**Manager_Directory clean-up (2026-11-17):** `removeManagerDirectoryLeaversNow()` removes the rows named in `MANAGER_DIRECTORY_REMOVALS_` (Zoya Fathima - all 2,819 of her CRM leads closed - plus Sanket Yadav and Sachin Rana, added the same day; nobody in RM_Hierarchy reports to any of them). Backup to Drive first; a name still used as anyone's TL/TM/RH/CH is refused; re-runs are no-ops. Her bounced-address reroute (to Mukesh Mishra, until 23 Nov) is ended with the existing `endAllEmailReroutesNow()` (EmailReroute.gs). She stays in RMSYNC_CONFIRMED_LEAVERS_ (it only stops the sync re-adding her).

**RM sync fills blank tiers (2026-11-16, Jay Renavikar):** the nightly sync used to replace only a WRONG manager value, so a TL left blank stayed blank even after HR Live named one (Jay Renavikar's leads went to TM Rahul Poudel although the CRM and, from 16 Nov, HR Live had A1 Nayan Pabale). It now also fills a BLANK tier when HR's chain names a current manager not on the row whose RM_Hierarchy role maps to exactly that tier (A1 -> TL, TM -> TM, RH -> RH, Cluster Head/City Lead -> CH); skipped if two names claim the tier, for a confirmed leaver, or for the person themselves. On 16 Nov the only such row in the whole tab was Jay. Jay Renavikar and the alias Jay Renaviker are also pinned (TL Nayan Pabale, TM Rahul Poudel, CH Sourabh Sareen) so applyRmHierarchyReassignmentsNow sets them at once.

**RM sync compares region and role too (2027-01-02, Harbour):** the nightly sync used to look only at the manager columns of a person who already had a row, so Prajwal Shetty (A1) and three S1s stayed in Central after HR Live moved them to Harbour. It now also writes: a region HR Live gives that is one of ours ("Intern Central" counts as Central), a higher sales role (never a lower one), a stale TL / TM / RH when HR lists several managers and each one's rank is known, and a new row for an intern in one of our regions (S1; S3 in Pre Sales). Only reported: a team that is not one of our regions, a lower role, any Cluster Head difference, and differences on the row of an old spelling. Pinned changes still win. Akash A Ugale is pinned to Harbour (user: leads it) while HR Live says Central.

**Team corrections (2027-01-02, user):** Pune's sourcing team is in region Pune, HR's NRI is our region Dubai (`RMSYNC_REGION_AS_`; standing CH Mukesh Mishra), and Mayur Panjari (Loan) is under Mukesh Mishra. The other Loan rows keep CH Mayur Panjari on purpose: `LOAN_TEAM_CH_NAME_` sends their emails to Mayur alone by that name. The app follows a CH's own CH (`saReadPeople_`), so Mukesh still sees the whole Loan team.

**RM performance: Pre Sales ranked separately (2026-11-16, user request):** `reportRmPerformanceNow()` now prints two rankings - sales RMs (Pre Sales excluded) and Pre Sales RMs - each scored against its OWN peer average (`computeRmPerformanceCohortsGs_`, `isPreSalesRmGs_`). Pre Sales = RM_Hierarchy team "Pre Sales", or anyone whose TL/TM/RH/CH is a Pre Sales-team person (Aarya Sadanam, Commercial, under Manisha rathod). Reason: Pre Sales hand leads on, so the call/follow-up rules hit them at 90-99% and they topped the sales ranking. `loadRmHierarchyAndEmails_` entries now carry `team`. The dashboard's People -> RM Performance / Repeat Offenders ranking is NOT split yet, so the weekly GS-vs-dashboard comparison will differ for Pre Sales names until it is.

**Current RM in the emails (2026-12-30):** every email job reads the leads through `readEmailLeadsGs_` (`EmailInfra.gs`): a lead is listed only for the RM in `crm_assigned_rm`, by the RM / TL app's rule. The dashboard, snapshots and logs read `readLeadsTab_` and keep every claim. A new email must use `readEmailLeadsGs_`. Details: `docs/changes/2026-12-30-current-rm-in-emails.md`.

**Everything read before a lead is judged (2026-12-31, owner):** `readLeadsTab_` counts the comments and call transcripts it read and compares them with the import's `comments_total`, `transcripts_total` and `calls_transcribed` (`leadsReadCheckGs_`, `EmailInfra.gs`); the result is the added column `not_fully_read`. A lead that is short is left out of the emails (`readEmailLeadsGs_`; `leadNotReadGs_` keeps it from counting as resolved) and is listed in the RM / TL app with "Not fully read yet" and no alert, advice or activity; one email a day names these leads. When the import lacks the counts, or more than 5% of the leads are short, everything stops: emails wait as for a late import, the app keeps its last list, and an URGENT email goes out. Both emails go to the ops alert address (Snehil). Calls the CRM never transcribed cannot be read and do not count.

**Moved leads (2026-11-02):** a lead moved to another RM keeps its `lead_id`, and the old RM's row stays in the sheet but stops updating. When one `lead_id` has rows under two or more RMs, only the rows of the RM with the latest `lead_assigned_at` are read (`dropTransferredLeadRowsGs_` in `readLeadsTab_`; `dropTransferredLeadRows` on the dashboard). A tie or an undatable row leaves the lead as it is. **Narrowed 2026-11-03:** most leads under several RMs are worked by all of them (the first version dropped 3,074 rows on its first run, 3 Nov 17:00), so an older copy is now dropped ONLY when its RM is inactive on the sheet (`rm_is_active` false) and the latest holder is active. **One copy per RM (2026-11-02):** the 17:00 and 10:00 emails no longer collapse a customer held by several RMs to one copy; they keep one copy per customer **per RM**, so each RM's own TL/RH gets it. A "Behind on Today's Calls" row says "Customer calls so far (all RMs): n/target" (`customerCallProgressGs_`).

**Stored labels:** rows written before 2026-10-19 say "Follow-up Overdue"; `canonicalIssueLabelGs_` maps that to "No follow up in last 4 hours" wherever a stored label is compared or shown. The 10:00/13:00 checkpoints re-check the same leads; a move into any higher-priority label is "escalated" (until 2026-11-13 a move INTO "Behind on Today's Calls" was exempt - "category changed", never "escalated" - a leftover of the pre-2026-11-02 since-midnight count; removed, audit F5).

**History of these rules:** 2026-09-03 Not Updated no longer gated on < 48 h; 2026-10-19 the never-connected-past-10-minutes branch removed (dashboard keeps its separate "Not Connected in 10 Minutes" card), Follow-up Overdue renamed and re-based on last comment / last call, daily minimum 5 -> 3 (§4.3.9).

### 4.3.11 Lead_Followups filled at 10:00; the 13:00 job no longer waits (2026-12-11, cleanup plan P1)

- **10:00:** after the morning emails go out, every issue lead in them is added to `Lead_Followups` (comments from the RM's own `leads` row; column F `suggested_followup` left blank for a person to type; rows already there are kept). Skipped in TEST MODE. A failure here is logged and never stops the emails.
- **13:00:** adds any lead still missing, reads the tab **once** (no waiting) and always sends. Leads with no typed suggestion go out without one.
- **Fixes (2026-12-11, cleanup plan Phase 6):** B1 - when the 10:00 push updates a row that already has a typed suggestion in column F, it keeps that row's `updated_at` (column G), so the 13:00 caption "(typed Xh ago)" no longer shows an older suggestion as "typed <1h ago" (owner-approved; the caption is the only email text that changes). B2 - the 13:00 "add missing leads" step (`addMissingLeadFollowupsGs_`) writes nothing in TEST MODE, like the 10:00 push.
- **Pending email:** after the 13:00 replies, one email to `OPS_ALERT_EMAIL_` lists those leads by region ("13:00 follow-up: N lead(s) went out without a typed suggestion"). Not sent when every lead had a suggestion, nor by a recovery run.
- Owner-approved email change (2026-12-11). Code: `OvernightEmailer.gs` (`pushMorningLeadsToFollowupsGs_`, `followupSuggestionsPendingLinesGs_`); see `GS-010`.
- **2026-12-12 (user request) - generic-suggestion email replaces the "no typed suggestion" email.** Column F had never been typed in (0 of 1,077 Lead_Followups rows), so the 12-11 email listed every 13:00 lead. Now `followupGenericSuggestionLinesGs_` lists only leads whose AUTOMATIC suggestion was generic, with the reason and the text sent: `overnightFollowupHintGs_` sets `FOLLOWUP_LAST_GENERIC_GS_` (no comment on the lead; a conversation note that does not say what was agreed / gives no status; an unknown stop reason; undated comments with no known outcome).
- **Generic-advice alert after EVERY run (2026-12-12, user request; replaces the 13:00-only versions above):** the scheduled 10:00, 13:00 and 17:00 jobs each run inside `withGenericSuggestionAlertGs_` (FollowupEngine.gs), which collects every lead (company-wide, once per lead + RM) whose automatic suggestion was generic (`FOLLOWUP_LAST_GENERIC_GS_`, recorded by `followupGenericNoteGs_` at each return of `overnightFollowupHintGs_`) and, only if the job finished, sends ONE ops alert: subject "<10:00 overnight|13:00 follow-up|17:00 all-issues>: N lead(s) with NO KEYWORD MATCH, M other generic - review needed"; body one flat list by region (no highlighted section) with the reason, the text sent and every comment (phones masked). Recovery runs (the underscore functions with opts) send no alert. No change to the RMs' email subjects.
- **Better automatic advice (both runtimes):** any rule now adds "N calls dialled but only M logged in the CRM - log the outcome of every call" when call_attempts exceeds the logged call statuses by 2+ (lead 2292257: 10 dialled, 1 logged); the no-comment advice says "No call made yet" or "N calls dialled but nothing logged in the CRM yet" (leads 2294147, 2294105).
- **Every comment, every time:** the undated-data fallback (`legacySingleCommentFollowUpGs_` / `legacySingleCommentFollowUp`) now reads ALL comments in listed order (STOP after the last conversation > last conversation > last no-reach); Comment_History and Unmatched_Comments_Log log EVERY new comment (`ownerCommentEntriesGs_`), not just each lead's newest per run - two comments added between runs were previously one lost. Unmatched classifies only comments from the last `UNMATCHED_COMMENTS_SCAN_DAYS_` (3) days per run. Known limit: the 13:00 reply reads the Leads tab, which refreshes about every 2 hours, so a comment typed minutes before 13:00 may not be in it yet.

## 5. Data the Sheet holds

Beyond the leads tab itself (one fixed tab, named `leads` — see
`TAB_NAME_OVERRIDE` in `Core.gs`), the system reads/writes these tabs:

| Tab | Written by | Read by |
|---|---|---|
| `Movement_Log` | `MovementTracker.gs` (4×/day at 00:00/06:00/12:00/18:00 IST — see §4.3) + optionally the dashboard's on-demand snapshot | Movement tab, RM Timeline tab, `UnmatchedCommentLogger.gs` |
| `SLA_History` | `MovementTracker.gs` (same 4×/day trigger) + the dashboard on refresh | Trend/history views |
| `Lead_Followups` | `OvernightEmailer.gs`'s send paths + the dashboard's Operations "Generate" flow | The follow-up email content itself |
| `Daily_Cohort_History` | `js/sheets-writeback.js` | Tracking tab's cohort comparison |
| `Feature_Usage` | `js/sheets-writeback.js` (`recordComponentUsage`, fire-and-forget — per-tab client-side usage tracking, added 2026-10-03) | `OpsChecklistRunner.gs`'s weekly `checkStaleComponents_` (30-day stale-dashboard-tab check, same date) |
| `Unmatched_Comments_Log` | `UnmatchedCommentLogger.gs` (piggybacks on every `snapshotOpenLeads_` run); pruned (30-day, age-based, independent of `reviewed`) by the same file's `pruneUnmatchedCommentsLog_` since 2026-09-29 | Manual human review — the source for deciding what to add to `OUTCOME_RULES`/`OUTCOME_RULES_GS_` next |
| `RM_Hierarchy`, `Manager_Directory` | `setupRmHierarchy()` (one-time, then manually maintained) | `RmHierarchy.gs`'s recipient routing |
| ~~`Daily_RM_Issues`~~ | **Retired and deleted 2026-12-11** — archived to Drive (`Leads Dashboard Archive/Daily_RM_Issues`) by `retireDailyRmIssuesTabNow()` | Nothing since 2026-09-04 (Repeat Offenders moved to `Movement_Log`, commit 7dc47ae). §9 is history. |
| `Comment_History` | `InteractionHistoryLogger.gs` (piggybacks on every `snapshotOpenLeads_` run); pruned (30-day) by the same file's `pruneCommentHistory_` since 2026-09-29 — was unbounded-by-design before that | `InteractionHistoryLogger.gs` itself (within-run dedup); no dashboard reader — a forward-capture dataset |
| `Send_Log` | `js/sheets-writeback.js` (fire-and-forget, after a dashboard region-email send) | no code reader — a send-audit trail (holds recipient/sender emails) |
| `Region_Recipients` | manually / the dashboard's "Edit region recipients" UI (`js/reports-ui.js`, `localStorage` + this tab) | `EmailInfra.gs` recipient resolution |
| `AllIssues_Log` | `AllIssuesEmailer.gs` (17:00 IST run) | `AllIssuesEmailer.gs` itself (within-run dedup) — a send-audit trail |
| `Overnight_Log` | `OvernightEmailer.gs` (10:00 IST run) | `OvernightEmailer.gs`'s 13:00 follow-up run (same-day thread handoff) — older rows are dead weight |

Full per-tab detail (columns, retention, sensitivity, every reader/writer)
is in `docs/sheets/SHEET-001`..`SHEET-018`; this table is the onboarding
overview.

---

### CH-level (Ops) reports: one email per person per run (2026-11-25)

`sendAllIssuesEmails_` (17:00) and `sendOvernightMorningEmails_` (10:00) open `chLevelBufferStartGs_()` (EmailInfra.gs) before
their region loop and flush it after. `notifyChLevelIssuesGs_` / `notifyChLevelLeadsGs_` then only collect; the flush merges each
person's regions into ONE report (`sendChLevelIssuesReportGs_` / `sendChLevelOvernightReportGs_`), leads grouped by region, the
regions in the subject ("Mukesh Mishra Admin (Bangalore, Hyderabad) Google Leads With Issue ..."). Once-a-day guard and
Email_Ledger still per region (a multi-region row's region is the joined label). A direct call with no open buffer sends at once.
Paired with Coefficient query v4 (Admin-owned leads take the project's region) - see sql/ROLLBACK_2026-11-20.md.

### Team other-source report - Akash A Ugale only (2026-11-25)

`sendTeamOtherSourcesReportsGs_` (end of AllIssuesEmailer.gs) sends ONE extra email per person in `TEAM_OTHER_SOURCES_PEOPLE_GS_`
(only 'Akash A Ugale'), To that person only, after the normal run: at 17:00 (`'issues'`, from `sendAllIssuesEmails_`) his team's
leads with an SLA issue in the 3-day window, at 10:00 (`'overnight'`, from `sendOvernightMorningEmailsBody_`) his team's overnight
leads. Team = the person + rows sharing his email + everyone whose TL/TM/RH chain reaches him (`teamOtherMembersGs_`). Sources =
everything EXCEPT Google Search / Google Non-UTM (`isTeamOtherSourceGs_`). Ledger jobs `teamOther17` / `teamOther10`; once a day
via the CH-report guard (kinds `teamother17` / `teamother10`). At 13:00 (`sendTeamOtherFollowupsGs_`, from
`sendOvernightFollowupEmails_`) a reply goes into the 10:00 thread listing only the leads untouched since 10:00: the 10:00 send stores
each lead's row fingerprint (`teamOtherRowHashGs_`) in script property `TEAM_OTHER_10_<name>`; a lead whose row changed, closed or
reached Opportunity+ counts as handled. All handled -> no reply. Ledger job `teamOther13`. No other email changes. Not run by recovery runs. A person missing
from RM_Hierarchy is skipped (logged); a send failure alerts ops.

### RM daily report - pilot, one Pre Sales RM (2026-12-12)

`RmDailyPilot.gs` (`GS-023`) emails each RM named in script property `RM_PILOT_PEOPLE` their own list of open leads that need action,
every source, in the owner's source order, highest stage first, with the shared Suggested Follow-up; plus Visit / Revisit / HPOP / VC
Done of the last 30 days, read from dated comments. Data: ONLY the `leads` tab (owner decision) - so the RM's leads of the last 7 days.
Due = below Opportunity: the pilot's OWN SLA (`rmPilotSlaFlagsGs_`: calls 2 in 24h / 4 after, leads up to 48h old only, no Stuck 48h+, other shared checks as is); Opportunity+: nothing logged for 24 h. Left out while a CRM follow-up is still to come, unless nothing happened for 7 days (`rmPilotPlannedGs_`, 2027-01-02). Sends at 17:00 / 10:00 / 13:00 through ONE one-time trigger that rebooks itself (`sendRmPilotScheduled`;
start or restart with `setupRmDailyPilotTrigger`); 10:00 and 13:00 follow up on the earlier lists (script property `RM_PILOT_LISTS`). Goes to the ops address as `[PREVIEW]` until script property `RM_PILOT_SEND_TO_RM` = `yes`. Ledger job
`rmPilot`; once per slot (kinds `rmpilot17/10/13`). Stop: `removeRmDailyPilotTrigger()`.

### RM / TL to-do app, Phase 1 (2026-12-29) - built, not live yet

A third part of the system: a web app for RMs and their managers, in `sales-app/`, deployed as its **own** Apps Script project (a web app
exposes every public function of its project, and this backend's send emails). `SalesAppQueue.gs` (`GS-024`, hourly, in the backend) writes
`App_Queue` with the same rules and suggestions as the emails, and `SalesAppKpi.gs` (`GS-025`) saves `App_KPI_Daily`. The app reads
`App_Queue` + `RM_Hierarchy`, shows each person only the RMs at or below them, and adds follow-ups and reminders to `App_Log`. It never
writes to the CRM. The backend also reads `App_Log`: when a manager's 3-hour "Remind team" is over, that manager gets the progress per person by email
(`salesAppReminderMailsGs_`, after the list is built in `emailJobWatchdog`, 2027-01-02). Since 2027-01-02 the list has the leads of **every** team;
who may sign in is opened region by region with the app's script property `SALES_APP_TEAMS`. What to edit for each change, tests and go-live steps: `sales-app/README.md`.

### Project reports - Danube Dubai Event, Vir Codename Opportunity (2026-11-26)

`PROJECT_REPORTS_GS_` (end of AllIssuesEmailer.gs) lists projects with their own To/Cc. For each: 10:00 overnight leads
(`sendProjectReportsGs_('overnight')`, from the 10:00 job), 13:00 reply in that thread with the leads untouched since 10:00
(`sendProjectFollowupsGs_`, from the 13:00 job, same fingerprint check as the team report; morning record in script property
`PROJECT_10_<project>`), 17:00 leads with an SLA issue in the 3-day window, flagged leads only (`sendProjectReportsGs_('issues')`).
Every lead source; project matched case-insensitively on the `project` column. Ledger jobs `project10` / `project13` / `project17`;
once a day via the CH-report guard (region 'project'). Not run by recovery runs. Add or change a project by editing the list.

### Suggested Follow-up: action first, with a deadline and the WhatsApp step (2026-11-25)

`historyDecideGs_` (FollowupEngine.gs) and its twin `historyDecide` (js/core-outcome-engine.js) now write the follow-up as
ACTION FIRST, then one short reason, nothing repeated: "Call again before 12 pm + send WhatsApp. Line was busy on the only call
(24 Nov). Not spoken to yet. No WhatsApp sent yet." The decision rules (stop / spoke-then-silent / never reached / conversation /
requirement-but-no-Opportunity) are unchanged; only the wording is. Deadlines come from `now` in IST (`historySoonGs_` ~2 h
ahead, `historyOtherSlotGs_` the other half of the day); without `now` they read "today". WhatsApp: "+ send WhatsApp" unless one
already went out in the current unanswered streak ("WhatsApp sent 24 Nov, no reply.") or the customer is not on WhatsApp
("use SMS"). The "History: N calls/comments" line is gone; test/check-twin-behaviour.py checks the read count through
`HISTORY_LAST_READ_COUNT` instead. Emails bold the first sentence of a Suggested Follow-up cell (`followupCellHtmlGs_`, EmailInfra.gs).
The no-comment advice (`noCommentFollowUpGs_`) follows the same shape and still contains "No comment added".

## 6. Logic that's duplicated across the two runtimes

Because the browser and Apps Script can't share code, these pairs must be
edited **together**. Each `.gs` file's header comment names exactly which
browser-side construct it ports from (still describing the file as
`js/core.js` in some older comments — that file was later split into the
9 `js/core-*.js` files in §2's table, pure code motion, so the construct
itself hasn't moved logic, just files) — check there before assuming a
one-line fix in one file is complete:

| Concept | Browser | Apps Script |
|---|---|---|
| Full-history follow-up (2026-11-20): reads every dated comment + stage-change notes and decides from the pattern (STOP / unanswered streak since last conversation / never reached / latest conversation + earlier requirement), ends with a "History:" line. Runs first in the suggested follow-up; the single-comment path is only the fallback when no worded, dated comment exists. Intended difference: emails also append preference clauses. Twin-checked by `test/check-twin-behaviour.py` (400 generated histories; also asserts every worded comment is counted and no stage name is quoted). 2nd pass same day: the single-comment reader now runs only for undated legacy data (`legacySingleCommentFollowUp*`), guarded by `test/check-followup-single-path.py` (CI); comments pass through `SPELLING_FIXES*` (98 misspellings mined from live comments) before classification. 2026-11-23: no comment is quoted back - requirement facts (`historyFacts*`) and plain-word outcomes instead; a reached lead whose requirement is known but whose stage is still Not Updated/Suspect gets the "no Opportunity created" advice (rule 0); a stop on a connected call counts as reached. | `historyFollowUp` / `historyDecide` (`js/core-outcome-engine.js`), used by `suggestedFollowUp` | `historyFollowUpGs_` / `historyDecideGs_` (`FollowupEngine.gs`), used by `overnightFollowupHintGs_` |
| Row parsing / header aliases | `HEADER_ALIASES` (`js/core-sheets-fetch.js`) | `HEADER_ALIASES_` (`Core.gs`) |
| Stage / SLA-flag **config** (thresholds, `FUNNEL_ORDER`, stage aliases, closed-stage lists, `ISSUE_PRIORITY` order) | `CONFIG.*` + `ISSUE_PRIORITY` (`js/core-foundation.js`) | `Core.gs` `FUNNEL_ORDER_`/`STAGE_ALIASES_`/`CLOSED_STAGE_*_`/`OPPORTUNITY_STAGE_` + `SlaEngine.gs` `*_` thresholds and `ISSUE_PRIORITY_GS_` — all parity-checked since 2026-11-13 (before that only `FUNNEL_ORDER` was; audit F2) |
| Stage / SLA-flag **logic** | `enrichLead()` (`js/core-lead-model.js`) | `computeSlaFlags_` (`SlaEngine.gs`) |
| Comment classification | `OUTCOME_RULES` / `inferOutcome` (`js/core-outcome-engine.js`) | `OUTCOME_RULES_GS_` / `inferOutcomeGs_` (`FollowupEngine.gs`) |
| Suggested follow-up text | `FOLLOWUP_SUGGESTIONS` (`js/core-outcome-engine.js`) | `FOLLOWUP_SUGGESTIONS_GS_` (`FollowupEngine.gs`) |
| Region normalization | `REGION_GROUP_MAP` / `mainRegionFor` (`js/reports-build.js`) | `REGION_GROUP_MAP_` / `mainRegionForGs_` (`EmailInfra.gs`) |
| **Loan-region override** | `effectiveRegion` (`js/reports-build.js`) | **NO working twin** — a real HIGH finding (`LOGIC_AUDIT.md` Part 4 §4.4 / Part 7 §18; `docs/data-flows/DATA-005`). Loan leads can be mis-attributed on the `.gs` side. |
| RM-performance tuning constants | `RM_PERF_*` (`js/core-rm-performance.js`) | `RM_PERF_*_GS_` (`DailyRmIssueLog.gs`) — must stay numerically identical |
| IST day boundary | `istDateKey` (`js/core-foundation.js`) | `istDayKeyGs_` (`Core.gs`) |
| "Calls so far today" baseline key (added 2026-10-07, email audit F18): per **lead id**, never `client_id` - `call_attempts` is a per-lead counter | `buildTodayCallBaseline` / `lastSnapshotBefore` (`js/tab-movement.js`), `callsTodayFromBaseline` / `lastSnapshotForLead` (`js/core-lead-model.js`), `noCommentFollowUp` (`js/core-outcome-engine.js`) | `_readMovementLogRowsGs_` (`MovementTracker.gs`), `computeSlaFlags_` (`SlaEngine.gs`), the three `lastSnapshotMap[leadId]` lookups in `OvernightEmailer.gs` and the one in `AllIssuesEmailer.gs` - the same scenarios (a sibling lead with a different counter) are asserted in `Tests_SlaEngine.gs` / `Tests_MovementTracker.gs` / the emailer tests and `tests/frontend-harness.html` 2i-b |
| Outgoing-email send-safety gate (added 2026-10-07, email audit P11): address shape, visible-text check, CR/LF-in-subject collapse | `GMAIL_ADDRESS_RE` / `gmailAddressListProblems` / `gmailVisibleText` / `prepareGmailSend` (`js/reports-gmail.js`) | `EMAIL_ADDRESS_RE_` / `emailAddressListProblemsGs_` / `visibleTextOfHtmlGs_` / `prepareOutgoingEmailGs_` (`EmailInfra.gs`) — the two address regex literals are diffed by `check-runtime-parity.py`'s regex-pair check; the functions are kept in parity by hand, backed by the SAME address/visible-text vectors in `tests/frontend-harness.html` 2k and `Tests_EmailInfra.gs`. The browser gate does not check lead ids (the backend one does). |
| Test-mode email override (must be `''` in prod) | `TEST_MODE_OVERRIDE_EMAIL` (`js/reports-ui.js`) | `TEST_MODE_OVERRIDE_EMAIL_` (`EmailInfra.gs`) |
| Tracked dashboard tab roster (added 2026-10-03) | `TRACKED_COMPONENT_IDS` (`js/sheets-writeback.js`) | `TRACKED_COMPONENT_IDS_GS_` (`OpsChecklistRunner.gs`) — the browser side writes `Feature_Usage` rows for exactly these 9 tabs, the Apps Script side judges 30-day staleness against the same list |

(This table mirrors `docs/RELATIONSHIP_MAP.md` §2, which carries the exact
`CFG-`/`RULE-` sub-IDs and `LOGIC_AUDIT.md` Part 4 section for each pair.)

**Run `python3 test/check-runtime-parity.py`** (added 2026-09-21) to diff
the DATA in most of the rows above (keyword lists, weights, region/header
maps, `FUNNEL_ORDER`'s order) directly between the two files, instead of
relying on a session remembering to eyeball both sides after an edit. It
compares the data these rules carry, not the matching algorithm itself
(a `test`/`eligible` function body's logic isn't diffed) — a first real
run found `HEADER_ALIASES` carrying 2 browser-only keys
(`lead_closing_comment`, `project_region`) absent from `HEADER_ALIASES_`,
confirmed intentional (no `.gs` file reads either column) rather than
drift, which is the expected shape of its output: a lead to verify, not
an automatic verdict.

A new comment pattern found via `Unmatched_Comments_Log` (§5) needs a keyword
added to **both** `OUTCOME_RULES` (dashboard) and `OUTCOME_RULES_GS_`
(automatic emails) — adding it to only one means the dashboard and the
automatic emails will classify the same lead differently.

---

## 7. Testing

### 7.1 Apps Script mock test suite (exists today, real, run this before shipping any `.gs` change)

`Tests_Mocks.gs` + one `Tests_<File>.gs` per production file +
`Tests_RunAll.gs`. **Nothing in this suite ever touches your real
spreadsheet or sends a real email** — every run temporarily reassigns the
global `SpreadsheetApp`/`GmailApp`/`Utilities`/`ScriptApp` to in-memory fakes
(`TestMockSpreadsheet_`, `MockGmailApp`, etc.), then restores the real ones
in a `finally` block, same pattern real-world Apps Script testing uses since
there's no official mocking API. See `Tests_Mocks.gs`'s own header for the
full explanation of why this is safe. The only two email addresses that ever
appear anywhere in the suite are `snehil.chhimwal@gmail.com` and its `+test2` /
`+testch` plus-addresses (`TEST_EMAIL_PRIMARY_`/`TEST_EMAIL_SECONDARY_`/`TEST_EMAIL_CH_`) —
no corporate address (the tests override the ops/CH/Futwork/leadership settings with these).

**To run it**: open the Sheet's Apps Script editor, make sure all the
`Tests_*.gs` files are pasted in alongside the production files, select
`runAllTests` (in `Tests_RunAll.gs`) from the function dropdown, click Run,
read the pass/fail summary in the execution log (View → Logs, or the
Executions panel). To check just one file after a targeted change, run its
own `run<File>TestsNow()` function instead (e.g. `runMovementTrackerTestsNow`)
— each file re-does its own setup, so file order never matters and one
file's fixtures can't leak into another's.

**When you add or change a `.gs` function**, add or update the matching
assertion in that file's `Tests_*.gs` — this suite is only as good as its
coverage, and past gaps in this project were closed reactively (see git
history around 2026-08-29) specifically because a change shipped without a
matching test.

**One exception to "one `Tests_<File>.gs` per production file"**:
`Tests_EmailLifecycleFullCycle.gs` (added 2026-09-24), which chains REAL
calls to `sendAllIssuesEmails`/`sendOvernightMorningEmails`/
`sendOvernightFollowupEmails` against ONE shared mock spreadsheet — an
INTEGRATION test across `AllIssuesEmailer.gs` + `OvernightEmailer.gs`, not
a new module's own suite. It has no matching production `.gs` file by
design; `test/check-gs-registration.py` prints one expected false positive
for it, documented in the file's own header comment.

**The snapshot -> baseline -> email -> watchdog chain, end to end (2026-10-07, email audit F18/F23).**
`Tests_EmailLifecycleFullCycle.gs`'s `TestEFC_runSnapshotChain_` runs the REAL `snapshotPeriodic()` against a mock
spreadsheet and lets the real writers feed the real readers - nothing a writer produces is hand-built: capture #1
("yesterday": its rows' `snapshot_at` are moved back a day, the one cell the comparison depends on) -> the REAL 17:00
all-issues job and the REAL 10:00 overnight job read the `Movement_Log` it wrote (two sibling leads of one customer with
different counters, plus controls) -> capture #2 (only changed leads get a row; the baselines stay yesterday's;
`SLA_History`, written after the capture, does not read the run's own fresh rows) -> the prune against rows the snapshot
wrote (one `deleteRows`, archive first) -> the watchdog (clean run / run killed at the limit / budget-starved run / failed
run, each alerted once). The same lead ids (`E101`/`E102`/`E201`/`E301`, plus `E401`/`E402` created today) and the same
expected "behind on today's calls" table are asserted by `tests/frontend-harness.html` section 7, a second real
`fetchAndRender()` fed a `Movement_Log` in the Sheets-API shape (header = `MOVEMENT_LOG_COLUMNS` + `content_hash`, dates as
serial numbers), so the two runtimes are checked against ONE table. 14 + 7 deliberate chain regressions (reader keyed by
the wrong column, today's own capture used as a baseline, dedup removed, prune fast path off, run record never completed,
watchdog not wired, ...) each fail an `E2E` assertion by themselves.

**Run the suite at awkward clock times and zones before trusting a test that uses the real clock.**
`python3 test/run-gs-tests-headless.py --at 2026-10-08T00:00:20+05:30` starts the browser's clock at that moment (it keeps
ticking) and `--tz UTC` sets its local zone (CI runs in UTC; this machine is in IST; the two combine). The first sweep -
13 clock times (just after and just before IST midnight, 01:30, 03:00, 08:59:50, 10:03, 13:01, 17:04, 18:51, a Saturday, a
Sunday just after midnight) and 4 zones - found ONE fixture that was only clean at some hours:
`Tests_OvernightEmailer.gs`'s `midWindow` is 01:00 IST, the overnight window's end (09:00 today) is in the future between
midnight and ~04:30, and a lead younger than the 3 h grace is not flagged, so a P7 assertion failed only in those hours (the
job itself runs at 10:00, so production was never affected). It is now `min(middle of the window, now - 3.5 h)`. After the
fix all 13 times and all 4 zones pass, and no assertion of the e2e reads the IST hour (every offset is >= 24 h, the leads are
> 48 h old at any hour, and the watchdog assertions look only at `snapshotPeriodic` alerts).
**Same bug, two more places (fixed 2026-11-18).** The consolidated-person and City-Lead blocks of
`Tests_EmailLifecycleFullCycle.gs` (added after that sweep) planted their overnight leads at the bare window midpoint, so 4
assertions failed between midnight and ~04:30 IST (seen at 00:00:20 and 02:30). Both now use the same
`min(middle of the window, now - 3.5 h)`. **Any new fixture that plants an overnight lead must use this guard.**
Swept clean at 00:00:20, 01:30, 02:30, 03:45, 04:40, 09:59:50 and 23:59:40 IST and in UTC.

**The first live `runAllTests()` (2026-10-07, 17:54 IST, after the P15/P16 paste) - what it showed.** 14 suites ran
clean on the real platform, including every new F18/F23 test (`Tests_MovementTracker.gs` 224/224, `Tests_SlaEngine.gs`,
`Tests_AllIssuesEmailer.gs`, `Tests_DailyRmIssueLog.gs`, ...), but THREE suites (`EmailInfra`, `OvernightEmailer`,
`EmailLifecycleFullCycle`) threw `ReferenceError: atob is not defined` partway through: `TestOE_decodeRawMime_`
(`Tests_OvernightEmailer.gs`) used `atob()` and `TextDecoder`, which exist in a browser and in the Node CI sandbox (after the
2026-09-24 shim) but NOT in Apps Script. Every local and CI run was green because both runners provide them. Test-only (no
production code touched); fixed with a pure-JavaScript base64 + UTF-8 decoder. **Guard:** `python3 test/check-gs-runtime-globals.py`
flags browser/Node-only globals in any `.gs` file (comments and strings ignored) - it flags the old helper and passes the fixed
tree. A green headless/CI run is therefore not proof the suite runs in the editor; run `runAllTests()` live after a paste and read
the per-suite lines, not only the total.

**Two traps found while building the e2e (keep them in mind for the next one):** (1) `tests/frontend-harness.html` freezes
`Date.now()`, so a wait loop capped with `Date.now() - start < N` can never expire - a FAILING check hangs the whole harness
instead of failing (use an iteration cap; the two wait loops there now do); (2) the baseline maps take snapshots STRICTLY
BEFORE their cutoff and the mock runs fast enough for a capture and a following `new Date()` to land in the same millisecond,
so the e2e takes its map cutoff 5 ms after "now". The same millisecond tie also hit `Tests_MovementTracker.gs` (2026-10-09, F23 slow
run "expected 1, got 2", ~1-5% of runs): `_latestContentHashByKeyGs_` keeps the FIRST of two rows with an identical `snapshot_at`
(strict `>`, same in the browser twin), so two captures of one lead inside a millisecond left a stale "latest hash" and the next
capture re-appended that lead. Production captures are hours apart, so it was a fixture artifact and the production rule was left
alone. Every capture in that file now goes through `capture_`, which waits for the clock to pass the previous capture's end - **a new
test there must call `capture_(...)`, not `snapshotOpenLeads_(...)` directly.** How it was proven (a throwaway wrapper, not in the
repo): the suite run with `Date` quantized to 20 ms makes the tie the norm - without the wait 7 assertions fail, with it none.

**Real gotcha (2026-09-24): the Node CI harness (`test/run-gs-tests.js`)
does not inherit Node's own globals.** `vm.createContext()` builds a
genuinely isolated sandbox — `atob`/`TextDecoder`/`TextEncoder`, used
directly by `TestOE_decodeRawMime_` (`Tests_OvernightEmailer.gs`, added
Step 7 of the two-checkpoint redesign), were simply undefined there, so
every test calling it threw a bare `ReferenceError`. **3 consecutive CI
runs were red with no readable log** (the Actions log-download endpoint
403s for this repo — same gap the "no local Node" note above already
covers) before this was found by directly querying the Actions API's
check-run/job/annotation endpoints (all accessible unauthenticated for a
public repo, unlike the log-download endpoint) to get the failing
step name, then reasoning from there — `test/run-gs-tests-headless.py`
(the local pre-push check) never caught it because it drives a REAL
Chrome browser, where these are real globals. Fixed by forwarding Node
20's own `atob`/`TextDecoder`/`TextEncoder` into the sandbox (no
reimplementation needed). **Lesson for the next browser-only global a
test file reaches for**: it needs adding to `buildSandbox()` in
`test/run-gs-tests.js` too, not just working locally in the headless
Python/Chrome runner — the two harnesses' mock globals are maintained
as two separate files and can drift apart silently, exactly like this.

### 7.2 Dashboard (browser JS) — `tests/frontend-harness.html` (own CI job, blocking)

The persisted browser-JS suite is **`tests/frontend-harness.html`** at the
repo root. It grafts the real `dashboard.html` + every `js/*.js` file into
one page, mocks only the network boundary (the Sheets API read + the OAuth
token pair), runs a fixed synthetic dataset through the real
`fetchAndRender()` pipeline, and asserts on the resulting DOM. Open it in a
browser and read `window.__harnessResults` (or the on-page PASS/FAIL log).
Re-run it after any dashboard-side change, and extend it — add the
assertions in the same commit — rather than hand-verifying in the console.

**In CI as of 2026-09-10** (`t-tf-5ad22d8e4c2e`): `.github/workflows/test.yml`
has a **dedicated `frontend-harness` job** that runs on the **official
Playwright container** (`mcr.microsoft.com/playwright:v1.47.2-jammy` —
chromium + all system libraries + a matching `playwright` npm package are
already in the image, so nothing is downloaded and there is no apt step
to be flaky). It serves the repo over `http.server`, runs the harness
headless via `test/run-frontend-harness.mjs`, and prints `N passed, M
failed` + every failing assertion + the page's console on any failure.
**Blocking** — a real assertion failure fails that job. Confirmed green
(`3675b93`, 59/59). Two problems were fixed getting here: (1) an earlier
bare-runner attempt (`fd59944`) hit a missing-system-libs
`chromium.launch()` at ~28 s — the container has every lib; (2) the
harness's own **clock is now frozen** to a fixed weekday IST-afternoon
instant (top of `tests/frontend-harness.html`) — one assertion (`L011`,
"missed first-contact inside the 3 h grace") counts *working* minutes
(9 AM–7 PM IST) and so only held when the harness happened to run
in-window; this was the long-known "time-of-day flake" (§9.7.2). It is a
separate job so the fast Node/Python `test` job is never gated on a
browser. Locally it runs the same way — serve the repo (`preview_start`
the "dashboard" config), open the page, read `window.__harnessResults`.

**Local preview in the meantime**: `dashboard.html` is a static file — any
local static file server pointed at the repo root works
(no build step, no `npm install`). Open it, sign in against a real (or
test) Sheet, and use the browser console directly.

---

## 8. Where to look when something breaks

- **Dashboard shows wrong/missing data, or a write-back fails**: browser
  DevTools console first — `HEADER_ALIASES` mismatches, OAuth scope/consent
  issues, and Sheets API errors all surface there with the actual API error
  text.
- **`Movement_Log` growing far faster than it should, or the workbook hitting the 10M-cell ceiling**: read `Movement_Log_Runs` (`lead_count_seen` vs `leads_changed`). A healthy run changes a small fraction of the ~10k open leads; **~100% every run means the dedup cannot read the hash column** — usually the header no longer matches the writers' column order (`snapshot_at`, `snapshot_label`, every `SNAPSHOT_COLUMNS_` field, then `content_hash` last). Real incident 2026-09-22 → 09-25: adding `opp_at` made the self-heal append its header *after* `content_hash`, one column off from where every writer puts it, so every capture re-appended every lead (~52k junk rows in two days, then the ceiling crash). Fixed by inserting before `content_hash`, a guard that refuses to write into a misaligned sheet, and regression tests (`GS-008` `EXC-100`); the live header was repaired by swapping the two cells, and the 52,060 junk rows were archived to Drive CSV and deleted by the one-off `removeDedupIncidentRowsNow` (2026-09-25; `GS-008` FN-285). 2026-09-26: the dedup identity was still too coarse — keyed by `client_id`, so one customer's several rows could match only one stored hash and ~2,000 identical rows were re-appended per capture (44-62% of open leads per run even after the header fix); it is now `lead_id|RM` in both runtimes (`GS-008` FN-296, `JS-021` FN-297). Also 2026-09-25: a raw NUL byte in `MovementTracker.gs`'s hash separator became a space when pasted, so live Apps Script and the browser hashed differently — the source now uses the escape `'\u0000'`.
- **An automatic email didn't send, or sent to the wrong people**: Apps
  Script editor → **Executions** (left sidebar) — shows every trigger-fired
  run, its logs, and any thrown error, going back further than the
  in-session `Logger.log` output. `notifyOpsAlertGs_`/`OPS_ALERT_EMAIL_`
  (§4.3) should also have already emailed a failure notice for anything that
  threw inside a guarded path.
- **An automatic email job never ran, died part-way, or ended `Failed` with no alert** (real incident,
  2026-10-02: `sendOvernightFollowupEmails` ended `Failed` after 2 minutes with the platform error "a server
  error occurred", no 13:00 reply went out and no alert arrived). Since the 2026-10-05 email audit: (1) a
  **WATCHDOG** alert from `emailJobWatchdog` (hourly) says which job did not run / did not finish / failed —
  run `showEmailJobRunsNow()` to see the three run records it reads, and `Overnight_Log.followup_result`
  says what the 13:00 job did with each row (blank after 13:30 = never reached); (2) `withRetry_` now
  retries that platform error (§4.3.4 P12); (3) ops alerts retry and fall back to a second send path (P9).
  After fixing the cause, run the job's `…Now` function by hand — its "already sent today" guards stop it
  re-sending what already went out — and the watchdog goes quiet once the run completes.
- **The first 17:00 run on the Email Operations code failed with `Service Spreadsheets timed out while accessing document`** (real incident, 2026-10-10 17:04 IST, `sendAllIssuesEmails` ended `Failed` after 50 s, NO email sent, no `AllIssues_Log` row written). The cloud log shows `Email ledger could not be opened ... timed out`, then `Incident_Log write failed ... timed out`, then the job's own first read of `AllIssues_Log` (`logSheet.getLastRow()`, not wrapped in `withRetry_`) threw the same error: the first run created the new tabs (`Email_Ledger`, `Email_Ledger_Exclusions`, `Incident_Log` - `insertSheet`) in this very large workbook (8,482 leads, a Coefficient MySQL import, tens of tabs), and the spreadsheet service then timed out for the rest of the run. All three tabs DO exist afterwards, so a re-run would not create them again. The 17:00 emails were re-sent by hand at 17:12 (`sendAllIssuesEmails` run from the editor on the user's instruction): 28 bucket emails, 0 failed leads, 102 s, no tab creation needed this time - a plain re-run is the right recovery after a whole-job crash that logged nothing (the "already sent today" guards read `AllIssues_Log`, which was empty). **Fix (2026-10-10, same day):** the jobs' first reads of their log tabs now go through `lastRowRetryGs_` / a retried `ensureAllIssuesLogSheet_`, and `precreateEmailOpsTabsNow()` (`EmailLedger.gs`, `GS-015` FN-433) creates every Email Ops tab ahead of time - run it once by hand at a quiet moment BEFORE the first scheduled run of a new tab's writer. The tabs that still create themselves on first use are `Email_Reroutes` (first bounce), `Daily_Report`, `Daily_Checklist` and `Followup_Tracker` (first 16:30 report - fail-open, but the stall can hit whatever runs next).
- **WATCHDOG: `snapshotPeriodic` "skipped work to stay inside its time limit"** (real incident, 2026-10-14 06:08 IST: finished in 946 s, skipped the four maintenance steps): not an error and no data was lost - the core capture is always done first and the skipped steps are idempotent. Read `Movement_Log_Runs` (`phase_s` shows where each run's time went, with the core capture split into read / hash lookup / hashing / append) and the run's `[timing]` log. A slow platform multiplies the per-lead work (§4.3.4 P19 has the numbers); since 2026-10-14 the loops make no service calls and a skipped maintenance step is OWED and done first by the next run, and the watchdog only speaks up when a data step was skipped or maintenance has waited 2 runs / 12 h. If it does speak up repeatedly, the platform is running slowly for hours: run `benchmarkSnapshotCostNow()` for the per-call latency and look at the other jobs' durations in Executions (the 10:00 email job took 356 s that morning against 155 s the day before).
- **WATCHDOG: `snapshotPeriodic` "did not finish"** does not necessarily mean the platform's 30-minute hard
  kill — `snapshotPeriodic`'s own try/catch (`MovementTracker.gs`) is supposed to write `status: 'failed'`
  (with the real error) to its run record before re-throwing, so the watchdog only ever reports "stuck"
  (never finished) when something bypassed that catch entirely. Real incident, 2026-10-09 18:51 IST: the
  Executions list showed `snapshotPeriodic` ended after **1,360s (~22.7 min — under the 30-minute limit)**
  with status **Failed**, cloud log `"We're sorry, the JavaScript engine reported an unexpected error. Error
  code INTERNAL."`, ~21 minutes after the last `[timing]` line (`hash lookup read at 66s`) and before the
  next one (`core capture: … appended`) ever printed — i.e. it crashed mid-loop inside the per-lead
  content-hash computation (`_leadContentHashGs_`'s `Utilities.computeDigest(SHA_256, …)` call, once per
  lead — 8,430 leads this run), not during any of the Oct-7-added optional/prune phases. This is a known,
  occasional Apps Script platform reliability fault with `Utilities.computeDigest()` under heavy
  single-execution call volume — not a bug in this project's logic, and not something the Oct-7 time-budget
  fix (§9, `SNAPSHOT_OPTIONAL_PHASE_DEADLINE_SECONDS_`) could have prevented, since the crash happened in the
  UNCONDITIONAL core-capture phase before that budget check is ever reached. A platform-level "Error code
  INTERNAL" crash is NOT a normal thrown JS error — it does not reliably unwind through a script's own
  try/catch, which is exactly why the run record stayed `running` instead of updating to `failed`. No data
  was lost (the whole `out` array is written in one `setValues()` call only after the per-lead loop
  completes, so a mid-loop crash writes nothing — no partial/corrupt rows) and no manual action was actually
  required: the next scheduled run (Oct 10, 00:18 IST, ~5.5h later) captured normally and the watchdog's own
  "stuck" marker was superseded by that run's own `completed` record. Only 1 of ~11 `snapshotPeriodic` runs
  in the surrounding 48h window hit this — treat a single occurrence as expected occasional platform noise,
  not a regression, unless it starts recurring.
- **Recipient routing looks wrong** (an issue email went to the wrong
  manager, or fell back to a generic address): check `RM_Hierarchy` /
  `Manager_Directory` sheet tabs for a blank/stale email against that RM's
  actual current manager, and confirm `RmHierarchy.private.gs` is present
  and current in the Apps Script project (§4.3) — a missing or stale entry
  there is the most common cause.
- **A real RM/team with real leads has NO row in `RM_Hierarchy` at all**
  (not stale — just never added, e.g. a team that never appears in any HR
  export this project refreshes from): real incident, 2026-10-01 — the
  Pre Sales team (7 people, 25-498 leads each) went unnoticed this way.
  `auditUnresolvedRmsNow()` now runs automatically at the end of every
  `rebuildRmHierarchy()` call (§4.3.2) and logs any such gap — check the
  execution log from the last rebuild first. A lead naming an unresolved
  RM still routes safely to the `Region_Recipients`/CH-level fallback in
  the meantime (never silently dropped), it just doesn't reach that RM's
  actual manager.
- **A real RM comment produced a generic/wrong Suggested Follow-up**: check
  `Unmatched_Comments_Log` — if the exact phrasing shows up there, the
  keyword engine genuinely doesn't recognize it yet; that's the signal to
  add a rule per §6, not a bug to chase elsewhere.
- **`Unmatched_Comments_Log` has thousands of exact-duplicate rows** (the
  same `lead_id`+comment repeating across many capture dates): this was a
  real, confirmed bug from this file's creation through 2026-09-03 — the
  de-dup check compared `comment_at` as a string, but Sheets silently
  converts that "yyyy-MM-dd HH:mm"-shaped string into a real Date-typed
  cell on write, so the read-back never matched and every still-open
  comment got re-logged on every 6-hourly run forever. Fixed in
  `UnmatchedCommentLogger.gs`'s `scanUnmatchedCommentsGs_` (reformats a
  Date-typed `comment_at` cell back to the write-side string format before
  comparing — same "date column silently became a Date" handling already
  used for `Daily_RM_Issues`/`Overnight_Log`/`Movement_Log` elsewhere in
  this project). The existing test suite's mock sheet never simulated this
  real Sheets behavior, so it stayed green the whole time — a real
  regression test for it (writing a literal `Date` object into the mock,
  the same shape a real sheet hands back) was added to
  `Tests_UnmatchedCommentLogger.gs`. Run `dedupeUnmatchedCommentsNow()`
  ONCE, after syncing the fix to the live Apps Script project, to collapse
  the backlog this bug produced (keeps one row per genuinely unique
  comment, preferring a reviewed duplicate over an unreviewed one so no
  review work is lost).
- **A night's Daily_RM_Issues capture looks missing** (Repeat Offenders shows
  suspiciously little for a day you'd expect data): check Apps Script
  Executions for `captureDailyRmIssues` around 22:50 IST that night — a real
  2026-09-01 incident had it run for ~475s (platform-reported duration) and
  write zero rows, with no crash alert to explain why. If a specific night is
  confirmed missing, run `backfillOneDayFromMovementLogNow('YYYY-MM-DD')`
  (no argument defaults to yesterday) to recover it from Movement_Log — see
  §9.
- **AllIssuesEmailer's 17:00 send looks unusually slow**: check Executions
  for `sendAllIssuesEmails` — as of 2026-09-02 it logs `[timing]` markers
  after each preliminary read, after each region, and a final summary
  (elapsed + bucket count), specifically so a slow run is diagnosable
  without guesswork. A real incident had a normal ~few-minute run balloon to
  ~50 minutes; root cause was `withSendRetry_`'s "Not found" retry (a Gmail
  createDraft()/send() eventual-consistency race) using a rate-limit-sized
  backoff for a millisecond-scale timing issue — since fixed to a flat
  400ms for that specific error (EmailInfra.gs).
- **A lead reads as still stuck on an issue it's clearly already past**
  (e.g. shown "in Follow-up" despite being an Opportunity, or "Not
  Connected" despite a logged call): almost always `Lead_Followups`
  staleness, not a classification bug — check that sheet's `updated_at`
  column (G) for the lead in question before assuming
  `isOppOrAbove`/`computeSlaFlags_` is wrong. Real incident, lead
  2229674, reported 2026-09-09: live inspection confirmed the dashboard's
  own current classification was already correct (`current_stage`
  mapped cleanly, every SLA flag `false`) — the stale read was a
  `Lead_Followups` row written ~19h earlier by a Generate cycle that ran
  before the lead progressed. `Lead_Followups` is only rewritten by a
  full Generate or refreshed per-lead by `sendOvernightFollowupEmails`
  (13:00 IST) for a lead still matching its ORIGINAL flagged issue — once
  a lead resolves, nothing touches its row again until the next full
  Generate. The investigation did surface one real, separate, latent
  gap while ruling out the classification-bug hypothesis (`isOppOrAbove`
  lacked a closing-reason fallback its sibling `isBookingLead` already
  had) — fixed the same day, but confirmed NOT the cause of this specific
  incident. Full consumer map, the two visibility fixes (conditional
  formatting on the sheet, an age caption in the 1pm email), and the
  freshness-policy decision: `LEAD_FOLLOWUPS_STALENESS.md` (repo root).
- **`Movement_Log` held corrupted rows for 9–11 Sep 2026** (a restore from
  a prior catastrophic-data-loss incident — see the `movement-log-prune-safety-fix`
  merge, 2026-09-12 — brought back rows that broke the "most recent
  content-hash per lead" dedup lookup's assumption of chronological row
  order, causing every subsequent capture to write 4,600–6,500 rows
  instead of only genuinely changed leads). Fixed 2026-09-17 by the one-off
  `removeEarlyCorruptedMovementLogDataNow()` (`MovementTracker.gs`), which backed up
  then dropped every row before 12 Sep 2026 IST; it was removed on 2026-12-11
  (cleanup plan Phase 5, code in git tag `backup/pre-phase5-2026-12-11`). If a
  similar restore ever breaks the order again, write a new guarded one-off on the
  same pattern (archive the rows to Drive first via `archiveRowsToDriveCsv_`), then
  re-check per-snapshot row counts to confirm dedup recovered (should drop back
  toward only-changed-leads volume, not a near-full-table rewrite every run).
- **A CH-level "backstop" issue email CC's people it shouldn't** (subject
  prefixed `(Unmatched RMs (backstop))` — the specific case of an RM
  matching NEITHER `RM_Hierarchy` NOR `Region_Recipients` at all): this
  was a real, confirmed bug through 2026-09-24 — reported by a maintainer
  off a real "(Unmatched RMs (backstop)) Navi Mumbai Google Overnight
  Leads" email that CC'd the two leadership addresses
  (`ALWAYS_CC_EMAILS_` — Ashish Kukreja / Saurabh Mishra). Fixed in
  `EmailInfra.gs`'s `resolveRecipientEmailsForRegion_` — this ONE branch
  no longer adds that CC, matching the sibling CH-level backstop
  (`notifyChLevelLeadsGs_`/`notifyChLevelIssuesGs_`, used when someone
  personally holds a lead with nobody below them), which already
  deliberately excludes leadership from this class of email. The
  DIFFERENT "Unmatched RMs" legacy `Region_Recipients` fallback (a
  human HAS configured an address for that region) still CC's leadership,
  unchanged — only the total-backstop case was wrong. See §4.3's own
  `ALWAYS_CC_EMAILS_` row.
- **A "Futwork" RM's leads reach someone other than Snehil** (the RM's name
  contains "Futwork", e.g. "Kajal Futwork"): by rule they go ONLY to
  `FUTWORK_ROUTE_EMAIL_` (`EmailInfra.gs`), as ONE `Futwork` email per job across all regions (regions spelled out at the top, each its own band; grouping key `FUTWORK_REGION_KEY_`).
  Before 2026-09-25 they fell into the "Unmatched RMs (backstop)" email to
  `CH_LEVEL_EMAIL_` because they aren't in `RM_Hierarchy`. If one still
  lands elsewhere, check that the live `EmailInfra.gs` has been re-pasted
  (a `.gs` edit isn't live until then), and remember Section 2 / 13:00
  follow-ups reuse the recipient STORED at 17:00, so rows logged before the
  rule was live keep their old routing.
- **A test run made the real send skip, or emailed the wrong people**
  (2026-09-24/25 incident, from the Step 10 live verification): with
  `TEST_MODE_OVERRIDE_EMAIL_` set, a live `sendAllIssuesEmails` run wrote
  real-looking `AllIssues_Log` rows (recipient = the tester), so that
  afternoon's real 17:00 run skipped every region (managers never got the
  report) and the next morning's Checkpoint 1 — which reuses the STORED
  17:00 recipient, never re-resolved — went to the tester instead of the
  managers (9 of 26 digests). Also found: the CH-level reports and a
  Section-2-only bucket ignored TEST MODE entirely and used real addresses.
  Fixed 2026-09-25: TEST MODE now writes NO production state
  (`writeUnlessTestModeGs_` — `AllIssues_Log`/`Overnight_Log` rows,
  checkpoint1/2, `followup_sent_at`), bypasses the region/follow-up
  idempotency guards so a test is repeatable, routes EVERY send (CH-level via
  `chLevelReportToGs_`, and Section-2-only) to the tester, and tags the
  digest subject `[TEST MODE]`. Limits: a TEST MODE 10:00 only sees Section 2
  for rows the real run hasn't already checkpointed, and the 13:00 job's
  `Lead_Followups` push still happens (an idempotent upsert). If polluted
  rows ever recur, delete that day's `AllIssues_Log` rows from the sheet
  (archive them to Drive first). The 28 rows of the 2026-09-24 test run were removed
  on 2026-09-26 by the guarded one-off `removeTestModeAllIssuesRowsNow` (`AllIssuesEmailer.gs`;
  removed 2026-12-11, its code is in git tag `backup/pre-phase5-2026-12-11` if a
  similar tool is ever needed; archive: Drive `Leads Dashboard Archive/AllIssues_Log`).
- **The 13:00 follow-up crashed after only a few buckets** (2026-09-25,
  alert "sendOvernightFollowupEmails crashed — NO 1pm follow-up emails were
  sent", error "Your input contains more than the maximum of 50000
  characters in a single cell"): a Checkpoint 2 write of ~81,000 characters
  (9 test rows sharing one recipient, each already holding the full merged
  list, re-merged into 9 copies). Sheets reports a bad write on the NEXT
  sheet call, which was outside the try/catch around the write, so one
  bucket aborted the whole run — only the 3 buckets before it got a
  follow-up. Fixed: the merges are de-duplicated by `lead_id`;
  `writeUnlessTestModeGs_` flushes inside the guarded write; every JSON
  log-cell write is capped (`jsonForCellGs_`, 45,000 chars, ops alert on
  truncation); and the 10:00/13:00 loops isolate a throwing bucket (reported,
  the rest still send). Recovery for a missed 13:00: delete any polluted
  rows first, then re-run `sendOvernightFollowupEmails()` — buckets that
  already have `followup_sent_at` are skipped.
- **This whole §8 list is reactive** — real incidents, found after the
  fact. `OPS_CHECKLIST.md` (repo root, added 2026-09-09) is the proactive
  counterpart: periodic checks for RM-hierarchy gaps, `Manager_Directory`
  email gaps, `Movement_Log` capture freshness, and worst-performer
  methodology drift between `js/core-rm-performance.js` and
  `DailyRmIssueLog.gs` — the class of silent, slow-drifting gap that tends
  to surface HERE only once it's already caused a real symptom. Five of
  its checks now also run unattended, weekly (RM-hierarchy gaps,
  `Manager_Directory` email gaps, `Movement_Log` freshness, the workbook
  cell budget, and — added 2026-10-03 — a 30-day stale-dashboard-tab
  check) — see `OpsChecklistRunner.gs` in §4.3's trigger table below.
  `LEAD_FOLLOWUPS_STALENESS.md` is the same idea for one specific sheet —
  see the bullet just above.

---

## 9. Repeat Offenders (the Daily_RM_Issues subsystem)

Added 2026-09-01, iterated heavily that day and the next, and **redesigned
2026-09-04** — the ranking changed from "Avg Flagged" to the composite
RM-performance score (§9.7; §9.1 has the current summary). This is the
newest, least battle-tested part of the system — read this section before
changing anything under it.

### 9.1 What it is and why

Operations (§1) shows the 5 SLA checks against the CURRENT live sheet —
it can't tell you whether a lead's problem is a one-off or the same lead
breaking rules night after night. `DailyRmIssueLog.gs` exists to answer
that: every night at 22:50 IST, `captureDailyRmIssues` scans **every
currently open lead in the whole company** (deliberately unscoped by
date or region — see its own header comment) and writes one row per
lead currently flagged for any of the 5 SLA checks into `Daily_RM_Issues`.

**How the tab ranks (post the §9.7 redesign, shipped 2026-09-04).** The
Repeat Offenders tab (`js/tab-repeat-offenders.js` + `js/core-rm-performance.js`
`computeRmPerformance`) no longer uses "Avg Flagged" (instances ÷ flagged
leads — see §9.7 for why that had no real denominator). It now ranks by a
**severity-weighted, workload-adjusted composite score**: for each of the
4 *scored* rules (Not Updated / No follow up in last 4 hours ("Follow-up Overdue" until 2026-10-19) / Behind on Today's
Calls / Stuck 48h+ — "Inactive-RM Lead Added" is a routing issue, never
scored), the RM's violation-day rate over their **eligible book** (every
distinct lead eligible for that rule in the range, not just the flagged
ones) is shrunk toward the peer average — `shrunkRate = n/(n+8)·rawRate +
8/(n+8)·peerRate`, `RM_PERF_SHRINKAGE_K = 8` — so a tiny sample can't
dominate. The weighted sum across the 4 rules is the **Score**, shown
against the peer composite; a row is classified **Below Expectations** /
**Watch — concentrated** / **On Track** / **Insufficient Data** (< 5
distinct eligible leads). RM / Region / A1-TM / RH are **four independent
computations**, each with its own peer population — none is rolled up by
averaging another level. The eligible-population and instance counts are
reconstructed from `Movement_Log` (`reconstructRmPerformanceObservations`),
**not** read back from `Daily_RM_Issues` (which only holds flagged rows).

### 9.2 A real scale/reliability gotcha

Because the nightly scan is unscoped, `Daily_RM_Issues` grows by
**tens of thousands of rows per night** (one real capture alone produced
~26,660 rows) — this is by design, not a leak, but it means every
capture run genuinely does a lot of work: a full read of the leads tab,
a full read of `Movement_Log` (the largest sheet in the project), and
one very large write. A real 2026-09-01 incident: that night's
`captureDailyRmIssues` execution ran for ~475s (Executions log) but
wrote **zero rows**, with no crash alert — the leading theory is a
single oversized `setValues()` write failing non-transiently, though
this was never definitively confirmed from the Executions log alone (no
error text was shared). `backfillOneDayFromMovementLogNow()` (below)
exists to recover from exactly this after the fact, and writes in
5,000-row chunks instead of one call, so a future recovery run loses at
most one chunk instead of the whole night.

**2026-09 fix**: `captureDailyRmIssues_` itself (the actual 22:50
trigger, not just the recovery tool) now writes its nightly rows in the
same 5,000-row (`BACKFILL_CHUNK_SIZE_`) chunks, rather than one
unbounded `setValues()` call — so the class of incident above should now
fail (if it ever recurs) at a specific chunk, losing only the rows after
it, not the entire night. Covered by a dedicated test
(`Tests_DailyRmIssueLog.gs`) that runs a 10,037-row capture (2 full
chunks + a partial one) and checks both chunk boundaries for an
off-by-one.

**2026-09-06 incident — the workbook's 10,000,000-cell ceiling, hit for
real**: `captureDailyRmIssues` crashed with `Exception: This action
would increase the number of cells in the workbook above the limit of
10000000 cells`, thrown from the chunked write itself
(`DailyRmIssueLog.gs:169` at the time). Root cause: `Daily_RM_Issues` had
**no retention at all** from the day it shipped (2026-09-01) until this
fix — every night's ~26,660 rows (see above) were appended forever,
unlike every other log tab in this project (`Movement_Log` has had
`pruneMovementLog_` since before this table existed). This is the exact
same failure class Movement_Log itself hit before `pruneMovementLog_` was
built — see that function's own comment in `MovementTracker.gs` for the
underlying mechanism (Google Sheets' 10M-cell cap is on the workbook's
*declared grid size*, summed across every tab, not on cells holding real
content — `clearContent()` alone never shrinks it back down, only
`deleteRows()` does).

**Fix**: `pruneDailyRmIssueLog_()` (`DailyRmIssueLog.gs`), same
rewrite-and-shrink approach as `pruneMovementLog_`, at a **7-day**
retention (`DAILY_RM_ISSUE_LOG_RETENTION_DAYS_`) — deliberately matching
`MOVEMENT_LOG_RETENTION_DAYS` rather than something longer: at ~26,660
rows/night x 13 columns, even 7 days is ~2.4M cells, and Movement_Log
alone already uses ~5.6M cells at its own 7-day retention — the two
tables together were already most of the 10M budget before this fix, and
nothing in this codebase actually reads `Daily_RM_Issues` back
programmatically (`reportRmPerformanceNow` deliberately reconstructs from
`Movement_Log` instead — see §9.3 below), so there was no reason to
gamble on a longer window. **Pruning runs BEFORE the nightly write, not
after** — the opposite order from `pruneMovementLog_`, and deliberately
so: once a sheet is already over the ceiling, an *after*-write prune can
never self-heal, because the write itself throws before pruning is ever
reached (this is precisely what happened here). A one-off manual recovery
function, `pruneDailyRmIssueLogNow()`, exists for exactly this situation
— same pattern as `pruneMovementLogNow()` — run it once from the Apps
Script editor's function dropdown to free capacity immediately if this
error ever resurfaces before the next scheduled capture. **This fix must
still be manually pasted into the live Apps Script project** (per
`CLAUDE.md`'s top gotcha — a `.gs` edit in this repo is not live until
copied over the matching file in Extensions → Apps Script and saved) —
but **no `setupXxx()` re-run is needed** for this specific change, since
it only changes what `captureDailyRmIssues_` does internally the next
time its existing trigger fires, not the trigger's own schedule. Tonight's
missed capture (2026-09-06) can still be recovered via
`backfillOneDayFromMovementLogNow('2026-09-06')` as long as
`Movement_Log`'s 7-day retention still covers that date.

**2026-09-24 incident — third occurrence, and why pruning order matters
across BOTH logs**: `captureDailyRmIssues` crashed again (22:53 IST,
`DailyRmIssueLog.gs`'s `pruneDailyRmIssueLog_` → `insertRowsAfter`, the
"grow to fit tonight" step added in the 2026-09-19 fix — it fails there BY
DESIGN when the workbook has no budget left, rather than mid-write). The
real cause was elsewhere: `snapshotOpenLeads_` (`MovementTracker.gs`)
writes new `Movement_Log` rows FIRST and prunes AFTER, and `snapshotPeriodic`
had been failing/timing out (Executions: last clean run 2026-09-23 12:44,
then 6 failures + a 30-minute timeout), so `Movement_Log` — the largest tab
— was likely going unpruned and the shared 10M budget kept shrinking. Same
"an after-write prune can't self-heal" trap as §9.2 above, in the other log.
**Fix**: `captureDailyRmIssues_` now calls `pruneMovementLog_` up front —
after the idempotency guard (a double-fire stays cheap), before the company
scan — in a try/catch so a failing prune never blocks tonight's capture.
**Known limits**: (1) it only frees space if `Movement_Log`
has rows older than its 7-day retention — `pruneMovementLog_` returns early,
touching nothing, when none are stale, so an over-allocated grid within
retention is not shrunk; (2) `snapshotOpenLeads_` itself still writes before
it prunes (moving it needs an incoming-row-count sizing step like
`pruneDailyRmIssueLog_`'s, since one run can write more than the 5000-row
headroom); (3) nothing caps the workbook's steady-state size — the durable
fix would be a separate log spreadsheet (not built; a real architectural
change, not a follow-up-sized item). Recovery if it recurs: `pruneMovementLogNow()`
then `pruneDailyRmIssueLogNow()` from the editor. Like every `.gs` change this
must be pasted into the live Apps Script project; no `setupXxx()` re-run
needed (no trigger changed).

**2026-09-28 follow-up — advance warning, not a capacity fix**:
`snapshotOpenLeads_` now also prunes right after its own write (closing
half of limit (2) above — it still writes before pruning, but no longer
*only* relies on the next `snapshotPeriodic` run to catch up), and the
Monday `[Ops Checklist]` email (`GS-009`) now reports the whole workbook's
declared cell usage every week — `computeWorkbookCellUsageGs_`/
`reportWorkbookCellUsageNow()` (`Core.gs`) sum `getMaxRows()*getMaxColumns()`
across every tab, WARN at 70% of the 10M ceiling, CRITICAL at 85% (naming
the top 3 tabs and, at CRITICAL, the exact recovery functions to run). This
gives days of lead time instead of finding out via a crash — it does not
reduce the workbook's actual steady-state size, so limit (3) is still open.

### 9.3 Utility functions (console-callable, `DailyRmIssueLog.gs`)

| Function | What it does |
|---|---|
| `captureDailyRmIssuesNow()` | Runs tonight's capture immediately (same logic the 22:50 trigger runs). Idempotent per IST day — a second run the same day does nothing. |
| `backfillDailyRmIssuesFromMovementLogNow()` | Reconstructs **every** day `Movement_Log` still retains (up to 7 days) that `Daily_RM_Issues` doesn't already have rows for, using each day's latest snapshot as a stand-in for the missed 22:50 capture. One combined write across all days found. |
| `backfillOneDayFromMovementLogNow(dayKey?)` | Added 2026-09-02, in response to the incident in §9.2. Same idea, but scoped to exactly **one** day — no argument defaults to yesterday. Lower blast radius than the multi-day version, and writes in chunks (see §9.2). This is the one to reach for after confirming a specific night is missing. |
| `repairDailyRmIssuesMissingFieldsNow()` | One-off repair for rows written before `TL`/`group_source`/`source_bucket`/`lead_assigned_at` existed in the schema — backfills them from `Movement_Log` by matching `lead_id` and nearest timestamp. Safe to re-run; leaves already-complete rows untouched. |
| `reportRmPerformanceNow()` | Logs a quick RM leaderboard straight to the Apps Script console — a lighter-weight sanity check than opening the dashboard. (Renamed from `reportRepeatOffenderRmsNow()` in the §9.7 redesign.) |

### 9.3.1 The lead-count denominator — "Unique Leads" (history)

**Current state (post §9.7 redesign):** the tab shows **one** count per
row — **Unique Leads**: the exact number of distinct leads eligible for
at least one *scored* SLA rule in the current range/filters — this
group's real book, computed inside `computeRmPerformance`
(`js/core-rm-performance.js`) from the reconstructed `Movement_Log`
observations. It is the denominator every rate in the Score column is
taken over. The old separate **Flagged Leads** / **Total Leads** columns
and the helpers behind them (`aggregateRepeatOffenders`,
`totalLeadsByKey`) were **removed** in the 2026-09-04 redesign — a single
"eligible book" count replaced both.

**Why this history still matters** (the lessons carried forward into the
current column):

- **A raw denominator is essential.** The whole reason "Total Leads" was
  added on 2026-09-03 — a PDF per-RM count that "looked too high" turned
  out correct, but there was no honest book to read it against — is
  exactly what "Avg Flagged" lacked and what the composite Score now
  builds in.
- **Count from `Movement_Log`, not the live `leads` tab.** The first cut
  (2026-09-03) used `allParsedLeads` (the live tab), which only ever
  holds currently-OPEN leads, so it silently missed every lead that had
  since closed. `snapshotOpenLeads_` (`MovementTracker.gs`) captures
  "every lead… open or closed", so the count survives a lead closing.
  `computeRmPerformance` still reconstructs from `Movement_Log` for the
  same reason.
- **Known limitation, unchanged:** `Movement_Log` is pruned to a 7-day
  rolling window (`MOVEMENT_LOG_RETENTION_DAYS`) — a lead closed **and**
  aged out past that window is not counted. Yesterday / Last 7 Days /
  This Week are within it; a Custom or All-time range reaching further
  back can undercount. Same category as §9.4's date-basis gotcha.

Wiring note (still current): `renderRepeatOffenders()` needs the
`Movement_Log` data, so `core-fetch-and-render.js` threads the SAME
in-flight `fetchMovementLog()` promise into Repeat Offenders' own
`Promise.all` — a promise takes multiple `.then()` subscribers, so this
adds no second network call.

### 9.4 The Time-range filter's date-basis split (dashboard side) — read before touching `js/tab-repeat-offenders.js`

The Repeat Offenders tab has its own Time range dropdown (Yesterday /
This Week / Last 7 Days / From when history began / Custom range — no
"Today", since capture only happens once, late at night). This dropdown
does **not** use one consistent date field — and that's deliberate,
learned the hard way from two real, contradictory bug reports the same
day:

- **Yesterday / Custom range** match on `leadAssignedDateKey` (the
  lead's own `lead_assigned_at`, not the night it was captured) — fixed
  after a report that "Today" was showing more flagged leads than the
  RM had even been assigned that day. Answers "how many of yesterday's
  newly-assigned leads are already a problem."
- **This Week / Last 7 Days** match on `date` instead (the night the row
  was captured) — reverted back to this after the OPPOSITE report:
  applying the assignment-date rule here made a real, severe repeat
  offender (14 old leads, 60 real instances across the week) collapse to
  1 lead / 6 instances, because a genuine repeat offender's leads are
  almost always OLD — their assignment date is never "this week," even
  while they keep generating fresh instances every night. Answers "how
  much repeat-flagging activity happened in this window, regardless of
  how old the lead is."
- **All-time** applies no date filter at all either way.

If you're tempted to "simplify" this back to one consistent rule,
re-read both bullets above first — each one exists because the other
rule was tried and broke a real, reported case.

### 9.5 `isNotUpdated`'s 48h gate — fixed 2026-09-03

Root-caused via a live data check (real `Daily_RM_Issues` + real `leads`
tab, signed in as an actual user), triggered by a user report that Repeat
Offenders was "not working properly" specifically for the `isNotUpdated`
("Not Updated") issue type.

**What was wrong**: `computeSlaFlags_`/`enrichLead`'s `isNotUpdated` used
to be gated on `isUnder48h` — it stopped firing the instant a lead crossed
48 hours old, even if the lead's CRM stage was STILL literally the text
"Not Updated" (nothing about the lead had changed; the check just went
silent). From then on the lead was only reachable via `stageStuck48h`
("Leads Pending Beyond 48 Hours"), which doesn't distinguish "still
sitting at the CRM's default untouched stage" from any other 48h+-stuck
lead. Measured against the real sheet: of 158 open leads whose stage text
was literally "Not Updated," **64 (40.5%) were past 48h** and had already
fallen out of this check — including one 141 hours old. This also
explains a pattern in `Daily_RM_Issues` history: no lead had ever
accumulated more than 4 nights of `isNotUpdated` instances, because the
gate capped it at ~2 nights before any lead migrated out, no matter how
long it actually sat untouched.

**The fix**: `isNotUpdated` (both `SlaEngine.gs`'s `computeSlaFlags_` and
`js/core-lead-model.js`'s `enrichLead`, kept in sync as always) no longer
checks `isUnder48h`. It now fires purely on "stage text is literally 'not
updated' past grace" OR "never connected past the 10-minute window" —
full stop, regardless of age. (2026-10-19: the never-connected branch was
removed, §4.3.9.) `isNotUpdated` and `stageStuck48h` can now
both be true for the same lead at once; `ISSUE_PRIORITY`/`ISSUE_PRIORITY_GS_`
already ranks `isNotUpdated` above `stageStuck48h`, so such a lead is
reported as "Not Updated," not silently absorbed into "Stuck 48h+."

**Real side effect to know about**: `AllIssuesEmailer.gs`/
`OvernightEmailer.gs` pick their reported issue the same priority-order
way, so a lead that used to email as "Stuck 48h+" once past 48h will now
email as "Not Updated" instead if its stage never changed. This is the
intended, requested behavior, not a regression — flag it if anyone asks
why a specific lead's reported issue changed.

Covered by new assertions in `Tests_SlaEngine.gs` (a 76h-old "Not
Updated"-stage lead now asserts both `isNotUpdated` and `stageStuck48h`
true) and verified directly against the real `.gs` source (not a
reimplementation) via a disposable browser harness before commit.
Synced into the live Apps Script project manually the same day (per the
user, not independently re-verified from this session — see §4.3 on why
that sync is always a separate manual step from the git push).

### 9.6 `OUTCOME_RULES` keyword mining — added 2026-09-03

Requested after the §"Unmatched_Comments_Log de-dup bug" fix (see §8)
finally made the log trustworthy: with de-dup working, the ~2,500-row
export was mined by hand for new recurring patterns not covered by any
existing rule. Four changes landed in both `OUTCOME_RULES_GS_`
(`FollowupEngine.gs`) and `OUTCOME_RULES` (`js/core-outcome-engine.js`),
kept in sync per §6:

- **`Wrong Number` gained a `test` function** to catch a reversed phrasing
  the existing multi-word signals miss: "Number is invalid"/"No.is
  invalid" (noun-then-verb-then-adjective, not the existing "invalid
  number" signal's adjective-then-noun order) and "doesnt exist" as its
  own 2-word contraction (the existing "does not exist" signal needs 3
  consecutive words and can't match a contraction).
- **New outcome `Already With Another RM/CP`** — by far the single
  largest recurring bucket in the audited export: a customer already
  being worked by a different RM or channel partner ("already in touch
  with RM X", "already discussed with other rtmi"). Distinct from
  `Booked Elsewhere` (no purchase decision implied) and from `Needs
  Cross-Team Routing` (that's the RM requesting a hand-off; this is the
  customer reporting they're already someone else's).
- **New outcome `Channel Partner / Broker Lead`** — the lead itself is a
  channel partner/broker calling on a client's behalf, not the end
  customer ("He is cp", "Its a channel partners,"). Bare `'cp'` as an
  exact-match signal mirrors this file's existing precedent (`'ni'`,
  `'wn'`, `'cb'`).
- **New outcome `Voice Unclear`** — call connected (unlike `Disconnected`)
  but audio was unusable ("Voice not audible", "Voice was cracking").

**Patterns deliberately left out**, per this file's own established
discipline against guessing on ambiguous shorthand (same reasoning as the
`BPCL Not Shared` note above it in `FollowupEngine.gs`): bare "AA" and
"After answering" shorthand of unconfirmed meaning, and "bought/purchased/
booked at [named project]" comments, which carry the same
our-project-vs-competitor ambiguity already flagged as a reason to leave
a pattern out. Revisit if/when their meaning is confirmed with the team.

Verified two ways before commit: (1) a disposable browser harness running
25 real comment strings pulled directly from the audited export against
the real `inferOutcomeGs_`/`OUTCOME_RULES_GS_` (all pass), plus a second
harness confirming frontend/backend parity on a subset (all pass); (2)
the existing **`Tests_FollowupEngine.gs` suite run in full** against the
modified rule set — 106/106 pass, confirming the new rules (inserted
mid-array) didn't steal a match that used to belong to a pre-existing,
later rule.

### 9.7 RM Performance redesign — replaced "Avg Flagged" (shipped 2026-09-04; iterated 09-05 and 09-10)

> **Status: shipped and live.** The empirical-Bayes composite score
> replaced "Avg Flagged" in `js/core-rm-performance.js`
> (`computeRmPerformance`) and its `.gs` console mirror
> `DailyRmIssueLog.gs` (`reportRmPerformanceNow`, `RM_PERF_*_GS_`), and
> was iterated further on 2026-09-05 (§9.7.2) and 2026-09-10 (region-wise
> worst-5, `rmPerfCanonicalRmName` aliases, broadened leadership
> exclusion). For the current per-component picture see the catalog:
> `docs/tabs/TAB-004`, `docs/js-modules/JS-008` / `JS-017` / `JS-022`,
> `docs/gs-modules/GS-003`, `docs/data-flows/DATA-002`. The narrative
> below is the design record of the change; a deeper §9 reconciliation
> (function-name sweep, §9.1/§9.3/§9.4 wording) is tracked in
> `docs/_planning/documentation-conflicts.md` C-5 / C-6.

**Why**: `Avg Flagged` (Instances ÷ Flagged Leads, §9.3/9.4's ranking key)
has no real denominator — it's conditioned on leads that are ALREADY
flagged, never on an RM's actual book, so it can't distinguish "2 of this
RM's 30 leads went chronically bad" from "both of this RM's 2 total leads
went chronically bad" (identical score, radically different stories). Full
first-principles rationale (why the old logic is wrong, what "below
expectations" should actually mean, denominator analysis, small-sample
handling, worked examples) was worked out in chat before any code was
written — ask for that writeup if it's not already in this session's
history. User decision: **replace** the existing Repeat Offenders tables
outright (not add the new metric alongside them), delivered in phases —
dashboard engine first, then live-tab wiring, then PDF export, then the
`DailyRmIssueLog.gs` console leaderboard, each phase independently
verified and committed.

**Phase 1 (done) — `js/core-rm-performance.js`**: the reconstruction +
aggregation + classification engine, no UI wiring yet (the existing
Repeat Offenders tables are UNCHANGED and still live). Core idea: for
every (lead, calendar day, one of the 5 SLA rules), was the lead ELIGIBLE
for that rule that day, and did it pass or fail — rolled up per RM per
rule into violations ÷ eligible lead-days, a real rate, then adjusted for
small samples (empirical-Bayes shrinkage toward a peer average, weighted
by DISTINCT LEADS not lead-days, since consecutive-day violations on one
lead are correlated observations, not independent trials) and weighted by
rule severity into one composite score, gated by a minimum-volume
threshold before classifying an RM as anything other than "Insufficient
Data".

**Reuses existing infrastructure entirely — no SLA logic reimplemented a
third time.** `computeRmPerformance` re-derives eligibility AND outcome
for all 5 rules by re-running `enrichLead` (via the ALREADY-EXISTING
`enrichLeadAsOf`/`enrichSnapshotCached` helpers, `tab-movement.js` —
previously only used by the RM Stall Leaderboard/Time to Opportunity)
against each day's `Movement_Log` snapshot — not `Daily_RM_Issues`, which
only ever stores the single highest-priority issue per lead per night
(`ISSUE_PRIORITY`) and never records a lead that was eligible and PASSED,
making it structurally unable to supply a true denominator.
`Movement_Log`'s snapshots already carry every raw field `enrichLead`
needs (confirmed against `MovementTracker.gs`'s own `SNAPSHOT_COLUMNS_`),
so this needed no new capture-side changes — same 7-day retention caveat
as `totalLeadsByKey` (§9.3.1) applies here too.

Per-rule eligibility gates are derived purely from fields `enrichLead`
already returns (`ageHours`, `isUnder48h`, `hasConnected`,
`neverConnectedPastWindow`) plus two cheap local derivations (`pastGrace`
from `ageHours`, `isCreatedThatDay` via `istSameDay`) — see the file's own
header comment for the full per-rule table. `inactiveRmNewLead` is
DELIBERATELY excluded from the composite score (it's an assignment/
routing failure, not an RM execution failure) but still tracked
separately as `routingIssueDays` on each classified result.

**A real design fix found via building the verification harness, not
before**: "concentrated" (a case-management question — go check 1-2
specific leads) vs "broad" (a coaching question — the RM's whole book is
affected) was first defined as `chronicLeads / distinctViolatedLeads`
(share of violated leads that are chronic) — but that can't tell "6 of
this RM's 6 leads are ALL chronically bad" (breadth 100%, arguably the
worst case there is) apart from "2 of this RM's 30 leads are chronically
bad" (breadth 6.7%, genuinely a small-case problem) — both read as "every
violated lead is chronic" under that ratio. Fixed to use BREADTH instead
(`distinctViolatedLeads / distinctEligibleLeads <= 25%`, combined with
"at least one chronic lead") — caught by hand-computing the fixture's
expected numbers before running it, not by the test itself.

Verified via `_verify-rm-performance.html` (disposable, deleted after
use): 32/32 assertions, in two parts — (1) a hand-built multi-day
`Movement_Log` fixture run through the REAL `reconstructRmPerformanceObservations`/
`aggregateRmPerformance`, checking exact eligible/violation lead-day
counts against hand computation, including a specific regression case for
the streak-vs-gap logic (a lead violated on day 1 and day 3 with a
COMPLIANT day 2 between them must NOT read as a 2-day streak — proven via
`_rmPerfDaysBetweenKeys`' calendar-adjacency check, not just "consecutive
array entries"); (2) a direct unit test of `classifyRmPerformance` against
a hand-built peer pool (a modest, realistic ~7%-rate baseline, NOT mixed
with the intentionally-extreme test RMs — an early version of this test
mixed them and produced 2 failures that were test-design bugs, not module
bugs: an extreme outlier in the same peer pool inflates the peer average
enough to make a genuinely-elevated RM read as "normal by comparison"),
covering all 4 classification branches (Insufficient Data / On Track /
Watch — concentrated / Below Expectations) plus confirming
`inactiveRmNewLead` truly never moves the composite score. No real
`Movement_Log` data has been checked yet (needs a signed-in live session)
— flagged as the natural next confirmation once Phase 2 wiring makes the
numbers visible in the UI.

**Phase 2 (done) — live tab wiring, tables replaced outright.**
`renderRepeatOffenders()`/`repeatOffenderTableHtml()` (`js/tab-repeat-offenders.js`)
now call `computeRmPerformance()` directly instead of `aggregateRepeatOffenders()`
— the old "Top 20 RMs / Leads > 50 / By Region / Top 10 A1-TM / Top 5 RH"
tables are gone, replaced by the same 4 groupings (RM/Region/A1-TM/RH) run
through the new engine and rendered by a new `rmPerformanceTableHtml()`
(`repeatOffenderTableHtml` itself was dead code after this and removed —
nothing else called it; the PDF export still uses `aggregateRepeatOffenders`
directly, untouched, so it stays defined for Phase 3). New columns:
**Workload** (distinct eligible leads), **Status** (the 4-value
classification, as a colored chip — red/amber/green/dim matching this
dashboard's existing `.chip` variants), **Score** (composite vs. peer
composite), **Driven by** (the 1-2 scored rules actually pushing an
elevated score, worst first, shown only for Watch/Below Expectations rows
— filtered to rules with a REAL violation, not just a nonzero
shrinkage-blended rate). Sorted by classification tier first (Below
Expectations → Watch → On Track → Insufficient Data), composite within
each tier — not pure composite, since shrinkage means even a clean RM
carries a small nonzero score and could otherwise outrank a real finding.

**A generalization made during this phase, not before**: `computeRmPerformance`/
`reconstructRmPerformanceObservations`/`aggregateRmPerformance`/
`classifyRmPerformance` all now take a `keyFn` (defaulting to RM), so the
exact same reconstruction/rate/shrinkage/classification pipeline serves
Region/A1-TM/RH rollups too — mirroring how `aggregateRepeatOffenders(rows,
keyFn)` already generalizes across the old 4 tables. The observation/output
field carrying the group name was renamed `RM` → `name` accordingly.
Re-verified after the generalization (not assumed safe): the same 25
RM-keyed assertions from Phase 1's harness, still passing, PLUS new
assertions proving a region-keyed reconstruction produces the same
underlying numbers under a different grouping, and that a `keyFn`
resolving to null/'' (an unresolvable A1-TM/RH lookup) excludes the record
entirely rather than silently bucketing it as "Unassigned" — same
population rule `aggregateRepeatOffenders`/`totalLeadsByKey` already use.

Section gating also moved from `dailyRmIssuesFetchState` to
`movementFetchState` (this section no longer reads `Daily_RM_Issues` at
all) — the static filter-summary text (`dashboard.html`) was rewritten to
match: no more "Leads/Instances/Avg Flagged" or the old assigned-vs-
captured date-field split (the new engine always matches a lead-day
against its own Movement_Log observation day, which is the correct basis
for a rate that measures exposure, not a one-off assignment event).

Verified via two disposable harnesses (both deleted after use): (1) a
regenerated engine-level harness confirming the `keyFn` generalization
didn't change RM-keyed behavior (25/25) plus the new region-keyed/
null-key assertions (25/25 total, see above); (2) a DOM-level harness
that grafts the real `dashboard.html` body, drives `movementSnapshots`/
`movementFetchState`/`rmHierarchyFetchState` directly (bypassing the
network), calls `renderRepeatOffenders()` for real, and asserts on the
actual rendered HTML — 12/12 pass, including "no `undefined`/`NaN`
leaked into the markup", "Insufficient Data correctly suppresses the
'Driven by' callout even at a 100% raw rate", and "the hierarchy-missing
message renders in exactly both of the A1-TM and RH cards". Also
`tests/frontend-harness.html`'s own empty-history assertion was updated
(it checked for literal "Daily_RM_Issues" text in the notice — now checks
"Movement_Log", matching the new gating) and the full suite re-run clean,
26/26.

**Phase 3 (done) — PDF export rewired to match.** `js/repeat-offenders-pdf.js`
now calls `computeRmPerformance()` (via the same `sortRmPerformanceByPriority`/
`rmPerformanceDrivenBy` helpers the live tab uses — added to
`core-rm-performance.js` specifically so "what's driving an elevated
score" and "what order to list groups in" can never drift between the two
surfaces, both being plain JS) instead of `aggregateRepeatOffenders`/
`totalLeadsByKey`. Table titles/columns now match the live tab exactly
(RMs / By Region / A1-TM / RH; #, Name, Workload, Status, Score, Driven
by — 6 columns, down from 7). `usesAssignedDate` was retired entirely
(no longer meaningful — the new engine always matches a lead-day against
its own Movement_Log observation day, the same for every Time range
option, so there's no more "which date field" choice to make). Gating
moved from `dailyRmIssuesFetchState`/`dailyRmIssues` to
`movementFetchState`/`movementSnapshots`, matching Phase 2. The printed
header note was rewritten to explain the new columns instead of the old
"Total Leads" caveat (which no longer applies — there's no separate Total
Leads concept now, Workload IS the new denominator).

Verified via a disposable harness (deleted after use), 13/13 assertions,
in two parts: (1) `_repeatOffendersPdfTableRows()` called directly against
real `computeRmPerformance()` output from a hand-built fixture (a
6-lead RM chronically failing 3 of the 5 rules vs. a fully-compliant
6-lead peer) — checked exact row content (workload, classification,
"Driven by" text) column-by-column, not just "did it run". This also
caught a genuinely correct-but-non-obvious behavior worth noting: the
fixture's "Driven by" for the bad RM named `isNotUpdated` and
`stageStuck48h`, NOT `underCalledToday` — despite `underCalledToday`
having a higher rule weight — because the fixture's peer RM happened to
have an equally OLD book (so `stageStuck48h`'s peer baseline was ALSO
near 100%, correctly making it not a differentiating signal after
shrinkage), while the peer was fully compliant on calls specifically (so
`underCalledToday`'s peer baseline was near 0%, and Broad's real edge
over peer there should have dominated — worth a closer look if this
surprises anyone reading real output, though the shrinkage math checks
out by hand). (2) A true end-to-end run —
`_repeatOffendersPdfCurrentFilterInfo` → `_repeatOffendersPdfBuildPageSpecs`
→ `_repeatOffendersPdfRenderPages` — against real jsPDF + jspdf-autotable
(loaded from the same CDN URLs `dashboard.html` uses), confirming no
throw and a real multi-page `doc` comes back. Also re-ran the full
`tests/frontend-harness.html` suite clean, 26/26, confirming the Phase 3
changes didn't disturb anything Phase 1/2 already covered.

**Phase 4 (done) — `.gs` console leaderboard, `DailyRmIssueLog.gs`.**
`reportRmPerformanceNow()` replaces `reportRepeatOffenderRmsNow()`/
`computeRepeatOffenderRmsGs_` outright (same "replace, don't keep the old
metric alongside" call as Phases 2-3) — the function it replaces had the
exact same missing-denominator problem the whole redesign exists to fix,
one level further removed: it read `Daily_RM_Issues`, a violations-only
log with no record of a lead that was eligible and PASSED.

Reuses `computeSlaFlags_` (`SlaEngine.gs`) for every rule's actual
pass/fail outcome — no rule logic reimplemented a third time. The one
new piece is `computeRmPerfEligibilityGs_`, a ~15-line port of the
eligibility-WINDOW derivation (`pastGrace`/`isUnder48h`/
`isCreatedThatDay`/`hasConnected`/`neverConnectedPastWindow`) that
`computeSlaFlags_` computes internally but doesn't expose — mirrors
`js/core-rm-performance.js`'s own `RM_PERF_RULES` design exactly (a thin
eligibility layer on top of the rule engine, not a re-derivation of the
rules themselves). `reconstructRmPerformanceObservationsGs_` walks
`Movement_Log` grouped by `lead_id` (the `client_id`-level intermediate
grouping the browser engine's `buildMovementHistories` does is a no-op
here — `splitHistoryByCopy` immediately re-splits back to `lead_id`
anyway), keeps the LATEST snapshot per (lead, calendar day), and processes
day-by-day so `buildMovementLogMapsGs_` (a full rescan) runs once per
distinct day, not once per lead — same granularity
`backfillDailyRmIssuesFromMovementLog_` already uses.
`aggregateRmPerformanceGs_`/`computeRmPerfPeerAveragesGs_`/
`classifyRmPerformanceGs_`/`rmPerformanceDrivenByGs_`/
`sortRmPerformanceByPriorityGs_` are direct ports of the browser engine's
Stage 2-4 (pure arithmetic, zero DOM dependency, so these port
byte-for-byte modulo `function` vs arrow-function syntax to match this
project's established `.gs` style). **Scope, deliberately narrower than
the live tab**: RM-level only, no Region/A1-TM/RH rollups — those already
exist, fully verified, on the live dashboard; this console function's job
is a quick sanity check, not a duplicate delivery surface.

Verified two ways, since this machine has no local Node (the
`test/run-gs-tests.js` GitHub Actions harness is the only way to actually
execute `Tests_*.gs` here) and the local Apps Script test suite couldn't
be run before committing: (1) the exact same `{name, lead_id, dayKey,
rule, violated}` observation shape both engines share means Stage 2-4's
pure arithmetic could be cross-checked directly against the REAL,
already-proven `js/core-rm-performance.js` functions (`aggregateRmPerformance`/
`classifyRmPerformance`, zero browser dependency) via a disposable browser
harness (deleted after use) — 3 scenarios (Below Expectations/broad, Watch
— concentrated, Insufficient Data), each isolated in its own peer pool
(the exact "don't mix an extreme test RM into too small a peer pool" pitfall
this file's own Phase 1 section names), gave composite/peerComposite/
classification values matched exactly by hand computation before being
carried into `Tests_DailyRmIssueLog.gs`'s new `reportRmPerformanceNow()`
test block as Movement_Log-row fixtures reconstructing the identical
observations; (2) pushed to GitHub for the existing Actions CI
(`.github/workflows/test.yml`) to actually run.

**CI genuinely caught a real fixture bug on the first push (commit
`acfc1f4`)** — worth recording precisely because this is exactly the
scenario `run-gs-tests.js`/GitHub Actions exists for: a browser cross-check
of Stage 2-4's pure arithmetic against hand-built observation objects
isn't the same as the fixture's Movement_Log ROWS actually reconstructing
those observations through the real Stage 1. The rows' shared, fixed-old
`lead_assigned_at` made `stageStuck48h` (no stage/connection condition at
all — purely `past48h && pastGrace`) fire unconditionally for every row,
bad and clean alike, diluting Scenario A/B below their intended
classification thresholds. A concurrent session working the same CI
failure independently found and fixed a second, related contamination
(`underCalledToday`, via a dated comment-log fixture addition) before the
two sessions coordinated (each on this project's own concurrent-session
messaging) to avoid duplicating the fix. Resolved in commit `e8818bd`
(anchoring `lead_assigned_at` to 10h before each row's own snapshot
instead of one fixed date, plus matching `call_attempts` between the
"bad" and "clean" row builders) — CI confirmed green on that commit,
569/569 across the full suite.

Real `Movement_Log` data still hasn't been checked against any of this
(needs a signed-in live session) — worth doing now that all 4 phases are
wired end to end (engine → live tab → PDF → console).

**Deploying `.gs` changes**: same manual-copy step every prior `.gs`
change in this project has needed — Apps Script does not auto-deploy from
GitHub (§4.3). `DailyRmIssueLog.gs` needs re-pasting into the live Apps
Script project before `reportRmPerformanceNow()` is callable there for
real.

### 9.7.1 "Below Expectations only" filter — added 2026-09-04

Per explicit request ("i want below expectation only, and those which are
worst so that i can focus on them") — every table on the live tab AND
every table in the PDF export now shows **only** `classification ===
'Below Expectations'` rows. `On Track`, `Watch — concentrated`, and
`Insufficient Data` are still fully COMPUTED (the peer average and
shrinkage genuinely need the whole group, not just the bad rows) but
never displayed — dropped entirely, not just de-emphasized. Confirmed via
`AskUserQuestion`: `Watch — concentrated` (a real, actionable finding —
1-2 chronically-bad leads) is deliberately excluded too, not just
`On Track`/`Insufficient Data` — the user's own words: "i only want to
weed out the worst performers."

Two new shared functions in `js/core-rm-performance.js`, alongside
`sortRmPerformanceByPriority`/`rmPerformanceDrivenBy` (same reasoning —
one filter used by both the live tab and the PDF, never two copies that
could drift):

```js
function filterRmPerformanceWorst(list){
  return list.filter(r => r.classification === 'Below Expectations');
}
```

Callers run `sortRmPerformanceByPriority(filterRmPerformanceWorst(list))`
— the priority sort still works unchanged (its classification-tier
comparison degrades to a no-op once every row shares one tier, sorting
purely by composite descending, worst first).

**Empty state redesigned as good news, not an error.** An empty
"Below Expectations" table now means nobody currently qualifies —
`rmPerformanceTableHtml`'s empty-row message and the PDF's "no data"
status text were both reworded to say so explicitly (not the old generic
"nothing to show", which reads like something broke).
`#repeatOffendersCount` now reports the FILTERED count ("2 RMs below
expectations"), not the total number of RMs with any eligible lead-day.

**Real fixture-testing catch during verification, not assumed safe going
in**: an initial harness assertion expected a single-region test fixture's
Region rollup to ALSO read Below Expectations (since it aggregates the
same bad RM) — it read On Track instead. Root cause, confirmed by
inspection, not a bug: with only ONE region in the fixture, that region
has no peer to compare against (the peer average IS itself), so it can
structurally never read as "elevated relative to peer" — correct,
pre-existing shrinkage/classification behavior (Phase 1), unrelated to
this filter. Fixed the test assertion, not the code.

Verified via a disposable harness (deleted after use), 12/12 assertions:
a 3-RM fixture (one clearly Below Expectations, one On Track, one
Insufficient Data) confirmed the Below-Expectations RM appears and the
other two are excluded from BOTH the live-tab DOM and the PDF row-builder
output, the count/status text update correctly, and an all-clean fixture
renders the new friendly empty-state message rather than looking broken.

### 9.7.2 Root-cause investigation ("seriously wrong, not working") — 2026-09-05

User report, verbatim in spirit: the Repeat Offenders tab looked broken,
and existing verification hadn't caught it. Explicit instruction: distrust
every existing assumption, re-derive from first principles, prove
correctness with evidence the same implementation didn't produce.

**What was actually checked, live, against real production data (not
synthetic fixtures)**, using a signed-in Claude-in-Chrome session:
- Independently hand-reconstructed one real RM's (Sanjay Gupta,
  2026-09-03) eligible-lead-day count straight from raw `Movement_Log`
  fields, using hand-written open/closed/age logic — deliberately NOT
  calling `enrichLead` or any function under audit. First attempt used a
  flawed methodology (filtered by RM before picking each lead's true
  latest snapshot of the day) and produced a false "88 raw leads vs 15
  reported workload" alarm. Redone correctly — matching
  `reconstructRmPerformanceObservations`'s actual method: pick the TRUE
  latest snapshot of the day first, THEN check whose RM it shows (handles
  reassignment correctly) — it produced 26 correctly-attributed lead-days,
  14 of them open-past-3h by the same from-scratch logic. The engine's own
  reported workload: 15 (the +1 is `isNotUpdated`'s extra
  `neverConnectedPastWindow` eligibility path, which doesn't require the
  3h grace — exactly explains the gap). **Conclusion: the classification
  pipeline is correct for this real case; my own first verification
  attempt had the bug.**
- Verified the shrinkage arithmetic directly from raw observation counts:
  `followupOverdue` peer rate = 667 violated ÷ 903 eligible lead-days =
  0.7386, and a zero-eligible RM's `shrunkRate` for that rule came back as
  exactly 0.7386 (100% peer weight when `distinctEligibleLeads=0`, per the
  shrinkage formula) — confirms the formula is implemented as specified,
  not just "looks plausible."
- Confirmed via GitHub's own API (`check-runs`) and a direct HTTP fetch of
  the live URL (bypassing browser cache) that the deployed code matches
  the repository — not a caching illusion.

**Two real, confirmed defects found and fixed** (a genuine root cause,
not the calculation logic):
1. **A fully dead, gating network fetch.** `fetchDailyRmIssues()`
   (`js/tab-repeat-offenders.js`) still fetched all of `Daily_RM_Issues`
   on every page load and was one of the 3 members of the `Promise.all`
   that gates `renderRepeatOffenders()` — but a full-codebase grep
   confirmed the `dailyRmIssues` array it populated was never read by
   anything, anywhere, since the 2026-09-04 redesign moved this section
   onto `Movement_Log`. Live-measured cost: **41,718 rows, 2.4s**, for
   zero benefit. Removed entirely — the function, its module state
   (`dailyRmIssues`/`dailyRmIssuesFetchState`/`dailyRmIssuesFetchError`),
   its constants (`DAILY_RM_ISSUES_TAB_NAME`/`DAILY_RM_ISSUES_COLUMNS`),
   and its slot in `core-fetch-and-render.js`'s `Promise.all`. Also
   removed `aggregateRepeatOffenders`/`totalLeadsByKey` — the old
   pre-redesign aggregation functions, confirmed dead by the same grep
   (nothing called either one anymore; the PDF export was already rewired
   in Phase 3).
2. **A real, unindicated ~12-second load.** `Movement_Log` has grown to
   **232,607 rows** at current real scale; a live-measured fetch took
   **~12 seconds**. `renderRepeatOffenders()` already showed a "Loading
   Movement_Log history…" message during this wait (confirmed present and
   correctly wired — an earlier hypothesis that there was NO loading
   state at all was investigated and disproven), but it was static for
   the entire ~12+ seconds with no progress signal, while every other tab
   in the dashboard renders near-instantly by comparison — a plausible,
   evidence-backed explanation for "feels broken" that has nothing to do
   with correctness. Fixed: `fetchMovementLog()` (`js/tab-movement.js`)
   now records `movementFetchStartedAt`; `renderRepeatOffenders()`'s
   loading branch shows real elapsed seconds and self-schedules ONE
   re-render 1s later (guarded by `_repeatOffendersLoadingPollScheduled`
   against stacking multiple timers) purely to refresh that number — it
   never re-fetches anything, and stops rescheduling itself the moment
   `movementFetchState` stops being `'loading'`.

**Not found to be a bug, but worth flagging to ops as a real number worth
a gut-check**: the company-wide `followupOverdue` rate is genuinely
73.9% (667/903 real lead-days, verified above) — high enough to be
surprising, but it's the same `followupOverdue` rule Operations has used
since before this redesign, just newly reused here for scoring. Not
something this investigation changed or should change without a business
conversation.

Verified via two disposable harnesses (deleted after use): the existing
`tests/frontend-harness.html` suite re-run clean (25/26, the 1 failure
the same pre-existing, already root-caused time-of-day flake from
§9.6/§9.7.1 — unrelated; **that flake is fixed as of 2026-09-10 by
freezing the harness clock, see §7.2**); and a dedicated 9-assertion harness
specifically exercising the new elapsed-time poll (confirms it shows 0s
immediately, ticks up on its own without any external re-render call,
never stacks more than one pending timer, and — critically — stops
rescheduling itself once loading finishes, rather than looping forever).

### 9.7.3 RM Opp-Conversion join — Same-Day/48h Opp% as a second signal, 2026-09-29

**Why**: the violation-rate composite score (§9.7) measures process
compliance — did the RM follow the 5 SLA rules — but never whether their
leads actually *converted*. A user request to think about better logic
for finding a problematic RM specifically on Google leads led to this:
join the existing violation engine with a NEW, RM-level Same-Day/48h
Opp-conversion signal, so a manager can see who is **both** high-violation
**and** low-conversion — a materially stronger "needs coaching" signal
than either alone, since a high violation rate that still converts fine
might just mean the SLA rules don't fit that RM's real working style,
while low conversion with a clean violation record might be a lead-quality/
territory problem, not a coaching one. Two are needed together to be
confident it's genuinely the RM.

**Two constraints confirmed by Snehil before building anything, closing
off two directions an initial audit raised:** (1) Non-UTM and Search (and
whatever else is in the active Sub-source filter selection) are pooled
into ONE peer group — never split into separate per-bucket peer pools;
(2) no new filter UI of any kind — no quick-preset button, no dedicated
Google view. The feature works exclusively through whatever the existing
shared Project/Region/TL/Source/Sub-source filter bar already has
selected, same as every other column in this section already does.

**Why Movement_Log-based, not `opp_at`-vs-live-`leads`-array (the Opp
Monitor tab's own live-computation method, `js/tab-oppmonitor.js`
`_oppMonitorComputeLiveMetrics`)**: that method reads a lead's CURRENT
RM off the live sheet — if a lead was ever reassigned, it would silently
credit/blame whoever holds it NOW, not whoever actually worked it during
the window being judged, which is disqualifying for an RM-attribution
feature. This join instead attributes each Movement_Log lead-copy to the
RM shown on its OWN first captured snapshot — historically accurate, and
the exact same attribution the violation engine already uses, so the two
joined signals are guaranteed to share one peer population (same filter,
same leadership exclusion, same name canonicalization) rather than two
subtly different ones. **A real, deliberate consequence: these numbers
will not exactly match the Opp Monitor tab's own company-wide monthly
Same-Day/48h Opp% for the same segment** — different method, different
population (Movement_Log's 7-day retention + per-copy attribution vs.
Opp Monitor's live-leads-array, whole-history method) — documented, not
"fixed" to reconcile.

**Design decision: a parallel signal, joined at display time — NOT a 5th
classification tier.** `classifyRmPerformance` has a `.gs` twin with a
numeric-parity check (`test/check-runtime-parity.py`), and its 4
classification strings drive sort order, chip styling, and the PDF —
touching them would be high-risk for an engine already verified against
real production data (§9.7.2). Instead: `reconstructRmOppCohort` →
`aggregateRmOppConversion` → `classifyRmOppConversion` computes the
conversion side entirely independently, and `joinRmOppConversion` merges
it onto each violation-engine row afterward, copying every existing field
through completely unchanged and adding `opp`/`oppBasis`/`oppPeer`/
`doubleFlag`. `doubleFlag` requires BOTH an elevated violation
classification (Below Expectations or Watch — concentrated) AND
`lowConversion` — neither alone is enough.

**No `DailyRmIssueLog.gs` port** — existing precedent (§9.7 Phase 4): the
console leaderboard is "a quick sanity check, not a duplicate delivery
surface" and already deliberately skips the Region/A1-TM/RH rollups the
live tab has. Stronger reason here: `reconstructRmPerformanceObservationsGs_`
is UNFILTERED by design (its own comment: "no dashboard top-bar filter
concept applies to a console function") — the Source/Sub-source scoping
this feature exists for can't even be expressed there. New constants are
named `RM_OPP_*`, not `RM_PERF_*` — every `RM_PERF_*` constant has a `.gs`
twin that must stay numerically identical (§6); `RM_OPP_*` has none, by
design, same precedent as the browser-only `REPEAT_OFFENDERS_REGION_RM_CAP`.

**The threshold math, and why `RM_OPP_LOW_RATIO=0.5` is not a literal
mirror of `RM_PERF_FLAG_RATIO` (1.25):**

```
per table:  basis = (Σ 48h-complete leads >= 0.5 x Σ leads assigned in range) ? '48h' : 'sameDay'
            peer[basis] = Σ opp / Σ resolved, pooled over every group (volume-weighted)
per group:  n = leads with evidence on that basis; raw = opp / n
            shrunk = n/(n+8) * raw + 8/(n+8) * peer[basis]
            lowConversion = n >= 5 && peer[basis] > 0 && shrunk <= 0.5 * peer[basis]
doubleFlag = classification in {Below Expectations, Watch — concentrated} && lowConversion
```

Each lead here gives ONE yes/no outcome — far less evidence per lead than
a violation rate built from many lead-days. At peer=20% and a literal
0.8-style ratio, an RM converting at EXACTLY the peer rate still
false-flags ~33% of the time even at n=10 (barely improves with more
data). At 0.5 that drops to ~11% at n=10, ~7% at n=20, and keeps falling;
with K=8 an RM needs ≥8 leads before a 0%-raw rate can even reach the
threshold at all, so tiny samples can't trigger it alone; a genuinely bad
RM (true rate 5% vs peer 20%) is still caught ~74% of the time at n=20.

**Real constraint found and worked around during planning, not
discovered live:** `evidenceAtDeadline` (the shared "status as of a
deadline" lookup the Tracking tab's cohort computations already used)
lived in `js/tab-tracking.js`, which runs `document.addEventListener` at
module-parse time — `js/rm-performance-worker.js`'s `importScripts()`
would throw immediately trying to load it in the Worker. Moved verbatim
to `js/tab-movement.js` (no DOM code at parse time, already
`importScripts`-able), same relocation reasoning `core-rm-performance.js`
itself was moved for on 2026-09-06. Its own callers (`computeZeroTo48hCohort`/
`computeDailyCohortByRegion`, `js/tab-tracking.js`) are unaffected — a
global function, callable regardless of which file defines it. **A
known, separate bug in its `liveLead` fallback was found, not fixed**:
it reads `liveLead.oppOrAbove`/`.isOpenLead`, fields only `enrichLead`'s
own return value sets — nothing wires them onto a raw `allParsedLeads`
row, so a caller passing one through gets `{undefined, undefined}`, not
a real answer. `reconstructRmOppCohort` always passes `liveLead=null`
specifically to avoid depending on this path at all; the Tracking tab's
own pre-existing calls are unaffected either way (same behavior as
before this session). Flagged as a real follow-up task, not fixed here.

**The Worker needs `nowMs` passed in explicitly, never `Date.now()`
internally** — `tests/frontend-harness.html` freezes `Date` on the main
thread only (§7.2); a Worker runs on its own real wall clock and would
silently disagree with both the synchronous fallback path and the test
harness if it ever called `Date.now()` itself. `runRepeatOffendersRecalculation`
(`js/tab-repeat-offenders.js`) now sends `nowMs` in the Worker's
`postMessage` payload; `_runRepeatOffendersSynchronously` receives the
same `now` via its own `ctx`.

**Verified**: `tests/frontend-harness.html` §2g, 9 sub-tests covering the
cohort/lag guard, the peer-average arithmetic and low-conversion
threshold exactly (mutation-checked by hand — disabling either the
0.5-ratio threshold or the 12h lag guard makes the matching assertion
fail, confirmed then reverted), the `doubleFlag` truth table, same-filter
population parity between the two engines, no regression on any existing
field, region-restricted peer averages, and a real-Worker async test
proving `nowMs` threading actually works (a lead created at the frozen
test "now" reads as pending48h, not resolved — it would read resolved if
the Worker silently used its own real clock instead). Full suite:
132/132 pass.

**Real bug caught before this ever ran live**: `aggregateRmOppConversion`'s
default `keyFn` initially read `entry.rec.RM` inside a lambda that was
actually called as `getKey(entry.rec)` — i.e. it read `.rec.RM` off an
ALREADY-unwrapped record, throwing `Cannot read properties of undefined
(reading 'RM')` the moment any table without an explicit `keyFn` (the RM
level, and the synchronous fallback path) tried to run. Caught by the
`tests/frontend-harness.html` run itself (a real Worker construction
failure cascading into the synchronous fallback, which then threw) before
ever reaching a live signed-in session. Fixed to `rec => rmPerfCanonicalRmName(rec.RM)`,
matching `reconstructRmPerformanceObservations`'s own default exactly.

**Follow-up tasks flagged, not part of this change:** (1) the
`evidenceAtDeadline` live-fallback bug above; (2) whether Movement_Log's
content-hash dedup (fully effective since 2026-09-25/26) is thinning the
violation engine's own observations for days with no real change — found
worth checking, not confirmed broken, does not affect the Opp-conversion
side; (3) `js/tab-oppmonitor.js`'s own live-computation fallback
(`_oppMonitorComputeLiveMetrics`) has no Google/Non-UTM/Search filter in
its code at all, despite its header comment claiming it matches the
external workflow's scoping — found while researching this change,
unrelated to it. **(3) fixed 2026-10-12** (code audit H-2): live rows now
read `allParsedLeads` (not the filtered `leads`), apply the
`passesGoogleNonUtmSearchGs_` scope, and respect the leads tab's ~7-day
coverage window; `opp_at` also now parses as a date (audit G-5) — see
`JS-025` and `docs/_planning/OPP_MONITOR_DATA_GAP_2026-10-12.md` (which
also records why the OFFICIAL Opp Monitor numbers are paused: the
analytics DB's `dim_leads` is missing 15–40% of leads).

### 9.7.4 Vendor (Futwork) + admin exclusion — added 2026-09-29

**Request**: "remove agents that have 'futwork' in their name from
list, also remove Snehil Chhimwal from list." Both are excluded
ENTIRELY from the RM Performance engine (RM table, Region/A1-TM/RH
rollups, the §9.7.3 Opp-Conversion join, the console leaderboard) — the
same Stage-1 drop `rmPerfIsLeadershipExcluded` already applies to
leadership, not merely hidden from display, so neither can inflate a
peer average or a region's distinct-RM count either:

- **Futwork agents** — tele-calling vendor staff. `EmailInfra.gs`
  already treats any Movement_Log RM name containing "Futwork"
  (case-insensitive) as a vendor agent for email-routing purposes
  (`isFutworkRmNameGs_`, §6); `RM_PERF_VENDOR_NAME_PATTERN`/`_GS_`
  (`/futwork/i`) reuses that exact same convention here, matched by
  pattern (not a fixed name list) since vendor agents rotate.
- **'Snehil Chhimwal'** — the dashboard's own account holder/admin, not
  a front-line RM. `RM_PERF_ADMIN_NAME_EXCLUSIONS`/`_GS_`, an exact-name
  Set (parity-checked, unlike the regex constant above — see its own
  code comment for why a regex literal isn't one of
  `check-runtime-parity.py`'s checkable shapes).

Both constants are OR'd into `rmPerfIsLeadershipExcluded`/
`rmPerfIsLeadershipExcludedGs_` alongside the existing leadership-role
and leadership-name paths (`js/core-rm-performance.js` FN-060,
`DailyRmIssueLog.gs` — the function's name predates this broader scope
and was deliberately kept, since callers/tests/docs already reference
it by that name). Because §9.7.3's Opp-Conversion cohort reuses this
same function, the exclusion applies there automatically too — no
separate change needed on that side. Docs: `JS-008` CFG-075/FN-060,
`GS-003` CFG-076. Tests: `tests/frontend-harness.html` §2d-2 (5 new
assertions) + `Tests_DailyRmIssueLog.gs` (5 new assertions) — full
suites 137/137 (frontend) and 1192/1192 (backend, via
`test/run-gs-tests-headless.py`) after the change.

### 9.7.5 Posterior-confidence flagging — added 2026-09-30

**Why**: signed into the live dashboard to investigate a direct user
question ("why does Google Non-UTM/Search show 0 RMs Below Expectations")
and found a real, structural gap. `classifyRmPerformance`'s `composite`
is already an empirical-Bayes shrinkage POSTERIOR MEAN — confirmed
algebraically, `shrunkRate = (n/(n+K))*raw + (K/(n+K))*peer` is exactly
the posterior mean of `Beta(K*peer+n*raw, K*(1-peer)+n*(1-raw))` with
`n = distinctEligibleLeads` — but classification only ever compared that
MEAN to `peerComposite * RM_PERF_FLAG_RATIO (1.25)`. Under a narrow
filter (confirmed live: Source=Google + Sub-source=Non-UTM/Search, Last 7
Days), per-RM `n` collapses to 5-16 leads; the shrinkage weight
(`K/(n+K)`, 44-62% at that range) pulls the mean back toward the peer
average regardless of how extreme the observed rate is, so nobody ever
crossed the ratio line — even RMs whose actual evidence would be quite
improbable under the peer rate by chance (several sat at 1.12-1.18x peer
on n=5-16, all reading "On Track").

**The fix** also computes the posterior's VARIANCE (not just its mean —
`rmPerfBetaPosteriorVariance`, the standard Beta variance formula) and
changes the decision rule from "is the point estimate above the ratio" to
"does a z-score against the ratio line, run through a normal-CDF
approximation (`rmPerfNormalCdf`, Abramowitz & Stegun 7.1.26, no library
needed), clear a confidence bar." Every existing field (`composite`,
`peerComposite`, `shrunkRate` per rule, etc.) is computed EXACTLY as
before — this only adds `compositeVariance`/`confidence` and changes the
one comparison that decides `classification`.

**Critical, counter-intuitive property — the threshold MUST sit below
0.5, this is not a typo.** Because `z` is centered exactly at
`peerComposite * RM_PERF_FLAG_RATIO`, `confidence >= 0.5` is
MATHEMATICALLY IDENTICAL to the old point-estimate rule (same
comparison, just via the sign of `z` instead of the raw composite) —
proven by hand and independently by a planning subagent. Raising the
threshold toward 0.8-0.9 (the "feels right" instinct for something named
"confidence") would make flagging STRICTLY MORE conservative than
today — the opposite of the goal. To actually catch more small-sample
problems the threshold has to sit below 0.5: it stops meaning "how sure
are we" in the everyday sense and means "does the weight of evidence lean
far enough past pure noise to act on it, even before the point estimate
itself has fully crossed the line." A future reader "fixing" this
constant back up above 0.5 would silently revert the whole feature to
today's behavior — see the constant's own prominent code comment in
`js/core-rm-performance.js`.

**Calibration, confirmed with the user via AskUserQuestion** (catch rate
for a genuinely-1.5x-peer RM vs. false-flag rate for an at-peer-rate
clean RM, both at n=5-16 — worked out by a planning subagent's Monte
Carlo / closed-form method):

| threshold | false-flag rate (clean RM) | catch rate (bad RM, n=5) | catch rate (bad RM, n=16) |
|---|---|---|---|
| 0.50 (= old rule, no change) | 6-7% | 36.5% | 68.2% |
| **0.40 — CHOSEN (violation composite)** | **10-13%** | **50.6%** | **78.1%** |
| **0.35 — CHOSEN (Opp-conversion)** | 13-18% | 58.6% | 82.3% |

`RM_PERF_CONFIDENCE_THRESHOLD = 0.40` for the violation composite (4
scored rules); `RM_OPP_CONFIDENCE_THRESHOLD = 0.35` for the §9.7.3
Opp-conversion signal (a single proportion). They're deliberately
different: the violation composite's `compositeVariance` is a documented
**anti-conservative** approximation (see next paragraph) — its threshold
is the more conservative of the two to partially offset that; the
Opp-conversion side has no such bias and can sit closer to its true
calibration.

**Known limitation, confirmed algebraically**: `compositeVariance = Σ
w_k² * var_k` treats the 4 scored rules as independent. They plausibly
correlate positively (a neglected lead trips several rules on the same
bad days), so this UNDERSTATES true variance — confidence numbers run
somewhat hot (anti-conservative), not the reverse. Not fixed here (would
need real covariance data this codebase doesn't have); documented as a
reason the violation-side threshold is the more conservative pick above.

**`.gs` port**: unlike the browser-only §9.7.3 Opp-Conversion engine,
this DOES get a full `.gs` port (`RM_PERF_CONFIDENCE_THRESHOLD_GS_`,
`rmPerfNormalCdfGs_`, `rmPerfBetaPosteriorVarianceGs_`,
`classifyRmPerformanceGs_` updated) — `RM_PERF_FLAG_RATIO` and its
sibling constants are already in `test/check-runtime-parity.py`'s
parity-checked pairs, meaning the project's own convention is that the
dashboard's classification and the console leaderboard's
(`reportRmPerformanceNow`) should agree, not just share constant values.
`RM_PERF_CONFIDENCE_THRESHOLD` is registered there too (a plain scalar,
parseable); `rmPerfNormalCdf`/`rmPerfBetaPosteriorVariance` (functions)
are not — kept in parity by hand, backed by identical reference-value
unit tests on both sides instead (4 known z→confidence values each).

**Fixture methodology, worth noting for future test-writers**: the
`tests/frontend-harness.html` fixtures were tuned EMPIRICALLY against the
real running engine (built a candidate fixture, called
`computeRmPerformance` directly via the browser console, read the actual
composite/confidence numbers, iterated) rather than hand-derived on
paper — the 4 scored rules have different weights AND different
eligibility gates (`stageStuck48h` and `followupOverdue` are mutually
exclusive by lead age; `isNotUpdated` keys off `canonicalStage`), so a
pure pen-and-paper calculation would have been fragile and error-prone.
The `Tests_DailyRmIssueLog.gs` fixtures, by contrast, reuse the file's
own existing `rmPerfBadRow_`/`rmPerfCleanRow_` helpers, which already
isolate `isNotUpdated` as the only rule that ever differs from its peer
average for any group in those fixtures — that reduces to a clean
single-rule Beta-Binomial problem, hand-derived by closed-form algebra
and confirmed correct on the first real test run (0 failures).

**Verified**: `tests/frontend-harness.html` +16 assertions (large-n
regression pair, the small-n reproduction of the originally-reported bug,
a degenerate-variance fallback check, an Opp-conversion mirror of the
first two, `rmPerfNormalCdf` reference values, and a rendered-HTML check
that the confidence annotation appears only on elevated rows) — full
suite 153/153. `Tests_DailyRmIssueLog.gs` +12 assertions (the same
large-n/small-n pair via `rmPerfBadRow_`/`rmPerfCleanRow_`, plus
`rmPerfNormalCdfGs_` reference values) — full suite 1204/1204 via
`test/run-gs-tests-headless.py`. `test/check-runtime-parity.py`: 15 plain
pairs checked, `RM_PERF_CONFIDENCE_THRESHOLD` clean.

**UI/PDF**: the computed confidence percentage is surfaced now (user
confirmed, not deferred) — `js/tab-repeat-offenders.js`'s
`rmPerformanceTableHtml` appends it next to the Status chip, and
`js/repeat-offenders-pdf.js`'s `_repeatOffendersPdfTableRows` appends it
to the Name cell's second line — both via the shared
`rmPerfConfidenceLabel` helper (`js/core-rm-performance.js`), only ever
shown for an elevated (Below Expectations / Watch) row, never for On
Track / Insufficient Data, and never when the degenerate fallback fired
(`confidence === null`).

**Not part of this change**: the §9.7.3 Opp-Conversion engine's own
`RM_OPP_*` constants stay browser-only (no `.gs` twin), same as before —
this change only added a confidence gate to its existing `lowConversion`
decision, it didn't change which runtime owns it.

### 9.8 "Behind on Today's Calls" could UNDERCOUNT a real interaction — fixed 2026-10-01

Root-caused via a read-only diagnostic against the live production sheet,
triggered by lead 2245665 (Riya Yadav, Minas Patel's Western team)
receiving a real, incorrect "Still open — Behind on Today's Calls"
follow-up email (`OvernightEmailer.gs` Checkpoint 1+2).

**What was wrong**: `computeSlaFlags_`/`enrichLead`'s `attemptsToday`, for
a lead not created today, is normally `call_attempts - baseline` (today's
real delta against the most recent pre-today `Movement_Log` snapshot — see
§6's own entry for why this exists at all: it was itself a 2026-0X fix for
the OPPOSITE failure mode, undercounting a lead that was called but never
commented on). Lead 2245665's `call_attempts` was identical to its own
pre-today baseline (11 = 11) despite a real, dated, TODAY-timestamped
"Calling Status/Comment : Not Reachable" entry in
`internal_status_comments` — a genuine interaction happened, it just never
incremented `call_attempts` for whatever reason on the CRM side. The delta
read 0, so the lead was flagged (and emailed) as behind, when a real
RM action had actually happened that day.

**The fix**: `attemptsToday` (both `SlaEngine.gs`'s `computeSlaFlags_` and
`js/core-lead-model.js`'s `enrichLead`, kept in sync as always) now takes
`MAX(delta, today's dated comment count)` instead of the delta alone. The
comment-count side (`countTodayCommentEntries_`/`loggedToday`) already
existed as the no-baseline-yet fallback; it's now computed unconditionally
and folded into the baseline branch via `Math.max`, rather than only ever
running when there's no baseline at all. This doesn't reopen the original
undercount problem the delta itself was built to fix — an uncommented real
call still wins via the delta, completely unaffected — and it closes the
new failure mode: a commented interaction the counter failed to increment
for can no longer be invisible to this check.

**Verified**: `Tests_SlaEngine.gs` +3 assertions (the exact incident shape
— 5 today-dated comments with a zero delta correctly clears the daily
minimum; 4 comments alone still correctly falls short of it, proving this
is a MAX, not an automatic pass; a real delta with zero same-day comments
still clears via the delta alone, unaffected) — full suite 1220/1220 via
`test/run-gs-tests-headless.py`. `tests/frontend-harness.html` +3
assertions, same 3 scenarios, calling `enrichLead` directly with
`_todayCallBaselineByKey` set by hand (the harness's own mocked
Movement_Log always comes back empty, so the full `fetchAndRender()`
pipeline alone can never populate a baseline and exercise this branch) —
full suite 156/156. Not tracked by `test/check-runtime-parity.py` (full
function logic, not a parseable constant — same category as
`rmPerfNormalCdf` in §9.7.5, kept in parity by hand instead).
