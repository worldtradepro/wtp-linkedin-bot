// Buyer Briefing (Thursdays): build one issue from the week's data. Step 1 of 3: build -> brief_review.mjs -> send.
//   collect (code only):  contract awards and equipment orders with a named supplier, new tenders, US factory prices (BLS),
//                         exchange rates (ECB), freight / duty news (our flow records), new names on sanction and debarment
//                         lists (brief/out/<date>-lists.json, written by brief/sanctions_watch.py), Supplier Finder counts,
//                         recent guides, brief/lead_times.json.
//   write (ONE model call): picks and words the supplier table, the three top lines, the question to ask a supplier, the
//                         freight items, the category of the week and the guide. It may only use the material.
//   check (code):         every supplier, buyer, country and value must match the deal it cites; every number must be in the
//                         material; category, guide and flow items must be ones that were offered. One retry, then the bad
//                         parts are dropped. Fewer than MIN_ROWS supplier rows = no issue this week.
// Output: brief/out/<date>-brief.material.json and .issue.json (brief_review.mjs reads both and renders the issue).
// Env: CLAUDE_CODE_OAUTH_TOKEN or OPENROUTER_API_KEY (llm.mjs). Usage: node brief_build.mjs [--date YYYY-MM-DD] [--site URL]
// Positioning (owner, 2026-11-29): the Weekly lists deals by project and buyer (where the money goes); the Briefing lists
// them by SUPPLIER (who is getting busy) and adds what the Weekly never has: prices, delivery times, other suppliers, lists.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchJson, dayShift, clean, hostOf } from './common.mjs';
import { ask, engine } from './llm.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(HERE, 'config.json'), 'utf8'));
const B = cfg.brief || {};
const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? (args[args.indexOf(k) + 1] ?? true) : d);
const TODAY = arg('--date', new Date().toISOString().slice(0, 10));
const SITE = arg('--site', cfg.site).replace(/\/$/, '');
const FROM = dayShift(TODAY, -7), TO = dayShift(TODAY, -1);
const OUT = join(HERE, 'brief', 'out');
const NAME = `${TODAY}-brief`;
const MIN_ROWS = 5;
mkdirSync(OUT, { recursive: true });

