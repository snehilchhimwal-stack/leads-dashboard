/**
 * RM Hierarchy — resolves each RM's real manager chain (A1/Team Lead, TM,
 * RH, CH) from the company's official HR roster export that
 * RmHierarchy.private.gs's employee-email table already comes from, so
 * OvernightEmailer.gs can route an issue email to the SPECIFIC managers of
 * whichever RMs actually had overnight activity — not a single fixed
 * per-region address that gets CC'd on everything whether or not anyone
 * under them did anything.
 *
 * SOURCE / LAST REFRESHED: originally built from a one-time "Book7.xlsx"
 * export; regenerated 2026-08-31, then again 2026-09-09, from a fresher,
 * more complete "HR Live" roster export (same shape — New E Code / Name /
 * Role / .../"Official Mail Id"/...) covering the whole company, one row
 * per person, including per-person manager-chain columns. Comments below
 * that still say "Book7" are describing the general technique, which
 * applies identically to this newer export — re-export and regenerate
 * both RM_HIERARCHY_RAW_ here and EMPLOYEE_EMAIL_BY_NAME_RAW_
 * (RmHierarchy.private.gs) together whenever the roster changes
 * meaningfully; there's no live sync. BEFORE hand-editing this table off a
 * fresh export, run `python3 test/refresh-rm-hierarchy.py <export.csv>`
 * (dry run by default, `--apply` once you've read the report) — it runs a
 * full refresh, not just a check: it catches a name whose tl/tm/rh/ch
 * still resolves fine but no longer matches that person's CURRENT chain in
 * the export (the 2026-09-21 Mukesh Yadav incident: 3 of his reports had
 * already moved to Kumar Babu 3 months earlier and nothing here caught it,
 * since auditUnresolvedRmsNow() only flags names that don't resolve at
 * all, not ones that resolve to the wrong, stale manager) AND, the check
 * that script itself couldn't do, flags every export person who has NO row
 * here at all — the exact gap that let Zoya Fathima (H6556, Cluster Head,
 * Hyderabad, joined 2026-09-16) go completely missing for ~13 days after
 * the 2026-09-09 refresh below, discovered only by hand on 2026-09-22. It
 * auto-writes the unambiguous subset (a new joiner or a stale field whose
 * replacement manager name resolves to exactly one already-known role) and
 * prints everything else — most `ch` values, and any top-tier person whose
 * export row has every chain-slot column blank — for a human to resolve,
 * since the export's columns are positional, not per-role, and blind
 * auto-resolution would reproduce this exact bug class in a harder-to-spot
 * shape (see that script's own docstring). The 2026-09-22 refresh (off the
 * 2026-09-21 export): added Zoya Fathima's own row and 2 other unambiguous
 * new hires this way, corrected 7 rows whose `ch` was the old
 * Mukesh-Mishra override to point at her instead (Vemula Ajay's whole
 * Hyderabad sub-cluster, aliases included), and left a whole new "Magnet"
 * team (~19 people, entirely absent from this table, chain columns mutually
 * unresolvable from the export alone) as a flagged, NOT-yet-applied
 * follow-up — see the script's report output for the full list. The
 * 2026-09-09 refresh: 9 departures, 3 new hires, 1 name formalization
 * (Pranav Vilas Mhatale -> Pranav Mhatale, same person), and one confirmed
 * real promotion (Akash A Ugale now sits above Yash Sharma in Harbour) —
 * see each row's own inline comment for detail. Everyone else's raw
 * chain-column DATA shuffled position in this export (the same person's
 * manager moved from the "A1-2" slot to a different-numbered slot, etc.)
 * without their actual resolved manager changing at all — confirmed via a
 * full comparison against the prior export before touching anything, not
 * re-derived from raw columns blind.
 *
 * WHY THIS IS ITS OWN FILE: RM_HIERARCHY_RAW_ below is a large static table
 * (one row per person from the source export) — keeping it separate from
 * OvernightEmailer.gs's send logic makes both easier to read, and makes it
 * obvious this table is data to refresh occasionally, not code to edit.
 *
 * WHY THIS IS PRE-RESOLVED, NOT RAW: the HR export's own columns are
 * POSITIONAL, not per-role — its "A1 - 1/S2" / "A1 - 2" / "RH" / "CH/CL"
 * columns hold whoever the next real manager up the chain happens to be,
 * landing in whichever column matches how many hops that specific
 * person's chain has (e.g. an S1 reporting straight to a TM with no A1 in
 * between has that TM in the RH-position column, not because the TM IS an
 * RH, but because that's the next column over). Each row below was built
 * by resolving every filled slot against THAT PERSON'S OWN role (the
 * export tags everyone as S1/A1/TM/RH/Cluster Head/City Lead/Commercial
 * Head/etc.) rather than trusting column position — the only reliable way
 * to build clean tl/tm/rh/ch columns from this export. TM is a real tier
 * this export has that the OLD org-chart source this file used to be
 * built from did not: it sits above A1 but below RH — some regions route
 * S1s straight to a TM with no A1 at all, others keep a real A1 with a TM
 * one level above THEM.
 *
 * A handful of people occupy a manager tier functionally but the export's
 * own Role field doesn't literally say so (a Director/Manager title
 * standing in for a missing Cluster Head, an S2 acting as a TM with no
 * real TM title) — these get an explicit, named override in the build
 * process rather than silently falling through as unmapped; the 2026-08-31
 * refresh carried forward every override the prior table already had
 * (Mukesh Mishra as Bangalore/Hyderabad's effective Cluster Head, Mayur
 * Panjari as Loan's effective City Lead, Zahid Shaikh as Loan's effective
 * A1, Yash Kalal as Sourcing - Pune's effective TM), confirmed still
 * accurate against the fresh export. A handful of alias rows are also
 * carried forward unconditionally — real production cases where the
 * leads sheet's own RM column spells a name differently than the HR
 * export does (a dropped middle name, an appended role suffix); each
 * points at the exact same resolved chain as the real person's own row.
 *
 * EMAIL ADDRESSES: EMPLOYEE_EMAIL_BY_NAME_RAW_ (RmHierarchy.private.gs) is
 * sourced from this SAME HR export, matched in by NAME
 * (case/whitespace-normalized, see normPersonName_) since the two tables
 * share no common ID column, only name text — but since both now come
 * from the identical source rows (not two independently-exported files
 * with different spellings, like the old org-chart source had), name
 * matching here is far more reliable than it used to be.
 * setupRmHierarchy() writes a "Manager_Directory" sheet — one row per
 * unique manager name — with its Email column PRE-FILLED wherever a name
 * match was found; still blank for the handful that weren't. A human can
 * always overwrite any auto-filled email — see point 3 below for what
 * survives a later rebuild. Until a manager has an email (auto-filled or
 * hand-entered), resolveRecipientEmailsForRegion_ in EmailInfra.gs
 * finds no emails to route to for RMs under them and falls back to the
 * legacy Region_Recipients entry for that region, so today's automation
 * keeps working unchanged for anyone still uncovered.
 *
 * ============================== SETUP (one-time) ==============================
 *   1. Same Apps Script project as every other file this project needs —
 *      Core.gs, SlaEngine.gs, FollowupEngine.gs, EmailInfra.gs,
 *      MovementTracker.gs, OvernightEmailer.gs, AllIssuesEmailer.gs,
 *      RmHierarchy.private.gs, and DailyRmIssueLog.gs (see Core.gs's own
 *      header for the full list). Add a new file, paste this whole thing in.
 *   2. Run setupRmHierarchy once (or it runs automatically as part of
 *      setupOvernightEmailer). This creates two sheets:
 *        - RM_Hierarchy: one row per person, showing the resolved
 *          TL(A1)/TM/RH/CH columns. An "Excluded" checkbox is included for
 *          hand-flagging any row that shouldn't route (nothing here is
 *          auto-detected as a dummy/test account — Book7 is a real HR
 *          export, not the messy org-chart source this used to read).
 *          A "Note" column is blank unless a person genuinely has no
 *          manager on file at all (fill in by hand if you want that
 *          chain covered).
 *        - Manager_Directory: one row per unique manager name (deduped
 *          across every TL/TM/RH/CH they show up as) with the regions
 *          they cover and a blank Email column. Fill in emails here, not
 *          in RM_Hierarchy — one entry covers everyone who reports to them.
 *   3. Re-running setupRmHierarchy (or the standalone rebuildRmHierarchy)
 *      later — e.g. after a fresh export — refreshes both sheets from the
 *      embedded table but PRESERVES every email already sitting in
 *      Manager_Directory, auto-filled or hand-typed alike (matched by
 *      manager name) — a rebuild never overwrites an email that's already
 *      there, only adds one where the cell was blank. Manual Excluded/Note
 *      edits in RM_Hierarchy are preserved the same way (matched by person
 *      name).
 * ================================================================================
 */

const RM_HIERARCHY_SHEET_ = 'RM_Hierarchy';
const MANAGER_DIRECTORY_SHEET_ = 'Manager_Directory';

