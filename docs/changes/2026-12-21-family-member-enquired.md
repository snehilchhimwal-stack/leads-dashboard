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
