# 2026-12-21 — HR Live check: 18 leavers, Pune A1/S1 managers

**Trigger.** The user reported two Pre Sales S1s had left and asked for a full check against HR Live. `showRmHierarchySyncPlanNow` (read-only) listed 3 new joiners (the nightly sync adds them itself), 16 more RM_Hierarchy people absent from HR Live, and 5 Pune people whose HR Live managers differ from ours.

**Changes (user-approved).**
- `RmHierarchySync.gs`: 18 names added to `RMSYNC_CONFIRMED_LEAVERS_`. One of them is still listed as current in HR Live, so it also gets a leaver pin. The Bangalore standing-exception manager pin was removed because that person is one of the leavers. Six manager pins were added for the Pune people (including one leads-sheet spelling), whose TM no longer sits above them in HR Live.
- `RmHierarchy.gs`: the leavers' `RM_HIERARCHY_RAW_` rows were removed, and the Pune rows were updated to match the pins.
- Live tab: `applyRmHierarchyReassignmentsNow` (Pune), then `removeRmHierarchyLeaversNow`. People who still have open leads are held back and their lead ids are logged.

**Tests.** `Tests_RmHierarchySync.gs`: the real-pins and leaver-list assertions were updated, and the Pune pins are checked against the raw rows.
