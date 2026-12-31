# CLAUDE.md — Leads Dashboard

Quick orientation and the gotchas that actually bite. For depth on any of
this, see `HANDOVER.md` — this file deliberately doesn't duplicate it.

**New to this project, or taking it over from another Claude account?** Read
`docs/TEAM_CLAUDE_HANDOVER.md` first (written 2026-10-10): the working
agreements with Snehil, the safety rules, every subsystem, and a full account
of what was built but is unused, withdrawn or superseded — and why.

## What this is

Two independent halves (plus a small web app, 3) sharing one Google Sheet, never talking to each
other directly:

1. **`dashboard.html` + `js/*.js`** — static, client-only, no build step, on
   GitHub Pages. A signed-in browser reads the Sheet via the Sheets API,
   renders every tab, writes back (snapshots, follow-ups, SLA history), and
   sends region-summary emails via a *separate* Gmail OAuth grant.
2. **The Apps Script backend** (`Core.gs`, `SlaEngine.gs`,
   `FollowupEngine.gs`, `EmailInfra.gs`, `MovementTracker.gs`,
   `OvernightEmailer.gs`, `AllIssuesEmailer.gs`, `RmHierarchy.gs`,
   `RmHierarchy.private.gs`, `UnmatchedCommentLogger.gs`,
   `DailyRmIssueLog.gs`, `OpsChecklistRunner.gs`,
   `LeadFollowupsStaleness.gs`, `WastedLeads.gs`, `SalesAppQueue.gs`, `SalesAppHistory.gs`, `SalesAppActivities.gs`, `SalesAppKpi.gs`) — bound to the same Sheet, running
   unattended on a fixed clock schedule for the things a static page
   can't do alone.

3. **`sales-app/`** (2026-12-29) — the RM / TL to-do web app, deployed as its own
   Apps Script project. Read `sales-app/README.md` first. **Never paste its files
   into the backend project, or a `doGet` into the backend**: a web app lets its
   visitors call every public function of the project. Test with
   `tests/sales-app-harness.html`.

9 of the 10 `js/core-*.js` files load first (`HANDOVER.md` §2 for the exact
order), then the tab files, then `main.js` last. The exception is
`core-rm-performance.js`, which loads later — interleaved among the tab files
(position 16 of 24) — and that's harmless because nothing at parse time calls
into it. Every `.gs` file shares ONE global namespace regardless of filename
— the split is purely organizational.

## The gotchas that actually cost time here

- **Before touching any file, check whether a `docs/` record already
  exists for it** — `docs/HOW_TO_FIND_DOCS_FOR_A_FEATURE.md` is the
  entry point; **`python3 test/whatis.py <filename>`** (added 2026-09-21)
  automates its first step, printing the component's Purpose,
  Cross-runtime duplication, Handover relationship, and one hop of
  Depends On in one command instead of a manual `grep docs/INDEX.md` +
  open-the-record. A surprising amount of "the session missed something"
  in this project has been exactly this — a record already existed and
  said the answer, nobody thought to look.
- **Ask "what's stale?" the mechanical way: `python3 test/check-staleness.py`**
  (added 2026-09-25; `docs/STALENESS_TRACKER.md` is the tracker it reads and
  refreshes). One report of what is already stale (drifted `#Lnn` anchors,
  stated facts in this file/`HANDOVER.md` that no longer match reality,
  `.gs` commits newer than their confirmed live paste, overdue chores) and
  what is about to be. `--fix-anchors` repairs anchor drift in `docs/`
  automatically. The recurring **`[Stale Sweep]`** To-Do tasks (1st/11th/21st)
  work it end to end. When you find a NEW kind of stale stated fact by hand,
  add a row to `FACT_CLAIMS` in that script instead of just fixing the one
  instance.
