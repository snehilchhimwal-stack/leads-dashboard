#!/usr/bin/env node
/**
 * Runs the Apps Script test suite (Tests_*.gs) outside of Apps Script, so
 * it can run in GitHub Actions (or anywhere Node is available) without a
 * real Google account or a real spreadsheet.
 *
 * HOW: Apps Script shares one global scope across every .gs file pasted
 * into a project. This loads every production .gs file plus every
 * Tests_*.gs file into ONE shared Node `vm` context — the same
 * shared-global-scope model — with the handful of Apps-Script host
 * globals the code touches (SpreadsheetApp, GmailApp, Utilities,
 * ScriptApp, Logger) pre-declared as plain objects, then calls
 * runAllTests() (defined in Tests_RunAll.gs) and exits non-zero on any
 * failure.
 *
 * File load order does NOT matter here — verified by inspection: no file
 * has top-level (non-function-body) code that calls another file's
 * function at load time, which has to already be true for this codebase
 * to work in real Apps Script (which itself never guarantees file order).
 *
 * RmHierarchy.private.gs (gitignored, real employee emails) is
 * deliberately never loaded here — every reference to its
 * EMPLOYEE_EMAIL_BY_NAME_RAW_ in RmHierarchy.gs is already guarded with
 * `typeof ... === 'undefined'` checks for exactly this situation.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');

// ADDING A NEW .gs FILE? It must be listed in PRODUCTION_FILES/TEST_FILES
// below — Tests_RunAll.gs's own `suites` array is NOT enough on its own.
// Real incident: CHECKLIST-006 (2026-09-09) added OpsChecklistRunner.gs +
// Tests_OpsChecklistRunner.gs and registered the new suite in
// Tests_RunAll.gs, but forgot this file — CI failed with a ReferenceError
// on the undefined suite function, because runAllTests() never even had
// the new file loaded into its sandbox to resolve that name against.
const PRODUCTION_FILES = [
  'Core.gs',
  'EmailInfra.gs',
  'RmHierarchy.gs',
  'SlaEngine.gs',
  'FollowupEngine.gs',
  'MovementTracker.gs',
  'OvernightEmailer.gs',
  'AllIssuesEmailer.gs',
  'UnmatchedCommentLogger.gs',
  'InteractionHistoryLogger.gs',
  'DailyRmIssueLog.gs',
  'OpsChecklistRunner.gs',
  'LeadFollowupsStaleness.gs',
  'RmHierarchySync.gs',
  'EmailLedger.gs',
  'CycleReport.gs',
  'EmailSweep.gs',
  'EmailReroute.gs',
  'OpsAudit.gs',
  'DailyChecklist.gs',
  'StaleLeads.gs',
  'FollowupTracker.gs',
  'RmDailyPilot.gs',
  'WastedLeads.gs',
  'SalesAppQueue.gs', 'SalesAppHistory.gs', 'SalesAppActivities.gs',
  'SalesAppKpi.gs',
];

const TEST_FILES = [
  'Tests_Mocks.gs',
  'Tests_Core.gs',
  'Tests_SlaEngine.gs',
  'Tests_FollowupEngine.gs',
  'Tests_EmailInfra.gs',
  'Tests_RmHierarchy.gs',
  'Tests_MovementTracker.gs',
  'Tests_UnmatchedCommentLogger.gs',
  'Tests_InteractionHistoryLogger.gs',
  'Tests_OvernightEmailer.gs',
  'Tests_AllIssuesEmailer.gs',
  'Tests_DailyRmIssueLog.gs',
  'Tests_OpsChecklistRunner.gs',
  'Tests_LeadFollowupsStaleness.gs',
  'Tests_RmHierarchySync.gs',
  'Tests_EmailLedger.gs',
  'Tests_CycleReport.gs',
  'Tests_EmailSweep.gs',
  'Tests_EmailReroute.gs',
  'Tests_OpsAudit.gs',
  'Tests_DailyChecklist.gs',
  'Tests_FollowupTracker.gs',
  'Tests_StaleLeads.gs',
  'Tests_EmailLifecycleFullCycle.gs',
  'Tests_EmailLifecycleMatrix.gs',
  'Tests_RmDailyPilot.gs',
  'Tests_WastedLeads.gs',
  'Tests_SalesAppQueue.gs',
  'Tests_SalesAppKpi.gs',
  'Tests_RunAll.gs',
];

// ---- Utilities.formatDate: only the exact tokens this codebase actually
// uses (grepped every real call site — see project memory for the audit),
// not a general SimpleDateFormat implementation. Every call in this
// codebase uses the 'Asia/Kolkata' timezone, which has no DST, so a fixed
// +5:30 offset is exact and doesn't depend on the CI runner's ICU/tz data.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function pad2(n) { return String(n).padStart(2, '0'); }

// A sequential chain of blind .replace() calls is NOT safe here: 'MMM'
// resolves to values like 'Mar'/'May'/'Jan'/'Apr'/'Aug', every one of
// which contains a lowercase 'a' that a later `.replace(/a/g, ampm)` pass
// would re-match and corrupt (verified by a self-check that caught this
// exact bug before it shipped). A single regex-with-callback pass scans
// only the ORIGINAL string once, so a token's own substituted text is
// never re-matched by another token in the same pass. Longer/more-specific
// alternatives are listed first so e.g. 'MMM' wins over 'MM' at the same
// position.
function formatDateIST(date, timeZone, format) {
  const d = date instanceof Date ? date : new Date(date);
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  const h24 = ist.getUTCHours();
  let h12 = h24 % 12; if (h12 === 0) h12 = 12;

  const tokenMap = {
    yyyy: String(ist.getUTCFullYear()),
    MMM: MONTH_ABBR[ist.getUTCMonth()],
    MM: pad2(ist.getUTCMonth() + 1),
    dd: pad2(ist.getUTCDate()),
    HH: pad2(h24),
    mm: pad2(ist.getUTCMinutes()),
    ss: pad2(ist.getUTCSeconds()),
    d: String(ist.getUTCDate()),
    h: String(h12),
    a: h24 < 12 ? 'AM' : 'PM',
  };
  return String(format).replace(/yyyy|MMM|MM|dd|HH|mm|ss|d|h|a/g, function (tok) { return tokenMap[tok]; });
}

function buildSandbox() {
  const sandbox = {
    console,
    SpreadsheetApp: {},
    GmailApp: {},
    Utilities: {
      formatDate: formatDateIST,
      newBlob: function (data) {
        const buf = Buffer.from(String(data), 'utf-8');
        return {
          getBytes: function () { return Array.from(buf); },
          getDataAsString: function () { return String(data); },
          getContentType: function () { return 'application/octet-stream'; },
        };
      },
      base64EncodeWebSafe: function (bytes) {
        const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
        return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
      },
      // Standard (non-web-safe) base64 -- added 2026-10-05 for notifyOpsAlertGs_'s second send path (RFC 2047 encoded subject).
      base64Encode: function (bytes) {
        const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
        return buf.toString('base64');
      },
      getUuid: function () { return crypto.randomUUID(); },
      sleep: function () {},
      // Content-hash dedup (Lead History & Versioning Review, Phase 6)
      // needs Utilities.computeDigest — Node's own crypto module is a
      // genuinely synchronous hasher (unlike a browser's Promise-based
      // crypto.subtle.digest, which is why test/run-gs-tests-headless.py's
      // browser-side shim had to hand-roll SHA-256 instead of using the
      // platform's native implementation). Real Apps Script returns SIGNED
      // bytes (range -128..127) — _leadContentHashGs_'s own hex conversion
      // (MovementTracker.gs) already assumes this ((b < 0 ? b + 256 : b)),
      // so an unsigned 0..255 array here would silently produce the WRONG
      // hex string despite hashing the right bytes underneath.
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      computeDigest: function (algorithm, value) {
        if (algorithm !== 'SHA_256') throw new Error('Only SHA_256 is mocked here: ' + algorithm);
        const buf = crypto.createHash('sha256').update(String(value), 'utf8').digest();
        return Array.from(buf, function (b) { return b > 127 ? b - 256 : b; });
      },
    },
    ScriptApp: {},
    // archiveRowsToDriveCsv_ (Core.gs) references both — real objects here
    // (not left undeclared) so tests exercising it can swap in a mock the
    // same way SpreadsheetApp/GmailApp/ScriptApp already do.
    DriveApp: {},
    MimeType: { CSV: 'CSV' },
    Logger: { log: function () { console.log.apply(console, arguments); } },
    // atob/TextDecoder/TextEncoder: a `vm.createContext()` sandbox is
    // genuinely isolated — it does NOT inherit ANY of Node's own globals
    // (unlike a browser tab, where every page shares the same window).
    // Real production bug this caused (found 2026-09-24, 3 CI runs red
    // with no readable log — the Actions log-download endpoint 403s for
    // this repo, same gap CLAUDE.md's own gotchas already document):
    // TestOE_decodeRawMime_ (Tests_OvernightEmailer.gs, added Step 7/11)
    // calls atob()/new TextDecoder() directly, which are real GLOBAL
    // functions in a browser (and in test/run-gs-tests-headless.py's own
    // real-Chrome environment, which is exactly why that harness never
    // caught this) but were simply undefined in here — every test calling
    // it threw a bare ReferenceError. Node 20 (this project's pinned CI
    // version) already HAS all three as its own globals; forwarding them
    // into the sandbox is the fix, not reimplementing them.
    atob,
    TextDecoder,
    TextEncoder,
  };
  vm.createContext(sandbox);
  return sandbox;
}

function loadFile(sandbox, filename) {
  const full = path.join(ROOT, filename);
  const code = fs.readFileSync(full, 'utf8');
  const script = new vm.Script(code, { filename });
  script.runInContext(sandbox);
}

function main() {
  const sandbox = buildSandbox();
  const allFiles = PRODUCTION_FILES.concat(TEST_FILES);
  for (const f of allFiles) {
    const full = path.join(ROOT, f);
    if (!fs.existsSync(full)) {
      console.error('Missing expected file: ' + f);
      process.exit(1);
    }
    loadFile(sandbox, f);
  }

  const result = sandbox.runAllTests();
  console.log('');
  console.log('======================================================');
  console.log('TOTAL (Node/CI run): ' + result.pass + ' passed, ' + result.fail + ' failed');
  if (result.failedFiles && result.failedFiles.length) {
    console.log('Failed: ' + result.failedFiles.join('; '));
  }
  console.log('======================================================');

  if (result.fail > 0 || result.pass === 0) {
    process.exit(1);
  }
  process.exit(0);
}

main();
