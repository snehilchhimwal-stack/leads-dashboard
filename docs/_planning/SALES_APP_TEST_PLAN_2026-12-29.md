# RM / TL sales app: testing and improvement plan

**Status:** draft for the owner's approval. **Date:** 29 Dec 2026. **Code it describes:** commit `8fd48da` (live).
**Update, same day:** the owner approved the fixes for F1 to F9 with the recommended answers (section 6.3). They are built and tested (400 checks, commit `96d7ea7`), and live since 29 Dec 2026. The text below describes the app before that.

## Summary

- The app has 11 feature areas (A to K below), 12 functions the page can call, 17 kinds of saved entries and 10 kinds of pop-up.
- 370 automatic checks cover the app and about 80 cover the list builder. All pass. They run on every push.
- While preparing this plan, 13 checks on made-up data confirmed **9 faults (F1 to F9) that no existing test catches**. A tenth (F10) was seen by reading only.
- No unused function was found. There are 6 groups of repeated code worth merging.
- Biggest gaps: nobody but the owner is confirmed to have signed in, most buttons have not been pressed on the live app, and speed with 16 people has not been measured.

---

## 1. Test plan overview

### 1.1 Purpose

The team decides whom to call from this app. A wrong list costs leads, a leak shows one team's clients to another, and an alert that is wrong too often gets ignored. Testing must show four things:

1. Each person sees exactly the leads they may see, and nothing else.
2. Every alert, number and reminder is true at the moment it is shown.
3. Every button does what it says, once, and says so when it cannot.
4. A change to one part does not quietly break another.

### 1.2 Scope

| In scope | Out of scope |
|---|---|
| The web app (`sales-app/`, 29 files) | The CRM itself |
| The list builder in the backend: `SalesAppQueue.gs`, `SalesAppHistory.gs`, `SalesAppKpi.gs` | The automatic emails and the leads dashboard (they have their own tests) |
| The tabs `App_Queue`, `App_Log`, `App_KPI_Daily` | The leads import query |
| Computer, Android phone, iPhone | Phases 2 and 3 (not built) |

### 1.3 Who uses it

| Role | Sees | Can change |
|---|---|---|
| RM | Own leads, own work on them, the client's closed history | Done in CRM, Disagree, Remind me |
| Manager (TL, TM, RH) | Own leads and everyone below | Also: decide, mark important, stop flashing, remind team, check channel partner |
| Manager using "View as" | What that person sees | Nothing |
| Admin | Everyone in the app's teams | Everything a manager can, also in "View as" |
| Anyone else | A message that the app is not open to them | Nothing |

### 1.4 Methods

| Method | Used for | Where |
|---|---|---|
| **Automatic, page and server together** | Rules, access, screens, phone widths | `tests/sales-app-harness.html`, on every push |
| **Automatic, list builder** | Which leads are listed and why | `Tests_SalesAppQueue.gs`, `Tests_SalesAppKpi.gs`, on every push |
| **Deliberate breaks** | Proving that a test can fail: break the code on purpose, the test must notice | Locally, for every new rule |
| **Other time zones and wide letters** | Times and layouts that only fail elsewhere | Locally, before every push |
| **Manual, live** | Real sign-ins, real phones, real data | Section 2, marked **M** |
| **Code reading and scans** | Repeats and slow parts | Section 3 |

Automatic tests cannot prove: Google sign-in, real email delivery, real phone keyboards, real speed, or whether an alert makes sense to an RM. Those are manual.

---

## 2. Functional testing

**How to read the tables.** Status: **A** = automatic test exists. **M** = must be done by a person on the live app. **G** = gap: a test has to be written.
Unless a row says otherwise, a case passes when the result is exactly the expected one, no error is shown, and `App_Log` gains exactly the rows named and no others.

### 2.1 Test data and prerequisites

