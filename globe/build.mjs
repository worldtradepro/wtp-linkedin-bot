// Builds one globe episode for a publication date: DAILY PROJECT GLOBE (list of the day before) or WHO MAKES IT? (supplier counts),
// in the 3 : 1 rotation set in config.json "globe" (owner 2026-12-03: 项目地球为主, supplier 为辅, 三比一).
//   node globe/build.mjs [--date YYYY-MM-DD] [--type project|supplier] [--out dir]
// Writes <out>/manifest.json + episode.mp4 + caption.txt (+ script/dots json). Exit 0 built · 3 nothing to post today (reason in manifest) · 1 error.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { addTimeline } from './timeline.mjs';
import { supplierEpisode } from './supplier_episode.mjs';
import { projectEpisode } from './project_episode.mjs';
import { rankEpisode, photoFor } from './rank_episode.mjs';
import { rankCardHtml } from '../rank_card.mjs';
import { makersEpisode } from './makers_episode.mjs';
const H = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(H, '..');
const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8')).globe;
const STATE = path.join(ROOT, 'state', 'globe.json');
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : { projectNo: 0, supplierNo: 0, catIndex: 0, runs: {} };
const P = arg('date') || new Date().toISOString().slice(0, 10);
// the data runs to the day before the post date, but never past yesterday: since 2026-12-06 the card is built two days before it posts,
// and a "week to <date>" label must not name days that have not happened yet
const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
const dayBefore = [new Date(Date.parse(P + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10), yesterday].sort()[0];
const cycleIdx = Math.floor((Date.parse(P) - Date.parse(cfg.startDate)) / 86400000);
const type = arg('type') || cfg.cycle[((cycleIdx % cfg.cycle.length) + cfg.cycle.length) % cfg.cycle.length];
const out = arg('out') || path.join(ROOT, 'reports', 'out', 'globe', arg('type') === 'makers' ? P + '-makers' : P);
fs.mkdirSync(out, { recursive: true });
const write = (f, v) => fs.writeFileSync(path.join(out, f), typeof v === 'string' ? v : JSON.stringify(v, null, 1));

async function feed() {
  const secret = process.env.WTP_BOT_SECRET ? '&secret=' + encodeURIComponent(process.env.WTP_BOT_SECRET) : '';
  const url = `https://worldtradepro.com/wp-json/wtp/v1/opportunities?report_type=epc${secret}`;
  const headers = { 'user-agent': 'wtp-linkedin-bot/1.0 (+https://worldtradepro.com)', ...(process.env.WTP_CF_BYPASS ? { 'x-wtp-bot': process.env.WTP_CF_BYPASS } : {}) };
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers });
      const t = await r.text();
      if (r.ok && t.includes('"items"')) return JSON.parse(t).items;
      console.log('feed answered', r.status, t.length, 'bytes');
    } catch (e) { console.log('feed error', e.message); }
    await new Promise((res) => setTimeout(res, 15000 * (i + 1)));
  }
  throw new Error('site feed not reachable (host firewall?)');
}

