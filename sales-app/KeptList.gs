/**
 * KeptList.gs - keeps the lead list ready between loads, because reading the whole App_Queue tab is the slowest part of a load.
 *
 * The copy is in this project's own script cache (Google's CacheService): nobody can open it, and Google removes it after SA_KEEP_LIST_SECONDS_ at
 * the latest. It belongs to one build of the list; the app reads the newest build from the tab on every load (saNewestBuild_), so a new list is
 * used at once. Every RM's leads are a piece of their own, so that a load takes only the pieces it needs; together they are the leads of EVERY RM,
 * so the copy never leaves the server unfiltered, exactly like the tab itself.
 *
 * Never kept: who people are and whom they may see (Access.gs), and what is saved in the app (App_Log). Those are read on every load.
 * Whatever goes wrong here - no copy, half a copy, the cache is down - the list is simply read from the tab.
 */
const SA_KEEP_PART_CHARS_ = 90000; // Google takes at most 100 KB per piece
const SA_KEEP_PARTS_MAX_ = 400; // a list with more pieces is not kept: Google holds at most 1000, and two builds overlap
const SA_KEEP_LIST_SECONDS_ = 2700; // a new list comes every 30 minutes; older copies must be gone, or they push out the new one
const SA_KEEP_BATCH_ = 50; // pieces per question to Google

// Changes when a new version of the app reads the rows differently: a copy made by the old version is then not used.
function saListShape_() { return 'per RM, whole' + String(saLeadOfRow_) + JSON.stringify(SA_SAME_PERSON_); }

// The build of the last whole list that was kept, '' = none. It is used while a newer one is still being written.
const SA_KEEP_LAST_ = 'list|last';
function saLastKept_() {
  try { return CacheService.getScriptCache().getAll([SA_KEEP_LAST_])[SA_KEEP_LAST_] || ''; } catch (e) { return ''; }
}
function saKeepName_(build) { return 'list|' + build; }
// The cache keys of one RM's pieces. place: [the RM's number, how many pieces].
function saKeepKeys_(build, place) {
  const keys = [];
  for (let i = 0; i < place[1]; i++) keys.push(saKeepName_(build) + '|' + place[0] + '|' + i);
  return keys;
}
function saBatches_(list) {
  const out = [];
  for (let i = 0; i < list.length; i += SA_KEEP_BATCH_) out.push(list.slice(i, i + SA_KEEP_BATCH_));
  return out;
}

// The kept list of that build, or null. rmKeys: only these RMs (null = all).
function saKeptList_(build, rmKeys) {
  if (!build) return null;
  try {
    const cache = CacheService.getScriptCache(), name = saKeepName_(build), index = JSON.parse(cache.getAll([name])[name] || 'null');
    if (!index || index.shape !== saListShape_()) return null;
    const people = (rmKeys || Object.keys(index.people)).filter(function (k) { return Object.prototype.hasOwnProperty.call(index.people, k); }), got = {};
    const keys = [].concat.apply([], people.map(function (k) { return saKeepKeys_(build, index.people[k]); }));
    saBatches_(keys).forEach(function (some) { Object.assign(got, cache.getAll(some)); });
    if (keys.some(function (k) { return !got[k]; })) return null;
    const rows = [].concat.apply([], people.map(function (k) { // [the lead's place in the whole list, the lead]
      const zipped = Utilities.newBlob(Utilities.base64Decode(saKeepKeys_(build, index.people[k]).map(function (key) { return got[key]; }).join('')), 'application/x-gzip');
      return JSON.parse(Utilities.ungzip(zipped).getDataAsString('UTF-8'));
    }));
    rows.sort(function (a, b) { return a[0] - b[0]; });
    return { builtAt: index.builtAt, dataAt: index.dataAt, leads: rows.map(function (r) { return r[1]; }) };
  } catch (e) {
    console.error('saKeptList_: ' + e.message);
    return null;
  }
}

function saKeepList_(build, list) {
  if (!build) return;
  try {
    const byRm = {}, index = { shape: saListShape_(), builtAt: list.builtAt, dataAt: list.dataAt, people: {} }, pieces = {};
    list.leads.forEach(function (l, i) { (byRm[l.rmKey] = byRm[l.rmKey] || []).push([i, l]); });
    Object.keys(byRm).forEach(function (k, n) {
      const zipped = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(byRm[k]), 'text/plain')).getBytes());
      index.people[k] = [n, Math.ceil(zipped.length / SA_KEEP_PART_CHARS_)];
      saKeepKeys_(build, index.people[k]).forEach(function (key, i) { pieces[key] = zipped.slice(i * SA_KEEP_PART_CHARS_, (i + 1) * SA_KEEP_PART_CHARS_); });
    });
    const keys = Object.keys(pieces), cache = CacheService.getScriptCache();
    if (keys.length > SA_KEEP_PARTS_MAX_) return;
    const put = function (some, from) { const all = {}; some.forEach(function (k) { all[k] = from[k]; }); cache.putAll(all, SA_KEEP_LIST_SECONDS_); };
    saBatches_(keys).forEach(function (some) { put(some, pieces); });
    const name = saKeepName_(build), last = {};
    last[name] = JSON.stringify(index);
    last[SA_KEEP_LAST_] = build;
    put([name, SA_KEEP_LAST_], last); // last: with it, everything is there
  } catch (e) {
    console.error('saKeepList_: ' + e.message);
  }
}
