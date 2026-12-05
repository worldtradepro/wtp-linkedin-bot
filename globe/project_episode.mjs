// DAILY PROJECT GLOBE episode: the 5 biggest "money moved" items of one list day, each checked against its sources by Claude
// (WebSearch / WebFetch, owner's subscription) before it may go on a card.
// Pick rules (2026-12-03): event = FID / award / construction start / equipment-vessel order / financing / offtake;
// value stated, ranked by USD; news at most 10 days old; max 2 per country; a pick that fails the check -> the next one.
// Why the check: on 2026-12-03, 3 of the top 8 feed items were wrong (a $6bn "award" was a framework estimate, a value was a
// pipeline estimate, a currency conversion was off).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const H = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(H, '..');
const MODEL = process.env.GLOBE_MODEL || 'claude-sonnet-5-5';
export const EVENTS = new Set(['Award', 'FID', 'Construction start', 'Equipment/vessel order', 'Financing', 'Offtake/Supply agreement']);
const FX = { USD: 1, EUR: 1.08, GBP: 1.27, AUD: 0.65, CAD: 0.73, NZD: 0.6, INR: 0.012, MYR: 0.22, JPY: 0.0067, CNY: 0.14, RMB: 0.14, KRW: 0.00075,
  BRL: 0.18, SAR: 0.27, AED: 0.27, QAR: 0.27, OMR: 2.6, KWD: 3.25, NOK: 0.093, SEK: 0.095, DKK: 0.145, CHF: 1.13, ZAR: 0.055, IDR: 0.000063,
  PHP: 0.017, THB: 0.029, VND: 0.000039, PLN: 0.25, TRY: 0.029, EGP: 0.02, NGN: 0.00065, MXN: 0.055, CLP: 0.00105, COP: 0.00025, PKR: 0.0036 };
const MULT = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12, m: 1e6, bn: 1e9 };
export const CHIPS = { 'FINAL GO-AHEAD': 'go', 'CONTRACT AWARDED': 'go', 'CONSTRUCTION STARTS': 'build', 'SHIP ORDER': 'order', 'EQUIPMENT ORDER': 'order',
  'BUYER SIGNED': 'money', 'FINANCING SIGNED': 'money' };
const fmt = (n) => n.toLocaleString('en-US');
export const STOP = new Set(['project', 'projects', 'the', 'and', 'for', 'new', 'phase', 'stage', 'plant', 'order', 'contract', 'contracts', 'award', 'awards']);

// the checked figure on a card ("$8.7bn", "$483m") in dollars, for a ranking
export const bigUsd = (s) => { const m = String(s || '').replace(/,/g, '').match(/\$\s*([\d.]+)\s*(trn|tn|bn|b|m|k)?/i); return m ? parseFloat(m[1]) * ({ trn: 1e12, tn: 1e12, bn: 1e9, b: 1e9, m: 1e6, k: 1e3 }[(m[2] || '').toLowerCase()] || 1) : 0; };
export function usd(it) {
  const a = parseFloat(it.value_amount), c = String(it.value_currency || '').toUpperCase().trim(), u = String(it.value_unit || '').toLowerCase().trim();
  if (!a || !FX[c] || !(u in MULT)) return 0;
  return a * MULT[u] * FX[c];
}
export function centroids() {
  const src = fs.readFileSync(path.join(ROOT, 'map', 'snippet_51.txt'), 'utf8');
  const out = {}, re = /'([^']+)'=>\[(-?[\d.]+),(-?[\d.]+)\]/g; let m;
  while ((m = re.exec(src))) out[m[1]] = [parseFloat(m[2]), parseFloat(m[3])];
  return out;
}