// the card must be whole: nothing below the frame, no block running into the next one, no cut text
const cardShot = async (html, file) => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'networkidle' }); await page.evaluate(() => document.fonts.ready); await page.waitForFunction(() => document.body.dataset.fit === '1');
  const bad = await page.evaluate(() => { const o = [], kids = [...document.body.children].filter((e) => !e.classList.contains('ph') && e.tagName !== 'SCRIPT');
    kids.forEach((e, n) => { const b = e.getBoundingClientRect(), nx = kids[n + 1]?.getBoundingClientRect(); if (nx && b.bottom > nx.top + 1) o.push(e.className + ' runs into the next block'); if (b.bottom > 1350) o.push(e.className + ' below the card'); });
    document.querySelectorAll('.r .w,.r .c,h1').forEach((e) => { if (e.scrollWidth > e.clientWidth + 1) o.push('cut: ' + e.textContent.slice(0, 40)); });
    document.querySelectorAll('.r').forEach((r) => { const m = r.querySelector('.m').getBoundingClientRect(), b = r.getBoundingClientRect(); if (m.top < b.top || m.bottom > b.bottom) o.push('row text taller than its row'); });
    const h = document.querySelector('h1').getBoundingClientRect(), c = document.querySelector('.one').getBoundingClientRect(); if (h.right > c.left - 10) o.push('headline runs into the No.1 figure'); return o; });
  if (bad.length) { await browser.close(); throw new Error('card layout: ' + [...new Set(bad)].join('; ')); }
  await page.screenshot({ path: path.join(out, file), type: 'jpeg', quality: 92 }); await browser.close();
};
if (type === 'makers') {
  // owner 2026-12-05: the buyer-side supply-chain post is a ranking IMAGE too (makers_episode.mjs), every day at globe.makersSlotUtc; own state file
  const MS = path.join(ROOT, 'state', 'makers.json'), ms = fs.existsSync(MS) ? JSON.parse(fs.readFileSync(MS, 'utf8')) : { index: 0, no: 0, runs: {} };
  const e = makersEpisode({ cats: cfg.categories, index: ms.index || 0 }), no = (ms.no || 0) + 1;
  const file = `who-makes-${e.slug}-${String(no).padStart(3, '0')}.jpg`;
  await cardShot(rankCardHtml({ rows: e.rows, accent: e.accent, photo: '', ...e.card,   // plain card: we have no photo that shows exactly this equipment (owner: a picture must match its subject)
    ctaLabel: 'Free supplier search:', cta: 'pick an industry and a country, see who is on the list.',
    note: 'Counts are from our own supplier list, not the whole market.', site: 'worldtradepro.com/suppliers' }), file);
  write('caption.txt', e.caption);
  write('manifest.json', { date: P, type, no, angle: e.angle, key: e.key, index: e.index, file, mb: +(fs.statSync(path.join(out, file)).size / 1e6).toFixed(2), caption: e.caption });
  console.log('built', file, e.angle, e.key);
  process.exit(0);
}
let ep, meta;
if (type === 'rank') {
  // owner 2026-12-05: the daily project post is a ranking IMAGE of one industry (rank_episode.mjs), not the fly-to globe video
  const r = await rankEpisode({ items: await feed(), today: dayBefore, state });
  write('checked.json', r.checked);
  if (r.skip) { write('manifest.json', { date: P, type, skip: r.skip }); console.log('SKIP:', r.skip); process.exit(3); }
  const no = (state.rankNo || 0) + 1, turn = (state.rankTurns?.[r.group.key] || 0);
  const html = rankCardHtml({ industry: r.group.label, lead: r.lead, week: r.week, rows: r.rows, accent: r.group.accent, photo: photoFor(r.group.key, turn) });
  const { chromium } = await import('playwright');
  const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'networkidle' }); await page.evaluate(() => document.fonts.ready); await page.waitForFunction(() => document.body.dataset.fit === '1');
  // the card must be whole: nothing below the frame, no block running into the next one, no cut text
  const bad = await page.evaluate(() => { const o = [], kids = [...document.body.children].filter((e) => !e.classList.contains('ph') && e.tagName !== 'SCRIPT');
    kids.forEach((e, n) => { const b = e.getBoundingClientRect(), nx = kids[n + 1]?.getBoundingClientRect(); if (nx && b.bottom > nx.top + 1) o.push(e.className + ' runs into the next block'); if (b.bottom > 1350) o.push(e.className + ' below the card'); });
    document.querySelectorAll('.r .w,.r .c,h1').forEach((e) => { if (e.scrollWidth > e.clientWidth + 1) o.push('cut: ' + e.textContent.slice(0, 40)); });
    const h = document.querySelector('h1').getBoundingClientRect(), c = document.querySelector('.one').getBoundingClientRect(); if (h.right > c.left - 10) o.push('headline runs into the No.1 figure'); return o; });
  if (bad.length) { await browser.close(); throw new Error('rank card layout: ' + bad.join('; ')); }
  const file = `top3-${r.group.key}-${String(no).padStart(3, '0')}.jpg`;
  await page.screenshot({ path: path.join(out, file), type: 'jpeg', quality: 92 }); await browser.close();
  write('caption.txt', r.caption);
  write('manifest.json', { date: P, type, no, group: r.group.key, groupIndex: r.groupIndex, days: r.days, picks: r.rows.map((x) => x.name), file, mb: +(fs.statSync(path.join(out, file)).size / 1e6).toFixed(2), caption: r.caption });
  console.log('built', file, r.group.key, r.days + ' days');
  process.exit(0);
}
if (type === 'project') {
  const no = state.projectNo + 1;
  const past = Object.values(state.runs || {}).filter((x) => x.postId && x.picks).flatMap((x) => x.picks);
  const r = await projectEpisode({ items: await feed(), day: dayBefore, no, past });
  write('checked.json', r.checked);
  if (r.skip) { write('manifest.json', { date: P, type, skip: r.skip }); console.log('SKIP:', r.skip); process.exit(3); }
  ep = r; meta = { no, day: dayBefore };
} else {
  const no = state.supplierNo + 1;
  const cats = cfg.categories;
  let lastErr;
  for (let k = 0; k < cats.length; k++) {   // a category that no longer passes the rules is skipped, not fatal
    const idx = (state.catIndex + k) % cats.length;
    try { ep = supplierEpisode(cats[idx], no); meta = { no, category: cats[idx], catIndex: idx }; break; } catch (e) { lastErr = e; console.log('skip category:', e.message); }
  }
  if (!ep) throw lastErr;
}
const script = addTimeline(ep.script);
write('script.json', script); write('dots.json', ep.dots); write('caption.txt', ep.caption);
const sh = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
sh(process.env.PYTHON || 'python3', [path.join(H, 'music.py'), path.join(out, 'script.json'), path.join(out, 'music.wav')]);
sh('node', [path.join(H, 'record.mjs'), path.join(out, 'script.json'), path.join(out, 'dots.json'), path.join(out, 'silent.mp4')]);
const file = `${type === 'project' ? 'daily-project-globe' : 'who-makes-it'}-${String(meta.no).padStart(3, '0')}.mp4`;
sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(out, 'silent.mp4'), '-i', path.join(out, 'music.wav'), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', path.join(out, file)]);
const mb = fs.statSync(path.join(out, file)).size / 1e6;
if (mb > 19) throw new Error(`video is ${mb.toFixed(1)} MB, over the jsDelivr limit`);
fs.rmSync(path.join(out, 'silent.mp4')); fs.rmSync(path.join(out, 'music.wav'));
write('manifest.json', { date: P, type, ...meta, picks: type === 'project' ? script.picks.map((p) => p.name) : undefined, file, mb: +mb.toFixed(1), duration: script.duration, caption: ep.caption });
console.log('built', file, mb.toFixed(1) + ' MB', script.duration + ' s');