- **Leads import SQL changes are logged in `sql/CHANGELOG.md`.** Any change to
  `sql/coefficient_leads_import_v*.sql` adds an entry at the top of
  `sql/CHANGELOG.md` in the same commit (date, what and why, the owner's
  request, how it was tested in Metabase). The query's own header stays short
  — the version history lives in the changelog (owner request, 2026-12-22).
- **Apps Script does not auto-deploy from git.** The authoritative running
  copy is inside the Sheet's own Extensions → Apps Script editor. A `.gs`
  edit in this repo is not live until you manually paste its full contents
  over the matching file there and save — this has caused more than one
  real "the fix is committed but the bug is still happening live" incident.
  **`docs/STALENESS_TRACKER.md` has a deploy register** (per file: last
  commit confirmed live) — that table is how a later session knows a `.gs`
  change is still undeployed. Don't trust it from memory: **read the live
  editor directly from Chrome and match it to git with
  `python3 test/match-live-gs.py`** (procedure in the tracker; only hashes
  leave the browser) — **always the bulk hash-collection snippet (every
  open file in one pass), never just the one file you're about to edit.**
  Real incident, 2026-10-01: `RmHierarchy.gs` was pushed and verified live,
  but its own `Tests_RmHierarchy.gs` sat 2 commits behind, unnoticed,
  because only `RmHierarchy.gs`'s own hash got checked. **`--push`** turns
  that same bulk-hash string into ONE combined, ready-to-paste browser
  snippet that brings every file behind HEAD — production and its
  `Tests_*.gs` sibling alike — up to date in a single call, SHA-verified
  per file; no hand-written diff/gzip/base64 script per file or session.
  The live project is the one owned by Sakshi Sonawane —
  the two identically named projects under Snehil's own account are stale
  copies. Raw control characters in a `.gs` file (a NUL was silently turned
  into a space on paste) are flagged by `check-staleness.py`; write them as
  escapes.
  If you touched anything with a time trigger, re-run that file's
  `setupXxx()` once too (`HANDOVER.md` §4.3 for the full list).
- **Logic is duplicated across the two runtimes on purpose** (browser can't
  `import` Apps Script and vice versa) — `HANDOVER.md` §6 has the exact
  pairs (SLA rules, comment-classification keywords, row parsing). Editing
  one side only means the dashboard and the automatic emails will silently
  disagree about the same lead. **Run `python3 test/check-runtime-parity.py`
  after touching any pair in that table** — it diffs the actual data
  (keyword lists, weights, maps) between the two files instead of relying
  on memory to catch a one-sided edit. Not run in CI yet (`--strict` exits
  1 on a mismatch, once the pairs prove stable day-to-day); treat a
  mismatch as a lead to verify, not an automatic bug — it can legitimately
  differ when one runtime genuinely doesn't need a field the other does
  (confirmed for real: `HEADER_ALIASES`'s 2 browser-only keys).
  It cannot see the matching CODE, so after touching the comment
  classifier also run **`python3 test/check-twin-behaviour.py`**
  (2026-11-04): it runs `inferOutcomeGs_` and `inferOutcome` on the same
  ~800 comments (every signal phrase plus typo variants) and lists every
  disagreement; `--self-test` proves it still catches a deliberate break.
- **Follow-up advice is ALWAYS decided from the lead's WHOLE comment history, never from one comment** (user
  rule, 2026-11-20, after it regressed twice). Emails: `overnightFollowupHintGs_` -> `historyFollowUpGs_` first;
  dashboard: `suggestedFollowUp` -> `historyFollowUp` first. The newest-comment readers (`latestOutcomeGs_`,
  `latestFamilyOutcome`) may only feed the undated-legacy fallback or non-advice logging. Bare stage changes
  ("Suspect") are events, not comments. Any follow-up change must pass **`python3 test/check-followup-single-path.py`**
  (static guard, in CI) and **`python3 test/check-twin-behaviour.py`** (checks every worded comment is counted).
  Misspellings go in `SPELLING_FIXES_GS_` / `SPELLING_FIXES` (same entries in both), never as one-off rule edits.
  Every comment is READ but none is QUOTED back in the advice (user rule, 2026-11-23): facts (BHK / budget / carpet via
  `historyFacts*`) and plain-word outcomes only - `check-twin-behaviour.py` fails if a comment appears in the text. Email
  subjects carry the person's name and REGION, never their role ("Niraj Patil (Thane) Google Leads With Issue ...").
