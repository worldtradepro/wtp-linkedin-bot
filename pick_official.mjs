// Photo first (owner 2026-10-25): with accounts.infra.officialPhotos=true, generate.mjs writes up to photoCandidates ranked Infrastructure
// project posts ("candidate": rank). This step looks for each candidate's official photo (official_photo.mjs) in rank order and keeps the
// projectsPerDay posts: deepPerDay number-checked deep data cards + photo cards (since 2026-11-19; more deep cards when photos run short, never the thin fact card). The kept posts
// become infra-1..n with the day's slots, carry the photo for render.mjs, and are the only ones marked used (state/used.json).
// Usage: node pick_official.mjs [--date YYYY-MM-DD]
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { officialPhoto, paddedSides } from './official_photo.mjs';
import { commonsPhoto } from './commons_photo.mjs';
import { newsPhoto } from './news_photo.mjs';
import { closeOcr, pictureWords, isLogoShot } from './image_search.mjs';
import { stockPhoto } from './stock_photo.mjs';
import { deepScore, checkAgainstSource, trackerRows, chartFor } from './deep_card.mjs';
import { benchKind, benchData } from './bench_card.mjs';
import { layoutKind, layoutOk, PRIORITY } from './deep_layouts.mjs';
import { fetchBrief, checkedBrief } from './brief_facts.mjs';
import { pickHero } from './deep_variants.mjs';
import { pickTheme } from './who_builds.mjs';
import { isoOf } from './common.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const DATE = args.includes('--date') ? args[args.indexOf('--date') + 1] : new Date().toISOString().slice(0, 10);
const DIR = join(HERE, 'queue', DATE), IMG = join(DIR, 'images');
const cfg = JSON.parse(readFileSync(join(HERE, 'config.json'), 'utf8'));
const A = cfg.accounts.infra;
const BUDGET_MS = (A.photoSearchMinutes || 20) * 60000;   // the whole step; each candidate also stops after 2 minutes

const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.json')) : [];
const cands = files.map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8'))).filter((p) => p.candidate).sort((a, b) => a.candidate - b.candidate);
if (!cands.length) { console.log('No candidate project posts (photo first is off): nothing to do.'); process.exit(0); }
let N = A.projectsPerDay;

// same 30-day "image already used" memory as render.mjs
const IMG_STATE = join(HERE, 'state', 'images_used.json');
const imgUsed = (existsSync(IMG_STATE) ? JSON.parse(readFileSync(IMG_STATE, 'utf8')).items || [] : [])
  .filter((x) => x.date >= new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));
