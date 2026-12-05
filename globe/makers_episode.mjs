// Buyer-side supply-chain post for the main LinkedIn page, as ONE ranking image a day (owner 2026-12-05: "品类 × 国家排名图";
// the WHO MAKES IT? globe video carried too little for its length). Same look as the project ranking (rank_card.mjs).
// Two angles take turns, all from globe/supplier_counts.json (counts only, our own list - every line says "on our list"):
//   category: "Who makes valves? Top 5 countries"      - the five countries with the most makers of one equipment group
//   country:  "What does Germany make most?"           - the five equipment groups with the most makers in one country
// A country gets its own card only with five groups of 15+ makers. India is in the country rankings (it is the data) but has no card
// of its own (owner 2026-12-05: no India examples).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const H = path.dirname(fileURLToPath(import.meta.url));
const fmt = (n) => n.toLocaleString('en-US');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const SHORT = { 'Pipes, fittings and flanges': 'pipe fittings', 'Valves and actuators': 'valves', 'Pumps and compressors': 'pumps',
  'Transformers and reactors': 'transformers', 'Cables and wires': 'power cables', 'Solar modules, inverters and parts': 'solar panels',
  'Energy storage and batteries': 'battery storage', 'Explosion-proof (Ex) equipment': 'Ex equipment', 'Instruments and automation': 'instruments',
  'Castings, forgings and fasteners': 'forgings', 'Port, lifting and conveying equipment': 'cranes', 'Drilling, wellhead and downhole': 'wellheads',
  'Marine equipment': 'ship equipment', 'Boilers and turbines': 'boilers', 'Pressure vessels and reactors': 'pressure vessels', 'Hydrogen and CCUS': 'hydrogen equipment' };
// photo group in rank/photos for each equipment group ('' = plain dark card)
export const PHOTO = { 'Pipes, fittings and flanges': 'oilgas', 'Valves and actuators': 'refining', 'Pumps and compressors': 'lng', 'Transformers and reactors': 'power',
  'Cables and wires': 'power', 'Solar modules, inverters and parts': 'clean', 'Energy storage and batteries': 'clean', 'Port, lifting and conveying equipment': 'transport',
  'Drilling, wellhead and downhole': 'oilgas', 'Marine equipment': 'ship', 'Boilers and turbines': 'power', 'Pressure vessels and reactors': 'refining', 'Hydrogen and CCUS': 'clean' };
const THE = { 'United States': 'the US', 'United Kingdom': 'the UK', Netherlands: 'the Netherlands', 'United Arab Emirates': 'the UAE' };
const ACC = ['#ffd23f', '#4fc3f7', '#ff9d2e', '#5fe08a', '#ff6b5e', '#b39dff', '#4dd0c8', '#e0b070'];
const MIN = 15;

// per category: countries with their totals, most makers first
function table(cats) {
  const all = JSON.parse(fs.readFileSync(path.join(H, 'supplier_counts.json'), 'utf8')).categories, T = {};
  for (const cat of cats) {
    const C = all[cat]; if (!C) continue;
    const by = {};
    for (const u of C.units) { const c = (by[u.country] ||= { country: u.country, n: u.countryTotal.n, makers: u.countryTotal.makers, units: [] }); c.units.push(u); }
    T[cat] = { C, rows: Object.values(by).sort((a, b) => b.makers - a.makers) };
  }
  return T;
}
const place = (c) => { const u = [...c.units].sort((a, b) => b.makers - a.makers)[0];
  if (u.kind === 'country') return u.topCity ? `most listed city: ${u.topCity.replace(/,.*$/, '')}` : '';
  return `most of them in ${u.label}`; };
const tail = (q, tags) => ['', 'Counts are from our own supplier list, not the whole market.', '', `Your Turn: ${q}`, '',
  '♻️ Repost to help someone who is looking for a supplier.', '✅ Follow this page: who makes what, and where, every day.', '', tags];
const medal = (i) => ['🥇', '🥈', '🥉', '4.', '5.'][i];

