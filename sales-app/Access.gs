/**
 * Access.gs - who is signed in and whose leads they may see. EVERY request goes through saSession_ and saRequireRm_; the page is
 * never trusted to say who it is. Fails closed: an unknown, ambiguous or not-yet-invited account gets nothing.
 *
 * RM: their own leads. TL / TM / RH / CH: their own, plus everyone whose RM_Hierarchy row names them in that chain.
 * Only the teams of SA_TLS_ (Config.gs) are in the app at all ([] = every team), and only people of an open team may sign in (saOpenKeys_).
 * Admin: everyone in the app, also in teams that are not open yet.
 * "View as" shows exactly what another person sees: an admin may pick anyone in those teams, a manager only people below them, and a
 * manager can change nothing there (saAppendLog_ refuses).
 */
const SA_CHAIN_ = ['tl', 'tm', 'rh', 'ch'];

// [{ key, name, role, team, email, chain: [keys], rank }] from RM_Hierarchy, plus managers who are only in Manager_Directory.
function saReadPeople_(ss) {
  const people = [], byKey = {}, rows = saReadTab_(ss, SA_TABS_.people);
  const add = function (p) { if (p.key && p.key === saPersonKey_(p.key) && !byKey[p.key]) { byKey[p.key] = p; people.push(p); } };
  rows.forEach(function (r) {
    add({
      listed: true, // in RM_Hierarchy itself; a manager who is only in Manager_Directory can have several regions in one cell
      key: saKey_(r.name), name: String(r.name || '').trim(), role: SA_ROLE_SHOWN_[String(r.name || '').trim()] || String(r.role || '').trim(), team: String(r.team || '').trim(),
      email: String(r.email || '').trim().toLowerCase(), chain: SA_CHAIN_.map(function (c) { return saPersonKey_(r[c]); }).filter(Boolean),
    });
  });
  saReadTab_(ss, SA_TABS_.managers).forEach(function (r) {
    const key = saKey_(r.manager_name), email = String(r.email || '').trim().toLowerCase();
    if (byKey[key]) { if (!byKey[key].email) byKey[key].email = email; return; }
    add({ key: key, name: String(r.manager_name || '').trim(), role: String(r.roles || '').trim(), team: String(r.regions || '').trim(), email: email, chain: [] });
  });
  // Who a row names as CH can have a CH too, named only in that person's own row (Loan: Mayur Panjari, under Mukesh Mishra): also above the team, last in the chain.
  // Only from CH to CH. A blank place lower down is a gap in RM_Hierarchy, and nobody gets to see people because of a gap.
  const chOf = {};
  rows.forEach(function (r) { const k = saPersonKey_(r.name); if (k && !(k in chOf)) chOf[k] = saPersonKey_(r.ch); });
  people.forEach(function (p) {
    const more = chOf[chOf[p.key]];
    if (more && more !== p.key && p.chain.indexOf(more) === -1) p.chain.push(more);
  });
  // rank: the highest place (tl, tm, rh, ch) in which somebody's row names this person, '' = manages nobody.
  const rank = {};
  rows.forEach(function (r) { SA_CHAIN_.forEach(function (c, i) { const k = saPersonKey_(r[c]); if (k) rank[k] = Math.max(rank[k] === undefined ? -1 : rank[k], i); }); });
  people.forEach(function (p) { p.rank = rank[p.key] === undefined ? '' : SA_CHAIN_[rank[p.key]]; });
  return people;
}

// Only the TLs in SA_TLS_ and the people under them. Pure.
function saInTeams_(people) {
  if (!SA_TLS_.length) return people;
  const heads = SA_TLS_.map(saKey_);
  return people.filter(function (p) { return [p.key].concat(p.chain).some(function (k) { return heads.indexOf(k) !== -1; }); });
}

