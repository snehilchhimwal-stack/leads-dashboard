# 2026-12-15 - every email reads call transcripts; the generic-advice alert drops no-comment leads

User: "if nothing can be done, then why in email, also are you checking for call transcripts" -> "Make both changes: drop
no-comment leads from the alert, and read all transcripts in all emails".

1. Follow-up (FollowupEngine.gs overnightFollowupHintGs_): the lead's `call_transcripts` (leads import v5) are merged as dated
   entries by the caller before the history engine reads the lead (rmPilotRowWithTranscriptsGs_, RmDailyPilot.gs - now idempotent).
   readLeadsTab_ (EmailInfra.gs) indexes the column by its exact header for every email. Unscored transcripts under 300 chars
   (network messages) are still skipped. The dashboard (no transcripts column) is unchanged.
2. Alert (followupGenericAlertLinesGs_): "no comment logged on the lead yet" leads are one count line, not listed; no alert when
   nothing else is left. A transcript is never quoted in the alert ("NO KEYWORD MATCH in the latest call transcript (text not shown)");
   "all comments" still lists only the CRM comments.
