# 2026-12-21: new outcome "Family Member Enquired" (21 Dec 10:00 alert, user-approved)

The person on the lead's number says someone else in the family made the enquiry ("might be my daughter enquired ...
will ask who enquired"). Before this, the note matched nothing and got the generic advice.

- Rule (emails and dashboard twin): a family word (mother, father, wife, husband, son, daughter, brother, sister,
  family member, relative, ...) followed within two words by "enquired / inquired / made the enquiry / filled the form",
  or "ask ... who enquired".
- Checked before Junk / Duplicate Lead, so "I didn't enquire, my son did" is no longer closed as Not Enquired.
  A plain "haven't enquired" still reads as Junk / Duplicate Lead.
- Advice: ask for the family member's number or a good time to reach them, share the details with them and speak to
  them directly - don't close it as Not Enquired.

## 2026-12-21 (later): three phrases and the AI buying-intent line (20 Dec 17:00 alert, user-approved)

- "on hold", "hold for this month" -> Considering (a call put on hold is not a decision on hold).
- A "need / required" ask with a rate per square foot ("need within 10k persft near ...") -> Requirement Noted.
- Hinglish "nahi dekh raha ... koi property" / "koi property nahi dekh ..." -> Not Interested.
- "The AI heard buying intent on the last recorded call" is now shown only when the same call's AI summary rates the
  customer warm or hot, or there is no summary. On the 21 Dec sheet, 595 of 1,759 leads with the yes/no flag on had a
  summary saying cold / on hold / not interested. The dashboard does not read the summary column, so it still shows
  the line whenever the flag is Yes.

## 2026-12-22 (22 Dec 17:00 alert, user: "Apply all five")
- **[Invalid No] status wins:** when the RM picks Invalid No, the entry counts as Wrong Number unless the note itself gives a reason to stop. Before this, "[Invalid No] Call not connected" read as a missed call, which produced "a reason to stop" with no reason given.
- **DNP:** "call afterwards" ("told / saying to call afterwards").
- **Family Member Answered:** "spoke to third person", "third person picked", "someone else answered".
- **Not Interested:** "no plan for property now" / "no plans now". A new Considering rule placed after it catches "just exploring" / "not fixed yet for property".
- **Out of Station:** "coming (back) next month / week", "back next week".
- Tests: Tests_FollowupEngine.gs and the frontend harness. Headless 5399/0 (also with `--tz UTC`), live 5399/0, harness 496/0.

## 2026-12-23 (10:00 alert, user-approved): new outcome "Discussed on WhatsApp"
- **Why:** "Disscution on WhatsApp" matched nothing. They did talk, so WhatsApp Sent (customer not reached) and Details Shared were both wrong.
- **Matches:** discussion / discussed / chat / chatted / talked / spoke ... on (over, via) WhatsApp, "WhatsApp discussion", and common misspellings.
- **Does not match:** plans, requests and negatives ("will discuss", "wants to chat", "no discussion", "pending").
- **Order:** the rule is deliberately last, so a clearer result in the same note decides instead.
- **Email text:** "Call to confirm what was discussed on WhatsApp (budget, size, timeline), fix a site-visit date and log what was agreed." with "Last spoke <date> (discussed on WhatsApp)."
- Tests: headless 5421/0 (also with `--tz UTC`), live 5421/0, harness 514/0.

