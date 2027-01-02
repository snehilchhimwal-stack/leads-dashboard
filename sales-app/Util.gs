/** Util.gs - small helpers every other file uses: names, times, safe cells, errors meant for the user. */

// One person's key. Twin of normPersonName_ (RmHierarchy.gs), which writes rm_key in App_Queue - keep the two the same.
function saKey_(name) { return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[\s.]+$/, ''); }

// The name to use for a person who has two spellings (SA_SAME_PERSON_), else the name itself; and that person's key.
function saOneName_(name) {
  const key = saKey_(name), other = Object.keys(SA_SAME_PERSON_).filter(function (n) { return saKey_(n) === key; })[0];
  return other ? SA_SAME_PERSON_[other] : name;
}
function saPersonKey_(name) { return saKey_(saOneName_(name)); }

// "YYYY-MM-DD HH:mm" (IST) from a Date, or from the text already in a cell.
// IST is always 5:30 ahead (no summer time), so this is plain arithmetic: asking Google (Utilities.formatDate) for every lead took most of a load.
function saStamp_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : new Date(v.getTime() + 198e5).toISOString().slice(0, 16).replace('T', ' ');
  return String(v === null || v === undefined ? '' : v).trim().replace('T', ' ').slice(0, 16);
}
// The moment of a "YYYY-MM-DD HH:mm" IST text, or null.
function saTime_(text) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})$/.exec(String(text || '').trim());
  const d = m ? new Date(m[1] + 'T' + m[2] + ':00+05:30') : null;
  return d && !isNaN(d.getTime()) ? d : null;
}
function saBool_(v) { return v === true || String(v).trim().toLowerCase() === 'true'; }
// A leading apostrophe makes Sheets store the text as typed, never as a formula; saUncell_ drops it if it is still there on reading.
function saCell_(v) { return typeof v === 'string' && /^[=+\-@']/.test(v) ? "'" + v : v; }
function saUncell_(v) { return String(v === null || v === undefined ? '' : v).replace(/^'(?=[=+\-@'])/, ''); }

// An error whose text is written for the person using the app. Anything else is logged and shown as a general message.
function saFail_(message) { const e = new Error(message); e.forUser = true; return e; }
function saRespond_(fn) {
  try {
    return { ok: true, data: fn() };
  } catch (e) {
    if (e && e.forUser) return { ok: false, error: e.message };
    console.error(e && e.stack ? e.stack : String(e));
    return { ok: false, error: 'Something went wrong on our side. Try again in a minute.' };
  }
}

// For everything a button saves: "look at the log, then write" runs for one person at a time, so two people pressing at the same second can't both
// write. What a load writes by itself (reminder_seen, a mark that ended) does not wait: written twice, it means the same.
function saSave_(fn) {
  return saRespond_(function () {
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(SA_SAVE_WAIT_SECONDS_ * 1000)) throw saFail_('The app is busy. Nothing was saved. Try again.');
    try { return fn(); } finally { SpreadsheetApp.flush(); lock.releaseLock(); } // flush: the next one must see this row
  });
}

// Writes how long each part of a request took to the project's Executions page, e.g. "load: open 310, people 420, ...". Times only, no names or leads.
function saStopwatch_(what) {
  const parts = [];
  let last = Date.now();
  return function (part, end) {
    parts.push(part + ' ' + (Date.now() - last));
    last = Date.now();
    if (end) console.log(what + ': ' + parts.join(', ') + ' ms');
  };
}

// A tab as objects keyed by its header row; [] when the tab is missing or empty.
function saReadTab_(ss, name) {
  const sheet = ss.getSheetByName(name);
  const values = sheet ? sheet.getDataRange().getValues() : []; // one question to Google, not three: each one takes time
  if (values.length < 2) return [];
  const headers = values[0].map(function (h) { return String(h).trim(); });
  return values.slice(1).map(function (row) {
    const o = {};
    headers.forEach(function (h, i) { if (h) o[h] = row[i]; });
    return o;
  });
}