| Need | Detail |
|---|---|
| Made-up people | Already in the harness: a TL with 4 RMs, a second TL with 1 RM, a head above both, one admin, one unknown person |
| Made-up leads | `lead(rm, id, {...})` and `URGENT` in the harness. No real client data in tests, ever |
| Live test leads | 3 real leads chosen by the owner, whose RM and TL know a test is running, because marks and reminders reach the RM at once |
| Accounts | One RM, one TL and one TM who each sign in on their own phone. Nobody shares a password; "View as" cannot replace this |
| Devices | One Android phone, one iPhone, one computer |
| Timing | The CRM import is hourly and the list is rebuilt about every 30 minutes, 08:00 to 21:59. "Done in CRM" needs both, so allow up to an hour and a half |
| Before starting | The live code matches git (hash check), all automatic tests are green, and the time of the newest build is written down |

### 2.2 Test cases by feature

#### A. Sign-in and access (everyone)

| ID | Input | Expected result | Status |
|---|---|---|---|
| A1 | An RM of the team opens the link | Only their own leads | A, **M** |
| A2 | A TL opens the link | Team tab, "Team leads" and "View as" with only people below them | A, **M** |
| A3 | A person of another team opens the link | "This app is not open to your team yet." | A, **M** |
| A4 | An unknown email, or no Homesfy account | Refused, no lead sent | A |
| A5 | An RM asks for a colleague's leads by changing the request | Refused | A |
| A6 | One TL asks for the other team | Refused | A |
| A7 | One person with two spellings | One person, all their leads | A |
| A8 | One email listed for two different people | Refused with an explanation, nobody guessed | A |
| A9 | No settings saved | Closed to everyone | A |
| A10 | The new admin (Leadership) opens the link | Whole team, "View as" lists everyone | **M** |

**Success:** 100% of access cases pass. One failure stops the release.

#### B. The lead list and its rules (RM, manager)

| ID | Input | Expected result | Status |
|---|---|---|---|
| B1 | Leads with each issue: Not Updated, No follow up, Behind on Today's Calls, Stuck 48h+, Follow-up date passed, No update for 24 h, Inactive-RM | Each listed with its issue. Behind, Stuck and Inactive-RM never flash | A |
| B2 | A follow-up planned for later | Listed, does not flash until that time | A |
| B3 | Planned, but no contact for 7 days | Calm notice with the date | A |
| B4 | Closed stage or closing reason | Not listed | A |
| B5 | The same lead twice under one RM | Shown once, newest copy | A |
| B6 | The leads tab is empty, half filled or very short | The last good list stays | A |
| B7 | The list is more than 3 hours old | Notice that the data is old | **G** |
| B8 | A new lead inside the 3-hour grace | Listed, no alert | A |
| B9 | Compare 20 real leads with the CRM | Stage, issue, follow-up date and RM all agree | **M** |

**Success:** B9 has at least 19 of 20 leads right, and any difference is explained by import time.

#### C. Alerts: Done in CRM and Disagree (RM)

| ID | Input | Expected result | Status |
|---|---|---|---|
| C1 | "Done in CRM" with a real CRM update | Quiet, then gone after the next data | A, **M** |
| C2 | "Done in CRM" without an update | Comes back as "Still not done" and says what is missing | A, **M** |
| C3 | Pressed twice quickly | Saved once | A |
| C4 | "Disagree" without a reason | Asks for one, nothing saved | A |
| C5 | "Disagree" with a reason | Quiet, waits for the TL | A, **M** |
| C6 | A TL sends "Done" or "Disagree" for the RM's lead, past the hidden button | Refused | **G, fails today: F1, F2** |
| C7 | Text typed in the box, then Refresh, a filter change, or a button on another card | The text is still there | **G, fails today: F3** |
| C8 | The lead leaves the list while the box is open | A clear message, no crash | **G** |

#### D. Decisions, marks and flashing (manager)