// One row per person: [team, role, name, tl, tm, rh, ch] — ALREADY
// resolved (see the file header above for why raw HR-export columns
// can't be read positionally). Source: the company's HR roster export,
// same export RmHierarchy.private.gs's EMPLOYEE_EMAIL_BY_NAME_RAW_ comes
// from. Scoped to sales-track people only (S1/S2/S3/A1/TL/TM/RH/RM/BDM/
// Cluster Head/City Lead/Commercial Head, across the 11 real lead-
// assignment regions plus Sourcing - Pune and Pre Sales, added 2026-10-01
// — see its own rows' comment near the end of the table) — a Finance/HR/Marketing/
// Technology/Magnet/Post Sales/Customer Experience person never appears
// as anyone's "RM" on a real first-sale Google lead, so their row would
// just be noise this table was never meant to carry (same scope the
// prior table had already settled on).
const RM_HIERARCHY_RAW_ = [
  ['Navi Mumbai','Cluster Head','Vidya Jadhav','','','','Shitij Kaushal'], // 2026-09-17: Shitij Kaushal made her manager (see his own row + Bipin More's below)
  ['Thane','Cluster Head','Bipin More','','','','Shitij Kaushal'], // 2026-09-17: Shitij Kaushal made his manager (see his own row + Vidya Jadhav's above)
  ['Central','Cluster Head','Sanjyota Bhosale','','','',''],
  ['Thane','RH','Swapnil Gowalkar','','','','Bipin More'],
  ['Navi Mumbai','TM','Sampada Pawar','','','','Vidya Jadhav'],
  ['Navi Mumbai','A1','Avinash Kumar','','','','Vidya Jadhav'],
  ['Central','RH','Rajkumar Ombase','','','','Sanjyota Bhosale'],
  ['Bangalore','A1','Chaithanya M','','','Romen Singh','Mukesh Mishra'],
  // Krishna Murthy left the company, 2026-09-17 -- row removed (same
  // handling as Prathamesh A Pande, 2026-08-31, see the TM_STILL_CC_
  // docblock above). His 4 direct reports below already carried
  // ch:'Mukesh Mishra' (his own manager) directly on their own rows, so
  // clearing their tl:'Krishna Murthy' reference is all that's needed --
  // they fall straight through to that existing ch value as the backup.
  ['Loan','City Lead','Mayur Panjari','','','',''],
  // Mukesh Yadav left the company, confirmed by the user 2026-09-21 (same
  // handling as Krishna Murthy, 2026-09-17) -- row removed. His direct
  // reports below (Zeya Shaikh, Karan Shinde, Mayuresh Chavan) were
  // already reassigned to Kumar Babu per the 2026-09-21 HR Live export
  // (Role/Team Change date 2026-06-29) -- Kumar Babu already has his own
  // row below with his other direct reports, so this just brings these 3
  // in line with that existing entry rather than falling through blank.
  // Vivek Yadav (below) doesn't appear anywhere in that same fresh export
  // -- unclear whether he also left or is a name-variant miss; his tl is
  // cleared to fall through to rh (already on his own row) pending
  // confirmation, same conservative handling as an unconfirmed departure.
  ['Central','TM','Akash A Ugale','','','','Sanjyota Bhosale'], // 2026-09-16: role formalized from A1 to TM (see the Yash Sharma row's own comment for the promotion this confirms) -- his 8 direct Central S1 reports (Prajwal Shetty, Purvesh Ugawekar, Mustakim Sayyad, Kishan Patel, Sumeet Pal, Farid Shaikh, Shreyang Chudasama, Shresth Bhuwania) are unaffected: their own rows already carry tl:'Akash A Ugale' directly, so this role-label change only affects the primaryRole shown when HE is the resolved primary (his own reports, or Harbour's Yash Sharma) -- it never gates chain resolution itself (see resolveRecipientBucketsForRms_'s own docblock).
  ['Central','S1','Prajwal Shetty','Akash A Ugale','','','Sanjyota Bhosale'],
  ['Navi Mumbai','S1','Ashish Kadam','Avinash Kumar','','','Vidya Jadhav'],
  ['Pune','City Lead','Sourabh Sareen','','','',''],
  ['Loan','Executive','Sachin Kadam','Zahid Shaikh','','','Mayur Panjari'],
  ['Bangalore','A1','Sangam S','','','Romen Singh','Mukesh Mishra'], // 2026-09-17: tl Krishna Murthy left the company; falls through to ch (already Mukesh Mishra); 2026-11-11 HR Live: RH Romen Singh (HR Live); CH Mukesh Mishra kept (Bangalore effective CH)
  ['Bangalore','S1','Chandana N R','','','Romen Singh','Mukesh Mishra'],
  ['Loan','BDM','Swapnil B Bhosale','','','','Mayur Panjari'],
  ['Pune','RH','Sachindra Wadane','','','','Sourabh Sareen'],
  ['Pune','A1','Nishant Anand','','','Sachindra Wadane','Sourabh Sareen'],
  ['Pune','S1','Rahul Panherkar','','','Sachindra Wadane','Sourabh Sareen'],
  ['Pune','TM','Ayaz Bagwan','','','','Sourabh Sareen'],
  ['Pune','S1','Siddhesh Bhagwat','','','Sachindra Wadane','Sourabh Sareen'],
  ['Pune','S1','Shailesh Tiwari','','','Sachindra Wadane','Sourabh Sareen'],
  ['Harbour','A1','Yash Sharma','','Akash A Ugale','','Sanjyota Bhosale'], // 2026-09-09 fresher HR Live export: Akash A Ugale now sits above Yash Sharma as his manager -- confirmed with the user as a real promotion, not export noise. 2026-09-16: role formalized to TM on his own row (see that row's comment) and moved from this row's tl column into tm, matching the Pune TM pattern (Ayaz Bagwan/Rahul Poudel -- see TM_STILL_CC_ below) since he's a real TM now, not an A1. This does NOT change who's "To" for Yash's own 6 reports' emails -- their own rows carry tl:'Yash Sharma' directly, so chain.tl resolves before Yash's own tm field is ever reached (see resolveRecipientBucketsForRms_'s own docblock) -- but moving him into tm is what lets TM_STILL_CC_ pick him up in Cc on those emails, since he's genuinely Yash's manager now and should see them.
  ['Navi Mumbai','S1','Shahnavaz Shaikh','Avinash Kumar','','','Vidya Jadhav'],
  ['Pune','S1','Nagesh Maharnavar','','Ayaz Bagwan','','Sourabh Sareen'],
  ['Navi Mumbai','S1','Shubham Buchade','Avinash Kumar','','','Vidya Jadhav'],
  ['Thane','A1','Amit Upadhyay','','','','Bipin More'],
  ['Bangalore','S1','Manoj M','Rahan Khan','','Romen Singh','Mukesh Mishra'],
  ['Pune','TM','Rahul Poudel','','','','Sourabh Sareen'],
  ['Pune','A1','Nayan Pabale','','Rahul Poudel','','Sourabh Sareen'],
  ['Thane','S1','Mamtaben Sosa','Amit Upadhyay','','','Bipin More'],
  ['Loan','Executive','Siddhi Kate','Zahid Shaikh','','','Mayur Panjari'],
  ['Pune','S1','Santosh Khandare','','','Sachindra Wadane','Sourabh Sareen'],
  ['Central','S1','Khushal Soni','','Sanket Patil','Rajkumar Ombase','Sanjyota Bhosale'], // 2026-11-03 HR Live: Sachin Rana left
  ['Pune','A1','Omkar Ghate','','Ayaz Bagwan','','Sourabh Sareen'],
  ['Pune','S1','Akshay More','','Rahul Poudel','','Sourabh Sareen'], // was under A1 Prathamesh A Pande — he left 2026-08-31, primary now falls through to his own senior, TM Rahul Poudel
  ['Loan','BDM','Yogesh Choudhari','','','','Mayur Panjari'],
  ['Thane','S1','Avinash Khare','Ganesh Saroj','','Swapnil Gowalkar','Bipin More'],
  ['Hyderabad','S1','Parusharothu Vinay Varma','','','Rahul Attada','Mukesh Mishra'], // 2026-11-13: Zoya Fathima left (user + HR Live) -- team moved to RH Rahul Attada; CH Mukesh Mishra
  ['Sourcing - Pune','TM','Yash Kalal','','','','Sourabh Sareen'],
  ['Navi Mumbai','S1','Rutuja Daule','','Sampada Pawar','','Vidya Jadhav'],
  ['Navi Mumbai','S1','Chandrakant Bhagat','','Sampada Pawar','','Vidya Jadhav'],
  ['Navi Mumbai','S1','Prachi Chouhan','','Sampada Pawar','','Vidya Jadhav'],
  ['Pune','A1','Firoj Shaikh','','Ayaz Bagwan','','Sourabh Sareen'],
  ['Thane','S1','Saurabh M S','Niraj Patil','','Swapnil Gowalkar','Bipin More'],
  ['Thane','A1','Niraj Patil','','','Swapnil Gowalkar','Bipin More'],
  // 2026-09-22, from the 2026-09-21 HR export: Zoya Fathima (H6556) is a
  // new hire (joined 2026-09-16, role='Cluster Head' in the export) placed
  // over Vemula Ajay's whole Hyderabad cluster. Her own export row has
  // every current-chain column ('A1-1/S2'/'A1-2'/'RH'/'CH/CL') blank —
  // test/refresh-rm-hierarchy.py correctly refuses to auto-resolve that
  // shape (same blank-chain shape as Sanjyota Bhosale/Mukesh Mishra, whose
  // ch is NOT their P&L value — see that script's own docstring for why
  // P&L alone isn't a reliable signal). ch:'Mukesh Mishra' here is a human
  // decision, not a mechanical one, backed by: her export row's own P&L
  // AND "Reporting Manager in KEKA" columns both say Mukesh Mishra, and
  // he's the confirmed real acting Cluster Head this whole Hyderabad
  // cluster already reports up through (see the ch override note near the
  // top of this table). Same pattern as Vidya Jadhav/Bipin More -> Shitij
  // Kaushal above.
  // 2026-11-13: Zoya Fathima LEFT (user-confirmed; gone from HR Live) -- row removed, her team moved to new joiner
  // RH Rahul Attada (H6608, HR Live: RH, Hyderabad); CH Mukesh Mishra kept as the effective Hyderabad CH.
  ['Hyderabad','RH','Rahul Attada','','','','Mukesh Mishra'],
  // 2026-12-05 (user: check and fix): Maagathoti Adilakshmi is back in HR Live (H6619, Hyderabad S1, RH Rahul Attada) and gets new
  // leads again - no longer a leaver. The leads sheet spells her "Magathoti Adilakshmi", so that alias row carries the same chain.
  ['Hyderabad','S1','Maagathoti Adilakshmi','','','Rahul Attada','Mukesh Mishra'],
  ['Hyderabad','S1','Magathoti Adilakshmi','','','Rahul Attada','Mukesh Mishra'], // alias (leads-sheet spelling) of Maagathoti Adilakshmi
  // 2026-12-05: the leads sheet spells HR Live's "Ajay Boharde" (H6585, Central S1; row added by the nightly sync 2026-11-02) as
  // "Ajay Borhade" - alias row with the same chain so his leads stop going to the Unmatched backstop.
  ['Central','S1','Ajay Borhade','','Sanket Patil','Rajkumar Ombase','Sanjyota Bhosale'], // alias (leads-sheet spelling) of Ajay Boharde
  // 2026-11-13 (user-confirmed, none in HR Live, no leads): Maagathoti Adilakshmi, Vadlapudi Divya, G Anand Kumar / G Kumar (same person),
  // Tharun Chalumuri and Rajesh Gugulothu left -- rows removed. "Peddapally Shivaji" is KEPT: it is the leads-sheet name of current
  // Peddapally Veera Shivaji (H6393) and still gets new leads (56 on 2026-11-13, latest assigned that day).
  ['Harbour','S1','Nitin Devariya','Yash Sharma','Akash A Ugale','','Sanjyota Bhosale'], // 2026-11-11 HR Live: TM Akash A Ugale added (HR Live)
  ['Bangalore','S1','Sahil Kumar S','Chaithanya M','','Romen Singh','Mukesh Mishra'],
  // 2026-11-13: Angad Yadav (Loan BDM) left the company (user-confirmed; not in HR Live) -- row removed.
  ['Sourcing - Pune','S3','Nikhil Jadhav','','Yash Kalal','','Sourabh Sareen'],
  ['Western','S1','Arbaz Patel','Prathmesh S Pandey','','','Rahul Gandhi'],
  ['Western','Cluster Head','Rahul Gandhi','','','',''],
  ['Pune','S1','Nikhil Sarwade','','','Sachindra Wadane','Sourabh Sareen'],
  ['Western','S1','Lalita Yadav','Prathmesh S Pandey','','','Rahul Gandhi'],
  ['Thane','S1','Mohd Adnan Malik','Amit Upadhyay','','','Bipin More'],
  ['Pune','S1','Mahesh Mahore','','','Sachindra Wadane','Sourabh Sareen'],
  ['Thane','S1','Akash Gaikwad','Niraj Patil','','Swapnil Gowalkar','Bipin More'],
  ['HNI','S1','Sahil Gupta','','','','Abhhijjit Gandhii'], // 2026-12-05 HR Live: A1 Pritesh Shankhat left (user-confirmed) - now reports directly to CH Abhhijjit Gandhii
  ['Thane','S1','Mohit Manwani','Ganesh Saroj','','Swapnil Gowalkar','Bipin More'], // 2026-10-19 (confirmed by the user): TM Sanket Yadav left -- now under A1 Ganesh Saroj (pinned in RMSYNC_PINNED_OVERRIDES_ until HR Live shows it)
  ['Thane','A1','Ganesh Saroj','','','Swapnil Gowalkar','Bipin More'],
  ['Pune','S1','Nagmma Mujnayak','Firoj Shaikh','','','Sourabh Sareen'], // 2026-10-13 HR Live: under Firoj Shaikh (was tm Ayaz Bagwan)
  ['Navi Mumbai','S1','Jayesh Parab','Avinash Kumar','','','Vidya Jadhav'],
  ['Bangalore','S1','Praveen R','Sangam S','','Romen Singh','Mukesh Mishra'], // 2026-09-17: tl Krishna Murthy left the company; falls through to ch (already Mukesh Mishra); 2026-11-11 HR Live: now under Sangam S (HR Live); CH Mukesh Mishra kept
  ['Western','A1','Prathmesh S Pandey','','','','Rahul Gandhi'],
  ['Western','S1','Vijay Yadav','Prathmesh S Pandey','','','Rahul Gandhi'],
  // 2026-11-13: Lovkesh Pandey (Western S1) left the company (user-confirmed; not in HR Live) -- row removed.
  ['Bangalore','S1','Mhd Haseebulla','Mainuddin T','','Romen Singh','Mukesh Mishra'], // 2026-09-17: tl Krishna Murthy left the company; falls through to ch (already Mukesh Mishra); 2026-11-11 HR Live: now under A1 Mainuddin T (HR Live); CH Mukesh Mishra kept
  ['Western','S1','Kundan Singh','Prathmesh S Pandey','','','Rahul Gandhi'],
  ['Thane','S1','Avinash Das','Ganesh Saroj','','Swapnil Gowalkar','Bipin More'],
  ['Pune','S1','Somanath Sangle','Nishant Anand','','Sachindra Wadane','Sourabh Sareen'],
  ['Thane','S1','Divya Rohela','Ganesh Saroj','','Swapnil Gowalkar','Bipin More'],
  ['Pune','S1','Arbaj Shaikh','','Rahul Poudel','','Sourabh Sareen'],
  ['Thane','S1','Kamlesh Tawale','Niraj Patil','','Swapnil Gowalkar','Bipin More'], // 2026-11-11 HR Live: now under A1 Niraj Patil (HR Live)
  ['Pune','S1','Ravi Pandey','Nishant Anand','','Sachindra Wadane','Sourabh Sareen'],
  ['Pune','S1','Vaibhav Bhadkumbe','','Ayaz Bagwan','','Sourabh Sareen'],
  ['Central','S1','Kishan Patel','Prajwal Shetty','Akash A Ugale','','Sanjyota Bhosale'], // 2026-11-11 HR Live: now under Prajwal Shetty (HR Live)
  ['Navi Mumbai','S1','Joshi Dhairya','Avinash Kumar','','','Vidya Jadhav'], // 2026-11-11 HR Live: now under A1 Avinash Kumar (HR Live)
  ['Bangalore','RH','Romen Singh','','','','Mukesh Mishra'],
  ['Bangalore','S1','Sippal Khora','Chaithanya M','','Romen Singh','Mukesh Mishra'],
  ['Harbour','S1','Aakash Dhole','Yash Sharma','Akash A Ugale','','Sanjyota Bhosale'], // 2026-11-11 HR Live: TM Akash A Ugale added (HR Live)
  ['Western','S1','Yash Kandhare','Prathmesh S Pandey','','','Rahul Gandhi'],
  ['Pune','S1','Souvik Biswas','','','Sachindra Wadane','Sourabh Sareen'],
  ['Central','S1','Mihir Jivani','Kumar Babu','','Rajkumar Ombase','Sanjyota Bhosale'], // 2026-11-03 HR Live: Sachin Rana left
  ['Bangalore','S1','Divakar V','Chaithanya M','','Romen Singh','Mukesh Mishra'],
  ['Bangalore','A1','Mainuddin T','','','Romen Singh','Mukesh Mishra'],
  ['Central','S1','Sumeet Pal','Prajwal Shetty','Akash A Ugale','','Sanjyota Bhosale'], // 2026-11-11 HR Live: now under Prajwal Shetty (HR Live)
  ['Central','S1','Gurmohit Singh Sandhu','','Sanket Patil','Rajkumar Ombase','Sanjyota Bhosale'], // 2026-11-03 HR Live: Sachin Rana left
  ['Harbour','S1','Bisma Shah','Yash Sharma','Akash A Ugale','','Sanjyota Bhosale'], // 2026-11-11 HR Live: TM Akash A Ugale added (HR Live)
  ['Bangalore','S1','Abdur Rahim','Mainuddin T','','Romen Singh','Mukesh Mishra'],
  ['Pune','S1','Nagnath Dhotre','Nishant Anand','','Sachindra Wadane','Sourabh Sareen'],
  ['Pune','S1','Aditya Tripathi','Nayan Pabale','Rahul Poudel','','Sourabh Sareen'],
  ['Loan','Executive','Kanchan Hatipkar','Zahid Shaikh','','','Mayur Panjari'],
  ['Pune','S1','Chaitali Patil','Nishant Anand','','Sachindra Wadane','Sourabh Sareen'],
  ['Thane','S1','Sajid Mulani','Amit Upadhyay','','','Bipin More'],
  ['Western','S1','Eknidhi Chabra','','Minas Patel','','Rahul Gandhi'],
  ['Western','S1','Gajanan Jadhav','','Minas Patel','','Rahul Gandhi'],
  ['Western','TM','Minas Patel','','','','Rahul Gandhi'],
  ['Central','S1','Zeya Shaikh','Kumar Babu','','Rajkumar Ombase','Sanjyota Bhosale'], // 2026-09-21: tl was stale 'Mukesh Yadav' (left), set to Kumar Babu; 2026-10-13 HR Live: moved under Sachin Rana; 2026-11-03 HR Live: Sachin Rana left
  ['Pune','S1','Gaurav Gunjal','Nayan Pabale','Rahul Poudel','','Sourabh Sareen'],
  ['Pune','S1','Arpita Varte','','Ayaz Bagwan','','Sourabh Sareen'],
  ['Thane','S1','Aman Gupta','Amit Upadhyay','','','Bipin More'],
  ['Pune','S1','Gouttam Aicha','Nishant Anand','','Sachindra Wadane','Sourabh Sareen'],
  ['Thane','S1','Sagar Mahamuni','','','Swapnil Gowalkar','Bipin More'],
  ['Central','S1','Karan Shinde','Kumar Babu','','Rajkumar Ombase','Sanjyota Bhosale'], // 2026-09-21: tl was stale 'Mukesh Yadav' (left); real current manager per HR export is Kumar Babu
  ['HNI','S1','Yashodeep Kubavat','','','','Abhhijjit Gandhii'],
  ['Western','S1','Riya Yadav','','Minas Patel','','Rahul Gandhi'],
  ['Central','S1','Mayuresh Chavan','Kumar Babu','','Rajkumar Ombase','Sanjyota Bhosale'], // 2026-09-21: tl was stale 'Mukesh Yadav' (left); real current manager per HR export is Kumar Babu
  ['Sourcing - Pune','S3','Anagha Sangole','','Yash Kalal','','Sourabh Sareen'],
  ['Hyderabad','S1','Peddapally Veera Shivaji','','','Rahul Attada','Mukesh Mishra'], // 2026-11-13: Zoya Fathima left (user + HR Live) -- team moved to RH Rahul Attada; CH Mukesh Mishra
  ['Thane','S1','Hitesh Jaiswar','Amit Upadhyay','','','Bipin More'],
  ['Navi Mumbai','S1','Kartik Shirsat','','Sampada Pawar','','Vidya Jadhav'],
  ['Navi Mumbai','S1','Rinky Bidare','','Sampada Pawar','','Vidya Jadhav'],
  ['Thane','S1','Sunny Saini','Amit Upadhyay','','','Bipin More'],
  ['Thane','S1','Kishan Lohar','Amit Upadhyay','','','Bipin More'],
  ['Navi Mumbai','S1','Suman Pujari','Avinash Kumar','','','Vidya Jadhav'],
  ['Navi Mumbai','S1','Tejal Nikam','Avinash Kumar','','','Vidya Jadhav'],
  ['Loan','A1','Zahid Shaikh','','','','Mayur Panjari'],
  ['Pune','S1','Aadesh Narwade','','Rahul Poudel','','Sourabh Sareen'], // was under A1 Prathamesh A Pande — he left 2026-08-31, primary now falls through to his own senior, TM Rahul Poudel
  ['Pune','S1','Soyeb Akhtar','Firoj Shaikh','','','Sourabh Sareen'],
  ['Western','S1','Vijay Katheriya','','Minas Patel','','Rahul Gandhi'],
  ['Bangalore','S1','Rahul Singh','Sangam S','','Romen Singh','Mukesh Mishra'], // 2026-09-17: tl Krishna Murthy left the company; falls through to ch (already Mukesh Mishra); 2026-11-11 HR Live: now under Sangam S (HR Live); CH Mukesh Mishra kept
  ['Pune','S1','Aabid Khan','Firoj Shaikh','','','Sourabh Sareen'],
  ['Loan','BDM','Husen Shaikh','','','','Mayur Panjari'],
  ['Central','A1','Kumar Babu','','','Rajkumar Ombase','Sanjyota Bhosale'],
  ['Loan','BDM','Krishna Nayak','','','','Mayur Panjari'],
  ['Pune','S1','Rahul Raj','Nayan Pabale','Rahul Poudel','','Sourabh Sareen'],
  ['Central','S1','Fakrealam Ansari','Kumar Babu','','Rajkumar Ombase','Sanjyota Bhosale'],
  ['Pune','S1','Sahil Gote','','','Sachindra Wadane','Sourabh Sareen'],
  ['Pune','A1','Rohit Rathod','','','Sachindra Wadane','Sourabh Sareen'],
  ['Pune','S1','Yash Awade','','Rahul Poudel','','Sourabh Sareen'], // was under A1 Prathamesh A Pande — he left 2026-08-31, primary now falls through to his own senior, TM Rahul Poudel
  ['Pune','S1','Israr Khan','Firoj Shaikh','','','Sourabh Sareen'],
  ['Bangalore','S1','Md Muzamil','Mainuddin T','','Romen Singh','Mukesh Mishra'],
  ['Pune','S1','Rajdeep Jalan','Rohit Rathod','','Sachindra Wadane','Sourabh Sareen'],
  ['Central','S1','Sneha Upadhyay','Kumar Babu','','Rajkumar Ombase','Sanjyota Bhosale'],
  ['Pune','S1','Wasim Shaikh','Omkar Ghate','Ayaz Bagwan','','Sourabh Sareen'],
  ['HNI','Cluster Head','Abhhijjit Gandhii','','','',''],
  ['Central','S1','Sanjay Gupta','Kumar Babu','','Rajkumar Ombase','Sanjyota Bhosale'],
  ['Bangalore','A1','Rahan Khan','','','Romen Singh','Mukesh Mishra'],
  ['Pune','S1','Ramesh Kudale','Omkar Ghate','Ayaz Bagwan','','Sourabh Sareen'],
  ['HNI','S1','Hetal Gohil','','','','Abhhijjit Gandhii'], // 2026-12-05 HR Live: A1 Pritesh Shankhat left (user-confirmed) - now reports directly to CH Abhhijjit Gandhii
  ['HNI','S1','Jyoti Sharma','','','','Abhhijjit Gandhii'],
  ['HNI','S1','Shivani Ilahabadi','','','','Abhhijjit Gandhii'], // 2026-12-05 HR Live: A1 Pritesh Shankhat left (user-confirmed) - now reports directly to CH Abhhijjit Gandhii
  ['Pune','S1','Tarush Dhingra','','Rahul Poudel','','Sourabh Sareen'],
  ['Pune','S1','Akash Jogdand','Rohit Rathod','','Sachindra Wadane','Sourabh Sareen'],
  ['Pune','S1','Vivek Solanke','Nishant Anand','','Sachindra Wadane','Sourabh Sareen'],
  ['HNI','S1','Mohd Faizan Shaikh','','','','Abhhijjit Gandhii'],
  ['Sourcing - Pune','S3','Vidisha Kakade','','Yash Kalal','','Sourabh Sareen'],
  // 2026-10-19: Thane TM Sanket Yadav removed -- left (address bounced 2026-10-19, confirmed by the user); his 3 S1s reassigned above/below. RMSYNC_CONFIRMED_LEAVERS_ removes him from the live tab.
  ['Pune','S1','Akshay Dawle','Nayan Pabale','Rahul Poudel','','Sourabh Sareen'],
  ['Navi Mumbai','S1','Harshith S','','Sampada Pawar','','Vidya Jadhav'],
  ['Pune','S1','Adinath Munde','','Rahul Poudel','','Sourabh Sareen'],
  ['Pune','S1','Buddhabhushan Wakode','Hitesh Choudhary','Rahul Poudel','','Sourabh Sareen'], // 2026-10-13 HR Live: under new A1 Hitesh Choudhary (role change 2026-10-09)
  ['Commercial','S3','Aarya Sadanam','Manisha rathod','','Snehil Chhimwal','Neha Mishra'], // 2026-10-13 (confirmed by the user): reports to Manisha rathod -> Snehil Chhimwal; Neha Mishra stays in cc via EXTRA_CC_FOR_RM_
  ['Loan','BDM','Mohammad Azaz Izhar Ansari','','','','Mayur Panjari'],
  ['Loan','Executive','Priyanka Shede','Zahid Shaikh','','','Mayur Panjari'],
  ['Bangalore','S1','Vijay Kumar E','Rahan Khan','','Romen Singh','Mukesh Mishra'],
  ['Thane','S1','Riyan Jamadar','Mayuresh Jadhav','','','Bipin More'], // 2026-10-19 (confirmed by the user): TM Sanket Yadav left -- now under A1 Mayuresh Jadhav (pinned in RMSYNC_PINNED_OVERRIDES_ until HR Live shows it)
  ['Loan','Executive','Mohd Ali Khan','Zahid Shaikh','','','Mayur Panjari'],
  // Mohd Ali Abdul Gaffar, added 2026-10-03 per the user directly, naming
  // the full current loan-BDM roster -- a distinct person from "Mohd Ali
  // Khan" directly above (different surname), zero current leads of his
  // own so no data to infer a role/tl from; role 'BDM' + direct ch (no
  // tl) matches the shape of the other blank-chain BDM rows (Swapnil B
  // Bhosale, Yogesh Choudhari, Angad Yadav, Husen Shaikh, Krishna Nayak)
  // rather than the tl:'Zahid Shaikh' Executive shape. Same reasoning as
  // the Pre Sales team addition -- closes a gap before it has a chance to
  // cause a real "no recipient" miss, not in response to one yet.
  ['Central','S1','Shreyang Chudasama','Prajwal Shetty','Akash A Ugale','','Sanjyota Bhosale'], // 2026-11-11 HR Live: now under Prajwal Shetty (HR Live)
  ['Pune','S1','Priyangshu Dey','','Ayaz Bagwan','','Sourabh Sareen'],
  ['Pune','S1','Vijay Kshirsagar','Hitesh Choudhary','Rahul Poudel','','Sourabh Sareen'], // 2026-10-13 HR Live: under new A1 Hitesh Choudhary (role change 2026-10-09)
  ['Pune','S1','Pranav Mhatale','','Ayaz Bagwan','','Sourabh Sareen'], // renamed 2026-09-09 from "Pranav Vilas Mhatale" per the fresher HR Live export -- same person, same chain
  ['Leadership','Commercial Head','Neha Mishra','','','',''],
  ['Leadership','Cluster Head','Mukesh Mishra','','','',''],
  // Shitij Kaushal, added 2026-09-17 as Vidya Jadhav's (Navi Mumbai) and
  // Bipin More's (Thane) manager -- see their own rows above, both now
  // carry ch:'Shitij Kaushal'. Role is 'Leadership' per the user directly
  // (not 'Commercial Head' -- an earlier guess, corrected same day).
  // 'Leadership' is not in TOP_OF_ORG_ROLES_, so isTopOfOrgRole_ would
  // return false for him -- harmless here since he's only ever a
  // manager/Cc target, never himself a flagged RM with a blank chain to
  // self-alert on.
  ['Leadership','Leadership','Shitij Kaushal','','','',''],
  ['HNI','S1','Mohd Shaikh','','','','Abhhijjit Gandhii'], // confirmed by the user 2026-10-13 -- leads-sheet alias of "Mohd Faizan Shaikh"
  // 3 more alias rows, found 2026-08-31 via a real "Leads Not Sent" ops
  // report — same pattern as the 4 above (the leads sheet's own RM column
  // spells these differently than the HR export does), just not
  // previously known/reported until they actually caused a no-recipient
  // failure.
  ['Central','A1','Akash Ugale','','','','Sanjyota Bhosale'], // leads sheet drops the middle "A" — real row: "Akash A Ugale"
  ['Hyderabad','S1','Peddapally Shivaji','','','Rahul Attada','Mukesh Mishra'], // 2026-11-13: Zoya Fathima left (user + HR Live) -- team moved to RH Rahul Attada; CH Mukesh Mishra
  ['Pune','S1','Shaikh Wasim Shaikh Harun','Omkar Ghate','Ayaz Bagwan','','Sourabh Sareen'], // leads sheet uses the full "<given> <father's name>" form — real row: "Wasim Shaikh"
  // 2 more, found via auditUnresolvedRmsNow's first real run (2026-08-31).
  ['Pune','City Lead','Sourabh Sareen Pnl','','','',''], // leads sheet appends " Pnl" (P&L) — real row: "Sourabh Sareen"
  ['Leadership','Cluster Head','Mukesh Mishra Admin','','','',''], // confirmed by the user 2026-10-13 -- leads-sheet alias of "Mukesh Mishra" (same person; email resolves via the RmHierarchy.private.gs alias row)
  ['Loan','BDM','Mohmmad Azaz Izhar Anasair','','','','Mayur Panjari'], // leads sheet misspells both names — real row: "Mohammad Azaz Izhar Ansari"
  // Confirmed by the user directly (not a guess) — same person as "Kavya B R".
  // Confirmed by the user directly (not a guess) — same person as "Nikhil Goud".
  // Confirmed by the user directly (2026-09-16, corrected 2026-09-21 --
  // the full leads-sheet string is "Mamtaben S 1 Account", not "Mamtaben
  // S 1") — same person as "Mamtaben Sosa" (leads sheet drops the surname
  // and appends "S 1 Account", her band + "Account").
  ['Thane','S1','Mamtaben S 1 Account','Amit Upadhyay','','','Bipin More'],
  // 3 new hires, found 2026-09-09 via a fresher HR Live export (231-person
  // roster vs. the 2026-08-31 export's; same "regenerate when the roster
  // changes meaningfully" process this file's own header documents).
  ['Thane','S1','Ayesha Shaikh','','','Swapnil Gowalkar','Bipin More'],
  // AUTO-REFRESH 2026-09-22 from HR Live  - Sheet1 (2).csv: new joiners, single-manager resolution (see test/refresh-rm-hierarchy.py)
  ['Pune','S1','Jay Renavikar','Nayan Pabale','Rahul Poudel','','Sourabh Sareen'], // 2026-11-16: A1 Nayan Pabale (CRM + HR Live)
  ['Sourcing - Pune','S3','Pranali Dalavi','','Yash Kalal','','Sourabh Sareen'],
  // AUTO-REFRESH 2026-09-22 from HR Live  - Sheet1 (2).csv: new joiners, single-manager resolution (see test/refresh-rm-hierarchy.py)
  ['Hyderabad','S1','Chandrababu Seenathur','','','Rahul Attada','Mukesh Mishra'], // 2026-11-13: Zoya Fathima left (user + HR Live) -- team moved to RH Rahul Attada; CH Mukesh Mishra
  // AUTO-REFRESH 2026-09-29 from HR Live  - Sheet1 (4).csv: new joiners, single-manager resolution (see test/refresh-rm-hierarchy.py)
  ['Central','S1','Ajay Gupta','','Sanket Patil','Rajkumar Ombase','Sanjyota Bhosale'], // 2026-10-13 HR Live: under new TM Sanket Patil
  ['Thane','S1','Pratik Singh','','','','Bipin More'],
  ['Central','S1','Shruti Sharma','','Sanket Patil','Rajkumar Ombase','Sanjyota Bhosale'], // 2026-10-13 HR Live: under new TM Sanket Patil
  // Dhiraj Chhoda, Vishal Chavan, Chandni Khatoon, Pranav Deshmukh, Darshana Javeri, Amit Dere left the company,
  // confirmed by the user 2026-09-30 (last seen in the 2026-09-21/23 HR export, absent from 2026-09-29's) -- same
  // handling as Prathamesh A Pande/Mukesh Yadav above -- rows removed. None had direct reports (all S1/S3, no one's
  // own tl/rh/ch pointed at them), so no downstream reassignment needed. Dhiraj Chhoda had 1 open lead, Darshana
  // Javeri had 68 (62 Suspect) at removal time -- their leads are unaffected by this hierarchy change; a lead still
  // naming a departed RM keeps routing safely to the region's fallback recipient (Region_Recipients/CH backstop,
  // EmailInfra.gs), it does not silently drop.
  // Also removed 2026-09-30, same reasoning: 8 rows stale since the 2026-09-21 refresh already found them absent
  // (Vivek Yadav's own row even said so at the time, see its former comment) and this 2026-09-29 refresh confirms
  // it again -- Purvesh Ugawekar, Mustakim Sayyad, Akshay Kakade, Ritik Minekar, Vivek Yadav, Saurabh Pacharne,
  // Shresth Bhuwania, and Nikhil Goud (whose full HR name is Nikhil Shamakuri Goud, per the user -- the separate
  // "Shamakuri Goud" row was a partial-name duplicate of this SAME person, not an independent RM, removed too).
  // Checked: none of these 9 are referenced as anyone else's tl/tm/rh/ch. All had zero leads currently assigned.
  // RESOLVED 2026-10-13: the user confirmed Kavya Gowda is an alias of "Kavya B R" (see her row above).
  // Original note: Kavya Gowda (Bangalore) is a DIFFERENT open question, deliberately NOT touched here -- she never matches any
  // of 5 HR exports going back to 2026-08-31 by name at all (unlike the above, never even a stale prior match), yet
  // she has 51 real leads (36 still Suspect) in the live leads tab right now -- needs a direct check with HR/the
  // region, not a mechanical "absent from export = departed" call the way the rest of this batch was.
  // Pre Sales team, added 2026-10-01 per the user directly -- not from any HR export (a small distinct team the
  // regular roster refresh doesn't cover, same bespoke-but-real status as the Loan/Sourcing - Pune overrides
  // higher up). Snehil Chhimwal is the team's reporting manager; Rajesh Muni and Manisha rathod are his two direct
  // reports, each with their own reports below them. This also closes a real gap this same investigation found:
  // all 7 of these names carried real live leads (25-498 each) with literally no RM_Hierarchy row at all, so any
  // SLA-issue email for them was silently falling all the way back to the generic region recipient.
  ['Pre Sales','City Lead','Snehil Chhimwal','','','',''],
  ['Pre Sales','City Lead','Snehil chhimwal 1','','','',''], // 2026-12-07 (user): CRM holding account of Snehil Chhimwal - same person, see SAME_PERSON_AS_
  ['Pre Sales','A1','Rajesh Muni','','','Snehil Chhimwal',''],
  ['Pre Sales','A1','Manisha rathod','','','Snehil Chhimwal',''],
  ['Pre Sales','S1','Jagruti Borude','Rajesh Muni','','Snehil Chhimwal',''],
  ['Pre Sales','S1','Nishant Lambe','Rajesh Muni','','Snehil Chhimwal',''],
  ['Pre Sales','S1','Shivani Pathak','Rajesh Muni','','Snehil Chhimwal',''],
  ['Pre Sales','S1','Shivani Pathak Nri','Rajesh Muni','','Snehil Chhimwal',''], // 2026-12-07 (user): leads-sheet alias of Shivani Pathak (same person)
  ['Pre Sales','S1','Suresh Rajoriya','Manisha rathod','','Snehil Chhimwal',''],
  ['Pre Sales','S1','Priya Chaubey','Manisha rathod','','Snehil Chhimwal',''],
  // A THIRD spelling of Mohammad Azaz Izhar Ansari, found live in the leads sheet 2026-10-01 -- distinct from both
  // existing rows above (the real "Mohammad Azaz Izhar Ansari" and the earlier-known alias "Mohmmad Azaz Izhar
  // Anasair") -- same person, same resolved chain, confirmed by the user directly.
  ['Loan','BDM','Mohmmad Azaz izhar ansari','','','','Mayur Panjari'],
  // Pratapkumar Yadav, Sonam Dubey, Saravash Upadhyay (Western), Adil Shaikh (HNI) and Narayan Dhimar (Loan) left
  // the company, confirmed by the user 2026-10-13 (absent from every HR export since 2026-09-29) -- rows removed.
  // None was anyone's tl/tm/rh/ch. Vemula Ajay (Hyderabad A1) also left (absent from HR Live 2026-10-13, confirmed
  // by the user) -- row removed and all his reports moved straight under Zoya Fathima.
  // Jitendra Phulwaria (Navi Mumbai S1), Atharva Belose (Harbour S1) and his leads-sheet alias row "Atharva P Belose"
  // left the company, confirmed by the user 2026-10-16 off the nightly HR-sync report's POSSIBLE LEAVERS list -- rows
  // removed here (so a rebuild can't restore them) and from the LIVE tab by removeRmHierarchyLeaversNow()
  // (RmHierarchySync.gs). None was anyone's tl/tm/rh/ch.
  // AUTO-REFRESH 2026-10-13 from the live HR roster sheet: new joiners, single-manager resolution (see test/refresh-rm-hierarchy.py)
  ['Thane','S1','Asgar Sayyed','','','Swapnil Gowalkar','Bipin More'],
  ['Bangalore','S1','Balamurali Sivakumar','','','Romen Singh','Mukesh Mishra'], // 2026-11-13 (user-confirmed): reports to RH Romen Singh, Bangalore (HR Live still shows Rahul Attada, Hyderabad)
  ['HNI','S1','Bhanu Singh','','','','Abhhijjit Gandhii'], // 2026-12-05 HR Live: A1 Pritesh Shankhat left (user-confirmed) - now reports directly to CH Abhhijjit Gandhii
  ['NRI','S1','Shantanu Patil','','','','Mukesh Mishra'], // 2026-12-05 new joiner (HR Live H6602, chain blank there): user - reports to Saurabh Mishra and Mukesh Mishra; Saurabh Mishra is Leadership (LEADERSHIP_NAMES_, cc'd on every email), so CH = Mukesh Mishra
  ['Central','S1','Danish Shaikh','Prajwal Shetty','Akash A Ugale','','Sanjyota Bhosale'], // HR spells it "Akash A ugale"; 2026-11-11 HR Live: now under Prajwal Shetty (HR Live)
  ['Thane','S1','Diksha Bhosle','Ganesh Saroj','','Swapnil Gowalkar','Bipin More'],
  ['Pune','A1','Hitesh Choudhary','','Rahul Poudel','','Sourabh Sareen'],
  ['Pune','S1','Jay Renaviker','Nayan Pabale','Rahul Poudel','','Sourabh Sareen'], // HR Live's 2026-10-13 spelling -- same person as the "Jay Renavikar" row above, kept so either spelling resolves
  ['Thane','A1','Mayuresh Jadhav','','','','Bipin More'],
  ['Bangalore','S1','Nikhil Bagri','Mainuddin T','','Romen Singh',''],
  ['Bangalore','S1','Harshad R','Sangam S','','Romen Singh','Mukesh Mishra'], // 2026-12-10 HR Live (H6627): new joiner under Sangam S; pinned in RMSYNC_PINNED_OVERRIDES_
  ['Thane','S1','Reshma Shaikh','Mayuresh Jadhav','','','Bipin More'], // 2026-11-11 HR Live: now under A1 Mayuresh Jadhav (HR Live)
  ['HNI','S1','Rishav Sharma','','','','Abhhijjit Gandhii'],
  ['Loan','BDM','Sanjay Verma','','','','Mayur Panjari'], // 2026-10-13: Loan team under Mayur Panjari (confirmed by the user; HR's team column said Thane)
  ['Central','TM','Sanket Patil','','','Rajkumar Ombase','Sanjyota Bhosale'],
  ['Central','S1','Suryapratap Singh','','Sanket Patil','Rajkumar Ombase','Sanjyota Bhosale'],
  ['Central','S1','Ajay Boharde','','Sanket Patil','Rajkumar Ombase','Sanjyota Bhosale'], // 2026-10-19 HR sync (H6585): new joiner, already added to the live tab by the nightly sync
  ['Central','S1','Vishal Singh','','Sanket Patil','Rajkumar Ombase','Sanjyota Bhosale'],
  ['Pune','S1','Rushikesh Nigade','Hitesh Choudhary','Rahul Poudel','','Sourabh Sareen'], // 2026-10-13: added by hand -- the refresh script couldn't resolve tl until Hitesh Choudhary's own row existed
];