// index = the running number of this series (state/makers.json makersIndex); returns the first card from there that passes the rules
export function makersEpisode({ cats, index = 0 }) {
  const T = table(cats), list = Object.keys(T);
  const per = {};   // country -> [{cat, n, makers, rank}]
  for (const cat of list) T[cat].rows.forEach((r, i) => { if (r.makers >= MIN) (per[r.country] ||= []).push({ cat, n: r.n, makers: r.makers, rank: i + 1 }); });
  const countries = Object.entries(per).filter(([c, a]) => c !== 'India' && a.length >= 5).map(([c, a]) => [c, a.reduce((s, x) => s + x.makers, 0)]).sort((a, b) => b[1] - a[1]).map(([c]) => c);
  for (let k = 0; k < 2 * (list.length + countries.length); k++) {
    const i = index + k, half = Math.floor(i / 2);
    if (i % 2 === 0 || !countries.length) {
      const cat = list[half % list.length], { C, rows: all } = T[cat], top = all.filter((r) => r.makers >= MIN).slice(0, 5), short = SHORT[cat] || C.label;
      if (top.length < 5) continue;
      const rows = top.map((r, n) => ({ rank: n + 1, name: r.country, where: r.country, chip: `${Math.round((100 * r.makers) / C.makers)}% of the makers on our list`,
        big: fmt(r.makers), what: [`${fmt(r.n)} companies in all`, place(r)].filter(Boolean).join(' · '), next: '' }));
      const lead = THE[top[0].country] ? cap(THE[top[0].country]) : top[0].country;
      const caption = [`Who makes ${short}? ${lead} leads our supplier list with ${fmt(top[0].makers)} makers.`, '',
        `${cap(C.label)}: ${fmt(C.total)} companies in ${C.countries} countries on our list. The five countries with the most makers:`, '',
        ...rows.map((r, n) => `${medal(n)} ${r.name}: ${r.big} makers, ${fmt(top[n].n)} companies in all`),
        ...tail(`which country do you buy ${short} from?`, '#procurement #sourcing #suppliers')].join('\n');
      return { index: i, angle: 'category', key: cat, slug: short.replace(/[^a-z0-9]+/gi, '-').toLowerCase(), photo: PHOTO[cat] || '', accent: ACC[half % ACC.length], rows, caption,
        card: { title: ['Who makes', `${short}?`, 'Top 5 countries'], kicker: `Supplier list · ${fmt(C.total)} companies`, oneLabel: 'NO.1 · MAKERS',
          sub: `${cap(C.label)}: ${fmt(C.total)} companies in ${C.countries} countries on our supplier list. Ranked by the number of makers.` } };
    }
    const country = countries[half % countries.length], top = [...per[country]].sort((a, b) => b.makers - a.makers).slice(0, 5), name = THE[country] || country;
    const rows = top.map((r, n) => ({ rank: n + 1, name: cap(T[r.cat].C.label), where: country, chip: `No. ${r.rank} among countries on our list`,
      big: fmt(r.makers), what: `${fmt(r.n)} companies in all, ${fmt(r.makers)} of them makers`, next: '' }));
    const caption = [`What does ${name} make most? On our supplier list: ${rows[0].name.toLowerCase()}, with ${rows[0].big} makers.`, '',
      `The five equipment groups with the most makers in ${name}:`, '',
      ...rows.map((r, n) => `${medal(n)} ${r.name}: ${r.big} makers`),
      ...tail(`what do you buy from ${name}?`, '#procurement #sourcing #manufacturing')].join('\n');
    return { index: i, angle: 'country', key: country, slug: country.replace(/[^a-z0-9]+/gi, '-').toLowerCase(), photo: '', accent: ACC[half % ACC.length], rows, caption,
      card: { title: ['What does', name, 'make most?'], kicker: `Supplier list · ${country}`, oneLabel: 'NO.1 · MAKERS',
        sub: `${cap(name)} on our supplier list: the five equipment groups with the most makers.` } };
  }
  throw new Error('no supplier card passes the rules');
}
