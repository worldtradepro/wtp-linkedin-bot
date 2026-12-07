// Which layout the main page's 09:00 deep card uses, and its content (owner 2026-12-06: "按这个接进去").
// One card a day. The layout follows the stage the day's project is at, not a rota:
//   teams       open tender, named bidders            -> the who-will-build card (bench_card.mjs, race)
//   moneysteps  approved / funded, nothing let yet    -> money steps with amounts
//   shares      stake sale / new owner                -> shareholding bars
//   timeline    a dated deadline in the next 14 days  -> dated steps + countdown
//   lowbids     tender cancelled / re-tendered        -> last round's bids
//   award       contract won                          -> the who-builds card (bench_card.mjs)
// When several projects qualify the same day, the order above wins (the benchmark account's likes: open race 600-700, approved-no-EPC
// 361, new owner 219, countdown 193, re-tender 153, award 74); the same layout is not used two days running (pick_official.mjs).
// Everything printed comes from the tracker fields or the checked research brief (brief_facts.mjs: a company, and the figures in its
// note, are kept only when the brief's own source pages contain them). Missing data -> null -> the usual card. Nothing is guessed.
import { isoOf } from './common.mjs';
import { builderOf, ownerOf, valueText, isWin } from './deep_post.mjs';
import { eventWhat, soWhat, shortCo } from './fact_card.mjs';
import { biddersOf, accentFor } from './bench_card.mjs';
import { cardHtml } from './deep_layouts_draw.mjs';

export const PRIORITY = { teams: 1, moneysteps: 2, shares: 3, timeline: 4, lowbids: 5, award: 6 };
const day = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayShort = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const isoDay = (s) => { const t = String(s || '').trim(); if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t; if (!/\d{1,2}\s+[A-Za-z]{3,}\s+\d{4}/.test(t)) return ''; const x = Date.parse(t + ' UTC'); return Number.isNaN(x) ? '' : new Date(x).toISOString().slice(0, 10); };
const MONEY = /(US\$|\$|€|£|¥|EUR|USD|GBP|CNY|RMB|SAR|AED|QAR|KWD|JPY|AUD|CAD)\s?(\d[\d,.]*)\s?(bn|billion|m|million|mn)?\b/i;
const toNum = (m) => { const n = parseFloat(m[2].replace(/,/g, '')); const u = (m[3] || '').toLowerCase(); return u.startsWith('b') ? n * 1000 : n; };   // in millions of the stated currency
const moneyOf = (s) => { const m = String(s || '').match(MONEY); return m ? { text: m[0].replace(/\s+/g, ' ').replace(/billion/i, 'bn').replace(/million|mn/i, 'm').replace(/\s(?=bn|m\b)/, ''), num: toNum(m), cur: m[1].toUpperCase() } : null; };
const pctOf = (s) => { const m = String(s || '').match(/(\d{1,3}(?:\.\d+)?)\s?%/); return m ? parseFloat(m[1]) : null; };
const parts = (f) => f.brief?.parties || [];
const short = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…');
const what = (f) => { const o = ownerOf(f), w = eventWhat(f).replace(/ /g, ' '); return short(o && w.toLowerCase().startsWith(o.toLowerCase() + ' ') ? w.slice(o.length + 1) : w, 46); };
const name = (f) => short(String(f.name || what(f)).replace(/\s+/g, ' ').replace(/\s+project$/i, '').trim(), 44);