| ID | Input | Expected result | Status |
|---|---|---|---|
| D1 | Accept or refuse without a comment | Asks for one | A |
| D2 | Accept | Alert hidden while that issue lasts | A |
| D3 | Refuse | Alert returns with the TL's words | A |
| D4 | Two managers decide the same case | The second is told it is already decided | A |
| D5 | "It is a CP" / "Not a CP" | Saved; a new sign is asked about again | A |
| D6 | Mark one lead important, with and without a reason | Golden, on top, pop-up to the RM | A, **M** |
| D7 | Filter, choose several RMs, mark all | Exactly the matching leads; the form says whose | A |
| D8 | An RM tries to remove the mark | Refused | A |
| D9 | A marked lead closes, then comes back months later | The old mark is gone | **G, fails today: F6** |
| D10 | "Stop flashing" for a lead and for an RM | No flashing and no pop-up, the lead stays listed | A |
| D11 | Two managers mark the same lead at the same second | One mark | **G** |

#### E. Reminders (RM, manager)

| ID | Input | Expected result | Status |
|---|---|---|---|
| E1 | RM presses "Remind me" | Flashes in 1 hour, with the note | A, **M** |
| E2 | The RM's app is closed when it is due | The direct manager is told until the RM opens the app | A, **M** |
| E3 | A manager presses "Remind me" on an RM's lead | The manager is reminded and the RM's own reminder stays | **G, fails today: F4** |
| E4 | "Remind team" with a message and deadline | Each RM sees only their own leads; progress per person | A, **M** |
| E5 | A deadline in the past, or more than 30 days ahead | Refused with the reason | A |
| E6 | A fourth team reminder at once | Refused: 3 at most | A |
| E7 | "End reminder" by somebody who did not send it | No button; refused by the server | A |
| E8 | Wait the full hour with the page open on a phone, screen locked, then unlock | The reminder shows within 15 seconds | **M** |

#### F. Pop-ups (everyone)

| ID | Input | Expected result | Status |
|---|---|---|---|
| F-1 | One or two new alerts | One pop-up for each lead | A |
| F-2 | Three or more | One pop-up with the number | A |
| F-3 | Press "Open N leads" | Exactly N leads open | A for overdue; **G, fails today for reminders: F5** |
| F-4 | Closed, then the page reloads | Stays closed until something new happens | A |
| F-5 | All 10 kinds, one after the other, on the live app | Right words, right lead | **M** (only the two "overdue" kinds were seen live) |

#### G. Filters, search and tabs (everyone)

| ID | Input | Expected result | Status |
|---|---|---|---|
| G1 | Each of the 11 filters by itself | The count beside the choice equals the leads shown | A |
| G2 | Two that fit together | Both applied | A |
| G3 | Two that clash | A message, nothing changes | A |
| G4 | Search with letters, part of an ID, nothing found | Right leads, or a clear "nothing found" | A |
| G5 | The 5-minute reload while a filter list is open on a phone | The list stays open | **G** |

#### H. Team tab, numbers and "View as" (manager)

| ID | Input | Expected result | Status |
|---|---|---|---|
| H1 | Click every number | Exactly the leads it counts, in a new tab | A |
| H2 | Send that link to someone else | They see only their own team, or nothing | A |
| H3 | Fold, sort, search | Totals stay right | A |
| H4 | "To do" in the table against the RM's "To do" tab | The same number, or a label that explains the difference | **G, differs today: F7** |
| H5 | "Overdue" in the table, the filter, the red bar and the pop-up | One meaning | **G, differs today: F8, F9** |
| H6 | "View as" an RM | Exactly the RM's screen, no buttons that change anything (manager) | A |
| H7 | The table at 1366, 1024, 390 and 320 pixels | Nothing cut off | A |

#### I. Client history (everyone)

| ID | Input | Expected result | Status |
|---|---|---|---|
| I1 | One client open with two RMs of one TL | Each RM sees their own; the TL sees both by name | A |
| I2 | Also open with another team | That history is not even sent to the page | A |
| I3 | Closed leads of the client | Everyone who has the client sees them | A |
| I4 | A comment that contains code | Shown as plain text | A |
| I5 | 5 real shared clients compared with the CRM | Right notes under the right name | **M** |

