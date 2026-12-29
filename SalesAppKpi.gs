/**
 * SalesAppKpi.gs - one KPI row per RM per day for the RM / TL app (Phase 1, 2026-12-29).
 *
 * Movement_Log keeps 7 days, so trends need their own small history. Phase 1 only SAVES it (tab App_KPI_Daily); Phase 3 shows it.
 * Every build of the day replaces that day's rows, so a day ends with its last build. Input: `facts` from salesAppBuildQueueGs_.
 * To add a KPI: add its column to SALES_APP_KPI_HEADERS_ (at the END, so older rows still line up) and fill it in salesAppKpiRowsGs_.
 */
const SALES_APP_KPI_SHEET_ = 'App_KPI_Daily';
const SALES_APP_KPI_HEADERS_ = ['date', 'rm_key', 'rm', 'open_leads', 'due', 'urgent', 'followup_date_passed', 'not_updated',
  'calls_judged', 'calls_on_target', 'visits_done', 'leads_7d', 'opportunities_7d'];

// One row object per RM, by name. Pure.
function salesAppKpiRowsGs_(facts, dayKey) {
  const byRm = {};
  facts.forEach(function (f) {
    const k = byRm[f.rm_key] = byRm[f.rm_key] || { date: dayKey, rm_key: f.rm_key, rm: f.rm, open_leads: 0, due: 0, urgent: 0, followup_date_passed: 0,
      not_updated: 0, calls_judged: 0, calls_on_target: 0, visits_done: 0, leads_7d: 0, opportunities_7d: 0 };
    if (f.open) k.open_leads++;
    if (f.due) k.due++;
    if (f.urgent) k.urgent++;
    if (f.followupPassed) k.followup_date_passed++;
    if (f.notUpdated) k.not_updated++;
    if (f.callsJudged) { k.calls_judged++; if (!f.callsBehind) k.calls_on_target++; }
    k.visits_done += f.visitsToday;
    // Only 7-day rows: the pipeline rows are Opportunity+ by definition and would inflate the rate.
    if (f.sevenDay) { k.leads_7d++; if (f.opp) k.opportunities_7d++; }
  });
  return Object.keys(byRm).sort().map(function (k) { return byRm[k]; });
}

// Replaces dayKey's block at the end of the tab, or adds it. Earlier days are never touched.
function salesAppWriteKpisGs_(ss, rows, dayKey) {
  if (!rows.length) return;
  const width = SALES_APP_KPI_HEADERS_.length;
  const existing = ss.getSheetByName(SALES_APP_KPI_SHEET_);
  const last = existing ? Math.max(existing.getLastRow(), 1) : 1;
  let start = last + 1;
  if (last > 1) {
    const days = existing.getRange(2, 1, last - 1, 1).getValues();
    while (start > 2 && dailyRmIssueDateKeyGs_(days[start - 3][0]) === dayKey) start--;
  }
  const sheet = salesAppSheetGs_(ss, SALES_APP_KPI_SHEET_, SALES_APP_KPI_HEADERS_, start + rows.length - 1);
  sheet.getRange(start, 1, rows.length, 1).setNumberFormat('@');
  sheet.getRange(start, 1, rows.length, width).setValues(rows.map(function (r) {
    return SALES_APP_KPI_HEADERS_.map(function (h) { return salesAppCellGs_(r[h]); });
  }));
  const end = start + rows.length - 1;
  if (last > end) sheet.getRange(end + 1, 1, last - end, width).clearContent();
}
