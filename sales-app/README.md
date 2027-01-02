# RM / TL to-do app (Phase 1)

A small web app where an RM sees only their own leads to act on, and a TL / TM / RH / CH sees everyone below them. It is a **separate
Apps Script project** from the leads backend: a web app lets anyone who can open it call every public function of its project, and the
backend's public functions send emails and change tabs.

```
leads tab -> SalesAppQueue.gs (backend project, every 30 minutes) -> App_Queue -> this app -> App_Log (answers to alerts, reminders)
                     \-> SalesAppKpi.gs -> App_KPI_Daily (one row per RM per day, for the Phase 3 trends)
```

## Where to change what

| To change | Edit |
|---|---|
| Which leads are on the list, and why; what is overdue | `SalesAppQueue.gs` (repo root) |
| The saved daily KPIs | `SalesAppKpi.gs` (repo root) |
| **Which teams may sign in** ("Open one more region" below) | the app's script property `SALES_APP_TEAMS`, no deployment. No region is open in the code (owner, 2027-01-02): one that is not in the property is closed. The rules: `saOpenKeys_` in `Access.gs`; the line for admins: `teamsOpenNote` in `ClientTeam.html` |
| Which teams' leads are in the app at all (now `[]` = every team; admins see them all) | `SA_TLS_` in `Config.gs` **and** `SALES_APP_TLS_` in `SalesAppQueue.gs` (a test checks they match) |
| Settings, tab names, limits | `Config.gs` |
| One person under two spellings (shown as one) | `SA_SAME_PERSON_` in `Config.gs` |
| Sign-in and who sees whom; who may "view as" whom (admin: anyone in the app; a manager: only people below them, look only) | `Access.gs` |
| Reading the list; when a planned follow-up means not overdue | `Queue.gs` (`saPlanned_`) |
| What happens after "Action done" (the RM or a manager above, always with what was done) or "Disagree": only under "All open leads" until newer CRM data, then gone or back with the reason | `Alerts.gs` (the rules) / `ClientAlerts.html` (words, buttons, forms) |
| "Not fully read yet": a lead whose comments or call transcripts are not all in the Sheet | `leadsReadCheckGs_` in `EmailInfra.gs`, `not_read` in `SalesAppQueue.gs` |
| Which RM a lead is listed for (the CRM's assigned RM, import column `crm_assigned_rm`) | `salesAppCurrentRmRowsGs_` in `SalesAppQueue.gs` |
| "Assigned" on a Suspect or Not Updated lead the CRM has assigned to that RM (everyone) | `assigned` and `salesAppStageCanBeAssignedGs_` in `SalesAppHistory.gs`; the pill in `ClientTodo.html` |
| "One RM" / "Shared with ..." on a lead nobody is assigned to in the CRM (managers only; another team is never named) | `holders` in `SalesAppHistory.gs`; `saUnassigned_` in `History.gs`; `sharedPill` in `ClientTodo.html` |
| What an RM may see of others' work | `saForViewer_` in `Views.gs`; the RM's own advice: `salesAppOwnHistoryGs_` in `SalesAppQueue.gs` |
| Whose history on a client is shown to whom (closed: everybody with the client; open: the RM and the managers above) | `SalesAppHistory.gs` (repo root) and `History.gs`; the box on the card: `ClientHistory.html` |
| The "possible channel partner" sign | `salesAppCpSignsGs_` in `SalesAppQueue.gs` |
| "Remind team", the only way a manager puts leads in front of their RMs (owner, 2027-01-02): red and on top for 3 hours, then an email to the manager with the progress per person. Who may send, what counts as done, how long | `TeamReminders.gs` (the rules), `SA_TEAM_REMINDER_HOURS_` in `Config.gs` / `ClientRemind.html` (buttons, choosing RMs in the Team tab, form, message, progress) / `Styles.html` (`.card.asked`) / `salesAppReminderMailGs_` in `SalesAppQueue.gs` (backend: the email) |
| "Remind me" on a lead (1 hour, the only choice; it reminds who pressed it, so a manager's is separate from the RM's) | `SA_REMINDER_MINUTES_` in `Config.gs`, `saMyReminder_` in `FollowupLog.gs` / `ClientAlerts.html` (words, the alert on top) |
| What "To do" counts (Team table and the RM's tab) | `saIsTodo_` in `Views.gs` **and** `isTodo` in `ClientTodo.html` (a test compares them). "Overdue" is `urgent` everywhere |
| A reminder that comes due while the RM's app is not open: the alert to their direct manager | `MissedReminders.gs` / `renderMissed` in `ClientAlerts.html` |
| What is saved (`App_Log`) and how it is read back | `FollowupLog.gs` |
| "Share screenshot with dev" | `Share.gs` (the email, limits) / `ClientShare.html` (the picture and form) |
| What each screen receives | `Views.gs` |
| What the page may call | `Api.gs` - the only file with public functions; all others end in `_` |
| Colours, layout | `Styles.html` |
| Copying, times, server calls | `ClientCore.html` |
| The filters above a list and above the Team table (its numbers then count only the matching leads: `teamRows` in `ClientTeam.html`): they offer only what fits together, and a clash is not applied but explained (the bar at the top that says what is chosen and opens them, on every screen: the end of the same file) | `ClientFilters.html` |
| The Activities tab and the managers' summary: the periods (a week is Monday to Sunday), who gets which plans, the counts / the screens | `Activities.gs` / `ClientActivities.html` |
| "Activity done" (the RM, or a manager above them): what it does / what the card says / when a comment cancels a visit | `saPlanClosed_` in `Activities.gs` / `planNeed` in `ClientActivities.html` / `salesAppVisitOffGs_` in `SalesAppActivities.gs` |
| What counts as a planned visit, and what is read as "Proposed, not in CRM" from a comment or a call summary | `SalesAppActivities.gs` in the backend project |
| The pop-up alerts: who is told what / how many at once, the words, what they open | `Popups.gs` / `ClientPopups.html` |
| The to-do screen / the team table (on a phone: a block per person, only by `Styles.html`) | `ClientTodo.html` / `ClientTeam.html` |
| What opens when a number in the team table is clicked | `ClientNumbers.html`; the counts: `saTeamView_` in `Views.gs` (the two must count alike) |
| **One region at a time** (owner, 2027-01-02): an admin starts on Home (the Team tab until then; the code still says team) and chooses a region; only then that team and its leads are read and sent. Only admins choose: an RM opens their own list, a manager the whole own team, also when it is in two regions | `saRegions_` and `saRegionPeople_` in `Access.gs`, `salesAppLoad` in `Api.gs` / `drawRegion` (the drop-down in the header), `renderRegions` (the buttons before the first choice) and `regionGroups` (for admins by who can sign in) and `setRegion` in `ClientMain.html` |
| What a reload of the page comes back to: the tab, region, filters, search and place on the page, only right after leaving (`RELOAD_SECONDS`); with no region chosen it is always Home; an app opened again later starts on Home | `savePlace`, `savedPlace` and `start` in `ClientMain.html`; a new thing to remember: `PLACE_KEYS` |
| The "View as" list (managers only; a press opens their own screen and their RMs), its filters and the rank colours | `ClientViewAs.html` (the rank itself: `saReadPeople_` in `Access.gs`) |
| Managers inside managers in "View as" and on Home (owner, 2027-01-02): also across regions, so Harbour is under Sanjyota Bhosale, and Bangalore, Hyderabad, Dubai and Loan under Mukesh Mishra. On Home a manager from another region is only a title, without their own leads. Somebody who is a CH can have a CH too, from their own row | `drawViewAs` in `ClientViewAs.html`; `saHeadsElsewhere_`, `saReadPeople_` in `Access.gs`; `title` in `saTeamView_` |
| What a role is called on screen: A1 or TL = Area Manager (badge AM), TM = Territory Manager (owner, 2027-01-02); the data and the code keep TL / TM | `ROLE_NAMES` in `ClientTeam.html`, `RANKS` and `RANK_BADGE` in `ClientViewAs.html` |
| Loading, refresh; which list is shown at once because it was loaded in the last 5 minutes (`heldList`) | `ClientMain.html` |
| What is loaded when: the lists (`salesAppLoad`) / the text of one client's history, only when it is opened (`salesAppHistory`) | `Api.gs`, `saHistoryLine_` in `History.gs` |
| How many cards are drawn at once (25, more on scrolling) | `CARDS_AT_ONCE` in `ClientTodo.html` |
| The copy of the list that is kept between loads, until a newer list is built, one piece per RM so that a load takes only what it needs (never people, access or `App_Log`) | `KeptList.gs` |
| Why a load is slow | the app project's Executions page: each `salesAppLoad` writes "load: open .., people .., queue .., log .., work .. ms"; "queue (kept)" = the list was not read from the tab (`saStopwatch_`) |

## Test

Serve the repo and open `tests/sales-app-harness.html` (real server files and screens, made-up people). `?demo=rm`, `?demo=tl` or
`?demo=admin` shows just the app. CI runs it in the `frontend-harness` job. The backend half: `Tests_SalesAppQueue.gs`, `Tests_SalesAppKpi.gs`.

## Go live (private test)

1. **Backend project** (the live one bound to the Sheet): paste `SalesAppQueue.gs`, `SalesAppKpi.gs`, their two `Tests_` files and
   `Tests_RunAll.gs`. Run `showSalesAppQueueNow` (writes nothing), then `buildSalesAppQueueNow`. After that
   `emailJobWatchdog` (`EmailInfra.gs`) rebuilds the list every 30 minutes, 08:00-21:59 IST. There is no trigger of its own (20 of 20 are used).
2. **New standalone project** (script.google.com), owned by a homesfy.in account that can edit the Sheet: add every file of this folder
   (`.gs` as scripts, `.html` as HTML files with the same names) and `appsscript.json` (Project Settings > show the manifest).
3. Its **script properties**: `SALES_APP_ADMINS` = the tester's email. Leave `SALES_APP_OPEN_TO` empty: only admins get in.
   Optional: `SALES_APP_DEV_EMAIL` = who gets the shared screenshots (default: the first admin).
4. **Deploy > New deployment > Web app**, execute as *Me*, access *Anyone within homesfy.in*, and approve the permissions.
5. Test with "View as". Then a pilot: `SALES_APP_OPEN_TO` = a comma-separated list of emails (let in whatever their team). Then `everyone` = everybody in
   the open teams.

## Open one more region (owner, 2027-01-02: "you first, then by region")

1. As an admin, look at the region in the app first: choose it on Home, and "View as" its head. Every lead is already listed.
2. App project > Project Settings > Script properties: add or edit `SALES_APP_TEAMS`, comma-separated, e.g. `Navi Mumbai, Western`. Write a team as in the
   `team` column of `RM_Hierarchy`; it opens for its people and for the managers above them, who then see **everyone** below them, also in a region that is
   still closed. A manager's name instead opens only that manager and the people below. `all` = every team.
3. Press Refresh in the app. Home tells admins who can sign in, and warns about a name that matches nothing. No new deployment.
To close a region, take its name out again.

RMs must **not** be given access to the Google Sheet: anyone with the Sheet can read every lead.

## Known limits

- Lead data is as fresh as the leads import (hourly) plus the next build of `App_Queue`. The app never writes to the CRM. "Action done" and
  "Activity done" are checked only once both have run after the press: usually within about an hour and a half.
- The channel-partner sign finds only leads that are in the leads import (the last 7 days and the open pipeline), and only written comments
  and closing reasons. It is a hint for the TL to check, never a fact.
- A presales note counts as someone else's history: the TL sees it, the RM does not.
- "Client history" knows only leads in the leads import: closed leads of the last 7 days and the open pipeline. An older closed lead is not shown.
  Somebody who worked on a lead but has no row in the import is left out, because nobody can tell whether it is closed for them.
- Alerts, reminders and team reminders show only while the page is open; nothing is emailed or sent to WhatsApp.
- `App_Log` and `App_KPI_Daily` have no clean-up yet (roughly one KPI row per RM per day).