#### J. Share screenshot, copying, loading (everyone)

| ID | Input | Expected result | Status |
|---|---|---|---|
| J1 | Send with a picture and comment | One email to the developer | A, **M** |
| J2 | No comment, no picture, too large, wrong type | Refused with the reason | A |
| J3 | An 11th picture in one day | Refused until tomorrow | A |
| J4 | Double-click a card, or press the ID | Lead ID copied, message shown | A |
| J5 | No internet, then press a button | A clear message; the button works again | **G** |
| J6 | A person switches quickly between two RMs | Never one RM's leads under the other's name | **G** (the code guards against it, no test does) |

#### K. Speed and capacity

| ID | Input | Expected result | Status |
|---|---|---|---|
| K1 | Open the app as an RM, a TL and the RH, 5 times each | Middle time under 5 seconds (proposed target, to be confirmed after the first measurement) | **M** |
| K2 | All 16 people open it within 5 minutes | Nobody gets an error | **M** |
| K3 | `App_Log` with 20,000 made-up rows | Loading is no more than 1 second slower than with 200 | **G** |

### 2.3 Faults found while preparing this plan

F1 to F9 were reproduced on made-up data on 29 Dec 2026, not on real leads. F10 was not.

| ID | What happens | Why it matters | Weight | Proposed fix |
|---|---|---|---|---|
| **F3** | Text typed in a card's box (Disagree, decision, note) is lost on Refresh, on a filter change and after another card's button | An RM loses a written reason and may not write it again | **High** | Keep the typed text and put it back when the page is drawn again |
| **F4** | A TL who presses "Remind me" on an RM's lead reads "You will be reminded in 1 hour", but the **RM** is reminded. It also overwrites the RM's own reminder | The TL misses the reminder; the RM loses theirs | **High** | Keep reminders per person. Needs the owner's choice, section 6.3 |
| **F1** | The server lets a manager send "Done in CRM" for an RM's lead. The page only hides the button | The record can say an RM did something they did not | Medium | Check on the server, not only on the page |
| **F2** | In the same way a manager can disagree for the RM and accept it themself | An alert can be hidden without the RM | Medium | Same check |
| **F5** | "3 of your reminders are due" opens 4 leads, because it opens all reminders, also those not yet due. The team's "3 reminders were missed" pop-up does the same | The number on the pop-up is not what opens | Medium | A "due now" filter, and a "missed" one |
| **F6** | An important mark comes back when a lead leaves the list and returns later | An old mark puts a lead on top for no reason | Medium | End the mark when the lead leaves, or after a set time |
| **F7** | An important lead without an alert counts in the RM's "To do" tab (1) but not in the TL's table (0). By the code, due reminders and quiet leads differ in the same way | TL and RM read different numbers | Medium | One rule for "to do", used in both |
| **F8** | One due reminder and nothing overdue shows "1 lead is overdue", while the Overdue filter says none | The red bar is wrong | Medium | Count reminders apart from overdue leads |
| **F9** | With flashing stopped, the table counts the lead as overdue (1), the filter says "No" and there is no pop-up | The word "overdue" has two meanings | Low | Rename or align, section 6.3 |
| **F10** | Seen by reading, not reproduced: nothing stops two people saving at the same second, so a double entry is possible | Rare; entries are only ever added, so nothing is lost | Low | A short lock around "check, then save" |

---

## 3. Code redundancy check

### 3.1 Checklist