// Case/whitespace-normalized name — used to match a person's name in
// RM_HIERARCHY_RAW_ against RmHierarchy.private.gs's separately-exported
// email table (two independently exported files with no shared ID, so
// name text is the only link between them, and the two spell some names
// slightly differently: case, extra spaces, a trailing period).
function normPersonName_(name) {
  // 2026-12-05: strip trailing dots AND the spaces before them ("Jugnu ." in the leads sheet must match the "Jugnu" row; the old
  // /\.$/ left "jugnu " with a trailing space, so his leads went to the Unmatched backstop).
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[\s.]+$/, '');
}

// RmHierarchy.private.gs — a companion Apps Script file, deliberately NOT
// committed to this PUBLIC repo (it embeds real employee email addresses;
// see its own header) — defines EMPLOYEE_EMAIL_BY_NAME_RAW_, nothing else.
// Guarded with typeof so this file works standalone (every email just
// comes back blank, nothing throws) if that companion hasn't been added
// to the Apps Script project yet.
//
// The lookup table is built HERE, lazily, on first call — not at file-load
// time in either file. Apps Script evaluates each file's top-level code
// independently and does NOT guarantee one file's declarations exist yet
// when another file's top-level code runs — building this eagerly at load
// time (this file or RmHierarchy.private.gs) produced a real
// "ReferenceError: normPersonName_ is not defined" in production the
// first time this shipped, because RmHierarchy.private.gs's top-level
// code ran before this file's normPersonName_ existed. Deferring
// construction to the first actual FUNCTION CALL sidesteps that
// entirely — by the time any real Apps Script function runs (a trigger,
// a manual Run), every file has already finished loading.
let _employeeEmailLookupCache_ = null;
function lookupEmployeeEmail_(name) {
  if (typeof EMPLOYEE_EMAIL_BY_NAME_RAW_ === 'undefined') return '';
  if (!_employeeEmailLookupCache_) {
    _employeeEmailLookupCache_ = {};
    EMPLOYEE_EMAIL_BY_NAME_RAW_.forEach(function (r) { _employeeEmailLookupCache_[normPersonName_(r[0])] = r[1]; });
  }
  return _employeeEmailLookupCache_[normPersonName_(name)] || '';
}