// dated steps of the project: tracker key dates + the brief's next steps that carry a full date
function steps(f) {
  let kd = f.keyDates; if (typeof kd === 'string') { try { kd = JSON.parse(kd); } catch { kd = []; } }
  const out = [];
  for (const x of Array.isArray(kd) ? kd : []) { const d = isoDay(x?.date); if (d && x?.label) out.push({ d, text: String(x.label).replace(/\s*\(.*$/, '').replace(/\s+/g, ' ').trim() }); }
  for (const x of f.brief?.next || []) { const d = isoDay(x.when); if (d && !out.some((o) => o.d === d)) out.push({ d, text: x.what }); }
  return out.sort((a, b) => a.d.localeCompare(b.d));
}

// which layout the facts support; null = none of the new ones (the who-builds card then decides: race or award)
export function layoutKind(f, today) {
  if (biddersOf(f).length) return 'teams';
  const money = parts(f).filter((p) => p.cls === 'money' && moneyOf(p.note));
  if (/^(FID|Financing|Permit\/Approval)$/.test(f.eventType || '') && !builderOf(f) && money.length + (valueText(f) ? 1 : 0) >= 2) return 'moneysteps';
  const holders = parts(f).filter((p) => /owner|partner/.test(p.cls) && pctOf(p.note) != null);
  const sum = holders.reduce((a, p) => a + pctOf(p.note), 0);
  if (holders.length >= 2 && sum <= 100.5) return 'shares';
  const st = steps(f), soon = st.find((s) => s.d >= today && (Date.parse(s.d) - Date.parse(today)) / 864e5 <= 14);
  if (soon && st.length >= 3) return 'timeline';
  const lows = parts(f).filter((p) => p.cls === 'bidder' && moneyOf(p.note));
  if (lows.length >= 2 && parts(f).some((p) => /cancel|re-?tender|re-?bid/i.test(p.note + ' ' + p.role))) return 'lowbids';
  return isWin(f) ? 'award' : null;
}

const kp = (n, l) => (n ? { n: String(n), l } : null);
const firstNum = (s) => { const m = String(s || '').match(/^\s*([\d,.]+\s?(?:[A-Za-z³/]+(?:\s?[A-Za-z³/]+)?)?)/); return m && m[1].length <= 12 ? m[1].trim() : ''; };

// the card spec for a new layout, or null when the facts do not fill it (then the usual card is drawn)
export function layoutSpec(f, kind, { today, photo = '', photoCredit = '' } = {}) {
  if (!['moneysteps', 'shares', 'timeline', 'lowbids'].includes(kind)) return null;
  const iso = isoOf(f.country), val = valueText(f), owner = ownerOf(f);
  const base = { accent: accentFor(f), photo: photo ? { src: photo, credit: photoCredit, pos: '50% 50%' } : null, flags: iso ? [{ iso, name: String(f.country).toUpperCase() }] : [],
    bottom: soWhat(f), cta: 'projects like this for your product, by e-mail',
    sources: `${f.source || 'public reports'}, ${day(f.reportDate)}${f.brief ? `; World Trade Pro research brief, ${day(f.brief.date)} (${f.brief.pages} source pages read)` : ''}.` };
  const cap = firstNum(f.capacity);
  if (kind === 'moneysteps') {
    const rows = [];
    if (val) rows.push({ label: 'Project cost', date: day(f.reportDate), status: 'Reported', value: val, num: moneyOf('$' + val)?.num || 0 });
    for (const p of parts(f).filter((p) => p.cls === 'money')) { const m = moneyOf(p.note); if (m) rows.push({ label: short(p.company, 30), date: short(p.role, 22), status: 'Lender', value: m.text, num: m.num }); }
    if (rows.length < 2 || rows.some((r) => !r.num)) return null;
    const lead = parts(f).filter((p) => /licensor|feed|owner/.test(p.cls)).slice(0, 2).map((p) => ({ k: p.role || p.cls, v: short(p.company, 34) }));
    return { ...base, kicker: `${f.sector || 'Project'} · funded, nothing let yet`, head: `${name(f)}: **${val || rows[1].value}** in place. EPC next.`,
      sub: [f.country, `${f.eventType} reported ${day(f.reportDate)}`, 'no main contract let yet'].filter(Boolean).join(' · '),
      middle: { type: 'moneysteps', title: 'Where the money comes from', note: `As reported ${day(f.reportDate)}`, rows: rows.slice(0, 5), parties: lead },
      kpis: [kp(val, 'project cost'), kp(cap, 'capacity'), kp(String(rows.length - (val ? 1 : 0)), 'lenders named')].filter(Boolean) };
  }
  if (kind === 'shares') {
    const holders = parts(f).filter((p) => /owner|partner/.test(p.cls) && pctOf(p.note) != null).sort((a, b) => pctOf(b.note) - pctOf(a.note)).slice(0, 6);
    const others = parts(f).filter((p) => /builder|feed|money|licensor/.test(p.cls)).slice(0, 2).map((p) => ({ k: p.role || p.cls, v: short(p.company, 34) }));
    const top = holders[0];
    return { ...base, kicker: `${f.sector || 'Project'} · who owns it`, head: `${short(top.company, 26)} holds **${pctOf(top.note)}%** of ${name(f)}`,
      sub: [f.country, `${f.eventType || 'reported'} ${day(f.reportDate)}`, val ? `value ${val}` : ''].filter(Boolean).join(' · '),
      middle: { type: 'shares', title: 'Who owns it', note: `Research brief, ${day(f.brief.date)}`, rows: holders.map((p) => ({ name: short(p.company, 26), pct: pctOf(p.note) })), parties: others },
      kpis: [kp(`${pctOf(top.note)}%`, `largest holder: ${short(top.company, 18)}`), kp(val, 'project value'), kp(cap, 'capacity') || kp(String(holders.length), 'shareholders named')].filter(Boolean) };
  }
  if (kind === 'timeline') {
    const st = steps(f), soonI = st.findIndex((s) => s.d >= today);
    const pick = st.slice(Math.max(0, soonI - 3), soonI + 2);
    const soon = st[soonI], days = Math.round((Date.parse(soon.d) - Date.parse(today)) / 864e5);
    return { ...base, kicker: `${f.sector || 'Project'} · deadline`, head: `${name(f)}: **${short(soon.text, 30).toLowerCase()}** by ${dayShort(soon.d)}`,
      sub: [f.country, owner, val].filter(Boolean).join(' · '),
      middle: { type: 'timeline', title: 'Road to the next step', countdown: days === 0 ? 'TODAY' : `${days} DAY${days === 1 ? '' : 'S'} LEFT`,
        steps: pick.map((s) => ({ date: day(s.d), text: short(s.text, 44), now: s === soon })) },
      kpis: [kp(val, 'project value'), kp(cap, 'capacity'), kp(days === 0 ? 'Today' : `${days} day${days === 1 ? '' : 's'}`, 'to ' + short(soon.text, 30).toLowerCase()), kp(String(st.length), 'dated steps on record')].filter(Boolean).slice(0, 3),
      note: `Days counted from ${day(today)}.` };
  }
  if (kind === 'lowbids') {
    const lows = parts(f).filter((p) => p.cls === 'bidder' && moneyOf(p.note)).map((p) => ({ pkg: short(name(f), 24), bidder: short(p.company, 20), value: moneyOf(p.note).text, num: moneyOf(p.note).num })).sort((a, b) => a.num - b.num).slice(0, 5);
    return { ...base, kicker: `${f.sector || 'Project'} · back to tender`, head: `${name(f)}: **${lows[0].value}** lowest last time. Tender again.`,
      sub: [f.country, owner, `reported ${day(f.reportDate)}`].filter(Boolean).join(' · '),
      middle: { type: 'lowbids', title: 'Bids last time', note: `Research brief, ${day(f.brief.date)}`, heads: ['Package', 'Bidder', 'Bid'], rows: lows },
      kpis: [kp(lows[0].value, 'lowest bid'), kp(String(lows.length), 'bids named'), kp(val, 'project value') || kp(cap, 'capacity')].filter(Boolean) };
  }
  return null;
}

// true when the facts fill the layout (3 KPI tiles); the picker uses it before any photo is found
export const layoutOk = (f, kind, today) => { const s = layoutSpec(f, kind, { today }); return !!s && s.kpis.length >= 3; };

// the drawn card, or '' when the facts do not fill the layout or have fewer than 3 KPI tiles
export function layoutHtml(f, kind, opts) {
  const s = layoutSpec(f, kind, opts);
  if (!s || s.kpis.length < 3) return '';
  return cardHtml({ ...s, headSize: s.head.length <= 48 ? 62 : s.head.length <= 64 ? 56 : 50 });
}