## 2026-12-23 (17:00 alert, user: "Build all three"): the AI call summary is used where the engine missed it
- **Why:** none of the 6 listed leads needed a keyword; the AI summary of the call already had the answer.
- **AI said not interested, engine saw only a requirement:** the AI verdict decides, when the AI's intent level is "not interested" and its verdict gives a reason to stop. The RM's own question ("may I know your requirement?") was read as the customer's requirement.
- **Unclear RM note, clear no on the same call:** when no keyword matches the note (30 minutes from the call's start), the AI verdict is added a minute after it. Intent "cold" is not enough. A note the engine understands still wins, and the transcript stays out.
- **Call ended at the greeting:** "failed / aborted opening", "no substantive conversation", "call ended after the introduction / within seconds" -> Disconnected (call dropped), so the advice is to call again. Never when the AI rated the customer warm or hot.
- The AI text is still never shown in an email.
- Checked on the 3,555 open leads with a call transcript (23 Dec): 130 suggestions change, generic ones fall from 314 to 230, and none becomes generic.
- Tests: headless 5513/0 (also with `--tz UTC`), harness 525/0.

## 24 Dec 2026, 17:00 alert (3 leads)

- **Not in <city>** ("Client is not in Bangalore") = Out of Station. Last rule, so any clearer result in the note wins.
- **Already spoke to someone:** "Said had a word for / with ..." = Already With Another RM/CP. The RM's own "I had a word with him" is unchanged.
- **"Doesn't want to entertain"** = Not Interested.
- **Wrong number:** three more Hindi spellings of "wrong".
- **Preferred calling time:** a greeting ("good morning sir") no longer counts as a preferred time of day. Emails only; the dashboard engine has no such line.
- Checked on the 2,476 open leads whose text could be affected (24 Dec): generic suggestions 178 to 171, none newly generic; "preferred time of day" lines 1,182 to 210.
- Known gap: "morning we spoke" (an earlier call, not a preference) still counts as a preferred time (e.g. lead 2300797).
- Tests: headless 5552/0 (also with `--tz UTC`), harness 536/0.

## 25 Dec 2026 alerts (added 26 Dec)

- **Other City (Out of Scope)**, new outcome: "Looking in Punjab". The RM checks with the TL, offers our cities, else closes. About 25 notes in 60 days.
- **Requirement noted:** a note that is only an area ("near hebbal").
- **RM hierarchy:** a Pre Sales intern added with a pin; HR Live files interns under a team of their own, which the nightly sync cannot place.

## 26 Dec 2026: an earlier call is not a preferred time (lead 2300797)

- "Morning we spoke", "morning mein baat hui thi", "enquiry this morning", "calls since morning", "yesterday night": the time of something that already happened no longer counts as a preferred calling time (`withoutPastTimesGs_`). Hindi and Telugu "good morning" count as greetings too.
- A time next to a request ("evening mein call back karne bola tha") still counts. Emails only.
- Checked on the 622 open leads that mention a time of day: 13 change (10 lose a false time, 3 now show the right one); nothing else in their suggestions changes.
- Tests: headless 5581/0 (also with `--tz UTC`), harness 548/0.

## 27 Dec 2026 alerts (added 28 Dec)

- **Already With Another RM/CP:** "Client said he is discussed with Rajdeep sir" (lead 2303511). The customer must be the one who spoke, and the name must be followed by sir / madam; the RM's own "spoke to Sharma sir" is unchanged.
- **Junk / Duplicate Lead:** "He is probably looking for job" (lead 2303178), "job seeker". "Looking for job change / location" is unchanged.
- Checked on all 17,229 rows of the live leads tab (28 Dec): 1 lead matches the first rule and 4 the second, all correct.
- Tests: headless 5594/0 (also with `--tz UTC` and at 00:00:20 IST), harness 558/0.

## 28 Dec 2026 10:00 alert

- **Own Property Sale First**, new outcome: "Csop , no funds as of now" (lead 2304181). Snehil: "csop is customer sale of property". The RM asks how far the sale is and fixes the next call around it.
- Checked after every call result and visit, before Requirement Noted: "csop, not interested" stays Not Interested. "No csop", "csop done" and a plain "wants to sell her property" (often a seller, not a buyer) do not count.
- 7 leads on the live tab mention CSOP (28 Dec), all in this sense.
- Tests: headless 5605/0 (also with `--tz UTC` and at 00:00:20 IST), harness 567/0.

## 28 Dec 2026 17:00 alert

- **Junk / Duplicate Lead:** "Inquiry by mistek" (spelling fix) and "someone misused my number" / "someone using her number" (lead 2303824).
- **Location Not Suitable**, new outcome: "location issue" (lead 2270828), "has location concern". The RM asks which areas suit the client and shares options there, else closes. After every call result, before Requirement Noted; "no location issue" and "share location" do not count. 7 leads on the live tab have such a note.
- Lead 2292446 (generic, not unmatched): no change, its advice fits the note.
- Open, for Snehil (lead 2301893): `rmPilotRowWithTranscriptsGs_` drops an unscored newest transcript under 300 characters together with the AI's "not interested". 50 of 5,119 open leads on 28 Dec.
- Tests: headless 5622/0 (also with `--tz UTC` and at 00:00:20 IST), harness 579/0.

### Lead 2301893: refusal on a short call (Snehil, 28 Dec: "Ask for one more call")

- When the newest call is unscored, under 300 characters, and the AI heard "not interested", `rmPilotRowWithTranscriptsGs_` now adds a "refused on a short call" entry (the transcript text itself still stays out).
- New outcome **Refused On Short Call**: "call once more to confirm, then close it if they still say no". It comes before the requirement shortlist and drops "Earlier: showed interest".
- No endless loop: if a no was already logged, or an earlier short call (30+ minutes apart) also has a turn that opens with a no, the advice is "Confirm it is final, then close it".
- The RM's own clear note on that call, or any later talk, still wins. "Cold" changes nothing.
- 28 Dec: 50 open leads (73 rows) have such a call; 3 have an earlier short no.
- Tests: headless 5640/0 (also with `--tz UTC` and at 00:00:20 IST), harness 580/0.

## 29 Dec 2026 10:00 alert

- **Budget Concern** now also covers a client asking for a lower price ("Expecting lesser price", lead 2304794), "pricing issue", "price is concern" and "pricing feel higher" / "on the higher side". "Pricing is not a concern" and "no price issue" do not count.
- Tests: headless 5654/0 (also with `--tz UTC` and at 00:00:20 IST), harness 594/0.

## 29 Dec 2026 17:00 alert

- **Callback (DNP):** "call them latter" (lead 2305065): spelling latter -> later, and "call him / her / them / back later".
- **Details Shared:** "projects details send" (lead 2304273), not when it is a request or a plan ("asked for / wants / will ... details send").
- **False budget concern (emails only):** "budget not disclosed" no longer adds "They also raised a budget concern"; a real concern in the same note still does.
- Lead 2302875: no change, the call ended before anything was agreed.
- Not checked against all live notes: the sheet no longer allows signed-out reading.
- Tests: headless 5754/0 (also with `--tz UTC` and at 00:00:20 IST), harness 598/0.

## 30 Dec 2026 10:00 alert

- **Callback (DNP):** "Aaked to connect by 10am" (lead 2305380): spelling aaked -> asked.
- **Transcript phrases:** "गलत phone लगाया" = Wrong Number (lead 2305239); "चुकीची इन्क्वायरी" (someone entered this number) = Junk / Duplicate Lead (2284646); "हम लोग लिए already" = Booked Elsewhere (2282803).
- **Same call stored twice** (same caller, same minute; 2282803): when one copy is clear, the copy that says nothing is left out (`rmPilotRowWithTranscriptsGs_`).
- Lead 2303606: known limit, no change. The RM's own question ("Two three BHK क्या देख रहे हो?") is read as the client's requirement; speakers are not labelled RM / client.
- Import-late email (29 Dec 20:16): `leads_transcripts` was 99 minutes old against the 90-minute limit; it had refreshed again by 30 Dec 09:44.
- Tests: headless 5783/0 (also with `--tz UTC` and at 00:00:20 IST), harness 604/0.

## 30 Dec 2026 13:00 alert

- Leads 2305380, 2305239, 2282803 and 2284646 from the 10:00 alert are no longer listed.
- **Only hello (lead 2303606, open since 10:00):** a call where the client said only "hello" is read as a dropped call, not as "shared the requirement" from the RM's own question (`rmPilotOnlyHelloGs_`). Only when there are exactly two speakers, the RM spoke last and in at most 3 turns, the call is under 600 characters, and neither the transcript nor the AI has a result of its own.
- Emails only (the dashboard does not read transcripts). Not counted on live leads.
- Tests: headless 5821/0 (also with `--tz UTC` and at 00:00:20 IST), harness 604/0.

## 30 Dec 2026 17:00 email

- Lead 2303606 got the right advice (call again), but the text said "none answered" although the client had picked up and said hello.
- A call where only a hello was heard is now named as such: "2 calls since 26 Dec, one answered but only a hello was heard (26 Dec)." Also on an only call, and after an earlier talk (`HISTORY_HELLO_ONLY_GS_`, `historyDecideGs_`). The same call stored twice counts once. The advice itself did not change.
- Emails and the RM / TL app only (the dashboard does not read transcripts).
- Tests: headless 5833/0 (also with `--tz UTC` and at 00:00:20 IST), harness 604/0.

## 31 Dec 2026 17:00 alert

- **Visit Completed:** "visited this project" / "visited our project" (lead 2305653), not "has not visited this project". The advice is now to call for feedback.
- **No Matching Option:** "i pitch other options bt he denied" (lead 2305492), not a plan ("will pitch other options"). The advice is now to ask if a suggested option works, else close.
- Lead 2302875: still no change (see 29 Dec).
- "Not fully read" email (2292427, 2299519): on 2 Jan neither lead is in the leads, leads_calls or leads_transcripts tab any more, so nothing is held back for them. Likely cause, not confirmed: the tabs refresh at different minutes and the leads were at the edge of the import's time window.
- Tests: headless 5938/0 (also with `--tz UTC` and at 00:00:20 IST), harness 613/0.

## 1 and 2 Jan 2027 alerts

- **Not Interested:** "not a plan to invest in pune right now" (lead 2306004), also "does not have any plan to buy".
- **Considering:** the client says "I was just browsing" on the call (lead 2306798). The RM's own question about the configuration was read as the client's requirement, so the email asked for a site visit the client had declined. A visit agreed in the same note still wins; "are you just browsing?" does not count.
- "Not fully read" (1 and 2 Jan, four leads): a call made after the last transcripts refresh. 2306531 was called at 09:01, was 1 of 2 at 09:46 and is complete (2 of 2) since the 09:53 refresh. Works as designed.
- Import late (1 Jan 09:16): the import had caught up by 10:05, when the 10:00 emails had gone out.
- Tests: headless 5955/0 (also with `--tz UTC` and at 00:00:20 IST), harness 622/0.

## 2 Jan 2027 17:00 alert

- **Callback (DNP):** "still driving" / "is driving" (lead 2307006), not "driving distance".
- **Bare "follow up" note:** says nothing new, so the talk logged just before it on the same day decides (2307006). Not after a no-answer or a reason to stop.
- **Junk / Duplicate Lead:** Marathi "तुम्ही इन्क्वयरी नाही", "इन्क्वायरी केली नाही" = did not enquire (2276363), not the question "... नाही का?".
- **Cut call (emails and the app only):** the RM logged the call as cut ("[Call Declined] call disc") within 5 minutes and the transcript says nothing: the transcript is left out, so the client's earlier "not looking for property" decides (2265172).
- No change: 2282177 (the recording has only the RM's opening words) and 2302875 (see 29 Dec).
- Tests: headless 6015/0 (also with `--tz UTC` and at 00:00:20 IST), harness 636/0.