export const PROMPT = (it, today, days = 10) => `You check ONE capital-project news item for a short public post. Today is ${today}.
Open the source page below and, if it does not settle everything, search the web for the original announcement (company release,
filing, regulator, or two independent trade-press reports). Only facts stated by a source you opened count. Never use memory.

THE ITEM (from our own database, may contain mistakes):
${JSON.stringify({ name: it.project_name, country: it.country, event: it.event_type, stage: it.stage, value: [it.value_amount, it.value_unit, it.value_currency].join(' '),
  owner: it.owner, contractors: it.contractors, description: it.description, source: it.source_url }, null, 1)}

Decide "ok": true ONLY if ALL hold:
- the event really happened (or is officially set for a stated date within 7 days) and was first reported within the last ${days} days;
- it is one of: final investment decision, contract award, construction start / ground-breaking, equipment or vessel order,
  financing signed, or offtake / purchase agreement signed;
- a source states a money figure for THIS event or project. Say exactly what the figure covers (e.g. "Stage 1 cost", "over the
  project's life", "contract value", "financing commitment"). A pipeline estimate, a framework ceiling or a programme total
  that is not this event's figure => ok false.
If our item is wrong but the real event qualifies, set ok true and use the CORRECT facts.

Write the card in plain English (short words; readers are not native speakers):
- name: project name, max 32 characters
- where: "COUNTRY · REGION OR CITY" in capitals, max 30 characters
- big: the money figure as "$8.7bn" / "$483m" (USD; convert at today's rate, round sensibly), max 7 characters
- what: max 46 characters, completes the figure: e.g. "Stage 1 approved by BHP and Lundin Mining."
- next: max 58 characters, the next concrete step or key fact, with " · " between parts: e.g. "Build 2027–2030 · first copper in 2030"
- chip: one of ${Object.keys(CHIPS).join(' | ')}
- lat, lng: the site (or the nearest city), decimal degrees
- caption_line: one sentence for the post text, max 230 characters, with the figure and what it covers
- sector: one word (energy, mining, transport, water, digital, industry, shipping, other)

Reply with JSON only:
{"ok": true or false, "reason": "one line", "name": "", "where": "", "big": "", "what": "", "next": "", "chip": "", "lat": 0, "lng": 0,
 "caption_line": "", "sector": "", "sources": ["https://..."]}`;

export function askClaude(prompt) {
  const env = { ...process.env };
  if (env.CLAUDE_CODE_OAUTH_TOKEN) env.CLAUDE_CODE_OAUTH_TOKEN = env.CLAUDE_CODE_OAUTH_TOKEN.replace(/\s+/g, '');
  const r = spawnSync('claude', ['-p', 'Follow the instructions in the input; check on the web; reply with the JSON only.', '--model', MODEL,
    '--allowedTools', 'WebSearch', 'WebFetch', '--max-turns', '16', '--output-format', 'json'],
  { input: prompt, cwd: fs.mkdtempSync(path.join(os.tmpdir(), 'globe-')), env, encoding: 'utf8', timeout: 900000, maxBuffer: 1 << 26 });
  try {
    const last = JSON.parse(r.stdout.split('\n').filter((l) => l.trim()).pop());
    if (r.status !== 0 || last.is_error) return { trouble: String(last.subtype || last.result || r.status).slice(0, 120) };
    return JSON.parse((last.result || '').match(/\{[\s\S]*\}/)[0]);
  } catch (e) { return { trouble: 'no usable answer: ' + (r.stderr || '').slice(0, 120) }; }
}

export function cardOk(v) {
  const len = (s, n) => typeof s === 'string' && s.trim().length > 0 && s.length <= n;
  return v && v.ok === true && len(v.name, 34) && len(v.where, 32) && len(v.big, 8) && /\$/.test(v.big) && len(v.what, 50) && len(v.next, 62)
    && CHIPS[v.chip] && Number.isFinite(+v.lat) && Number.isFinite(+v.lng) && Math.abs(+v.lat) <= 85 && len(v.caption_line, 260);
}