- **Everything date/time-sensitive is pinned to IST explicitly, never to
  whatever timezone the browser or the machine running a script happens to
  be in.** The dashboard uses `istDateKey`/`IST_TZ`-style helpers
  (`js/core-foundation.js`); Apps Script uses `istDayKeyGs_`
  (`Core.gs`) plus literal `+05:30` offsets when formatting a timestamp for
  a sheet cell. A "midnight" or "today" computed from local machine/browser
  time instead of one of these helpers will be wrong for anyone not
  physically in IST, and wrong for any script run in a UTC CI environment.
- **PowerShell auto-unwraps a single-element array return to a bare
  scalar.** Any local verification/ops script for this repo that does
  `$r = SomeFunction ...` and later reads `$r.Count` or `$r[0]` will
  silently misbehave the one time the result happens to have exactly one
  item (`.Count` reads as `$null`, not `1`) — confirmed for real writing
  `tests/test-server-merge.ps1`'s own assertions (2026-09-04, To-Do
  Dashboard project, same underlying PowerShell behavior). Wrap the call
  site in `@(...)` — `$r = @(SomeFunction ...)` — whenever the result must
  stay a real array regardless of how many items come back.
- **No CI/`clasp`/automated deploy for `.gs` files at all** — see the point
  above. There *is* CI for the test suite itself (`.github/workflows/test.yml`,
  runs `node test/run-gs-tests.js` on every push) — that only proves the
  logic is correct, not that it's live on the Sheet.
- **Adding a new `.gs` production or `Tests_*.gs` file needs THREE
  registrations, not one.** `Tests_RunAll.gs`'s `suites` array alone isn't
  enough — `test/run-gs-tests.js` (the Node/CI harness) hardcodes its own
  separate `PRODUCTION_FILES`/`TEST_FILES` lists, since Node has no way to
  discover "every file pasted into this Apps Script project" the way the
  real Apps Script editor does. Miss that list and CI throws a
  `ReferenceError` on the new suite function — it was never loaded into
  the sandbox, so `runAllTests()` can't resolve the name (real incident,
  CHECKLIST-006, 2026-09-09). Add it to: `Tests_RunAll.gs`'s `suites`
  array, `test/run-gs-tests.js`'s file lists, AND paste it into the live
  Apps Script editor per the point above. **Run `python3
  test/check-gs-registration.py`** (added 2026-09-21) after adding or
  renaming any `.gs`/`Tests_*.gs` file — it cross-checks disk, both
  `test/run-gs-tests.js` lists, and `Tests_RunAll.gs`'s `suites` array
  against each other in one command, catching exactly the CHECKLIST-006
  gap instead of relying on remembering all three places by eye.
- **`RmHierarchy.private.gs` is never in git** (`.gitignore`) — real
  employee emails. Get it directly from whoever last had it, out of band.
  Its absence doesn't crash anything; routing just silently degrades to a
  generic fallback address.