| Check | How | Result on 29 Dec 2026 |
|---|---|---|
| Functions nobody calls | Scan of all names | None. The only name used once is `doGet`, which Google calls |
| Styles nobody uses | Scan of `Styles.html` against the page | None. 11 are built from a number (`in1`, `t0`, `d1`), so they look unused but are not |
| Data sent but never shown | Fields of a lead against the page | `region`, `planned`, `shared`, `issueSince`: used on the server, not needed on the page |
| The same block in two places | Scan for 25 equal words in a row | 6 groups, section 3.2 |
| The same rule in two places | Reading | 5 rules, section 3.3 |
| Slow or growing parts | Reading | 4, section 3.4 |

### 3.2 Repeated code

| ID | Where | What repeats |
|---|---|---|
| R1 | `Api.gs`, most of its 12 functions | The same three opening lines (open the Sheet, find the person, read the request) |
| R2 | `Important.gs`, `TeamReminders.gs` | Checking a list of leads and sorting it by RM |
| R3 | `ClientImportant.html`, `ClientRemind.html`, `ClientShare.html` | Building a pop-up form: title, error line, Send, Cancel |
| R4 | `ClientImportant.html`, `ClientRemind.html` | "Name (count), name (count)" |
| R5 | `Share.gs`, `FollowupLog.gs` | Checking that a text is present and not too long |
| R6 | `FollowupLog.gs` | Writing the header row, twice in one function |

### 3.3 Rules written in two places

| ID | Rule | Places | Guard today |
|---|---|---|---|
| T1 | Which teams use the app | `Config.gs`, `SalesAppQueue.gs` | A test compares them |
| T2 | What each Team number counts | `Views.gs`, `ClientNumbers.html` | A test opens every number |
| T3 | What "overdue" means | `Popups.gs`, `ClientFilters.html`, `ClientTodo.html`, `Views.gs` | **None: led to F8 and F9** |
| T4 | 7 quiet days | `Config.gs`, `ClientTodo.html` | **None** |
| T5 | 1 hour for "Remind me" | `Config.gs`, words in `ClientAlerts.html` | **None** |

T1 cannot be merged: the app and the backend are separate projects on purpose, for safety.

### 3.4 Slow or growing parts

| ID | What | Effect |
|---|---|---|
| S1 | Every load reads four whole tabs, and every button press does so twice: once to save, once to load again | Slower for everyone, more use of Google's limits |
| S2 | `App_Log` is only ever added to and read whole each time | Loading gets slower every month |
| S3 | A manager's load sends every lead with its full history, also when only the Team table is shown | Slow on a phone |
| S4 | The Team tab now loads twice on opening: the table, then all leads for the filters | A short wait before the filters appear |

### 3.5 How to repeat this check

1. **Every push, automatic:** all tests; the check for functions Google does not have; the documentation check.
2. **Every month or after a large change:** the scans above. They exist as a one-off script today; step 4 of the timeline turns them into `test/check-sales-app-redundancy.py`.
3. **Review session:** two people read one feature from button to saved row, using three questions: Is this rule written anywhere else? Is it checked on the server? What does the person see when it fails?

---

## 4. Optimization suggestions

Order: first what people notice, then what saves work later. "Risk" is the chance of breaking something that works.

| Order | Change | Solves | Speed | Easier to maintain | For the user | Risk |
|---|---|---|---|---|---|---|
| 1 | Keep typed text when the page is drawn again | F3 | None | Same | **High:** nothing typed is lost | Low |
| 2 | Reminders per person | F4 | None | Slightly more code | **High:** the right person is reminded | Medium: changes saved entries, old ones must still be read |
| 3 | Check on the server who may answer an alert | F1, F2 | None | Better: one rule | None visible | Low |
| 4 | One shared rule each for "to do" and "overdue" | F7, F8, F9, T3 | None | **High** | **High:** numbers agree | Medium: numbers on screen will change once, tell the team first |
| 5 | Pop-ups open only due or missed reminders | F5 | None | Same | Medium | Low |
| 6 | End old important marks | F6 | None | Same | Medium | Low |
| 7 | Send the page its settings (7 days, 1 hour) | T4, T5 | None | Medium | None | Low |
| 8 | One form builder and one lead-list checker | R2 to R6 | None | **High:** about 60 lines fewer (estimate) | None | Low |
| 9 | Merge the opening lines in `Api.gs` | R1 | None | Medium | None | Low, but it touches every button |
| 10 | Move finished `App_Log` rows older than 90 days to an archive tab | S2 | Keeps loading steady | Medium | Medium later | Medium: rows still in use must stay. **Moving rows needs the owner's separate OK** |
| 11 | Load history only when "Client history" is opened | S3 | **High** on phones, to be measured | Slightly more code | Faster, with a short wait on opening a history | Medium: access must be checked again on that request |
| 12 | A short lock when saving | F10 | A little slower when two save at once | Same | None | Low |