export async function projectEpisode({ items, day, no, past = [], log = console.log }) {
  const today = new Date().toISOString().slice(0, 10);
  const dayItems = items.filter((i) => i.report_date === day);
  const cand = dayItems.filter((i) => EVENTS.has(i.event_type) && usd(i) >= 20e6).sort((a, b) => usd(b) - usd(a)).slice(0, 14);
  log(`${day}: ${dayItems.length} items, ${cand.length} candidates`);
  const picks = [], checked = [], per = {};
  // the feed often holds one event twice (e.g. "UTM FLNG Project" + "UTM Nigeria LNG Financing and Offtake", 2026-12-03)
  const words = (s) => new Set(String(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));
  const same = (a, b) => {
    if (a.dup_of && String(a.dup_of) === String(b.id)) return true;
    const A = words(a.project_name), B = words(b.project_name);
    const inter = [...A].filter((w) => B.has(w)).length;
    const sameMoney = Math.abs(usd(a) - usd(b)) <= 0.02 * Math.max(usd(a), usd(b));
    // the country field is not reliable (one UTM row said "Unknown"), so it is not required
    return (sameMoney && inter >= 1) || (inter >= 2 && inter >= 0.6 * Math.min(A.size, B.size));
  };
  const taken = [];
  // owner 2026-12-04: never show a project again that an earlier episode already showed (Argentina LNG came back in a test)
  const shownBefore = (it) => past.some((n) => { const A = words(it.project_name), B = words(n); const inter = [...A].filter((w) => B.has(w)).length; return inter >= 2 || (inter >= 1 && Math.min(A.size, B.size) <= 1); });
  for (const it of cand) {
    if (picks.length === 5) break;
    if (it.dup_of) continue;
    if (shownBefore(it)) { checked.push({ id: it.id, name: it.project_name, skip: 'shown in an earlier episode' }); continue; }
    if (taken.some((t) => same(it, t))) { checked.push({ id: it.id, name: it.project_name, skip: 'same event as a card already made' }); continue; }
    if ((per[it.country] || 0) >= 2) { checked.push({ id: it.id, name: it.project_name, skip: 'country already twice' }); continue; }
    const v = askClaude(PROMPT(it, today));
    const good = cardOk(v);
    checked.push({ id: it.id, name: it.project_name, feed_usd: Math.round(usd(it)), ok: good, reason: v.reason || v.trouble || 'card fields out of bounds', sources: v.sources || [] });
    log(`  ${good ? 'OK  ' : 'DROP'} ${it.project_name} :: ${(v.reason || v.trouble || 'card fields out of bounds').slice(0, 140)}`);
    if (!good) continue;
    // second guard after the check: a card at (almost) the same place with the same figure is the same event
    const near = (p) => Math.abs(p.lat - v.lat) < 3 && Math.abs(p.lng - v.lng) < 3 && p.big === v.big;
    if (picks.some(near)) { checked[checked.length - 1].ok = false; checked[checked.length - 1].reason = 'same event as a card already made'; taken.push(it); continue; }
    if (past.some((n) => { const A = words(v.name), B = words(n); return [...A].filter((w) => B.has(w)).length >= 2; })) { checked[checked.length - 1].ok = false; checked[checked.length - 1].reason = 'shown in an earlier episode'; taken.push(it); continue; }
    picks.push({ ...v, country: it.country, id: it.id });
    taken.push(it);
    per[it.country] = (per[it.country] || 0) + 1;
  }
  if (picks.length < 3) return { skip: `only ${picks.length} items passed the check`, checked };
  const n = picks.length, rest = dayItems.length - n;
  const dayLabel = new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).toUpperCase();
  const dayShort = new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const cards = picks.map((p) => ({ lat: +p.lat, lng: +p.lng, chip: p.chip, chipClass: CHIPS[p.chip], where: p.where.toUpperCase(), name: p.name, big: p.big,
    what: p.what, next: p.next, _cap: p.caption_line })).sort((a, b) => a.lng - b.lng);
  const script = {
    series: 'DAILY PROJECT GLOBE', episode: no, dateLabel: dayLabel,
    title: `${n} big project deals<br><span class="y">in one day.</span>`,
    introSub: `<b>${fmt(dayItems.length)} new projects</b> on our list on ${dayShort}.`,
    outroTitle: `Plus <span class="y">${fmt(rest)} more</span><br>on our map.`,
    outroSub: `<b>See all ${fmt(dayItems.length)}, free:</b> worldtradepro.com<br><b>Weekly e-mail:</b> worldtradepro.com/subscribe`,
    picks: cards.map(({ _cap, ...c }) => c),
  };
  const cen = centroids();
  const dots = { dots: dayItems.map((i) => {
    if (i.lat && i.lng) return { lat: +i.lat, lng: +i.lng };
    const c = cen[i.country]; if (!c) return null;
    let h = 0; for (const ch of String(i.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const a = (h % 360) * Math.PI / 180, r = 0.6 + ((h >> 9) % 25) / 10;
    return { lat: c[0] + r * Math.sin(a), lng: c[1] + r * Math.cos(a) };
  }).filter(Boolean) };
  const caption = [
    `Daily Project Globe · No. ${String(no).padStart(3, '0')} · ${dayShort} ${day.slice(0, 4)}`,
    '',
    `${n} big project deals on our list in one day:`,
    '',
    ...cards.map((c) => '• ' + c._cap),
    '',
    `Plus ${fmt(rest)} more new projects on our list that day, from mines and LNG to rail, ports and power.`,
    '',
    '#projects #infrastructure #energy #mining #EPC',
  ].join('\n');
  return { script, dots, caption, checked };
}
