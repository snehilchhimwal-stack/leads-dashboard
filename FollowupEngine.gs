/**
 * Followup Engine — the comment-classification and Suggested Follow-up
 * text engine, a port of dashboard.html's own inferOutcome/OUTCOME_RULES/
 * FOLLOWUP_SUGGESTIONS (js/core-outcome-engine.js). Used by OvernightEmailer.gs's own
 * send path AND by AllIssuesEmailer.gs (both call overnightFollowupHintGs_
 * directly) — genuinely shared, not specific to either script, even
 * though several function names below still carry an "overnight" prefix
 * from before AllIssuesEmailer.gs existed.
 *
 * Split out of MovementTracker.gs/OvernightEmailer.gs (2026-08-28) as
 * part of a full compartmentalization pass — this file previously lived
 * split across a "movement tracking" script and an "overnight emailer"
 * script despite doing neither's actual job. Function/const names were
 * NOT renamed as part of this move (a rename is a separate, riskier
 * change requiring every call site to be found and updated) — only their
 * FILE changed. Moving code between .gs files in the SAME Apps Script
 * project has no functional effect (one shared namespace across every
 * file in a project).
 *
 * Real RM comments are short telecalling shorthand ("Ringing", "Switch
 * off. Wp msg sent.") at least as often as full sentences, and just as
 * often misspelled — every signal below is checked with typo tolerance (a
 * comment word within a small edit distance of a signal word counts as
 * that signal) so a spelling mistake attributes to its nearest real
 * keyword automatically. Kept traceable to js/core-outcome-engine.js: OUTCOME_RULES_GS_
 * and FOLLOWUP_SUGGESTIONS_GS_ below must stay in sync with that file's
 * OUTCOME_RULES/FOLLOWUP_SUGGESTIONS — mirror any change there here too.
 * See js/core-outcome-engine.js for the full rationale behind each rule's ordering,
 * signal choice, and typo-budget sizing.
 *
 * INTENDED differences from the dashboard's Suggested Follow-up (FE-5, 2026-10-13 - documented, not bugs; the outcome
 * rules themselves must stay identical):
 *   - the email appends FOLLOWUP_MODIFIERS_GS_ clauses (budget, preferred time/channel, decision-maker); the dashboard
 *     shows the primary suggestion only.
 *   - unmatchedFollowUpGs_ quotes the logger but not the timestamp, and its blank-comment line is shorter.
 *   - no closing_reason tier: emailed leads are open, so the dashboard's "Lead closed (...)" line never applies here.
 *   - latestOutcomeGs_'s last_comment fallback leaves loggedBy blank (the dashboard fills in the RM).
 *   - comment timestamps are read in the fixed "YYYY-MM-DD HH:MM" IST form only (the dashboard uses parseDate).
 *
 * Depends on Core.gs (getVal_, canonicalStage_, istDayKeyGs_) — load
 * order between files doesn't matter to Apps Script.
 *
 * ============================== SETUP ==============================
 * Paste this in as its own file, alongside every other file in this
 * project. See Core.gs's own setup note for the full file list.
 * ================================================================================
 */

// Extracts every dated entry's timestamp from the same
// "Name: Comment - YYYY-MM-DD HH:MM" pipe-separated log format
// dashboard.html's parseActionLog/combinedCommentsText parse. Only the
// timestamps are needed here (for followupOverdue's staleness check and
// underCalledToday's logged-today fallback in SlaEngine.gs) — not the
// outcome-keyword vocabulary those two exist for on the dashboard side,
// which nothing here needs.
function parseDatedCommentEntries_(internalComments, stageComments) {
  const combined = [internalComments, stageComments]
    .filter(function (t) { return String(t || '').trim(); })
    .join(' | ');
  if (!combined) return [];
  const dates = [];
  combined.split('|').forEach(function (entry) {
    // SE-3 (2026-10-13): the same entry regex as parseActionLog (JS) and latestOutcomeGs_ below - a "Name:" prefix is
    // required. Without it an unattributed dated line counted here but not on the dashboard, so the email and the
    // dashboard could disagree on No follow up in last 4 hours / Behind on Today's Calls.
    const m = entry.trim().match(/^(.*?):\s*(.*?)\s*-\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*$/);
    if (!m) return;
    const d = new Date(m[3].replace(' ', 'T') + ':00+05:30');
    if (!isNaN(d.getTime())) dates.push(d);
  });
  return dates;
}

function latestCommentTimestamp_(internalComments, stageComments) {
  const dates = parseDatedCommentEntries_(internalComments, stageComments);
  if (!dates.length) return null;
  return dates.reduce(function (a, b) { return b > a ? b : a; });
}

