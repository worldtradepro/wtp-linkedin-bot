// "Who builds" headline + post text for deep data cards (owner 2026-11-27, after a London BD consultancy's infographic posts:
// "研究下这个账号。他的帖子做的不错" -> "改深度卡和帖子文字").
// The contractor is the subject (who builds, who buys the packages). The post reads like a short brief:
//   hook that names the companies and the number -> "Key facts", each line dated and sourced -> "Why it matters" (stage, the typical
//   packages from a published split, whose vendor list to get on) -> source line -> company-name hashtags.
// Every fact comes from our fields (fields v3) or our own tracker; no model writes anything here.
import { valueTile, eventTitle, eventWhat, shortCo, soWhat, artKey } from './fact_card.mjs';
import { refFor } from './capex_ref.mjs';

const BUILDER = /\b(epc|epci|epcc|contractor|construct\w*|build\w*|shipbuild\w*|shipyard|yard|design|install\w*|supplier|integrator|provider|feed|engineering|survey)\b/i;
const NOT_BUILDER = /\b(offtaker|buyer|subsidiary|charterer|lender|investor|owner)\b/i;
const unnamed = (s) => !s || /\b(unnamed|undisclosed|unknown|not named)\b/i.test(s);
// shortCo leaves the "Co." of "Co., Ltd." and the "S." of "S.A.S."
const co = (s) => shortCo(s).replace(/(\s+(Co|S|S\.A)\.?)+$/, '').replace(/[\s,]+$/, '').trim();
const norm = (s) => co(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const poss = (s) => (/s$/.test(s) ? s + "'" : s + "'s");
const place = (c) => (c && !/^(unknown|global|international|various|worldwide)$/i.test(c) ? c : '');
export const ownerOf = (f) => co(String(f.owner || '').split(/\s*[,;]\s*/)[0]);

// the first contractor, when it is the one building or supplying (not an offtaker, buyer or the owner itself)
export function builderOf(f) {
  const con = co((f.contractors || '').split(', ')[0]);
  if (!con || unnamed(con) || norm(con) === norm(ownerOf(f))) return '';
  const role = f.contractorRole || '';
  if (NOT_BUILDER.test(role)) return '';
  return BUILDER.test(role) || /^(EPC|Shipyard)/.test(f.contractorLabel || '') ? con : '';
}
// a contract won now - not a delivery, construction start, offtake or financing that happens to sit at stage S5
export const isWin = (f) => !!builderOf(f) && (/^(Award|Study\/FEED|Equipment\/vessel order)$/.test(f.eventType || '') || (!f.eventType && String(f.stage || '').startsWith('S5')));
const isShip = (f) => artKey(f.sector, f.subsector, f.name, f.capacity) === 'ship' || f.eventType === 'Equipment/vessel order';
export const valueText = (f) => { const v = valueTile(f); return v ? v.big + (v.unit ? (v.unit === 'BN' ? 'bn' : v.unit === 'M' ? 'm' : ' ' + v.unit) : '') : ''; };

const shipWhat = (f) => { const c = String(f.capacity || '').replace(/\s+/g, ' ').trim(); return c.length <= 48 && /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/i.test(c) && /(carrier|tanker|vessel|ship|vlcc|bulker|ferr|fpso|fsru|rig)s?\b/i.test(c) ? c : ''; };
// "Saipem wins Offshore Manifold and Pipeline EPCI from Aramco"; value:true -> "Saipem wins US$650m Offshore ... from Aramco".
// Anything else than a contract won by a named builder -> the usual event headline (owner as subject).
export function whoTitle(f, { value = false } = {}) {
  if (!isWin(f)) return eventTitle(f);
  const con = builderOf(f), who = ownerOf(f), from = unnamed(who) ? '' : who;
  const what = eventWhat(f), val = value && valueText(f) ? valueText(f) + ' ' : '';
  if (f.eventType === 'Study/FEED') return `${con} picked for FEED on ${from ? poss(from) + ' ' : ''}${what}`;
  if (isShip(f)) return `${con} to build ${val}${shipWhat(f) || what}${from ? ' for ' + from : ''}`;
  return `${con} wins ${val}${what}${from ? ' from ' + from : ''}`;
}

const tagOf = (s) => {
  if (unnamed(s)) return '';
  const t = co(s).replace(/&/g, ' and ').split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => (w === w.toUpperCase() ? w : w[0].toUpperCase() + w.slice(1))).join('');
  return t.length >= 2 && t.length <= 28 ? t : '';
};
const dayText = (d) => (/^\d{4}-\d{2}-\d{2}/.test(d || '') ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  : /^\d{4}-\d{2}$/.test(d || '') ? new Date(d + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : String(d || ''));
const listOf = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
const pk = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 40);

