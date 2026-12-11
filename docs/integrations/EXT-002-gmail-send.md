# EXT-002 — Gmail send (dashboard OAuth grant + `GmailApp` + Advanced Gmail Service)

| | |
|---|---|
| **Type** | `EXT-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | Browser: `js/reports-gmail.js` (`performGmailSend`). Backend: `GmailApp` + the Advanced Gmail Service in `OvernightEmailer.gs` / `AllIssuesEmailer.gs` / `EmailInfra.gs`. |
| **Owner** | Snehil |
| **Component Status** | Active |
| **Component / Record** | Active / Closed + Monitored |
| **Last Verified** | 2026-10-19 against commit `94a90c4` - re-read against 6ca53d2/da197cd (email E2E D1-D6), a21a10c/2572f79/f8fe0d0 (consolidated Rajesh Muni / Manisha rathod / Snehil Chhimwal), ce5c203/06a5084 (CH-level no-role) and 4b83dae (SLA label rename); the Gmail send path (GmailApp / Advanced Gmail Service, js/reports-gmail.js) is unchanged |

## Purpose / reason to exist

The region summary emails are sent through Gmail. The dashboard sends
on-demand from the signed-in user's own Gmail (a **separate OAuth
grant** — `gmail.send`), so a manager can send without leaving the page;
the Apps Script backend sends unattended via `GmailApp` and, for
same-thread replies, the raw **Advanced Gmail Service** (because
`GmailThread.reply()` misroutes). This record covers both send paths.

## What it's used for

- **Browser:** one-click send of a generated region report
  (`sendReportViaGmail`) and bulk "send all" (`sendAllReportsGmail`).
- **Backend:** the 10:00 / 13:00 overnight emails (`GS-010`), the 17:00
  all-issues emails (`GS-001`), CH-level rollups, and ops-alert emails
  (`notifyOpsAlertGs_`, `notifyLeadSendFailuresGs_`).

## Called from — `JS-XXX` / `GS-XXX` list

| ID | Which `FN-XXX` | Operation |
|---|---|---|
| `JS-015` | `performGmailSend` (FN-103) | the one real browser `POST .../messages/send` |
| `JS-015` | `_runBulkGmailSend` / `sendAllReportsGmail` (FN-108) | sequential bulk send |
| `JS-018` | `logEmailSend` (FN-130) | logs a send to `Send_Log` (not a send itself) |
| `GS-010` | `sendCombinedMorningEmail_` (FN-275), `sendThreadedGmailReply_` (FN-236) | 10:00 send / 13:00 threaded reply (Advanced Gmail Service) |
| `GS-001` | `sendOneAllIssuesEmail_` (FN-176) | 17:00 send |
| `GS-004` | `notifyOpsAlertGs_` / `notifyLeadSendFailuresGs_` (FN-203) | ops alerts |

## API surfaces — `API-XXX` sub-table

| ID | Call pattern | Quota / rate limit | Retry behaviour |
|---|---|---|---|
| API-004 | Browser: `POST gmail.googleapis.com/gmail/v1/users/me/messages/send` with a base64url raw MIME body (`buildRawEmail`, `JS-015` FN-104) | Gmail send quota (per user/day) | **none** — a failure rejects and restores the button (preserving a prior "Sent" state, `JS-015` EXC-027); bulk sends are **sequential** to reduce rate-limit risk |
| API-005 | Backend: `GmailApp.sendEmail(...)` | Apps Script Gmail quota | `withSendRetry_` (`GS-004` FN-196) — backoff, then an ops alert |
| API-006 | Backend: Advanced Gmail Service `Gmail.Users.Messages.send` for a **threaded reply** (`sendThreadedGmailReply_`) | as API-005 | `withSendRetry_` |

## Auth mechanism

- **Browser:** a **second, independent** OAuth grant for the `gmail.send`
  scope, sharing the **one** Client ID (`DEFAULT_CLIENT_ID`, `#L42` in
  `js/reports-gmail.js` — `888792607049-…apps.googleusercontent.com`,
  `HANDOVER.md` §4.2) via a separate `initTokenClient()` call. Kept
  distinct from the Sheets sign-in gate (`EXT-003`) so browsing never
  prompts for send permission. Token = `gmailAccessToken`; a
  `localStorage` Client-ID override is supported.
- **Backend:** the bound Apps Script project's own Gmail authorization
  (sends as the trigger installer). The Advanced Gmail Service must be
  enabled in the project's manifest.

## Known failure modes