/**
 * Maps RM_HIERARCHY_RAW_ into one row object per person. Unlike the old
 * org-chart source, this table is ALREADY resolved (see the file header's
 * "WHY THIS IS PRE-RESOLVED" section) — no chain-walking needed here, just
 * attach each person's email and default the manual-only fields (excluded/
 * note start blank; a human fills these in directly in the sheet, and
 * rebuildRmHierarchy preserves them across a refresh). Returns an array of
 * row objects; does not touch any sheet (pure function, easy to test in
 * isolation).
 */
function resolveRmHierarchy_() {
  return RM_HIERARCHY_RAW_.map(function (r) {
    const team = r[0], role = r[1], name = r[2], tl = r[3], tm = r[4], rh = r[5], ch = r[6];
    return {
      team: team, role: role, name: name,
      tl: tl, tm: tm, rh: rh, ch: ch,
      excluded: false,
      note: (tl || tm || rh || ch) ? '' : 'No manager on file for this person.',
      email: lookupEmployeeEmail_(name),
    };
  });
}

// Split into small, independently-retried steps (rather than one big
// withRetry_ around the whole create-and-fill sequence) so a transient
// "Service Spreadsheets timed out" on, say, the checkbox insertion doesn't
// force redoing the sheet creation and the ~270-row data write too — each
// step pays its own retry cost, not the whole sequence's. Real production
// hit exactly this on the heavier rebuildRmHierarchy() below; the same
// shape applies here for the same reason.
function ensureRmHierarchySheet_(ss) {
  const existing = withRetry_(function () { return ss.getSheetByName(RM_HIERARCHY_SHEET_); }, 'check for existing RM_Hierarchy');
  if (existing) return existing; // already set up — use rebuildRmHierarchy() to refresh from source

  const resolved = resolveRmHierarchy_();
  const headers = ['team', 'role', 'name', 'tl', 'tm', 'rh', 'ch', 'excluded', 'note', 'email'];
  const rows = resolved.map(function (p) {
    return [p.team, p.role, p.name, p.tl, p.tm, p.rh, p.ch, p.excluded, p.note, p.email];
  });

  const sheet = withRetry_(function () { return ss.insertSheet(RM_HIERARCHY_SHEET_); }, 'insert RM_Hierarchy');
  // A sheet just created by insertSheet() isn't always fully settled on
  // Google's end the instant the call returns — writing to it immediately
  // is exactly the pattern that kept producing "Service Spreadsheets timed
  // out" in production even with a widened retry budget. flush() forces
  // every pending change (including the insert itself) to actually commit
  // before the next operation starts, which is Google's own documented fix
  // for this class of issue.
  SpreadsheetApp.flush();
  withRetry_(function () {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }, 'write RM_Hierarchy header');
  withRetry_(function () { sheet.getRange(2, 1, rows.length, headers.length).setValues(rows); }, 'write RM_Hierarchy data rows');
  withRetry_(function () { sheet.getRange(2, 8, rows.length, 1).insertCheckboxes(); }, 'insert RM_Hierarchy checkboxes');
  return sheet;
}

