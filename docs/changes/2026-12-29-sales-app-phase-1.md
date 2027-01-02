# 2026-12-29 - RM / TL to-do app, Phase 1

**Request (owner):** a dashboard for RMs and TLs with to-do lists, overdue flashes, follow-up comments, reminders and private logins;
double-click a card to copy its lead ID; compartmentalised code. Phases 2 (TL reminders, disputes) and 3 (trends, pivots, learning) are not built.

**Added:** `sales-app/` (a separate Apps Script project), `SalesAppQueue.gs`, `SalesAppKpi.gs`, their tests, `tests/sales-app-harness.html`
and a CI step. **Unchanged:** every existing email, rule, tab and dashboard file.

**Defaults the owner accepted:** the CRM stays the official record (the app never writes to it); a TL sees only their own team; open leads of
every source; private test first (admins only).

**Why a separate project:** `google.script.run` can call every public function of a web app's own project, and the backend's public
functions send emails and change tabs.

**Same day, before the first list was built (owner request):** only Yash Sharma (TL) and the RMs of that team, in the list, the KPIs and the
sign-in (`SALES_APP_TLS_` / `SA_TLS_`); and "Share screenshot with dev" - the page takes its own picture, the person adds a comment, and it
is emailed to the developer (new permission: send email as the app's owner; at most 10 a day each, 40 in all).

**After the first private test (owner decision):** 42 of the 52 flashing leads already had a CRM follow-up still to come. Such a lead no longer
flashes until that time passes; with no contact for 7 days its card says "Follow-up is on <date>. No contact in the last 7 days." The emails
are unchanged.

**Also asked for by the owner:** the TL can stop the flashing of one RM or one lead (it stays off until a manager turns it on; the leads stay
listed and still count as overdue; the RM sees who stopped it), a "Team leads" tab with every lead of the team, and filters (RM, stage, issue,
CRM follow-up missed / to come, client contact: not connected = called but no call connected, project, source).

**Then, also the owner:** "why log in the follow up here when they can in crm". Typing follow-ups in the app was removed. Instead:
- **Done in CRM** - the alert goes quiet, is checked against CRM data imported at least 5 minutes after the press, and comes back saying what is
  missing if the same issue is still there (`refreshed_at` of the import; `issue_since` tells "never fixed" from "fixed, then back").
- **Disagree** - the RM gives a reason and the TL accepts (the alert is hidden while that issue lasts) or not (it comes back with the TL's
  reason). This was planned for Phase 2. The emails are unchanged by either.
- **Own history only** - an RM gets the next step built from their own comments and calls; everybody's history goes to the managers above.
- **Possible channel partner** - shown to managers only, with where it was noted, to be checked ("It is a CP" / "Not a CP").

**Team changed the same day (owner):** from Yash Sharma's to Rajkumar Ombase's (RH, Central), so also the TL and TM below and their RMs. Each manager
sees only the people below them.

**Automatic refresh (owner, same day: "Add hourly refresh"):** the list is rebuilt as the last step of `emailJobWatchdog`, every 30 minutes from 08:00
to 21:59 IST. No email changes. `setupSalesAppQueueTrigger` / `removeSalesAppQueueTrigger` are gone: never used, and no trigger is free.

**Team tab by manager (owner, same day: "make the hierarchy more obvious"):** one block per manager, with the team's totals in the title and the people
stepped in below, each under the nearest manager above them in the app. Blocks fold; sorting works inside each team; roles are written out.

**Filters that fit together (owner, same day):** each filter offers only values that still have leads with the other filters, the tab and the search; the rest are
greyed out. A clash (also by pressing a tab) is not applied: a message says what it clashes with.

**Nine faults found while writing the test plan, fixed (owner's choices, same day):**
- An alert is answered only by its RM (or an admin in their "view as"): now checked on the server too (`saRequireSelf_`).
- Text typed in a card's form survives a refresh, a filter and another card's button (`App.formText`); if the lead leaves the list, the person is told.
- "Remind me" reminds who pressed it. A manager's reminder is separate (`App_Log` kind `reminder`, `ref` = the manager), does not touch the RM's and is not shown to them.
- A pop-up opens exactly the leads it counts (filter `leads`), also for due and missed reminders.
- An important mark ends when the lead leaves the RM's open list (`saEndLeftMarks_`, one `important_off` row with ref `left`).
- "To do" in the Team table counts what the RM's "To do" tab shows: alerts, due reminders, quiet planned leads and important ones. The numbers rise once because of this.
- "Overdue" means the same in the table, the filter and the red bar, also when flashing is stopped (the bar then does not flash, and there is no pop-up). A due reminder is no longer counted as overdue.

**One save at a time (F10, same day):** everything a button saves goes through `saSave_` (Util.gs), a script lock around "look at the log, then write". It waits up to `SA_SAVE_WAIT_SECONDS_`; after that nothing is saved and the person is told. Loading and "Share screenshot with dev" do not wait.

**Filters in the Team tab (owner, same day):** the same filters as above a lead list. The table's numbers and totals then count only the matching leads, a number opens exactly
those, and a name opens that person's list with the same filters. The Team tab now loads everybody's leads in the background for this. "Marked done today" with a filter counts open leads only.

**Mark as important (owner, same day):** a manager marks one lead of an RM below them, with an optional reason. It goes on top of the RM's list (above overdue ones), is always
in "To do", and the RM gets a pop-up. It stays until a manager above the RM removes the mark, or the lead leaves the RM's open list; the RM cannot remove it. The manager sees on the card
whether the RM updated the CRM since. New filter "Important". Saved in `App_Log` as `important` / `important_off`, one row per RM.
**Many at once (owner, same day):** above a filtered list, or in the Team tab by choosing RMs (or a whole team) with the boxes before the names; with filters on, only their matching leads. Colours: a
manager's mark is golden, the app's own alert red, both together go from gold to red.

**Team table on a phone (owner, same day):** the table needed about 1,000 pixels, a phone has about 350. On a phone or tablet each person is now a block:
Overdue, To do and Open leads as large buttons, the other four numbers only when above zero, "Sort by" instead of the headings. The computer view is unchanged.

**Pop-up alerts (owner, same day):** in the corner, while the app is open. RM: reminder due, message from a manager, still not done, disagreement not accepted, overdue.
Manager, for the team: disagreement to decide, missed reminder, still not done, overdue. Never more than two on the screen; when more than two leads need one,
they become a pop-up with the number, which opens the matching filter (new filter "Overdue"). A closed one stays closed, only something new opens another.
`Popups.gs`, `ClientPopups.html`.

**Remind team (owner, same day):** a manager filters Team leads and sends one message with a deadline about the leads shown. Each RM sees it on top of
their list with only their own leads; the manager sees progress per person. In the app only: no email. A lead is done when the RM updates it in the CRM after the
reminder, or when it leaves the RM's open list. At most 3 running per manager; each stays 2 days after its deadline. **Remind me** on a lead is now always in 1 hour, and when due a flashing
alert on top names the lead.

**Disagreements and missed reminders (owner, same day):** the manager must write a comment to accept or to refuse a disagreement. What the alert was based on is saved with
the disagreement, so an accepted one can be checked for why the alert was wrong; rule changes are made only after the owner approves. A "Remind me" that comes due while the
RM's app is not open is shown to the RM's direct manager 5 minutes later, inside the app, until the RM opens it.

**"View as" for managers (owner, same day):** a manager can open the screen of anyone below them exactly as that person sees it, never of someone in another manager's
team (Kumar Babu not Sanket Patil's people, and the other way round). Look only: nothing can be saved from there. Admins keep "view as" for everyone.

**One person, two spellings (owner, same day):** Ajay Boharde (HR) and Ajay Borhade (leads sheet) are shown as one person in the app, with the leads of both. The
alias row stays in `RM_Hierarchy`: the emails need it.

**Every number in the Team table is a link (owner, same day):** it opens the leads it counts in a new tab, for whoever sees the table (`ClientNumbers.html`). The link
only names the number; the new tab asks the server again, so a link passed to someone else shows their own team or nothing. "Marked done today" counts a lead once.

**Whose history on a client (owner, same day):** a client can have several leads, and one lead several RMs. Closed leads are history for everybody who has the client.
An open lead's history is only for its RM and the managers above that RM: a TL sees it under each of their RMs' names, never another team's. The manager's next step,
call totals, last activity and possible-CP sign follow the same rule. The CRM counts calls per lead, not per RM (same number on all
1,515 leads with several RMs, checked live), so the advice leaves the count out whenever an RM the reader may not see has the lead open, even without a note. Backend: `SalesAppHistory.gs`; app: `History.gs`, `ClientHistory.html`. Tests: `Tests_SalesAppQueue.gs`,
`tests/sales-app-harness.html`.

**A lead is listed for the RM the CRM has it assigned to (owner, same day):** the import has a row for every RM who claimed a lead, and an older lead only the row of its
newest claim (lead 2287811 was under the wrong RM). New import column `crm_assigned_rm`; `salesAppCurrentRmRowsGs_` picks the row, or copies the newest open one to that
RM. Nobody assigned, an RM who left, or closed by the assigned RM: as before. The history still counts the other open claims, so nobody reads more than before. The Sheet's
rows, the emails and the dashboard do not change. Measured on the day's import for the 17 people: 692 cards before, 677 after; 155 go, 140 come. No open lead is lost.
Known limit: a copied row keeps the claim's date as its "assigned" date.

**"Assigned" and "One RM" / "Shared with ..." (owner, 2026-12-30):** "Assigned" is on the card, for everybody, when the CRM has the lead assigned to that RM. When nobody
is assigned (147 of 608 leads that day, all before Opportunity) the managers, and only they, read "One RM" or "Shared with <their own RMs>, another team", and can
filter on it. An RM of another team is never named, and nothing about sharing is sent to an RM. `App_Queue` got two columns, `assigned` and `holders`
(`SalesAppHistory.gs`); the app adds the names per viewer (`saUnassigned_`, `History.gs`). A list without the columns shows no labels.
Corrected the same day (owner, lead 2304078, an Opportunity with the label): "Assigned" is only for Suspect and Not Updated leads (`salesAppStageCanBeAssignedGs_`).
From Opportunity on there is no label, and in the managers' filter the lead is under "Other leads". Whose list a lead is on did not change.

**Loading in parts (owner, 2026-12-30: "so that everything doesn't load at once"):** a load took 2.4 to 8.7 seconds on Google's side and a manager waited for two in a
row; client histories were 36% of the text in `App_Queue` and went out with every load although they are folded. Now: (1) the list carries only the folded line of a
history, and its text is fetched when somebody opens it, under the same access rules (`salesAppHistory`); (2) a manager without own leads gets the Team tab and its leads in
one load; (3) one person's list, "My to-do" and "Team leads" open at once from what was loaded in the last 5 minutes, and anything saved in the app throws those copies away;
(4) 25 cards are drawn at once, the rest on scrolling, while every count and button works on the whole list; (5) each tab is read with one call to Google, not three. The
time of each part is written to the Executions page. No backend file and no column changed.

**The lead list is kept between loads (owner, 2026-12-30: "Keep list ready"):** measured on Version 25, a load is about 3.3 seconds, nearly all of it reading the Sheet
(the list 0.7 to 1.2). The app now keeps the list, zipped, in the script cache (`KeptList.gs`). Every load reads one cell, the build time of the list in the tab, and uses
the copy only if it is of that build, so new leads never wait. Sign-in, access and `App_Log` are still read on every load. Without a usable copy the tab is read as before.
Not solved by this: now and then Google needs about 9 seconds just to open the Sheet.

**Activities (owner, 2026-12-31):** a tab for everyone and, for managers, one summary pop-up of what is planned: missed, today, tomorrow, this weekend, this week (Monday to
Sunday) and next week. Three kinds, never added together: visits (visit, revisit, video call or HPOP the CRM has as "Arranged"), CRM follow-ups, and "Proposed, not in CRM":
a day named only in a comment or in the AI summary of the newest call, with nothing in the CRM for it, shown with the words it was read from and "Please check". Every number
opens exactly that list. An RM sees their own; a manager the people below them; what another team's RM planned on an open lead is shown to nobody else. A missed visit
means that its day passed and the CRM still says "Arranged"; it may have happened. New backend file `SalesAppActivities.gs`, two new columns at the end of `App_Queue`. Not
possible with today's import: more than the newest visit entry per lead.

**Activities, only real activities (owner, 2026-12-31):** follow-ups and plain calls are gone from the tab and the pop-up. The choices are Visit, Revisit, Video call and
HPOP (as the CRM names them; "All in CRM" is the four together), "Proposed, in comment" and "Proposed, in call", and two more periods: Missed last week (Monday to Sunday)
and Missed last month (the calendar month before). The pop-up counts In CRM, In comment and In call.

**Dates on every period (owner, 2026-12-31):** each button and pop-up row shows the dates it counts, sent by the server (`planDays`). "Missed last month" is now the last 30
days, not the calendar month before, so that it always contains "Missed last week"; "Missed last 15 days" is new.

**A plan without an exact day (owner, 2026-12-31):** "can come next week" was listed under Today, because today is inside that week. Today, Tomorrow and This weekend now need the
whole planned range to be on those days; This week and Next week still take any day in common, so such a plan is always in one of them.
They stay in sight as "No day fixed": a group under Today's list (first ten, for RMs and managers), a line in the managers' pop-up, a button of its own, and a hint on the card.
On a card each plan and the next step is a block with a line above it, and each statement in it has its own row (owner: "very hard to differentiate where one statement ends").

**Header and filter bar stay at the top (owner, 2026-12-31):** on every screen the header, the tabs and a slim bar with the chosen filters stay while the leads scroll. The filters
start open in the page; once they are scrolled away, or after "Done", the bar opens them on top of the leads when the mouse is over it, or with a tap or Enter. On a phone they start
folded and the dark header scrolls away. The Activities periods are in two rows, Coming up and Missed. "Share screenshot with dev" shows the bar where it was.

**Pre Sales joins (owner, 2026-12-31):** the app also takes everyone under Snehil Chhimwal in RM_Hierarchy (Rajesh Muni's and Manisha rathod's people, Aarya Sadanam
included: team Pre Sales here, still Commercial in HR Live). Both new joiners are under Manisha rathod: Tanvi Agarwadkar already was; Gaurav Lavate is a user-confirmed pin, as HR Live has them directly under Snehil Chhimwal.
`applyRmHierarchyReassignmentsNow` writes it to the tab and fills a pinned person's missing email from HR Live, without which nobody can sign in. Two aliases are shown as one person.

**"View as" is a list with filters (owner, 2026-12-31):** search, Team, Rank and Reports to, grouped by team, managers first with one colour and letters per rank (CH, RH, TM, TL).
The rank is the highest place in which somebody's RM_Hierarchy row names the person. Who may view whom did not change (`Access.gs`). New file `ClientViewAs.html`.

**Status:** private test, first deployed 2026-12-29. Steps in `sales-app/README.md`.

**Admin and own screen apart (owner, 2026-12-31):** an admin who is also in RM_Hierarchy (Snehil Chhimwal, RH of Pre Sales) has two entries on top of "View as": "Admin (everyone)", which opens
first and is headed Admin, and "My own screen", headed with their role and team, with only their own team's leads. The server decides both (`ownKey`, `ownView` in `Access.gs`).
A due reminder shown on the own screen counts as seen. Everybody else is unchanged: an RM sees their own open leads, a TL their team.

**Client name on every lead (owner, 2026-12-31):** the import already had it (column `client`), so the SQL is unchanged. `SalesAppQueue.gs` writes it as the last App_Queue column,
`client_name`; the app shows it next to the lead ID on the card, in search, reminders and pop-ups. Sent only with leads the person may see. A list built before this has no names.

**One tool instead of three (owner, 2027-01-02):** "Mark as important" (golden) and "Flash for 3 hours" are gone; "Remind team" does it all, for one lead (on the card), a list, or the
people chosen in the Team tab. The leads are red and on top of the RM's list for 3 hours, with the message and a pop-up; then the manager gets an email with the progress per person.
A lead counts as done when the RM writes on it in the CRM or calls, or when it is no longer open with them. A lead has one running reminder at a time. No choice of deadline any more.

**Every team in the app, opened region by region (owner, 2027-01-02: "all", "you first, then by region"):** `App_Queue` now has the open leads of every team (before: Rajkumar Ombase's and
Pre Sales). Admins see them all; nobody new can sign in until their region is in the script property `SALES_APP_TEAMS`. The two first teams stayed open in the code until later that day; now the property alone decides (`Central, Harbour, Pre Sales`). A Region filter, and for admins a line
in the Team tab: who can sign in, and a warning for a misspelled name. The kept list is now one piece per RM, so an RM's or manager's load reads only their own people's leads. With 6,000
made-up leads the page gets 32 KB for an RM, 1.6 MB for a head with 1,500 leads and 6.6 MB for an admin with everything.

**Home, one region at a time (owner, 2027-01-02):** the Team tab is called Home and is always a manager's first screen. Who has people in more than one region (an admin, a head
over several) chooses one there; until then no team is read or sent, and Team leads and Activities ask for it too. The reminders and pop-ups are then about that region. The Region
filter of the same day is gone. Known limit: the folded history line and "Shared with" name only RMs of the chosen region; the opened history has everybody the person may see.
"View as" lists only managers; a press on one opens their own screen and the RMs right below them.

**Region in the header, and a reload comes back to the same place (owner, 2027-01-02):** the region is a drop-down in the header; before one is chosen, Home shows the regions as
buttons, for admins grouped by who can sign in. (A panel at the left was live for an hour; the owner found it took too much space.) The first region chosen always opens Home.
Reloading the page gives the same tab, region, filters and place on the page; the app opened again later starts on Home. Text typed in a form is not kept.
**Without a region it is always Home (owner, 2027-01-02):** a refresh on Home had opened Team leads. A browser tab once opened from a number keeps that number in its address; when the
saved place was too old, the number was opened again. Now the number counts only the first time, and Team leads and Activities never open before a region is chosen.
**Only admins choose a region (owner, 2027-01-02):** "for RM and manager's their Region is already defined". An RM opens their own list, a manager the whole own team on Home,
also when it is in two regions; an admin who views as somebody sees the same as that person.
**A half-written list is not used (2027-01-02):** Google writes `App_Queue` in parts. The app was opened while that ran, read half of it, and kept that for half an hour. Every row now
says how many there are (`build_rows`); until all are there the app shows the last whole list.
If the browser keeps nothing, or the place may not be seen any more, the app starts on Home.