// ISO week of the last day covered
const isoWeek = (iso) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7)); const y = d.getUTCFullYear(); return { year: y, week: Math.ceil(((d - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7) }; };
const WK = isoWeek(TO);
const SLUG = `buyer-briefing-${WK.year}-w${String(WK.week).padStart(2, '0')}`;

const BUY = new Set(['Award', 'Equipment/vessel order']);
const BAD_ROLE = /shareholder|charterer|seller|supervis|architect|adviser|advisor|lender|financ|insur|owner\b|operator of|offtaker|buyer/i;
const SUFFIX = /\b(co|company|corp|corporation|inc|ltd|limited|llc|plc|gmbh|sa|s a|spa|s p a|ag|bv|nv|as|ab|oy|pte|pty|sdn|bhd|jsc|pjsc|group|holding|holdings|shipyard|shipbuilding|shipbuilder)\b/g;
const key = (s) => clean(String(s || '')).toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
const FX = { USD: 1, EUR: 1.09, GBP: 1.3, CNY: 0.14, RMB: 0.14, INR: 0.011, BRL: 0.18, QAR: 0.27, SAR: 0.27, AED: 0.27, KRW: 0.0007, JPY: 0.0065, AUD: 0.65, CAD: 0.72, NOK: 0.09 };
const UNIT = { million: 1e6, billion: 1e9, thousand: 1e3 };
const SIGN = { USD: 'US$', EUR: '€', GBP: '£' };
function valueOf(r) {
  const a = parseFloat(r.value_amount), u = UNIT[String(r.value_unit || '').toLowerCase()], c = String(r.value_currency || '').toUpperCase();
  if (!a || !u || !c) return { text: null, usd: 0 };
  return { text: `${SIGN[c] || c + ' '}${a} ${r.value_unit.toLowerCase()}`, usd: a * u * (FX[c] || 0) };
}
const parseCons = (r) => { try { return (JSON.parse(r.contractors || '[]') || []).filter((c) => c && c.name && !BAD_ROLE.test(c.role || '')).map((c) => ({ name: clean(c.name), role: clean(c.role || '') })); } catch { return []; } };

async function collect() {
  const q = (type) => fetchJson(`${SITE}/wp-json/wtp/v1/opportunities?report_type=${type}&from=${FROM}&to=${TO}&limit=3000`).then((j) => j.items || []);
  const [epc, flow] = await Promise.all([q('epc'), q('flow_distortion')]);
  const bought = epc.filter((r) => String(r.stage || '').startsWith('S5') && BUY.has(r.event_type) && !r.dup_of);

  // one deal per (supplier, sector, country); two reports of one deal differ in spelling, not in these three
  const map = new Map();
  let named = 0;
  const seenRow = new Set();
  for (const r of bought) {
    const buyer = clean(r.owner || r.company_name || '');
    const cons = parseCons(r).filter((c) => key(c.name) && key(c.name) !== key(buyer));
    if (cons.length) named++;
    const v = valueOf(r);
    for (const c of cons) {
      const k = `${key(c.name)}|${r.subsector}|${r.country}`;
      const d = map.get(k);
      const cand = { supplier: c.name, role: c.role, buyer, country: r.country || '', sector: r.subsector || '', project: clean(r.project_name || ''), capacity: clean(r.capacity || ''), value: v.text, usd: v.usd, source: clean(r.source_name || hostOf(r.source_url)), url: r.source_url || '', date: r.report_date, ids: [r.id] };
      if (!d) map.set(k, cand);
      else if (d.value && cand.value && d.value !== cand.value) map.set(k + '|' + cand.value, cand);   // same supplier, two priced contracts
      else { d.ids.push(r.id); if (!d.value && cand.value) { d.value = cand.value; d.usd = cand.usd; } if (!d.buyer && cand.buyer) d.buyer = cand.buyer; if (cand.project.length > d.project.length) d.project = cand.project; }
    }
    seenRow.add(r.id);
  }
  // count of deals, each once: rows without a named supplier are merged on buyer + sector
  const noName = new Set(bought.filter((r) => !parseCons(r).length).map((r) => `${key(r.owner || r.company_name || r.project_name)}|${r.subsector}`));
  const buyersOf = new Map();
  for (const d of map.values()) { const s = key(d.supplier); if (!buyersOf.has(s)) buyersOf.set(s, new Set()); buyersOf.get(s).add(key(d.buyer) || d.country); }
  const deals = [...map.values()].sort((a, b) => (buyersOf.get(key(b.supplier)).size - buyersOf.get(key(a.supplier)).size) || (b.usd - a.usd) || (b.date > a.date ? 1 : -1)).slice(0, 60)
    .map((d, i) => ({ n: i + 1, supplier: d.supplier, role: d.role, buyer: d.buyer, country: d.country, sector: d.sector, project: d.project, capacity: d.capacity, value: d.value, source: d.source, date: d.date, url: d.url, buyers_this_week: buyersOf.get(key(d.supplier)).size }));

  const tenders = epc.filter((r) => String(r.stage || '').startsWith('S4') && r.event_type === 'Tender' && !r.dup_of);
  const tenderTop = tenders.filter((r) => clean(r.owner || r.company_name)).map((r) => ({ buyer: clean(r.owner || r.company_name), project: clean(r.project_name), country: r.country, value: valueOf(r).text, usd: valueOf(r).usd, capacity: clean(r.capacity || '') }))
    .sort((a, b) => b.usd - a.usd || (b.capacity ? 1 : 0) - (a.capacity ? 1 : 0)).slice(0, 8).map(({ usd, ...t }) => t);

  const NEWSY = /freight|container|port\b|ports\b|congest|canal|suez|panama|hormuz|red sea|tariff|dut(y|ies)\b|section 301|export ban|export curb|sanction|anti-dumping|quota|strike|spot rate|shipping rate|export licen/i;
  const flows = flow.filter((r) => NEWSY.test(`${r.project_name} ${r.description}`)).sort((a, b) => (b.report_date > a.report_date ? 1 : -1)).slice(0, 14)
    .map((r, i) => ({ i: i + 1, title: clean(r.project_name), text: clean(r.description || '').slice(0, 320), source: clean(r.source_name || hostOf(r.source_url)), date: r.report_date, url: r.source_url || '' }));

  return { deals, stats: { deals: map.size + noName.size, with_named_supplier: named, tenders: tenders.length }, tenders: tenderTop, flows };
}

// US factory prices: Bureau of Labor Statistics, Producer Price Index (public domain; taken from bls.gov, not from FRED)
const PPI = [['WPU1175', 'Switchgear and switchboards'], ['WPU1174', 'Transformers and power regulators'], ['WPU114902', 'Metal valves'], ['WPU1141', 'Pumps and compressors'],
  ['WPU1197', 'Turbines and generator sets'], ['WPU101706', 'Steel pipe and tube'], ['WPU107405', 'Fabricated structural steel']];
async function prices() {
  const y = Number(TODAY.slice(0, 4));
  const r = await fetch('https://api.bls.gov/publicAPI/v2/timeseries/data/', { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0' }, body: JSON.stringify({ seriesid: PPI.map((p) => p[0]), startyear: String(y - 1), endyear: String(y) }) });
  const j = await r.json();
  if (j.status !== 'REQUEST_SUCCEEDED') throw new Error('BLS: ' + JSON.stringify(j.message).slice(0, 200));
  const pct = (a, b) => Math.round((a / b - 1) * 1000) / 10;
  const rows = [];
  let month = '';
  for (const [id, name] of PPI) {
    const d = (j.Results.series.find((s) => s.seriesID === id) || {}).data || [];
    const a = d[0], m = d[1], yr = a && d.find((x) => x.year === String(Number(a.year) - 1) && x.period === a.period);
    if (!a || !m || !yr) continue;
    month = `${a.periodName} ${a.year}`;
    rows.push({ name, month: pct(+a.value, +m.value), year: pct(+a.value, +yr.value) });
  }
  if (rows.length < 4) throw new Error('BLS: too few series');
  return { month, rows, source: 'US Bureau of Labor Statistics, Producer Price Index (preliminary)' };
}
async function rates() {
  const x = await (await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', { headers: { 'user-agent': 'Mozilla/5.0' } })).text();
  const get = (c) => (x.match(new RegExp(`currency='${c}' rate='([0-9.]+)'`)) || [])[1];
  const date = (x.match(/time='(\d{4}-\d{2}-\d{2})'/) || [])[1];
  if (!date || !get('USD')) throw new Error('ECB: no rates');
  return { date, usd: get('USD'), cny: get('CNY'), inr: get('INR'), gbp: get('GBP'), source: 'European Central Bank' };
}
const soft = async (label, fn) => { try { return await fn(); } catch (e) { console.log(`::warning::${label} not available: ${e.message}`); return null; } };

const GROUPS = ['Power equipment', 'Oil, gas and process plants', 'Shipyards', 'Wind, solar and storage', 'Mining and metals', 'Transport and ports', 'Other'];
const SYSTEM = `You are the editor of "Buyer Briefing", a free Thursday e-mail from World Trade Pro for people who BUY for energy, mining and industrial projects: procurement and supply-chain staff at project owners and EPC contractors. Many readers are not native English speakers: write short, plain sentences, no jargon without a reason, no hype, no emojis, British spelling.
The reader's three questions are: who can supply, what should it cost, how long does it take. A contract award matters to them only as a sign of which SUPPLIER is getting busy.
You write ONLY from the MATERIAL. Hard rules:
- Every company, country, number, date and claim must come from the material. Never add outside knowledge, prices, forecasts or advice to buy from anyone.
- suppliers: choose 10 to 14 deals a project buyer would care about (equipment, EPC, construction, ships, cables, turbines, storage). Prefer suppliers with buyers_this_week of 2 or more, then large values, and cover several sectors. Skip charters, extensions, asset sales and anything that is not a purchase of equipment or work. One row per deal; a supplier with two deals gets two rows next to each other. For each row give: deal (the n from the material), supplier, buyer, country and value EXACTLY as in that deal (value "not stated" when the deal has none), won (what was bought, max 16 plain words, no company names), group (one of: ${GROUPS.join(' | ')}).
- top: exactly 3 items {label (1-3 words), text (max 30 words)}: the three things a buyer should know this week, taken from suppliers, prices, flows or lists in the material.
- alt: {category, why}. category must be one name from finder.categories, the one that best fits the busiest equipment in your supplier rows; why = max 22 words, saying why this category this week.
- flows: 2 to 4 items {i (the i from the material), label (1-3 words), text (max 34 words, what happened and why a buyer of equipment should care)}. Only items about freight, ports, duties, export limits. Fewer is fine; none is fine.
- question: one question a buyer could put to a supplier this week, with the reason, max 55 words, built on a number from prices or on a supplier row. Null if prices are missing and no row supports one.
- guide: {url, blurb}. url must be one from guides and should fit this week's rows; blurb max 38 words on what the reader gets from it.
- title: max 95 characters, two concrete facts from this issue (a price move, a supplier, an item), no issue number, no "Buyer Briefing".
Return ONE JSON object only, no markdown fences, keys: title, top, suppliers, alt, flows, question, guide.`;

function check(n, M) {
  const hard = [], fixes = [];
  for (const k of ['title', 'top', 'suppliers', 'alt', 'flows', 'question', 'guide']) if (!(k in n)) hard.push(`missing ${k}`);
  if (hard.length) return { hard, fixes };
  const text = JSON.stringify(M).toLowerCase();
  const nums = (s, where) => { for (const x of String(s || '').match(/\d[\d,.]*\d|\d/g) || []) { const y = x.replace(/,/g, '').replace(/\.$/, ''); if (!text.includes(y.toLowerCase()) && !text.includes(x)) fixes.push(`${where}: number not in material: ${x}`); } };
  const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
  const deal = new Map(M.deals.map((d) => [d.n, d]));
  const rows = Array.isArray(n.suppliers) ? n.suppliers : [];
  const used = new Set();
  rows.forEach((r, i) => {
    const d = deal.get(Number(r.deal)), w = `suppliers[${i}]`;
    if (!d) return fixes.push(`${w}: deal ${r.deal} is not in the material`);
    if (used.has(d.n)) fixes.push(`${w}: deal ${d.n} used twice`); used.add(d.n);
    if (clean(r.supplier) !== d.supplier) fixes.push(`${w}: supplier must be exactly "${d.supplier}"`);
    if (clean(r.buyer) !== d.buyer) fixes.push(`${w}: buyer must be exactly "${d.buyer}"`);
    if (clean(r.country) !== d.country) fixes.push(`${w}: country must be exactly "${d.country}"`);
    if (clean(r.value) !== (d.value || 'not stated')) fixes.push(`${w}: value must be exactly "${d.value || 'not stated'}"`);
    if (!GROUPS.includes(r.group)) fixes.push(`${w}: group must be one of the list`);
    if (!r.won || words(r.won) > 20) fixes.push(`${w}: won is missing or longer than 16 words`);
    nums(r.won, w);
  });
  if (rows.length < MIN_ROWS) fixes.push(`only ${rows.length} supplier rows (want 10 to 14)`);
  if (!Array.isArray(n.top) || n.top.length !== 3) fixes.push('top must have exactly 3 items');
  (n.top || []).forEach((t, i) => { if (words(t.text) > 36) fixes.push(`top[${i}] longer than 30 words`); nums(t.text, `top[${i}]`); });
  const cats = new Set((M.finder?.categories || []).map((c) => c.name));
  if (M.finder && (!n.alt || !cats.has(n.alt.category))) fixes.push('alt.category must be one name from finder.categories');
  const fl = new Map(M.flows.map((f) => [f.i, f]));
  (n.flows || []).forEach((f, i) => { if (!fl.has(Number(f.i))) fixes.push(`flows[${i}]: i is not in the material`); if (words(f.text) > 40) fixes.push(`flows[${i}] longer than 34 words`); nums(f.text, `flows[${i}]`); });
  if (n.question) { if (words(n.question) > 65) fixes.push('question longer than 55 words'); nums(n.question, 'question'); }
  const gs = new Set(M.guides.map((g) => g.url));
  if (!n.guide || !gs.has(n.guide.url)) fixes.push('guide.url must be one from guides');
  if (String(n.title || '').length > 100 || String(n.title || '').length < 20) fixes.push('title must be 20 to 95 characters');
  nums(n.title, 'title');
  if (/buyer briefing/i.test(n.title || '')) fixes.push('title must not contain "Buyer Briefing"');
  return { hard, fixes };
}
// last resort after a failed retry: keep only the parts that pass on their own
function prune(n, M) {
  const one = (part) => check({ title: 'x'.repeat(30), top: [1, 2, 3].map(() => ({ text: '' })), suppliers: Array(MIN_ROWS).fill(0).map((_, i) => null), alt: n.alt, flows: [], question: null, guide: n.guide, ...part }, M).fixes;
  const deal = new Map(M.deals.map((d) => [d.n, d]));
  const seen = new Set();
  n.suppliers = (n.suppliers || []).filter((r) => { const d = deal.get(Number(r.deal)); if (!d || seen.has(d.n)) return false; seen.add(d.n); Object.assign(r, { supplier: d.supplier, buyer: d.buyer, country: d.country, value: d.value || 'not stated' }); if (!GROUPS.includes(r.group)) r.group = 'Other'; return !!r.won && !one({ suppliers: [r, r, r, r, r].map((x, i) => (i ? { ...x, deal: -i } : x)) }).some((f) => f.startsWith('suppliers[0]')); });
  n.flows = (n.flows || []).filter((f) => !one({ flows: [f] }).some((x) => x.startsWith('flows')));
  if (n.question && one({ question: n.question }).some((x) => x.startsWith('question'))) n.question = null;
  n.top = (n.top || []).filter((t) => t && t.text && !one({ top: [t, t, t] }).some((x) => x.startsWith('top[')));
  return n;
}

const M = await collect();
const [pr, fx] = await Promise.all([soft('prices', prices), soft('exchange rates', rates)]);
const listsFile = join(OUT, `${TODAY}-lists.json`);
const lists = existsSync(listsFile) ? JSON.parse(readFileSync(listsFile, 'utf8')) : null;
const finder = await soft('Supplier Finder counts', () => fetchJson(`${arg('--finder-site', SITE).replace(/\/$/, '')}/wp-json/wtp/v1/sup-brief-facets`));
const stateFile = join(HERE, 'brief', 'state.json');
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { guides: [], categories: [], issues: [] };
const posts = await soft('guides', () => fetchJson(`${cfg.site}/wp-json/wp/v2/posts?per_page=60&_fields=link,title,excerpt,slug`)) || [];
const guides = posts.filter((p) => !/^(world-trade-pro-weekly|buyer-briefing)/.test(p.slug) && !state.guides.includes(p.link))
  .map((p) => ({ url: p.link, title: clean(String(p.title.rendered).replace(/&#8217;/g, "'").replace(/&#038;/g, '&')), about: clean(String(p.excerpt.rendered).replace(/<[^>]+>/g, ' ')).slice(0, 180) })).slice(0, 40);
const leadFile = join(HERE, 'brief', 'lead_times.json');
const material = { week: `${FROM} to ${TO}`, ...M, prices: pr, rates: fx,
  lists: lists ? { new_entities: lists.items.length, by_list: lists.items.reduce((a, i) => ((a[i.list] = (a[i.list] || 0) + 1), a), {}) } : null,
  finder: finder ? { total: finder.total, categories: finder.cats.filter((c) => !state.categories.slice(-8).includes(c.c)).map((c) => ({ name: c.c, suppliers: c.n })) } : null, guides };
writeFileSync(join(OUT, `${NAME}.material.json`), JSON.stringify({ ...material, _lists: lists, _finder: finder, _lead: existsSync(leadFile) ? JSON.parse(readFileSync(leadFile, 'utf8')) : null }, null, 1));
console.log(`material: ${M.deals.length} deals with a named supplier (${M.stats.deals} deals in all), ${M.tenders.length} tenders, ${M.flows.length} flow items, prices ${pr ? pr.month : 'none'}, lists ${lists ? lists.items.length : 'none'}`);
if (M.deals.length < MIN_ROWS) { console.log(`::error::only ${M.deals.length} deals name a supplier - no issue this week`); process.exit(2); }
if (arg('--prompt-only')) { writeFileSync(join(OUT, `${NAME}.prompt.txt`), `${SYSTEM}

=====

MATERIAL (JSON):
${JSON.stringify(material, null, 1)}

Write this week's issue now.`); console.log('prompt written'); process.exit(0); }
if (!engine() && !arg('--answer')) { console.log('::error::no model credentials - the Buyer Briefing needs its editor'); process.exit(2); }

const parse = (t) => JSON.parse(String(t).replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim());
let messages = [{ role: 'user', content: `MATERIAL (JSON):\n${JSON.stringify(material, null, 1)}\n\nWrite this week's issue now.` }], issue = null, res = { hard: ['no answer'], fixes: [] };
for (let attempt = 1; attempt <= 2; attempt++) {
  // --answer FILE: a saved model answer instead of a model call (to test the checks and the layout without credentials)
  const r = arg('--answer') ? { text: readFileSync(arg('--answer'), 'utf8'), model: 'answer file' } : await ask(SYSTEM, messages, { model: B.model || cfg.newsletter?.weekly?.model || cfg.weeklyReport?.model, title: 'Buyer Briefing editor', maxTokens: 6000 });
  if (arg('--answer') && attempt === 2) break;
  try { issue = parse(r.text); res = check(issue, material); } catch (e) { issue = null; res = { hard: ['not valid JSON: ' + e.message], fixes: [] }; }
  const all = [...res.hard, ...res.fixes];
  console.log(`editor attempt ${attempt} (${r.model}): ${all.length ? all.join('; ') : 'ok'}`);
  if (!all.length) break;
  messages = [...messages, { role: 'assistant', content: r.text }, { role: 'user', content: `Fix these problems and return the whole JSON again:\n- ${all.join('\n- ')}` }];
}
if (!issue || res.hard.length) { console.log('::error::the editor gave no usable issue'); process.exit(2); }
if (res.fixes.length) { issue = prune(issue, material); console.log(`pruned to ${issue.suppliers.length} supplier rows, ${issue.flows.length} flow items`); }
if (issue.suppliers.length < MIN_ROWS) { console.log('::error::too few supplier rows passed the checks - no issue this week'); process.exit(2); }
writeFileSync(join(OUT, `${NAME}.issue.json`), JSON.stringify({ ...issue, slug: SLUG, date: TODAY, from: FROM, to: TO, year: WK.year, week: WK.week, _generated: new Date().toISOString() }, null, 1));
console.log(`issue written: ${SLUG} · ${issue.suppliers.length} supplier rows · "${issue.title}"`);