/**
 * Rebuilds RM_Hierarchy from the current RM_HIERARCHY_RAW_ table (e.g.
 * after pasting in a fresh export), while PRESERVING every manual edit a
 * human made in the existing sheet — Excluded checkbox and Note, matched
 * by person name (case-insensitive). People no longer in the source table
 * are dropped.
 *
 * REFUSES TO RUN once the nightly HR sync (RmHierarchySync.gs) is applying changes (2026-10-08): from then on the LIVE tab, not
 * RM_HIERARCHY_RAW_, is the source of truth, and rebuilding from the embedded table would silently undo every synced change
 * (new joiners, manager moves). Run rebuildRmHierarchyForce() to override on purpose.
 */
function rebuildRmHierarchy(force) {
  if (force !== true && typeof rmHierarchySyncIsActiveGs_ === 'function' && rmHierarchySyncIsActiveGs_()) {
    Logger.log('rebuildRmHierarchy REFUSED: the nightly HR sync is applying changes to the live RM_Hierarchy tab, so rebuilding it from the embedded RM_HIERARCHY_RAW_ would undo them. ' +
      'Nothing was changed. If you really mean to rebuild from RM_HIERARCHY_RAW_, run rebuildRmHierarchyForce().');
    return;
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const headers = ['team', 'role', 'name', 'tl', 'tm', 'rh', 'ch', 'excluded', 'note', 'email'];

  const priorByName = {};
  withRetry_(function () {
    const sheet = ss.getSheetByName(RM_HIERARCHY_SHEET_);
    if (!sheet) return;
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return;
    // An older sheet (pre-HR-source layout) has more/fewer columns — read
    // whatever's there rather than assuming headers.length, so a missing
    // column just comes back undefined/blank instead of erroring. Anyone
    // rebuilding from that old layout loses their prior excluded/note/email
    // (the column positions genuinely changed), same one-time cost as any
    // schema change — not something a name-matched merge can paper over.
    const lastCol = Math.max(sheet.getLastColumn(), headers.length);
    sheet.getRange(2, 1, lastRow - 1, lastCol).getValues().forEach(function (row) {
      const name = String(row[2] || '').trim().toLowerCase();
      if (!name) return;
      priorByName[name] = { excluded: row[7], note: String(row[8] || ''), email: String(row[9] || '') };
    });
  }, 'read existing RM_Hierarchy before rebuild');

  const resolved = resolveRmHierarchy_();
  const rows = resolved.map(function (p) {
    const prior = priorByName[p.name.trim().toLowerCase()];
    // A human-entered note/email survives untouched; only fall back to
    // this script's own guess (or the Book7 auto-lookup, for email) when
    // there's no prior row for this person.
    const excluded = prior ? prior.excluded : p.excluded;
    const note = prior && prior.note ? prior.note : p.note;
    const email = prior && prior.email ? prior.email : p.email;
    return [p.team, p.role, p.name, p.tl, p.tm, p.rh, p.ch, excluded, note, email];
  });

  // Same reasoning as ensureRmHierarchySheet_ above: small independently-
  // retried steps instead of one withRetry_ around delete+recreate+write+
  // checkboxes, so a transient timeout on one step doesn't force redoing
  // everything before it. This is exactly what production hit: "rewrite
  // RM_Hierarchy" timing out on all 3 attempts because each attempt had to
  // redo the delete, the insert, AND the full ~270-row write before even
  // reaching the checkbox step.
  withRetry_(function () {
    const existing = ss.getSheetByName(RM_HIERARCHY_SHEET_);
    if (existing) ss.deleteSheet(existing);
  }, 'delete old RM_Hierarchy');
  SpreadsheetApp.flush(); // let the delete actually commit before recreating the same-named sheet
  const sheet = withRetry_(function () { return ss.insertSheet(RM_HIERARCHY_SHEET_); }, 'insert RM_Hierarchy');
  // See ensureRmHierarchySheet_'s identical comment — a freshly inserted
  // sheet isn't always immediately ready for a write; this is the step
  // that kept timing out in production even at 4 retry attempts.
  SpreadsheetApp.flush();
  withRetry_(function () {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }, 'write RM_Hierarchy header');
  withRetry_(function () { sheet.getRange(2, 1, rows.length, headers.length).setValues(rows); }, 'write RM_Hierarchy data rows');
  withRetry_(function () { sheet.getRange(2, 8, rows.length, 1).insertCheckboxes(); }, 'insert RM_Hierarchy checkboxes');

  ensureManagerDirectorySheetInternal_(ss, true);
  Logger.log('RM_Hierarchy rebuilt: ' + rows.length + ' people. Manager_Directory refreshed (emails preserved).');
  logPostRebuildCoverageAudit_(ss);
}

// Deliberate override of the refusal above — run from the editor when RM_HIERARCHY_RAW_ really should replace the live tab.
function rebuildRmHierarchyForce() { rebuildRmHierarchy(true); }

// Runs automatically at the end of every rebuildRmHierarchy() call. Folds
// the two OPS_CHECKLIST.md "RM hierarchy routing" items that say to run
// right after any RM-roster/org-chart change (auditUnresolvedRmsNow,
// auditManagerDirectoryEmailGapsNow) into the rebuild itself, instead of
// leaving them as a separate manual step someone has to remember to run
// afterward. Real motivating case: the 2026-10-01 Pre Sales team
// (Manisha rathod, Rajesh Muni, Jagruti Borude, Nishant Lambe, Shivani
// Pathak, Suresh Rajoriya, Priya Chaubey) had 25-498 real leads each --
// some genuinely Google Non-UTM/Search, so a real SLA-issue email WOULD
// have hit them -- with zero RM_Hierarchy row, for an unknown stretch of
// time. Both audits already existed and would have caught this the moment
// anyone ran them, but nothing forced that to happen as part of actually
// making the hierarchy change; the checklist step existed only in writing.
// Reuses the exact same tested `_` functions the standalone *Now()
// wrappers call (no reimplemented logic, so this can't drift from what a
// manual run would report) -- just always runs them, unconditionally, as
// part of the one action every RM_Hierarchy change already has to take.
//
// Each half is independently try/caught: rebuildRmHierarchy()'s actual
// job (writing the sheet) has ALREADY succeeded by the time this runs, so
// a problem here (e.g. the leads tab briefly unavailable, a read timeout)
// must never make the rebuild itself look like it failed — it only means
// this one coverage check couldn't complete, which gets logged honestly
// rather than thrown.
function logPostRebuildCoverageAudit_(ss) {
  try {
    const unresolved = auditUnresolvedRms_(ss);
    if (unresolved.length) {
      Logger.log('COVERAGE GAP: ' + unresolved.length + ' RM name(s) on open Google Non-UTM/Search lead(s) still do not resolve in RM_Hierarchy -- run auditUnresolvedRmsNow() for lead IDs and next steps:');
      unresolved.forEach(function (r) {
        Logger.log('  "' + r.name + '" -- ' + r.count + ' open lead(s)');
      });
    } else {
      Logger.log('Coverage check: every open Google Non-UTM/Search lead\'s RM resolves in RM_Hierarchy.');
    }
  } catch (e) {
    Logger.log('Coverage check (unresolved RMs) could not run: ' + e + ' -- run auditUnresolvedRmsNow() by hand to retry.');
  }

  try {
    const emailGaps = auditManagerDirectoryEmailGaps_(ss);
    if (emailGaps && emailGaps.length) {
      Logger.log('COVERAGE GAP: ' + emailGaps.length + ' manager(s) with real reports but no email in Manager_Directory -- run auditManagerDirectoryEmailGapsNow() for the full list, then fill in Manager_Directory directly.');
    } else if (emailGaps) {
      Logger.log('Coverage check: every manager with a real report has an email in Manager_Directory.');
    }
  } catch (e) {
    Logger.log('Coverage check (Manager_Directory email gaps) could not run: ' + e + ' -- run auditManagerDirectoryEmailGapsNow() by hand to retry.');
  }
}

// ONE-OFF DIAGNOSTIC — read-only, lists every row currently checked
// Excluded in RM_Hierarchy. resolveRmHierarchy_() itself always generates
// excluded: false (see its own comment) — rebuildRmHierarchy only ever
// preserves whatever was ALREADY in the sheet's Excluded column across a
// rebuild, by design, so it can carry forward a genuine manual choice.
// A row reading Excluded=true that nobody remembers checking is most
// likely a stale carry-over from the OLD org-chart-based hierarchy this
// file replaced, which used to auto-flag "dummy" rows this way — that
// mechanism doesn't exist in the current HR-based system at all, so
// there's no code path left that would set this to true on its own.
// Run this to see the full list before deciding whether to clear any of
// them (see clearAllRmHierarchyExclusionsNow below).
function listExcludedRmsNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(RM_HIERARCHY_SHEET_);
  if (!sheet) { Logger.log('RM_Hierarchy sheet not found.'); return; }
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) { Logger.log('RM_Hierarchy is empty.'); return; }

  const rows = withRetry_(function () { return sheet.getRange(2, 1, lastRow - 1, 10).getValues(); }, 'listExcludedRmsNow: read RM_Hierarchy');
  const excludedRows = [];
  rows.forEach(function (row, i) {
    if (row[7]) excludedRows.push({ rowNum: i + 2, name: row[2], team: row[0], role: row[1], note: row[8] });
  });

  Logger.log('RM_Hierarchy: ' + rows.length + ' total people, ' + excludedRows.length + ' currently marked Excluded.');
  excludedRows.forEach(function (r) {
    Logger.log('  Row ' + r.rowNum + ': ' + r.name + ' (' + r.team + ', ' + r.role + ')' + (r.note ? ' — note: ' + r.note : ''));
  });
  if (excludedRows.length) {
    Logger.log('If none of these were meant to be excluded, run clearAllRmHierarchyExclusionsNow to un-check all of them at once (or un-check individual boxes by hand in the sheet).');
  }
}

// ONE-OFF: un-checks Excluded for EVERY row in RM_Hierarchy — run this
// only after reviewing listExcludedRmsNow's output and confirming none of
// those exclusions were intentional. Clears the sheet's checkboxes
// directly; does not touch anything else (tl/tm/rh/ch/note/email are all
// left exactly as they are). Safe to run more than once — a row that's
// already un-excluded is simply left alone.
function clearAllRmHierarchyExclusionsNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(RM_HIERARCHY_SHEET_);
  if (!sheet) { Logger.log('RM_Hierarchy sheet not found.'); return; }
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) { Logger.log('RM_Hierarchy is empty.'); return; }

  const range = withRetry_(function () { return sheet.getRange(2, 8, lastRow - 1, 1); }, 'clearAllRmHierarchyExclusionsNow: read Excluded column');
  const values = range.getValues();
  let cleared = 0;
  const next = values.map(function (row) {
    if (row[0]) { cleared++; return [false]; }
    return row;
  });
  withRetry_(function () { range.setValues(next); }, 'clearAllRmHierarchyExclusionsNow: write cleared Excluded column');
  Logger.log('Cleared Excluded on ' + cleared + ' row(s) out of ' + values.length + ' total. Re-run listExcludedRmsNow to confirm the list is now empty, then re-run backfillTodaysOvernightLogRecipientsNow (OvernightEmailer.gs) to pick up the newly-resolvable RMs for today.');
}

/**
 * Manager_Directory email-gap scan — CHECKLIST-005 (2026-09-09). A manager
 * who resolves fine in RM_Hierarchy but has no email in Manager_Directory
 * doesn't show up as an "unresolved RM" anywhere — auditUnresolvedRms_
 * above only catches the RM side of the chain, not the manager side.
 * Instead, resolveRecipientEmailsForRegion_/resolveRecipientBucketsForRms_
 * silently fall back to the legacy Region_Recipients catch-all for every
 * RM reporting to that manager, and nothing currently surfaces that this
 * happened — the same class of silent-degrade risk auditUnresolvedRms_
 * exists to catch, just one hop further up the chain.
 *
 * Finds every manager with at least one real report
 * (people_reporting_up_to_them > 0, the column ensureManagerDirectorySheetInternal_
 * already writes) but a blank email cell. Run periodically, or right after
 * a fresh rebuildRmHierarchy()/setupRmHierarchy() — a rebuild only
 * PRESERVES emails already on file, it never fills a new manager's email
 * in on its own (see this file's own header, point 3).
 *
 * Pure(ish) — one read of Manager_Directory, no writes. Returns
 * [{ rowNum, name, roles, regions, reportCount }], sorted by sheet row
 * order. auditManagerDirectoryEmailGapsNow below is the console-callable
 * wrapper that logs this in a readable form — same split as
 * auditUnresolvedRms_/auditUnresolvedRmsNow above.
 */
