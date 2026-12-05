// WHO MAKES IT? episode from globe/supplier_counts.json (counts only, our list): 5 places with the most MAKERS of one category.
// Rules (2026-12-03): rank by makers (kind Manufacturer), a place counts only when makers are at least half of its companies and 15+,
// at most 2 places per country, flight order west -> east. Every number on screen says "on our list", never "in the world".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const H = path.dirname(fileURLToPath(import.meta.url));
const fmt = (n) => n.toLocaleString('en-US');
const UPPER = (s) => s.toUpperCase();
// short words for the opening title (the full label wraps to four lines)
const SHORT = { 'Pipes, fittings and flanges': 'pipe fittings', 'Valves and actuators': 'valves', 'Pumps and compressors': 'pumps',
  'Transformers and reactors': 'transformers', 'Cables and wires': 'power cables', 'Solar modules, inverters and parts': 'solar panels',
  'Energy storage and batteries': 'battery storage', 'Explosion-proof (Ex) equipment': 'Ex equipment', 'Instruments and automation': 'instruments',
  'Castings, forgings and fasteners': 'forgings', 'Port, lifting and conveying equipment': 'cranes', 'Drilling, wellhead and downhole': 'wellheads',
  'Marine equipment': 'ship equipment', 'Boilers and turbines': 'boilers', 'Pressure vessels and reactors': 'pressure vessels', 'Hydrogen and CCUS': 'hydrogen equipment' };
const THE = { 'United States': 'The US', 'United Kingdom': 'The UK', Netherlands: 'The Netherlands' };

export function supplierEpisode(cat, no) {
  const all = JSON.parse(fs.readFileSync(path.join(H, 'supplier_counts.json'), 'utf8')).categories;
  const C = all[cat];
  if (!C) throw new Error('unknown category ' + cat);
  const ok = C.units.filter((u) => u.makers >= 15 && u.makers >= 0.5 * u.n).sort((a, b) => b.makers - a.makers);
  const picks = [], per = {};
  for (const u of ok) {
    if ((per[u.country] || 0) >= 2) continue;
    picks.push(u); per[u.country] = (per[u.country] || 0) + 1;
    if (picks.length === 5) break;
  }
  if (picks.length < 5) throw new Error(`${cat}: only ${picks.length} places pass the rules`);
  // country totals by makers -> the hook's second line
  const cm = {};
  for (const u of C.units) cm[u.country] = u.countryTotal.makers;
  const ranked = Object.entries(cm).sort((a, b) => b[1] - a[1]);
  const china = cm.China || 0, share = china / C.makers;
  const line2 = ranked[0][0] !== 'China' ? `${THE[ranked[0][0]] || ranked[0][0]} leads our list.` : share >= 0.5 ? 'Mostly China. But where?' : 'Not only China.';
  const cards = picks.map((u) => {
    let next;
    if (u.kind === 'province') next = `China in total: ${fmt(u.countryTotal.n)} on our list`;
    else if (u.kind === 'city') next = `${u.country} in total: ${fmt(u.countryTotal.n)} · ${fmt(u.countryTotal.makers)} makers`;
    else if (u.topCity) next = `Most listed city: ${u.topCity.replace(/,.*$/, '')}`;
    else if (u.big >= 5) next = `${fmt(u.big)} of them are large companies`;
    else next = `${Math.round((100 * u.n) / C.total)}% of all ${C.label} on our list`;
    return { lat: u.lat, lng: u.lng, chip: 'MAKERS HERE', chipClass: 'go', where: UPPER(u.kind === 'country' ? u.country : u.country),
      name: u.label, big: fmt(u.n), what: `companies, ${fmt(u.makers)} of them makers.`, next, _u: u };
  }).sort((a, b) => a.lng - b.lng);
  const label = C.label;
  const cap = label.charAt(0).toUpperCase() + label.slice(1);
  const script = {
    series: 'WHO MAKES IT?', episode: no, style: 'paper', accent: '#B3251D', dateLabel: UPPER(label).slice(0, 28),
    title: `Who makes ${SHORT[cat] || label}?<br><span class="y">${line2}</span>`,
    introSub: `<b>${fmt(C.total)} companies</b> in ${C.countries} countries on our list.`, subIn: 0.4,
    outroTitle: 'Pick an industry<br><span class="y">and a country.</span>',
    outroSub: '<b>Free supplier search:</b> worldtradepro.com/suppliers',
    picks: cards.map(({ _u, ...c }) => c),
    _source: `supplier_counts.json, category "${cat}"`,
  };
  const dots = { dots: C.units.map((u) => ({ lat: u.lat, lng: u.lng, n: u.n, r: Math.round(Math.min(2.2, 0.25 + 0.1 * Math.sqrt(u.n)) * 100) / 100 })) };
  const caption = [
    `WHO MAKES IT? No. ${String(no).padStart(3, '0')} · ${cap}`,
    '',
    `${cap}: ${fmt(C.total)} companies in ${C.countries} countries on the World Trade Pro supplier list. Where the makers are:`,
    '',
    ...cards.map((c) => `• ${c.name}${c._u.kind === 'country' ? '' : ', ' + c._u.country}: ${c.big} companies, ${fmt(c._u.makers)} of them makers.`),
    '',
    'Counts are from our own list, not the whole market. You can search it free by industry, country and company type.',
    '',
    '#suppliers #procurement #sourcing #manufacturing',
  ].join('\n');
  return { script, dots, caption };
}