// What is open now: the script property SALES_APP_TEAMS, nothing else (owner, 2027-01-02). Pure but for that property.
function saOpenTeams_() {
  return saProperty_('SALES_APP_TEAMS').split(/[,;\n]+/).map(saKey_).filter(Boolean);
}
// { keys: { person key: true } of everyone who may sign in, unknown: [entries that are no team and no person, e.g. misspelled] }. entries: saOpenTeams_().
// A team's name opens the team and the managers above its people; a manager's name opens that manager and the people below, nobody above. Pure.
function saOpenKeys_(people, entries) {
  const keys = {}, unknown = [];
  entries.forEach(function (e) {
    let found = false;
    people.forEach(function (p) {
      const inTeam = saKey_(p.team) === e;
      if (e !== 'all' && !inTeam && p.key !== e && p.chain.indexOf(e) === -1) return;
      found = keys[p.key] = true;
      if (inTeam) p.chain.forEach(function (k) { keys[k] = true; });
    });
    if (!found) unknown.push(e);
  });
  return { keys: keys, unknown: unknown };
}

// The people rows of one email. Usually one; two spellings of one person share an address and count as that person. Rows whose
// first names differ mean the address is wrong on one of them, and guessing would show someone else's leads.
function saPeopleOfEmail_(people, email) {
  const mine = email ? people.filter(function (p) { return p.email === email; }) : [];
  const firstNames = new Set(mine.map(function (p) { return p.key.split(' ')[0]; }));
  if (firstNames.size > 1) throw saFail_('Your email is listed against more than one person. Ask the dashboard team to correct RM_Hierarchy.');
  return mine;
}

// { key: person } of everyone `self` (rows of one person) may see. Never someone outside their chain.
function saVisible_(people, self) {
  const mine = {}, out = {};
  self.forEach(function (p) { mine[p.key] = true; });
  people.forEach(function (p) {
    if (mine[p.key] || p.chain.some(function (k) { return mine[k]; })) out[p.key] = p;
  });
  return out;
}

// '' = not open to this account | 'team' = if their team is open | 'named' = let in by name.
function saMayOpen_(email) {
  const openTo = saEmailList_(saProperty_('SALES_APP_OPEN_TO'));
  return openTo.indexOf(email) !== -1 ? 'named' : openTo.indexOf('everyone') !== -1 ? 'team' : '';
}

// The signed-in person for this request. viewAs: a person's key.
function saSession_(ss, viewAs) {
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) throw saFail_('Sign in with your Homesfy Google account to open this app.');
  const isAdmin = saEmailList_(saProperty_('SALES_APP_ADMINS')).indexOf(email) !== -1;
  const way = isAdmin ? 'named' : saMayOpen_(email);
  if (!way) throw saFail_('This app is still being tested and is not open to you yet.');

  const everyone = saReadPeople_(ss), people = saInTeams_(everyone);
  const signedIn = saPeopleOfEmail_(everyone, email);
  const open = saOpenKeys_(people, saOpenTeams_());
  if (!isAdmin && signedIn.length && !saInTeams_(signedIn).some(function (p) { return way === 'named' || open.keys[p.key]; })) throw saFail_('This app is not open to your team yet.');
  let self = saInTeams_(signedIn);
  const own = saVisible_(people, self); // what the person signed in may see, whoever they view as
  const viewable = people.filter(function (p) { return isAdmin || (own[p.key] && self.indexOf(p) === -1); });
  if (viewAs) {
    const target = people.filter(function (p) { return p.key === saKey_(viewAs); })[0];
    if (isAdmin && !target) throw saFail_('That person is not in a team that uses this app.');
    if (!target || viewable.indexOf(target) === -1) throw saFail_('You can only open the view of someone in your team.');
    self = target.email ? saPeopleOfEmail_(viewable, target.email) : [target];
  }
  if (!self.length && !isAdmin) throw saFail_('Your email is not in RM_Hierarchy yet. Ask the dashboard team to add it.');

  const seesAll = isAdmin && !viewAs;
  const inReach = isAdmin ? people : people.filter(function (p) { return own[p.key]; }); // a manager never sees more than their own team
  const visible = seesAll ? saVisible_(people, people) : saVisible_(inReach, self);
  const selfKeys = self.map(function (p) { return p.key; });
  // An admin who also has a place in the hierarchy has two separate screens: Admin (everyone), and their own (only their team).
  const ownKey = isAdmin ? (saInTeams_(signedIn)[0] || { key: '' }).key : '';
  return {
    open: open, ownKey: ownKey, ownView: !!viewAs && !!ownKey && selfKeys.indexOf(ownKey) !== -1,
    email: email, isAdmin: isAdmin, viewAs: viewAs ? saKey_(viewAs) : '', seesAll: seesAll, readOnly: !!viewAs && !isAdmin, viewable: viewable, people: people, visible: visible, selfKeys: selfKeys,
    name: self.length ? self[0].name : email, role: seesAll || !self.length ? 'Admin' : self[0].role, team: seesAll || !self.length ? '' : self[0].team,
    actorName: signedIn.length ? signedIn[0].name : email, // who really pressed the button, also in "view as"
    isManager: seesAll || Object.keys(visible).some(function (k) { return selfKeys.indexOf(k) === -1; }),
  };
}

