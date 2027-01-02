// ============================================================
// core-outcome-engine.js — the comment/outcome-classification engine:
// the two comment-existence checks (combinedCommentsText/
// hasAnyCommentField/hasAnyNarrativeComment), the action-log parser,
// the fuzzy keyword-matching machinery (_editDistance/_wordsMatch/
// _signalMatches/_anySignal), OUTCOME_RULES + inferOutcome (the
// keyword-driven classifier the whole "Suggested Follow-up" feature is
// built on), FOLLOWUP_SUGGESTIONS, the family-comment collation used by
// the RM Timeline and alert cards, and the IST timestamp/duration
// formatters (istStamp/fmtWorkingWait) that sit right beside them in the
// original file. Split out of core.js (Phase 2 — see HANDOVER.md). Pure
// code motion — no logic changed.
//
// Twin: FollowupEngine.gs (the emails). OUTCOME_RULES/FOLLOWUP_SUGGESTIONS
// must stay identical there. INTENDED differences in the follow-up TEXT
// (FE-5, 2026-10-13 - documented, not bugs): the email appends its
// FOLLOWUP_MODIFIERS_GS_ clauses (budget/time/channel/decision-maker),
// which the dashboard does not show; unmatchedFollowUp here adds the
// entry's timestamp; suggestedFollowUp has a closing_reason tier the
// email never needs (it only lists open leads); the last_comment
// fallback here credits l.RM, the email leaves it blank.
// ============================================================

// A lead's comment history lives in TWO columns — internal_status_comments
// (the running action-log history) and stage_comments (logged at
// stage-change events) — either can carry a genuine comment on its own, so
// every "has this lead been commented on" check reads both combined,
// rather than internal_status_comments alone missing a comment that only
// ever landed in stage_comments.
function combinedCommentsText(l){
  return [l.internal_status_comments, l.stage_comments]
    .filter(t => String(t || '').trim())
    .join(' | ');
}

// Broader existence check than combinedCommentsText above: true if ANY of
// the four comment-ish columns (internal_status_comments, stage_comments,
// last_comment, closing_reason) has real content. Used only for "has this
// lead been commented on AT ALL" gates (Recording Not Working) —
// deliberately NOT folded into combinedCommentsText/actionLogEntries
// itself, since last_comment and closing_reason aren't structured
// action-log entries (no per-attempt timestamp, no logger name) and
// counting them as entries would understate a genuine logging gap in
// checks that count entries.
function hasAnyCommentField(l){
  return !!(String(l.internal_status_comments || '').trim()
    || String(l.stage_comments || '').trim()
    || String(l.last_comment || '').trim()
    || String(l.closing_reason || '').trim());
}

// Narrower than hasAnyCommentField above: real narrative content only
// (internal_status_comments, stage_comments, last_comment), excluding
// closing_reason. closing_reason is a classification tag — often the very
// thing that makes a lead read as closed in the first place (see
// isLeadClosed) — not evidence an RM actually worked it. Used only by
// Closed with No Comment: a lead closed via closing_reason alone, with
// nothing else ever logged, is exactly the case that check exists to
// catch; hasAnyCommentField would wrongly clear it since closing_reason
// itself satisfies that broader check.
function hasAnyNarrativeComment(l){
  return !!(String(l.internal_status_comments || '').trim()
    || String(l.stage_comments || '').trim()
    || String(l.last_comment || '').trim());
}

// Your internal_status_comments field (combined with stage_comments via
// combinedCommentsText above) stores a running history like
// "Name: Comment - YYYY-MM-DD HH:MM | Name: Comment - YYYY-MM-DD HH:MM | ..."
// — this parses that into individual attempts matching the SOP's Action Log
// columns (Date, Time, Attempt#, Outcome, CRM Comment, Logged By).
// Outcome is inferred from keywords in the comment text since there's no
// separate Outcome column in the sheet — treat it as best-effort, not exact.
// Parsing the same comment blob is expensive (~150ms across a 7.5k-lead
// sheet) and happens twice per lead — once in enrichLead for multi-agent
// detection, again in renderAlertCard when drawing cards — and re-runs on
// every filter change. The raw text is immutable between refreshes, so
// cache by the string itself. Cleared on each data reload.
const _actionLogCache = new Map();

function parseActionLog(text){
  if (!text || !String(text).trim()) return [];
  const key = String(text);
  const cached = _actionLogCache.get(key);
  if (cached) return cached;

  const entries = key.split('|').map(s => s.trim()).filter(Boolean);
  const parsed = entries.map((entry, i) => {
    const m = entry.match(/^(.*?):\s*(.*?)\s*-\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*$/);
    let loggedBy = '', comment = entry, ts = null;
    if (m) {
      loggedBy = m[1].trim();
      comment = m[2].trim();
      ts = m[3].trim();
    }
    return { attempt: i + 1, loggedBy, comment, ts, outcome: inferOutcome(comment) };
  });

  _actionLogCache.set(key, parsed);
  return parsed;
}

/* ---------- Fuzzy keyword matching ---------- */
// RMs log outcomes as short telecalling shorthand at least as often as
// full sentences ("RNR", "CB", "NI"), and just as often with a spelling
// mistake typed under time pressure ("buzy", "requriment", "intrested",
// "recieved"). Hand-spelling out every misspelling anyone might type is
// exactly backwards — it grows without bound and still misses the next
// one. Instead, every signal below is checked with typo tolerance: a
// comment word within a small edit distance of a signal word counts as
// that signal, so a spelling mistake attributes to its nearest real
// keyword automatically instead of needing its own hand-added entry.
// Optimal-string-alignment distance — plain edit distance (insert/delete/
// substitute) PLUS an adjacent transposition as a single edit, so the
// "ie"/"ei" swap in "recieved" costs 1 the same way a dropped or doubled
// letter would, not 2. Needs the full 2D table (not a rolling array) since
// the transposition check looks back two rows; words here are always
// short, so that's not a real cost.
function _editDistance(a, b){
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  // Three rolling rows (this row, one back, two back — the transposition
  // check needs to see two rows back) instead of the full m+1 row table —
  // this runs per word pair, per signal, per comment, across a sheet of
  // thousands of rows, so not allocating m extra arrays per call adds up.
  let twoBack = null;
  let oneBack = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) oneBack[j] = j;
  for (let i = 1; i <= m; i++){
    cur[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= n; j++){
      const cost = ai === b[j - 1] ? 0 : 1;
      let best = Math.min(oneBack[j] + 1, cur[j - 1] + 1, oneBack[j - 1] + cost);
      if (i > 1 && j > 1 && twoBack && ai === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, twoBack[j - 2] + 1);
      }
      cur[j] = best;
    }
    const tmp = twoBack; twoBack = oneBack; oneBack = cur; cur = (tmp || new Array(n + 1));
  }
  return oneBack[n];
}
// How many edits a word may be off by and still count as a typo of the
// target — scaled by the TARGET's length, not the comment word's, so a
// short telecalling code ("nc", "cb", "wn", "dnd") only ever matches
// itself exactly (one edit away from 2-3 letters is a different word, not
// a typo of it), while a longer word ("requirement") tolerates the single
// dropped/swapped/extra letter an RM actually types. Capped at 2 even for
// very long words — NOT scaled up further — because a 3-edit budget
// turned out to blur genuinely different verb forms that happen to share
// a long root ("disconnected" is 3 edits from "disconnecting", "visit" is
// 2 from "visited"): those are different grammatical forms with different
// meanings here, not typos of one another, and conflating them silently
// misrouted real comments to the wrong outcome.
// The <=4 cutoff (not <=3) was found the hard way: with a 1-edit budget,
// "busy" (4 letters) fuzzy-matched "buy", "bus", and "buys" — genuinely
// different, common, IMPORTANT words (a client saying "buy" is the exact
// opposite signal from a stale line being busy) that just happen to be one
// edit away. At 4 letters there are too many real short words within one
// edit of each other for any of them to safely tolerate a typo; exact
// match only up to that length, same as the 2-3 letter codes.
function _typoBudget(targetLen){
  if (targetLen <= 4) return 0;
  if (targetLen <= 8) return 1;
  return 2;
}
// Signal words that only ever match EXACTLY, with no typo budget (FE-1..3, 2026-10-13): each sits within its budget of a
// common, unrelated word - 'declining' of "deciding" (2 edits), 'broker' of "broken" (1), 'ringing' of "bringing" (1) - so
// "client still deciding" read as Call Declined, "voice broken" as CP/Broker and "bringing wife" as Ringing. The real typos
// worth keeping get literal entries in the rule instead ('rining', 'brokers'), the 'buzy'/'disconect' precedent.
// KEEP IN SYNC with FollowupEngine.gs _EXACT_ONLY_SIGNAL_WORDS_GS_.
const _EXACT_ONLY_SIGNAL_WORDS = new Set(['declining', 'broker', 'ringing']);
function _wordsMatch(word, target){
  if (word === target) return true;
  if (_EXACT_ONLY_SIGNAL_WORDS.has(target)) return false;
  const budget = _typoBudget(target.length);
  if (!budget || Math.abs(word.length - target.length) > budget) return false; // cheap pre-filter before the real (more expensive) distance check
  return _editDistance(word, target) <= budget;
}
// Apostrophes are stripped before tokenizing, so "don't"/"didn't"/"can't"
// and the unapostrophed way people actually type on a phone keyboard
// ("dont"/"didnt"/"cant") collapse to the same token — one canonical
// signal covers both instead of needing each spelled out twice.
// ===== CRM CALL STATUS (query v3, 2026-11-20, user request after checking 3 leads against Metabase) =====
// Every status entry the RM logs carries the call status they picked (Ringing, Busy, Call Declined, ...); query v3 puts it
// in brackets before the note: "Name: [Busy] Talking to someone else - date", or "Name: [Ringing] - date" for a call logged
// with no note (24% of entries). The STATUS decides whether the call reached the customer - "Talking to someone else" under
// [Busy] is a customer on another call, not a conversation - and the note adds detail. An unknown bracket stays in the note.
// Data without brackets (query v2) reads exactly as before. KEEP IN SYNC with the twin.
const CALL_STATUS_KIND = { 'ringing': 'noreach', 'busy': 'noreach', 'call declined': 'noreach', 'not reachable': 'noreach',
  'followup missed': 'noreach', 'invalid no': 'stop', 'call connected': 'conversation',
  // 2026-11-25 (Snehil): "Connected On Whatsapp" means the RM messaged the client on WhatsApp - they still need to connect.
  // It is a WhatsApp sent, not a conversation (it used to be read as the customer replying).
  'connected on whatsapp': 'noreach' };
const CALL_STATUS_OUTCOME = { 'ringing': 'Ringing / RNR', 'busy': 'Busy', 'call declined': 'Call Declined',
  'not reachable': 'Switched Off', 'followup missed': 'Follow-up Missed', 'invalid no': 'Wrong Number',
  'connected on whatsapp': 'WhatsApp Sent' };
