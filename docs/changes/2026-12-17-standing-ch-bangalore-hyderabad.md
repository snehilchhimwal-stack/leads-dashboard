# 2026-12-17 — Standing CH for Bangalore and Hyderabad

**Problem.** The 18:30 lead highlight summary showed some Bangalore and Hyderabad RMs in a separate "(no CH on file)" block instead of under their Cluster Head. HR Live's CH/CL column is "-" for every Bangalore and Hyderabad person (the CH appears only as P&L). The original hand-built table set the CH by hand, but the nightly sync fills CH only from HR's CH/CL column, so every new joiner added by the sync got a blank CH (8 rows on 2026-12-17).

**Change (user-approved).**
- `RmHierarchySync.gs`: `RMSYNC_STANDING_CH_BY_TEAM_` (Bangalore, Hyderabad → their standing CH). The nightly sync now fills a blank CH on those teams' rows, gives new joiners there that CH, and no longer flags a row already carrying the standing CH as stale.
- `applyRmHierarchyStandingChNow` / `previewRmHierarchyStandingChNow`: one-off fill of every blank CH on those teams now (backs the tab up first, writes nothing else, sends no email).
- `CycleReport.gs`: in the highlight summary, an RM with a blank CH falls back to their A1's / TM's / RH's CH.

**Tests.** Tests_RmHierarchySync.gs (standing CH block), Tests_CycleReport.gs (blank-CH fallback).

**Follow-up (same day, user: "ensure every new name added to both regions have him as CH").** The standing CH is now enforced, not just a blank-filler:
- a new joiner on these teams gets him even when HR's CH/CL names someone else; team names match as whole words ("Bangalore 2", "Sourcing - Bangalore");
- pinned adds and reassignments (`applyRmHierarchyReassignmentsNow`) on these teams write him as CH, and the pin check expects him;
- the nightly sync corrects any row of these teams whose CH is blank or different (Excluded rows are still left alone).