| Condition | Result |
|---|---|
| consent denied / popup closed | `performGmailSend` rejects; send does not happen (`JS-015` EXC-026) |
| token expires mid-batch | OAuth resume branches on `pending.kind==='bulk'` and continues (`JS-015` EXC-028 — does not reproduce as a bug) |
| a send fails after one succeeded (bulk) | button restored to its prior **"Sent"** state, not bare "Send" (`JS-015` EXC-027) |
| `GmailThread.reply()` would send to the last sender | worked around by `sendThreadedGmailReply_` via the Advanced Gmail Service (`GS-010` EXC-080) |
| Gmail quota exhausted | backend: `withSendRetry_` then an ops alert; browser: the send fails visibly |
| the "Leads NOT sent" HTML report (`notifyLeadSendFailuresGs_`) fails to send | since 2026-10-13: re-sent as a plain-text ops alert via `notifyOpsAlertGs_` (GmailApp, then the Advanced Gmail Service) (`GS-004` EXC-150) |
| a backend send fails after all 3 `withSendRetry_` attempts | each attempt made its own draft, so up to 3 identical drafts may sit in Gmail Drafts (not deleted); the 17:00 failure alerts say to send only one (`GS-004` FN-196, `GS-001` FN-176) |
| `TEST_MODE_OVERRIDE_EMAIL` / `_` set | **every** recipient silently redirected — a footgun on both runtimes (`JS-016` CFG-024 / `GS-004` CFG-039). Backend only, since 2026-09-25: TEST MODE also writes NO production state (log rows/checkpoint columns), and CH-level reports + Section-2-only buckets now honor it too (they used to reach real inboxes) |

## Rate-limit / retry behaviour

Backend: `withSendRetry_` (backoff). Browser: no retry; bulk sends are
deliberately **sequential** (not `Promise.all`) to stay under Gmail's
rate limits (`JS-015` FN-108).

## Permissions / security-sensitive notes

The browser grant lets the page send email **as the signed-in user** —
the most privileged capability in the dashboard. Prohibited-action
policy: this project never asks a user to enter credentials; the OAuth
consent screen handles auth. `Send_Log` (`SHEET-011`) records what the
browser sent; `AllIssues_Log` / `Overnight_Log` record the backend
sends.

## Data lineage

Report objects (`JS-014`) + resolved recipients (`JS-016`
`recipientsForReport`, or `GS-004` `resolveRecipientEmailsForRegion_`) →
raw MIME → this API → an email. Then `Send_Log` / `AllIssues_Log` /
`Overnight_Log`. Full flow: `DATA-005`.

## Exceptions & error handling

See "Known failure modes." Browser rejections restore the UI; backend
failures retry then ops-alert and show as Failed in Executions.

## Architecture relationship

Layer 12 (client Gmail send) + layer 17 (backend automation) in
`LOGIC_AUDIT.md` Part 1 §1.

## Related documentation

`HANDOVER.md` §3 step 4, §4.2, §4.3; `LOGIC_AUDIT.md` Part 1 §1, §4c/§4d,
Part 3 §3.9, Part 6 findings; `CLAUDE.md`.

## Relationships

- **Depends On:** `JS-014` (report content), `JS-016`, `GS-004`
  (recipients), `EXT-003` (shares the one Client ID; the Gmail grant is
  a second scope on it)
- **Used By:** `TAB-003`, `TAB-007`, `JS-015`, `JS-018`, `JS-021`,
  `GS-001`, `GS-004`, `GS-009`, `GS-010`, `SHEET-011`, `SHEET-013`,
  `SHEET-014`, `DATA-005`
- **Related:** `EXT-001` (Sheets — the other Google API)

## Source of truth

`js/reports-gmail.js` `performGmailSend` `#L339`, `buildRawEmail` `#L250`,
`DEFAULT_CLIENT_ID` `~#L42`; `OvernightEmailer.gs` `sendThreadedGmailReply_`
`#L1544`; `EmailInfra.gs` `withSendRetry_` `#L634`.

## Validation

- **Method:** call sites enumerated by grep at `c82ec67`; the
  single-Client-ID / two-scope design cross-checked against `HANDOVER.md`
  §4.2; the batch OAuth-resume confirmed working per `LOGIC_AUDIT.md`
  Part 6 §6.1 row 3; the `GmailThread.reply()` workaround confirmed in
  `sendThreadedGmailReply_`. `tests/frontend-harness.html` mocks
  `window.fetch` for `performGmailSend`; `Tests_OvernightEmailer.gs` /
  `Tests_AllIssuesEmailer.gs` mock `GmailApp`.