function auditManagerDirectoryEmailGaps_(ss) {
  const sheet = ss.getSheetByName(MANAGER_DIRECTORY_SHEET_);
  if (!sheet) return null; // Manager_Directory not set up yet
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const rows = withRetry_(function () { return sheet.getRange(2, 1, lastRow - 1, 6).getValues(); }, 'auditManagerDirectoryEmailGaps_: read Manager_Directory');
  const gaps = [];
  rows.forEach(function (row, i) {
    const name = String(row[0] || '').trim();
    const email = String(row[3] || '').trim();
    const reportCount = Number(row[4]) || 0;
    if (name && reportCount > 0 && !email) {
      gaps.push({ rowNum: i + 2, name: name, roles: row[1], regions: row[2], reportCount: reportCount });
    }
  });
  return gaps;
}

// Console-callable wrapper (function dropdown -> Run) — logs
// auditManagerDirectoryEmailGaps_'s result in a readable form. See that
// function's own header for the full explanation of what this catches.
function auditManagerDirectoryEmailGapsNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const gaps = auditManagerDirectoryEmailGaps_(ss);
  if (gaps === null) { Logger.log('Manager_Directory sheet not found — run setupRmHierarchy first.'); return; }
  if (!gaps.length) {
    Logger.log('No email gaps — every manager with at least one real report has an email in Manager_Directory.');
    return;
  }
  Logger.log(gaps.length + ' manager(s) with real reports but NO email in Manager_Directory — every RM reporting to one of these is silently falling back to the legacy Region_Recipients catch-all instead of actually reaching this manager:');
  gaps.forEach(function (g) {
    Logger.log('  Row ' + g.rowNum + ': ' + g.name + ' (' + g.roles + ', ' + g.regions + ') — ' + g.reportCount + ' report(s) up to them, email column blank.');
  });
  Logger.log('Fill in the email column for each of these in Manager_Directory directly (a later rebuild preserves it from then on, same as any other manually-entered email).');
}

/**
 * Proactive coverage audit — scans every OPEN, google/Non-UTM-or-Search
 * lead (passesGoogleNonUtmSearchGs_ — the SAME scope gate both real email
 * scripts apply before ever needing RM resolution; a lead outside this
 * scope would never actually need routing in production, so it's not a
 * gap) in the current month's tab and returns every DISTINCT RM name that
 * does NOT resolve via lookupRmChain_ (the SAME lookup, including its
 * role-suffix-stripping fallback, a real send would actually use) —
 * either because the row is missing entirely, or found but hand-marked Excluded (which routes
 * nowhere just the same). A name matching LEADERSHIP_NAME_TO_EMAIL_ is
 * NOT a gap (that's the separate, already-working self-CH fallback for
 * senior leadership with no RM_Hierarchy row at all) and is excluded here.
 *
 * WHY THIS EXISTS: the "Leads Not Sent" ops report already catches every
 * one of these gaps, but only REACTIVELY — one lead at a time, only once
 * that lead happens to trip an SLA check and an automated send actually
 * fails. This instead surfaces every CURRENT gap in one pass, proactively
 * — added 2026-08-31 after a single ops report surfaced 3 name-spelling
 * gaps and one departed employee's unreassigned lead all at once. Running
 * this periodically (or right after any staff change) catches the same
 * class of issue before it ever reaches a real send.
 *
 * Doesn't attempt to auto-classify WHY a name doesn't resolve — that call
 * needs a human who knows the current roster. It does add one hint: does
 * this EXACT name string appear anywhere in EMPLOYEE_EMAIL_BY_NAME_RAW_
 * (the whole-company roster, not just this table's sales-track subset)?
 * A name absent from BOTH tables is almost certainly a departed employee
 * or a genuine spelling variant needing an alias row; a name present in
 * EMPLOYEE_EMAIL_BY_NAME_RAW_ under this EXACT spelling is a real current
 * employee just missing from the sales hierarchy specifically (unusual,
 * worth a closer look).
 *
 * Pure(ish) — one read of the leads tab plus loadRmHierarchyAndEmails_, no
 * writes. Returns [{ name, count, leadIds, inCompanyRoster }], sorted by
 * name (leadIds capped at 20 per name; count is always the true total).
 * auditUnresolvedRmsNow below is the console-callable wrapper that logs
 * this in a readable form.
 */
function auditUnresolvedRms_(ss) {
  const tabName = resolveTabName_(ss);
  const src = ss.getSheetByName(tabName);
  if (!src) throw new Error('auditUnresolvedRms_: tab "' + tabName + '" not found.');
  const lastRow = src.getLastRow();
  const lastCol = src.getLastColumn();
  if (lastRow < 3) return [];

  const headerRow = src.getRange(2, 1, 1, lastCol).getValues()[0];
  const colIndex = buildColIndex_(headerRow);
  const dataRows = src.getRange(3, 1, lastRow - 2, lastCol).getValues();
  const data = loadRmHierarchyAndEmails_(ss);

  const byName = {};
  dataRows.forEach(function (row) {
    const leadId = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    if (!leadId) return;
    // Same scope gate BOTH real email scripts apply before ever needing
    // RM resolution (AllIssuesEmailer.gs, OvernightEmailer.gs) — without
    // this, a lead from a genuinely different source (e.g. Magnet's own
    // separate lead flow) that would NEVER actually reach RM resolution
    // in production gets reported here as if it were a real gap. Real
    // production case this fixes: a first version of this audit (before
    // this gate existed) flagged several Magnet-team names with dozens of
    // "unresolved" leads each — all non-Google leads that never needed
    // routing in the first place, drowning out the small number of
    // genuine gaps in the same report.
    if (!passesGoogleNonUtmSearchGs_(getVal_(row, colIndex, 'group_source'), getVal_(row, colIndex, 'source_bucket'))) return;
    const stage = String(getVal_(row, colIndex, 'current_stage') || '').trim();
    const closingReason = getVal_(row, colIndex, 'closing_reason');
    const leadClosingReason = getVal_(row, colIndex, 'lead_closing_reason');
    if (!isOpenLead_(stage, closingReason, leadClosingReason)) return; // closed leads don't need routing
    const rmName = String(getVal_(row, colIndex, 'RM') || '').trim();
    if (!rmName) return;
    if (leadershipEmailByNameGs_(rmName)) return; // self-CH fallback works fine without a row
    if (isFutworkRmNameGs_(rmName)) return; // routed to the Futwork bucket, never through RM_Hierarchy
    if (!byName[rmName]) byName[rmName] = { count: 0, leadIds: [] };
    byName[rmName].count++;
    if (byName[rmName].leadIds.length < 20) byName[rmName].leadIds.push(leadId);
  });

  // 2026-12-11 (backstop plan, part 2): judged by the SAME resolver the emails use (resolveRecipientBucketsForRms_), so every
  // reason a lead would land in the "Unmatched RMs" email is caught - not only "no row" / "Excluded" as before, also "no
  // manager on record" and "the manager has no email in Manager_Directory". `reason` says which.
  const names = Object.keys(byName);
  if (!names.length) return [];
  const reasonByName = {};
  resolveRecipientBucketsForRms_(ss, names, data).unresolved.forEach(function (u) { reasonByName[u.rmName] = u.reason; });
  return names.filter(function (name) { return Object.prototype.hasOwnProperty.call(reasonByName, name); }).sort().map(function (name) {
    const inCompanyRoster = typeof EMPLOYEE_EMAIL_BY_NAME_RAW_ !== 'undefined' &&
      EMPLOYEE_EMAIL_BY_NAME_RAW_.some(function (r) { return r[0] === name; });
    return { name: name, count: byName[name].count, leadIds: byName[name].leadIds, inCompanyRoster: inCompanyRoster, reason: reasonByName[name] };
  });
}

// Console-callable wrapper (function dropdown -> Run) — logs
// auditUnresolvedRms_'s result in a readable form. See that function's
// own header for the full explanation of what this catches and why.
function auditUnresolvedRmsNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const results = auditUnresolvedRms_(ss);
  if (!results.length) {
    Logger.log('No unresolved RM names found among currently open leads — every open lead\'s RM resolves in RM_Hierarchy.');
    return;
  }

  Logger.log(results.length + ' distinct RM name(s) on OPEN leads do not resolve in RM_Hierarchy:');
  results.forEach(function (r) {
    const hint = r.inCompanyRoster
      ? 'exact name IS in the company email roster — a current employee, just missing from RM_Hierarchy\'s sales-track table specifically'
      : 'exact name is NOT in the company email roster either — likely departed, or a spelling variant needing an alias row';
    const more = r.count > r.leadIds.length ? (' (+' + (r.count - r.leadIds.length) + ' more)') : '';
    Logger.log('  "' + r.name + '" — ' + r.count + ' open lead(s): ' + r.leadIds.join(', ') + more + ' - ' + r.reason + '  [' + hint + ']');
  });
  Logger.log('For each: either add a name-variant alias row to RM_HIERARCHY_RAW_ (if this is a real employee spelled differently on the leads sheet) and run rebuildRmHierarchy(), or reassign these leads to their current owner in the sheet (if the person has left).');
}

// 2026-12-11 (backstop plan, part 2): the same check, run on its own before the 17:00 report (from the 16:30 cycle-report job)
// and after the nightly HR sync, so a name that would land in the "Unmatched RMs (backstop)" email is fixed BEFORE it does.
// Silent when every open lead's RM reaches a manager; otherwise ONE plain ops email (to the ops address, no Cc) with each name,
// its open leads, why it does not resolve, and how to fix it. Fail-soft: never throws into the job that calls it.
// Returns the audit result, or null when the check itself could not run.
function warnUnmatchedRmsGs_(ss, when) {
  let results;
  try {
    results = auditUnresolvedRms_(ss);
  } catch (e) {
    Logger.log('Unmatched-RM check (' + when + ') could not run - nothing sent: ' + e);
    return null;
  }
  if (!results.length) {
    Logger.log('Unmatched-RM check (' + when + '): every open lead\'s RM reaches a manager - nothing to send.');
    return results;
  }
  const lines = unmatchedRmWarningLinesGs_(results, when);
  try {
    sendOpsAlertNowGs_('Unmatched RMs: ' + results.length + ' name(s) would go to the backstop email (' + when + ')', lines);
  } catch (e) {
    Logger.log('Unmatched-RM warning not sent: ' + e + '\n' + lines.join('\n'));
  }
  return results;
}

// The warning's body. Pure.
function unmatchedRmWarningLinesGs_(results, when) {
  const lines = [results.length + ' RM name(s) on open Google leads do not reach a manager (' + when + '). Their leads go to the',
    '"Unmatched RMs (backstop)" email instead of their manager\'s.', ''];
  results.forEach(function (r) {
    const more = r.count > r.leadIds.length ? (' (+' + (r.count - r.leadIds.length) + ' more)') : '';
    lines.push('* "' + r.name + '" - ' + r.count + ' open lead(s): ' + r.leadIds.join(', ') + more);
    lines.push('    Why: ' + r.reason + '.');
    lines.push('    ' + (r.inCompanyRoster ? 'This exact name is in the company email roster (a current employee).'
      : 'This exact name is not in the company email roster (a spelling variant, a new joiner, or someone who left).'));
  });
  lines.push('', 'How to fix:',
    '- A spelling variant of a current person: add an alias pin (add: true, same chain) in RMSYNC_PINNED_OVERRIDES_ and run applyRmHierarchyReassignmentsNow.',
    '- A new joiner the nightly sync could not place: the same, with their own chain from HR Live.',
    '- Someone who left: reassign their leads in the CRM.',
    '- "no email in Manager_Directory": fill in that manager\'s email there.',
    '',
    'Fixed before 17:00, the 17:00 report routes them correctly. Fixed later, tomorrow\'s 10:00 follow-up still moves their',
    'leads to the right manager (the backstop re-route). Run auditUnresolvedRmsNow to check again after a fix.');
  return lines;
}

// Same small-independently-retried-steps shape as ensureRmHierarchySheet_/
// rebuildRmHierarchy above, for the same reason — one big withRetry_ around
// delete+recreate+write makes every retry redo the whole thing.
function ensureManagerDirectorySheetInternal_(ss, forceRefresh) {
  const existing = withRetry_(function () { return ss.getSheetByName(MANAGER_DIRECTORY_SHEET_); }, 'check for existing Manager_Directory');
  if (existing && !forceRefresh) return existing;

  const priorEmails = {};
  if (existing) {
    withRetry_(function () {
      const lastRow = existing.getLastRow();
      if (lastRow < 2) return;
      existing.getRange(2, 1, lastRow - 1, 4).getValues().forEach(function (row) {
        const name = String(row[0] || '').trim().toLowerCase();
        const email = String(row[3] || '').trim();
        if (name && email) priorEmails[name] = email;
      });
    }, 'read existing Manager_Directory emails');
  }

  const resolved = resolveRmHierarchy_();
  const byManager = {}; // lowercased name -> {name, roles:Set, regions:Set, reportCount}
  function record(name, role, region) {
    if (!name) return;
    const key = name.trim().toLowerCase();
    if (!byManager[key]) byManager[key] = { name: name.trim(), roles: new Set(), regions: new Set(), reportCount: 0 };
    byManager[key].roles.add(role);
    byManager[key].regions.add(region);
    byManager[key].reportCount++;
  }
  resolved.forEach(function (p) {
    if (p.excluded) return; // hand-flagged rows don't create a manager-directory entry on their own
    if (p.tl) record(p.tl, 'TL', p.team);
    if (p.tm) record(p.tm, 'TM', p.team);
    if (p.rh) record(p.rh, 'RH', p.team);
    if (p.ch) record(p.ch, 'CH', p.team);
  });

  const names = Object.keys(byManager).sort();
  const rows = names.map(function (key) {
    const m = byManager[key];
    // A human-entered email (however it got there) always wins over the
    // HR-export auto-lookup — never overwrite what someone already typed in.
    const priorEmail = priorEmails[key] || '';
    const autoEmail = lookupEmployeeEmail_(m.name);
    const email = priorEmail || autoEmail;
    const emailSource = priorEmail ? 'manual' : (autoEmail ? 'HR export auto-match' : '');
    return [m.name, Array.from(m.roles).sort().join(', '), Array.from(m.regions).sort().join(', '), email, m.reportCount, emailSource];
  });

  if (existing) {
    withRetry_(function () { ss.deleteSheet(existing); }, 'delete old Manager_Directory');
    SpreadsheetApp.flush(); // let the delete actually commit before recreating the same-named sheet
  }
  const sheet = withRetry_(function () { return ss.insertSheet(MANAGER_DIRECTORY_SHEET_); }, 'insert Manager_Directory');
  // See ensureRmHierarchySheet_'s identical comment — a freshly inserted
  // sheet isn't always immediately ready for a write.
  SpreadsheetApp.flush();
  withRetry_(function () {
    sheet.getRange(1, 1, 1, 6).setValues([['manager_name', 'roles', 'regions', 'email', 'people_reporting_up_to_them', 'email_source']]);
    sheet.setFrozenRows(1);
  }, 'write Manager_Directory header');
  if (rows.length) withRetry_(function () { sheet.getRange(2, 1, rows.length, 6).setValues(rows); }, 'write Manager_Directory data rows');
  return sheet;
}