**Not recommended:** splitting the app into more files, or a framework. It is about 2,000 lines in 29 files, each with one job, and a build step would make "paste, save, deploy" harder.

**Rule:** 10 and 11 start only after K1 has measured the real speed. Without a number we cannot say whether they helped.

---

## 5. Documentation and reporting

### 5.1 Recording results

- **Automatic tests:** the result of each push on GitHub. Nothing to write by hand.
- **Manual tests:** one table per round, `docs/_planning/SALES_APP_TEST_RESULTS_<date>.md`.

| Test | Date, time (IST) | Who (role) | Device | Result | What was seen | Finding |
|---|---|---|---|---|---|---|
| D6 | | TL | Android | Pass / Fail / Blocked | | F.. |

- Use roles, not names, and never a client's name or phone number. A lead ID is enough.
- "Blocked" is a result. Do not write "Pass" for something that was not tried.

### 5.2 Reporting a finding

> **ID and title** · **Weight:** High / Medium / Low
> **Steps:** what was pressed, as which role, on which device
> **Expected / Seen** · **Lead ID and time**
> **Evidence:** picture, or the test that shows it
> **Cause and fix** (developer) · **Test that now catches it** · **Status**

| Weight | Meaning | Aim |
|---|---|---|
| **Stop** | A person sees leads they may not see, or data is lost | Close the app to the pilot at once (`SALES_APP_OPEN_TO` emptied), then fix |
| **High** | Wrong instruction, wrong person, lost text | Next deploy |
| **Medium** | Wrong number, confusing words | Within the round |
| **Low** | Looks, rare cases | Collected for later |

### 5.3 Timeline and updates (proposed dates)

| # | Date | Work | Update to the owner |
|---|---|---|---|
| 1 | Wed 30 Dec 2026 | Owner reviews this plan and answers section 6.3 | Approved plan |
| 2 | Thu 31 Dec | Fix F1 to F5, each with a test and a deliberate break; one deploy | What changed, what to look at |
| 3 | Sat 2 Jan 2027 | Fix F6 to F10 and write the other gap tests; one deploy | Same |
| 4 | Mon 4 Jan | Manual round 1: three sign-ins, two phones, D6, E1, E2, E4, F-5, speed (K1) | Results table |
| 5 | Wed 6 Jan | Clean-up 7 to 9, if approved | Before and after |
| 6 | Fri 8 Jan | Manual round 2: 20 real leads against the CRM, 5 shared clients | Results table |
| 7 | **Mon 11 Jan** | **Pilot review** | One page: passed, open, recommended |

Dates depend mostly on people being free to test and on the owner's save and deploy.
The RMs and TLs get one short message per deploy, only if something on their screen changes.

---

## 6. Review and approval

### 6.1 Review of this plan

1. **Owner:** is anything missing, and are the weights right?
2. **One TL and one RM:** do the cases match a real working day? 15 minutes is enough.
3. **Developer (Claude):** checks each statement against the code and updates the plan.
4. **Owner approves.** Only then does work start.

### 6.2 Who decides what

