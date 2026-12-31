# GS-027 - SalesAppActivities.gs

| | |
|---|---|
| **Type** | `GS-` (see `../NAMING_CONVENTIONS.md`) |
| **Location** | `SalesAppActivities.gs` |
| **Owner** | Snehil |
| **Component Status** | Live since 2026-12-31 |
| **Record Status** | Draft |
| **Last Verified** | 2026-12-31 - local suite |

## Purpose / reason to exist

The Activities tab and the managers' summary of the RM / TL app (owner, 2026-12-31) need to know, per open lead, what is planned: the visit the CRM has as
"Arranged", and what was only proposed in a comment or a call and is not in the CRM.

## Responsibilities

- `salesAppVisitGs_`, `salesAppVisitByGs_`: the newest visit entry, and who entered it (the status-log entry of the same minute).
- `salesAppDaysOfTextGs_`, `salesAppPlanOfNoteGs_`: the activity and the day named in a text, counted from the day it was written. Each activity goes with the day
  nearest to it ("call on Saturday for the Sunday visit" is a visit on Sunday).
- `salesAppProposedGs_`: the newest proposed visit, revisit, video call or meeting of the last 90 days; a plain call is no activity (owner). Dropped when a later
  note says it is over, when the CRM got a visit after it or has one on that day, and when its day is before last month.
- `salesAppAddPlansGs_`: fills `own_plans` (for the RM) and `team_plans` (for the managers above) of `App_Queue`, under the rule of `GS-026`.

What is today, this weekend or missed is worked out by the app at the moment of loading (`sales-app/Activities.gs`), not here.

## Trigger schedule

None - called by `GS-024`'s build.

## Failure / error behaviour

An unreadable date or an unknown author leaves the entry out for the RM. The app treats unreadable text as "nothing planned".

## Known limits

- The import holds only the newest visit entry per lead: an older one still open is not seen.
- Proposals are read from words, so some are wrong or missed. The app shows them as "Proposed, not in CRM ... Please check" and never adds them to the visits.

## Not live until pasted

Paste together with `SalesAppQueue.gs` and `SalesAppHistory.gs`; the three need each other.

## Validation

`Tests_SalesAppQueue.gs` (section "planned and proposed activities") and `tests/sales-app-harness.html`. The reader was also tried on the comments of the pilot
team's list on 2026-12-31.

## Relationships

- **Depends On:** `GS-002`, `GS-005`, `GS-012`, `GS-024`, `GS-026`
- **Used By:** `GS-024`

## Version / change reference

- 2026-12-31 - proposed calls left out; proposals kept from the first day of last month on (was: 7 days), for "Missed last month".
- 2026-12-31 - `b3d5df1`: "did not commit" and "no next step agreed" are no proposal; a long sentence is quoted around the words it was read from.
- 2026-12-31 - created. Change record `docs/changes/2026-12-29-sales-app-phase-1.md`.
