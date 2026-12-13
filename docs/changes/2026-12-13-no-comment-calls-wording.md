# 2026-12-13 - "Called but not logged" named in every no-comment follow-up

**Owner request (2026-12-13).** In the 13:00 follow-up, leads with a dial or a connected call but no CRM comment read
"Call now. No new calls in over 4 hours. No comment added yet." - as if nobody had called (leads 2294797: 1 connected
call; 2294744: 1 dial). The "N calls dialled but nothing logged" wording (2026-12-12) only covered leads whose Movement_Log
baseline was under 4 hours old; overnight leads are always past that by the morning.

**Change** (`noCommentFollowUpGs_` / `noCommentCallsGs_` in FollowupEngine.gs, twin `noCommentFollowUp` / `noCommentCalls`
in js/core-outcome-engine.js): every branch now names the dialled / connected calls with nothing logged.
- Connected call(s) (at least 10 s of talk in total, or talk time unknown): "Log what the customer said, then call back. ..."
- Dials only: "Call again and log what happened. N call(s) dialled but nothing logged in the CRM. No new calls in over 4 hours."
- Never dialled: unchanged.

All emails and the dashboard use this text. Tests: Tests_FollowupEngine.gs (6), tests/frontend-harness.html (2).