| Decision | Prepared by | Decided by |
|---|---|---|
| Fixing a fault without changing a rule (F1, F2, F3, F5, F8, F10) | Developer | Owner, once for the list |
| Changing a rule or a number people see (F4, F6, F7, F9) | Developer, with options | Owner, one by one |
| Clean-up without a visible effect (7 to 9) | Developer | Owner, once |
| Moving or deleting saved rows (10) | Developer explains exactly which | Owner, each time |
| Save, permissions, deploy, who may open the app | Developer loads the files | **Owner only** |
| Continue, widen or stop the pilot | Results of the rounds | Owner, 11 Jan |

A change is done when: its test failed before and passes after, all tests are green in two time zones and with wide letters, it was looked at on a computer and at phone width, the owner has deployed it, and it was seen on the live app.

**Going back:** Deploy > Manage deployments > pencil > choose the previous version. Saved entries stay.

### 6.3 Questions for the owner

| # | Question | Recommendation |
|---|---|---|
| Q1 | When a TL presses "Remind me" on an RM's lead, who should be reminded? | The TL. To reach the RM there are already "Mark as important" and "Remind team" |
| Q2 | When should an important mark end by itself? | When the lead leaves the RM's open list |
| Q3 | Should leads whose flashing was stopped count as "Overdue" in the Team table? | Yes, they are still late; the filter should then say so too |
| Q4 | Should the table's "To do" count the same as the RM's "To do" tab? | Yes |

---

## 7. User interface

### 7.1 Why each element exists

**Test for each row (manual, 5 seconds each):** show it to an RM or TL and ask "What happens if you press this?" It passes when 4 of 5 people answer correctly. If not, change the words, not the person.

| Element | Who | Why it is there | Remark |
|---|---|---|---|
| My to-do / Team / Team leads | Manager | Own work, people, all leads at once | An RM has one screen, so no tabs |
| Refresh | All | Get the newest list now | The page also reloads every 5 minutes; explain that the CRM data itself is hourly |
| Share screenshot with dev | All | Report a problem with a picture | |
| View as | Manager, admin | See what a person sees | |
| Back to my screen | Manager in "View as" | Leave that view | |
| To do / Reminders / All open leads | All | What needs action, what was put off, everything | |
| Search, Filters, Clear filters | All | Find a group of leads | Folded on a phone |
| Lead ID | All | Copy it for the CRM | Double-clicking the card does the same; written only in a hover text, so phone users do not learn of it |
| Done in CRM | RM | Close the alert; it is checked | |
| Disagree | RM | Say that the alert is wrong | |
| Accept / Do not accept | Manager | Decide, with a comment | |
| It is a CP / Not a CP | Manager | Settle a suspected channel partner | "CP" is not spelled out on the button |
| Mark as important / Remove important mark | Manager | Put a lead first for the RM | |
| Remind me / Mark reminder done | All | Come back to a lead in 1 hour | See F4 |
| Stop flashing / Turn flashing on | Manager | Silence an alert that needs no action | No end date: a stopped RM stays silent until somebody turns it on. Consider a note after 7 days |
| Remind team, Progress per person, End reminder | Manager | One message about many leads | |
| Tick boxes, Clear choice | Manager | Act on several RMs at once | |
| Numbers in the table | Manager | Open exactly those leads | |

| Alert or reminder | Who | Why | When it goes |
|---|---|---|---|
| Red bar "N leads are overdue" | All | Start here | When none is late. See F8 |
| Red card, flashing | RM, manager | This lead is late | CRM update, planned follow-up, or flashing stopped |
| Golden card | RM, manager | A manager wants it first | A manager removes the mark |
| Gold to red | RM, manager | Both | Either ends |
| "Still not done" | RM, manager | Marked done, CRM shows nothing | CRM update |
| "Checking with CRM" | RM, manager | The answer is being checked | The next data |
| Calm notice "no contact in 7 days" | RM, manager | Planned, but quiet | Contact |
| Reminder due | RM | The hour is over | Marked done or answered |
| "Has not opened the app" | Direct manager | A due reminder was not seen | The RM opens the app |
| Message from a manager | RM | Work on these first | All done, or 2 days after the deadline |
| Disagreements waiting | Manager | A decision is needed | Decided |
| "Data is more than 3 hours old" | All | Do not trust the list blindly | New data |
| Corner pop-ups, 2 at most | All | New since you last looked | Closed or solved |