// The same deal is often in the tracker twice under different names ("Two VLCC Tanker Newbuild Order" US$272m / "Advantage VLCC Newbuild
// Pair" US$262m, 2026-11-27): same owner word, or a value within 5 % in the same currency, counts as one deal.
const UNIT = { thousand: 1e3, million: 1e6, billion: 1e9 };
const amountOf = (x) => { const n = Number(x.value_amount ?? x.valueAmount), u = UNIT[x.value_unit ?? x.valueUnit]; return n > 0 && u ? n * u : 0; };
const curOf = (x) => String(x.value_currency ?? x.valueCurrency ?? '').replace(/^(\$|US\$)$/, 'USD').toUpperCase();
const ownerWord = (x) => norm(String(x.owner || '').split(/\s*[,;]\s*/)[0]).split(' ').find((w) => w.length >= 4 && !/^(the|unnamed|undisclosed|unknown|consortium)$/.test(w)) || '';
export function sameDeal(a, b) {
  if (pk(a.project_name ?? a.name) === pk(b.project_name ?? b.name)) return true;
  const oa = ownerWord(a), ob = ownerWord(b);
  if (oa && oa === ob) return true;
  const va = amountOf(a), vb = amountOf(b);
  return !!(va && vb && curOf(a) === curOf(b) && Math.abs(va - vb) / Math.max(va, vb) < 0.05);
}
// the builder's other projects in our tracker (rows = last 90 days, verified), newest first, one row per deal
export function otherWins(f, rows) {
  const con = builderOf(f); if (!con || !rows?.length) return [];
  const k = norm(con), out = [], me = { project_name: f.name, owner: f.owner, value_amount: f.valueAmount, value_unit: f.valueUnit, value_currency: f.valueCurrency };
  for (const r of [...rows].sort((a, b) => String(b.report_date).localeCompare(String(a.report_date)))) {
    let a = r.contractors; if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = []; } }
    const hit = (Array.isArray(a) ? a : []).some((x) => { const n = norm(typeof x === 'string' ? x : x?.name); return n && (n === k || (k.length >= 5 && n.length >= 5 && (n.startsWith(k) || k.startsWith(n)))); });
    if (hit && !sameDeal(r, me) && !out.some((o) => sameDeal(o, r))) out.push(r);
  }
  return out;
}

