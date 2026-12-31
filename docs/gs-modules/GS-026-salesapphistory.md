# GS-026 - SalesAppHistory.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `SalesAppHistory.gs` |
| **Owner** | Snehil |
| **Component Status** | Built, not live yet |
| **Record Status** | Draft |
| **Last Verified** | 2026-12-29 - local suite |

## Purpose / reason to exist

One client can have several leads, and one lead several RMs. This file decides whose history on a client may be shown to whom in the RM / TL app:
closed leads to everybody who has the client, an open lead only to its RM and the managers above that RM (owner, 2026-12-29).

## Responsibilities

`salesAppMayReadGs_` is the rule. `salesAppAddHistoryGs_` fills `own_history`, `closed_history`, `client_key` and `hide_totals` of `App_Queue`, and applies the
same rule to the manager's advice, the call total and the channel-partner sign. The app joins the open leads per viewer (`sales-app/History.gs`).

## Trigger schedule

None - called by `GS-024`'s build.

## Failure / error behaviour

Fails closed: a person who cannot be placed, or whose lead is not certainly closed, is left out.

## Known limits

Knows only the leads in the leads import: closed leads of the last 7 days and the open pipeline.

## Not live until pasted

Paste together with `SalesAppQueue.gs`; each needs the other.

## Validation

`Tests_SalesAppQueue.gs` (section "whose history on a client may be shown to whom") and `tests/sales-app-harness.html`.

## Relationships

- **Depends On:** `GS-024`
- **Used By:** `GS-024`, `GS-027`

## Version / change reference

- 2026-12-31 - each lead also carries `may_read` and `presales_key`, for `GS-027`.
- 2026-12-30 - `assigned` (the "Assigned" label) only for Suspect and Not Updated leads.
- 2026-12-29 - created. Change record `docs/changes/2026-12-29-sales-app-phase-1.md`.