// ---------------------------------------------------------------------
// Keyword-based outcome inference.
// ---------------------------------------------------------------------
function _editDistanceGs_(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let twoBack = null;
  let oneBack = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) oneBack[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= n; j++) {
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
function _typoBudgetGs_(targetLen) {
  if (targetLen <= 4) return 0;
  if (targetLen <= 8) return 1;
  return 2;
}
// Signal words that only ever match EXACTLY, with no typo budget (FE-1..3, 2026-10-13): each sits within its budget of a
// common, unrelated word - 'declining' of "deciding" (2 edits), 'broker' of "broken" (1), 'ringing' of "bringing" (1) - so
// "client still deciding" read as Call Declined, "voice broken" as CP/Broker and "bringing wife" as Ringing. The real typos
// worth keeping get literal entries in the rule instead ('rining', 'brokers'), the 'buzy'/'disconect' precedent.
// KEEP IN SYNC with js/core-outcome-engine.js _EXACT_ONLY_SIGNAL_WORDS.
const _EXACT_ONLY_SIGNAL_WORDS_GS_ = { declining: true, broker: true, ringing: true };
function _wordsMatchGs_(word, target) {
  if (word === target) return true;
  if (_EXACT_ONLY_SIGNAL_WORDS_GS_[target] === true) return false;
  const budget = _typoBudgetGs_(target.length);
  if (!budget || Math.abs(word.length - target.length) > budget) return false;
  return _editDistanceGs_(word, target) <= budget;
}
// ===== CRM CALL STATUS (query v3, 2026-11-20, user request after checking 3 leads against Metabase) =====
// Every status entry the RM logs carries the call status they picked (Ringing, Busy, Call Declined, ...); query v3 puts it
// in brackets before the note: "Name: [Busy] Talking to someone else - date", or "Name: [Ringing] - date" for a call logged
// with no note (24% of entries). The STATUS decides whether the call reached the customer - "Talking to someone else" under
// [Busy] is a customer on another call, not a conversation - and the note adds detail. An unknown bracket stays in the note.
// Data without brackets (query v2) reads exactly as before. KEEP IN SYNC with the twin.
const CALL_STATUS_KIND_GS_ = { 'ringing': 'noreach', 'busy': 'noreach', 'call declined': 'noreach', 'not reachable': 'noreach',
  'followup missed': 'noreach', 'invalid no': 'stop', 'call connected': 'conversation',
  // 2026-11-25 (Snehil): "Connected On Whatsapp" means the RM messaged the client on WhatsApp - they still need to connect.
  // It is a WhatsApp sent, not a conversation (it used to be read as the customer replying).
  'connected on whatsapp': 'noreach' };
const CALL_STATUS_OUTCOME_GS_ = { 'ringing': 'Ringing / RNR', 'busy': 'Busy', 'call declined': 'Call Declined',
  'not reachable': 'Switched Off', 'followup missed': 'Follow-up Missed', 'invalid no': 'Wrong Number',
  'connected on whatsapp': 'WhatsApp Sent' };
function splitCallStatusGs_(comment) {
  const m = String(comment || '').match(/^\s*\[([^\]]{2,40})\]\s*(.*)$/);
  if (m && Object.prototype.hasOwnProperty.call(CALL_STATUS_KIND_GS_, m[1].trim().toLowerCase())) {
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
// KEEP IN SYNC with js/core-outcome-engine.js SPELLING_FIXES.
const SPELLING_FIXES_GS_ = {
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
const HINDI_SCRIPT_LETTERS_GS_ = '\u0900-\u0963\u0966-\u097F';
const HINDI_SCRIPT_PHRASES_GS_ = [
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
  return [new RegExp('(?<![a-z0-9' + HINDI_SCRIPT_LETTERS_GS_ + '])' + p[0] + '(?![a-z0-9' + HINDI_SCRIPT_LETTERS_GS_ + '])', 'g'), ' ' + p[1] + ' '];
});
const HINDI_SCRIPT_WORDS_GS_ = {
  'नंबर': 'number', 'नम्बर': 'number',
  'गलत': 'wrong', 'ग़लत': 'wrong', 'रॉन्ग': 'wrong', 'रोंग': 'wrong', 'राँग': 'wrong', 'रांग': 'wrong',
  // 2026-12-24 (17:00 alert, user-approved): three more ways the transcripts spell "wrong".
  'राॉंग': 'wrong', 'रॉंग': 'wrong', 'रॉन्ंग': 'wrong',
  'बिजी': 'busy', 'बिज़ी': 'busy', 'व्यस्त': 'busy',
  'कॉल': 'call', 'बैक': 'back', 'करो': 'karo',
};
const HINDI_SCRIPT_WORD_RE_GS_ = new RegExp('[' + HINDI_SCRIPT_LETTERS_GS_ + ']+', 'g');
function hindiScriptToEnglishGs_(lowerText) {
  let t = String(lowerText);
  if (!/[\u0900-\u097F]/.test(t)) return t;
  HINDI_SCRIPT_PHRASES_GS_.forEach(function (p) { t = t.replace(p[0], p[1]); });
  return t.replace(HINDI_SCRIPT_WORD_RE_GS_, function (w) {
    return Object.prototype.hasOwnProperty.call(HINDI_SCRIPT_WORDS_GS_, w) ? HINDI_SCRIPT_WORDS_GS_[w] : w;
  });
}
function fixSpellingGs_(lowerText) {
  return hindiScriptToEnglishGs_(lowerText).replace(/[a-z0-9]+/g, function (w) {
    return Object.prototype.hasOwnProperty.call(SPELLING_FIXES_GS_, w) ? SPELLING_FIXES_GS_[w] : w;
  });
}
// 2026-12-26 (user-approved, lead 2300797): the text without its greetings ("good morning") and without the times of day that
// belong to something that already happened: "morning we spoke", "morning mein baat hui thi", "enquiry this morning", "calls since
// morning". Judged inside one sentence. When the same words also ask for a call ("evening mein call back karne bola tha"), the time stays.
function withoutPastTimesGs_(c) {
  const text = String(c).replace(/(?:\bgood|गुड|गुड्|గుడ్)\s+(morning|afternoon|evening|night)\b/g, ' ');
  const stop = /[।.?!|~\n]|speaker/;
  const asks = /\b(tomorrow|tmrw|call\s*back|callback|cb|connect|will|shall|can|asked|ask|need|please|pls)\b|करने|करना|करूं|करूँ/;
  return text.replace(/\b(morning|afternoon|evening|night)\b/g, function (w, _g, at) {
    const before = text.slice(Math.max(0, at - 60), at).split(stop).pop();
    const after = text.slice(at + w.length, at + w.length + 60).split(stop)[0];
    if (/\bsince\s+((this|early|today|yesterday)\s+)?$/.test(before)) return ' ';
    if (asks.test(before.slice(-30)) || asks.test(after.slice(0, 40))) return w;
    const past = /\byesterday\s+((in\s+)?the\s+)?$/.test(before) ||
      /^\s*,?\s*((itself|only)\s+)?(we|i|you)\s+((had|have|just|also)\s+)*(spoke|spoken|talked|called|discussed|connected|enquired|inquired)\b/.test(after) ||
      /\b(spoke|talked|discussed|called|enquired|inquired|enquiry|inquiry)\s+((to|with|you|him|her|sir|on|in|the|this|today|early|earlier)\s+)*$/.test(before) ||
      /(बात|discussion|enquiry|inquiry|call)[^,]{0,20}(हुई|हुआ|रहा|रही|गई)\s+(थी|था|है)\s*$/.test(before) ||
      /^[^,]{0,40}?(बात|discussion|enquiry|inquiry|call|इंक्वायरी)[^,]{0,20}?(हुई|हुआ|थी|था|डाली)/.test(after) ||
      /^\s*(में|को)?\s*(ही\s+)?(बोला|कहा|बताया)\s+(था|थी)/.test(after);
    return past ? ' ' : w;
  });
}
function _wordsOfGs_(text) {
  return String(text).toLowerCase().replace(/'/g, '').match(/[a-z0-9]+/g) || [];
}
const _signalWordsCacheGs_ = {};
function _signalWordsOfGs_(signal) {
  let w = _signalWordsCacheGs_[signal];
  if (!w) { w = signal.split(' '); _signalWordsCacheGs_[signal] = w; }
  return w;
}
function _signalMatchesGs_(commentWords, signal) {
  const target = _signalWordsOfGs_(signal);
  if (target.length === 1) return commentWords.some(function (w) { return _wordsMatchGs_(w, target[0]); });
  for (let i = 0; i + target.length <= commentWords.length; i++) {
    let ok = true;
    for (let j = 0; j < target.length; j++) {
      if (!_wordsMatchGs_(commentWords[i + j], target[j])) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}
function _anySignalGs_(commentWords, signals) {
  return signals.some(function (s) { return _signalMatchesGs_(commentWords, s); });
}
// "to let" as the property type ("flat is to let", "to-let board", "to let his flat") - but not the ordinary verb phrase
// "to let him/her/me/us/them/you know" or "to let know" (FE-3, 2026-10-13). KEEP IN SYNC with js/core-outcome-engine.js _hasToLetProperty.
const _TO_LET_NOT_PROPERTY_NEXT_GS_ = { him: true, her: true, me: true, us: true, them: true, you: true, know: true };
function _hasToLetPropertyGs_(commentWords) {
  for (let i = 0; i + 1 < commentWords.length; i++) {
    if (commentWords[i] !== 'to' || commentWords[i + 1] !== 'let') continue;
    if (_TO_LET_NOT_PROPERTY_NEXT_GS_[commentWords[i + 2]] !== true) return true;
  }
  return false;
}

// This array was audited against a real batch of ~400 rows pulled from
// Unmatched_Comments_Log on 2026-08-28 — every addition/new entry below
// (marked at its own site) traces back to a genuine, RECURRING pattern in
// that batch, not a one-off. Two real, recurring phrases from that same
// batch were deliberately left OUT rather than guessed at: "BPCL"
// (appeared 5+ times — "not giving BPCL", "bpcl not given" — meaning
// unconfirmed) and "already visited [some other project]" alone (visited
// OUR project vs a COMPETITOR's is genuinely ambiguous from the text
// alone, and guessing wrong here risks giving the OPPOSITE advice of
// what's actually true) — see UnmatchedCommentLogger.gs's own review
// workflow for how a pattern like this should get resolved.
const OUTCOME_RULES_GS_ = [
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
    ], test: function (c, w) {
      return (_anySignalGs_(w, ['incoming']) && _anySignalGs_(w, ['barred', 'not available']))
        || w.indexOf('unavailable') !== -1 || w.indexOf('ivr') !== -1;
    } },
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
    ], test: function (c, w) {
      return (_anySignalGs_(w, ['invalid']) && _anySignalGs_(w, ['number', 'no']))
        || (_anySignalGs_(w, ['exist']) && _anySignalGs_(w, ['doesnt', 'does', 'not', 'nahi']))
        // 2026-12-20 (19 Dec 17:00 alert, user-approved): "Client said by mistake someone had shared his number".
        || (/\bby\s+mistake\b/.test(c) && /\b(shared|gave|given|put|entered)\s+(his|her|my|their|the)\s+(number|no)\b/.test(c));
    } },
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
      // entry — same reasoning as 'buzy' just below).
      'call rejected', 'rejected the call', 'disconect',
    ], test: function (c) { return /^disconnect\s*-?\s*$/.test(c); } },
  // 2026-12-14: "he is in office" / "she is outside" (17:00 generic-advice alert) = busy right now.
  { outcome: 'Busy', signals: ['busy', 'buzy'], test: function (c) { return /\b(is|am|was)\s+(in|at)\s+(the\s+)?office\b/.test(c) || /\b(is|am)\s+outside\b(?!\s+(of\s+)?(india|the\s+country|country|city|town|station))/.test(c); } },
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
  // fixing this same file's de-dup bug — see UnmatchedCommentLogger.gs):
  // by far the SINGLE LARGEST recurring bucket in that batch was a
  // customer already being worked by a DIFFERENT RM or channel partner —
  // "already in touch with RM X", "she already touch with someone",
  // "already discussed with other rtmi", "already spoke to someone
  // asking details directly". Distinct from Booked Elsewhere (no
  // purchase decision implied, just a duplicate/overlapping lead) and
  // from Needs Cross-Team Routing (that's the RM asking for a hand-off;
  // this is the CUSTOMER reporting they're already someone else's).
  // Checked at the same tier, since both mean "don't just retry the call
  // — this needs de-duplication/ownership resolved first".
  { outcome: 'Already With Another RM/CP', signals: [
      'already in touch', 'already touch', 'in touch with someone', 'already discussed with',
      'already spoke to', 'already talked with', 'in contact with', 'has conversation with',
      'to other rm', 'touch with another', 'contact with another',
      // 2026-12-13: "already having word with someone" (17:00 generic-advice alert).
      'having word with', 'word with someone', 'already talking', 'already speaking',
      // 2026-12-14: "she is in touch other rm", "already had discussion with some(one) from our team".
      'in touch other', 'touch other rm', 'already had discussion',
    ], test: function (c) { return /\bhad\s+(a\s+)?discussion\s+with\s+(some|someone|somebody|other|another|our)\b/.test(c)
      // 2026-12-24: "Said had. A word for shapoorji" = the customer already spoke to someone.
      || /\b(said|says|told)\s+(he\s+|she\s+|they\s+|me\s+)?(has\s+|have\s+)?(already\s+)?had\s*\.?\s*(a\s+)?word\s+(for|with)\b/.test(c)
      // 2026-12-28 (27 Dec 17:00 alert, user-approved): "Client said he is discussed with Rajdeep sir" = a named colleague already has the customer.
      // The CUSTOMER must be the one who spoke: the RM's own "spoke to Sharma sir" is about the customer.
      || /\b(he|she|they|client|customer|cx)\s+(is\s+|has\s+|have\s+|had\s+|was\s+)?(already\s+)?(discussed|discussing|spoke|spoken|talked|talking)\s+(with|to)\s+(?!(my|his|her|their|your|our)\b)[a-z]+(\s+[a-z]+)?\s+(sir|madam|mam|ma'am)\b/.test(c); } },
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
  { outcome: 'BPCL Not Shared', test: function (c, w) {
      if (!_anySignalGs_(w, ['bpcl'])) return false;
      return _anySignalGs_(w, ['not', 'nahi', 'didnt', 'doesnt', 'no']);
    } },
  // 2026-12-18 (user, 10:00 alert 2297910 "MHADA mai flat laga hai"): government-scheme / lottery flat enquiry.
  { outcome: 'Government Housing Enquiry (Out of Scope)', signals: ['mhada', 'cidco', 'pmay', 'sra', 'lottery', 'awas yojana'] },
  // FE-3 (2026-10-13): 'to let' moved from `signals` into the test - as a plain phrase it matched "asked to let him know".
  { outcome: 'Resale / Rental (Out of Scope)', signals: ['resale', 'resell', 'second hand'],
    test: function (c, w) {
      if (_hasToLetPropertyGs_(w)) return true;
      if (!_anySignalGs_(w, ['rent', 'rental', 'renting'])) return false;
      if (_anySignalGs_(w, ['current', 'currently'])) return false;
      return _anySignalGs_(w, ['want', 'wants', 'need', 'needs', 'looking', 'require', 'requires', 'searching', 'search']);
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
  { outcome: 'Ringing / RNR', signals: ['ringing', 'rining'], test: function (c) { return /^ring\s*-?\s*$/.test(c); } },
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
  { outcome: 'WhatsApp Unavailable', test: function (c, w) { return _anySignalGs_(w, ['whatsapp', 'wp', 'wa']) && _anySignalGs_(w, ['not on', 'not available']); } },
  { outcome: 'WhatsApp Sent', signals: ['dwm', 'textedon'],
    test: function (c, w) {
      return _anySignalGs_(w, ['whatsapp', 'whats app', 'whats up', 'wp', 'wa', 'msg', 'mesg', 'message', 'text']) &&
        _anySignalGs_(w, ['drop', 'dropped', 'shared', 'share', 'sent', 'pinged', 'texted']);
    } },
  // 2026-12-19 (user: "DS means details shared", lead note "DS" in the 17:00 alert).
  { outcome: 'Details Shared', signals: ['ds'], test: function (c, w) { return _anySignalGs_(w, ['shared', 'share', 'sent']) && _anySignalGs_(w, ['detail', 'brochure', 'project', 'info'])
    // 2026-12-29 (29 Dec 17:00 alert, lead 2304273): "projects details send" = the RM sent them. Not a request ("asked / wants / will ... details send").
    || (/\bdetails?\s+send\b/.test(c) && !/\b(ask\w*|want\w*|need\w*|please|pls|plz|will|request\w*|to\s+get)\b/.test(c)); } },
  { outcome: 'Visit Completed', signals: [
      'visit done', 'visited site', 'site visited', 'visit completed', 'came for visit', 'visited the project',
    ],
    // 2026-12-31 (17:00 alert, lead 2305653): "Client have visited this project yesterday" - not "has not visited this project". KEEP IN SYNC with the twin.
    test: function (c) { return /\bvisited\s+(this|our)\s+project\b/.test(c) && !/\b(not|never|haven'?t|hasn'?t|didn'?t)\s+(\w+\s+){0,2}visited\b/.test(c); } },
  { outcome: 'Visit Arranged', signals: [
      'site visit', 'visit scheduled', 'visit arranged', 'visit booked', 'visit fixed', 'visit confirmed',
      'will visit', 'coming for visit', 'visit planned',
    // 2026-12-14: "comming on next weekend" (spelling fixed above) - a planned visit day.
    ], test: function (c) { return /\bcom+ing\s+(on\s+)?(this\s+|next\s+|coming\s+)?(weekend|saturday|sunday)\b/.test(c) ||
      /\b(will|going\s+to)\s+(going\s+to\s+)?come\s+(at\s+|on\s+|this\s+|next\s+)?(weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow)\b/.test(c); } }, // 2026-12-16: "will going to come at Sunday"
  { outcome: 'Loan In Process', signals: ['document submitted', 'bank process'],
    test: function (c, w) { return _anySignalGs_(w, ['loan']) && _anySignalGs_(w, ['process', 'sanction', 'approval']); } },
  { outcome: 'Not Interested', signals: [
      'not interested', 'no interest', 'no longer interested', 'not looking',
      'no requirement', 'not requirement', 'dropped the plan', 'dropped the idea', 'ni',
      // 2026-12-16: "has no plans to invest or buy a property" (13:00 generic-advice alert).
      'no plans to invest', 'no plan to invest', 'no plans to buy', 'no plan to buy', 'no plans to purchase',
      'no plan to purchase', 'not planning to buy', 'not planning to invest',
    ],
    // 2026-12-13: the RM's own "CLOSE." / "CLOSE -" at the start of a note (17:00 generic-advice alert). Needs the
    // punctuation so "close to station" never reads as a close request.
    test: function (c) { return /^closed?\s*[.:,!\/-]/.test(c)
      // 2026-12-24: "doesnt want to entertain more".
      || /\b(does\s*n[o'\u2019]?t|doesnt|did\s*n[o'\u2019]?t|didnt|not)\s+(want\s+to|wants\s+to|wanna)\s+entertain\b/.test(c); } },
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
    test: function (c) { return /\b(expect\w*|want\w*|need\w*|ask\w*\s+for|looking\s+for)\s+(?:\w+\s+){0,3}(less|lesser|lower|low|reduced|cheaper)\s+(price|pricing|rate|cost)s?\b/.test(c)
      || (/\b(price|pricing)\s+(is\s+)?(an?\s+)?(issue|concern|problem)s?\b/.test(c) && !/\b(no|not\s+an?|without)\s+(any\s+)?(price|pricing)\s+(issue|concern|problem)/.test(c))
      || /\b(price|pricing)\s+(is\s+|are\s+)?(feels?\s+|seems?\s+|looks?\s+)?(quite\s+|bit\s+|little\s+)?(on\s+the\s+)?higher\b/.test(c); } },
  // 2026-12-14: "He asked for the details" (17:00 generic-advice alert).
  { outcome: 'Interested', signals: ['interested', 'asked for details', 'asked for the details', 'asked details', 'wants details', 'want details'] },
  { outcome: 'DNP', signals: [
      'call again', 'dnp', 'call back', 'callback', 'call later', 'call after', 'call tomorrow',
      'requested callback', 'asked to call', 'cb',
      // 2026-12-14: "Not right time to discuss anything" (17:00 generic-advice alert).
      'not right time', 'not the right time', 'not a right time', 'not a good time', 'not good time',
    ], test: function (c) {
      // "call me <time>"/"connect <time>"/Hindi "<time> baje call karo" —
      // the plain multi-word `signals` above only ever match CONSECUTIVE
      // words with nothing between them, so "call me tomorrow"/"call me
      // back" never matches "call tomorrow"/"call back" because of the
      // inserted "me" — this was, by a wide margin, the single biggest
      // recurring miss found in a real batch of Unmatched_Comments_Log
      // rows (dozens of comments shaped exactly like "SHE SAID CALL ME
      // 3.30 PM" / "asked me to connect tomorrow at 11 Am").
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
  { outcome: 'Other City (Out of Scope)', test: function (c) { return /\b(?:looking|searching)\s+(?:(?:only|for|at|in|a|an|any|some|the|his|her|their|own|home|house|propert(?:y|ies)|flats?|plots?|villas?|land|options?|\d(?:\.\d)?\s*bhk)\s+){0,6}(?:punjab|chandigarh|mohali|ludhiana|amritsar|jalandhar|haryana|panipat|delhi|gurgaon|gurugram|noida|ghaziabad|faridabad|lucknow|kanpur|varanasi|ayodhya|agra|meerut|dehradun|jaipur|udaipur|jodhpur|rajasthan|gujarat|ahmedabad|surat|vadodara|baroda|rajkot|indore|bhopal|nagpur|nas(?:h)?ik|aurangabad|kolhapur|solapur|satara|goa|kolkata|patna|bihar|ranchi|jharkhand|raipur|bhubaneswar|odisha|guwahati|assam|kerala|kochi|cochin|trivandrum|coimbatore|mysore|mysuru|mangalore|vizag|visakhapatnam|vijayawada|tirupati|jammu|kashmir)\b(?!\s*(?:road|rd|highway|phata|bypass)\b)/.test(c); } },
  // 2026-12-14 (10:00 generic-advice alert, a Pune plot lead): the RM has nothing that matches and/or has already
  // suggested alternatives ("not any option, already suggested 2 options"). The next step is to ask whether a
  // suggested option works, else close - not a fresh requirement call. Before Requirement Noted, which would
  // otherwise take the "looking plot in ..." half of such a note.
  { outcome: 'No Matching Option', test: function (c) {
      if (/\b(no|not any|dont have any|do not have any|not having any|no other)\s+(matching\s+|suitable\s+|such\s+)?(option|options|inventory)\b(?!\s+but\b)/.test(c)) return true; // not "no option but to wait"
      // 2026-12-31 (17:00 alert, lead 2305492): "i pitch other options bt he denied" - not a plan ("will pitch other options"). KEEP IN SYNC with the twin.
      if (/\bpitch\s+(\d+\s*)?(other|alternate|alternative)\s+options?\b/.test(c) && !/\b(will|shall|to|can|could|should|would|must|pls|please|let\s+me)\s+pitch\b/.test(c)) return true;
      return /\b(suggested|pitched|gave|given)\s+(\d+\s*)?(other\s+|alternate\s+|alternative\s+)?options?\b/.test(c);
    } },
  // 2026-12-28 (28 Dec 10:00 alert; Snehil: "csop is customer sale of property"): "Csop , no funds as of now" - the client must sell their own
  // property before they can buy. After every call result, before Requirement Noted. KEEP IN SYNC with the twin.
  { outcome: 'Own Property Sale First', test: function (c) { return /\b(csop|c\.s\.o\.p|customer\s+sale\s+of\s+property)\b/.test(c)
      && !/\b(no|not\s+a|not|without)\s+(csop|c\.s\.o\.p)\b/.test(c) && !/\bcsop\s+(is\s+)?(done|completed|over)\b/.test(c); } },
  // 2026-12-28 (28 Dec 17:00 alert): "location issue" (lead 2270828), "has location concern" - the project's area does not suit the client.
  // The next step is their preferred area, not a general call. After every call result, before Requirement Noted. KEEP IN SYNC with the twin.
  { outcome: 'Location Not Suitable', test: function (c) { return /\blocation\s+(is\s+)?(an?\s+|the\s+)?(main\s+)?(issues?|problem|concern|mismatch|not\s+suitable)\b/.test(c)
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
    test: function (c, w) {
      // A `signals` phrase list alone missed the MORE common real shape:
      // "Looking 2bhk under 50 lac" (no "for"), not "Looking FOR 2bhk...".
      // Requires BOTH a seeking word AND an actual property-shape mention
      // (BHK count, budget unit, or property type) — same defensive
      // pairing as the Resale/Rental rule above — so a bare "looking"
      // elsewhere in an unrelated sentence can't misfire this; this rule
      // is deliberately LAST anyway, so everything more specific has
      // already had first refusal by the time it runs.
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
      if (!_anySignalGs_(w, ['looking', 'want', 'wants', 'searching', 'search', 'need', 'needs', 'required', 'requirement'])) return false;
      if (/\bper\s*s(q\.?\s*)?ft\b|\bpersq?ft\b|\b\d+\s*k?\s*(\/\s*)?(psf|sft|sq\.?\s*ft)\b/.test(c)) return true;
      // "2bhk"/"3bhk" (digit glued directly to "bhk", no space) is
      // extremely common and can NEVER match as a fuzzy word signal — a
      // leading digit makes the whole token "2bhk", not "bhk", and short
      // words like "bhk" get zero typo tolerance (see _typoBudgetGs_) —
      // checked directly against the raw comment text instead of the
      // tokenized word list for exactly that reason.
      if (/\d\s*bhk\b/i.test(c)) return true;
      // Deliberately no 'rent' here — "currently on rent, wants to buy"
      // is a real, tested case (their PRESENT situation, not what they
      // want) that would otherwise misfire; genuine rental-seeking is
      // already handled by the dedicated Resale/Rental rule above, which
      // has its own currently/current exclusion for exactly this reason.
      return _anySignalGs_(w, [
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
  { outcome: 'Out of Station', test: function (c) { return /\bnot\s+(currently\s+|right\s+now\s+)?in\s+(bangalore|bengaluru|blr|mumbai|navi\s+mumbai|pune|thane|hyderabad|hyd|delhi|india|the\s+city|city)\b/.test(c); } },
];

// P-5 (2026-11-05): results are cached by comment text for the execution (the same text always gets the same outcome; the
// dashboard twin inferOutcome caches the same way). Many leads share identical comments ("RNR", "Busy", ...), and the fuzzy
// matching against every signal is the most CPU-heavy step of the snapshot run.
const INFER_OUTCOME_CACHE_GS_ = new Map();
function inferOutcomeGs_(comment) {
  const cacheKey = String(comment);
  const cached = INFER_OUTCOME_CACHE_GS_.get(cacheKey);
  if (cached !== undefined) return cached;
  const result = inferOutcomeUncachedGs_(comment);
  if (INFER_OUTCOME_CACHE_GS_.size > 50000) INFER_OUTCOME_CACHE_GS_.clear(); // a bound, far above one run's distinct comments
  INFER_OUTCOME_CACHE_GS_.set(cacheKey, result);
  return result;
}
function inferOutcomeUncachedGs_(comment) {
  const call = splitCallStatusGs_(comment);
  if (call.key && (!call.text || /^[\s\-_./]+$/.test(call.text))) return CALL_STATUS_OUTCOME_GS_[call.key] || 'No Real Update';
  const c = fixSpellingGs_(call.text.toLowerCase());
  if (/^[\s\-_./]+$/.test(c)) return 'No Real Update';
  const words = _wordsOfGs_(c);
  for (let i = 0; i < OUTCOME_RULES_GS_.length; i++) {
    const rule = OUTCOME_RULES_GS_[i];
    if ((rule.signals && _anySignalGs_(words, rule.signals)) || (rule.test && rule.test(c, words))) return rule.outcome;
  }
  return 'Update';
}

const FOLLOWUP_SUGGESTIONS_GS_ = {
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

// Fallback for when inferOutcomeGs_ finds no keyword match at all — a
// comment that's real information but doesn't contain any known outcome
// keyword. Quoting the real latest note beats a canned "read the
// comments" line, since the overnight email doesn't otherwise show
// comment text anywhere near the Suggested Follow-up column.
function unmatchedFollowUpGs_(comment, loggedBy) {
  const text = String(comment || '').trim();
  if (!text) return 'Manual review required — no keyword match found. Read the comments and log a specific next call/action.';
  const who = String(loggedBy || '').trim();
  return 'No keyword match — latest note' + (who ? ' (' + who + ')' : '') + ': "' + text + '". Read this and log a specific next call/action.';
}

// ===== FOLLOW-UP MODIFIERS =====
// A second, INDEPENDENT pass over the same comment text, run in addition
// to (not instead of) inferOutcomeGs_/FOLLOWUP_SUGGESTIONS_GS_ above. The
// primary outcome picks the FIRST matching category in priority order and
// stops there — real comments often carry a second, genuinely actionable
// signal that the primary category never gets a chance to surface (e.g. a
// comment that reads as "Call Declined" because of "cut the call" ALSO
// names a specific callback time, which the generic Call Declined text
// has no way to mention). Modifiers don't compete with each other or
// with the primary outcome — every one that fires gets appended, so a
// comment can carry a primary label plus several stacked clauses.
//
// Deliberately scoped to 4 self-contained modifiers for this first pass
// (budget, preferred time, preferred channel, decision-maker-elsewhere) —
// each is a pure keyword/pattern check with no external data dependency.
// Two more discussed but NOT built here (rejected-a-specific-project /
// interested-in-an-alternative-project) need a reliable project-name list
// to match against plus positive/negative sentiment disambiguation around
// the name — meaningfully higher false-positive risk, left for a
// follow-up once this simpler set has been seen against real data.
//
// Each entry: id (for future reference/logging), an optional `signals`
// list checked via the same _anySignalGs_ fuzzy matching every
// OUTCOME_RULES_GS_ entry uses, an optional `skipIf` (outcome name to
// suppress this modifier for — avoids a clause that just restates the
// primary suggestion), and `detect(c, words)` returning either null (no
// match) or the clause string to append — a function rather than a
// static string so a modifier can quote back the SPECIFIC phrase it
// found (e.g. the actual time mentioned), not just a generic template.
const FOLLOWUP_MODIFIERS_GS_ = [
  {
    id: 'budgetConcern',
    skipIf: 'Budget Concern', // primary suggestion already covers this — don't say it twice
    signals: ['budget', 'expensive', 'too high', 'high price', 'costly', 'costlier', 'cant afford', 'cannot afford', 'out of budget', 'beyond budget'],
    detect: function (c, words) {
      if (!_anySignalGs_(words, this.signals)) return null;
      // 2026-12-29 (29 Dec 17:00 alert, lead 2304273): "budget not disclosed" is not a concern - look for one in the rest of the note.
      const rest = c.replace(/\bbudget\s+(is\s+|was\s+)?(not\s+(yet\s+)?|un)(disclosed?|shared?|mentioned|told|given|confirmed|discussed)\b/g, ' ')
        .replace(/\b(not|didn['\u2019]?t|did\s+not|haven['\u2019]?t|hasn['\u2019]?t)\s+(yet\s+)?(disclos\w*|shar\w*|mention\w*|tell\w*|told|giv\w*)\s+(me\s+|us\s+)?(the\s+|his\s+|her\s+|their\s+|any\s+)?budget\b/g, ' ');
      if (rest !== c && !_anySignalGs_(_wordsOfGs_(rest), this.signals)) return null;
      return 'They also raised a budget concern — confirm their actual range and check whether a lower-ticket unit/project fits before writing them off.';
    },
  },
  {
    id: 'preferredTime',
    detect: function (c) {
      // Explicit time ("after 6pm", "before 10 am", "by 7pm") — quote the
      // exact phrase back, since "call them back at the right time" is
      // far more useful with the actual time attached.
      // FE-4 (2026-10-13): the hour must carry am/pm or minutes ("after 6pm", "around 5:30") - a bare number read "after 2
      // days" / "by 3 weeks" as a clock time. Minutes followed by a money unit ("around 1.25 cr") are a budget, not a time.
      const explicit = c.match(/\b(after|before|around|by)\s*\d{1,2}(?:\s*(?:am|pm|a\.m\.?|p\.m\.?)|[:.]\d{2}(?!\s*(?:cr|crore|crores|lac|lacs|lakh|lakhs|l|k)\b)(?:\s*(?:am|pm|a\.m\.?|p\.m\.?))?)(?![a-z0-9])/);
      if (explicit) {
        return 'They mentioned a specific time ("' + explicit[0].trim() + '") — target the callback for then, not a random slot.';
      }
      // Looser part-of-day mention with no exact hour — still worth a
      // callback-timing nudge, just without a phrase to quote. EXACT word
      // match only, not the fuzzy _anySignalGs_ every other signal check
      // in this file uses — found via this file's own test suite
      // (Tests_FollowupEngine.gs): "right now" was fuzzy-matching "night"
      // (edit distance 1, within the typo budget for a 5-letter word),
      // producing a false "preferred time of day: night" clause on a
      // comment that never mentioned a time at all. Ordinary short
      // English words like these collide with real typos far more easily
      // than the domain-specific multi-word signal phrases elsewhere in
      // this file, so this one check stays exact.
      // 2026-12-24: a greeting ("good morning sir") is not a preferred time; it put a false calling time on ~970 open leads.
      // 2026-12-26: nor is the time of an EARLIER call or enquiry ("morning we spoke").
      const words = _wordsOfGs_(withoutPastTimesGs_(c));
      const partOfDay = ['evening', 'morning', 'afternoon', 'night'].find(function (w) { return words.indexOf(w) !== -1; });
      if (partOfDay) return 'They mentioned a preferred time of day (' + partOfDay + ') — target the callback for then, not a random slot.';
      return null;
    },
  },
  {
    id: 'preferredChannel',
    detect: function (c, words) {
      // Needs BOTH a channel word AND an explicit preference word — a bare
      // mention of "whatsapp" (e.g. from the existing WhatsApp
      // Sent/Unavailable outcomes) isn't the same as "only reach me on
      // WhatsApp, don't call".
      const hasPreferenceWord = _anySignalGs_(words, ['only', 'prefer', 'dont call', 'not call', 'reach on', 'contact on', 'message me']);
      if (!hasPreferenceWord) return null;
      if (_anySignalGs_(words, ['whatsapp', 'wp', 'wa'])) return 'They asked to be reached via WhatsApp instead of a call — switch channels for this follow-up.';
      if (_anySignalGs_(words, ['sms', 'text', 'message', 'msg'])) return 'They asked to be reached via text/SMS instead of a call — switch channels for this follow-up.';
      return null;
    },
  },
  {
    id: 'decisionMakerElsewhere',
    detect: function (c, words) {
      const hasFamilyWord = _anySignalGs_(words, ['husband', 'wife', 'spouse', 'partner', 'family']);
      const hasConsultWord = _anySignalGs_(words, ['decide', 'discuss', 'consult', 'ask', 'check with', 'talk to']);
      if (!hasFamilyWord || !hasConsultWord) return null;
      return 'Decision involves someone who wasn\'t part of this call — find out who, and when they\'ll be available together.';
    },
  },
];

// Runs every FOLLOWUP_MODIFIERS_GS_ entry against one comment and returns
// the clause strings for whichever ones fire (0 or more) — the caller
// (overnightFollowupHintGs_) appends these to the primary suggestion.
// `primaryOutcome` lets a modifier suppress itself when the primary
// suggestion already covers the same ground (see budgetConcern's skipIf).
// P8 (2026-12-11): cached per (comment, primaryOutcome) for the execution, the same way inferOutcomeGs_ is - the result depends on nothing else, and the
// history walk runs it over every entry of every lead on each of the three email runs. A copy is returned, so a caller can never change the cached list.
const FOLLOWUP_MODIFIERS_CACHE_GS_ = new Map();
function detectFollowupModifiersGs_(comment, primaryOutcome) {
  const cacheKey = String(comment) + '\u0000' + String(primaryOutcome);
  const cached = FOLLOWUP_MODIFIERS_CACHE_GS_.get(cacheKey);
  if (cached !== undefined) return cached.slice();
  const result = detectFollowupModifiersUncachedGs_(comment, primaryOutcome);
  if (FOLLOWUP_MODIFIERS_CACHE_GS_.size > 50000) FOLLOWUP_MODIFIERS_CACHE_GS_.clear(); // a bound, far above one run's distinct comments
  FOLLOWUP_MODIFIERS_CACHE_GS_.set(cacheKey, result);
  return result.slice();
}
function detectFollowupModifiersUncachedGs_(comment, primaryOutcome) {
  const c = fixSpellingGs_(splitCallStatusGs_(comment).text.toLowerCase());
  if (!c) return [];
  const words = _wordsOfGs_(c);
  const clauses = [];
  FOLLOWUP_MODIFIERS_GS_.forEach(function (mod) {
    if (mod.skipIf && mod.skipIf === primaryOutcome) return;
    const clause = mod.detect(c, words);
    if (clause) clauses.push(clause);
  });
  return clauses;
}

// Own-comment text only (internal_status_comments + stage_comments,
// pipe-joined) — NOT the dashboard's own richer collateFamilyComments
// (js/core-outcome-engine.js), which also folds in every sibling copy of the SAME
// customer across other regions/sources. That sibling collation depends on
// the dashboard's own in-browser identity-clustering over the WHOLE
// fetched dataset — state that only exists in a signed-in browser tab, not
// in an unattended server-side trigger. A human filling in Lead_Followups'
// suggested_followup column still sees this row's real comment history;
// they just don't get other copies' comments folded in automatically the
// way the dashboard's own Generate flow provides.
function combinedCommentsTextGs_(row, colIndex) {
  const internal = String(getVal_(row, colIndex, 'internal_status_comments') || '').trim();
  const stage = String(getVal_(row, colIndex, 'stage_comments') || '').trim();
  return [internal, stage].filter(function (s) { return s; }).join(' | ') || '(no comments logged)';
}

// Mirrors the dashboard's own overnightStatusLabel (js/tab-movement.js) —
// canonical funnel stage, Title Cased, or the raw stage text verbatim when
// it doesn't match a known funnel band, so nothing silently disappears.
// Never called for a closed lead — those are excluded before this runs.
function overnightStatusLabelGs_(stage) {
  const canon = canonicalStage_(stage);
  if (canon) return canon.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  return String(stage || '').trim() || 'Unrecognized Stage';
}

// Port of the dashboard's own suggestedFollowUp (js/core-outcome-engine.js) — see
// inferOutcomeGs_/OUTCOME_RULES_GS_/FOLLOWUP_SUGGESTIONS_GS_ above for the
// keyword engine this reads combinedCommentsTextGs_ through. Scoped to
// THIS row's own comments only — see latestOutcomeGs_'s own comment for
// why sibling RM copies of the same customer are deliberately NOT pooled
// in. Real production finding: last_connect (a status-text field — "Not
// Reachable"/"Ringing"/"Call Connected"/"Call Declined") and
// last_connect_time both get set on every logged ATTEMPT, not
// specifically a successful connection — so neither field alone can tell
// a real connection from a failed one, and the old hasConnected-only
// fallback below silently treated "Ringing"/"Not Reachable"/"Call
// Declined" leads as no different from "Keep working, no issue" once ANY
// attempt was logged. The keyword engine reads what the comment actually
// SAYS instead, so each of those gets its own specific, actionable
// suggestion (retry timing, alternate channel, etc.) rather than a
// generic line.
// Priority, same tiers as suggestedFollowUp:
//   1. The latest logged comment on this row's own copy, from this
//      row's own assigned RM (structured action-log entry, or
//      last_comment if no structured entry exists) — its inferred
//      outcome mapped through FOLLOWUP_SUGGESTIONS_GS_, or a quoted "no
//      keyword match" note when the comment has real content but
//      nothing recognizable. Any FOLLOWUP_MODIFIERS_GS_ that also fire on
//      the same comment (budget concern, a preferred callback time,
//      preferred contact channel, decision-maker not on the call) get
//      appended after the primary suggestion — see
//      detectFollowupModifiersGs_ above for why this is a second,
//      independent pass rather than more OUTCOME_RULES_GS_ entries: the
//      primary outcome only ever returns its FIRST matching category, so
//      a genuinely useful second signal in the same comment (e.g. "cut
//      the call... price too high") would otherwise never surface just
//      because a higher-priority rule already claimed the match.
//   2. Once there's truly no owner-logged comment text at all (no entry,
//      or the owner's only logged entry was a blank check-in with no
//      text) — see noCommentFollowUpGs_ below, which reads call_attempts
//      against the last known snapshot instead of guessing from
//      hasConnected/SLA flags. Modifiers don't apply here — there's no
//      comment text to scan.
// now/baselineEntry feed tier 2 only — see noCommentFollowUpGs_.
// 2026-12-19 (user: "Use all the columns as discussed to improve email", phase B1): extra lines from the CRM visit / follow-up
// fields and the AI call verdicts (leads import v6/v7), appended to every follow-up (10:00, 13:00 and 17:00 emails and the
// dashboard). Each line says what to do. Nothing from the customer's own words is shown - only the AI's Yes/No verdict.
//   - a visit marked Arranged whose date has passed (not marked done) -> update the status or reschedule
//   - a visit Arranged for today or the next 3 days -> confirm a day before and 2 hours before (unless the advice already says so)
//   - the AI heard opportunity intent on a lead still before Opportunity -> move it to Opportunity once confirmed
//   - the AI heard visit intent and no visit is on record -> fix a visit date
//   - the CRM follow-up date has passed with no call on or after it -> call today and set a new date
//   - the customer enquired again (repeat enquiries) on a lead before Opportunity -> a warm sign, call first
// Returns the lines (array of sentences). KEEP IN SYNC with leadSignals (js/core-outcome-engine.js). Pure.
// 2026-12-21: the "Intent Level" the AI call summary gives (cold / warm / hot / on hold / not interested), '' when none.
function aiSummaryIntentLevelGs_(summary) {
  const m = /intent\s+level\s*\**\s*:\s*\**\s*([a-z][a-z ]{0,20})/i.exec(String(summary || ''));
  return m ? m[1].trim().toLowerCase() : '';
}
function aiIntentWarmOrUnknownGs_(summary) {
  const lvl = aiSummaryIntentLevelGs_(summary);
  return !lvl || /^(warm|hot)\b/.test(lvl);
}
function leadSignalLinesGs_(f, now, baseText) {
  const yes = function (v) { return /^(yes|true|1)$/i.test(String(v == null ? '' : v).trim()); };
  const today = historyDayKeyGs_(now || new Date());
  const stage = String(f.current_stage || '').trim().toLowerCase();
  // A closed or booked lead gets no extra lines.
  if (stage === 'closed' || stage === 'booked' || String(f.closing_reason || '').trim() || String(f.lead_closing_reason || '').trim()) return [];
  const preOpp = !stage || stage === 'suspect' || stage === 'not updated';
  const out = [];
  const visitStatus = String(f.last_visit_status || '').trim();
  const visitDay = historyDayKeyGs_(f.last_visit_date);
  if (/arranged/i.test(visitStatus) && visitDay && today) {
    if (visitDay < today) out.push(visitStatus + ' for ' + historyShortDateGs_(visitDay) + ' is not marked done - update the visit status or reschedule it.');
    else if (historyDaysBetweenGs_(today, visitDay) <= 4 && !/confirm the visit/i.test(String(baseText || ''))) {
      out.push(visitStatus + ' for ' + (visitDay === today ? 'today' : historyShortDateGs_(visitDay)) + ' - confirm it a day before and 2 hours before.');
    }
  }
  // 2026-12-21 (20 Dec alerts, user-approved): the yes/no flag says Yes on about a third of calls the same call's AI summary rates
  // cold / on hold / not interested - the line is shown only when the summary rates the customer warm or hot (or there is none).
  if (preOpp && yes(f.last_opp_intent) && aiIntentWarmOrUnknownGs_(f.last_call_summary)) out.push('The AI heard buying intent on the last recorded call - once budget, need and timeline are confirmed, move it to Opportunity.');
  if (yes(f.last_visit_intent) && !visitStatus) out.push('The AI heard visit intent on the last recorded call - fix a site-visit date.');
  const fuDay = historyDayKeyGs_(f.next_followup_at);
  if (fuDay && today && fuDay < today) {
    const lastCall = historyDayKeyGs_(f.last_connect_time);
    if (!lastCall || lastCall < fuDay) out.push('The CRM follow-up date (' + historyShortDateGs_(fuDay) + ') has passed with no call since - call today and set a new date.');
  }
  const rep = Number(f.repeat_enquiries) || 0;
  if (preOpp && rep > 0) out.push('Enquired again (' + rep + ' repeat enquir' + (rep === 1 ? 'y' : 'ies') + ') - a warm sign, call first.');
  return out;
}
function withLeadSignalsGs_(text, row, colIndex, now) {
  if (!text) return text;
  const f = {};
  ['current_stage', 'closing_reason', 'lead_closing_reason', 'last_visit_status', 'last_visit_date', 'last_opp_intent', 'last_visit_intent', 'next_followup_at', 'last_connect_time', 'repeat_enquiries', 'last_call_summary']
    .forEach(function (k) { f[k] = getVal_(row, colIndex, k); });
  const lines = leadSignalLinesGs_(f, now, text);
  return lines.length ? text + ' ' + lines.join(' ') : text;
}
function overnightFollowupHintGs_(row, colIndex, now, baselineEntry) {
  // 2026-11-20 (user request): read EVERY comment on the lead first, not just the newest one - see historyFollowUpGs_.
  // Only when the lead has no dated, worded comment at all does this fall through to the single-comment path below.
  // 2026-11-20 (2nd pass): a lead with dated comments but none with words (blank check-ins, bare stage changes) used to fall
  // through to the single-comment reader below, which quoted the stage name "Suspect" as the RM's latest note. Now the
  // single-comment reader runs ONLY for old-format data with no dates at all (legacySingleCommentFollowUpGs_); otherwise
  // the answer is the no-comment advice. test/check-followup-single-path.py fails the build if this order ever changes.
  FOLLOWUP_LAST_GENERIC_GS_ = '';
  // 2026-12-15 (user: "read all transcripts in all emails"): each call transcript is read as a dated entry by the caller, like a
  // comment (rmPilotRowWithTranscriptsGs_, RmDailyPilot.gs). The generic-advice alert still lists only the real comments (row).
  let withTx = row;
  const fromHistory = historyFollowUpGs_((withTx = rmPilotRowWithTranscriptsGs_(row, colIndex)), colIndex, now);
  if (fromHistory) return followupGenericNoteGs_(row, colIndex, withLeadSignalsGs_(fromHistory, row, colIndex, now));
  const legacy = legacySingleCommentFollowUpGs_(withTx, colIndex);
  if (legacy) { FOLLOWUP_LAST_GENERIC_GS_ = FOLLOWUP_LAST_GENERIC_GS_ || 'the comments carry no dates'; return followupGenericNoteGs_(row, colIndex, withLeadSignalsGs_(legacy, row, colIndex, now)); }
  FOLLOWUP_LAST_GENERIC_GS_ = 'no comment logged on the lead yet';
  return followupGenericNoteGs_(row, colIndex, withLeadSignalsGs_(noCommentFollowUpGs_(row, colIndex, now, baselineEntry), row, colIndex, now));
}
// 2026-12-12 (user request): one alert email to ops after EACH run (10:00, 13:00, 17:00), company-wide, listing every lead in that
// run whose AUTOMATIC suggestion was generic (FOLLOWUP_LAST_GENERIC_GS_), with the reason, the text sent and every comment on the
// lead. A run collects while withGenericSuggestionAlertGs_ is active; each lead + RM is listed once. Typed suggestions never are.
let FOLLOWUP_GENERIC_COLLECTOR_GS_ = null;
function followupGenericNoteGs_(row, colIndex, text) {
  const c = FOLLOWUP_GENERIC_COLLECTOR_GS_;
  if (FOLLOWUP_LAST_GENERIC_GS_ && c) {
    const id = String(getVal_(row, colIndex, 'lead_id') || '').trim();
    const rm = String(getVal_(row, colIndex, 'RM') || '').trim();
    const key = id + '|' + rm.toLowerCase();
    if (id && !c.seen[key]) {
      c.seen[key] = true;
      c.items.push({ lead_id: id, RM: rm, region: String(getVal_(row, colIndex, 'region') || '').trim(),
        stage: String(getVal_(row, colIndex, 'current_stage') || '').trim(), reason: FOLLOWUP_LAST_GENERIC_GS_, suggestion: text,
        comments: combinedCommentsTextGs_(row, colIndex) });
    }
  }
  return text;
}
// Runs fn (a whole email job), then sends the alert for what it collected - only when the job finished without throwing.
function withGenericSuggestionAlertGs_(label, fn) {
  FOLLOWUP_GENERIC_COLLECTOR_GS_ = { seen: {}, items: [] };
  let ok = false;
  try {
    const out = fn();
    ok = true;
    return out;
  } finally {
    const items = FOLLOWUP_GENERIC_COLLECTOR_GS_ ? FOLLOWUP_GENERIC_COLLECTOR_GS_.items : [];
    FOLLOWUP_GENERIC_COLLECTOR_GS_ = null;
    if (ok) {
      try {
        const mail = followupGenericAlertLinesGs_(label, items);
        if (mail) sendOpsAlertNowGs_(mail.subject, mail.lines);
      } catch (e) { Logger.log('Generic-suggestion alert (' + label + ') not sent: ' + e); }
    }
  }
}
// Pure: { subject, lines } for one run, or null when every automatic suggestion was specific. One flat list, by region then lead.
function followupGenericAlertLinesGs_(label, items) {
  if (!items || !items.length) return null;
  // 2026-12-15 (user: "if nothing can be done, then why in email"): a lead with no comment (and no readable transcript) cannot be
  // fixed by a keyword - it is counted on one line, not listed; with nothing else to review, no alert is sent.
  const NO_COMMENT = 'no comment logged on the lead yet';
  const nNoComment = items.filter(function (it) { return it.reason === NO_COMMENT; }).length;
  items = items.filter(function (it) { return it.reason !== NO_COMMENT; });
  if (!items.length) return null;
  const mask = function (t) { return String(t || '').replace(/(\+?91[\s-]?)?\b\d{5}[\s-]?\d{5}\b/g, '[phone]'); };
  const nKw = items.filter(function (it) { return /^NO KEYWORD MATCH/.test(it.reason); }).length;
  const nOther = items.length - nKw;
  const sorted = items.slice().sort(function (a, b) {
    const ra = a.region || '~', rb = b.region || '~';
    return ra < rb ? -1 : ra > rb ? 1 : (a.lead_id < b.lead_id ? -1 : a.lead_id > b.lead_id ? 1 : 0);
  });
  const lines = [items.length + ' lead(s) in today\'s ' + label + ' emails got a generic automatic suggestion (' + nKw + ' with NO KEYWORD MATCH). Every comment and call transcript was read.'];
  if (nNoComment) lines.push(nNoComment + ' more lead(s) had no comment or readable call transcript yet - not listed (no keyword can help; the RM emails already ask the RM to log the call).');
  lines.push('');
  sorted.forEach(function (it) {
    lines.push('  ' + it.lead_id + ' - ' + (it.RM || '(no RM)') + ' - ' + (it.region || '(no region)') + (it.stage ? ' - ' + it.stage : ''));
    lines.push('    why generic: ' + mask(it.reason));
    lines.push('    sent: ' + String(it.suggestion || '').trim());
    if (it.comments) lines.push('    all comments: ' + mask(it.comments).slice(0, 900));
    lines.push('');
  });
  lines.push('Type a targeted suggestion in Lead_Followups column F - it replaces the automatic one in the next follow-up. A phrase that keeps showing under NO KEYWORD MATCH is a candidate new keyword.');
  return { subject: label + ': ' + (nKw ? nKw + ' lead(s) with NO KEYWORD MATCH' + (nOther ? ', ' : '') : '') + (nOther ? nOther + ' other generic' : '') + ' - review needed', lines: lines };
}


// True when the lead's comment columns are in the dated "Name: text - YYYY-MM-DD HH:MM" format (Coefficient query v2).
// Then historyFollowUpGs_ has already read every comment, and finding nothing worded means there IS no comment.
function hasDatedCommentEntriesGs_(row, colIndex) {
  const dated = /\s-\s\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}\s*(\||$)/;
  return dated.test(String(getVal_(row, colIndex, 'internal_status_comments') || '')) ||
    dated.test(String(getVal_(row, colIndex, 'stage_comments') || ''));
}
// Only for undated, old-format data (e.g. after a rollback to query v1): there are no dates to order the comments by, so
// the newest-looking comment is all that can be read, and the text says so. Returns null for dated data.
function legacySingleCommentFollowUpGs_(row, colIndex) {
  if (hasDatedCommentEntriesGs_(row, colIndex)) return null;
  // 2026-12-12 (user request: "never read only the latest comment"): undated data has no order but the order listed, so EVERY
  // comment is read in that order and classified; the newest STOP after the last conversation wins, else the last conversation,
  // else the last not-reached note. Preference clauses come from every comment.
  const combined = combinedCommentsTextGs_(row, colIndex);
  let entries = (combined === '(no comments logged)' ? '' : combined).split('|').map(function (s) { return s.trim(); }).filter(Boolean)
    .map(function (s) { const m = s.match(/^([^:]{1,60}):\s*(.*)$/); return m ? { loggedBy: m[1].trim(), comment: m[2].trim() } : { loggedBy: '', comment: s }; })
    .filter(function (e) { return e.comment && !/^[\s\-_./]+$/.test(e.comment); });
  if (!entries.length) {
    const lastComment = String(getVal_(row, colIndex, 'last_comment') || '').trim();
    if (!lastComment) return null;
    entries = [{ loggedBy: '', comment: lastComment }];
  }
  let lastConv = -1, lastStop = -1;
  entries.forEach(function (e, i) {
    e.outcome = inferOutcomeGs_(e.comment);
    if (HISTORY_STOP_GS_[e.outcome]) lastStop = i;
    else if (!HISTORY_NOREACH_GS_[e.outcome] && e.outcome !== 'No Real Update') lastConv = i;
  });
  const pick = entries[lastStop > lastConv ? lastStop : (lastConv >= 0 ? lastConv : entries.length - 1)];
  const known = FOLLOWUP_SUGGESTIONS_GS_[pick.outcome];
  if (!known) FOLLOWUP_LAST_GENERIC_GS_ = /^Call transcript:/.test(String(pick.comment || '')) ? 'NO KEYWORD MATCH in a call transcript (text not shown - customer details)' :
    'NO KEYWORD MATCH in any comment (comments not dated): "' + String(pick.comment || '').slice(0, 160) + '"';
  const base = known || unmatchedFollowUpGs_(pick.comment, pick.loggedBy);
  const seen = {}, mods = [];
  for (let k = entries.length - 1; k >= 0; k--) {
    detectFollowupModifiersGs_(entries[k].comment, pick.outcome).forEach(function (c) { const key = c.slice(0, 25); if (!seen[key]) { seen[key] = true; mods.push(c); } });
  }
  return (mods.length ? base + ' ' + mods.join(' ') : base) +
    ' History: the comments are not dated, so all ' + entries.length + ' were read in the order listed.';
}

// ===== FULL-HISTORY FOLLOW-UP (2026-11-20, user request: "read all the comments and then decide on next action") =====
// The single-comment path (latestOutcomeGs_) judged a lead on ONE note - the newest, or, when the comments could not be
// dated, the last one in the list. This reads the lead's WHOLE comment history - internal_status_comments plus any note
// typed on a stage change in stage_comments - from everyone who logged on this copy (who said it is shown when it was not
// the lead's own RM), classifies every comment, and decides from the pattern (rules agreed with Snehil 2026-11-20):
//   1. a STOP signal with no real conversation after it        -> that STOP's advice, quoting what was said and when
//   2. latest is NO-REACH but there WAS a conversation before  -> recap that conversation + the unanswered streak since
//   3. never a real conversation                                -> the try count; 6+ tries over 3+ days -> switch slot,
//                                                                  WhatsApp, close as Not Contactable after 2 more days
//   4. latest is a CONVERSATION                                 -> its advice + requirement/milestone/earlier STOP context
//   + preference clauses (time / channel / budget / decision-maker) from ANY comment, newest first, and a "History:" line.
// Stage changes themselves ("Name: Suspect - date") are events, not comments: only a note typed WITH the stage change
// ("Name: Suspect / note - date") is read. Returns null when there is no dated comment with text - the caller then uses
// the old single-comment / last_comment / no-comment path. KEEP IN SYNC with js/core-outcome-engine.js historyFollowUp.
const HISTORY_NOREACH_GS_ = { 'Switched Off': true, 'Call Declined': true, 'Busy': true, 'RNR': true, 'Ringing / RNR': true,
  'Disconnected': true, 'Voice Unclear': true, 'WhatsApp Sent': true, 'WhatsApp Unavailable': true, 'Follow-up Missed': true };
const HISTORY_STOP_GS_ = { 'Do Not Disturb': true, 'Wrong Number': true, 'Junk / Duplicate Lead': true, 'Booked Elsewhere': true,
  'Not Interested': true, 'Resale / Rental (Out of Scope)': true, 'Government Housing Enquiry (Out of Scope)': true, 'Other City (Out of Scope)': true, 'Channel Partner / Broker Lead': true, 'Already With Another RM/CP': true };
// Higher = further down the funnel. Used to remind the RM of the best point the conversation ever reached.
const HISTORY_MILESTONE_RANK_GS_ = { 'Visit Completed': 6, 'Visit Arranged': 5, 'Loan In Process': 5, 'Interested': 4, 'Details Shared': 3,
  'Requirement Noted (No Status)': 3, 'Budget Concern': 2, 'Considering': 2 };
const HISTORY_MILESTONE_LABEL_GS_ = { 'Visit Completed': 'site visit done', 'Visit Arranged': 'visit arranged', 'Loan In Process': 'loan in process',
  'Interested': 'showed interest', 'Details Shared': 'details shared', 'Requirement Noted (No Status)': 'requirement noted',
  'Budget Concern': 'budget discussed', 'Considering': 'was considering' };
const HISTORY_MONTHS_GS_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const HISTORY_ENTRY_RE_GS_ = /^(.*?):\s*(.*?)\s*-\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*$/;

// "2026-11-19 12:40" -> "19 Nov". Pure string work - no Date, so no timezone can shift the day.
function historyShortDateGs_(ts) {
  const m = String(ts || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? (Number(m[3]) + ' ' + HISTORY_MONTHS_GS_[Number(m[2]) - 1]) : '';
}
// Every dated entry with text, oldest first. Status comments as they are; stage entries only when a note was typed with
// the stage change ("Stage / note"), and then only the note.
function historyEntriesGs_(internalComments, stageComments) {
  const out = [];
  const take = function (blob, isStage) {
    String(blob || '').split('|').forEach(function (part, i) {
      const m = part.trim().match(HISTORY_ENTRY_RE_GS_);
      if (!m) return;
      let comment = m[2].trim();
      if (isStage) {
        const slash = comment.indexOf(' / ');
        if (slash === -1) return; // a bare stage change - an event, not a comment
        comment = comment.slice(slash + 3).trim();
        if (/^closing lead as \d+ users? closed this lead$/i.test(comment)) return; // CRM auto-note, nobody said it
      }
      const call = isStage ? { status: '', key: '', text: comment } : splitCallStatusGs_(comment);
      const note = /^[\s\-_./]+$/.test(call.text) ? '' : call.text;
      if (!note && !call.key) return; // a blank check-in with no call status says nothing
      out.push({ loggedBy: m[1].trim(), comment: note, status: call.status, statusKey: call.key,
        statusKind: call.key ? CALL_STATUS_KIND_GS_[call.key] : '', ts: m[3].trim(), order: (isStage ? 100000 : 0) + i });
    });
  };
  take(internalComments, false);
  take(stageComments, true);
  out.sort(function (a, b) { return a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : a.order - b.order; });
  out.forEach(function (e, i) {
    e.outcome = historyEntryOutcomeGs_(e);
    // 2026-12-16 (17:00 alert: "Called her by Homesfy Dialer also, same reply"): "same reply/response" repeats the previous note's result.
    if (i > 0 && (e.outcome === 'Update' || e.outcome === 'No Real Update') && /\bsame\s+(reply|response|answer|thing|status)\b/i.test(String(e.comment || ''))) e.outcome = out[i - 1].outcome;
    // 2027-01-02 (17:00 alert, lead 2307006): a bare "follow up" says nothing new, so the talk logged just before it on the same day still decides
    // ("driving, asked to call back"). Not after a no-answer or a reason to stop. KEEP IN SYNC with the twin.
    const p = i > 0 ? out[i - 1] : null;
    if (p && e.outcome === 'Update' && e.ts.slice(0, 10) === p.ts.slice(0, 10) && /^\W*(follow(ed|ing)?[\s-]*ups?|f\/?up?)\W*$/i.test(String(e.comment || ''))
      && historyKindGs_(p) === 'conversation') e.outcome = p.outcome;
  });
  return out;
}
// The outcome used for advice: the note's own outcome, except that a not-reached call status overrides a note that
// does not itself say not-reached or stop ("[Busy] Talking to someone else" -> Busy).
// 2026-12-19 (user: "Build all but in phases", phase B2): the NEWEST call transcript can carry the AI call summary's verdict
// lines after a " [[AI: " marker (rmPilotRowWithTranscriptsGs_, RmDailyPilot.gs). The transcript's own words are read first;
// only when no keyword matches them does the AI verdict (English: "not interested", "wrong number", "site visit on Sunday")
// decide the outcome. The AI text is never shown. KEEP IN SYNC with the twin.
const HISTORY_AI_MARK_GS_ = ' [[AI: ';
// What rmPilotRowWithTranscriptsGs_ writes for a call where the client only said hello. No twin: the dashboard does not read transcripts.
const HISTORY_HELLO_ONLY_GS_ = 'Call transcript: only a greeting was heard';
// 2026-12-23 (17:00 alert, user-approved): the AI rated the customer "not interested" (its Intent Level, a verdict item of its own).
function historyAiSaysNoGs_(ai) { return /(^|;)\s*not\s+interested\s*[.,]?\s*(;|$)/i.test(String(ai || '')); }
// 2026-12-23 (17:00 alert, user-approved): the AI says the call ended at the greeting, before any conversation. Not when it heard interest.
function historyAiCallEndedEarlyGs_(ai) {
  const t = String(ai || '');
  if (/(^|;)\s*(warm|hot)\b/i.test(t)) return false;
  return /\b(failed|aborted)\s+opening\b/i.test(t) || /\bno\s+(substantive|meaningful)\s+(conversation|discussion|exchange)\b/i.test(t)
    || /\bcall\s+(was\s+)?(ended|dropped|disconnected|cut)\b[^.;]{0,60}\b(opening|introduction|greeting|single\s+exchange|seconds)\b/i.test(t);
}
function historyEntryOutcomeGs_(e) {
  let text = e.comment || '';
  let ai = '';
  const k = text.indexOf(HISTORY_AI_MARK_GS_);
  if (k >= 0) { ai = text.slice(k + HISTORY_AI_MARK_GS_.length).replace(/\]\]\s*$/, ''); text = text.slice(0, k); }
  let fromNote = text ? inferOutcomeGs_(text) : '';
  if (ai && (fromNote === 'Update' || fromNote === 'No Real Update')) {
    const fromAi = inferOutcomeGs_(ai);
    if (fromAi && fromAi !== 'Update' && fromAi !== 'No Real Update') fromNote = fromAi;
    else if (historyAiCallEndedEarlyGs_(ai)) fromNote = 'Disconnected'; // nobody talked: retry, not "confirm the next step"
  } else if (fromNote === 'Requirement Noted (No Status)' && historyAiSaysNoGs_(ai)) {
    // The RM's own question ("may I know your requirement?") read as a requirement while the customer said no (lead 2300344).
    const aiStop = inferOutcomeGs_(ai);
    if (HISTORY_STOP_GS_[aiStop]) fromNote = aiStop;
  }
  const fromStatus = e.statusKey ? (CALL_STATUS_OUTCOME_GS_[e.statusKey] || '') : '';
  if (!fromNote) return fromStatus || 'No Real Update';
  if (e.statusKind === 'noreach' && fromStatus && !HISTORY_STOP_GS_[fromNote] && !HISTORY_NOREACH_GS_[fromNote]) return fromStatus;
  // 2026-12-22 (22 Dec 17:00 alert, user-approved): the RM picked [Invalid No] - that status decides (Wrong Number) unless the
  // note itself gives a reason to stop. "[Invalid No] Call not connected" used to read as a missed call with no known stop reason.
  if (e.statusKey === 'invalid no' && fromStatus && !HISTORY_STOP_GS_[fromNote]) return fromStatus;
  return fromNote;
}
function historyKindGs_(e) {
  if (HISTORY_STOP_GS_[e.outcome]) return 'stop';
  // 2026-12-16 (17:00 alert): "[Call Connected] cx answer and hung up" - the note itself says they did not talk.
  if (e.statusKind === 'conversation' && HISTORY_NOREACH_GS_[e.outcome]) return 'noreach';
  if (e.statusKind) return e.statusKind;
  if (HISTORY_NOREACH_GS_[e.outcome]) return 'noreach';
  return 'conversation';
}
// Pure: entries (oldest first, from historyEntriesGs_) + the lead's own RM -> the follow-up text, or null for no entries.
// 2026-11-20 (user request): a WhatsApp message already sent during the current unanswered streak - don't advise sending
// another. True for a 'WhatsApp Sent' note, or a note that mentions WhatsApp together with a sending word ("Not answering --
// have texted on WhatsApp"), but not a note saying the customer is not on WhatsApp. KEEP IN SYNC with the twin.
function historyWhatsAppSentGs_(e) {
  if (!e.comment || e.outcome === 'WhatsApp Unavailable') return false;
  if (e.outcome === 'WhatsApp Sent') return true;
  const t = fixSpellingGs_(String(e.comment).toLowerCase());
  return /\b(whatsapp|whats app|wp|wa)\b/.test(t) &&
    /\b(text|texted|sent|send|msg|msgd|message|messaged|drop|dropped|ping|pinged|shared)\b/.test(t);
}
// dials / connectedCalls (optional, 2026-11-20): the lead's call_attempts and call_count columns - every CRM click-to-call
// and phone dial, logged with a status or not. Used only while the customer has never been reached: the logged statuses
// alone undercount the tries (lead 2278821: 4 logged, 11 dialled).
// talkSeconds / createdAt (optional, 2026-11-20): the duration and lead_created_at columns - talk time decides whether
// connected calls are worth flagging (a 1-second connect is a pickup-and-drop), and the creation date is where the dial
// count's day span starts (dials carry no dates in the sheet).
// 2026-11-20: a date-ish value (Date, "2026-11-15 10:35:00", ISO, or "11/15/2026 ...") -> "2026-11-15" in IST, or ''.
function historyDayKeyGs_(v) {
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
function historyDaysBetweenGs_(fromKey, toKey) {
  if (!fromKey || !toKey || fromKey > toKey) return 0;
  const utc = function (k) { return Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10))); };
  return Math.round((utc(toKey) - utc(fromKey)) / 864e5) + 1;
}
function historyTalkTimeGs_(seconds) {
  const s = Math.round(Number(seconds) || 0), m = Math.floor(s / 60), r = s % 60;
  return m ? m + ' min' + (r ? ' ' + r + ' s' : '') : r + ' s';
}
// 2026-11-23 (user request: "read all comments, not to show them on email, but to suggest a better follow-up"):
// requirement facts the customer gave, from EVERY comment - the newest mention of each fact wins. Pure.
const HISTORY_PRE_OPPORTUNITY_STAGES_GS_ = { 'not updated': true, 'suspect': true };
function historyFactsGs_(entries) {
  const f = { config: '', budget: '', area: '' };
  const unit = function (u) { return /^cr/.test(u) ? ' Cr' : ' L'; };
  (entries || []).forEach(function (e) {
    if (!e.comment) return;
    const t = fixSpellingGs_(String(e.comment).toLowerCase());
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
const HISTORY_STOP_PHRASE_GS_ = { 'Do Not Disturb': 'asked not to be called', 'Wrong Number': 'wrong number',
  'Junk / Duplicate Lead': 'not a genuine enquiry', 'Booked Elsewhere': 'already booked elsewhere',
  'Not Interested': 'not interested / not looking', 'Resale / Rental (Out of Scope)': 'wants resale or rental',
  'Other City (Out of Scope)': 'looking in another city',
  'Government Housing Enquiry (Out of Scope)': 'asked about a government / lottery flat (MHADA etc.)',
  'Channel Partner / Broker Lead': 'a broker / channel partner', 'Already With Another RM/CP': 'already with another RM or CP' };
// What a conversation outcome means, in plain words, for "Last spoke on ...".
const HISTORY_CONV_PHRASE_GS_ = { 'Interested': 'showed interest', 'Visit Arranged': 'visit arranged', 'Visit Completed': 'site visit done',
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
// 2026-11-25 (user request: "make it more readable to sales team ... add whatsapp"): the follow-up reads ACTION FIRST, with a
// clock deadline and the WhatsApp step, then one short reason - nothing said twice, no system words:
//   "Call again before 12 pm + send WhatsApp. Line was busy on the only call (24 Nov). Not spoken to yet. No WhatsApp sent yet."
// The emails show the first sentence (the action) in bold (followupCellHtmlGs_, EmailInfra.gs). Every comment is still READ
// and none is quoted back. now (optional Date): the time the advice is for - the deadlines ("before 12 pm") are counted
// from it, in IST; without it they read "today".
const HISTORY_NOREACH_PHRASE_GS_ = { 'Busy': 'line was busy', 'Ringing / RNR': 'no answer', 'RNR': 'no answer',
  'Switched Off': 'phone switched off / not reachable', 'Call Declined': 'customer cut the call', 'Disconnected': 'call dropped',
  'Voice Unclear': 'voice not clear', 'Follow-up Missed': 'follow-up call was missed', 'WhatsApp Sent': 'only a WhatsApp sent' };
// The CRM call status says what happened on the call more exactly than the note ("[Ringing] Not available on WhatsApp").
const HISTORY_STATUS_PHRASE_GS_ = { 'ringing': 'no answer', 'busy': 'line was busy', 'call declined': 'customer cut the call',
  'not reachable': 'not reachable', 'followup missed': 'follow-up call was missed' };
const HISTORY_STOP_ACTION_GS_ = { 'Do Not Disturb': 'Confirm it is a real do-not-call request, then mark it DND',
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
const HISTORY_CONV_ACTION_GS_ = { 'Interested': 'Share details on WhatsApp and fix a site-visit date in the same call', 'Visit Arranged': 'Confirm the visit a day before and again 2 hours before; send the location pin on WhatsApp',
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
// "after 6", "Monday evening"), or '' when it names none. Twin of js/core-outcome-engine.js historyCallbackWhen - KEEP IN SYNC.
function historyCallbackWhenGs_(text) {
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
function historyDnpActionGs_(text) {
  const when = historyCallbackWhenGs_(text);
  return when ? 'Call back ' + when + ', the time agreed with the client' : HISTORY_CONV_ACTION_GS_['DNP'];
}
// The current hour in IST as a decimal (10.5 = 10:30), or -1 without a usable clock.
function historyIstHourGs_(now) {
  if (!now || typeof now.getTime !== 'function' || isNaN(now.getTime())) return -1;
  const d = new Date(now.getTime() + 330 * 60000);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
}
function historyClockLabelGs_(h) { return (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? ' am' : ' pm'); }
// Within ~2 hours: "before 12 pm" at 10:xx; after 6 pm it is tomorrow morning.
function historySoonGs_(now) {
  const h = historyIstHourGs_(now);
  if (h < 0) return 'today';
  if (h >= 18) return 'tomorrow before 11 am';
  if (h < 8) return 'before 11 am';
  return 'before ' + historyClockLabelGs_(Math.floor(h) + 2);
}
// A different part of the day from now.
function historyOtherSlotGs_(now) {
  const h = historyIstHourGs_(now);
  if (h < 0) return 'at a different time of day';
  return h < 14 ? 'this evening, after 5 pm' : 'tomorrow morning, before 11 am';
}
// The call-again step for the newest not-reached outcome.
function historyRetryActionGs_(outcome, now) {
  if (outcome === 'WhatsApp Sent' || outcome === 'Follow-up Missed') return 'Call ' + historySoonGs_(now);
  if (outcome === 'Busy' || outcome === 'Disconnected' || outcome === 'Voice Unclear') return 'Call again ' + historySoonGs_(now);
  return 'Call again ' + historyOtherSlotGs_(now);
}
function historyCapGs_(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
// How many comments the last historyDecideGs_ call read (test/check-twin-behaviour.py checks it read them all).
let HISTORY_LAST_READ_COUNT_GS_ = 0;
// 2026-12-12 (user request): why the LAST overnightFollowupHintGs_ answer was generic ('' = it was specific to the lead).
// Read by the 13:00 follow-up right after each call, for the ops email listing leads that got only generic advice.
let FOLLOWUP_LAST_GENERIC_GS_ = '';
// Pure: entries (oldest first, from historyEntriesGs_) + the lead's own RM -> the follow-up text, or null for no entries.
// dials / connectedCalls / talkSeconds / createdAt / stage / now (all optional): the call_attempts, call_count, duration,
// lead_created_at and current_stage columns, and the time the advice is for.
function historyDecideGs_(entries, ownerName, dials, connectedCalls, talkSeconds, createdAt, stage, now) {
  if (!entries || !entries.length) return null;
  HISTORY_LAST_READ_COUNT_GS_ = entries.length;
  const owner = String(ownerName || '').trim().toLowerCase();
  const by = function (e) {
    const who = String(e.loggedBy || '').trim();
    return (who && who.toLowerCase() !== owner) ? ' by ' + who : '';
  };
  const day = function (e) { return historyShortDateGs_(e.ts); };
  const whenWho = function (e) { return day(e) + by(e); };
  // Reached = a real conversation, or a STOP the customer said on a call (not a wrong/invalid number, not a no-reach status).
  const reached = function (e, kind) {
    return kind === 'conversation' || (kind === 'stop' && e.statusKind !== 'noreach' && e.statusKey !== 'invalid no' && e.outcome !== 'Wrong Number');
  };
  let lastConv = -1, lastStop = -1, bestMilestone = -1, lastReached = -1;
  entries.forEach(function (e, i) {
    const kind = historyKindGs_(e);
    if (kind === 'conversation') lastConv = i;
    if (kind === 'stop') lastStop = i;
    if (reached(e, kind)) lastReached = i;
    const rank = HISTORY_MILESTONE_RANK_GS_[e.outcome] || 0;
    if (rank && (bestMilestone === -1 || rank >= (HISTORY_MILESTONE_RANK_GS_[entries[bestMilestone].outcome] || 0))) bestMilestone = i;
  });
  const facts = historyFactsGs_(entries);
  const stageText = String(stage || '').trim();
  const preOpportunity = HISTORY_PRE_OPPORTUNITY_STAGES_GS_[stageText.toLowerCase()] === true;
  const last = entries[entries.length - 1];
  const lastKind = historyKindGs_(last);
  let action = '';
  const why = [];

  // The unanswered streak after the last real conversation (or since the start, if never reached).
  const tries = entries.slice(lastConv + 1).filter(function (e) { return historyKindGs_(e) === 'noreach'; });
  const days = {};
  tries.forEach(function (e) { days[e.ts.slice(0, 10)] = true; });
  const n = tries.length, d = Object.keys(days).length;
  const dialTotal = lastConv < 0 ? (Number(dials) || 0) : 0; // lifetime dials only mean something while never reached
  const useDials = dialTotal > n;
  const tryCount = useDials ? dialTotal : n;
  // With dials, the day span runs from the lead's creation (dials have no dates in the sheet; logged days undercount).
  const createdKey = useDials ? historyDayKeyGs_(createdAt) : '';
  const spanDays = createdKey ? historyDaysBetweenGs_(createdKey, last.ts.slice(0, 10)) : 0;
  const dayCount = Math.max(d, spanDays);
  const lastNo = HISTORY_STATUS_PHRASE_GS_[last.statusKey] || HISTORY_NOREACH_PHRASE_GS_[last.outcome] || 'no answer';
  // Connected calls with no conversation logged: flagged only with at least 10 s of talk time in total (or when the talk
  // time is unknown) - a 1-second connect is a pickup-and-drop or an IVR, not a conversation.
  const talk = Number(talkSeconds) || 0;
  const connectedFlag = lastConv < 0 && lastReached < 0 && (Number(connectedCalls) || 0) > 0 && !(talk > 0 && talk < 10);
  const connectedNote = connectedFlag ? 'Call logs show ' + connectedCalls + ' connected call' + (Number(connectedCalls) === 1 ? '' : 's') +
    (talk ? ' (' + historyTalkTimeGs_(talk) + ' talk time)' : '') + ' - ask who spoke to the customer and log it; do not close it as Not Contactable yet.' : '';
  const declined = tries.filter(function (e) { return e.statusKey === 'call declined' || e.outcome === 'Call Declined'; }).length;
  const declinedNote = declined && tryCount > 1 ? 'Customer cut the call ' + (declined === 1 ? 'once' : declined === 2 ? 'twice' : declined + ' times') + '.' : '';
  // WhatsApp: sent during the current unanswered streak -> do not send another; not on WhatsApp -> SMS; else add the step.
  const waSent = tries.filter(function (e) { return historyWhatsAppSentGs_(e); });
  const waLast = waSent.length ? waSent[waSent.length - 1] : null;
  const waUnavailable = entries.some(function (e) { return e.outcome === 'WhatsApp Unavailable'; });
  const waOpen = !waLast && !waUnavailable;
  const waDone = waLast ? 'WhatsApp sent ' + day(waLast) + ', no reply.' : (waUnavailable ? 'Not on WhatsApp - use SMS.' : '');
  // "3 calls since 23 Nov, none answered; last: no answer (25 Nov)." / "Line was busy on the only call (24 Nov)."
  // 2026-12-30 (17:00 email, lead 2303606): a call where the client said hello WAS answered, so "none answered" is wrong for it.
  const isHello = function (e) { return String(e.comment || '').indexOf(HISTORY_HELLO_ONLY_GS_) === 0; };
  const hellos = tries.filter(isHello).length;
  const helloText = (hellos === 1 ? 'one' : hellos) + ' answered but only a hello was heard' + (isHello(last) ? '' : '; last: ' + lastNo);
  const streak = function (afterTalk) {
    if (!tryCount) return '';
    if (tryCount === 1 && last.outcome === 'WhatsApp Sent') return '';
    if (hellos && (afterTalk ? n : tryCount) === 1) return 'Only a hello was heard on the ' + (afterTalk ? 'call since' : 'only call') + ' (' + day(last) + ').';
    if (hellos && afterTalk) return n + ' calls since, ' + helloText + ' (' + day(last) + ').';
    if (afterTalk) {
      return n === 1 ? 'Not answered since: ' + lastNo + ' (' + day(last) + ').'
        : n + ' calls unanswered since; last: ' + lastNo + ' (' + day(last) + ').';
    }
    if (tryCount === 1) return historyCapGs_(lastNo) + ' on the only call (' + day(last) + ').';
    const oneDay = !spanDays && d <= 1;
    const since = spanDays ? ' since ' + historyShortDateGs_(createdKey) : (oneDay ? ' on ' + day(last) : ' since ' + day(tries[0]));
    return tryCount + ' calls' + since + ', ' + (hellos ? helloText : 'none answered; last: ' + lastNo) + (oneDay ? '' : ' (' + day(last) + ')') + '.';
  };
  const milestone = function (than) {
    if (bestMilestone < 0 || bestMilestone === than) return '';
    if ((HISTORY_MILESTONE_RANK_GS_[entries[bestMilestone].outcome] || 0) < 4) return ''; // only interest, a visit or a loan is worth recalling
    if (than >= 0 && (HISTORY_MILESTONE_RANK_GS_[entries[bestMilestone].outcome] || 0) <= (HISTORY_MILESTONE_RANK_GS_[entries[than].outcome] || 0)) return '';
    return 'Earlier: ' + HISTORY_MILESTONE_LABEL_GS_[entries[bestMilestone].outcome] + ' (' + whenWho(entries[bestMilestone]) + ') - continue from there.';
  };
  const spokeVia = function () { return 'Last spoke '; };

  if (lastConv > lastStop && entries[lastConv].outcome === 'Refused On Short Call') {
    // Rule 1a (2026-12-28, Snehil) - the newest talk was a short call where the client said no: one more call. If they had already said
    // no before it (a reason to stop, or another short refusal, with no other talk in between), do not ask again: confirm and close.
    const shortE = entries[lastConv];
    let prevConv = -1;
    for (let i = 0; i < lastConv; i++) if (historyKindGs_(entries[i]) === 'conversation') prevConv = i;
    const prevStop = lastStop > prevConv ? entries[lastStop] : null;
    const prevShort = !prevStop && prevConv >= 0 && entries[prevConv].outcome === 'Refused On Short Call' ? entries[prevConv] : null;
    action = prevStop ? (HISTORY_STOP_ACTION_GS_[prevStop.outcome] || 'Confirm the reason, then close it')
      : prevShort ? HISTORY_STOP_ACTION_GS_['Not Interested'] : HISTORY_CONV_ACTION_GS_['Refused On Short Call'];
    why.push('Short call ' + whenWho(shortE) + ': the client said no.');
    if (prevStop) why.push('Before that, ' + whenWho(prevStop) + ': ' + (HISTORY_STOP_PHRASE_GS_[prevStop.outcome] || 'a reason to stop') + '.');
    if (prevShort) why.push('Also said no on a short call ' + whenWho(prevShort) + '.');
    if (lastKind === 'noreach' && n > 0) why.push(streak(true));
  } else if (lastStop > lastConv) {
    // Rule 1 - the newest meaningful thing the customer said was a STOP.
    const stopE = entries[lastStop];
    action = HISTORY_STOP_ACTION_GS_[stopE.outcome] || 'Confirm the reason, then close it';
    if (!HISTORY_STOP_ACTION_GS_[stopE.outcome]) FOLLOWUP_LAST_GENERIC_GS_ = 'the reason to stop is not one the engine knows';
    why.push('Logged ' + whenWho(stopE) + ': ' + (HISTORY_STOP_PHRASE_GS_[stopE.outcome] || 'a reason to stop') + '.');
    const earlier = [];
    entries.slice(0, lastStop).forEach(function (e) {
      const p = historyKindGs_(e) === 'stop' && HISTORY_STOP_PHRASE_GS_[e.outcome];
      if (p && p !== HISTORY_STOP_PHRASE_GS_[stopE.outcome] && earlier.indexOf(p) === -1) earlier.push(p);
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
      const convPhrase = HISTORY_CONV_PHRASE_GS_[convE.outcome];
      const about = [convPhrase, facts.text ? 'wants ' + facts.text : ''].filter(Boolean).join('; ');
      action = historyRetryActionGs_(last.outcome, now) + (waOpen ? ' + WhatsApp a reminder' : '');
      why.push(spokeVia(convE) + whenWho(convE) + (about ? ' (' + about + ')' : '') + '.');
      why.push(streak(true));
      if (waDone) why.push(waDone);
      why.push(milestone(lastConv));
      why.push(declinedNote);
    } else if (tryCount >= 6 && dayCount >= 3 && !connectedFlag) { // not while connected calls are unexplained
      // Rule 3 - never reached, and it has been going on.
      action = 'Try a new time slot, ' + historyOtherSlotGs_(now) + (waOpen ? ' + send WhatsApp' : '') +
        '; if still no answer in 2 more days, close it as Not Contactable';
      why.push(streak(false));
      why.push('Never spoken to.');
      if (waDone) why.push(waDone);
      why.push(declinedNote);
    } else {
      // Never reached, early on.
      if (declined && waOpen) action = 'Send WhatsApp first, then call ' + historyOtherSlotGs_(now);
      else if (declined) action = 'Call ' + historyOtherSlotGs_(now);
      else action = historyRetryActionGs_(last.outcome, now) + (waOpen ? ' + send WhatsApp' : '');
      why.push(streak(false));
      why.push('Not spoken to yet.');
      why.push(waDone || (waOpen ? 'No WhatsApp sent yet.' : ''));
      why.push(declinedNote);
      why.push(connectedNote);
    }
  } else {
    // Rule 4 - the newest meaningful comment is a real conversation.
    const conv = entries[lastConv];
    const convPhrase = HISTORY_CONV_PHRASE_GS_[conv.outcome];
    action = conv.outcome === 'DNP' ? historyDnpActionGs_(conv.comment) : (HISTORY_CONV_ACTION_GS_[conv.outcome] || 'Call, confirm the next step and log it');
    if (conv.outcome === 'Update') FOLLOWUP_LAST_GENERIC_GS_ = /^Call transcript:/.test(String(conv.comment || '')) ? 'NO KEYWORD MATCH in the latest call transcript (text not shown - customer details)' :
      'NO KEYWORD MATCH in the latest conversation note: "' + String(conv.comment || '').slice(0, 160) + '"';
    else if (!HISTORY_CONV_ACTION_GS_[conv.outcome]) FOLLOWUP_LAST_GENERIC_GS_ = 'the latest conversation note does not say what was agreed';
    else if (conv.outcome === 'Requirement Noted (No Status)') FOLLOWUP_LAST_GENERIC_GS_ = 'the latest conversation note gives no status';
    why.push(spokeVia(conv) + whenWho(conv) + (convPhrase ? ' (' + convPhrase + ')' : '') + '.' +
      (HISTORY_CONV_ACTION_GS_[conv.outcome] ? '' : ' The note does not say what was agreed.'));
    if (facts.text) why.push('Wants ' + facts.text + '.');
    why.push(milestone(lastConv));
    if (lastStop >= 0) {
      why.push('Earlier logged ' + whenWho(entries[lastStop]) + ': ' + (HISTORY_STOP_PHRASE_GS_[entries[lastStop].outcome] || 'a reason to stop') +
        ', but the talk continued after that.');
    }
  }
  // 2026-12-12 (lead 2292257: 10 dials, 1 logged): calls dialled but never logged in the CRM - the comments cannot tell what
  // happened on them. Not repeated when the try count above already used the dial total.
  const loggedCalls = entries.filter(function (e) { return e.statusKey; }).length;
  if (!useDials && (Number(dials) || 0) - loggedCalls >= 2) {
    why.push(Number(dials) + ' calls dialled but only ' + loggedCalls + ' logged in the CRM - log the outcome of every call.');
  }
  const parts = [historyCapGs_(action) + '.'].concat(why.filter(Boolean));
  // Preference clauses from ANY comment, newest first, each kind once (the same modifiers the single-comment path used).
  const seen = {};
  // A budget already on record makes the generic "confirm their actual range" clause redundant: passing 'Budget Concern' as
  // the primary outcome suppresses it (that modifier's own skipIf).
  const primaryOutcome = facts.budget ? 'Budget Concern' :
    (lastStop > lastConv ? entries[lastStop].outcome : (lastConv >= 0 && lastKind !== 'noreach' ? entries[lastConv].outcome : last.outcome));
  for (let i = entries.length - 1; i >= 0; i--) {
    detectFollowupModifiersGs_(entries[i].comment, primaryOutcome).forEach(function (clause) {
      const key = clause.slice(0, 25);
      if (!seen[key]) { seen[key] = true; parts.push(clause); }
    });
  }
  return parts.join(' ');
}
function historyFollowUpGs_(row, colIndex, now) {
  const entries = historyEntriesGs_(getVal_(row, colIndex, 'internal_status_comments'), getVal_(row, colIndex, 'stage_comments'));
  return historyDecideGs_(entries, getVal_(row, colIndex, 'RM'),
    Number(getVal_(row, colIndex, 'call_attempts')) || 0, Number(getVal_(row, colIndex, 'call_count')) || 0,
    Number(getVal_(row, colIndex, 'duration')) || 0, getVal_(row, colIndex, 'lead_created_at'),
    getVal_(row, colIndex, 'current_stage'), now);
}

// Fallback for when the lead's own assigned RM hasn't logged any usable
// comment at all — real production case: a lead's only owner-logged
// entry was a blank timestamp check-in ("RM: - 2026-08-25 19:08"), and
// the old wording ("no keyword match found") read as if a real comment
// just didn't match a keyword, when really nothing was said. Says so
// plainly instead, then reads call_attempts against the last known
// Movement_Log snapshot (lastSnapshotBeforeGs_, MovementTracker.gs) to
// tell "genuinely stalled, nobody's dialing" from "actively being
// worked, just not narrated yet" — the two need different advice. Only
// draws that comparison once the baseline snapshot is itself at least 4
// hours old; a snapshot from 20 minutes ago reading "unchanged" doesn't
// mean much on its own, the RM may simply not have re-attempted that
// recently yet.
// 2026-12-13 (owner; leads 2294797: 1 connected call, 2294744: 1 dial - both read "No new calls in over 4 hours. No comment
// added yet." as if nobody had called): the dialled / connected calls with nothing logged are named in EVERY branch, not only
// before the 4-hour baseline. A connected call counts only with at least 10 s of talk in total (or unknown talk time) - a
// 1-second connect is a pickup-and-drop or an IVR. KEEP IN SYNC with noCommentFollowUp (js/core-outcome-engine.js).
function noCommentCallsGs_(dialled, connected, talkSeconds) {
  const conn = (connected > 0 && (talkSeconds == null || talkSeconds === '' || Number(talkSeconds) >= 10)) ? connected : 0;
  const note = !dialled ? '' : conn
    ? dialled + ' call' + (dialled === 1 ? '' : 's') + ' dialled' + (conn === dialled ? (dialled === 1 ? ' and connected' : ', all connected') : ', ' + conn + ' connected') + ', but nothing logged in the CRM'
    : dialled + ' call' + (dialled === 1 ? '' : 's') + ' dialled but nothing logged in the CRM';
  return { connected: conn, note: note };
}
function noCommentFollowUpGs_(row, colIndex, now, baselineEntry) {
  const dialled = Number(getVal_(row, colIndex, 'call_attempts')) || 0;
  const calls = noCommentCallsGs_(dialled, Number(getVal_(row, colIndex, 'call_count')) || 0, getVal_(row, colIndex, 'duration'));
  const logFirst = calls.connected ? 'Log what the customer said, then call back. ' : '';
  if (!baselineEntry || (now.getTime() - baselineEntry.atMs) < 4 * 3600000) {
    // 2026-12-12: say whether anyone has dialled at all (lead 2294147: no call; 2294105: dialled, nothing logged).
    return (logFirst || 'Call now and log what happened. ') + (dialled
      ? calls.note + ' yet.'
      : 'No call made yet. No comment added yet.'); // 2026-11-25: action first (see historyDecideGs_)
  }
  if (dialled <= baselineEntry.call_attempts) {
    return dialled
      ? (logFirst || 'Call again and log what happened. ') + calls.note + '. No new calls in over 4 hours.'
      : 'Call now. No new calls in over 4 hours. No comment added yet.';
  }
  const newAttempts = dialled - baselineEntry.call_attempts;
  return (logFirst ? 'Log what the customer said, keep calling + send WhatsApp. ' : 'Keep calling + send WhatsApp. ') +
    newAttempts + ' more call attempt' + (newAttempts === 1 ? '' : 's') + ' since the last check. ' + calls.note + '.';
}

// Single-copy, owner-filtered port of js/core-outcome-engine.js's latestFamilyOutcome —
// see that function's own comment for the real production case this
// filtering fixes. Sibling RM copies of the same customer are NOT pooled
// in, and neither is any comment entry logged by someone other than
// THIS row's own assigned RM ("the lead owner") — a note left by a
// different person who'd also touched this row's comment history isn't
// the current owner's own read on the customer, so it shouldn't drive
// what the owner is told to do next.
// Splits combinedCommentsTextGs_'s "Name: Comment - timestamp | ..."
// blob into entries, keeps the ones logged by this row's own RM PLUS any
// entry with no parseable "Name:"/timestamp prefix at all (unattributed —
// there's no name on it to prove it belongs to someone ELSE, so it isn't
// discarded just for lacking structure; a comment logged by anyone else
// under a matched, DIFFERENT name is still excluded) — (all entries, if RM
// is blank — no owner to filter by), and returns whichever remaining entry
// has the most recent real timestamp AND actual text (falling back to
// considering blank owner-logged entries
// only once NOT ONE has any text; falling back to the last entry parsed
// if none carry a timestamp) as {outcome, comment, loggedBy, ts}. Falls
// back to this row's own last_comment field only once there's not a
// single owner-attributed structured entry. Returns null when this row
// has neither — the caller's cue to fall back to the flags-based hint.
// 2026-12-12 (user request: never read only the latest comment): EVERY comment on this row by its own RM (or unattributed), oldest
// first, as {loggedBy, comment, ts} - with text, or the row's last_comment when there is no structured entry. Not classified (the
// caller classifies only what it needs). Same parsing and owner filter as latestOutcomeGs_ below.
function ownerCommentEntriesGs_(row, colIndex) {
  const ownerName = String(getVal_(row, colIndex, 'RM') || '').trim().toLowerCase();
  const combined = combinedCommentsTextGs_(row, colIndex);
  const text = combined === '(no comments logged)' ? '' : combined;
  const out = [];
  if (text) {
    text.split('|').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (entry, i) {
      const m = entry.match(/^(.*?):\s*(.*?)\s*-\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*$/);
      const e = m ? { loggedBy: m[1].trim(), comment: m[2].trim(), ts: m[3].trim(), order: i } : { loggedBy: '', comment: entry, ts: null, order: i };
      const logger = String(e.loggedBy || '').trim().toLowerCase();
      if (e.comment && (!ownerName || !logger || logger === ownerName)) out.push(e);
    });
  }
  if (!out.length) {
    const lastComment = String(getVal_(row, colIndex, 'last_comment') || '').trim();
    if (lastComment) out.push({ loggedBy: '', comment: lastComment, ts: null, order: 0 });
  }
  out.sort(function (a, b) { return (a.ts || '') < (b.ts || '') ? -1 : (a.ts || '') > (b.ts || '') ? 1 : a.order - b.order; });
  return out;
}
function latestOutcomeGs_(row, colIndex) {
  const ownerName = String(getVal_(row, colIndex, 'RM') || '').trim().toLowerCase();
  const combined = combinedCommentsTextGs_(row, colIndex);
  const text = combined === '(no comments logged)' ? '' : combined;
  const allEntries = [];
  if (text) {
    text.split('|').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (entry) {
      const m = entry.match(/^(.*?):\s*(.*?)\s*-\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s*$/);
      let loggedBy = '', comment = entry, ts = null;
      if (m) { loggedBy = m[1].trim(); comment = m[2].trim(); ts = m[3].trim(); }
      allEntries.push({ loggedBy: loggedBy, comment: comment, ts: ts }); // outcome: only for the entry returned (P-5, below)
    });
  }
  const entries = ownerName ? allEntries.filter(function (e) {
    const logger = String(e.loggedBy || '').trim().toLowerCase();
    return !logger || logger === ownerName;
  }) : allEntries;
  if (entries.length) {
    // Prefer the most recent entry that actually SAYS something — a
    // blank entry (a timestamp logged with no comment) is skipped when
    // picking "most recent". Real production case: "Mamtaben Sosa: Not
    // enquired - 2026-08-25 16:44" (a clean, classifiable signal) was
    // getting silently shadowed by a later blank "Mamtaben Sosa: -
    // 2026-08-26 09:03" check-in, purely because it had a newer
    // timestamp — nothing ever looked at whether the entry said
    // anything. Only once NOT ONE owner-logged entry has any text does
    // this fall back to considering blank entries too — "no keyword
    // match, here's the (blank) latest note" is still more honest than
    // silently reverting to an earlier fallback tier (e.g. "no contact
    // made yet") once the owner really did log multiple attempts, just
    // without notes. Mirrors js/core-outcome-engine.js's latestFamilyOutcome — keep in
    // sync.
    const withText = entries.filter(function (e) { return e.comment; });
    const candidates = withText.length ? withText : entries;
    let latest = candidates[candidates.length - 1];
    let newestMs = -Infinity;
    candidates.forEach(function (e) {
      if (!e.ts) return;
      const d = new Date(e.ts.replace(' ', 'T') + ':00+05:30');
      if (!isNaN(d.getTime()) && d.getTime() > newestMs) { newestMs = d.getTime(); latest = e; }
    });
    // P-5 (2026-11-05): only the returned entry's outcome is ever read, so only it is classified. This used to classify every
    // comment in the lead's whole history, on ~8,000 open leads per snapshot run (the Comment_History log / unmatched scan spikes).
    latest.outcome = inferOutcomeGs_(latest.comment);
    return latest;
  }
  const lastComment = String(getVal_(row, colIndex, 'last_comment') || '').trim();
  if (lastComment) return { outcome: inferOutcomeGs_(lastComment), comment: lastComment, loggedBy: '', ts: null };
  return null;
}