function splitCallStatus(comment) {
  const m = String(comment || '').match(/^\s*\[([^\]]{2,40})\]\s*(.*)$/);
  if (m && Object.prototype.hasOwnProperty.call(CALL_STATUS_KIND, m[1].trim().toLowerCase())) {
    return { status: m[1].trim(), key: m[1].trim().toLowerCase(), text: m[2].trim() };
  }
  return { status: '', key: '', text: String(comment || '').trim() };
}
// ===== SPELLING FIXES (2026-11-20, user request: "make a list of all wrong spelling so that you can identify even if
// there is a wrong spelling") =====
// The keyword matcher already forgives 1 typo in a 5-8 letter word and 2 in a longer one, but RMs' real misspellings go
// further ("wtsapp", "tommorow", "dissus", "ringning" - and 'ringing' is exact-only, see _EXACT_ONLY_SIGNAL_WORDS). This list
// was mined from every comment in the live sheet (leads + Movement_Log, 10,398 distinct comments) on 2026-11-20: each word
// within 2-3 edits / same consonant skeleton of a classifier keyword, then checked by hand - real words that only LOOK close
// (next/text, calls/call, pitched/picked, ready/already) were left out on purpose. Each comment is rewritten through this
// list, whole words only, BEFORE any rule or modifier reads it. To add one: append it here AND in the twin, then run
// python3 test/check-twin-behaviour.py (it feeds every entry through both copies).
// KEEP IN SYNC with FollowupEngine.gs SPELLING_FIXES_GS_.
const SPELLING_FIXES = {
  thurday: 'thursday', thrusday: 'thursday', // 2026-12-16 (13:00 generic-advice alert)
  nit: 'not', // 2026-12-16 (17:00 alert: "she is nit looking for property")
  watsup: 'whatsapp', wtsapp: 'whatsapp', wtsap: 'whatsapp', wattsapp: 'whatsapp', whtsap: 'whatsapp',
  whtatsaap: 'whatsapp', whtsp: 'whatsapp', whtsup: 'whatsapp', whstsap: 'whatsapp', wtsp: 'whatsapp',
  watsap: 'whatsapp', watsp: 'whatsapp', onwhatsapp: 'on whatsapp', ringning: 'ringing', ringgg: 'ringing',
  ringg: 'ringing', ringign: 'ringing', ringingn: 'ringing', ringinga: 'ringing', ringinb: 'ringing',
  ringinh: 'ringing', ringinv: 'ringing', ringin: 'ringing', runging: 'ringing', ringjng: 'ringing',
  ringinjg: 'ringing', ringig: 'ringing', rignign: 'ringing', riniging: 'ringing', bussy: 'busy', buay: 'busy',
  bsuy: 'busy', busyv: 'busy', nusy: 'busy', busyu: 'busy', busyt: 'busy', swkicth: 'switch', swcth: 'switch',
  cal: 'call', calll: 'call', ccall: 'call', xall: 'call', ansswerv: 'answer', hanged: 'hung', msgg: 'message', mssg: 'message',
  masage: 'message', meesages: 'message', msged: 'texted', messeged: 'texted', messageed: 'texted', semt: 'sent',
  sebt: 'sent', deop: 'drop', dropm: 'drop', dpped: 'dropped', tommorow: 'tomorrow', tommarow: 'tomorrow',
  tomarow: 'tomorrow', tmrw: 'tomorrow', tmrow: 'tomorrow', evining: 'evening', dissus: 'discuss',
  deatils: 'details', detailes: 'details', deails: 'details', detals: 'details', indetail: 'in detail',
  broucher: 'brochure', brocher: 'brochure', brokeer: 'broker', brokerge: 'broker', projrcts: 'projects',
  enequeir: 'enquiry', laon: 'loan', ivaild: 'invalid', dicided: 'decided', cnfrm: 'confirm', bujet: 'budget',
  bget: 'budget', nmbr: 'number', nedd: 'need', newd: 'need', knpow: 'know', knkow: 'know', knoe: 'know',
  wabt: 'want', wiht: 'with', withi: 'with', abck: 'back', bacj: 'back', nack: 'back', prefered: 'prefer',
  wifes: 'wife', costumer: 'customer', plann: 'plan', alrdy: 'already', comming: 'coming', allredy: 'already', mistakely: 'mistake', mistek: 'mistake', latter: 'later', aaked: 'asked'
};
// Whole words only: each run of letters/digits is looked up as a unit, so "wtsapp" is fixed but "awtsapps" is not.
// 2026-12-19 (user: "Teach the engine common Hindi-script words"): call transcripts are often written partly in Hindi /
// Marathi script ("wrong नंबर"), which the English keyword rules cannot read - 69% of transcripts in the sheet had some.
// A few outcome-deciding phrases and words are turned into the English the rules already know, BEFORE the spelling fixes.
// Kept to words that decide an outcome; pitch words (site, visit, flat, budget, broker, rent) are left out on purpose, as the
// RM says them on most calls. Phrases first (Hindi puts "not" after the word: "इंटरेस्टेड नहीं" = "not interested").
// The danda (।) is not treated as part of a word. KEEP IN SYNC with the twin.
const HINDI_SCRIPT_LETTERS = '\u0900-\u0963\u0966-\u097F';
const HINDI_SCRIPT_PHRASES = [
  ['(?:इंटरेस्टेड|इंट्रेस्टेड|इंटरेस्टिड|इंटरेस्ट|interested|interest)\\s+(?:नहीं|नही|नाही|नहि)', 'not interested'],
  ['(?:ज़रूरत|जरूरत|ज़रुरत|जरुरत|रिक्वायरमेंट|requirement)\\s+(?:नहीं|नही|नाही)', 'no requirement'],
  ['(?:नंबर|नम्बर|number)\\s+(?:गलत|ग़लत|रॉन्ग|रोंग|राँग|रांग|wrong)', 'wrong number'],
  ['(?:कॉल|फोन|फ़ोन|call|phone)\\s+मत\\s+(?:करो|करना|करिए|कीजिए|करें)', 'dont call'],
  ['(?:बाद\\s+में|बाद\\s+मे)\\s+(?:कॉल|फोन|फ़ोन|call)', 'call later'],
  ['(?:कॉल|फोन|फ़ोन|call)\\s+(?:बाद\\s+में|बाद\\s+मे)', 'call later'],
  ['(?:पहले\\s+ही|ऑलरेडी|already)\\s+(?:बुक्ड|बुकिंग|बुक|ले\\s+लिया|खरीद\\s+लिया|ख़रीद\\s+लिया|booked)', 'already bought'],
  ['(?:इंक्वायरी|इन्क्वायरी|इन्क्वयरी|एंक्वायरी|enquiry|inquiry)\\s+(?:नहीं|नही|नाही)\\s+(?:की|किया|केली|करी)', 'not enquired'],
  // 2027-01-02 (17:00 alert, lead 2276363): Marathi "तुम्ही इन्क्वयरी नाही", "इन्क्वायरी केली नाही" - not the question "... नाही का?".
  ['(?:इंक्वायरी|इन्क्वायरी|इन्क्वयरी|एंक्वायरी|enquiry|inquiry)\\s+केली\\s+(?:नाही|नाहीये)(?!\\s+का(?:\\s|[?।.]|$))', 'not enquired'],
  ['(?:मी|तुम्ही|आम्ही)\\s+(?:इंक्वायरी|इन्क्वायरी|इन्क्वयरी|एंक्वायरी|enquiry|inquiry)\\s+नाही(?!\\s+का(?:\\s|[?।.]|$))', 'not enquired'],
  ['(?:शहर\\s+से\\s+बाहर|बाहर\\s+गांव|बाहरगांव|आउट\\s+ऑफ\\s+स्टेशन)', 'out of town'],
  // 2026-12-30 (30 Dec 10:00 alert): "गलत phone लगाया है" (2305239), "someone put your number, चुकीची इन्क्वायरी" (2284646), "हम लोग लिए already हो गए" (2282803).
  ['(?:गलत|ग़लत|रॉन्ग|wrong)\\s+(?:phone|call|फोन|फ़ोन|कॉल)\\s+(?:लगाया|लगा|लग\\s+गया|किया)', 'wrong number'],
  ['(?:चुकीची|चुकीचा)\\s+(?:इन्क्वायरी|इंक्वायरी|इन्क्वयरी|एन्क्वायरी|enquiry|inquiry)', 'enquiry by mistake'],
  ['(?:हम\\s*लोग|हम\\s+लोगों\\s+ने|हमने)\\s+(?:ले\\s+)?(?:लिए|लिया)\\s+(?:already|ऑलरेडी)', 'already bought'],
  ['स्विच\\s+ऑफ', 'switched off'],
  ['नॉट\\s+रीचेबल', 'not reachable'],
].map(function (p) {
  return [new RegExp('(?<![a-z0-9' + HINDI_SCRIPT_LETTERS + '])' + p[0] + '(?![a-z0-9' + HINDI_SCRIPT_LETTERS + '])', 'g'), ' ' + p[1] + ' '];
});
const HINDI_SCRIPT_WORDS = {
  'नंबर': 'number', 'नम्बर': 'number',
  'गलत': 'wrong', 'ग़लत': 'wrong', 'रॉन्ग': 'wrong', 'रोंग': 'wrong', 'राँग': 'wrong', 'रांग': 'wrong',
  // 2026-12-24 (17:00 alert, user-approved): three more ways the transcripts spell "wrong".
  'राॉंग': 'wrong', 'रॉंग': 'wrong', 'रॉन्ंग': 'wrong',
  'बिजी': 'busy', 'बिज़ी': 'busy', 'व्यस्त': 'busy',
  'कॉल': 'call', 'बैक': 'back', 'करो': 'karo',
};
const HINDI_SCRIPT_WORD_RE = new RegExp('[' + HINDI_SCRIPT_LETTERS + ']+', 'g');
function hindiScriptToEnglish(lowerText) {
  let t = String(lowerText);
  if (!/[\u0900-\u097F]/.test(t)) return t;
  HINDI_SCRIPT_PHRASES.forEach(function (p) { t = t.replace(p[0], p[1]); });
  return t.replace(HINDI_SCRIPT_WORD_RE, function (w) {
    return Object.prototype.hasOwnProperty.call(HINDI_SCRIPT_WORDS, w) ? HINDI_SCRIPT_WORDS[w] : w;
  });
}
function fixSpelling(lowerText) {
  return hindiScriptToEnglish(lowerText).replace(/[a-z0-9]+/g, function (w) {
    return Object.prototype.hasOwnProperty.call(SPELLING_FIXES, w) ? SPELLING_FIXES[w] : w;
  });
}
function _wordsOf(text){
  return String(text).toLowerCase().replace(/'/g, '').match(/[a-z0-9]+/g) || [];
}
// The same ~110 signal strings, across every rule, get tokenized on every
// single comment classified — caching the split means that only happens
// once per DISTINCT signal ever, not once per (signal, comment) pair.
const _signalWordsCache = new Map();
function _signalWordsOf(signal){
  let w = _signalWordsCache.get(signal);
  if (!w) { w = signal.split(' '); _signalWordsCache.set(signal, w); }
  return w;
}
// A signal is one word, or a short space-separated phrase. A single word
// fuzzy-matches ANY word in the comment. A multi-word phrase requires
// that exact sequence to appear consecutively and in order, each word
// individually typo-tolerant — word order is what gives a phrase like
// "not looking" or "switched off" its meaning; a bag-of-words match would
// also fire on an unrelated sentence that happens to contain both words
// separately ("still looking, but not sure" is not "not looking").
function _signalMatches(commentWords, signal){
  const target = _signalWordsOf(signal);
  if (target.length === 1) return commentWords.some(w => _wordsMatch(w, target[0]));
  for (let i = 0; i + target.length <= commentWords.length; i++){
    let ok = true;
    for (let j = 0; j < target.length; j++){
      if (!_wordsMatch(commentWords[i + j], target[j])) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}
function _anySignal(commentWords, signals){
  return signals.some(s => _signalMatches(commentWords, s));
}
// "to let" as the property type ("flat is to let", "to-let board", "to let his flat") - but not the ordinary verb phrase
// "to let him/her/me/us/them/you know" or "to let know" (FE-3, 2026-10-13). KEEP IN SYNC with FollowupEngine.gs _hasToLetPropertyGs_.
const _TO_LET_NOT_PROPERTY_NEXT = new Set(['him', 'her', 'me', 'us', 'them', 'you', 'know']);
function _hasToLetProperty(commentWords){
  for (let i = 0; i + 1 < commentWords.length; i++){
    if (commentWords[i] !== 'to' || commentWords[i + 1] !== 'let') continue;
    if (!_TO_LET_NOT_PROPERTY_NEXT.has(commentWords[i + 2])) return true;
  }
  return false;
}

// One outcome per entry, checked IN ORDER — the first rule that matches
// wins, same as a real telecaller reading top-to-bottom priority (e.g. a
// request to stop calling overrides whatever else the same comment says,
// so Do Not Disturb is checked before anything else; "booked elsewhere"
// is checked before the generic Not Interested, since it's the more
// specific and more useful signal when a comment mentions both).
// `signals` is the lean list of canonical words/phrases for this outcome
// — typo tolerance (see above) means each one only needs to be spelled
// out ONCE in its correct form, not once per misspelling. `test` is an
// escape hatch for the handful of rules that need independent conditions
// to co-occur without being a single fixed phrase (e.g. "incoming" +
// "barred" anywhere in the comment, not necessarily adjacent).
// This array was audited against a real batch of ~400 rows pulled from
// Apps Script's Unmatched_Comments_Log tab on 2026-08-28 (see
// UnmatchedCommentLogger.gs) — every addition/new entry below (marked at
// its own site) traces back to a genuine, RECURRING pattern in that
// batch, not a one-off. Two real, recurring phrases from that same batch
// were deliberately left OUT rather than guessed at: "BPCL" (appeared 5+
// times — "not giving BPCL", "bpcl not given" — meaning unconfirmed) and
// "already visited [some other project]" alone (visited OUR project vs a
// COMPETITOR's is genuinely ambiguous from the text alone, and guessing
// wrong here risks giving the OPPOSITE advice of what's actually true).
// Kept in sync with FollowupEngine.gs's identical OUTCOME_RULES_GS_ —
// mirror any future change there here too (and vice versa).
const OUTCOME_RULES = [
  // 2026-12-28 (Snehil, lead 2301893: "Ask for one more call"): the wording rmPilotRowWithTranscriptsGs_ (RmDailyPilot.gs) writes when the
  // AI heard "not interested" on a call too short to read. One more call, then close. KEEP IN SYNC with the twin.
  { outcome: 'Refused On Short Call', signals: ['refused on a short call'] },
  // 2026-11-25 (Snehil, lead 2282154): "don't call again n again, I will check and let you know" asks for FEWER calls, not for
  // no calls - it is still deciding, not Do Not Disturb. Checked BEFORE the DND rule. A plain "don't call again" stays DND.
  { outcome: 'Considering', test: function (c) {
      return /\b(do\s*not|don['\u2019]?t|dont|not to)\s+call\s+(me\s+)?(again\s*(n|and|&)\s*again|repeatedly|so\s+(many\s+times|much|often)|frequently|continuously|every\s*(day|time))\b/.test(c);
    } },
  // 2026-12-18 (17:00 generic-advice alert, user-approved): "please delete my contact number" = do not call.
  { outcome: 'Do Not Disturb', signals: ['do not call', 'dont call', 'not to call', 'stop calling', 'dnd'],
    test: function (c) { return /\b(delete|remove)\s+(my|his|her|their)\s+(contact\s+|mobile\s+|phone\s+)?(number|no|details|data)\b/.test(c); } },
  { outcome: 'Switched Off', signals: [
      'switch off', 'switched off', 'sw off', 'swoff', 'not reachable', 'unreachable', 'not contactable',
      'not constable', 'not contable', // 2026-12-18: typos of "not contactable" (17:00 generic-advice alert)
      'out of coverage', 'out of service', 'out of network', 'call forwarded', 'call forwarding',
      'voice mail', 'voice message', 'voicemail',
      // 'no incoming'/'incoming not avail(able)' — a real, recurring
      // telecom-technical complaint (line can't receive calls), same
      // family as the other network/service signals above it.
      'no incoming', 'incoming not avail', 'incoming not available',
    // 'unavailable' is checked as an exact word here, not a fuzzy signal —
    // it's a real, common way RMs log this outcome ("number unavailable"),
    // but as a fuzzy target its typo budget (2, at 11 letters) is wide
    // enough to also match "available" (2 edits away: insert "u","n"),
    // the literal opposite meaning. 'ivr' is the same real-world signal as
    // voicemail/voice message above (call reached an automated system, not
    // a person), just not phrased as "voice mail/message".
    ], test: (c, w) => (_anySignal(w, ['incoming']) && _anySignal(w, ['barred', 'not available']))
      || w.indexOf('unavailable') !== -1 || w.indexOf('ivr') !== -1 },
  { outcome: 'Wrong Number', signals: [
      'wrong number', 'invalid number', 'invalid no', 'wn',
      // 'not exist'/'does not exist' — a distinct, recurring phrasing of
      // the same underlying meaning as "invalid number" above.
      'not exist', 'does not exist', 'number doesnt exist',
    // 2026-09-03: real, recurring reversed phrasing the plain multi-word
    // signals above miss entirely — "Number is invalid"/"No.is invalid"
    // (noun-then-verb-then-adjective, not "invalid number"'s
    // adjective-then-noun) and "doesnt exist" as its own contracted
    // 2-word form (the existing 'does not exist' signal needs 3
    // CONSECUTIVE words and can never match a 2-word contraction). 'no'
    // paired with 'invalid' is safe despite being a near-universal word
    // elsewhere — 'invalid' itself is rare/specific enough that the AND
    // pairing still only fires on genuine wrong-number comments.
    ], test: (c, w) => (_anySignal(w, ['invalid']) && _anySignal(w, ['number', 'no']))
      || (_anySignal(w, ['exist']) && _anySignal(w, ['doesnt', 'does', 'not', 'nahi']))
      // 2026-12-20 (19 Dec 17:00 alert, user-approved): "Client said by mistake someone had shared his number".
      || (/\bby\s+mistake\b/.test(c) && /\b(shared|gave|given|put|entered)\s+(his|her|my|their|the)\s+(number|no)\b/.test(c)) },
  // 2026-12-21 (21 Dec 10:00 alert, user-approved new outcome): the person on this number says SOMEONE ELSE in the family made the
  // enquiry - "might be my daughter enquired ... will ask who enquired". Checked before Junk / Duplicate so "I didn't enquire, my
  // son did" is not closed as Not Enquired. KEEP IN SYNC with the twin.
  { outcome: 'Family Member Enquired', test: function (c) {
      return /\b(mom|mother|mummy|father|dad|papa|wife|husband|sons?|daughters?|brothers?|sisters?|family\s+members?|relatives?|nephew|niece|cousin|son\s+in\s+law|daughter\s+in\s+law)\s+([a-z]+\s+){0,2}(enquired|inquired|made\s+(the|an|this)\s+(enquiry|inquiry)|filled\s+(the\s+)?form)\b/.test(c)
        || /\bask\s+([a-z0-9]+\s+){0,4}who\s+(had\s+|has\s+)?(enquired|inquired|made\s+the\s+(enquiry|inquiry))\b/.test(c);
    } },
  // NEW outcome — real, recurring pattern: an RM flagging the LEAD ITSELF
  // as not genuine (fake/duplicate/accidental), not a real customer who
  // declined. Checked early, same tier as Wrong Number, since neither is
  // really about call OUTCOME at all — the lead isn't real to begin with.
  { outcome: 'Junk / Duplicate Lead', signals: [
      'fake enquiry', 'fake inquiry', 'duplicate lead', 'inquiry by mistake', 'enquiry by mistake',
      // 'casual inquiry' / 'casual enquiry' moved to Brochure Only (2026-12-17, user).
      // 2026-11-25 (Snehil, lead 2283431: "Seems like a fake lead"):
      'fake lead', 'fake client', 'fake customer', 'not a genuine lead', 'not genuine', 'spam lead',
      // 2026-12-17 (17:00 generic-advice alert, user-approved): "said he haven't enquired" - "Not Enquired" is its own CRM closing reason.
      'not enquired', 'not inquired',
    ], test: function (c) {
      return /\b(have|has|had|did|do|does)(n'?t|\s+not)\s+(made\s+|make\s+)?(any\s+)?(enquir|inquir)\w*/.test(c) || /\bnever\s+(enquir|inquir)\w*/.test(c)
        // 2026-12-28 (27 Dec 10:00 alert, user-approved): "He is probably looking for job" = not a property enquiry.
        || /\b(looking|searching)\s+for\s+(a\s+|an\s+|any\s+|some\s+)?(new\s+)?jobs?\b(?!\s+(change|location|transfer|switch))/.test(c) || /\bjob\s+seekers?\b/.test(c)
        // 2026-12-28 (28 Dec 17:00 alert): "she claim someone misuse my number for property inquiry" - somebody else used the number.
        || /\bmisus(e|ed|es|ing)\s+(my|his|her|their|the)\s+(number|no)\b/.test(c) || /\bsomeone\s+(is\s+|has\s+|was\s+)?us(ed|ing)\s+(my|his|her|their)\s+(number|no)\b/.test(c);
    } },
  // Customer saw/heard the call and actively ended it — a different
  // signal from RNR (never picked up at all) or Disconnected below (a
  // network/connectivity drop): this one means they chose not to talk, so
  // calling straight back is more likely to annoy than connect.
  // 2026-12-16 (17:00 generic-advice alert): what the customer actually SAID beats the call-handling word in the same note -
  // "not interested and he declined the call", "price is too high ... said busy", "in office, asked to connect evening",
  // "said already done and hung up", "busy ... Details shared in WhatsApp". Checked BEFORE Call Declined / Busy / Disconnected.
  // KEEP IN SYNC with the twin.
  // 2026-12-18 (17:00 generic-advice alert, user-approved): "not planning any visit ... not actively exploring properties ...
  // will connect with us if any requirement arises" = not looking now.
  { outcome: 'Not Interested', test: function (c) { return /\bnot\s+(interested|looking\s+(for|at)\s+(any\s+)?(property|flat|home|house))\b/.test(c)
      || /\bnot\s+(actively\s+)?exploring\b/.test(c) || /\bnot\s+planning\s+any\b/.test(c) || /\bif\s+any\s+requirement\s+(arises|arise|comes)\b/.test(c)
      // 2026-12-20 (19 Dec 17:00 alert, user-approved): "client declined interest" (AI call summary), "He said no no and call hangy",
      // "drop the plan of buying property", "Accordingly to profile he is not a client".
      || /\bdeclined\s+(any\s+|the\s+)?interest\b/.test(c) || /\bsaid\s+no\s+no\b/.test(c) || /\bdrop(s|ped)?\s+(the|his|her|their)\s+plan\b/.test(c)
      || /\b(according|accordingly)\s+to\s+(the\s+|his\s+|her\s+)?profile\b.*\bnot\s+a\s+client\b/.test(c)
      // 2026-12-21 (20 Dec 17:00 alert, user-approved): Hinglish "mai nahi dekh raha hu koi property" = not looking at any property.
      || /\b(nahi|nhi|nai)\s+dekh\s+(raha|rahe|rahi)\b(\s+[a-z]+){0,3}?\s+(propert\w*|propety|flats?|ghar|home|house)\b/.test(c)
      || /\bkoi\s+(propert\w*|propety|flat|ghar)\s+(nahi|nhi|nai)\s+dekh/.test(c)
      // 2026-12-22 (22 Dec 17:00 alert, user-approved): "just exploring, no plan for property now" = not looking now.
      || /\bno\s+plans?\s+(for|of|to)\s+(buy(ing)?\s+)?(any\s+|a\s+|the\s+)?(propert\w*|flats?|home|house)\b/.test(c)
      || /\bno\s+plans?\s+(as\s+of\s+|right\s+|for\s+)?now\b/.test(c)
      // 2027-01-01 (10:00 alert, lead 2306004): "Just enquired not a plan to invest in pune right now". KEEP IN SYNC with the twin.
      || /\b(not|don'?t\s+have|do(es)?\s+not\s+have|doesn'?t\s+have|not\s+having)\s+(a\s+|any\s+)?plans?\s+(to|of|for)\s+(buy|buying|invest|investing|purchase|purchasing)\b/.test(c); } },
  // 2026-12-22 (22 Dec 17:00 alert, user-approved): "said just exploring, not fixed yet for property" - still deciding. After
  // Not Interested, so a note that also says "no plan for property now" stays Not Interested.
  { outcome: 'Considering', test: function (c) { return /\bjust\s+exploring\b/.test(c) || /\bnot\s+(yet\s+)?fixed\s+(yet\s+)?(for|on)\s+(any\s+|the\s+|a\s+)?(propert\w*|flats?|home|house)\b/.test(c); } },
  // 2026-12-17 (17:00 generic-advice alert, user-approved advice): the customer only wanted the brochure ("just want to download
  // the brochure") - pitch the visit; and a customer waiting on RERA / an approval / the launch - keep the follow-up warm.
  { outcome: 'Brochure Only', test: function (c) {
      return /\b(just|only)\s+(want(s|ed)?|wanna|need(s|ed)?|like)\s+(to\s+)?(download|see|check|have|get|look\s+at)\s+(the\s+)?(project\s+)?brochure\b/.test(c)
        || /\b(just|only)\s+(downloaded|download)\s+(the\s+)?(project\s+)?brochure\b/.test(c) || /\bbrochure\s+only\b/.test(c)
        || /\bcasual(ly)?\s+(enquiry|inquiry|enquired|inquired|enquiring|inquiring)\b/.test(c); // 2026-12-17 (user): casual enquiry gets the same visit pitch
    } },
  { outcome: 'Waiting for RERA / Approval', test: function (c) {
      return /\bwait(s|ing)?\s+(for|till|until|on)\s+(the\s+)?(project\s+)?(rera|approvals?|launch|oc|possession\s+date|new\s+launch)\b/.test(c) || /\bwaiting\s+rera\b/.test(c);
    } },
  { outcome: 'Booked Elsewhere', test: function (c) {
      return /\b(final|finali[sz]ed?|booked|bought|purchased)\s+(somewhere|elsewhere|some\s*where)\b/.test(c) || /\balready\s+done\b/.test(c);
    } },
  { outcome: 'Budget Concern', test: function (c) { return /\bprice\s+(is\s+)?(too|very|bit|little|quite)?\s*(high|expensive)\b/.test(c); } },
  { outcome: 'DNP', test: function (c) {
      return /\b(need|needs|have|has)\s+to\s+(give\s+)?(a\s+)?call\s*back\b/.test(c) || /\bgive\s+(a\s+|him\s+|her\s+)?call\s*back\b/.test(c) ||
        /\b(asked|told|said)\s+(me\s+|us\s+)?to\s+connect\b/.test(c) || /\bconnect\s+me\s+(after|later|tomorrow|in\s+the\s+evening|evening)\b/.test(c) ||
        // 2026-12-22 (22 Dec 17:00 alert, user-approved): "he is saying to call afterwards" = call back later.
        /\bcall\s+(him\s+|her\s+|me\s+|them\s+)?after\s*wards?\b/.test(c);
    } },
  { outcome: 'Details Shared', test: function (c) {
      if (!/\b(said|told|asked|connected|spoke|discussed|talked)\b/.test(c)) return false; // a real talk, not "not answering, details shared"
      return /\b(details?|brochure|info)\s+(shared|sent)\b/.test(c) || /\b(shared|sent)\s+(the\s+)?(project\s+)?(details?|brochure|info)\b/.test(c);
    } },
  { outcome: 'Interested', test: function (c) {
      return /\b(drop|send|share)\s+me\s+(the\s+)?(project\s+)?(details?|brochure|info)\b/.test(c) ||
        /\b(said|asked|told)\s+(to\s+)?(send|share|drop)\s+(the\s+)?(project\s+)?(details?|brochure|info)\b/.test(c);
    } },
  { outcome: 'Call Declined', signals: [
      'hung up', 'hangup', 'disconnecting', 'disconnect the call', 'disconnect call', 'declined', 'declining', 'decline',
      'cut the call', 'call cut',
      // 'call rejected'/'rejected the call' — a very common, distinct
      // phrasing of the same active-decline meaning; 'disconect' is an
      // explicit typo alias (edit distance from 'disconnected' exceeds
      // the fuzzy-match budget at that word length, so it needs a literal
      // entry — same reasoning as 'buzy' below).
      'call rejected', 'rejected the call', 'disconect',
    // Bare "disconnect"/"disconnect -" only, anchored — a plain signal
    // match on the single word 'disconnect' would also swallow
    // "disconnected", which stays its own, later, pre-existing outcome.
    ], test: (c) => /^disconnect\s*-?\s*$/.test(c) },
  // 'buzy' listed explicitly, not left to typo tolerance — see
  // _typoBudget's comment on why 4-letter words match exactly only.
  // 2026-12-14: "he is in office" / "she is outside" (17:00 generic-advice alert) = busy right now.
  { outcome: 'Busy', signals: ['busy', 'buzy'], test: (c) => /\b(is|am|was)\s+(in|at)\s+(the\s+)?office\b/.test(c) || /\b(is|am)\s+outside\b(?!\s+(of\s+)?(india|the\s+country|country|city|town|station))/.test(c) },
  { outcome: 'Booked Elsewhere', signals: [
      'booked elsewhere', 'booked with another', 'purchased elsewhere', 'purchased another',
      'bought elsewhere', 'bought another', 'already bought', 'already purchased',
      'finalized another', 'finalised another', 'gone with another',
      // Broadened from requiring an explicit "elsewhere"/"another"
      // qualifier — real comments very often just say "already booked" /
      // "already finalized" and name the specific competing project
      // instead (which this engine has no way to recognize as a
      // competitor vs our own project — see this array's own top note).
      'already booked', 'already finalized', 'already finalised',
      'finalize the property', 'finalise the property',
    ] },
  // NEW outcome — real, recurring pattern: an RM flagging that this needs
  // a hand-off to another team/project ("cross call"/"cross pitch" —
  // Homesfy-internal shorthand). Checked at the same tier as Booked
  // Elsewhere, since both are "this needs a different kind of handling,
  // not another retry call" signals.
  { outcome: 'Needs Cross-Team Routing', signals: [
      'cross call', 'cross pitch', 'need a cross', 'need to cross', 'needs a cross',
    ],
    // 2026-12-18 (17:00 generic-advice alert, user-approved): "Number share with west team" = handed to another team.
    test: function (c) { return /\b(number|no|lead|contact|details?)\s+(share|shared|pass|passed|transfer|transferred|forward|forwarded|given)\s+(with|to)\s+(the\s+)?[a-z]+\s+team\b/.test(c); } },
  // NEW outcome, added 2026-09-03 — real, recurring pattern, audited
  // against a fresh ~2,500-comment Unmatched_Comments_Log export (after
  // fixing this same file's mirror's de-dup bug — see
  // UnmatchedCommentLogger.gs): by far the SINGLE LARGEST recurring
  // bucket in that batch was a customer already being worked by a
  // DIFFERENT RM or channel partner — "already in touch with RM X", "she
  // already touch with someone", "already discussed with other rtmi",
  // "already spoke to someone asking details directly". Distinct from
  // Booked Elsewhere (no purchase decision implied, just a duplicate/
  // overlapping lead) and from Needs Cross-Team Routing (that's the RM
  // asking for a hand-off; this is the CUSTOMER reporting they're already
  // someone else's). Checked at the same tier, since both mean "don't
  // just retry the call — this needs de-duplication/ownership resolved
  // first".
  { outcome: 'Already With Another RM/CP', signals: [
      'already in touch', 'already touch', 'in touch with someone', 'already discussed with',
      'already spoke to', 'already talked with', 'in contact with', 'has conversation with',
      'to other rm', 'touch with another', 'contact with another',
      // 2026-12-13: "already having word with someone" (17:00 generic-advice alert).
      'having word with', 'word with someone', 'already talking', 'already speaking',
      // 2026-12-14: "she is in touch other rm", "already had discussion with some(one) from our team".
      'in touch other', 'touch other rm', 'already had discussion',
    ], test: (c) => /\bhad\s+(a\s+)?discussion\s+with\s+(some|someone|somebody|other|another|our)\b/.test(c)
      // 2026-12-24: "Said had. A word for shapoorji" = the customer already spoke to someone.
      || /\b(said|says|told)\s+(he\s+|she\s+|they\s+|me\s+)?(has\s+|have\s+)?(already\s+)?had\s*\.?\s*(a\s+)?word\s+(for|with)\b/.test(c)
      // 2026-12-28 (27 Dec 17:00 alert, user-approved): "Client said he is discussed with Rajdeep sir" = a named colleague already has the customer.
      // The CUSTOMER must be the one who spoke: the RM's own "spoke to Sharma sir" is about the customer.
      || /\b(he|she|they|client|customer|cx)\s+(is\s+|has\s+|have\s+|had\s+|was\s+)?(already\s+)?(discussed|discussing|spoke|spoken|talked|talking)\s+(with|to)\s+(?!(my|his|her|their|your|our)\b)[a-z]+(\s+[a-z]+)?\s+(sir|madam|mam|ma'am)\b/.test(c) },
  // NEW outcome, added 2026-09-03 — same audit as above: the lead itself
  // is a channel partner/broker calling on a client's behalf, not the end
  // customer — a real, recurring, unambiguous pattern ("He is cp", "Its a
  // channel partners,", "Name is channel partner,,", "This is from tatva
  // real estate advisor,,"). Distinct from Junk/Duplicate Lead (a CP
  // enquiry is a genuine lead, just needing the CP handling process, not
  // a fake/accidental one) and from Already With Another RM/CP above
  // (this is about WHO the caller is, not who else is working the
  // customer). 'cp' as a bare 2-letter exact-match signal mirrors this
  // same file's existing precedent ('ni', 'wn', 'cb' above) — Homesfy-
  // internal telecalling shorthand this specific and this frequent is
  // safe at zero typo tolerance.
  { outcome: 'Channel Partner / Broker Lead', signals: [
      'channel partner', 'broker', 'brokers', 'cp', 'real estate advisor',
    ] },
  // NEW outcome — "BPCL" (Budget, Possession timeline, Configuration,
  // Location — Homesfy-internal shorthand, confirmed 2026-08-28) was left
  // out of the initial batch review since its meaning wasn't known yet;
  // real, recurring pattern (5+ occurrences: "not giving BPCL", "bpcl not
  // given", "not cleared BPCL"). Every observed real instance is negative
  // ("not sharing it"), so this requires BOTH 'bpcl' AND a nearby
  // negation word rather than assuming every mention is negative.
  { outcome: 'BPCL Not Shared', test: (c, w) => {
      if (!_anySignal(w, ['bpcl'])) return false;
      return _anySignal(w, ['not', 'nahi', 'didnt', 'doesnt', 'no']);
    } },
  // We only sell first-sale (developer/builder to buyer) — a client
  // wanting resale or rental was never in scope, so this is a genuine,
  // valid reason to close, same standing as Booked Elsewhere, not a
  // "lost interest" to chase. 'resale'/'resell'/'second hand'
  // name the property TYPE unambiguously, so they're safe as plain
  // signals ('to let' is not - see _hasToLetProperty). "rent"/"rental"/"renting" are NOT — "on rent currently but
  // wants own home" and "currently renting, wants to buy" both contain
  // those words while meaning the OPPOSITE of this outcome (describing
  // the client's PRESENT arrangement, not their ask). The test below only
  // fires when a rent word is paired with an actual seeking verb
  // (want/need/looking/require/search) AND there's no "current(ly)" in
  // the same comment — that combination is what actually distinguishes
  // "I need a place on rent" from "I currently rent".
  // 2026-12-18 (user, 10:00 alert 2297910 "MHADA mai flat laga hai"): government-scheme / lottery flat enquiry.
  { outcome: 'Government Housing Enquiry (Out of Scope)', signals: ['mhada', 'cidco', 'pmay', 'sra', 'lottery', 'awas yojana'] },
  // FE-3 (2026-10-13): 'to let' moved from `signals` into the test - as a plain phrase it matched "asked to let him know".
  { outcome: 'Resale / Rental (Out of Scope)', signals: ['resale', 'resell', 'second hand'],
    test: (c, w) => {
      if (_hasToLetProperty(w)) return true;
      if (!_anySignal(w, ['rent', 'rental', 'renting'])) return false;
      if (_anySignal(w, ['current', 'currently'])) return false;
      return _anySignal(w, ['want', 'wants', 'need', 'needs', 'looking', 'require', 'requires', 'searching', 'search']);
    } },
  { outcome: 'RNR', signals: [
      'rnr', 'cnr', 'nc', 'nr', 'not responding', 'no answer', 'no response', 'not answering', 'not answered',
      'didnt answer', 'not picking', 'did not pick', 'didnt pick', 'pickup the call', 'pick up the call',
      'do not pickup', 'do not pick up', 'call not answered', 'call not received', 'call not receive',
      'not received call', 'not received', 'call not respond', 'call not pick', 'call not picked', 'not receiving',
      // 'no respond'/'not respond'/'not response' — "respond"/"response"
      // used interchangeably by RMs, but neither fuzzy-matches the other
      // at their word lengths (edit distance 2 exceeds the budget of 1) —
      // a real, recurring miss, confirmed 4+ times in one batch alone.
      // 'not attending' and 'not able to connect' are distinct real
      // phrasings of the same "couldn't reach them" meaning.
      'no respond', 'not respond', 'not response', 'not attending', 'not able to connect',
    ] },
  // Bare "ring" is real telecalling shorthand ("Ring", "ring -") but ALSO
  // a real word in unrelated location context ("near ring road") — a plain
  // word signal would wrongly fire on the latter. The anchored regex only
  // matches when "ring"/"ring -" is the WHOLE comment, the same shape the
  // real shorthand notes actually take, not just any mention of the word.
  { outcome: 'Ringing / RNR', signals: ['ringing', 'rining'], test: (c) => /^ring\s*-?\s*$/.test(c) },
  // Word-boundary matching (not a bare substring) already keeps "disc"
  // from matching inside "discussed"/"discount"/"disclose" — see
  // _signalMatches, which only ever compares whole tokens.
  { outcome: 'Disconnected', signals: [
      'disconnected', 'call disc', 'disc', 'network issue', 'network problem', 'poor network',
      'call not connecting', 'call not connected', 'call not connect', 'not getting connected',
      'not connecting', 'not connected', 'call drop', 'blank call',
    ] },
  // NEW outcome, added 2026-09-03 — real, recurring pattern from the same
  // Unmatched_Comments_Log audit as Already With Another RM/CP above: the
  // call CONNECTED (unlike Disconnected/RNR above) but the audio itself
  // was unusable ("Voice not audible", "wasn't audible", "Voice prblm",
  // "Voice was cracking", "Not getting voice properly"). A genuinely
  // different problem from a dropped/never-connected call — the fix is
  // "retry or switch channel", not "the call failed to connect at all".
  // Bare 'audible'/'cracking' are included despite being single common
  // words because in this domain they are near-universally used to flag
  // exactly this problem (an RM has no reason to remark on audio quality
  // except to report it was bad) — same risk tolerance this file already
  // applies to other bare single-word signals like 'interested'/'busy'.
  { outcome: 'Voice Unclear', signals: [
      'voice not audible', 'not audible', 'audible', 'voice unclear', 'voice not clear', 'cracking',
      'voice problem', 'voice prblm', 'not getting voice', 'voice issue',
    ] },
  { outcome: 'Out of Station', signals: ['out of station', 'out station', 'out of town', 'not in town', 'travelling'] },
  // 2026-12-22 (22 Dec 17:00 alert, user-approved): "right in Ayodhya coming in next month so will call" = away, back next month.
  { outcome: 'Out of Station', test: function (c) { return /\b(coming|come|be|returning|return)\s+(back\s+)?(in\s+)?(the\s+)?next\s+(week|month)\b/.test(c) || /\bback\s+(in\s+)?(the\s+)?next\s+(week|month)\b/.test(c); } },
  // Contact has no WhatsApp at all, or it's unreachable there — a
  // different signal from WhatsApp Sent below (a text WAS sent, just not
  // yet answered): this one means texting isn't an option for this
  // contact, so don't keep defaulting back to WhatsApp. Checked first for
  // exactly that reason.
  { outcome: 'WhatsApp Unavailable', test: (c, w) => _anySignal(w, ['whatsapp', 'wp', 'wa']) && _anySignal(w, ['not on', 'not available']) },
  // 'dwm' alone is enough — it already spells out "Dropped WhatsApp
  // Message" as one abbreviation, nothing else needed to confirm it.
  { outcome: 'WhatsApp Sent', signals: ['dwm', 'textedon'],
    // Broadened past the literal word "whatsapp" — "wp"/"wa" shorthand,
    // "whats app"/"whats up" (both common autocorrect mangles of
    // "whatsapp"), and the many verbs RMs actually use for the same
    // action (dropped/shared/sent/pinged/texted a message). Bare "msg"/
    // "message"/"text" without a named channel still counts — in this
    // telecalling shorthand it's WhatsApp by convention. Both "drop" and
    // "dropped" are listed (not just one) deliberately — a 3-letter
    // suffix like "-ped" isn't a typo of the base word, it's a different
    // inflected FORM, so typo-tolerance alone (by design — see
    // _typoBudget) won't bridge "drop" to "dropped" the way it bridges
    // "recieved" to "received". 'textedon' (no space) is the same idea:
    // a missing-space glue of two real words, not a misspelling of one.
    test: (c, w) => _anySignal(w, ['whatsapp', 'whats app', 'whats up', 'wp', 'wa', 'msg', 'mesg', 'message', 'text']) &&
      _anySignal(w, ['drop', 'dropped', 'shared', 'share', 'sent', 'pinged', 'texted']) },
  // Checked before the generic "shared/sent details" match below, since
  // "shared X on whatsapp" would otherwise also satisfy that pattern.
  // 2026-12-19 (user: "DS means details shared", lead note "DS" in the 17:00 alert).
  { outcome: 'Details Shared', signals: ['ds'], test: (c, w) => _anySignal(w, ['shared', 'share', 'sent']) && _anySignal(w, ['detail', 'brochure', 'project', 'info'])
    // 2026-12-29 (29 Dec 17:00 alert, lead 2304273): "projects details send" = the RM sent them. Not a request ("asked / wants / will ... details send").
    || (/\bdetails?\s+send\b/.test(c) && !/\b(ask\w*|want\w*|need\w*|please|pls|plz|will|request\w*|to\s+get)\b/.test(c)) },
  // Checked before Visit Arranged below — "visit done"/"visited" is the
  // opposite moment (post-visit) from "visit scheduled"/"visit arranged"
  // (pre-visit), and needs its own follow-up action, not a confirm-
  // attendance reminder for a visit that already happened.
  { outcome: 'Visit Completed', signals: [
      'visit done', 'visited site', 'site visited', 'visit completed', 'came for visit', 'visited the project',
    ],
    // 2026-12-31 (17:00 alert, lead 2305653): "Client have visited this project yesterday" - not "has not visited this project". KEEP IN SYNC with the twin.
    test: (c) => { return /\bvisited\s+(this|our)\s+project\b/.test(c) && !/\b(not|never|haven'?t|hasn'?t|didn'?t)\s+(\w+\s+){0,2}visited\b/.test(c); } },
  { outcome: 'Visit Arranged', signals: [
      'site visit', 'visit scheduled', 'visit arranged', 'visit booked', 'visit fixed', 'visit confirmed',
      'will visit', 'coming for visit', 'visit planned',
    // 2026-12-14: "comming on next weekend" (spelling fixed above) - a planned visit day.
    ], test: (c) => /\bcom+ing\s+(on\s+)?(this\s+|next\s+|coming\s+)?(weekend|saturday|sunday)\b/.test(c) ||
      /\b(will|going\s+to)\s+(going\s+to\s+)?come\s+(at\s+|on\s+|this\s+|next\s+)?(weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow)\b/.test(c) }, // 2026-12-16: "will going to come at Sunday"
  // Checked before Budget Concern — a loan/paperwork update often also
  // mentions amounts, but "in process" is the more specific, more useful
  // signal (keep warm and check status, not "find a cheaper option").
  { outcome: 'Loan In Process', signals: ['document submitted', 'bank process'],
    test: (c, w) => _anySignal(w, ['loan']) && _anySignal(w, ['process', 'sanction', 'approval']) },
  // "not looking"/"no requirement"/"not requirement" cover every "not
  // looking for property"/"not looking any property"/etc. variant on
  // their own (all contain "not looking" as a substring) — a real-estate
  // lead's "not looking" is unambiguous enough in this domain not to need
  // the fuller phrase spelled out.
  { outcome: 'Not Interested', signals: [
      'not interested', 'no interest', 'no longer interested', 'not looking',
      'no requirement', 'not requirement', 'dropped the plan', 'dropped the idea', 'ni',
      // 2026-12-16: "has no plans to invest or buy a property" (13:00 generic-advice alert).
      'no plans to invest', 'no plan to invest', 'no plans to buy', 'no plan to buy', 'no plans to purchase',
      'no plan to purchase', 'not planning to buy', 'not planning to invest',
    ],
    // 2026-12-13: the RM's own "CLOSE." / "CLOSE -" at the start of a note (17:00 generic-advice alert). Needs the
    // punctuation so "close to station" never reads as a close request.
    test: (c) => { return /^closed?\s*[.:,!\/-]/.test(c)
      // 2026-12-24: "doesnt want to entertain more".
      || /\b(does\s*n[o'\u2019]?t|doesnt|did\s*n[o'\u2019]?t|didnt|not)\s+(want\s+to|wants\s+to|wanna)\s+entertain\b/.test(c); } },
  // "considering"/"thinking" checked before the bare "interested" match,
  // since a comment like "will think and let us know if interested" should
  // read as still-deciding, not a firm expression of interest.
  { outcome: 'Considering', signals: [
      'consider', 'think about', 'will think', 'will get back', 'need some time', 'need time', 'will discuss',
      // 'will update'/'will let you know'/'will let know'/'will check'/
      // 'will confirm' — real, very common RM shorthand for the same
      // "still deciding, will come back to us" meaning as 'will get
      // back' above, just phrased differently.
      'will update', 'will let you know', 'will let know', 'will check', 'will confirm',
    ],
    // 2026-12-18 (17:00 generic-advice alert, user-approved): "will only get back", "will only call and get back".
    // 2026-12-21 (20 Dec 17:00 alert, user-approved): "He said hold for this month", "her plan is on hold" - not ready yet.
    // A call put on hold is not a decision on hold.
    test: function (c) { return /\bwill\s+([a-z]+\s+){1,3}get\s+back\b/.test(c)
      // 2027-01-02 (10:00 alert, lead 2306798): the client said "I was just browsing" on the call - not the RM asking "are you just browsing?".
      || (/\b(just|only|simply)\s+brows(e|ing)\b/.test(c) && !/\b(are|were)\s+you\s+(just|only|simply)\s+brows/.test(c))
      || ((/\bon\s+hold\b/.test(c) || /\bhold\s+(it\s+)?(for|till|until)\s+(this|next|a|the|some|few|\d)/.test(c)) && !/\bcall\s+(is\s+|was\s+)?(put\s+)?on\s+hold\b/.test(c)); } },
  // 2026-12-29 (29 Dec 10:00 alert, lead 2304794): "Expecting lesser price", "Pricing issue", "Price is concern", "Pricing feel higher" - not
  // "pricing is not a concern" / "no price issue". KEEP IN SYNC with the twin.
  { outcome: 'Budget Concern', signals: ['budget', 'expensive', 'too high', 'high price', 'costly', 'cant afford', 'cannot afford', 'out of budget'],
    test: (c) => { return /\b(expect\w*|want\w*|need\w*|ask\w*\s+for|looking\s+for)\s+(?:\w+\s+){0,3}(less|lesser|lower|low|reduced|cheaper)\s+(price|pricing|rate|cost)s?\b/.test(c)
      || (/\b(price|pricing)\s+(is\s+)?(an?\s+)?(issue|concern|problem)s?\b/.test(c) && !/\b(no|not\s+an?|without)\s+(any\s+)?(price|pricing)\s+(issue|concern|problem)/.test(c))
      || /\b(price|pricing)\s+(is\s+|are\s+)?(feels?\s+|seems?\s+|looks?\s+)?(quite\s+|bit\s+|little\s+)?(on\s+the\s+)?higher\b/.test(c); } },
  // 2026-12-14: "He asked for the details" (17:00 generic-advice alert).
  { outcome: 'Interested', signals: ['interested', 'asked for details', 'asked for the details', 'asked details', 'wants details', 'want details'] },
  { outcome: 'DNP', signals: [
      'call again', 'dnp', 'call back', 'callback', 'call later', 'call after', 'call tomorrow',
      'requested callback', 'asked to call', 'cb',
      // 2026-12-14: "Not right time to discuss anything" (17:00 generic-advice alert).
      'not right time', 'not the right time', 'not a right time', 'not a good time', 'not good time',
    // "call me <time>"/"connect <time>"/Hindi "<time> baje call karo" —
    // the plain multi-word `signals` above only ever match CONSECUTIVE
    // words with nothing between them, so "call me tomorrow"/"call me
    // back" never matches "call tomorrow"/"call back" because of the
    // inserted "me" — this was, by a wide margin, the single biggest
    // recurring miss found in a real batch of Unmatched_Comments_Log rows
    // (dozens of comments shaped exactly like "SHE SAID CALL ME 3.30 PM" /
    // "asked me to connect tomorrow at 11 Am").
    ], test: (c) => {
      if (/\bcall\s+me\b/.test(c)) return true;
      // 2026-12-20 (19 Dec 17:00 alert, user-approved): "Do call for project confirmation".
      if (/\bdo\s+call\s+(for|on|at|after|later|tomorrow|again)\b/.test(c)) return true;
      if (/\b(asked|told|said)\s+(me\s+)?to\s+connect\b/.test(c)) return true;
      if (/\bconnect\s+(on|at|after|tomorrow|back|evening|later)\b/.test(c)) return true;
      // 2026-12-29 (29 Dec 17:00 alert, lead 2305065): "Currently at travel call them latter".
      if (/\bcall\s+(him|her|them|back)\s+(up\s+)?later\b/.test(c)) return true;
      // 2027-01-02 (17:00 alert, lead 2307006): "still driving" - the client could not talk, call back later. Not "is driving distance".
      if (/\b(is|was|still|currently|while)\s+driving\b(?!\s+distance)/.test(c)) return true;
      if (/\bcall\s*karo\b/.test(c)) return true; // Hindi/Hinglish "call karo" = "call [me]"
      // 2026-12-16: "need to call thursday" / "call on monday" - a call agreed for a named day (13:00 generic-advice alert).
      if (/\bcall\s+(on\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(c)) return true;
      return false;
    } },
  // RM-side admin note (a scheduled follow-up wasn't done in time), not
  // anything the client said — but frequent and unambiguous enough, with
  // a clear next action, to earn a real outcome instead of the generic
  // "no keyword" bucket.
  // 2026-12-17 (10:00 generic-advice alert): "N/A" usually means the customer was "not available" (not reached) - except
  // "N/A plot(s)" / "NA land", which is a non-agricultural plot (a requirement, read further down). A plain "not available" is
  // the same, unless it is about inventory ("2bhk not available"). After DNP, so "not available, call tomorrow" is a callback.
  // 2026-12-19 (10:00 alert, user-approved): "Cx mom told to text in wps his son will reply" - a family member answered, not the
  // customer. Needs the family word right before picked/answered/told/said, so "said his son will decide" does not fire.
  { outcome: 'Family Member Answered', test: function (c) {
      return /\b(mom|mother|mummy|maa|father|dad|papa|wife|husband|son|daughter|brother|sister|family\s+member|relative)\s+([a-z]+\s+){0,2}(picked|answered|received|attended|told|said)\b/.test(c)
        // 2026-12-22 (22 Dec 17:00 alert, user-approved): "spoke to third person" - someone other than the customer answered.
        || /\b(spoke|spoken|talked|speak|talk)\s+(to|with)\s+(a\s+|the\s+)?(third|3rd)\s+person\b/.test(c) || /\b(third|3rd)\s+person\s+(picked|answered|received|attended)\b/.test(c)
        || /\bsome\s*(one|body)\s+else\s+(picked|answered|received|attended)\b/.test(c);
    } },
  { outcome: 'RNR', test: function (c) {
      if (/\bn\s*\/\s*a\b(?!\s*(plots?|lands?)\b)/.test(c)) return true;
      if (/^\s*(client|customer|cust|lead|he|she)?\s*(is\s+)?na\s*[.!]*\s*$/.test(c)) return true;
      return /\bnot\s+available\b/.test(c) && !/\b(flats?|units?|inventory|options?|plots?|projects?|stock|\d?\s*bhk|propert(y|ies)|shops?|offices?|parking)\s+(is\s+|are\s+)?(currently\s+)?not\s+available\b/.test(c);
    } },
  { outcome: 'Follow-up Missed', signals: ['followup missed', 'follow up missed'] },
  // NEW outcome — genuinely ambiguous whether "already visited [X]" means
  // OUR project or a COMPETITOR's from the comment text alone (originally
  // left out of the batch review for exactly this reason). Resolved with
  // a suggestion that's useful either way, per explicit request: sharing
  // a few DIFFERENT project options gives the client something new to
  // compare regardless of which case it actually is, rather than trying
  // (and risking getting wrong) to diagnose which one it is.
  { outcome: 'Already Visited (Other Project)', signals: [
      'already visited', 'has already visited', 'has visited', 'visited already', 'already visit',
    ] },
  // 2026-12-26 (25 Dec 17:00 alert, user-approved): "Looking in Punjab" - wants a home in a city we rarely or never sell in (about 25 such
  // notes in 60 days). "Nashik road" / "Mysore road" / "Satara road" are areas of our own cities.
  { outcome: 'Other City (Out of Scope)', test: (c) => { return /\b(?:looking|searching)\s+(?:(?:only|for|at|in|a|an|any|some|the|his|her|their|own|home|house|propert(?:y|ies)|flats?|plots?|villas?|land|options?|\d(?:\.\d)?\s*bhk)\s+){0,6}(?:punjab|chandigarh|mohali|ludhiana|amritsar|jalandhar|haryana|panipat|delhi|gurgaon|gurugram|noida|ghaziabad|faridabad|lucknow|kanpur|varanasi|ayodhya|agra|meerut|dehradun|jaipur|udaipur|jodhpur|rajasthan|gujarat|ahmedabad|surat|vadodara|baroda|rajkot|indore|bhopal|nagpur|nas(?:h)?ik|aurangabad|kolhapur|solapur|satara|goa|kolkata|patna|bihar|ranchi|jharkhand|raipur|bhubaneswar|odisha|guwahati|assam|kerala|kochi|cochin|trivandrum|coimbatore|mysore|mysuru|mangalore|vizag|visakhapatnam|vijayawada|tirupati|jammu|kashmir)\b(?!\s*(?:road|rd|highway|phata|bypass)\b)/.test(c); } },
  // 2026-12-14 (10:00 generic-advice alert, a Pune plot lead): the RM has nothing that matches and/or has already
  // suggested alternatives ("not any option, already suggested 2 options"). The next step is to ask whether a
  // suggested option works, else close - not a fresh requirement call. Before Requirement Noted, which would
  // otherwise take the "looking plot in ..." half of such a note.
  { outcome: 'No Matching Option', test: (c) => {
      if (/\b(no|not any|dont have any|do not have any|not having any|no other)\s+(matching\s+|suitable\s+|such\s+)?(option|options|inventory)\b(?!\s+but\b)/.test(c)) return true; // not "no option but to wait"
      // 2026-12-31 (17:00 alert, lead 2305492): "i pitch other options bt he denied" - not a plan ("will pitch other options"). KEEP IN SYNC with the twin.
      if (/\bpitch\s+(\d+\s*)?(other|alternate|alternative)\s+options?\b/.test(c) && !/\b(will|shall|to|can|could|should|would|must|pls|please|let\s+me)\s+pitch\b/.test(c)) return true;
      return /\b(suggested|pitched|gave|given)\s+(\d+\s*)?(other\s+|alternate\s+|alternative\s+)?options?\b/.test(c);
    } },
  // 2026-12-28 (28 Dec 10:00 alert; Snehil: "csop is customer sale of property"): "Csop , no funds as of now" - the client must sell their own
  // property before they can buy. After every call result, before Requirement Noted. KEEP IN SYNC with the twin.
  { outcome: 'Own Property Sale First', test: (c) => { return /\b(csop|c\.s\.o\.p|customer\s+sale\s+of\s+property)\b/.test(c)
      && !/\b(no|not\s+a|not|without)\s+(csop|c\.s\.o\.p)\b/.test(c) && !/\bcsop\s+(is\s+)?(done|completed|over)\b/.test(c); } },
  // 2026-12-28 (28 Dec 17:00 alert): "location issue" (lead 2270828), "has location concern" - the project's area does not suit the client.
  // The next step is their preferred area, not a general call. After every call result, before Requirement Noted. KEEP IN SYNC with the twin.
  { outcome: 'Location Not Suitable', test: (c) => { return /\blocation\s+(is\s+)?(an?\s+|the\s+)?(main\s+)?(issues?|problem|concern|mismatch|not\s+suitable)\b/.test(c)
      && !/\b(no|not\s+an?|without)\s+location\s+(issues?|problem|concern)\b/.test(c); } },
  // NEW outcome, deliberately LAST — only reached once nothing more
  // specific matched anywhere above. RM logged what the customer WANTS
  // (budget/BHK/location — "Looking for 2bhk in 1.5cr", "1bhk in 50L")
  // but no call OUTCOME at all — every rule above describes what HAPPENED
  // on a call; this is the one case where nothing happened, or at least
  // nothing was said about it. This was easily the single LARGEST bucket
  // in a real batch of Unmatched_Comments_Log rows — dozens of comments
  // shaped exactly like this, previously all landing on the fully-generic
  // "Update"/no-keyword-match fallback.
  { outcome: 'Requirement Noted (No Status)', signals: ['client wants', 'customer wants'],
    // A `signals` phrase list alone missed the MORE common real shape:
    // "Looking 2bhk under 50 lac" (no "for"), not "Looking FOR 2bhk...".
    // Requires BOTH a seeking word AND an actual property-shape mention
    // (BHK count, budget unit, or property type) — same defensive pairing
    // as the Resale/Rental rule above — so a bare "looking" elsewhere in
    // an unrelated sentence can't misfire this; this rule is deliberately
    // LAST anyway, so everything more specific has already had first
    // refusal by the time it runs.
    test: (c, w) => {
      // 2026-12-19 (10:00 alert, user-approved): "Inquired for pwc dhanori" - an enquiry about a named project/area.
      if (/\b(inquired|enquired|inquiry|enquiry|inquire|enquire)\s+(for|about|regarding)\s+[a-z0-9]/.test(c)) return true;
      // 2026-12-26 (25 Dec 10:00 alert, user-approved): the whole note is an area, "near hebbal".
      if (/^\s*(near|nearby|around)\s+[a-z]{3,}(\s+[a-z]+){0,2}\s*[.,]*\s*$/.test(c) &&
        !/\b(by|to|him|her|his|me|my|it|the|future|evening|morning|noon|afternoon|night|time|week|month|station|metro|office|home|house|school|hospital|possession|completion|budget)\b/.test(c)) return true;
      // 2026-12-20 (19 Dec 17:00 alert, user-approved): "need nearing handover project not ok with underconstruction" - wants a
      // ready / near-possession home.
      if (/\bnot\s+(ok|okay|fine|comfortable)\s+with\s+under\s*-?\s*construction\b/.test(c) || /\bnearing\s+(handover|possession)\b/.test(c)) return true;
      // 2026-12-21 (20 Dec 17:00 alert, user-approved): "need within 10k persft near bannerugatta" - "need / required" ask too,
      // and a rate per square foot is a budget.
      if (!_anySignal(w, ['looking', 'want', 'wants', 'searching', 'search', 'need', 'needs', 'required', 'requirement'])) return false;
      if (/\bper\s*s(q\.?\s*)?ft\b|\bpersq?ft\b|\b\d+\s*k?\s*(\/\s*)?(psf|sft|sq\.?\s*ft)\b/.test(c)) return true;
      // "2bhk"/"3bhk" (digit glued directly to "bhk", no space) is
      // extremely common and can NEVER match as a fuzzy word signal — a
      // leading digit makes the whole token "2bhk", not "bhk", and short
      // words like "bhk" get zero typo tolerance (see _typoBudget) —
      // checked directly against the raw comment text instead of the
      // tokenized word list for exactly that reason.
      if (/\d\s*bhk\b/i.test(c)) return true;
      // Deliberately no 'rent' here — "currently on rent, wants to buy"
      // is a real, tested case (their PRESENT situation, not what they
      // want) that would otherwise misfire; genuine rental-seeking is
      // already handled by the dedicated Resale/Rental rule above, which
      // has its own currently/current exclusion for exactly this reason.
      return _anySignal(w, [
        'cr', 'crore', 'lac', 'lacs', 'lakh', 'lakhs', 'sqft', 'carpet',
        'plot', 'shop', 'commercial', 'office', 'flat', 'penthouse',
        'villa', 'rowhouse', 'property',
        // 2026-12-17: plurals - short words get no typo tolerance, so "plots" never matched "plot" (10:00 alert, "Looking for N/A plots").
        'plots', 'flats', 'shops', 'offices', 'properties', 'villas', 'rowhouses', 'bungalow', 'bungalows', 'land', 'lands',
        // 2026-12-13: a possession timeline or ready-to-move ask is a requirement too (17:00 generic-advice alert).
        'possession', 'ready to move', 'rtmi', 'rtm',
      ]);
    } },
  // 2026-12-23 (10:00 alert, user-approved): "Disscution on WhatsApp" - they did talk, on WhatsApp, but the note does not say what was
  // agreed. Deliberately LAST, so any clearer result in the same note decides instead. A plan, a request or a negative ("will
  // discuss / wants to chat on WhatsApp", "no discussion on WhatsApp", "pending") is not a discussion that happened.
  { outcome: 'Discussed on WhatsApp', test: function (c) {
      const talk = '(diss?c[uo](s{1,2}|t)(ions?|ed)|chat|chats|chatted|chatting|talked|spoke|spoken|conversation|convo)';
      const wa = '(what\'?s\\s*-?\\s*app|whatsup|wps|wp|wa)';
      if (/\b(pending|tomorrow)\b/.test(c)) return false;
      if (new RegExp('\\b(to|((will|shall|can|could|would|should|wants?|wanted|needs?|asked|asking|prefers?|please|pls|only|no|not|never|didn\'?t|said|says|told)\\s+([a-z]+\\s+){0,2}))\\s*' + talk + '\\b').test(c)) return false;
      return new RegExp('\\b' + talk + '\\s+([a-z]+\\s+){0,3}(on|over|in|via|through|by|thru)\\s+(his\\s+|her\\s+|the\\s+)?' + wa + '\\b').test(c)
        || new RegExp('\\b' + wa + '\\s+(diss?c[uo](s{1,2}|t)(ions?|ed)|chatted|conversation|convo|chat\\s+(done|happened|started))\\b').test(c);
    } },
  // 2026-12-24 (17:00 alert, user-approved): "Client is not in Bangalore" = away. LAST, so a budget, a callback or any other
  // clearer result in the same note decides instead.
  { outcome: 'Out of Station', test: (c) => { return /\bnot\s+(currently\s+|right\s+now\s+)?in\s+(bangalore|bengaluru|blr|mumbai|navi\s+mumbai|pune|thane|hyderabad|hyd|delhi|india|the\s+city|city)\b/.test(c); } },
];

// Real telecalling shorthand repeats enormously — the same exact comment
// text ("MSG dropped", "Interested", "Busy") gets logged under hundreds of
// different leads (see the Movement tab's Unmatched Comments export, whose
// whole premise is grouping by repeated exact text). Fuzzy signal matching
// is real work per call — a comment that matches nothing sweeps every rule
// before giving up, worst case — so re-running it on text this repetitive,
// once per lead instead of once per DISTINCT text, is the difference
// between a render that's instant and one that visibly freezes the tab on
// a sheet with thousands of rows. Keyed on the untouched input, matching
// exactly what every caller passes.
const _inferOutcomeCache = new Map();
function inferOutcome(comment){
  const cached = _inferOutcomeCache.get(comment);
  if (cached !== undefined) return cached;
  const result = _inferOutcomeUncached(comment);
  _inferOutcomeCache.set(comment, result);
  return result;
}
function _inferOutcomeUncached(comment){
  const call = splitCallStatus(comment);
  if (call.key && (!call.text || /^[\s\-_./]+$/.test(call.text))) return CALL_STATUS_OUTCOME[call.key] || 'No Real Update';
  const c = fixSpelling(call.text.toLowerCase());
  // A placeholder with no real content — a bare "-", ".", "/", or similar
  // punctuation-only note some RMs log when there's nothing to report (by
  // a wide margin the single most common "unmatched" comment in practice —
  // see the Movement tab's Unmatched Comments export). Checked before
  // anything else: there's no keyword TO match here, and without this it
  // fell through to the generic Update/"no clear signal" fallback looking
  // exactly like a genuine unclassifiable comment, when really there's no
  // comment here to classify in the first place.
  if (/^[\s\-_./]+$/.test(c)) return 'No Real Update';
  const words = _wordsOf(c);
  for (const rule of OUTCOME_RULES) {
    if ((rule.signals && _anySignal(words, rule.signals)) || (rule.test && rule.test(c, words))) return rule.outcome;
  }
  return 'Update';
}

// One-time cleanup: an earlier version of this dashboard offered optional
// Claude-reviewed follow-up suggestions, backed by an API key and a
// suggestion cache in local storage. That feature has been removed — this
// clears out any leftover key/cache so nothing unused lingers behind.
try {
  localStorage.removeItem('gsl_claude_api_key');
  localStorage.removeItem('gsl_ai_suggestion_cache_v1');
} catch (e) {}

// One suggested next action per inferOutcome() result — same keyword-based,
// best-effort inference (no separate Outcome column in the sheet), applied
// to region-email issue rows so each lead carries a concrete "what to do
// next" instead of just a bare comment count.
const FOLLOWUP_SUGGESTIONS = {
  'Do Not Disturb': "Client indicated they don't want to be called — cross-call once to verify this is a genuine do-not-call request before logging it as DND and stopping outreach; once confirmed, re-engage only via an approved channel (SMS/email) if policy allows.",
  'Switched Off': 'Phone was switched off, out of service/network, or otherwise unreachable — retry later today; try an alternate number if one is on file.',
  'Wrong Number': 'Number appears incorrect — verify the contact number with the source/RM before calling again.',
  'Junk / Duplicate Lead': 'RM flagged this as not a genuine lead (fake/duplicate/accidental enquiry) — verify quickly, then close with the right reason instead of continuing normal follow-up.',
  'Call Declined': "Customer saw or heard the call and actively ended/declined it — they're avoiding contact right now, so calling straight back is more likely to annoy than connect. Try a different time of day, or switch to WhatsApp/SMS first.",
  'Busy': 'Line was busy — retry within a few hours.',
  'Booked Elsewhere': "Client says they've booked/purchased elsewhere — confirm this is genuinely final before closing; don't assume dead until it's verified.",
  'Needs Cross-Team Routing': "RM flagged this needs a cross-call/cross-pitch handoff to another project or team — confirm that hand-off actually happened rather than letting it sit untouched.",
  'Already With Another RM/CP': "Customer says they're already being worked by a different RM or channel partner — confirm who actually owns this customer and resolve the duplicate before continuing normal follow-up on both copies.",
  'Channel Partner / Broker Lead': "The lead itself is a channel partner/broker calling on a client's behalf, not the end customer — verify quickly and route through the CP process rather than treating this as a direct-customer follow-up.",
  'BPCL Not Shared': "Customer hasn't shared their BPCL (Budget, Possession timeline, Configuration, Location) — keep working to pin these down; without them it's hard to pitch a relevant option.",
  'Other City (Out of Scope)': "Client wants a home in a city we rarely or never sell in. Check with your TL if we have a project there; if not, ask if they would invest in one of our cities (Mumbai, Thane, Navi Mumbai, Pune, Bangalore, Hyderabad), else close the lead.",
  'Government Housing Enquiry (Out of Scope)': "Client's enquiry is about a government-scheme / lottery flat (MHADA, CIDCO, SRA, PMAY) - not a client for us, as those flats have a lock-in period before they can be sold. Ask if they want to invest more (another property); if yes, profile and pitch, if not, close the lead with this as the reason.",
  'Resale / Rental (Out of Scope)': "Client is looking for resale or rental, not a new first-sale (developer/builder) property — we don't work that segment. Close with this as the reason rather than treating it as lost interest.",
  'RNR': 'No response — retry at a different time of day; consider a WhatsApp follow-up.',
  'Ringing / RNR': 'Rang but no pickup — retry at a different time of day.',
  'Disconnected': "Call dropped, didn't connect, or connected with no response — retry; flag the number if this keeps happening.",
  'Voice Unclear': 'Call connected but audio was unclear or cracking — retry the call, or switch to a WhatsApp call/voice note if the network keeps degrading.',
  'Out of Station': "Client is travelling — schedule the follow-up for when they're back rather than repeat-calling now.",
  'WhatsApp Unavailable': "This contact isn't reachable on WhatsApp (or doesn't have it) — stick to voice calls or SMS instead of defaulting back to a WhatsApp text.",
  'WhatsApp Sent': 'A WhatsApp/text message was sent or dropped but not yet followed by a call — a text may go unseen, call to confirm.',
  'Details Shared': 'Project details were shared — follow up to gauge interest and answer any questions before it goes cold.',
  'Visit Completed': "Site visit already happened — call within 24 hours for feedback while it's fresh, and push toward the next concrete step.",
  'Visit Arranged': 'A site visit is arranged — confirm attendance close to the date, and follow up right after for feedback.',
  'Loan In Process': "Loan/paperwork is in process on their end — check status periodically and keep them warm, don't let this go cold.",
  'Not Interested': 'Client indicated no interest (or no current requirement) — confirm this is final, then close with a clear reason if so.',
  'Considering': 'Client is still deciding — schedule a follow-up in a few days rather than calling again immediately.',
  'Budget Concern': 'Budget was raised as a concern — check for a better-fit option or payment plan before the next call.',
  'Interested': 'Client showed interest — move quickly to the next step (site visit, documents, or pricing).',
  'DNP': 'Client asked to be called back later — schedule the follow-up call.',
  'Follow-up Missed': 'A scheduled follow-up was missed — reach out right away to catch up before it goes any staler.',
  'Brochure Only': 'Customer only wanted the brochure / made a casual enquiry - tell them prices in this market rise fast, and that a site visit is the best way to understand the project and the market; fix a visit.',
  'Waiting for RERA / Approval': 'Customer is waiting for RERA / an approval - keep the follow-up going to build a good rapport, and help them as soon as it is out.',
  'Own Property Sale First': 'Client has to sell their own property before buying (CSOP). Ask how far the sale is - listed, buyer found, expected amount and date - and fix the next call around that date; keep sharing suitable options meanwhile.',
  'Location Not Suitable': 'The location of the project does not suit the client. Ask which areas they prefer and share 2-3 options there; if we have nothing in those areas, close the lead with that reason.',
  'Refused On Short Call': 'The client said no on a short call. Call once more to confirm it is final; if they still say no, close the lead with that reason.',
  'No Matching Option': "RM has no option that matches what the customer wants, or has already suggested alternatives. Ask whether any suggested option works; if none fits, close the lead with the reason that nothing matches rather than calling again.",
  'Already Visited (Other Project)': "Client mentioned already visiting a project — unclear from the comment whether it's ours or a competitor's. Either way, share details on a couple of DIFFERENT project options to keep them engaged and give them something new to compare, rather than re-pushing the same one.",
  'Family Member Answered': 'A family member answered, not the customer - send the WhatsApp they asked for today, then call the customer directly and log what they say.',
  'Discussed on WhatsApp': "The discussion happened on WhatsApp but the note does not say what was agreed - call to confirm it (budget, size, timeline), fix a site-visit date and log what was agreed.",
  'Family Member Enquired': "The person on this number says a family member made the enquiry - ask for that person's number or a good time to reach them, share the details with them and speak to them directly. Don't close it as Not Enquired.",
  'Requirement Noted (No Status)': "RM logged the customer's stated requirement (budget/BHK/location) but no call outcome — call and pin down where this actually stands, then log a real status, not just the requirement.",
  'No Real Update': "RM logged a placeholder with no real content — there's nothing here to act on from the comment alone. Call and get an actual status update, then log what was actually said.",
};

// Fallback for when inferOutcome finds no keyword match at all (a comment
// that's real information — e.g. "looking for 3bhk 3t, pitch tvs or
// purvankara" — just doesn't contain any of the known outcome keywords).
// Previously this returned a generic "read the comments above" line, which
// is actively unhelpful: the comment itself isn't shown anywhere else in
// most callers (email issue tables only carry Lead ID/Region/RM/Age/this
// column), so the one thing that would let a human actually act on it was
// being thrown away. Quoting the real latest note beats a canned message.
function unmatchedFollowUp(comment, loggedBy, ts){
  const text = String(comment || '').trim();
  if (!text) return 'Manual review required — no keyword match found. Read the comments above and log a specific next call/action; do not leave this one unactioned.';
  const who = String(loggedBy || '').trim();
  const when = ts ? istStamp(ts) : '';
  const attribution = [who, when].filter(Boolean).join(', ');
  return `No keyword match — latest note${attribution ? ` (${attribution})` : ''}: "${text}". Read this and log a specific next call/action.`;
}

// Despite the name (kept for now to avoid touching every call site —
// see suggestedFollowUp/the Possible Premature Closes check below),
// this NO LONGER pools sibling RM copies of the same customer. Only
// entries logged by THIS lead's own assigned RM ("the lead owner")
// count — a comment logged by someone else who'd also touched this
// lead's history (a different RM, a TL covering a call, a sibling copy
// under a different RM) isn't the current owner's own read on the
// customer, so it shouldn't drive what the owner is told to do next.
// Real production case: a lead assigned to one RM had a comment blob
// that also carried a note from a completely different person — using
// that note to generate the owner's Suggested Follow-up would have
// been telling them to act on someone else's read, not their own.
// Returns {outcome, comment, loggedBy, ts}, or null if this lead has no
// owner-logged structured action-log entry AND no last_comment. Shared
// by suggestedFollowUp below (tiers 1-2) and the Possible Premature
// Closes check in buildRegionWiseReports — both need "what did the
// assigned RM most recently say," just for different purposes.
// Priority order:
//   1. The structured action log (combinedCommentsText), filtered to
//      entries logged by this lead's own RM — the single MOST RECENT
//      entry that actually has text wins, found by actual timestamp
//      (falls back to the last one parsed if nothing carries a date). A
//      blank entry (a timestamp logged with no comment, e.g. "RM: -
//      2026-08-26 09:03") is skipped when picking "most recent" — real
//      production case: a genuinely informative note ("Not enquired")
//      from hours earlier was getting silently shadowed by a later
//      blank check-in that happened to have a newer timestamp, purely
//      because "latest" only compared timestamps and never looked at
//      whether the entry said anything. Only once NOT ONE owner-logged
//      entry has any text does this fall back to considering blank
//      owner-logged entries too — "no keyword match, here's the
//      (blank) latest note" is still more honest than silently
//      reverting to an earlier stage of the fallback chain once the
//      owner really did log multiple attempts, just without notes.
//   2. This lead's own last_comment — only once there's not a single
//      owner-attributed structured entry. If l.RM is blank
//      ("Unassigned"), there's no owner to filter by, so every entry is
//      kept rather than filtering down to nothing.
// Entries kept by the owner filter above: logged by this row's own RM,
// PLUS any entry with no parseable "Name:"/timestamp prefix at all
// (unattributed — there's no name on it to prove it belongs to someone
// ELSE, so it isn't discarded just for lacking structure). An entry
// logged under a matched, DIFFERENT name is still excluded. Mirrors
// FollowupEngine.gs's latestOutcomeGs_ — keep in sync.
function latestFamilyOutcome(l){
  const ownerName = String(l.RM || '').trim().toLowerCase();
  const allEntries = parseActionLog(combinedCommentsText(l));
  const entries = ownerName ? allEntries.filter(e => {
    const logger = String(e.loggedBy || '').trim().toLowerCase();
    return !logger || logger === ownerName;
  }) : allEntries;
  if (entries.length) {
    const withText = entries.filter(e => e.comment);
    const candidates = withText.length ? withText : entries;
    let latest = candidates[candidates.length - 1];
    let newestMs = -Infinity;
    candidates.forEach(e => {
      if (!e.ts) return;
      const d = parseDate(e.ts);
      if (d && d.getTime() > newestMs) { newestMs = d.getTime(); latest = e; }
    });
    return { outcome: latest.outcome, comment: latest.comment, loggedBy: latest.loggedBy, ts: latest.ts };
  }

  const lastComment = String(l.last_comment || '').trim();
  if (lastComment) {
    return { outcome: inferOutcome(lastComment), comment: lastComment, loggedBy: l.RM, ts: null };
  }

  return null;
}

// Same family-pooling as latestFamilyOutcome above, but returns every
// structured entry instead of picking just the newest one — feeds the
// Lead_Followups export (pushLeadsToFollowups), where the point is the
// whole history, not a single best-guess line. A copy that contributed no
// structured action-log entry at all still gets one entry here from its
// last_comment (same fallback tier latestFamilyOutcome uses), so a copy
// that only ever got a plain comment isn't silently missing from the
// collated result. Sorted oldest-first — dated entries before undated
// ones, since undated entries have no real position to sort by.
// One copy's own comment entries — structured action-log entries if it has
// any, else a single fallback entry from last_comment (same fallback tier
// latestFamilyOutcome uses), so a copy that only ever got a plain comment
// isn't silently missing from the result. fallbackRM covers a log line that
// didn't parse a logger name (falls back to the copy's own RM, then the
// requesting row's RM). Factored out of collateFamilyComments below so a
// single copy's comments can be read on their own (see ownComments) without
// pulling in every sibling's too.
function commentsForCopy(copy, fallbackRM){
  const entries = [];
  const copyEntries = parseActionLog(combinedCommentsText(copy));
  if (copyEntries.length) {
    // e.loggedBy is who the log line itself says wrote THIS comment — not
    // necessarily copy.RM, the lead's CURRENT assignee, which can differ
    // after a reassignment. Prefer the actual logger; only fall back to
    // the current assignee when the log line didn't parse a name.
    copyEntries.forEach(e => entries.push({ RM: e.loggedBy || copy.RM || fallbackRM || 'Unassigned', comment: e.comment, timestamp: e.ts, outcome: e.outcome }));
    return entries;
  }
  const lastComment = String(copy.last_comment || '').trim();
  if (lastComment) {
    entries.push({ RM: copy.RM || fallbackRM || 'Unassigned', comment: lastComment, timestamp: null, outcome: inferOutcome(lastComment) });
  }
  return entries;
}

// Oldest-first — dated entries before undated ones, since undated entries
// have no real position to sort by. Shared by collateFamilyComments and
// ownComments below so the two lists always order the same way.
function sortCommentEntries(entries){
  return entries.sort((a, b) => {
    const da = a.timestamp ? parseDate(a.timestamp) : null;
    const db = b.timestamp ? parseDate(b.timestamp) : null;
    if (da && db) return da - db;
    if (da) return -1;
    if (db) return 1;
    return 0;
  });
}

// Lead_Followups export (pushLeadsToFollowups), where the point is the
// whole history, not a single best-guess line. A copy that contributed no
// structured action-log entry at all still gets one entry here from its
// last_comment.
function collateFamilyComments(row){
  const family = [row].concat(row.siblingComments || []);
  const entries = [];
  family.forEach(copy => entries.push(...commentsForCopy(copy, row.RM)));
  return sortCommentEntries(entries);
}

// Same idea as collateFamilyComments, but for THIS row's own copy only —
// no sibling RMs' comments mixed in. Lead_Followups' own_comments column
// uses this so a reader can tell, at a glance, what THIS specific RM
// actually logged on THIS specific copy, separate from collated_comments'
// whole-customer picture.
function ownComments(row){
  return sortCommentEntries(commentsForCopy(row, row.RM));
}

// Suggested follow-up for a lead — mandatory best-effort, scoped to THIS
// copy's own fields only. Deliberately does NOT pool sibling copies of
// the same customer (see latestFamilyOutcome's own comment for why) —
// a customer's real next step, as far as THIS RM's own card is
// concerned, should reflect what THIS RM's own record says, not what a
// different RM logged on their own separate copy. Priority order:
//   1. latestFamilyOutcome above (this lead's own structured action log
//      entries, owner-filtered, then its own last_comment) — but only
//      when that entry actually has text. An owner-logged entry that's
//      just a blank timestamp check-in (no text at all) is NOT treated
//      as a real comment here — falls through to tier 3 instead of
//      landing on the generic "no keyword match" line, which used to
//      read as if a real comment just didn't match a keyword when
//      really nothing was said.
//   2. This lead's own closing_reason — the only signal left when it
//      closed without anything else logged.
//   3. noCommentFollowUp below, once there's truly no usable comment or
//      closing reason anywhere on this lead's own copy.
// ===== FULL-HISTORY FOLLOW-UP (2026-11-20) - twin of FollowupEngine.gs historyFollowUpGs_; see that block's header for
// the five rules. KEEP IN SYNC. Intended difference: the emails also append preference clauses
// (detectFollowupModifiersGs_), which the dashboard has never had; everything else reads the same.
const HISTORY_NOREACH = { 'Switched Off': true, 'Call Declined': true, 'Busy': true, 'RNR': true, 'Ringing / RNR': true,
  'Disconnected': true, 'Voice Unclear': true, 'WhatsApp Sent': true, 'WhatsApp Unavailable': true, 'Follow-up Missed': true };
const HISTORY_STOP = { 'Do Not Disturb': true, 'Wrong Number': true, 'Junk / Duplicate Lead': true, 'Booked Elsewhere': true,
  'Not Interested': true, 'Resale / Rental (Out of Scope)': true, 'Government Housing Enquiry (Out of Scope)': true, 'Other City (Out of Scope)': true, 'Channel Partner / Broker Lead': true, 'Already With Another RM/CP': true };
const HISTORY_MILESTONE_RANK = { 'Visit Completed': 6, 'Visit Arranged': 5, 'Loan In Process': 5, 'Interested': 4, 'Details Shared': 3,
  'Requirement Noted (No Status)': 3, 'Budget Concern': 2, 'Considering': 2 };
const HISTORY_MILESTONE_LABEL = { 'Visit Completed': 'site visit done', 'Visit Arranged': 'visit arranged', 'Loan In Process': 'loan in process',
  'Interested': 'showed interest', 'Details Shared': 'details shared', 'Requirement Noted (No Status)': 'requirement noted',
  'Budget Concern': 'budget discussed', 'Considering': 'was considering' };
const HISTORY_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HISTORY_ENTRY_RE = /^(.*?):\s*(.*?)\s*-\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*$/;

function historyShortDate(ts){
  const m = String(ts || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? (Number(m[3]) + ' ' + HISTORY_MONTHS[Number(m[2]) - 1]) : '';
}
function historyEntries(internalComments, stageComments){
  const out = [];
  const take = (blob, isStage) => {
    String(blob || '').split('|').forEach((part, i) => {
      const m = part.trim().match(HISTORY_ENTRY_RE);
      if (!m) return;
      let comment = m[2].trim();
      if (isStage) {
        const slash = comment.indexOf(' / ');
        if (slash === -1) return; // a bare stage change - an event, not a comment
        comment = comment.slice(slash + 3).trim();
        if (/^closing lead as \d+ users? closed this lead$/i.test(comment)) return; // CRM auto-note, nobody said it
      }
      const call = isStage ? { status: '', key: '', text: comment } : splitCallStatus(comment);
      const note = /^[\s\-_./]+$/.test(call.text) ? '' : call.text;
      if (!note && !call.key) return; // a blank check-in with no call status says nothing
      out.push({ loggedBy: m[1].trim(), comment: note, status: call.status, statusKey: call.key,
        statusKind: call.key ? CALL_STATUS_KIND[call.key] : '', ts: m[3].trim(), order: (isStage ? 100000 : 0) + i });
    });
  };
  take(internalComments, false);
  take(stageComments, true);
  out.sort((a, b) => a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : a.order - b.order);
  out.forEach((e, i) => {
    e.outcome = historyEntryOutcome(e);
    // 2026-12-16 (17:00 alert: "Called her by Homesfy Dialer also, same reply"): "same reply/response" repeats the previous note's result.
    if (i > 0 && (e.outcome === 'Update' || e.outcome === 'No Real Update') && /\bsame\s+(reply|response|answer|thing|status)\b/i.test(String(e.comment || ''))) e.outcome = out[i - 1].outcome;
    // 2027-01-02 (17:00 alert, lead 2307006): a bare "follow up" says nothing new, so the talk logged just before it on the same day still decides
    // ("driving, asked to call back"). Not after a no-answer or a reason to stop. KEEP IN SYNC with the twin.
    const p = i > 0 ? out[i - 1] : null;
    if (p && e.outcome === 'Update' && e.ts.slice(0, 10) === p.ts.slice(0, 10) && /^\W*(follow(ed|ing)?[\s-]*ups?|f\/?up?)\W*$/i.test(String(e.comment || ''))
      && historyKind(p) === 'conversation') e.outcome = p.outcome;
  });
  return out;
}
// The outcome used for advice: the note's own outcome, except that a not-reached call status overrides a note that
// does not itself say not-reached or stop ("[Busy] Talking to someone else" -> Busy).
// 2026-12-19 (user: "Build all but in phases", phase B2): the NEWEST call transcript can carry the AI call summary's verdict
// lines after a " [[AI: " marker (rmPilotRowWithTranscriptsGs_, RmDailyPilot.gs). The transcript's own words are read first;
// only when no keyword matches them does the AI verdict (English: "not interested", "wrong number", "site visit on Sunday")
// decide the outcome. The AI text is never shown. KEEP IN SYNC with the twin.
const HISTORY_AI_MARK = ' [[AI: ';
// 2026-12-23 (17:00 alert, user-approved): the AI rated the customer "not interested" (its Intent Level, a verdict item of its own).
function historyAiSaysNo(ai) { return /(^|;)\s*not\s+interested\s*[.,]?\s*(;|$)/i.test(String(ai || '')); }
// 2026-12-23 (17:00 alert, user-approved): the AI says the call ended at the greeting, before any conversation. Not when it heard interest.
function historyAiCallEndedEarly(ai) {
  const t = String(ai || '');
  if (/(^|;)\s*(warm|hot)\b/i.test(t)) return false;
  return /\b(failed|aborted)\s+opening\b/i.test(t) || /\bno\s+(substantive|meaningful)\s+(conversation|discussion|exchange)\b/i.test(t)
    || /\bcall\s+(was\s+)?(ended|dropped|disconnected|cut)\b[^.;]{0,60}\b(opening|introduction|greeting|single\s+exchange|seconds)\b/i.test(t);
}
function historyEntryOutcome(e) {
  let text = e.comment || '';
  let ai = '';
  const k = text.indexOf(HISTORY_AI_MARK);
  if (k >= 0) { ai = text.slice(k + HISTORY_AI_MARK.length).replace(/\]\]\s*$/, ''); text = text.slice(0, k); }
  let fromNote = text ? inferOutcome(text) : '';
  if (ai && (fromNote === 'Update' || fromNote === 'No Real Update')) {
    const fromAi = inferOutcome(ai);
    if (fromAi && fromAi !== 'Update' && fromAi !== 'No Real Update') fromNote = fromAi;
    else if (historyAiCallEndedEarly(ai)) fromNote = 'Disconnected'; // nobody talked: retry, not "confirm the next step"
  } else if (fromNote === 'Requirement Noted (No Status)' && historyAiSaysNo(ai)) {
    // The RM's own question ("may I know your requirement?") read as a requirement while the customer said no (lead 2300344).
    const aiStop = inferOutcome(ai);
    if (HISTORY_STOP[aiStop]) fromNote = aiStop;
  }
  const fromStatus = e.statusKey ? (CALL_STATUS_OUTCOME[e.statusKey] || '') : '';
  if (!fromNote) return fromStatus || 'No Real Update';
  if (e.statusKind === 'noreach' && fromStatus && !HISTORY_STOP[fromNote] && !HISTORY_NOREACH[fromNote]) return fromStatus;
  // 2026-12-22 (22 Dec 17:00 alert, user-approved): the RM picked [Invalid No] - that status decides (Wrong Number) unless the
  // note itself gives a reason to stop. "[Invalid No] Call not connected" used to read as a missed call with no known stop reason.
  if (e.statusKey === 'invalid no' && fromStatus && !HISTORY_STOP[fromNote]) return fromStatus;
  return fromNote;
}
function historyKind(e) {
  if (HISTORY_STOP[e.outcome]) return 'stop';
  // 2026-12-16 (17:00 alert): "[Call Connected] cx answer and hung up" - the note itself says they did not talk.
  if (e.statusKind === 'conversation' && HISTORY_NOREACH[e.outcome]) return 'noreach';
  if (e.statusKind) return e.statusKind;
  if (HISTORY_NOREACH[e.outcome]) return 'noreach';
  return 'conversation';
}
// 2026-11-20 (user request): a WhatsApp message already sent during the current unanswered streak - don't advise sending
// another. True for a 'WhatsApp Sent' note, or a note that mentions WhatsApp together with a sending word ("Not answering --
// have texted on WhatsApp"), but not a note saying the customer is not on WhatsApp. KEEP IN SYNC with the twin.
function historyWhatsAppSent(e) {
  if (!e.comment || e.outcome === 'WhatsApp Unavailable') return false;
  if (e.outcome === 'WhatsApp Sent') return true;
  const t = fixSpelling(String(e.comment).toLowerCase());
  return /\b(whatsapp|whats app|wp|wa)\b/.test(t) &&
    /\b(text|texted|sent|send|msg|msgd|message|messaged|drop|dropped|ping|pinged|shared)\b/.test(t);
}
// dials / connectedCalls: twin of FollowupEngine.gs historyDecideGs_'s optional call_attempts / call_count.
// talkSeconds / createdAt: twin of historyDecideGs_'s optional duration / lead_created_at.
// 2026-11-20: a date-ish value (Date, "2026-11-15 10:35:00", ISO, or "11/15/2026 ...") -> "2026-11-15" in IST, or ''.
function historyDayKey(v) {
  if (v && typeof v.getTime === 'function') {
    const ms = v.getTime();
    return isNaN(ms) ? '' : new Date(ms + 330 * 60000).toISOString().slice(0, 10);
  }
  const t = String(v || '');
  let m = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2) : '';
}
// Inclusive calendar days from one "YYYY-MM-DD" to another (0 if either is missing or they are out of order).
function historyDaysBetween(fromKey, toKey) {
  if (!fromKey || !toKey || fromKey > toKey) return 0;
  const utc = function (k) { return Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10))); };
  return Math.round((utc(toKey) - utc(fromKey)) / 864e5) + 1;
}
function historyTalkTime(seconds) {
  const s = Math.round(Number(seconds) || 0), m = Math.floor(s / 60), r = s % 60;
  return m ? m + ' min' + (r ? ' ' + r + ' s' : '') : r + ' s';
}
// 2026-11-23 (user request: "read all comments, not to show them on email, but to suggest a better follow-up"):
// requirement facts the customer gave, from EVERY comment - the newest mention of each fact wins. Pure.
const HISTORY_PRE_OPPORTUNITY_STAGES = { 'not updated': true, 'suspect': true };
function historyFacts(entries) {
  const f = { config: '', budget: '', area: '' };
  const unit = function (u) { return /^cr/.test(u) ? ' Cr' : ' L'; };
  (entries || []).forEach(function (e) {
    if (!e.comment) return;
    const t = fixSpelling(String(e.comment).toLowerCase());
    let m = t.match(/\b(\d(?:\.5)?)\s*(?:\/|or|and|-|to)\s*(\d(?:\.5)?)\s*bhk/);
    if (m) f.config = m[1] + ' or ' + m[2] + ' BHK';
    else if ((m = t.match(/\b(\d(?:\.5)?)\s*bhk/))) f.config = m[1] + ' BHK';
    else if (/\bstudio\b/.test(t)) f.config = 'studio';
    else if (/\b1\s*rk\b/.test(t)) f.config = '1 RK';
    m = t.match(/(\d+(?:\.\d+)?)\s*(?:cr|crore|crores|l|lac|lacs|lakh|lakhs)?\.?\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs)\b/);
    if (m) f.budget = '\u20b9' + m[1] + '-' + m[2] + unit(m[3]);
    else if ((m = t.match(/(\d+(?:\.\d+)?)\s*(cr|crore|crores|l|lac|lacs|lakh|lakhs)\b/))) f.budget = '\u20b9' + m[1] + unit(m[2]);
    m = t.match(/(\d{3,4})\s*\+?\s*(?:sq\.?\s*ft|sqft|sft|square feet|carpet)/);
    if (m) f.area = m[1] + ' sq ft carpet';
  });
  f.text = [f.config, f.budget ? 'budget ' + f.budget : '', f.area].filter(Boolean).join(', ');
  return f;
}
// What a STOP outcome means, in plain words (never the RM's own note text).
const HISTORY_STOP_PHRASE = { 'Do Not Disturb': 'asked not to be called', 'Wrong Number': 'wrong number',
  'Junk / Duplicate Lead': 'not a genuine enquiry', 'Booked Elsewhere': 'already booked elsewhere',
  'Not Interested': 'not interested / not looking', 'Resale / Rental (Out of Scope)': 'wants resale or rental',
  'Other City (Out of Scope)': 'looking in another city',
  'Government Housing Enquiry (Out of Scope)': 'asked about a government / lottery flat (MHADA etc.)',
  'Channel Partner / Broker Lead': 'a broker / channel partner', 'Already With Another RM/CP': 'already with another RM or CP' };
// What a conversation outcome means, in plain words, for "Last spoke on ...".
const HISTORY_CONV_PHRASE = { 'Interested': 'showed interest', 'Visit Arranged': 'visit arranged', 'Visit Completed': 'site visit done',
  'Considering': 'still deciding', 'DNP': 'asked for a callback', 'Budget Concern': 'raised a budget concern',
  'Details Shared': 'details shared', 'Loan In Process': 'loan in process', 'Out of Station': 'out of station',
  'Own Property Sale First': 'has to sell their own property first',
  'Location Not Suitable': 'the location did not suit them',
  'Refused On Short Call': 'said no on a short call',
  'No Matching Option': 'nothing matching, alternatives suggested',
  'Brochure Only': 'casual enquiry / only wanted the brochure', 'Waiting for RERA / Approval': 'waiting for RERA / approval',
  'Already Visited (Other Project)': 'had visited another project', 'Needs Cross-Team Routing': 'needs another team',
  'BPCL Not Shared': 'requirement not shared yet', 'Requirement Noted (No Status)': 'shared the requirement',
  'Family Member Answered': 'a family member answered, not the customer',
  'Family Member Enquired': 'says a family member made the enquiry',
  'Discussed on WhatsApp': 'discussed on WhatsApp' };
// Twin of FollowupEngine.gs historyDecideGs_ - KEEP IN SYNC. 2026-11-25 (user request: "make it more readable to sales team ... add whatsapp"): the follow-up reads ACTION FIRST, with a
// clock deadline and the WhatsApp step, then one short reason - nothing said twice, no system words:
//   "Call again before 12 pm + send WhatsApp. Line was busy on the only call (24 Nov). Not spoken to yet. No WhatsApp sent yet."
// The emails show the first sentence (the action) in bold (followupCellHtmlGs_, EmailInfra.gs; the dashboard shows it as plain text). Every comment is still READ
// and none is quoted back. now (optional Date): the time the advice is for - the deadlines ("before 12 pm") are counted
// from it, in IST; without it they read "today".
const HISTORY_NOREACH_PHRASE = { 'Busy': 'line was busy', 'Ringing / RNR': 'no answer', 'RNR': 'no answer',
  'Switched Off': 'phone switched off / not reachable', 'Call Declined': 'customer cut the call', 'Disconnected': 'call dropped',
  'Voice Unclear': 'voice not clear', 'Follow-up Missed': 'follow-up call was missed', 'WhatsApp Sent': 'only a WhatsApp sent' };
// The CRM call status says what happened on the call more exactly than the note ("[Ringing] Not available on WhatsApp").
const HISTORY_STATUS_PHRASE = { 'ringing': 'no answer', 'busy': 'line was busy', 'call declined': 'customer cut the call',
  'not reachable': 'not reachable', 'followup missed': 'follow-up call was missed' };
const HISTORY_STOP_ACTION = { 'Do Not Disturb': 'Confirm it is a real do-not-call request, then mark it DND',
  'Wrong Number': 'Check the number with the source, then close it as Wrong Number',
  'Junk / Duplicate Lead': 'Check it quickly, then close it with the right reason',
  'Booked Elsewhere': 'Confirm it is final, then close it as Booked Elsewhere',
  'Not Interested': 'Confirm it is final, then close it as Not Interested',
  'Resale / Rental (Out of Scope)': 'Close it as Resale / Rental - we do not handle that',
  'Other City (Out of Scope)': 'Check with your TL if we have a project in that city; if not, ask if they would invest in one of our cities (Mumbai, Pune, Bangalore, Hyderabad), else close the lead',
  'Government Housing Enquiry (Out of Scope)': 'Not a client for us (lock-in period before a lottery flat can be sold) - ask if they want to invest more; if not, close the lead',
  'Channel Partner / Broker Lead': 'Route it through the channel-partner process',
  'Already With Another RM/CP': 'Confirm with your TL who owns this customer: if another RM/CP has them, close it; if not, keep following up' };
// 2026-12-14 (user: "Yes, apply all"): each action says HOW to follow up (time agreed, WhatsApp, visit date), not just what happened.
const HISTORY_CONV_ACTION = { 'Interested': 'Share details on WhatsApp and fix a site-visit date in the same call', 'Visit Arranged': 'Confirm the visit a day before and again 2 hours before; send the location pin on WhatsApp',
  'Visit Completed': "Call for feedback today: if positive, discuss unit, price and booking; if not, ask what didn't fit", 'Considering': 'Call again in 2-3 days and ask what is holding the decision (family, budget, location)',
  'DNP': 'Call back at the time agreed with the client; if no time was fixed, call before 12 pm tomorrow and agree one', 'Budget Concern': 'Confirm their real budget, then offer a better-fit option or payment plan',
  'Details Shared': 'Call within 24 hours for feedback on the details and propose a site visit', 'Loan In Process': 'Check the loan status every 3-4 days until it is sanctioned',
  'Out of Station': 'Ask their return date and call back that day; meanwhile share details on WhatsApp', 'Already Visited (Other Project)': 'Share 2 different project options',
  'Own Property Sale First': 'Ask how far the sale of their own property is (buyer, amount, expected date) and fix the next call around it',
  'Location Not Suitable': 'Ask which areas suit them and share 2-3 options there; if we have none, close it (location)',
  'Refused On Short Call': 'Client said no on a short call - call once more to confirm, then close it if they still say no',
  'No Matching Option': 'Ask if a suggested option works, else close it (nothing matches)',
  'Brochure Only': 'Tell them prices rise fast in this market and that a site visit is the best way to understand the project and the market; fix a visit date',
  'Waiting for RERA / Approval': 'Keep following up every week to build rapport, and help them as soon as RERA / the approval is out',
  'Needs Cross-Team Routing': 'Confirm the hand-off to the other team happened',
  'BPCL Not Shared': 'Get budget, possession, size and location', 'Requirement Noted (No Status)': 'Share 2-3 matching options on WhatsApp and fix a site visit',
  'Family Member Answered': 'Send the WhatsApp they asked for today, then call the customer directly',
  'Family Member Enquired': "Get the family member's number, share the details with them and speak to them directly",
  'Discussed on WhatsApp': 'Call to confirm what was discussed on WhatsApp (budget, size, timeline), fix a site-visit date and log what was agreed' };

// 2026-12-14 (user: "call back later at time discussed with client"): the callback day/time the note names ("call me tomorrow at 4 pm",
// "after 6", "Monday evening"), or '' when it names none. Twin of FollowupEngine.gs historyCallbackWhenGs_ - KEEP IN SYNC.
function historyCallbackWhen(text) {
  const c = String(text || '').toLowerCase();
  const dm = c.match(/\b(day after tomorrow|tomorrow|tmrw|tomorow|monday|tuesday|wednesday|thursday|thurday|thrusday|friday|saturday|sunday|next week)\b/);
  const day = dm ? ({ tmrw: 'tomorrow', tomorow: 'tomorrow', thurday: 'thursday', thrusday: 'thursday' }[dm[1]] || dm[1]) : ''; // 2026-12-16: + thurday
  let clock = '';
  let m = c.match(/\b(after|by|around|at|before)?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) clock = (m[1] || 'at') + ' ' + m[2] + (m[3] ? ':' + m[3] : '') + ' ' + m[4];
  if (!clock) {
    m = c.match(/\b(after|by|around|at|before)\s+(\d{1,2})(?:[:.](\d{2}))?\b(?!\s*(?:days?|weeks?|months?|mins?|minutes?|hours?|hrs?|bhk|lakhs?|lacs?|cr|crores?|%|-|\/))/);
    if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) clock = m[1] + ' ' + m[2] + (m[3] ? ':' + m[3] : '');
  }
  const pm = c.match(/\b(morning|afternoon|evening|night)\b/);
  const part = pm ? pm[1] : '';
  if (clock) return (day ? day + ' ' : '') + clock;
  if (day && part) return day + ' ' + part;
  if (part) return 'in the ' + part;
  return day;
}
function historyDnpAction(text) {
  const when = historyCallbackWhen(text);
  return when ? 'Call back ' + when + ', the time agreed with the client' : HISTORY_CONV_ACTION['DNP'];
}
// The current hour in IST as a decimal (10.5 = 10:30), or -1 without a usable clock.
function historyIstHour(now) {
  if (!now || typeof now.getTime !== 'function' || isNaN(now.getTime())) return -1;
  const d = new Date(now.getTime() + 330 * 60000);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
}
function historyClockLabel(h) { return (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? ' am' : ' pm'); }
// Within ~2 hours: "before 12 pm" at 10:xx; after 6 pm it is tomorrow morning.
function historySoon(now) {
  const h = historyIstHour(now);
  if (h < 0) return 'today';
  if (h >= 18) return 'tomorrow before 11 am';
  if (h < 8) return 'before 11 am';
  return 'before ' + historyClockLabel(Math.floor(h) + 2);
}
// A different part of the day from now.
function historyOtherSlot(now) {
  const h = historyIstHour(now);
  if (h < 0) return 'at a different time of day';
  return h < 14 ? 'this evening, after 5 pm' : 'tomorrow morning, before 11 am';
}
// The call-again step for the newest not-reached outcome.
function historyRetryAction(outcome, now) {
  if (outcome === 'WhatsApp Sent' || outcome === 'Follow-up Missed') return 'Call ' + historySoon(now);
  if (outcome === 'Busy' || outcome === 'Disconnected' || outcome === 'Voice Unclear') return 'Call again ' + historySoon(now);
  return 'Call again ' + historyOtherSlot(now);
}
function historyCap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
// How many comments the last historyDecide call read (test/check-twin-behaviour.py checks it read them all).
let HISTORY_LAST_READ_COUNT = 0;
// Pure: entries (oldest first, from historyEntries) + the lead's own RM -> the follow-up text, or null for no entries.
// dials / connectedCalls / talkSeconds / createdAt / stage / now (all optional): the call_attempts, call_count, duration,
// lead_created_at and current_stage columns, and the time the advice is for.
function historyDecide(entries, ownerName, dials, connectedCalls, talkSeconds, createdAt, stage, now) {
  if (!entries || !entries.length) return null;
  HISTORY_LAST_READ_COUNT = entries.length;
  const owner = String(ownerName || '').trim().toLowerCase();
  const by = function (e) {
    const who = String(e.loggedBy || '').trim();
    return (who && who.toLowerCase() !== owner) ? ' by ' + who : '';
  };
  const day = function (e) { return historyShortDate(e.ts); };
  const whenWho = function (e) { return day(e) + by(e); };
  // Reached = a real conversation, or a STOP the customer said on a call (not a wrong/invalid number, not a no-reach status).
  const reached = function (e, kind) {
    return kind === 'conversation' || (kind === 'stop' && e.statusKind !== 'noreach' && e.statusKey !== 'invalid no' && e.outcome !== 'Wrong Number');
  };
  let lastConv = -1, lastStop = -1, bestMilestone = -1, lastReached = -1;
  entries.forEach(function (e, i) {
    const kind = historyKind(e);
    if (kind === 'conversation') lastConv = i;
    if (kind === 'stop') lastStop = i;
    if (reached(e, kind)) lastReached = i;
    const rank = HISTORY_MILESTONE_RANK[e.outcome] || 0;
    if (rank && (bestMilestone === -1 || rank >= (HISTORY_MILESTONE_RANK[entries[bestMilestone].outcome] || 0))) bestMilestone = i;
  });
  const facts = historyFacts(entries);
  const stageText = String(stage || '').trim();
  const preOpportunity = HISTORY_PRE_OPPORTUNITY_STAGES[stageText.toLowerCase()] === true;
  const last = entries[entries.length - 1];
  const lastKind = historyKind(last);
  let action = '';
  const why = [];

  // The unanswered streak after the last real conversation (or since the start, if never reached).
  const tries = entries.slice(lastConv + 1).filter(function (e) { return historyKind(e) === 'noreach'; });
  const days = {};
  tries.forEach(function (e) { days[e.ts.slice(0, 10)] = true; });
  const n = tries.length, d = Object.keys(days).length;
  const dialTotal = lastConv < 0 ? (Number(dials) || 0) : 0; // lifetime dials only mean something while never reached
  const useDials = dialTotal > n;
  const tryCount = useDials ? dialTotal : n;
  // With dials, the day span runs from the lead's creation (dials have no dates in the sheet; logged days undercount).
  const createdKey = useDials ? historyDayKey(createdAt) : '';
  const spanDays = createdKey ? historyDaysBetween(createdKey, last.ts.slice(0, 10)) : 0;
  const dayCount = Math.max(d, spanDays);
  const lastNo = HISTORY_STATUS_PHRASE[last.statusKey] || HISTORY_NOREACH_PHRASE[last.outcome] || 'no answer';
  // Connected calls with no conversation logged: flagged only with at least 10 s of talk time in total (or when the talk
  // time is unknown) - a 1-second connect is a pickup-and-drop or an IVR, not a conversation.
  const talk = Number(talkSeconds) || 0;
  const connectedFlag = lastConv < 0 && lastReached < 0 && (Number(connectedCalls) || 0) > 0 && !(talk > 0 && talk < 10);
  const connectedNote = connectedFlag ? 'Call logs show ' + connectedCalls + ' connected call' + (Number(connectedCalls) === 1 ? '' : 's') +
    (talk ? ' (' + historyTalkTime(talk) + ' talk time)' : '') + ' - ask who spoke to the customer and log it; do not close it as Not Contactable yet.' : '';
  const declined = tries.filter(function (e) { return e.statusKey === 'call declined' || e.outcome === 'Call Declined'; }).length;
  const declinedNote = declined && tryCount > 1 ? 'Customer cut the call ' + (declined === 1 ? 'once' : declined === 2 ? 'twice' : declined + ' times') + '.' : '';
  // WhatsApp: sent during the current unanswered streak -> do not send another; not on WhatsApp -> SMS; else add the step.
  const waSent = tries.filter(function (e) { return historyWhatsAppSent(e); });
  const waLast = waSent.length ? waSent[waSent.length - 1] : null;
  const waUnavailable = entries.some(function (e) { return e.outcome === 'WhatsApp Unavailable'; });
  const waOpen = !waLast && !waUnavailable;
  const waDone = waLast ? 'WhatsApp sent ' + day(waLast) + ', no reply.' : (waUnavailable ? 'Not on WhatsApp - use SMS.' : '');
  // "3 calls since 23 Nov, none answered; last: no answer (25 Nov)." / "Line was busy on the only call (24 Nov)."
  const streak = function (afterTalk) {
    if (!tryCount) return '';
    if (tryCount === 1 && last.outcome === 'WhatsApp Sent') return '';
    if (afterTalk) {
      return n === 1 ? 'Not answered since: ' + lastNo + ' (' + day(last) + ').'
        : n + ' calls unanswered since; last: ' + lastNo + ' (' + day(last) + ').';
    }
    if (tryCount === 1) return historyCap(lastNo) + ' on the only call (' + day(last) + ').';
    const oneDay = !spanDays && d <= 1;
    const since = spanDays ? ' since ' + historyShortDate(createdKey) : (oneDay ? ' on ' + day(last) : ' since ' + day(tries[0]));
    return tryCount + ' calls' + since + ', none answered; last: ' + lastNo + (oneDay ? '' : ' (' + day(last) + ')') + '.';
  };
  const milestone = function (than) {
    if (bestMilestone < 0 || bestMilestone === than) return '';
    if ((HISTORY_MILESTONE_RANK[entries[bestMilestone].outcome] || 0) < 4) return ''; // only interest, a visit or a loan is worth recalling
    if (than >= 0 && (HISTORY_MILESTONE_RANK[entries[bestMilestone].outcome] || 0) <= (HISTORY_MILESTONE_RANK[entries[than].outcome] || 0)) return '';
    return 'Earlier: ' + HISTORY_MILESTONE_LABEL[entries[bestMilestone].outcome] + ' (' + whenWho(entries[bestMilestone]) + ') - continue from there.';
  };
  const spokeVia = function () { return 'Last spoke '; };

  if (lastConv > lastStop && entries[lastConv].outcome === 'Refused On Short Call') {
    // Rule 1a (2026-12-28, Snehil) - the newest talk was a short call where the client said no: one more call. If they had already said
    // no before it (a reason to stop, or another short refusal, with no other talk in between), do not ask again: confirm and close.
    const shortE = entries[lastConv];
    let prevConv = -1;
    for (let i = 0; i < lastConv; i++) if (historyKind(entries[i]) === 'conversation') prevConv = i;
    const prevStop = lastStop > prevConv ? entries[lastStop] : null;
    const prevShort = !prevStop && prevConv >= 0 && entries[prevConv].outcome === 'Refused On Short Call' ? entries[prevConv] : null;
    action = prevStop ? (HISTORY_STOP_ACTION[prevStop.outcome] || 'Confirm the reason, then close it')
      : prevShort ? HISTORY_STOP_ACTION['Not Interested'] : HISTORY_CONV_ACTION['Refused On Short Call'];
    why.push('Short call ' + whenWho(shortE) + ': the client said no.');
    if (prevStop) why.push('Before that, ' + whenWho(prevStop) + ': ' + (HISTORY_STOP_PHRASE[prevStop.outcome] || 'a reason to stop') + '.');
    if (prevShort) why.push('Also said no on a short call ' + whenWho(prevShort) + '.');
    if (lastKind === 'noreach' && n > 0) why.push(streak(true));
  } else if (lastStop > lastConv) {
    // Rule 1 - the newest meaningful thing the customer said was a STOP.
    const stopE = entries[lastStop];
    action = HISTORY_STOP_ACTION[stopE.outcome] || 'Confirm the reason, then close it';
    why.push('Logged ' + whenWho(stopE) + ': ' + (HISTORY_STOP_PHRASE[stopE.outcome] || 'a reason to stop') + '.');
    const earlier = [];
    entries.slice(0, lastStop).forEach(function (e) {
      const p = historyKind(e) === 'stop' && HISTORY_STOP_PHRASE[e.outcome];
      if (p && p !== HISTORY_STOP_PHRASE[stopE.outcome] && earlier.indexOf(p) === -1) earlier.push(p);
    });
    if (earlier.length) why.push('Earlier also: ' + earlier.join('; ') + '.');
  } else if (lastConv >= 0 && preOpportunity && (facts.config || facts.budget)) {
    // Rule 0 (2026-11-23) - they spoke, the requirement is known, and the lead never became an Opportunity.
    const noAnswerSince = lastKind === 'noreach' && n > 0;
    action = 'Shortlist 2-3 matching projects, offer a site visit and create the Opportunity' +
      (waOpen ? ' + send the shortlist on WhatsApp' : '');
    why.push(spokeVia(entries[lastConv]) + whenWho(entries[lastConv]) + '; wants ' + facts.text + '. Still at ' + stageText + ', no Opportunity yet.');
    if (noAnswerSince) why.push(streak(true));
    if (waDone) why.push(waDone);
    why.push(milestone(lastConv));
    if (noAnswerSince) why.push(declinedNote);
  } else if (lastKind === 'noreach') {
    if (lastConv >= 0) {
      // Rule 2 - they did talk before; the RM should pick up where that left off.
      const convE = entries[lastConv];
      const convPhrase = HISTORY_CONV_PHRASE[convE.outcome];
      const about = [convPhrase, facts.text ? 'wants ' + facts.text : ''].filter(Boolean).join('; ');
      action = historyRetryAction(last.outcome, now) + (waOpen ? ' + WhatsApp a reminder' : '');
      why.push(spokeVia(convE) + whenWho(convE) + (about ? ' (' + about + ')' : '') + '.');
      why.push(streak(true));
      if (waDone) why.push(waDone);
      why.push(milestone(lastConv));
      why.push(declinedNote);
    } else if (tryCount >= 6 && dayCount >= 3 && !connectedFlag) { // not while connected calls are unexplained
      // Rule 3 - never reached, and it has been going on.
      action = 'Try a new time slot, ' + historyOtherSlot(now) + (waOpen ? ' + send WhatsApp' : '') +
        '; if still no answer in 2 more days, close it as Not Contactable';
      why.push(streak(false));
      why.push('Never spoken to.');
      if (waDone) why.push(waDone);
      why.push(declinedNote);
    } else {
      // Never reached, early on.
      if (declined && waOpen) action = 'Send WhatsApp first, then call ' + historyOtherSlot(now);
      else if (declined) action = 'Call ' + historyOtherSlot(now);
      else action = historyRetryAction(last.outcome, now) + (waOpen ? ' + send WhatsApp' : '');
      why.push(streak(false));
      why.push('Not spoken to yet.');
      why.push(waDone || (waOpen ? 'No WhatsApp sent yet.' : ''));
      why.push(declinedNote);
      why.push(connectedNote);
    }
  } else {
    // Rule 4 - the newest meaningful comment is a real conversation.
    const conv = entries[lastConv];
    const convPhrase = HISTORY_CONV_PHRASE[conv.outcome];
    action = conv.outcome === 'DNP' ? historyDnpAction(conv.comment) : (HISTORY_CONV_ACTION[conv.outcome] || 'Call, confirm the next step and log it');
    why.push(spokeVia(conv) + whenWho(conv) + (convPhrase ? ' (' + convPhrase + ')' : '') + '.' +
      (HISTORY_CONV_ACTION[conv.outcome] ? '' : ' The note does not say what was agreed.'));
    if (facts.text) why.push('Wants ' + facts.text + '.');
    why.push(milestone(lastConv));
    if (lastStop >= 0) {
      why.push('Earlier logged ' + whenWho(entries[lastStop]) + ': ' + (HISTORY_STOP_PHRASE[entries[lastStop].outcome] || 'a reason to stop') +
        ', but the talk continued after that.');
    }
  }
  // 2026-12-12: twin of FollowupEngine.gs - calls dialled but never logged in the CRM.
  const loggedCalls = entries.filter(e => e.statusKey).length;
  if (!useDials && (Number(dials) || 0) - loggedCalls >= 2) {
    why.push(`${Number(dials)} calls dialled but only ${loggedCalls} logged in the CRM - log the outcome of every call.`);
  }
  const parts = [historyCap(action) + '.'].concat(why.filter(Boolean));
  // (The emails also append preference clauses here - detectFollowupModifiers; the dashboard never had them.)
  return parts.join(' ');
}
function historyFollowUp(l){
  return historyDecide(historyEntries(l.internal_status_comments, l.stage_comments), l.RM,
    Number(l.call_attempts) || 0, Number(l.call_count) || 0, Number(l.duration) || 0, l.lead_created_at, l.current_stage,
    typeof _renderNow !== 'undefined' && _renderNow ? _renderNow : new Date());
}

function hasDatedCommentEntries(l){
  const dated = /\s-\s\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s*(\||$)/;
  return dated.test(String(l.internal_status_comments || '')) || dated.test(String(l.stage_comments || ''));
}
// Twin of FollowupEngine.gs legacySingleCommentFollowUpGs_: undated, old-format data only.
function legacySingleCommentFollowUp(l){
  if (hasDatedCommentEntries(l)) return null;
  // 2026-12-12 (user request: never read only the latest comment): twin of FollowupEngine.gs legacySingleCommentFollowUpGs_ -
  // every undated comment is read in the order listed (the dashboard has no preference clauses).
  let entries = [l.internal_status_comments, l.stage_comments].map(v => String(v || '').trim()).filter(Boolean).join(' | ')
    .split('|').map(s => s.trim()).filter(Boolean)
    .map(s => { const m = s.match(/^([^:]{1,60}):\s*(.*)$/); return m ? { loggedBy: m[1].trim(), comment: m[2].trim() } : { loggedBy: '', comment: s }; })
    .filter(e => e.comment && !/^[\s\-_./]+$/.test(e.comment));
  if (!entries.length) {
    const lastComment = String(l.last_comment || '').trim();
    if (!lastComment) return null;
    entries = [{ loggedBy: '', comment: lastComment }];
  }
  let lastConv = -1, lastStop = -1;
  entries.forEach((e, i) => {
    e.outcome = inferOutcome(e.comment);
    if (HISTORY_STOP[e.outcome]) lastStop = i;
    else if (!HISTORY_NOREACH[e.outcome] && e.outcome !== 'No Real Update') lastConv = i;
  });
  const pick = entries[lastStop > lastConv ? lastStop : (lastConv >= 0 ? lastConv : entries.length - 1)];
  return (FOLLOWUP_SUGGESTIONS[pick.outcome] || unmatchedFollowUp(pick.comment, pick.loggedBy, null)) +
    ` History: the comments are not dated, so all ${entries.length} were read in the order listed.`;
}

// 2026-12-19 (user: "Use all the columns as discussed to improve email", phase B1): extra lines from the CRM visit / follow-up
// fields and the AI call verdicts (leads import v6/v7), appended to every follow-up (10:00, 13:00 and 17:00 emails and the
// dashboard). Each line says what to do. Nothing from the customer's own words is shown - only the AI's Yes/No verdict.
//   - a visit marked Arranged whose date has passed (not marked done) -> update the status or reschedule
//   - a visit Arranged for today or the next 3 days -> confirm a day before and 2 hours before (unless the advice already says so)
//   - the AI heard opportunity intent on a lead still before Opportunity -> move it to Opportunity once confirmed
//   - the AI heard visit intent and no visit is on record -> fix a visit date
//   - the CRM follow-up date has passed with no call on or after it -> call today and set a new date
//   - the customer enquired again (repeat enquiries) on a lead before Opportunity -> a warm sign, call first
// Returns the lines (array of sentences). Twin of FollowupEngine.gs leadSignalLinesGs_ - KEEP IN SYNC. Pure.
// 2026-12-21: the "Intent Level" the AI call summary gives (cold / warm / hot / on hold / not interested), '' when none.
function aiSummaryIntentLevel(summary) {
  const m = /intent\s+level\s*\**\s*:\s*\**\s*([a-z][a-z ]{0,20})/i.exec(String(summary || ''));
  return m ? m[1].trim().toLowerCase() : '';
}
function aiIntentWarmOrUnknown(summary) {
  const lvl = aiSummaryIntentLevel(summary);
  return !lvl || /^(warm|hot)\b/.test(lvl);
}
function leadSignalLines(f, now, baseText) {
  const yes = function (v) { return /^(yes|true|1)$/i.test(String(v == null ? '' : v).trim()); };
  const today = historyDayKey(now || new Date());
  const stage = String(f.current_stage || '').trim().toLowerCase();
  // A closed or booked lead gets no extra lines.
  if (stage === 'closed' || stage === 'booked' || String(f.closing_reason || '').trim() || String(f.lead_closing_reason || '').trim()) return [];
  const preOpp = !stage || stage === 'suspect' || stage === 'not updated';
  const out = [];
  const visitStatus = String(f.last_visit_status || '').trim();
  const visitDay = historyDayKey(f.last_visit_date);
  if (/arranged/i.test(visitStatus) && visitDay && today) {
    if (visitDay < today) out.push(visitStatus + ' for ' + historyShortDate(visitDay) + ' is not marked done - update the visit status or reschedule it.');
    else if (historyDaysBetween(today, visitDay) <= 4 && !/confirm the visit/i.test(String(baseText || ''))) {
      out.push(visitStatus + ' for ' + (visitDay === today ? 'today' : historyShortDate(visitDay)) + ' - confirm it a day before and 2 hours before.');
    }
  }
  // 2026-12-21 (20 Dec alerts, user-approved): the yes/no flag says Yes on about a third of calls the same call's AI summary rates
  // cold / on hold / not interested - the line is shown only when the summary rates the customer warm or hot (or there is none).
  if (preOpp && yes(f.last_opp_intent) && aiIntentWarmOrUnknown(f.last_call_summary)) out.push('The AI heard buying intent on the last recorded call - once budget, need and timeline are confirmed, move it to Opportunity.');
  if (yes(f.last_visit_intent) && !visitStatus) out.push('The AI heard visit intent on the last recorded call - fix a site-visit date.');
  const fuDay = historyDayKey(f.next_followup_at);
  if (fuDay && today && fuDay < today) {
    const lastCall = historyDayKey(f.last_connect_time);
    if (!lastCall || lastCall < fuDay) out.push('The CRM follow-up date (' + historyShortDate(fuDay) + ') has passed with no call since - call today and set a new date.');
  }
  const rep = Number(f.repeat_enquiries) || 0;
  if (preOpp && rep > 0) out.push('Enquired again (' + rep + ' repeat enquir' + (rep === 1 ? 'y' : 'ies') + ') - a warm sign, call first.');
  return out;
}
function withLeadSignals(text, l, now) {
  if (!text) return text;
  const lines = leadSignalLines(l || {}, now, text);
  return lines.length ? text + ' ' + lines.join(' ') : text;
}
// 2026-12-19 (phase B1): the dashboard follow-up = the history-based advice below + the CRM / AI lines (withLeadSignals).
// A closed lead gets no extra lines.
function suggestedFollowUp(l){
  const base = suggestedFollowUpBase(l);
  return withLeadSignals(base, l, typeof _renderNow !== 'undefined' && _renderNow ? _renderNow : new Date());
}
function suggestedFollowUpBase(l){
  // 2026-11-20: read EVERY comment first (historyFollowUp above); the single-comment tiers below only run when the lead
  // has no dated, worded comment at all.
  // 2nd pass (2026-11-20): the single-comment tier only runs for undated, old-format data - twin of
  // FollowupEngine.gs overnightFollowupHintGs_. test/check-followup-single-path.py guards this order.
  const fromHistory = historyFollowUp(l);
  if (fromHistory) return fromHistory;
  const legacy = legacySingleCommentFollowUp(l);
  if (legacy) return legacy;

  // lead_closing_reason/lead_closing_comment (the sheet's own closing
  // disposition) preferred over the RM-entered closing_reason when
  // present — the more authoritative "why did this close" signal.
  const reason = String(l.lead_closing_reason || l.closing_reason || '').trim();
  if (reason) {
    const detail = String(l.lead_closing_comment || '').trim();
    const full = detail ? `${reason} — ${detail}` : reason;
    return `Lead closed (${full}) — no further follow-up needed unless it's reopened.`;
  }

  return noCommentFollowUp(l);
}

// Dashboard counterpart to FollowupEngine.gs's noCommentFollowUpGs_ —
// see that function's own comment for the full reasoning. Fired from
// suggestedFollowUp above when the lead's own assigned RM hasn't logged
// any usable comment (or closing reason) at all — instead of a flat
// "no comments logged yet" line regardless of how long this has been
// sitting untouched, reads call_attempts against the lead's last known
// Movement_Log snapshot (lastSnapshotBefore, tab-movement.js) to tell
// "genuinely stalled, nobody's dialing" from "actively being worked,
// just not narrated yet" — the two need different advice. Only draws
// that comparison once the baseline snapshot is itself at least 4 hours
// old; a snapshot from 20 minutes ago reading "unchanged" doesn't mean
// much on its own, the RM may simply not have re-attempted that
// recently yet. Replaces the old per-caller noCommentsFallback override
// (e.g. Overnight Leads' blanket "Connect ASAP") — this is strictly more
// specific than any fixed wording could be, so every caller now gets the
// same real signal instead of a guess.
// 2026-12-13: twin of noCommentCallsGs_ / noCommentFollowUpGs_ (FollowupEngine.gs) - see the comment there. KEEP IN SYNC.
function noCommentCalls(dialled, connected, talkSeconds){
  const conn = (connected > 0 && (talkSeconds == null || talkSeconds === '' || Number(talkSeconds) >= 10)) ? connected : 0;
  const note = !dialled ? '' : conn
    ? dialled + ' call' + (dialled === 1 ? '' : 's') + ' dialled' + (conn === dialled ? (dialled === 1 ? ' and connected' : ', all connected') : ', ' + conn + ' connected') + ', but nothing logged in the CRM'
    : dialled + ' call' + (dialled === 1 ? '' : 's') + ' dialled but nothing logged in the CRM';
  return { connected: conn, note: note };
}
function noCommentFollowUp(l){
  const baseline = lastSnapshotForLead(l); // per LEAD (email audit F18) - see core-lead-model.js
  const dialled = Number(l.call_attempts) || 0;
  const calls = noCommentCalls(dialled, Number(l.call_count) || 0, l.duration);
  const logFirst = calls.connected ? 'Log what the customer said, then call back. ' : '';
  if (!baseline || (_renderNow.getTime() - baseline.atMs) < 4 * 3600000) {
    return (logFirst || 'Call now and log what happened. ') + (dialled
      ? calls.note + ' yet.'
      : 'No call made yet. No comment added yet.');
  }
  if (dialled <= baseline.call_attempts) {
    return dialled
      ? (logFirst || 'Call again and log what happened. ') + calls.note + '. No new calls in over 4 hours.'
      : 'Call now. No new calls in over 4 hours. No comment added yet.';
  }
  const newAttempts = dialled - baseline.call_attempts;
  return (logFirst ? 'Log what the customer said, keep calling + send WhatsApp. ' : 'Keep calling + send WhatsApp. ') +
    `${newAttempts} more call attempt${newAttempts === 1 ? '' : 's'} since the last check. ` + calls.note + '.';
}

// Inner markup only — no wrapper div, so it can be injected into the
// pre-existing .action-log container on first toggle.
function actionLogTableMarkup(entries){
  if (!entries || !entries.length) return '';
  const rows = entries.map(e => {
    let dateStr = '', timeStr = '';
    if (e.ts) {
      const d = parseDate(e.ts);
      if (d) {
        // Same 12-hour IST convention as everywhere else in the dashboard.
        const p2 = n => String(n).padStart(2, '0');
        const dp = istParts(d);
        dateStr = `${dp.y}-${p2(dp.mo+1)}-${p2(dp.d)}`;
        let hh = dp.h;
        const ap = hh >= 12 ? 'PM' : 'AM';
        hh = hh % 12; if (hh === 0) hh = 12;
        timeStr = `${p2(hh)}:${p2(dp.mi)} ${ap}`;
      } else {
        dateStr = e.ts;
      }
    }
    return `<tr>
      <td>${esc(dateStr)}</td><td>${esc(timeStr)}</td>
      <td class="num">${e.attempt} of ${entries.length}</td>
      <td>${esc(e.outcome)}</td>
      <td>${esc(e.comment)}</td>
      <td>${esc(e.loggedBy)}</td>
    </tr>`;
  }).join('');
  return `<table class="mini-log-table">
      <thead><tr><th>Date</th><th>Time</th><th>Attempt</th><th>Outcome</th><th>CRM Comment</th><th>Logged By</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

// Single source of truth for every timestamp shown anywhere: 12-hour clock,
// labelled IST. Date stays YYYY-MM-DD so 07/08 can't be misread as 8 Jul.
// Sheet timestamps carry no timezone marker and are already IST, so the
// components are read back unchanged rather than converted — running them
// through a timezone shift would double-offset them.
function istStamp(v){
  const d = parseDate(v);
  if (!d) return String(v || '—');
  const p = istParts(d);
  const pad = n => String(n).padStart(2, '0');
  let h = p.h;
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${p.y}-${pad(p.mo + 1)}-${pad(p.d)} ${pad(h)}:${pad(p.mi)} ${ampm} IST`;
}
// Kept as aliases so existing call sites all resolve to the same format.
const isoStampIST = istStamp;
const isoStamp = istStamp;

// Raw minute counts stop being readable fast — "1164 working min" is really
// about 2.4 working days, which nobody computes in their head. Scale the
// unit to the magnitude.
function fmtWorkingWait(mins, suffix){
  suffix = suffix || 'waiting';
  if (mins == null) return '';
  if (mins < 60) return `${Math.round(mins)} min ${suffix}`;
  const hrs = mins / 60;
  if (hrs < 10) return `${hrs.toFixed(1)} working hrs ${suffix}`;
  const workDays = hrs / (CONFIG.WORK_END_HOUR - CONFIG.WORK_START_HOUR);
  return `${hrs.toFixed(0)} working hrs (~${workDays.toFixed(1)} work days) ${suffix}`;
}