function ensureManagerDirectorySheet_(ss) {
  return ensureManagerDirectorySheetInternal_(ss, false);
}

/**
 * Reads RM_Hierarchy + Manager_Directory back from the sheets (the live,
 * human-editable source of truth — not the embedded RM_HIERARCHY_RAW_
 * table directly) into: { byRmNameLower: {tl, tm, rh, ch, excluded},
 * emailByManagerNameLower: string }. Used by OvernightEmailer.gs to
 * resolve recipients at send time.
 */
function loadRmHierarchyAndEmails_(ss) {
  ensureRmHierarchySheet_(ss);
  ensureManagerDirectorySheet_(ss);
  return withRetry_(function () {
    const hierarchySheet = ss.getSheetByName(RM_HIERARCHY_SHEET_);
    const hLastRow = hierarchySheet.getLastRow();
    const byRmNameLower = {};
    if (hLastRow >= 2) {
      hierarchySheet.getRange(2, 1, hLastRow - 1, 10).getValues().forEach(function (row) {
        const name = String(row[2] || '').trim();
        if (!name) return;
        byRmNameLower[name.toLowerCase()] = {
          team: String(row[0] || '').trim(), // 2026-11-16: read by the RM-performance Pre Sales split (DailyRmIssueLog.gs)
          role: String(row[1] || '').trim(),
          tl: String(row[3] || '').trim(), tm: String(row[4] || '').trim(),
          rh: String(row[5] || '').trim(), ch: String(row[6] || '').trim(),
          excluded: !!row[7],
          email: String(row[9] || '').trim(), // the row's own resolved address (rebuildRmHierarchy) - the self-holding fallback below
        };
      });
    }

    const directorySheet = ss.getSheetByName(MANAGER_DIRECTORY_SHEET_);
    const dLastRow = directorySheet.getLastRow();
    const emailByManagerNameLower = {};
    if (dLastRow >= 2) {
      directorySheet.getRange(2, 1, dLastRow - 1, 4).getValues().forEach(function (row) {
        const name = String(row[0] || '').trim().toLowerCase();
        const email = String(row[3] || '').trim();
        if (name && email) emailByManagerNameLower[name] = email;
      });
    }

    return { byRmNameLower: byRmNameLower, emailByManagerNameLower: emailByManagerNameLower };
  }, 'loadRmHierarchyAndEmails_');
}

// Two leadership addresses that go on every overnight/summary issue email
// regardless of region or RM — not derived from the hierarchy data at all,
// just a fixed business requirement layered on top of it. `let`, not
// `const` — Tests_Mocks.gs reassigns this (and restores it) for the
// duration of a test run so tests never send a real leadership address;
// nothing in real production code ever reassigns it.
//
// Changed 2026-10-07 (email audit P13 / F24): this repository is public, so the two addresses are no longer literals here — the
// NAMES are, and each address is looked up from the git-ignored private employee table (RmHierarchy.private.gs, lookupEmployeeEmail_)
// when it is needed (never at load time). `null` (the real setting) means "look them up"; a test assigns an array (e.g. [])
// and restores it. Read through alwaysCcEmailsGs_() / leadershipEmailByNameGs_(), never the variables. A name with no row in
// the private table is SKIPPED (no Cc for them) and reported by EmailInfra.gs's emailConfigProblemsGs_ / the hourly watchdog.
const LEADERSHIP_NAMES_ = ['Ashish Kukreja', 'Saurabh Mishra'];
let ALWAYS_CC_EMAILS_ = null;
function alwaysCcEmailsGs_() {
  if (Array.isArray(ALWAYS_CC_EMAILS_)) return ALWAYS_CC_EMAILS_;
  return LEADERSHIP_NAMES_.map(resolvedEmailForNameGs_).filter(Boolean);
}
// Name -> email for that same senior leadership, keyed lowercase — needed
// separately from ALWAYS_CC_EMAILS_ (which only has the emails) because
// resolveRecipientBucketsForRms_ below needs to recognize one of THEM
// personally holding a lead by NAME. Deliberately NOT looked up via
// Manager_Directory: that sheet only ever records a name that appears AS
// someone else's tl/tm/rh/ch reference (see
// ensureManagerDirectorySheetInternal_'s own `record()` calls) — since
// nobody's ch/rh/tm/tl field ever names the CEO (they're above even the
// CH tier), Ashish Kukreja can never get an entry there no matter how
// the sheet is rebuilt. Kept in sync with ALWAYS_CC_EMAILS_. `let`, same
// test-overridability reason as ALWAYS_CC_EMAILS_ above.
// `null` = look each LEADERSHIP_NAMES_ entry up in the private employee table (see ALWAYS_CC_EMAILS_ above); a test assigns an
// object keyed lowercase. Read through leadershipEmailByNameGs_().
let LEADERSHIP_NAME_TO_EMAIL_ = null;
function leadershipEmailByNameGs_(nameLower) {
  const key = String(nameLower || '').trim().toLowerCase();
  if (LEADERSHIP_NAME_TO_EMAIL_ && typeof LEADERSHIP_NAME_TO_EMAIL_ === 'object') return LEADERSHIP_NAME_TO_EMAIL_[key] || '';
  const match = LEADERSHIP_NAMES_.filter(function (n) { return n.toLowerCase() === key; })[0];
  return match ? resolvedEmailForNameGs_(match) : '';
}

// Rajesh Muni and Manisha rathod (Pre Sales team leads) — confirmed by the
// user directly 2026-10-01: their issue emails must go ONLY to them, cc'd
// ONLY to Snehil Chhimwal, never the standing leadership cc
// (ALWAYS_CC_EMAILS_) or anyone else their chain would otherwise pull in
// (rh/ch/tm — moot for these two today since both are blank, but the
// override is a hard replacement of ccSet, not a conditional skip, so it
// stays correct even if their own row ever grows an rh/ch later). Keyed
// lowercase to match resolveRecipientBucketsForRms_'s own bucket keys.
// Scope: the user asked this apply only to Google Non-UTM/Search leads —
// already true for free, not something this constant has to enforce
// itself, since resolveRecipientBucketsForRms_ has exactly two real
// callers (OvernightEmailer.gs, AllIssuesEmailer.gs) and BOTH gate every
// candidate lead through passesGoogleNonUtmSearchGs_ (EmailInfra.gs)
// before an RM name is ever collected to pass in here — confirmed
// 2026-10-03, no other .gs file sends a per-RM issue email at all
// (DailyRmIssueLog.gs's reportRmPerformanceNow only Logger.logs).
let RESTRICTED_CC_PRIMARY_NAMES_ = ['rajesh muni', 'manisha rathod'];

// Extra cc for one specific REPORTING RM, added on top of whatever cc their
// bucket ends up with -- including after RESTRICTED_CC_PRIMARY_NAMES_'s hard
// override, which is the point. Confirmed by the user directly 2026-10-13:
// Aarya Sadanam (Commercial) now reports to Manisha rathod -> Snehil
// Chhimwal, but Neha Mishra (Commercial Head) must stay in cc on her
// emails. Without this, Manisha's restricted cc would leave only Snehil.
// Emails are resolved per region, and Aarya is the only Commercial RM under
// Manisha, so this cc does not reach Manisha's Pre Sales reports' emails.
// Keyed lowercase RM name -> manager names (looked up like any other cc).
let EXTRA_CC_FOR_RM_ = { 'aarya sadanam': ['Neha Mishra'] };

// Loan team (Mayur Panjari's reports — CFG-054's 'Loan' region rows):
// confirmed by the user directly 2026-10-03 — a loan-team RM's issue
// email must go straight to Mayur Panjari, with NO cc at all (not even
// ALWAYS_CC_EMAILS_), scoped the same "already Google Non-UTM/Search
// only" way RESTRICTED_CC_PRIMARY_NAMES_ above is. Checked against the
// REPORTING RM's own chain.ch (not the resolved primary) — see the two
// call sites below for what that changes: a loan Executive whose row
// carries tl:'Zahid Shaikh' (the Loan team's own A1) now routes straight
// to Mayur Panjari instead of to Zahid Shaikh with Mayur Panjari only in
// cc; a loan BDM/Manager/A1 row (tl/tm/rh already blank, ch already the
// nearest tier) is unaffected — it already resolved to Mayur Panjari as
// primary before this existed, this just makes that explicit instead of
// incidental. Lowercased to match a chain's own ch field after trimming.
let LOAN_TEAM_CH_NAME_ = 'mayur panjari';


// A real allowlist of the genuine top-of-org labels actually used in
// RM_Hierarchy today (found by auditing every row whose own tl/tm/rh/ch
// are ALL blank) — used ONLY to judge the REPORTING RM's own role (are
// THEY personally at leadership/CH level, with nobody below them),
// never a resolved primary's role — a resolved primary is always a
// normal recipient regardless of tier now (see
// resolveRecipientBucketsForRms_ below). An unrecognized role does NOT
// match here, which is the safe direction: a genuinely new top-tier
// label would
// just stay unresolved (prompting a human to check it) rather than
// silently being treated as self-CH-alertable.
const TOP_OF_ORG_ROLES_ = ['cluster head', 'city lead', 'commercial head'];
// 2026-12-07 (user: "snehil chhimwal and snehil chhimwal 1 are same, combine the emails for both"): a top-of-org alias row whose
// leads must land in the SAME CH-level email as the named person (one email per run, regions combined), not a separate one under
// the alias's own name. Keyed by normPersonName_ of the alias; value = the person's own RM_Hierarchy / Manager_Directory name.
const SAME_PERSON_AS_ = { 'snehil chhimwal 1': 'Snehil Chhimwal' };
function isTopOfOrgRole_(role) {
  return TOP_OF_ORG_ROLES_.indexOf(String(role || '').trim().toLowerCase()) !== -1;
}

/**
 * For a set of RM names (whoever had overnight activity in one region),
 * groups them into one bucket PER DISTINCT primary recipient — never
 * combines multiple managers into one email. "To" must always name
 * exactly ONE person, so a region with 4 Team Leads produces 4 buckets
 * here, not 1 combined email with all 4 in To.
 *
 * Each bucket's primary recipient is the RM's own immediate manager,
 * whichever tier that actually is: Team Lead (A1), else TM, else RH,
 * else CH — falling further up the chain only when the nearer tier
 * doesn't exist for this specific person. A resolved primary landing on
 * a genuine Cluster/Commercial Head/City Lead is a NORMAL bucket like
 * any other now (per explicit correction) — e.g. Rahul Poudel/Ayaz
 * Bagwan (Pune TMs) personally holding a lead routes straight to their
 * own manager Sourabh Sareen (Pune's City Lead), the same as any other
 * TM's lead routing to their RH would. `chLevelRms` below is reserved
 * for a narrower, genuinely exceptional case: someone AT leadership or
 * CH/City-Lead level THEMSELVES personally holding the lead, with
 * nobody at all below them to route it through — see chLevelRms's own
 * comment just below. Business rule this implements explicitly: for
 * automated email purposes, every TM is
 * ALSO treated as an A1 (gets their own bucket) — EXCEPT a TM who already
 * has real A1s/TLs under them (Pune's Ayaz Bagwan -> Omkar Ghate/Firoj
 * Shaikh; Rahul Poudel -> Nayan Pabale — Prathamesh A Pande also reported
 * here until he left the company, 2026-08-31, the rule itself is
 * unchanged, Rahul Poudel still needs the CC exception because of Nayan
 * Pabale alone; Central's Akash A Ugale -> his own 8 direct S1 reports,
 * plus, since 2026-09-16, Harbour's TL Yash Sharma).
 * Nothing extra to special-case for that exception: anyone reporting to
 * one of those real A1s/TLs already has `tl` filled with the A1's own
 * name on their own row (not blank), so `chain.tl` is checked FIRST above
 * and the TM is never reached for them — a TM only becomes primary for
 * someone who genuinely has no A1 above them at all.
 *
 * Each bucket's Cc is ALWAYS_CC_EMAILS_ plus whichever of RH/CH exist on
 * the PRIMARY's OWN row (not the reporting RM's row — Book7 doesn't
 * always carry every intermediate tier on a deeply-nested S1's own row,
 * but the primary's own row always does) — EXCEPT TM, which is Cc'd only
 * for the exception TMs in TM_STILL_CC_ below (Ayaz Bagwan, Rahul Poudel,
 * Akash A Ugale): a person's direct manager already IS the "To", so
 * looping in their TM too is redundant UNLESS that TM has real A1s/TLs
 * under them too (the exception cases), where dropping them from Cc would
 * lose the one TM-level person actually still relevant there. Minus the
 * primary's own email either way (never cc someone already in To).
 *
 * Returns { buckets: [{ primaryName, primaryEmail, primaryRole, cc:
 * [emails], rmNames: [...] }], unresolved: [{rmName, reason} — no chain
 * found, excluded, or no resolvable primary email — callers route these
 * through the legacy Region_Recipients fallback, or report the reason if
 * even that's blank], chLevelRms: [{ rmName, chName, chEmail }] — ONLY
 * for an RM AT leadership or CH/City-Lead level THEMSELVES personally
 * holding the lead, with nobody below them to route it through; callers
 * send these to ops instead of the CH/leadership person directly }.
 */