- **Evidence:** `LOGIC_AUDIT.md` Part 6 §6.1 row 3; `HANDOVER.md` §4.2;
  `.github/workflows/test.yml`; `tests/frontend-harness.html`.
- **Status:** Validated 2026-09-10.

## Version / change reference

Verified at `c82ec67`; record created by `DOC-033`.

**Revalidated 2026-09-24** `8fe9714`: `check-catalog.py`'s own change-impact
tracker flagged this record as behind after `EmailInfra.gs` advanced —
checked directly against this record's own "Revalidation trigger" list
below (scope/Client-ID, raw MIME encoding, bulk-send model, Advanced
Gmail Service usage, `TEST_MODE_OVERRIDE_EMAIL`/`_` handling). The
actual change (`GS-004`'s own Version/change reference has the full
story) only touches WHICH address one narrow recipient-resolution
branch CCs — none of this record's own triggers, so genuinely
unaffected. No content change needed; this entry exists so the drift
note doesn't read as ignored.

**Revalidated 2026-09-25** `ff91419`: `check-catalog.py` flagged this record again after `EmailInfra.gs` advanced. Checked against this record's own "Revalidation trigger" list below — the change (`GS-004`'s Version/change reference has the full story) adds one recipient bucket for RMs named "Futwork" inside `resolveRecipientEmailsForRegion_`; it doesn't touch scope/Client-ID, raw MIME encoding, the bulk-send model, Advanced Gmail Service usage, or `TEST_MODE_OVERRIDE_EMAIL`/`_` handling (the Futwork bucket still passes through the same TEST_MODE block). The browser send path (`recipientsForReport`, `js/reports-ui.js`) is region-level via the Region Recipients panel, not per-RM, so the rule doesn't apply there. Genuinely unaffected; this entry exists so the drift note doesn't read as ignored.

**Revalidated + updated 2026-09-25** `57e5545`: `GS-004`'s TEST MODE hardening changed the backend side of this record's own "Revalidation trigger" item (`TEST_MODE_OVERRIDE_EMAIL`/`_` handling): the two CH-level report sends (`GS-001`/`GS-010`) and Section-2-only buckets used to ignore it and could email real addresses during a test, and a test run wrote real-looking log/checkpoint rows that a later real run then honored (real incident, 2026-09-24/25 — `GS-004`'s Version/change reference has the full story). Known-failure-modes row updated. Nothing else here changed: scope/Client-ID, MIME encoding, bulk-send model, Advanced Gmail Service usage are untouched; the browser send path (`recipientsForReport`, `js/reports-ui.js`) has its own separate `TEST_MODE_OVERRIDE_EMAIL` and is unchanged.

**Revalidated 2026-09-25 (later)** `684956b`: `check-catalog.py` flagged this record after `EmailInfra.gs` advanced again. Checked against this record's own "Revalidation trigger" list below — the change (`GS-004`'s Version/change reference has the full story) groups Futwork leads under one key and adds region bands/labels to the email renderer; it touches none of scope/Client-ID, raw MIME encoding, the bulk-send model, Advanced Gmail Service usage, or `TEST_MODE_OVERRIDE_EMAIL`/`_` handling. Genuinely unaffected; this entry exists so the drift note doesn't read as ignored.

**Revalidated 2026-09-25 (evening)** `b3a58f9`: flagged again after `EmailInfra.gs` advanced. Checked against this record's own "Revalidation trigger" list below — the change (`GS-004`'s Version/change reference has the full story) adds a flush inside the write helper, a cell-size cap for JSON log cells, and per-bucket error isolation in `GS-010`'s loops; none of scope/Client-ID, raw MIME encoding, the bulk-send model, Advanced Gmail Service usage, or `TEST_MODE_OVERRIDE_EMAIL`/`_` handling changed. Genuinely unaffected; this entry exists so the drift note doesn't read as ignored.