// named bidders of an open tender: from the tracker row, else from the checked research brief
const CLS_ORDER = ['builder', 'owner', 'partner', 'feed', 'licensor', 'money', 'offtaker', 'other'];
export const raceBidders = (f) => { if (Array.isArray(f.bidders) && f.bidders.length >= 2) return f.bidders; const b = /^S5/.test(String(f.stage || '')) ? [] : (f.brief?.parties || []).filter((p) => p.cls === 'bidder').map((p) => p.company); return b.length >= 2 ? b.slice(0, 5) : []; };
// post blocks (render.mjs joins them with blank lines and adds the photo credit and the Project Alerts line before the hashtags)
// 2026-12-04 owner (a Gulf BD VP's "$8bn. Abu Dhabi's next big gas plant has three teams in the race." post, "你要模仿下"): number first,
// very short lines, arrow lists under three small headings (Who Is In / The Details / Bottom Line), a question for the reader, a repost
// line, a follow line. One source line at the end instead of a source in brackets on every fact.
const THE = /^(United|Netherlands|Philippines|UAE|UK|US|USA|Democratic|Czech|Dominican|Bahamas|Maldives|Gambia)\b/;
export function deepPostBlocks(f, { rows90 = [], source = '', flagPrefix = '' } = {}) {
  const win = isWin(f), con = win ? builderOf(f) : '', who = ownerOf(f), where = place(f.country), ship = isShip(f);
  const src = source || f.source || 'public reports', reported = dayText(f.reportDate), val = valueText(f), what = eventWhat(f);
  const fin = (f.financing || '').split(', ').filter(Boolean).map(co);
  const others = otherWins(f, rows90);
  const nB = win ? 0 : raceBidders(f).length;
  const head = `${flagPrefix ? flagPrefix + ' ' : ''}${val ? val + '. ' : ''}${nB >= 2 ? `${nB} bidders are in the race for ${ownerOf(f) && !unnamed(ownerOf(f)) ? poss(ownerOf(f)) + ' ' : 'the '}${eventWhat(f)}` : whoTitle(f)}.`.trim()
    + (con && others.length ? `\nAnd ${con} now has ${others.length + 1} projects in our tracker in 90 days.` : '');
  const ev = win ? (ship ? 'order' : f.eventType === 'Study/FEED' ? 'FEED award' : 'award') : String(f.eventType || 'news').toLowerCase().replace(/\/.*$/, '').replace(/^other$/, 'news');
  const capNew = f.capacity && f.capacity.length <= 90 && !head.includes(f.capacity) ? f.capacity : '';   // not twice when the headline already says it
  const lead = `${reported ? 'On ' + reported + ' the ' + ev + ' was reported' : 'The ' + ev + ' is reported'}${capNew ? ': ' + capNew : ' by ' + src}.`;

  const c0 = co((f.contractors || '').split(', ')[0]), role = String(f.contractorRole || '').replace(/\s*\(.*\)$/, '');
  const whoIn = [], bidders = raceBidders(f), race = !win && bidders.length >= 2;
  const bp = (f.brief?.parties || []).filter((p) => !(race && p.cls === 'bidder'));
  if (win) whoIn.push(`→ ${ship ? 'Shipyard' : f.eventType === 'Study/FEED' ? 'FEED' : 'Contractor'}: ${con}`);
  if (!unnamed(who)) whoIn.push(`→ ${win ? 'Client' : 'Owner'}: ${who}${where ? ' (' + where + ')' : ''}`);
  if (!win && !race && c0 && !unnamed(c0) && norm(c0) !== norm(who)) whoIn.push(`→ ${role && role.length <= 30 ? role[0].toUpperCase() + role.slice(1) : 'Also named'}: ${c0}`);
  if (fin.length) whoIn.push(`→ Money: ${listOf(fin.map((x) => x.replace(/\s+(financing|funding|loans?)$/i, '')))}`);
  if (con && others.length) {
    const eg = others.slice(0, 2).map((r) => { const n = String(r.project_name).replace(/\s+/g, ' ').trim(), c = place(r.country); return c && !n.includes(c) ? `${n} (${c})` : n; });
    whoIn.push(`→ ${poss(con)} other work in our tracker: ${listOf(eg)}`);
  }

  // the research brief names more companies than the tracker row: each with its role and, when the sources state it, a share or scope
  if (bp.length >= 3) {
    const have = whoIn.join(' ').toLowerCase();
    for (const p of [...bp].sort((a, b) => CLS_ORDER.indexOf(a.cls) - CLS_ORDER.indexOf(b.cls)).slice(0, 7)) if (!have.includes(p.company.toLowerCase())) whoIn.push(`→ ${p.company}: ${p.role}${p.note ? ', ' + p.note : ''}`);
  }
  const details = [];
  for (const x of (f.brief?.packages || []).filter((x) => x.status !== 'awarded').slice(0, 3)) details.push(`→ ${x.package}: ${x.status}${x.date ? ', ' + x.date : ''}`);
  for (const x of (f.brief?.next || []).slice(0, 2)) details.push(`→ ${x.when}: ${x.what}`);
  let kd = f.keyDates; if (typeof kd === 'string') { try { kd = JSON.parse(kd); } catch { kd = []; } }
  for (const x of (Array.isArray(kd) ? kd : []).filter((x) => /^\d{4}/.test(x?.date || '') && x?.label).sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(0, 3))
    details.push(`→ ${dayText(x.date)}: ${String(x.label).replace(/\s+/g, ' ').trim()}`);
  const ref = refFor(f);
  if (ref && !(f.brief?.packages || []).length) details.push(`→ Biggest packages on a ${ref.label.replace(/\s*\(.*\)$/, '').toLowerCase()}, typically: ${listOf(ref.packages.slice(0, 3).map((p) => `${p.name.toLowerCase()} (about ${p.share}%)`))}.`);

  const bottom = [race ? 'No award yet.' : soWhat(f)];
  if (race) bottom.push('Vendor lists form now, before the award: bidders ask suppliers for quotes at this stage.');
  if (win) bottom.push(`Vendor lists form now. The one to get on is ${poss(con)}${unnamed(who) ? '' : ', not only ' + poss(who)}.`);

  const ask = win ? (f.eventType === 'Study/FEED' ? 'who wins the EPC after this FEED?' : ship ? 'which yard takes the next order like this?' : `which suppliers will ${con} bring in?`)
    : race ? 'which team wins it?' : /^S[1-4]/.test(String(f.stage || '')) ? `who will build ${what}?` : 'what gets bought next on this one?';
  const repost = win ? `♻️ Repost if your team sells to ${ship ? 'shipyards' : 'EPC contractors'}.`
    : where ? `♻️ Repost if your team bids in ${THE.test(where) ? 'the ' : ''}${where}.` : '♻️ Repost if your team bids on work like this.';

  const tags = [...new Set([tagOf(con), tagOf(who), tagOf(where)].filter(Boolean))].slice(0, 3);
  return [head, lead, race ? ['Who Bid', ...bidders.map((b) => '→ ' + b + ((x) => (x?.note ? ` (${x.note})` : ''))((f.brief?.parties || []).find((p) => p.company === b)))].join('\n') : '', whoIn.length ? ['Who Is In', ...whoIn].join('\n') : '', details.length ? ['The Details', ...details].join('\n') : '', ['Bottom Line', ...bottom].join('\n'),
    `Your Turn: ${ask}`, `${repost}\n✅ Follow this page: project awards and tenders every day.`,
    `Source: ${src}${reported ? ', ' + reported : ''}${f.brief ? `; World Trade Pro research brief (${f.brief.pages} public source pages read)` : ''}. Counts: World Trade Pro project tracker.`, tags.map((t) => '#' + t).join(' ')].filter(Boolean);
}