// Throws unless this session may see that RM's leads. An admin also sees RMs missing from RM_Hierarchy (so the gap is noticed).
function saRequireRm_(session, rmKey) {
  const allowed = Object.prototype.hasOwnProperty.call(session.visible, rmKey);
  if (!allowed && !session.seesAll) throw saFail_("You can't open that person's leads.");
}

// ---- One region at a time (owner, 2027-01-02): a region is the team column of RM_Hierarchy ----
const SA_NOT_LISTED_ = 'Not in RM_Hierarchy'; // for admins: RMs with leads who are in no team
// The regions to choose from. Admins only (owner, 2027-01-02): everybody else has their own team at once, also a manager above two regions. [] = no choice.
function saRegions_(session) {
  if (!session.seesAll) return [];
  const names = {};
  Object.keys(session.visible).forEach(function (k) { if (session.visible[k].listed && session.visible[k].team) names[session.visible[k].team] = true; });
  const list = Object.keys(names).sort();
  return list.length < 2 ? [] : list.concat(SA_NOT_LISTED_);
}
// The people of one region, { key: person }: its team, and the managers above them who are only in Manager_Directory. '' or an unknown region: nobody. Only people this session may see.
function saRegionPeople_(session, region) {
  const all = session.visible, out = {};
  Object.keys(all).forEach(function (k) {
    if (!region || !all[k].listed || all[k].team !== region) return;
    out[k] = all[k];
    all[k].chain.forEach(function (m) { if (Object.prototype.hasOwnProperty.call(all, m) && !all[m].listed) out[m] = all[m]; });
  });
  return out;
}

// The managers above those people who belong to another region (Harbour is under the Cluster Head of Central): in the table only as a title, without their own leads.
function saHeadsElsewhere_(session, people) {
  const out = {};
  Object.keys(people).forEach(function (k) {
    (people[k].chain || []).forEach(function (m) { if (!people[m] && Object.prototype.hasOwnProperty.call(session.visible, m)) out[m] = session.visible[m]; });
  });
  return out;
}

// Is this session above that RM? Nobody is their own manager.
function saIsManagerOf_(session, rmKey) {
  const sees = session.seesAll || Object.prototype.hasOwnProperty.call(session.visible, rmKey);
  return !!rmKey && sees && session.isManager && session.selfKeys.indexOf(rmKey) === -1;
}
// The RM the lead is listed for (or an admin in their "view as"). Only they disagree with an alert; a manager above them decides.
function saRequireSelf_(session, rmKey) {
  if (session.selfKeys.indexOf(rmKey) === -1) throw saFail_('Only the RM can answer this alert.');
}
function saRequireManagerOf_(session, rmKey) {
  if (rmKey) saRequireRm_(session, rmKey);
  if (!saIsManagerOf_(session, rmKey)) throw saFail_('Only a manager can do this.');
}