const sha1 = (buf) => createHash('sha1').update(buf).digest('hex');
const imgSeen = (url, buf) => imgUsed.find((x) => (url && x.url === (url || '').replace(/[?#].*$/, '')) || (buf && x.hash === sha1(buf)));

mkdirSync(IMG, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', locale: 'en-US' });
const start = Date.now(), hits = [], deep = [];
// 2026-11-19 owner: "只发这种帖子和深度数据帖, 一天发4个" - posts are headline-on-photo cards and deep data cards only (no thin fact card).
// Deep card first: the best-ranked candidate with price + owner + one more fact whose numbers are found in the source article.
const DEEP = A.deepPerDay ?? 1;
const sameSlot = (a, b) => a.meta.sector === b.meta.sector && a.meta.country === b.meta.country;
// excludeCountries (owner 2026-12-06): the "Who builds X" market card and the peer charts leave these out too
const NO_ISO = new Set((cfg.excludeCountries || ['IN']).map((x) => String(x).toUpperCase()));
const TRACKER = (await trackerRows(cfg.site, process.env.WTP_BOT_SECRET, DATE)).filter((r) => !NO_ISO.has(isoOf(r.country)));
const TRACKER90 = (await trackerRows(cfg.site, process.env.WTP_BOT_SECRET, DATE, 90)).filter((r) => !NO_ISO.has(isoOf(r.country)));
// 2026-11-27 owner ("每周 2–3 次", "其他时间还是发单个项目卡"): on marketCardDays (UTC weekdays, default Mon/Wed/Fri) the first slot is a
// "Who builds X" market card (who_builds.mjs: one market, several builders, from our verified awards of the last 30 days); the other slots
// stay single project cards. Not enough data for any market -> a normal day. The last two markets used are skipped.
const SUM_PREV = (() => { try { return JSON.parse(readFileSync(join(HERE, 'state', 'photo_first.json'), 'utf8')).days || []; } catch { return []; } })();
const MARKET_DAYS = A.marketCardDays ?? [1, 3, 5];
const market = MARKET_DAYS.includes(new Date(DATE + 'T00:00:00Z').getUTCDay())
  ? pickTheme(TRACKER90, DATE, { avoid: SUM_PREV.filter((d) => d.date < DATE && d.market).slice(-2).map((d) => d.market) }) : null;
if (market) {
  N = Math.max(1, N - 1);
  const post = { account: 'infra', type: 'whobuilds', id: 'infra-market', scheduledAtUtc: `${DATE}T${A.slotsUtc[0]}:00Z`, headline: market.theme.title,
    market: { themeKey: market.theme.key, deals: market.deals, all: market.all, from: market.from, today: market.today }, image: 'card', sourceUrl: null, sourceName: '', blocks: [], text: '', meta: {} };
  writeFileSync(join(DIR, post.id + '.json'), JSON.stringify(post, null, 2));
  console.log(`Market card today: "${market.theme.title}" (${market.all.length} contracts, ${new Set(market.all.flatMap((d) => d.builders)).size} builders); ${N} project posts`);
} else if (MARKET_DAYS.includes(new Date(DATE + 'T00:00:00Z').getUTCDay())) console.log('Market card day, but no market has enough awards this month: project posts only');
// yesterday's chart kind, so two days in a row do not show the same kind of chart
const PREV_KIND = (() => { try { const d = JSON.parse(readFileSync(join(HERE, 'state', 'photo_first.json'), 'utf8')).days || []; return d.filter((x) => x.date < DATE).slice(-1)[0]?.deepKind || ''; } catch { return ''; } })();
async function tryDeep(p, forMain = false) {   // forMain: the main page's who-builds card (not one of the Infrastructure slots)
  if (!p.meta?.facts || !deepScore(p.meta.facts) || (!forMain && [...deep, ...hits].some((h) => sameSlot(h, p)))) return false;
  const bars = chartFor(p.meta.facts, TRACKER, DATE).bars.length;
  const benchOn = A.benchCard !== false, briefOn = benchOn && A.briefFacts !== false && !!process.env.WTP_BOT_SECRET;
  p.benchKind = benchOn ? benchKind(p.meta.facts) : '';
  if (bars < 3 && !p.benchKind && !briefOn) { p.deepCheck = `only ${bars} priced projects to compare`; console.log(`  #${p.candidate} ${p.headline.slice(0, 50)}: no deep card, ${p.deepCheck}`); return false; }
  const chk = await checkAgainstSource(ctx, p.sourceUrl, p.meta.facts).catch((e) => ({ ok: false, notes: ['check failed: ' + String(e.message || e).slice(0, 60)] }));
  p.deepCheck = chk.notes.join('; ');
  console.log(`  #${p.candidate} ${p.headline.slice(0, 50)}: deep card check: ${p.deepCheck}`);
  if (!chk.ok) return false;
  // 2026-12-04 owner ("接进来"): the project's research brief adds the other companies (bidders, partners, FEED) and the open packages;
  // only what the brief's own source pages support is kept (brief_facts.mjs)
  if (briefOn) {
    const rid = p.meta.reportId || TRACKER.find((r) => String(r.project_name || '').replace(/\s+/g, ' ').trim() === p.headline && r.report_date === p.meta.reportDate)?.id;
    const cb = await checkedBrief(ctx, await fetchBrief(cfg.site, process.env.WTP_BOT_SECRET, rid), { today: DATE, log: (m) => console.log(`  #${p.candidate} ${p.headline.slice(0, 50)}: ${m}`) }).catch(() => null);
    if (cb) { p.meta.facts.brief = cb; p.deepCheck += `; research brief: ${cb.parties.length} companies found in ${cb.pages} source pages`; }
    p.benchKind = benchKind(p.meta.facts);
    if (bars < 3 && !p.benchKind) { p.deepCheck += `; only ${bars} priced projects to compare`; console.log(`  #${p.candidate} ${p.headline.slice(0, 50)}: no deep card, only ${bars} priced projects to compare`); return false; }
  }
  // 2026-12-06 owner ("按这个接进去"): the main card's layout follows the project's stage (deep_layouts.mjs); a stake sale, a funded
  // project, a coming deadline or a re-tender qualifies even without a named builder
  if (forMain) {
    const lk = layoutKind(p.meta.facts, DATE);
    p.layout = lk && PRIORITY[lk] && !['teams', 'award'].includes(lk) && layoutOk(p.meta.facts, lk, DATE) ? lk : p.benchKind === 'race' ? 'teams' : p.benchKind ? 'award' : '';
  }
  if (forMain && !p.layout) { p.deepCheck += '; not a who-builds project (no bid race, no named client and winner) and no other layout fits'; return false; }
  // 2026-12-05 owner ("行少是不是缺深度信息啊" -> "加门槛"): the main page's card must carry real depth - a checked research brief with
  // at least deepMinBriefCompanies companies, or at least deepMinRows filled rows; a thin project is skipped, no project -> no card that day
  if (forMain && ['teams', 'award'].includes(p.layout)) {
    const cos = (p.meta.facts.brief?.parties || []).length, rows = benchData(p.meta.facts).rows.length;
    const minCos = cfg.accounts.main?.deepMinBriefCompanies ?? 2, minRows = cfg.accounts.main?.deepMinRows ?? 4;
    if (cos < minCos && rows < minRows) { p.deepCheck += `; too thin for the main page (${rows} rows, ${cos} brief companies; needs ${minRows} rows or ${minCos} companies)`; console.log(`  #${p.candidate} ${p.headline.slice(0, 50)}: no main card, too thin (${rows} rows, ${cos} brief companies)`); return false; }
  }
  if (!(await findPhoto(p))) { p.deepCheck += '; no real photo found'; console.log(`  #${p.candidate} ${p.headline.slice(0, 50)}: no deep card, no real photo`); return false; }
  const h = pickHero(p.meta.facts, { rows30: TRACKER, rows90: TRACKER90, peerChart: chartFor(p.meta.facts, TRACKER, DATE), avoid: PREV_KIND });
  p.deepKind = h?.kind || 'ranking';
  p.deep = true; if (!forMain) deep.push(p); return true;
}
// 2026-12-04 owner ("选题要向对标账号学习"): an open tender with named bidders ("who will build") is tried before the awards
for (const p of [...cands.filter((p) => p.meta?.facts?.bidders?.length), ...cands.filter((p) => !p.meta?.facts?.bidders?.length)]) { if (deep.length >= DEEP || Date.now() - start > BUDGET_MS / 3) break; await tryDeep(p); }
// 2026-12-05 owner ("改成图片卡"): the MAIN page gets one who-will-build / who-builds picture card a day (bench_card.mjs, the card the
// Infrastructure page used until deepPerDay went to 0): a project the Infrastructure page does not post that day, an open bid race first,
// numbers checked against the source like every deep card. Switch: accounts.main.deepCard. No such project that day -> no card.
const M = cfg.accounts.main;
let mainDeep = null, mainUsed = 0;   // mainUsed: time the main page's search took; the steps after it do not lose it from their budget
if (M.deepCard === true) {
  // 2026-12-07 owner ("这个可以多试试"): the main page's search has its OWN time (accounts.main.deepSearchMinutes), no longer what was
  // left of the first half of the photo budget - on most days only 3-4 of the 30 candidates were tried and none passed
  const mainStart = Date.now(), MAIN_MS = (M.deepSearchMinutes ?? 20) * 60000; let tried = 0;
  const free = cands.filter((p) => !deep.includes(p) && !hits.includes(p));
  const pool = [], POOL = M.deepPool ?? 3;
  const prevMain = (() => { try { return JSON.parse(readFileSync(join(HERE, 'state', 'photo_first.json'), 'utf8')).days.filter((x) => x.date < DATE).slice(-1)[0]?.mainLayout || ''; } catch { return ''; } })();
  for (const p of [...free.filter((p) => p.meta?.facts?.bidders?.length), ...free.filter((p) => !p.meta?.facts?.bidders?.length)]) {
    if (pool.length >= POOL || Date.now() - mainStart > MAIN_MS) break;
    tried++;
    if (await tryDeep(p, true)) { pool.push(p); if (p.layout === 'teams') break; }   // an open race is the best there is
  }
  // 2026-12-06 owner ("按这个接进去"): up to M.deepPool projects pass; the best layout wins (PRIORITY), yesterday's layout is not repeated
  const rankOf = (p) => (PRIORITY[p.layout] || 9) + (p.layout === prevMain && p.layout !== 'award' ? 10 : 0);
  mainDeep = pool.sort((a, b) => rankOf(a) - rankOf(b) || a.candidate - b.candidate)[0] || null;
  for (const p of pool) if (p !== mainDeep && p.officialPhoto) { rmSync(join(IMG, p.officialPhoto.file), { force: true }); delete p.officialPhoto; p.deep = false; }
  mainUsed = Date.now() - mainStart;
  console.log((mainDeep ? `main page deep card: #${mainDeep.candidate} ${mainDeep.headline} (layout ${mainDeep.layout}; ${pool.length} passed: ${pool.map((p) => p.layout).join(', ')}; yesterday ${prevMain || '-'})` : 'main page deep card: no project passed today') + ` - ${tried} of ${free.length} candidates tried in ${Math.round(mainUsed / 60000)} min`);
}
async function findPhoto(p) {
  const log = (m) => { console.log(`  #${p.candidate} ${p.headline.slice(0, 50)}: ${m}`); p.photoNote = m; };
  const r = (await officialPhoto(ctx, p.meta.facts, { seen: imgSeen, timeoutMs: 90000 }, log).catch((e) => { log('failed: ' + String(e.message || e).slice(0, 80)); return null; }))
    // 2026-11-06 owner: fewer fact cards - second source, a Wikimedia Commons photo of the facility itself
    || (A.commonsPhotos !== false ? await commonsPhoto(ctx, p.meta.facts, { seen: imgSeen }, log).catch((e) => { log('commons failed: ' + String(e.message || e).slice(0, 80)); return null; }) : null)
    // 2026-11-11 owner ("放开,排除通讯社图"): third source, the news article's own lead picture - never agency / stock pictures
    || (A.newsPhotos !== false ? await newsPhoto(ctx, [p.sourceUrl, ...(p.meta.facts.links || [])], { seen: imgSeen }, log).catch((e) => { log('news failed: ' + String(e.message || e).slice(0, 80)); return null; }) : null)
    // 2026-11-21 owner: last, a free image-library photo (Unsplash / Pexels) - on-topic only, labelled illustrative on the card
    || (A.stockPhotos !== false ? await stockPhoto({ id: p.id, headline: p.headline, sector: p.meta.sector, subsector: p.meta.subsector, forCard: true, strict: true }, log).then((s) => (s && !imgSeen(s.url, s.jpeg) ? { ...s, mime: 'image/jpeg', source: 'stock', credit: s.credit.replace(/^📷\s*Photo:\s*/u, '').replace(/\s*➡️.*$/u, ''), note: 'stock photo (' + s.query + ')' } : null)).catch((e) => { log('stock failed: ' + String(e.message || e).slice(0, 80)); return null; }) : null);
  p.officialChecked = true;   // render.mjs does not search again
  if (!r) return false;
  if (isLogoShot(await pictureWords(r.jpeg), (p.meta.facts.parties || []).map((x) => x.name))) { log('picture shows the company name (logo or sign), not the project'); return false; }
  if (await paddedSides(ctx, r.jpeg)) { log('picture is padded with blurred sides, cannot fill a card'); return false; }
  const file = `official-${p.candidate}.jpg`;
  writeFileSync(join(IMG, file), r.jpeg);
  p.officialPhoto = { file, url: r.url, mime: r.mime, w: r.w, h: r.h, credit: r.credit, note: r.note, page: r.page, source: r.source || 'official' };
  log(`HIT ${r.note}`);
  return true;
}
// photo cards for the other slots
for (const p of cands) {
  if (hits.length + deep.length >= N) break;
  if (Date.now() - start - mainUsed > BUDGET_MS) { console.log(`time budget used up after ${cands.indexOf(p)} candidates`); break; }
  if (deep.includes(p) || p === mainDeep) continue;
  // posts on the same day: different sector or country, like generate.mjs's strict pass
  if ([...deep, ...hits].some((h) => sameSlot(h, p))) { p.photoNote = 'skipped: same sector and country as an earlier pick'; continue; }
  if (await findPhoto(p)) hits.push(p);
}
// too few photos: more deep cards (still number-checked); never the thin fact card
if (DEEP > 0) for (const p of cands) { if (hits.length + deep.length >= N || Date.now() - start - mainUsed > BUDGET_MS * 1.2) break; if (!deep.includes(p) && !hits.includes(p)) await tryDeep(p); }
await closeOcr();
await browser.close();

// the day's posts in rank order for the slots (fewer than N only when neither a photo nor a checked deep card was found)
const kept = [...deep, ...hits].sort((a, b) => a.candidate - b.candidate);
for (const f of files) { const p = JSON.parse(readFileSync(join(DIR, f), 'utf8')); if (p.candidate) rmSync(join(DIR, f)); }
kept.forEach((p, k) => {
  const slot = A.slotsUtc[(k + (market ? 1 : 0)) % A.slotsUtc.length];   // the market card has the first slot
  Object.assign(p, { id: `infra-${k + 1}`, scheduledAtUtc: `${DATE}T${slot}:00Z` });
  p.rank = p.candidate; delete p.candidate;
  writeFileSync(join(DIR, p.id + '.json'), JSON.stringify(p, null, 2));
});
if (mainDeep) {
  Object.assign(mainDeep, { account: 'main', id: 'main-deep', scheduledAtUtc: `${DATE}T${M.deepCardSlotUtc || '09:00'}:00Z` });
  mainDeep.rank = mainDeep.candidate; delete mainDeep.candidate;
  writeFileSync(join(DIR, mainDeep.id + '.json'), JSON.stringify(mainDeep, null, 2));
  kept.push(mainDeep);   // its photo stays, its source is marked used, it shows in the day's summary
}
for (const p of cands) if (!kept.includes(p) && p.officialPhoto) rmSync(join(IMG, p.officialPhoto.file), { force: true });

const STATE_FILE = join(HERE, 'state', 'used.json');
const used = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')).urls || [] : [];
writeFileSync(STATE_FILE, JSON.stringify({ urls: [...new Set([...used, ...kept.map((p) => p.sourceUrl).filter(Boolean)])].slice(-600) }, null, 2));
// one line per day in the repo (committed by the "Save state" step): CI step logs need a GitHub login, this file does not
const SUM_FILE = join(HERE, 'state', 'photo_first.json');
const days = (existsSync(SUM_FILE) ? JSON.parse(readFileSync(SUM_FILE, 'utf8')).days || [] : []).filter((d) => d.date !== DATE).slice(-29);
days.push({ date: DATE, market: market?.theme.key || '', deepKind: deep[0]?.deepKind || '', mainLayout: mainDeep?.layout || '', search: process.env.BRAVE_API_KEY ? 'brave' : 'duckduckgo', checked: cands.filter((p) => p.officialChecked).length, photos: hits.length, deep: deep.length,
  candidates: cands.map((p) => ({ rank: p.candidate ?? p.rank, project: p.headline, result: p.deep ? 'deep card (' + p.deepCheck + ')' : p.officialPhoto ? 'photo: ' + p.officialPhoto.note : p.deepCheck && !p.officialChecked ? 'no deep card: ' + p.deepCheck : p.officialChecked ? (p.photoNote || 'no official page found') : 'not checked' })),
  kept: kept.map((p) => `${p.id}: ${p.headline} (${p.deep ? 'deep card' + (p.officialPhoto ? ' + photo' : '') : p.officialPhoto ? 'photo' : 'fact card'})`) });
writeFileSync(SUM_FILE, JSON.stringify({ days }, null, 2));
console.log(`Checked ${cands.filter((p) => p.officialChecked).length} of ${cands.length} candidates, ${hits.length} official photo(s). Kept: ${kept.map((p) => `${p.id} = #${p.rank}${p.deep ? ' (deep card)' : p.officialPhoto ? ' (photo)' : ' (fact card)'} ${p.headline}`).join(' | ')}`);
