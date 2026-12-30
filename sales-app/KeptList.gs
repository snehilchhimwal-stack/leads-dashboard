/**
 * KeptList.gs - keeps the lead list ready between loads, because reading the whole App_Queue tab is the slowest part of a load.
 *
 * The copy is in this project's own script cache (Google's CacheService): nobody can open it, and Google removes it after SA_KEEP_LIST_SECONDS_ at
 * the latest. It belongs to one build of the list; the app reads the newest build from the tab on every load (saNewestBuild_), so a new list is
 * used at once. It holds the leads of EVERY RM, so it never leaves the server unfiltered, exactly like the tab itself.
 *
 * Never kept: who people are and whom they may see (Access.gs), and what is saved in the app (App_Log). Those are read on every load.
 * Whatever goes wrong here - no copy, half a copy, the cache is down - the list is simply read from the tab.
 */
const SA_KEEP_PART_CHARS_ = 90000; // Google takes at most 100 KB per piece
const SA_KEEP_PARTS_MAX_ = 10; // a longer list is not kept
const SA_KEEP_LIST_SECONDS_ = 21600; // 6 hours, the longest Google allows

function saKeepKeys_(build) {
  const keys = [];
  for (let i = 0; i < SA_KEEP_PARTS_MAX_; i++) keys.push('list|' + build + '|' + i);
  return keys;
}
// Changes when a new version of the app reads the rows differently: a copy made by the old version is then not used.
function saListShape_() { return String(saLeadOfRow_) + JSON.stringify(SA_SAME_PERSON_); }

// The kept list of that build, or null.
function saKeptList_(build) {
  if (!build) return null;
  try {
    const keys = saKeepKeys_(build), got = CacheService.getScriptCache().getAll(keys), parts = keys.map(function (k) { return got[k] || ''; });
    const start = /^(\d+)\|/.exec(parts[0]); // the first piece says how many there are
    if (!start || parts.filter(Boolean).length !== Number(start[1])) return null;
    const zipped = Utilities.newBlob(Utilities.base64Decode(parts.join('').slice(start[0].length)), 'application/x-gzip');
    const list = JSON.parse(Utilities.ungzip(zipped).getDataAsString('UTF-8'));
    return list.shape === saListShape_() ? list : null;
  } catch (e) {
    console.error('saKeptList_: ' + e.message);
    return null;
  }
}

function saKeepList_(build, list) {
  if (!build) return;
  try {
    const text = JSON.stringify(Object.assign({ shape: saListShape_() }, list));
    const zipped = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(text, 'text/plain')).getBytes());
    const size = SA_KEEP_PART_CHARS_ - 10, count = Math.ceil(zipped.length / size), pieces = {}; // 10: room for the count in front
    if (count > SA_KEEP_PARTS_MAX_) return;
    saKeepKeys_(build).slice(0, count).forEach(function (k, i) { pieces[k] = (i ? '' : count + '|') + zipped.slice(i * size, (i + 1) * size); });
    CacheService.getScriptCache().putAll(pieces, SA_KEEP_LIST_SECONDS_);
  } catch (e) {
    console.error('saKeepList_: ' + e.message);
  }
}