### 7.2 Hidden or inactive elements

These are hidden **on purpose**. Each has to be tested both ways: absent when it should be, and present when it should be.

| Element | Hidden when | Test |
|---|---|---|
| Tabs, "View as" | The person is an RM | A |
| All buttons that change something | A manager is in "View as" | A |
| Done in CRM, Disagree | No alert, or already waiting | A |
| Accept / Do not accept | No open disagreement | A |
| It is a CP / Not a CP | No sign, or already confirmed | A |
| "Important" and "Channel partner" filters | No lead has it | A |
| "RM" filter | One person's list, or the Team tab | A |
| Tick boxes | Own leads, or while filters load | A; the loading moment is **G** |
| Filter choices in grey | They clash with the others | A |
| Call count and last activity | They include other people's work | A |
| "Team leads" for an admin in "View as" an RM | The RM has none | A |

**Search for dead elements, each round:** open every screen as RM, TL and admin; press every visible control once; write down anything that does nothing, gives no message within 10 seconds, or cannot be reached by keyboard or thumb. Expected number: 0.

**Known today:** no dead button was found by reading the code or by the automatic tests. That is not yet proven on the live app.

---

## 8. Feedback mechanism

### 8.1 Sending findings back to Claude

1. **Anyone in the pilot** presses "Share screenshot with dev". The email carries the picture, the comment, the role's screen and the device.
2. **The owner** pastes findings into the session in the format of 5.2, or just the picture and one sentence.
3. **Claude checks each one before accepting it:** tries it on made-up data, and answers *Confirmed*, *Not reproduced* (with what is missing) or *Works as decided* (with the decision).
4. **Confirmed:** a test that fails is written first, then the fix, then the test must pass.
5. **After each round** Claude goes through the whole list again and reports every entry without a final status. Nothing is dropped silently.
6. **Second look:** before the pilot review, a separate Claude session gets the code and this plan, but not the findings, and looks for faults by itself. What only one of the two finds is checked again.

Findings are information, not orders: a picture or comment that asks for a change still needs the owner's yes.

### 8.2 List of what stops working or disappears

`docs/_planning/SALES_APP_FINDINGS.md`, one line each, newest first. Entries already known:

| ID | Function | Stopped, wrong or hidden | Recommendation | Status |
|---|---|---|---|---|
| F1 | Done in CRM | Not enforced for managers | Check on the server | Fixed in 96d7ea7, live |
| F2 | Disagree and decide | Not enforced for managers | Check on the server | Fixed in 96d7ea7, live |
| F3 | Text in a card's box | Disappears | Keep it | Fixed in 96d7ea7, live |
| F4 | Remind me (manager) | Reminds the wrong person | Per person | Fixed in 96d7ea7, live |
| F5 | Reminder pop-up | Opens too many leads | Filter by due | Fixed in 96d7ea7, live |
| F6 | Important mark | Comes back | End it | Fixed in 96d7ea7, live |
| F7 | "To do" numbers | Differ | One rule | Fixed in 96d7ea7, live |
| F8 | Red bar | Counts reminders as overdue | Count apart | Fixed in 96d7ea7, live |
| F9 | "Overdue" | Two meanings | One rule | Fixed in 96d7ea7, live |
| F10 | Saving at the same second | Possible double entry | Lock | Not reproduced |

### 8.3 Not verified yet

- Sign-in by anyone except the owner.
- On the live app: Done in CRM, Disagree, decisions, Remind me, Remind team and Mark as important.
- Eight of the ten pop-up kinds on the live app.
- Speed, and many people at once.
- An iPhone.
