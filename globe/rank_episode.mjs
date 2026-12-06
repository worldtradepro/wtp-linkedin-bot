// "The week's biggest <industry> deals": one ranking IMAGE a day for the main LinkedIn page (owner 2026-12-05: "按照行业分，每周3大项目",
// "不同的行业人关注的不一样"; the fly-to globe video carried too little for its length; the image got "非常棒"; "直接上线").
// Standard agreed 2026-12-05 after counting 28 days of real rows (7 days is too short for most industries):
//  - one group per day, in rotation: nine industry groups (thin subsectors merged) and, owner 2026-12-05 ("按地区也可以考虑，中东、欧洲、非洲"),
//    five region groups placed between them (GROUPS below). No India rows (owner 2026-12-05);
//  - the window widens until three deals pass the web check: 7 days, then 14, then 30. The card says which;
//  - a card is made only when at least two of its three deals are on no recent card (its own last one or another group's);
//  - a group that cannot fill three checked rows in 30 days is skipped and the next group is tried.
// Every deal is checked against its sources by Claude (same check as the globe video, project_episode.mjs) before it may be printed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EVENTS, STOP, PROMPT, askClaude, cardOk, usd, bigUsd } from './project_episode.mjs';
const H = path.dirname(fileURLToPath(import.meta.url));

// 2026-12-06 the rank card stopped on "CONTRACT AWARDED · GREECE · DODECANESE, ...": the model ignores "max 30 characters", so the
// place is cut here - first part of each side of the dot, at most 30 characters, whole words
const shortWhere = (w) => { const p = String(w || '').toUpperCase().replace(/DEMOCRATIC REPUBLIC OF (THE )?CONGO/, 'DR CONGO').split(/\s*·\s*/).map((x) => x.split(/\s*[,;(\/]\s*/)[0].trim()).filter(Boolean);
  let s = p.slice(0, 2).join(' · '); if (s.length > 30) s = p[0]; if (s.length > 30) s = s.slice(0, 30).replace(/\s+\S*$/, ''); return s; };
export const GROUPS = [
  { key: 'power', label: 'Power', subs: ['Power & Transmission', 'Hydropower', 'Geothermal'], accent: '#ffd23f', tags: '#power #transmission #EPC' },
  { key: 'ship', label: 'Shipbuilding', subs: ['Shipyard & Fleet'], accent: '#4fc3f7', tags: '#shipbuilding #shipping #maritime' },
  { key: 'mideast', label: 'Middle East', cap: 'Middle East', regions: ['Middle East'], accent: '#ffc857', tags: '#MiddleEast #projects #EPC' },
  { key: 'oilgas', label: 'Oil & gas', subs: ['Oil & Gas', 'Pipelines & Storage'], accent: '#ff9d2e', tags: '#oilandgas #energy #EPC' },
  { key: 'datacenter', label: 'Data centre', subs: ['Data Centers'], accent: '#b39dff', tags: '#datacenters #infrastructure #construction' },
  { key: 'europe', label: 'Europe', cap: 'Europe', regions: ['Europe'], accent: '#7fb2ff', tags: '#Europe #projects #infrastructure' },
  { key: 'refining', label: 'Downstream', cap: 'downstream (refining and chemicals)', subs: ['Refining & Petrochemicals', 'Fertilizer Plants'], accent: '#ff6b5e', tags: '#refining #petrochemicals #EPC' },
  { key: 'lng', label: 'LNG', subs: ['LNG'], accent: '#ff8a3d', tags: '#LNG #energy #EPC' },
  { key: 'africa', label: 'Africa', cap: 'Africa', regions: ['Africa'], accent: '#ff9d5c', tags: '#Africa #projects #infrastructure' },
  { key: 'clean', label: 'Clean energy', subs: ['Solar', 'Wind', 'Battery Storage', 'Hydrogen & Ammonia', 'Renewables', 'Wind and Solar'], accent: '#5fe08a', tags: '#renewables #solar #wind' },
  { key: 'mining', label: 'Mining', subs: ['Mine Development', 'Processing & Smelting', 'Critical Minerals'], accent: '#e0b070', tags: '#mining #metals #projects' },
  { key: 'americas', label: 'Americas', cap: 'Americas', regions: ['Americas'], accent: '#6fd3a8', tags: '#Americas #projects #EPC' },
  { key: 'transport', label: 'Transport', subs: ['Rail & Inland Transport', 'Ports & Terminals', 'Roads & Highways'], accent: '#4dd0c8', tags: '#rail #ports #infrastructure' },
  { key: 'asia', label: 'Asia Pacific', cap: 'Asia Pacific', regions: ['Asia Pacific'], accent: '#f58fb0', tags: '#AsiaPacific #projects #EPC' },
];
const WINDOWS = [[7, "This week's", 'Week to'], [14, "Last 2 weeks'", '2 weeks to'], [30, "This month's", 'Month to']];
const MAX_CHECKS = 20;     // web checks per run, all groups together (each takes a few minutes)
const PER_WINDOW = 12;     // biggest candidates looked at in one window

const words = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));
const sameName = (a, b) => { const A = words(a), B = words(b); const inter = [...A].filter((w) => B.has(w)).length; return inter >= 2 || (inter >= 1 && Math.min(A.size, B.size) <= 1); };
const sameItem = (a, b) => {
  if (a.dup_of && String(a.dup_of) === String(b.id)) return true;
  const A = words(a.project_name), B = words(b.project_name), inter = [...A].filter((w) => B.has(w)).length;
  const sameMoney = Math.abs(usd(a) - usd(b)) <= 0.02 * Math.max(usd(a), usd(b));
  return (sameMoney && inter >= 1) || (inter >= 2 && inter >= 0.6 * Math.min(A.size, B.size));
};