// The only TM-level names that still appear in Cc — see this function's
// own docblock for why (each has real A1s/TLs under them; dropping them
// from Cc would lose the one still-relevant TM-level person on those
// specific A1s' buckets). Not Pune-specific despite the original two
// entries — Akash A Ugale added 2026-09-16 (Central TM, also now above
// Harbour's TL Yash Sharma; see Yash Sharma's own row comment).
const TM_STILL_CC_ = ['ayaz bagwan', 'rahul poudel', 'akash a ugale'];

// The leads sheet's own RM column sometimes has role/position text
// appended after a person's real name — two confirmed real cases:
// "Prajwal Shetty S 1 Account" and "Rahan Khan S 1", both really just
// that person's plain name with " S 1[...]" tacked on (their role in
// RM_HIERARCHY_RAW_ is "S1"). Per explicit instruction, role/position
// text must never be treated as part of the name for matching purposes.
// Strips a trailing "S <digits> ..." suffix — used ONLY as a fallback
// when the exact name doesn't resolve (see its call site), so it can
// never change the outcome for a name that already matches correctly.
const ROLE_SUFFIX_RE_ = /\s+s\s*\d+.*$/i;
function stripRoleSuffix_(name) {
  return String(name || '').trim().replace(ROLE_SUFFIX_RE_, '').trim();
}

// Looks up an RM name in byRmNameLower, first exactly, then (only if
// that fails) with a trailing role/position suffix stripped — see
// stripRoleSuffix_'s own comment. Shared by resolveRecipientBucketsForRms_
// below and debugFollowupStatusNow's own trace (OvernightEmailer.gs) so
// the diagnostic never disagrees with what a real send would actually do.
function lookupRmChain_(byRmNameLower, rmName) {
  const exact = String(rmName || '').trim().toLowerCase();
  if (byRmNameLower[exact]) return byRmNameLower[exact];
  const stripped = stripRoleSuffix_(rmName).toLowerCase();
  if (stripped && stripped !== exact && byRmNameLower[stripped]) return byRmNameLower[stripped];
  // 2026-12-10/11: last, the shared name rule (normPersonName_: inner spaces collapsed, trailing dots dropped) on BOTH sides -
  // the 2026-12-05 fix changed only the email lookup, so the leads-sheet "Jugnu ." still missed the "Jugnu" row here and his
  // leads kept going to the Unmatched backstop. A row stored with extra spaces is found too.
  if (!exact) return undefined;
  const idx = rmNameNormIndexGs_(byRmNameLower);
  return idx[normPersonName_(exact)] || (stripped ? idx[normPersonName_(stripped)] : undefined) || undefined;
}

// 2026-12-11 (backstop plan, part 3): ONE name rule for every RM_Hierarchy / Manager_Directory lookup. The tables stay keyed by
// the plain lower-cased name (other code iterates their keys); a lookup that misses that exact key falls back to this index,
// keyed by normPersonName_. Built per call, only on a miss (rare), so a table changed later is never read through a stale copy.
// The first row wins when two keys normalise the same. Pure.
function rmNameNormIndexGs_(table) {
  const idx = {};
  Object.keys(table || {}).forEach(function (k) {
    const n = normPersonName_(k);
    if (n && !Object.prototype.hasOwnProperty.call(idx, n)) idx[n] = table[k];
  });
  return idx;
}

// A manager's email from loadRmHierarchyAndEmails_'s emailByManagerNameLower, under the same name rule as lookupRmChain_.
// '' when there is none. Every caller that used to index the table with name.toLowerCase() goes through this.
function managerEmailByNameGs_(emailByManagerNameLower, name) {
  const dir = emailByManagerNameLower || {};
  const exact = String(name || '').trim().toLowerCase();
  if (!exact) return '';
  if (dir[exact]) return dir[exact];
  return rmNameNormIndexGs_(dir)[normPersonName_(exact)] || '';
}

// `hierarchyData`, when passed, is used INSTEAD OF calling
// loadRmHierarchyAndEmails_(ss) here — perf pass (2026-08-28): this
// function used to unconditionally reload RM_Hierarchy + Manager_Directory
// (2 full-sheet reads plus 2 ensure*Sheet_ existence checks) EVERY call,
// and it's called once PER REGION from every email-send path — for an
// 11-region run that's ~44 Sheets calls re-fetching data that's static
// for the whole run, instead of loading it once. Callers that loop over
// several regions in one run (sendOvernightMorningEmails,
// sendAllIssuesEmails) now load it once and pass it through; anything
// that still omits it (a one-off manual/debug call) keeps working exactly
// as before, just with its own fresh load.
function resolveRecipientBucketsForRms_(ss, rmNames, hierarchyData) {
  const data = hierarchyData || loadRmHierarchyAndEmails_(ss);
  const buckets = {}; // lowercased primaryName -> { primaryName, primaryEmail, primaryRole, ccSet, rmNames }
  const unresolved = [];
  const chLevelRms = [];

  rmNames.forEach(function (rmName) {
    const chain = lookupRmChain_(data.byRmNameLower, rmName);
    if (!chain) {
      // Recognized senior leadership (LEADERSHIP_NAME_TO_EMAIL_)
      // personally holding a lead, but with NO row in RM_Hierarchy at
      // all — not a hierarchy gap to fix, they just aren't a normal
      // RM/CH row (e.g. the CEO). Same "nobody above them" situation as
      // the blank-chain CH case just below, reached from a different
      // starting point. Real production case: Ashish Kukreja (confirmed
      // CEO via Book7's own "Ashish Kukreja CEO" alias) personally held
      // an overnight lead. Checked via LEADERSHIP_NAME_TO_EMAIL_, not
      // Manager_Directory — see that constant's own comment for why a
      // Manager_Directory lookup can never work for the CEO specifically.
      const leadershipEmail = leadershipEmailByNameGs_(rmName);
      if (leadershipEmail) {
        // No RM_Hierarchy row to read a real title from (that's the whole
        // reason this branch exists — see the comment above) — 'Leadership'
        // is a deliberate fallback label, not a guessed title.
        chLevelRms.push({ rmName: rmName, chName: rmName, chEmail: leadershipEmail, chRole: 'Leadership' });
        return;
      }
      unresolved.push({ rmName: rmName, reason: 'Not found in RM_Hierarchy (even after trying with a trailing role/position suffix stripped)' }); return;
    }
    if (chain.excluded) { unresolved.push({ rmName: rmName, reason: 'Found in RM_Hierarchy but marked Excluded' }); return; }

    // This RM IS ALREADY the top of their own chain (no TL/TM/RH/CH
    // above them at all) AND their own role is a genuine top-of-org
    // label — they're personally holding this lead with nobody to
    // route it to, same underlying situation as an ordinary RM's chain
    // resolving up to a CH below (just one level shorter), so it gets
    // the same richer CH-level alert instead of falling all the way to
    // a bare "unresolved, no recipient" ops ping. Real production case:
    // Vidya Jadhav (Navi Mumbai Cluster Head), Sourabh Sareen (Pune City
    // Lead), and Bipin More (Thane Cluster Head) each personally held an
    // overnight lead — every one landed in `unresolved` before this,
    // since a fully-blank chain looks identical to a genuine hierarchy
    // gap (see isTopOfOrgRole_'s own comment on why this is a narrow,
    // real allowlist rather than judging by role tier broadly).
    if (!chain.tl && !chain.tm && !chain.rh && !chain.ch && isTopOfOrgRole_(chain.role)) {
      // 2026-10-21: or the row's own email - an alias row (e.g. "Mukesh Mishra Admin", same person as "Mukesh Mishra") has no
      // Manager_Directory row of its own, so its leads fell to the "Unmatched RMs (backstop)" email instead of the CH-level report.
      const sameAs = SAME_PERSON_AS_[normPersonName_(rmName)] || '';
      const selfEmail = (sameAs && managerEmailByNameGs_(data.emailByManagerNameLower, sameAs)) || managerEmailByNameGs_(data.emailByManagerNameLower, rmName) || chain.email || '';
      if (selfEmail) {
        // Real recorded role (e.g. "Cluster Head", "City Lead", "Commercial
        // Head") — whichever of the three isTopOfOrgRole_ matched, not a
        // generic "CH" stand-in. Real production case: Sourabh Sareen's own
        // RM_Hierarchy row says "City Lead", not "Cluster Head" — both are
        // top-of-org for routing purposes, but the email should show what's
        // actually on record for him, not a label that reads as the wrong
        // title.
        // SAME_PERSON_AS_: an alias reports under the person's own name, so its leads join that person's CH-level email.
        const sameRow = sameAs && lookupRmChain_(data.byRmNameLower, sameAs);
        chLevelRms.push({ rmName: rmName, chName: sameAs || rmName, chEmail: selfEmail, chRole: sameRow ? sameRow.role : chain.role });
        return;
      }
      // No resolvable email even for themselves — genuinely nothing to
      // alert with; falls through to the normal unresolved path below.
    }

    // Loan team: force straight to Mayur Panjari (ch), bypassing any
    // tl/tm/rh in between — see LOAN_TEAM_CH_NAME_'s own comment.
    const isLoanTeamRm = chain.ch && String(chain.ch).trim().toLowerCase() === LOAN_TEAM_CH_NAME_;
    const primaryName = isLoanTeamRm ? chain.ch : (chain.tl || chain.tm || chain.rh || chain.ch || '');
    if (!primaryName) { unresolved.push({ rmName: rmName, reason: 'Found in RM_Hierarchy, but has no TL/TM/RH/CH on record at all' }); return; }
    const primaryEmail = managerEmailByNameGs_(data.emailByManagerNameLower, primaryName);
    if (!primaryEmail) { unresolved.push({ rmName: rmName, reason: 'Reports to "' + primaryName + '", but that manager has no email in Manager_Directory' }); return; }

    // Prefer the primary's OWN chain (see docblock above); fall back to
    // the reporting RM's chain only if the primary has no row of their
    // own in the hierarchy (shouldn't normally happen, since they
    // resolved to a real email above, but stay defensive).
    const key = normPersonName_(primaryName); // 2026-12-11: the shared name rule, so two spellings of one manager are one bucket
    const primaryChain = lookupRmChain_(data.byRmNameLower, primaryName) || chain;

    if (!buckets[key]) buckets[key] = { primaryName: primaryName, primaryEmail: primaryEmail, primaryRole: primaryChain.role, ccSet: new Set(), extraCc: new Set(), rmNames: [] };
    const ccCandidates = [primaryChain.rh, primaryChain.ch];
    if (TM_STILL_CC_.indexOf(String(primaryChain.tm || '').trim().toLowerCase()) !== -1) {
      ccCandidates.push(primaryChain.tm);
    }
    ccCandidates.forEach(function (name) {
      if (!name) return;
      const email = managerEmailByNameGs_(data.emailByManagerNameLower, name);
      if (email) buckets[key].ccSet.add(email);
    });
    buckets[key].rmNames.push(rmName);
    (EXTRA_CC_FOR_RM_[String(rmName).trim().toLowerCase()] || []).forEach(function (name) {
      const email = managerEmailByNameGs_(data.emailByManagerNameLower, name);
      if (email) buckets[key].extraCc.add(email);
    });
  });

  const bucketList = Object.keys(buckets).sort().map(function (key) {
    const b = buckets[key];
    if (key === LOAN_TEAM_CH_NAME_) {
      // No cc at all -- see LOAN_TEAM_CH_NAME_'s own comment. ccCandidates
      // above would already be empty for Mayur Panjari's own (blank-chain)
      // row, but this blocks ALWAYS_CC_EMAILS_ explicitly rather than
      // relying on that coincidence.
      b.ccSet = new Set();
    } else if (RESTRICTED_CC_PRIMARY_NAMES_.indexOf(key) !== -1) {
      // Hard override, not a conditional skip -- see this constant's own
      // comment. Replaces whatever ccCandidates/ALWAYS_CC_EMAILS_ would
      // otherwise have produced.
      b.ccSet = new Set();
      const snehilEmail = data.emailByManagerNameLower['snehil chhimwal'];
      if (snehilEmail) b.ccSet.add(snehilEmail);
    } else {
      alwaysCcEmailsGs_().forEach(function (e) { b.ccSet.add(e); });
    }
    b.extraCc.forEach(function (e) { b.ccSet.add(e); }); // EXTRA_CC_FOR_RM_ -- applied after every override above
    b.ccSet.delete(b.primaryEmail); // don't cc someone already in To
    return { primaryName: b.primaryName, primaryEmail: b.primaryEmail, primaryRole: b.primaryRole, cc: Array.from(b.ccSet), rmNames: b.rmNames };
  });

  return { buckets: bucketList, unresolved: unresolved, chLevelRms: chLevelRms };
}

// ---- One-time setup — run this once from the editor (also called by
// setupOvernightEmailer, so a single run of that sets everything up) ----
function setupRmHierarchy() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureRmHierarchySheet_(ss);
  ensureManagerDirectorySheet_(ss);
  Logger.log(
    'RM_Hierarchy + Manager_Directory ready. Most managers already have an email auto-filled from ' +
    'the HR export (see Manager_Directory\'s email_source column: "HR export auto-match" vs "manual") — check ' +
    'the ones still blank and fill those in by hand. Until a manager has an email either way, ' +
    'OvernightEmailer falls back to the legacy Region_Recipients entry for that region.'
  );
}
