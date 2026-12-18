# 2026-12-18 - New outcome: Government Housing Enquiry (Out of Scope)

Trigger: 10:00 overnight alert, lead 2297910 - note said the client got a flat in the MHADA lottery and wanted to enquire about it (NO KEYWORD MATCH).

Owner decision: not a client for us - government / lottery flats have a lock-in period before they can be sold.
Ask if they want to invest more (another property); if not, close the lead.

- Rule (both engines, just before Resale / Rental): words mhada, cidco, pmay, sra, lottery, "awas yojana".
  Earlier rules still win (e.g. "not interested, has MHADA flat" stays Not Interested).
- Added to the stop list (like Resale / Rental), with suggestion, stop phrase and stop action.
- Tests: GS 5187/0 (local, UTC, live), dashboard harness 424/0, twin check clean.
