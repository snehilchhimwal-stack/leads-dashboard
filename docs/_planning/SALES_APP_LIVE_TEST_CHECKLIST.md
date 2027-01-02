# RM / TL sales app: live test on two phones

One RM and that RM's own TL. About 15 minutes each, then a break of 1 hour 15 minutes, then 10 minutes each.
Start between 10:00 and 16:00. Best: one Android phone and one iPhone. The two should be able to message each other.

The two messages below can be sent as they are.

---

## Message for the RM

Hi, please help us test the sales to-do app on your phone. You need about 15 minutes now and 10 minutes later. Your TL tests at the same time.
Use your normal work login. Reply with the number and OK or NOT OK. If something is wrong, press "Share screenshot with dev" in the app.

**Now**
1. Open the app and reload it once. You see your own name and only your own leads.
2. Press a lead ID. It says the ID is copied. Paste it into the CRM search.
3. Choose 3 leads that have a "Done in CRM" button. Send your TL the 3 IDs as A, B and C.
4. Wait until your TL says "A is marked", then press Refresh. Lead A is golden, on top of your list, with a pop-up from your TL.
5. Lead B: contact the client and log it in the CRM as you normally do. Then press "Done in CRM". It says it will be checked after the next CRM update.
6. Lead C: press "Disagree" and type "test". Press Refresh before you send. Your text is still there. Then press "Send to TL" and tell your TL.
7. When your TL has answered, press Refresh. The alert on C is back, with your TL's words.
8. Any other lead: press "Remind me", type "test", then "Remind me in 1 hour". Now close the app completely. Do not open it for 1 hour 15 minutes.

**After 1 hour 15 minutes, when your TL says "ready"**

9. Open the app. The reminder from step 8 shows. Press "Mark reminder done".
10. Look at lead B. If your CRM update solved it, its alert is gone. If the app says it is still not done, send us the lead ID and what you logged.

Lead C is a real lead, so please still do what its alert asks.

---

## Message for the TL

Hi, please help us test the sales to-do app on your phone. You need about 15 minutes now and 10 minutes later. One of your RMs tests at the same time and will send you three lead IDs: A, B and C.
Use your normal work login. Reply with the number and OK or NOT OK. If something is wrong, press "Share screenshot with dev" in the app.

**Now**
1. Open the app and reload it once. Under "Team" you see only your own RMs.
2. Press the "To do" number of your RM. A list opens with that many leads.
3. Go to "Team leads" and search lead A. Press "Remind" and your RM's name, type "test" and press "Send reminder". Tell your RM "A is marked".
4. When your RM has sent a disagreement, press Refresh. A pop-up says the RM disagrees with the alert on lead C.
5. Open lead C. Press "Do not accept", type "test, please follow up" and press "Do not accept" again. Tell your RM.
6. Search lead B. Press "Remind me", type "test", then "Remind me in 1 hour". Ask your RM: they must NOT see this reminder.
7. Leave the app open. You may lock your phone.

**After 1 hour 15 minutes**

8. Unlock your phone and press Refresh. You see your own reminder for lead B.
9. You also see that your RM has not opened the app for a reminder. Now tell your RM "ready".
10. When your RM has opened the app, press Refresh. That notice is gone.
11. Tidy up: on lead B press "Mark reminder done", under "Team leads" press "End reminder" if it still runs.

---

## For the owner

**Before the test**
- Choose an RM and the TL directly above them. With another manager, TL steps 4, 5 and 9 do not work as described.
- Tell both that leads A, B and C are real. The test never changes the CRM; only the RM's own normal work does.
- If one of your team reminders is still running, press "End reminder" first, and send no other during the test: its pop-up would come before the ones being tested.

**What each step proves**

| RM step | TL step | Proves | Test plan |
|---|---|---|---|
| 1 | 1, 2 | Sign-in and access for somebody other than the owner; numbers open the right leads | A1, A2, H1 |
| 2 | | Copying on a phone | J4 |
| 4 | 3, 11 | Team reminder and its pop-up | D6 |
| 5, 10 | | Done in CRM is checked against real CRM data | C1, C2 |
| 6, 7 | 4, 5 | Disagree and the TL's answer; typed text is kept | C5, C7, D3 |
| | 6, 8 | A TL's reminder is their own | E3, E8 |
| 8, 9 | 9, 10 | Missed reminder goes to the TL and clears | E1, E2 |

**If something goes wrong**
- An RM sees another RM's leads, or a TL sees another team: stop the test at once and close the app to the team (Project Settings > Script properties > `SALES_APP_OPEN_TO`: remove the value and save).
- Lead B is still "not done" although it was logged: note the time of the CRM entry and of the press. The CRM data comes hourly, so wait up to an hour and a half before calling it a fault.
- Anything else: finish the other steps and collect the answers.

**Results**

| Step | RM: OK / NOT OK | TL: OK / NOT OK | What was seen, lead ID, time |
|---|---|---|---|
| 1 | | | |
| 2 | | | |
| 3 | | | |
| 4 | | | |
| 5 | | | |
| 6 | | | |
| 7 | | | |
| 8 | | | |
| 9 | | | |
| 10 | | | |
| 11 | – | | |

Phones: RM ______  TL ______  Date and start time ______