// state: { rankIndex, rankShown: { <group>: [names of the last three shown] } }; check = (item, today, days) => card fields (injectable for tests)
export async function rankEpisode({ items, today, state = {}, log = console.log, check = (it, t, d) => askClaude(PROMPT(it, t, d)) }) {
  const start = ((state.rankIndex || 0) % GROUPS.length + GROUPS.length) % GROUPS.length;
  const seen = new Map(), checked = [];
  let checks = 0;
  for (let n = 0; n < GROUPS.length; n++) {
    const idx = (start + n) % GROUPS.length, g = GROUPS[idx], last = Object.values(state.rankShown || {}).flat();   // every card's last three: a region card must not repeat an industry card
    const pool = items.filter((i) => (g.regions ? g.regions.includes(i.region) : g.subs.includes(i.subsector)) && i.country !== 'India' && EVENTS.has(i.event_type) && !i.dup_of && usd(i) >= 20e6);
    for (const [days, lead, kick] of WINDOWS) {
      const from = new Date(Date.parse(today + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
      const cand = pool.filter((i) => i.report_date >= from && i.report_date <= today).sort((a, b) => usd(b) - usd(a)).slice(0, PER_WINDOW);
      log(`${g.key} ${days}d: ${cand.length} candidates`);
      if (cand.length < 3) continue;
      // no web checks spent on a group whose biggest three were just shown
      if (last.length && cand.slice(0, 3).filter((i) => !last.some((n) => sameName(n, i.project_name))).length < 2) { log(`  ${g.key}: its biggest deals are on a recent card - next group`); break; }
      const picks = [], taken = [], per = {};
      for (const it of cand) {
        if (picks.length === 3) break;
        if (taken.some((t) => sameItem(it, t))) continue;
        if ((per[it.country] || 0) >= 2) continue;
        let v = seen.get(it.id);
        if (!v) {
          if (checks >= MAX_CHECKS) { log('  check budget used up'); break; }
          checks++; v = await check(it, today, days + 3); seen.set(it.id, v);
          const good = cardOk(v);
          checked.push({ id: it.id, group: g.key, name: it.project_name, feed_usd: Math.round(usd(it)), ok: good, reason: v.reason || v.trouble || 'card fields out of bounds', sources: v.sources || [] });
          log(`  ${good ? 'OK  ' : 'DROP'} ${it.project_name} :: ${String(v.reason || v.trouble || 'card fields out of bounds').slice(0, 140)}`);
        }
        if (!cardOk(v) || !bigUsd(v.big)) continue;
        if (picks.some((p) => sameName(p.name, v.name) || (Math.abs(p.lat - v.lat) < 3 && Math.abs(p.lng - v.lng) < 3 && p.big === v.big))) { taken.push(it); continue; }
        picks.push({ ...v, id: it.id, country: it.country }); taken.push(it); per[it.country] = (per[it.country] || 0) + 1;
      }
      if (picks.length < 3) { if (checks >= MAX_CHECKS) break; continue; }
      const fresh = picks.filter((p) => !last.some((n) => sameName(n, p.name))).length;
      if (last.length && fresh < 2) { log(`  ${g.key}: only ${fresh} deal(s) not on a recent card - next group`); break; }
      const rows = picks.sort((a, b) => bigUsd(b.big) - bigUsd(a.big)).map((p, i) => ({ rank: i + 1, name: p.name, where: shortWhere(p.where), chip: p.chip, big: p.big, what: p.what, next: p.next, _cap: p.caption_line }));
      const d = new Date(today + 'T12:00:00Z'), dShort = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
      const medals = ['🥇', '🥈', '🥉'];
      const caption = [
        `${rows[0].big}. ${lead} biggest ${g.cap || (g.label === 'LNG' ? 'LNG' : g.label.toLowerCase())} deal on our project list.`,
        '',
        `Top 3, ${kick.toLowerCase()} ${dShort}:`,
        '',
        ...rows.map((r, i) => `${medals[i]} ${r._cap}`),
        '',
        'Ranked by the money figure published for each deal. Each one checked against its source.',
        '',
        'Your Turn: which of the three would you chase first?',
        '',
        '♻️ Repost to help someone who sells into these projects.',
        '✅ Follow this page: project awards and tenders every day.',
        '',
        g.tags,
      ].join('\n');
      return { group: g, groupIndex: idx, days, lead, week: `${kick} ${dShort} ${today.slice(0, 4)}`, rows: rows.map(({ _cap, ...r }) => r), caption, checked };
    }
    if (checks >= MAX_CHECKS) break;
  }
  return { skip: checks >= MAX_CHECKS ? `no group filled three checked rows within ${MAX_CHECKS} checks` : 'no group has three checked deals in 30 days', checked };
}

// a photo we may put text on (rank/photos/<group>-N.jpg: CC0 / public domain only, see rank/photos/credits.json); '' = plain dark card
export function photoFor(key, turn = 0) {
  const dir = path.join(H, '..', 'rank', 'photos');
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith(key + '-') && /\.jpe?g$/i.test(f)).sort() : [];
  return files.length ? 'data:image/jpeg;base64,' + fs.readFileSync(path.join(dir, files[turn % files.length])).toString('base64') : '';
}
