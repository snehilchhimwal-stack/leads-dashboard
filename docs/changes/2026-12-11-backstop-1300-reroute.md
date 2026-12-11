# Change record — backstop leads re-routed at 13:00 (2026-12-11)

**Type:** Apps Script change (production + tests) + catalog. **Email change, owner-approved 2026-12-11:** who gets a backstop lead's 13:00 follow-up. Nothing else changes in any email. Not live until `OvernightEmailer.gs` and `Tests_OvernightEmailer.gs` are pasted; nothing to run afterwards.

## Why

On 11 Dec the 10:00 Bangalore digest went to the "Unmatched RMs (backstop)" address for a lead whose RM had been fixed the evening before; the 10:00 re-route (`rehomeBackstopAllIssuesRowsGs_`) went live only after that run. The 13:00 job then replied in the same backstop thread, because it reuses the 10:00 recipients. Owner: "if it is fixed before 13, why send it again?"

## Owner decisions (2026-12-11)

- A lead's manager is the one its 17:00 email went to; the 10:00 and 13:00 emails keep that manager. Each lead's SLA status is still re-checked when each email is built.
- The one exception is the backstop email, which has no manager: a backstop lead whose RM resolves goes to the real manager, at 10:00 (already live) and now at 13:00.
- A moved lead goes to the real manager in a new 13:00 email when the manager has no 10:00 thread today ("send to real manager", not "just drop it").
- No new warnings (the existing pre-17:00 and post-HR-sync unmatched-RM warnings are unchanged).
- The check runs inside the 13:00 job, just before the replies are built, not as a separate 12:45 trigger: it sees the newer data, and the 12:44 snapshot run holds the script lock at 12:45.

## What changed (`OvernightEmailer.gs`)

| Part | Change |
|---|---|
| `rehomeBackstopFollowupGs_` (new, FN-561) | Runs in the 13:00 job after Pass 1 and the Checkpoint-1-pending load, before the ledger plan; not in a recovery run. In every backstop reply it resolves the leads' RMs again with today's RM_Hierarchy (Section 1: this morning's leads; Section 2: yesterday's 17:00 leads). Leads that now reach a manager leave the backstop reply and join that manager's own 13:00 reply in the same region, or one new email when there is none. Skips a manager whose 13:00 email already went today (ledger). Same filters as the 10:00 re-route. Writes nothing itself; a failure leaves the backstop reply as it was. |
| `sendCombinedFollowupEmail_` | A bucket with no thread is sent as one new email through the send-safety gate (no "Re:", the manager's own subject); blocked / failed / unconfirmed are recorded in the ledger and alerted. No `Overnight_Log` cells are written for it. |
| `writeFollowupResultGs_` | Does nothing when there is no `Overnight_Log` row. |
| 13:00 send loop | "Re: " is added only when there is a thread. |

A backstop reply left with nothing is not sent; its Checkpoint 2 is recorded as empty on the backstop's `AllIssues_Log` row, as for any bucket with nothing unresolved.

**Known limit:** a new email that definitely fails is alerted to ops ("send them by hand"); `recoverFailedFollowupBucketsNow` cannot re-send it, because it has no `Overnight_Log` row.

## Verification

- Tests: 4,867 passed, 0 failed (normal, `--tz UTC`, `--at 2026-12-12T00:00:20+05:30`, `--at 2026-12-12T13:05:00+05:30`). New tests in `Tests_OvernightEmailer.gs`: the re-route unit cases (a new email; joining the manager's reply; not joining another region's reply; Section 2 moved; no second email to a manager already sent today; nothing moved for unresolved / CH-level / ordinary / multi-region; resolver failure), the new-email send, and one whole 13:00 job run.
- Mutation check: each of seven deliberate breaks (call removed, new-email path removed, "Re:" kept, ledger guard removed, Section 2 not moved, any-region join, multi-region filter removed) fails at least one test.
- Email check: the 787 emails the previous test suite builds are identical on the old and new code (0 differing).
- Static checks: registration, name lookups, follow-up single path, runtime parity clean; runtime globals at the known 9; catalog clean.
