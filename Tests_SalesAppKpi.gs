/** Tests: SalesAppKpi.gs - the RM / TL app's daily KPI history. Run runSalesAppKpiTestsNow() or runAllTests(). In memory only. */
function runSalesAppKpiTests_() {
  TestEnv_setUp_('Tests_SalesAppKpi', TestMockSpreadsheet_({}));
  try {
    const fact = function (o) {
      return Object.assign({ rm_key: 'a', rm: 'A', open: true, due: false, urgent: false, opp: false, sevenDay: true, notUpdated: false, followupPassed: false,
        callsJudged: false, callsBehind: false, visitsToday: 0 }, o);
    };
    const rows = salesAppKpiRowsGs_([
      fact({ due: true, urgent: true, notUpdated: true, callsJudged: true, callsBehind: true }),
      fact({ callsJudged: true, visitsToday: 2 }),
      fact({ open: false, opp: true }),
      fact({ opp: true, sevenDay: false, followupPassed: true }),
      fact({ rm_key: 'b', rm: 'B' }),
    ], '2026-12-29');
    TestAssertEqual_(SALES_APP_KPI_HEADERS_.map(function (h) { return rows[0][h]; }).join(), '2026-12-29,a,A,3,1,1,1,1,2,1,2,3,1',
      'kpi: open, due, urgent, passed, not updated, calls judged / on target, visits, and an opportunity rate over the 7-day leads only');
    TestAssertEqual_(rows.length + '/' + rows[1].rm_key, '2/b', 'kpi: one row per RM');

    const ss = TestMockSpreadsheet_({});
    const day = function (d, names) { salesAppWriteKpisGs_(ss, names.map(function (n) { return Object.assign({}, rows[0], { date: d, rm_key: n }); }), d); };
    const saved = function () { return ss._sheets[SALES_APP_KPI_SHEET_]._data.slice(1).filter(function (r) { return r[0]; }).map(function (r) { return (r[0] instanceof Date ? istDayKeyGs_(r[0]) : r[0]).slice(8) + r[1]; }).join(); };
    day('2026-12-28', ['a', 'b']);
    day('2026-12-29', ['a', 'b', 'c']);
    TestAssertEqual_(saved(), '28a,28b,29a,29b,29c', 'history: a new day is added below');
    ss._sheets[SALES_APP_KPI_SHEET_]._data.forEach(function (r, i) { if (i > 2) r[0] = new Date('2026-12-29T00:00:00+05:30'); }); // Sheets may turn the text into a date
    day('2026-12-29', ['a', 'd']);
    TestAssertEqual_(saved(), '28a,28b,29a,29d', 'history: a later build replaces today only, with nothing left over, even when Sheets made the day a date');
    day('2026-12-29', []);
    TestAssertEqual_(saved(), '28a,28b,29a,29d', 'history: an empty build changes nothing');
  } finally {
    return TestEnv_tearDown_();
  }
}
function runSalesAppKpiTestsNow() { return runSalesAppKpiTests_(); }
