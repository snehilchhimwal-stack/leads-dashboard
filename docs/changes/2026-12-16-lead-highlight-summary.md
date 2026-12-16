# 2026-12-16 - the 18:30 lead highlight summary (CycleReport.gs)

User: "send me a summary of previous day's 5pm email, today's 10 am and 1pm email at 6:30 pm, region wise (CH), then RH, TM, A1 and
each RM ... how many leads highlighted ... don't add loan and presales ... separately how many leads have been carried forward ...
option to send an email now with whatever data it has".

- One email to the ops address near 18:30 IST (trigger: setupLeadHighlightSummaryTrigger). sendLeadHighlightSummaryNow() sends it at any
  time with what has been sent so far; showLeadHighlightSummaryNow() only logs it.
- Evidence: Email_Ledger bucket emails Gmail accepted - allIssues17 (yesterday), morning10 and followup13 (today) - and their lead ids.
  The CH-level reports and unsent emails are not counted. A lead's RM comes from today's leads tab; the chain from RM_Hierarchy.
- Tree: CH (with its regions) > RH > TM > A1 > RM; per node the distinct leads in each email, carried 17->10, carried 10->13, all three.
- Loan and Pre Sales (the RM's RM_Hierarchy team) are left out and counted on one line.
