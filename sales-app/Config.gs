/**
 * Config.gs - every setting of the RM / TL app. This is a SEPARATE Apps Script project from the leads backend (see README.md).
 *
 * Script properties (Project Settings), kept out of this public repo:
 *   SALES_APP_ADMINS   comma-separated emails that may open the app as anyone. Required for the private test.
 *   SALES_APP_OPEN_TO  who else may open it: empty = admins only | everyone = everybody in the open teams | emails (let in whatever their team) | both, comma-separated
 *   SALES_APP_TEAMS    the teams that are open besides SA_OPEN_TEAMS_, comma-separated, as written in the team column of RM_Hierarchy ("Pune, Navi Mumbai"),
 *                      or a manager's name for only the people under them; all = every team. No new deployment needed.
 *   SALES_APP_DEV_EMAIL  who gets "Share with dev" (optional; empty = the first admin)
 */
const SA_SHEET_ID_ = '1QmYB1VqLMisiQXoed6-vSQqgA9nroGIMHsBInZafKGU';
const SA_TABS_ = { queue: 'App_Queue', log: 'App_Log', people: 'RM_Hierarchy', managers: 'Manager_Directory' };
const SA_LOG_HEADERS_ = ['id', 'at', 'kind', 'rm_key', 'lead_id', 'comment', 'remind_at', 'by_name', 'by_email', 'ref', 'issue', 'own_last_at', 'leads', 'facts']; // new columns go at the end
// The managers (TL, TM, RH or CH) whose teams are in the app at all, everyone below them included. [] = every team (owner, 2027-01-02).
// Same list as SALES_APP_TLS_ in SalesAppQueue.gs.
const SA_TLS_ = [];
// Of those, the teams whose people may sign in: always these, plus the script property SALES_APP_TEAMS. Admins see every team, open or not (owner: "you first, then by region").
const SA_OPEN_TEAMS_ = ['Rajkumar Ombase', 'Snehil Chhimwal'];
// One person under two spellings: { other spelling: the name to use }. Their leads are shown together and the other name is not listed.
// The RM_Hierarchy row of the other spelling must stay: the lead emails need it.
const SA_SAME_PERSON_ = { 'Akash Ugale': 'Akash A Ugale', 'Ajay Borhade': 'Ajay Boharde', 'Shivani Pathak Nri': 'Shivani Pathak', 'Snehil chhimwal 1': 'Snehil Chhimwal' };
// The role to show, where it differs from the one in RM_Hierarchy. The row itself must stay "City Lead": the lead emails need it.
const SA_ROLE_SHOWN_ = { 'Snehil Chhimwal': 'RH' };
const SA_COMMENT_MAX_ = 1000;
const SA_SAVE_WAIT_SECONDS_ = 20; // how long a save waits for another person's save (saSave_)
const SA_REMINDER_MINUTES_ = 60; // "Remind me" on a lead: the only choice (owner, 2026-12-29); the words are in ClientAlerts.html
const SA_MISSED_MINUTES_ = 5; // a due reminder the RM's app has not shown by then goes to their manager
const SA_TEAM_REMINDER_HOURS_ = 3; // "Remind team": how long it runs (owner, 2027-01-02); same as SALES_APP_REMINDER_HOURS_ in SalesAppQueue.gs, which then sends the email
const SA_TEAM_REMINDER_WAIT_HOURS_ = 24; // the manager still sees the progress of one that is over until its email went out, or this long
const SA_TEAM_REMINDERS_MAX_ = 10; // running at once, per manager
const SA_NOTES_PER_LEAD_ = 5; // newest notes sent to the page for each lead
const SA_QUIET_DAYS_ = 7; // a planned lead with no contact for this long shows a reminder; same as QUIET_DAYS in ClientTodo.html
const SA_CHECK_MARGIN_MINUTES_ = 5; // "Action done" and "Activity done" are checked only on CRM data at least this much newer than the press
const SA_SHOT_MAX_CHARS_ = 6e6; // about 4.5 MB of picture
const SA_SHARES_PER_DAY_ = { person: 10, all: 40 }; // these emails share the owner's daily Gmail limit with the leads emails

function saProperty_(name) { return String(PropertiesService.getScriptProperties().getProperty(name) || '').trim(); }
function saEmailList_(text) {
  return String(text || '').split(/[,;\s]+/).map(function (e) { return e.trim().toLowerCase(); }).filter(Boolean);
}