- **This machine has no local Node.js** as of 2026-09-04 (`node`/`gh` both
  unresolved in both Bash and PowerShell) — `npm test` can't run locally
  here, and neither `gh` nor a repo-admin token is available to download a
  failed CI run's logs (confirmed 2026-09-11: the Actions API's log-download
  endpoint 403s — "Must have admin rights to Repository"), so a red
  `Tests_*.gs` run's actual failure line isn't directly readable from here
  either. A working `python3`/`python` (Windows Store launcher) *is*
  available, confirmed 2026-09-09.
  - **Run `python3 test/run-gs-tests-headless.py` for a real local
    equivalent of `node test/run-gs-tests.js`** (added 2026-09-11) — drives
    the machine's already-installed Chrome/Edge in HEADLESS mode via
    Playwright's Python driver (`python3 -m pip install playwright`; no
    `playwright install` browser download needed, since it launches the
    system browser directly via `channel="chrome"`). It reads
    `test/run-gs-tests.js`'s own `PRODUCTION_FILES`/`TEST_FILES` arrays
    (regex-extracted, not retyped, so it can't drift out of sync with the
    real CI list), concatenates every file, and runs the exact same
    `Tests_*.gs` suite in the browser's JS engine instead of Node's `vm`.
    Real incident that motivated this: commit `8eb4b85` failed CI with no
    readable log (the 403 above); the actual bug (a self-referential
    test-fixture peer pool) could only be found by rebuilding this same
    check by hand in the interactive Browser pane — this script is that
    same approach turned into a reusable, headless (no visible tab, no
    render/paint overhead), one-command tool. Use it to catch a real
    failure BEFORE pushing, not as a replacement for a green CI run.
  - **Run it at awkward clock times and zones too** (added 2026-10-07):
    `--at 2026-10-08T00:00:20+05:30` starts its clock at that moment and `--tz UTC` sets
    its local zone (CI is UTC, this machine is IST). Most of the suite uses the REAL
    clock, so a fixture can be clean at 10:00 and wrong at 00:30 — the first sweep found
    exactly one (`Tests_OvernightEmailer.gs`'s `midWindow`). Do this after adding any
    test that uses `new Date()`; `HANDOVER.md` §7.1 has the list of times used.
  - **A green local/CI run does not prove the suite runs in Apps Script itself.** Run
    `python3 test/check-gs-runtime-globals.py` (added 2026-10-07) after touching a `.gs` file: it flags
    browser/Node-only globals (`atob`, `TextDecoder`, `Promise`, ...) that the test runners provide but the real
    editor does not. Real incident: `runAllTests()` threw `atob is not defined` in 3 suites the first time it ran live.
  - **Name lookups:** run `python3 test/check-name-lookups.py` (added 2026-12-11) after touching RM_Hierarchy /
    Manager_Directory lookups: every person lookup must go through `lookupRmChain_` / `managerEmailByNameGs_`. Real incident:
    the email lookup ignored a trailing " ." but the chain lookup did not, so "Jugnu ." leads went to the backstop email.
  - This still doesn't change the general point: `python3` is useful for
    local dry-runs/validation Node would otherwise cover and for building
    `.docx`/`.pptx` output, but GitHub Actions remains the authoritative
    gate — always confirm CI green after pushing, the headless run is a
    pre-push sanity check, not a substitute.
- **A real architectural change updates `HANDOVER.md`'s relevant section
  (§1–§3 especially) in the SAME commit** — not a separate follow-up, not
  "later." `HANDOVER.md` already says this about itself; stating it
  wasn't enough on its own — confirmed for real 2026-09-09, when it sat
  untouched for a full week (2026-09-02 → 09-09) through several real
  redesigns (RM Performance, the region-wise worst-5 breakdown, two new
  `.gs` subsystems) despite that exact sentence already being there. `docs/`
  (`DOCUMENTATION_PROJECT_PLAN.md`) will eventually take over this job for
  real (`docs/RELATIONSHIP_MAP.md` + component records, Phase 2/3, not
  built yet) — until then `HANDOVER.md` is it, and
  `test/check-docs-coverage.js` (below) now WARNS in CI when it's gone
  stale too long, since a written rule with nothing checking it drifts
  regardless of how clearly it's stated.

## Testing

- **`.gs` changes**: `Tests_Mocks.gs` + one `Tests_<File>.gs` per production
  file + `Tests_RunAll.gs` — real assertions against in-memory fakes of
  `SpreadsheetApp`/`GmailApp`/`Utilities`/`ScriptApp`, never your real
  spreadsheet or a real send. Run locally with `node test/run-gs-tests.js`
  (needs Node — see above) or via CI on push. When you add/change a `.gs`
  function, add the matching assertion in the same commit.
- **`js/*.js` changes**: the persisted suite is
  `tests/frontend-harness.html` — it grafts the real `dashboard.html` +
  `js/*.js`, mocks only the network boundary (Sheets read + OAuth token
  pair), and runs synthetic leads through the real `fetchAndRender()`
  pipeline. **In CI as its own `frontend-harness` job on the official
  Playwright container, blocking** (`test/run-frontend-harness.mjs`; see
  `HANDOVER.md` §7.2). Re-run + extend it locally after any dashboard-side
  change (serve the repo, open the page) rather than hand-verifying in the
  console.
- **Changing, adding, or removing any `js/*.js` / `.gs` file — or editing
  a `docs/` record or `docs/INDEX.md`**: two CI steps run after the `.gs`
  suite.
  - `test/check-docs-coverage.js` (`CI-001`–`CI-005`) — file↔record
    existence for `js/*.js` + `.gs`, plus a `HANDOVER.md` "updated" date
    age warning. WARN-ONLY (always exits 0).
  - `test/check-catalog.py` (`t-tf-5ad22d8e4c2e`, 2026-09-10) — the
    catalog change-control tripwires. **BLOCKING** on: (A) `docs/INDEX.md`
    internal `Depends On` / `Used By` reciprocity, (B) `INDEX.md` ↔
    record-file coverage both ways across all 7 own-file types, (C) an
    `INDEX.md` `Location` naming a `js/`/`.gs` file that no longer exists.
    **Advisory** (prints, doesn't fail): (D) a record whose `Last
    Verified` commit is behind `HEAD` on its `## Location` path, (E) for
    the push's commit range, the affected component IDs + 1-hop impact +
    a ready-to-run `update-tasks.ps1` ops JSON to open the revalidation
    task (CI can't reach `tasks.json`). Set `CATALOG_STRICT=1` to make
    D/E blocking too. Needs `fetch-depth: 0` on `actions/checkout`
    (already set). Runnable locally: `python3 test/check-catalog.py
    [<before-sha> <after-sha>]`.
  - **When a real code change lands**, check E's output in the CI log,
    run the ops JSON it prints to open the revalidation task, then work
    it per `docs/HOW_TO_UPDATE_A_COMPONENT.md` (the human half of the
    loop — `DOCUMENTATION_PROJECT_PLAN.md` Change-Control Mechanism steps
    7–10). `test/check-docs-coverage.js`'s WARN-ONLY graduation is now
    moot — `check-catalog.py` B is the blocking coverage check.
  - **Resolve check D's drift notes for records YOUR OWN session's
    changes caused, before ending that session** — real incident,
    2026-09-21: 3 records (`GS-002`/`GS-003`/`GS-008`, all touched by
    commits made earlier the same day) sat drifted through this whole
    session's other work until a dedicated pass finally closed them, plus
    a *second*, self-inflicted version of the same gap — 5 records
    (`TAB-009`/`JS-025`/`GS-011`/`SHEET-016`/`SHEET-017`) got their `##
    Last Verified` set to a `(pending commit)` placeholder before the
    commit landed, and nobody circled back to swap in the real sha
    afterward, so they read as permanently unverified. **Never leave
    `(pending commit)` as a final state** — if you must write a record
    before committing, come back immediately after and replace it with
    the real sha in the same turn. D staying advisory (not
    `CATALOG_STRICT=1`) is deliberate — it can't distinguish drift your
    own session caused from pre-existing drift from other work, so making
    it hard-blocking would fail CI on unrelated debt — but that only
    works if a session treats "advisory" as "still mine to act on,"
    not as permission to ignore it.
- **Changing automatic email, RM hierarchy routing, or worst-performing-RM
  logic specifically** (`OvernightEmailer.gs`/`AllIssuesEmailer.gs`,
  `RmHierarchy.gs`, RM Performance/`DailyRmIssueLog.gs`): run
  `OPS_CHECKLIST.md`'s pre-change and post-deploy items *before and after*
  the `Tests_*.gs` run above, not instead of it — a green test suite proves
  the logic is correct, the checklist catches the class of gap that's
  correct-but-silently-incomplete (an unthreaded new argument, a
  rolling-vs-calendar-day window, a drifted constant between the two
  runtimes).
- **Whenever you get a fresh "HR Live" roster export** (before hand-editing
  `RM_HIERARCHY_RAW_` off of it): run `python3
  test/refresh-rm-hierarchy.py <path-to-export.csv>` first (dry run by
  default; add `--apply` once you've read the report). It supersedes
  running `check-rm-hierarchy-drift.py` by hand — it runs that script's own
  checks internally (imported, not copy-pasted, so they can't drift apart)
  plus the one direction that script structurally can't see: it only ever
  walks RM_HIERARCHY_RAW_'s EXISTING rows asking "is this still accurate",
  never the export asking "is every person here represented at all". That
  gap is what let Zoya Fathima (H6556, Cluster Head, joined 2026-09-16) go
  completely missing from RM_Hierarchy for ~13 days (2026-09-22 incident) —
  nothing ever looked for her, no matter how many times the old script ran.
  `refresh-rm-hierarchy.py` adds that missing check plus safe, automatic
  resolution for the unambiguous subset of both new joiners and stale
  fields (see its own docstring for exactly what "unambiguous" means and
  why most `ch` values still need a human — the export's chain columns are
  positional, not per-role, so blind auto-resolution would reproduce
  exactly this class of bug in a different, harder-to-spot shape). The
  older, narrower incident it was originally built for is the same class:
  Zeya Shaikh/Karan Shinde/Mayuresh Chavan's `tl` field kept pointing at
  Mukesh Yadav for ~3 months after they were reassigned to Kumar Babu,
  silent because a stale-but-still-resolving name is invisible to
  `auditUnresolvedRmsNow()` (that only catches names that don't resolve at
  all). Neither script runs in CI — the export is out-of-band, real
  employee data, never committed (same reasoning as
  `RmHierarchy.private.gs`).
- **Changing anything that reads or writes `Lead_Followups`**
  (`js/sheets-writeback.js`, `js/reports-ui.js`, `js/tab-movement.js`,
  `OvernightEmailer.gs`'s `pushUnresolvedToLeadFollowups_`/
  `waitForFollowupSuggestions_`, or `LeadFollowupsStaleness.gs`): read
  `LEAD_FOLLOWUPS_STALENESS.md` first — it maps every real consumer and
  each one's actual staleness tolerance, so a new write path or read site
  gets checked against the same reasoning rather than re-derived from
  scratch. If you add a new consumer, add it to that map in the same
  change, the same discipline this file's own Testing section already
  asks for `.gs` assertions.

## Where to look when something breaks

`HANDOVER.md` §8 is a maintained list of real past incidents and their
symptoms (missing nightly capture, slow email sends, mis-routed recipients,
a real dedup bug from a Sheets Date-vs-string mismatch) — check there before
assuming something is a new bug. `OPS_CHECKLIST.md` is the companion,
proactive counterpart — periodic checks (RM-hierarchy gaps, Manager_Directory
email gaps, Movement_Log capture freshness, worst-performer methodology
drift) meant to catch this project's slow-drifting failure class *before*
it produces one of §8's incidents, not after. `LEAD_FOLLOWUPS_STALENESS.md`
is the same idea, scoped to one sheet — a lead reads as stuck on an issue
it's already past ("in Follow-up" despite being an Opportunity, etc.),
check there before assuming the classification logic itself is wrong.