**Revalidated 2026-09-26** `5aafbd4`: flagged after `EmailInfra.gs` advanced (`GS-004` `FN-298`/`CFG-070`, region P&L head Cc for Hyderabad and Bangalore). Checked against this record's own "Revalidation trigger" list below: only WHO is Cc'd changed (one more address on those regions' emails); the send mechanics (`GmailApp`/Advanced Gmail Service, `withSendRetry_`, threaded replies, TEST MODE redirection) are untouched, and TEST MODE still sends with no Cc. No change to this record's content.

**Revalidated 2026-09-30** `a1a21b4`: flagged again after `EmailInfra.gs` advanced (`GS-004` `CFG-070`, same P&L head Cc mechanism extended to Thane and Navi Mumbai, no code change beyond the config map). Checked against this record's own "Revalidation trigger" list below: same conclusion as 2026-09-26 — only WHO is Cc'd changed, on two more regions; send mechanics untouched. No change to this record's content.

**Revalidated 2026-10-05** `fb17144`: flagged after `EmailInfra.gs` advanced (`GS-004` `FN-323`..`FN-325`, email audit P1). The backend's `GmailApp.createDraft(...).send()` is now called from exactly one place, `sendGuardedEmailGs_`, which validates the recipient, subject, bodies and the leads an email counts BEFORE the draft is created; the Advanced Gmail Service threaded send (`sendThreadedGmailReply_`) validates and collapses CR/LF in its raw MIME headers. Ops alerts still use `GmailApp.sendEmail` by design. The browser's own `gmail.send` grant (`js/reports-gmail.js`) is unchanged — its body gate is plan step P11.

**Revalidated 2026-10-05** `dbeb7da`: flagged after `EmailInfra.gs` advanced again (`GS-004` `FN-325`, email audit P2). Every backend email is still a `multipart/alternative` message built from one opts object; its plain-text part now lists the leads instead of a one-line stub. No change to the send mechanism, scopes or recipients; the browser's `gmail.send` grant is unchanged.

**Revalidated 2026-10-05** `6fc3f3c`: flagged after `EmailInfra.gs` advanced again (`GS-004` `FN-327`, email audit P4). The three scheduled email jobs now hold one script-wide `LockService` lock for their whole run, so two runs can no longer overlap and double-send; a broken lock service fails open (the job runs, ops are alerted). No change to the Gmail send mechanism, scopes, recipients or the browser's `gmail.send` grant.

**Revalidated 2026-10-05** `d1caf9d`: flagged after `EmailInfra.gs` advanced again (`GS-004` `FN-328`, email audit P6). The 13:00 threaded reply (Advanced Gmail Service `Messages.send`) falls back to a plain `GmailApp` send only after a DEFINITE failure; a timeout / server error (the message may already be delivered) no longer triggers the fallback — it is recorded as `unconfirmed` and ops are alerted. No change to scopes, recipients or the browser grant.

**Revalidated 2026-10-05** `6acea29`: flagged after `EmailInfra.gs` advanced again (`GS-004` `FN-329`/`FN-330`, email audit P7). Neither change touches the Gmail send itself: one makes the LOG append that follows a send once-only, the other merges recipient buckets that share an address before any send. No change to scopes, recipients or the browser grant.

**Revalidated 2026-10-05** `fe9b37f`: flagged after `EmailInfra.gs` advanced again (`GS-004` `FN-331`..`FN-334`, email audit P9). One change touches Gmail sending: `notifyOpsAlertGs_` now retries GmailApp and then sends the ops alert through the Advanced Gmail Service (`Gmail.Users.Messages.send`, already authorized for the threaded replies — no new scope). Report emails and their recipients are unchanged.

**Revalidated 2026-10-05** `15d74d4`: flagged after `EmailInfra.gs` advanced again (`GS-004` `FN-336`, email audit P10). The change decides WHETHER a CH-level report is sent a second time the same day; it does not touch how any email is sent, who receives it, or the scopes.

**Revalidated 2026-10-07** `b9e6c7b`: flagged after `js/reports-gmail.js` advanced (`JS-015` `FN-337`, email audit P11). `performGmailSend` now refuses a send with no/invalid recipient, an empty subject/body or an all-markup HTML body before the Gmail API call, and collapses a line break in the subject. Scope (`gmail.send` + `userinfo.email`), the Client ID handling and the recipients are unchanged.

**Revalidated 2026-10-07** `415be48`: flagged after `EmailInfra.gs` advanced again (`GS-004` `CFG-091`, email audit P12). The change widens which errors `withRetry_` (Sheets calls and the Gmail thread READ) retries; `withSendRetry_` — the one wrapper around the actual Gmail send, deliberately never retrying an ambiguous error — is untouched, so no send is ever repeated by it.

**Revalidated 2026-10-07** `c416a01`: flagged after `EmailInfra.gs` advanced again (`GS-004` `FN-338`/`FN-339`, email audit P13). The ops, CH-level and Futwork addresses the backend sends to are now resolved from the private employee table by name instead of read from literals; how any message is sent, the scopes and the browser grant are unchanged.

**Revalidated 2026-10-07** `7799e44`: flagged after `EmailInfra.gs` advanced again (`GS-004` `FN-333`, email audit P16 / F23 — the hourly watchdog also reports the Movement_Log snapshot job through the existing ops-alert send path). How any message is sent, the scopes and the browser grant are unchanged.

**Revalidated 2026-10-09** `b1dbc3a`: flagged after `EmailInfra.gs` advanced (`GS-004` `FN-323`/`FN-324`, Email Ops EO-1a). The send gate now also reports WHICH counted leads were absent from a body (`missingLeadIds`), so the 17:00 emailer can drop just those leads and resend the rest; the Gmail send itself, its scopes, recipients and the browser grant are unchanged. The 17:00 job also records each send in a new ledger (`GS-015`), using the `GmailMessage` ids `send()` already returns.

**2026-10-09** (`ea5fdc5`, Email Ops, decision D6): email CONTENT only - a RED Leads tab adds a bottom "Data freshness notice" section (`GS-004` FN-408). The notice carries no lead ids, so the send-safety gate's lead check is unaffected; the Gmail send path itself is unchanged.

**2026-10-10** (`59db11b`, decision D8): the 2026-10-09 "Data freshness notice" was withdrawn; emails instead hold stale LEADS in a bottom block (`GS-021`) - email content only, every lead stays in the body, so the send-safety gate's lead check and the Gmail send path are unaffected.

**2026-10-10** (`ec19415`, Email Ops EO-13, decision D9): `sendGuardedEmailGs_` and `sendThreadedGmailReply_` now swap an address that bounced for the person next in the hierarchy (the ops address when nobody is above) just before the safety gate (`GS-022` `emailRerouteApplyGs_`, `SHEET-025`); the Gmail calls themselves are unchanged. **Not live until pasted.**

**2026-10-15** (`09eb9ca`, audit 2026-10-13 EI-1/EI-5/EI-10): the raw MIME of the ops alert sent through the Advanced Gmail Service (`sendOpsAlertViaGmailApiGs_`, `GS-004` FN-331) now base64-encodes the body (`Content-Transfer-Encoding: base64`, 76-character lines) instead of sending raw 8-bit text (EI-10). A "Leads NOT sent" report that fails is re-sent as a plain ops alert (EI-1). EI-5 is wording only: the draft-per-attempt behaviour of `withSendRetry_` is unchanged and is now explained in the 17:00 alerts. The other EI fixes in that commit (Region_Recipients lookup, send-gate id matching, watchdog, CH marks) do not touch the send mechanism; the scopes and `js/reports-gmail.js` (no commits since `ec19415`) are unchanged. **Not live until pasted.**

**2026-10-16** (`EmailInfra.gs` consolidated-region helpers, `GS-004`/`GS-001`): no change to how mail is sent. The 17:00 job sends one email (To the person, Cc one configured address) for each name in `ALL_ISSUES_CONSOLIDATED_RECIPIENTS_` instead of one per region, through the same `sendGuardedEmailGs_` path.

**2026-10-17 / 2026-10-19** (`ce5c203`, `06a5084`, `GS-004`): `chLevelReportRealToGs_` / `chLevelReportRoleGs_` only change the role text shown in CH-level report subjects; recipients and the send path are unchanged.

**2026-12-11** (cleanup plan Phase 5, owner-approved, no behaviour change; `../changes/2026-12-11-phase5-decisions.md`): the `GS-010` 10:00 caller is `sendCombinedMorningEmail_` (FN-275); the old standalone `sendOneOvernightEmail_` (FN-233) was retired.

## Revalidation trigger

The `gmail.send` scope or the shared Client ID changes; the raw MIME
encoding changes; `_runBulkGmailSend`'s sequential model changes; the
Advanced Gmail Service usage changes; `TEST_MODE_OVERRIDE_EMAIL` / `_`
handling changes.

## Handover relationship

`HANDOVER.md` §3 step 4, §4.2 cover this directly. Current as of
2026-09-09. A scope or Client-ID change must update `HANDOVER.md` §4.2 in
the same commit.

## Lifecycle / retention

N/A — an integration. Sends are logged to `SHEET-011` / `SHEET-013` /
`SHEET-014` (their own retention).

## Next action

none — Closed + Monitored. (The `TEST_MODE_OVERRIDE_EMAIL` footgun is a
known `LOGIC_AUDIT.md` finding on `JS-016` / `GS-004`, tracked there.)

## Closure evidence

Record committed for `DOC-033`; `docs/INDEX.md` `EXT-002` → `Closed +
Monitored`, `Last Verified` 2026-09-10, real call-site references
recorded. No `docs/changes/` record (`DOC-033`).
