# 2026-12-16 - 17:00 generic-advice alert: not-reached calls, precedence, new phrases (both twins)

User approved ("Yes, apply all") after a review of the 26 leads in the 17:00 alert.

1. A `[Call Connected]` note whose own text says the call did not happen (hung up, declined, busy, disconnected, WhatsApp only)
   is now a not-reached try (historyKind), so it gets retry advice instead of "Call, confirm the next step".
2. Checked before Call Declined / Busy / Disconnected, so what the customer said wins:
   "not interested / not looking for property" -> Not Interested; "final(ised) somewhere", "already done" -> Booked Elsewhere;
   "price is too high" -> Budget Concern; "need to give callback", "asked to connect", "connect me after" -> DNP;
   "details shared" in a real talk -> Details Shared; "drop me details", "said send brochure" -> Interested.
3. "will (going to) come at/on <day>" -> Visit Arranged. Spelling: nit -> not.
4. "same reply / same response" repeats the previous note's result.
