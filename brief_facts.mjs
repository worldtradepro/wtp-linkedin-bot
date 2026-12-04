// The project's deep-research brief as extra facts for the Infrastructure deep cards (owner 2026-12-04, "接进来").
// The benchmark account names 5-8 companies per post, each with a share, a scope or a number, and its best posts are projects BEFORE
// the award. Our tracker rows name one or two companies; the research brief (site table wp_wtp_pj_research, written by
// radar/project_research.py from dated public sources) holds the parties, the packages and the next steps.
// A brief is written by a model, so nothing from it is printed unchecked: a company is kept only when its name is found in the text of
// the brief's own source pages (opened here), and a brief older than MAX_AGE_DAYS is not used at all.
import { shortCo } from './fact_card.mjs';

const MAX_AGE_DAYS = 30;
const co = (s) => shortCo(String(s || '')).replace(/(\s+(Co|S|S\.A|Ltd|Limited|Inc|Corp|Corporation|PLC|LLC|AG|SE|NV|SpA)\.?)+$/i, '').replace(/[\s,]+$/, '').trim();
const GENERIC = /^(the|and|of|group|company|energy|power|oil|gas|national|international|engineering|construction|industries|holdings?|corporation|limited|new|china|saudi|abu|dhabi|india|indian|korea|japan|united|state|general|global|heavy|consortium|joint|venture)$/i;
// the word of a company name we look for in the source text: the first that is not generic ("Technip" of "Technip Energies")
const keyWord = (name) => { const w = String(name || '').replace(/\([^)]*\)/g, ' ').split(/[^A-Za-z0-9&À-ɏ]+/).filter((x) => x.length >= 3 || /^[A-Z0-9&]{2,}$/.test(x)); return (w.find((x) => !GENERIC.test(x)) || w[0] || '').toLowerCase(); };
const clsOf = (role) => { const r = String(role || '').toLowerCase();
  return /bidder|shortlist|prequal/.test(r) ? 'bidder' : /feed/.test(r) ? 'feed' : /epc|contractor|yard|builder|supplier/.test(r) ? 'builder' : /owner|operator|developer/.test(r) ? 'owner'
    : /partner|shareholder|stake/.test(r) ? 'partner' : /licensor/.test(r) ? 'licensor' : /financ|lender|bank/.test(r) ? 'money' : /offtake|buyer/.test(r) ? 'offtaker' : 'other'; };
const one = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').replace(/^our reading:\s*/i, '').trim(); return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, '') + '…'; };

// GET /wtp/v1/rs-brief?report_ids=<id> (bot secret). null when the project has no finished brief, or the site does not answer.
export async function fetchBrief(site, secret, reportId) {
  if (!site || !secret || !reportId) return null;
  try {
    const headers = { 'user-agent': 'wtp-linkedin-bot/1.0' }; if (process.env.WTP_CF_BYPASS) headers['x-wtp-bot'] = process.env.WTP_CF_BYPASS;
    const r = await fetch(`${site}/wp-json/wtp/v1/rs-brief?report_ids=${encodeURIComponent(reportId)}&secret=${encodeURIComponent(secret)}`, { headers });
    if (!r.ok) { console.log('  research brief: site answered ' + r.status); return null; }
    return (await r.json()).items?.[String(reportId)] || null;
  } catch (e) { console.log('  research brief failed: ' + String(e.message || e).slice(0, 80)); return null; }
}

// Open the brief's source pages and keep only what their text supports. Returns the facts.brief object, or null when too little is left.
// extraText = text we already hold for the project (the news article), so a company named there needs no second page.
export async function checkedBrief(ctx, brief, { today, extraText = '', maxPages = 6, log = () => {} } = {}) {
  if (!brief || !Array.isArray(brief.parties)) return null;
  const age = brief.done_at ? (Date.parse(today + 'T00:00:00Z') - Date.parse(String(brief.done_at).replace(' ', 'T') + 'Z')) / 864e5 : 999;
  if (!(age <= MAX_AGE_DAYS)) { log(`research brief is ${Math.round(age)} days old: not used`); return null; }
  let text = ' ' + String(extraText || '').toLowerCase(), opened = 0;
  const start = Date.now();
  for (const s of (brief.sources || []).filter((s) => /^https?:/.test(s?.url || '')).slice(0, maxPages)) {
    if (Date.now() - start > 90000) break;
    const page = await ctx.newPage();
    try { await page.goto(s.url, { waitUntil: 'domcontentloaded', timeout: 20000 }); await page.waitForTimeout(800);
      const t = (await page.evaluate(() => document.body?.innerText || '')).replace(/\s+/g, ' '); if (t.length > 400) { text += ' ' + t.toLowerCase(); opened++; }
    } catch { /* a page that does not open supports nothing */ } finally { await page.close().catch(() => {}); }
  }
  const has = (name) => { const k = keyWord(name); return k.length >= 2 && text.includes(k); };
  const seen = new Set(), parties = [], dropped = [];
  for (const p of brief.parties) {
    const company = co(p?.company); if (!company || /unnamed|undisclosed|unknown|not named|tbd|to be/i.test(company)) continue;
    const k = company.toLowerCase(); if (seen.has(k)) continue; seen.add(k);
    if (!has(company)) { dropped.push(company); continue; }
    // a note may carry a number or a share: keep it only when its figures are in the source text too
    let note = one(p.note, 70); const nums = note.match(/\d[\d,.]*/g) || [];
    if (nums.some((n) => !text.includes(n.replace(/[.,]$/, '')))) note = '';
    parties.push({ role: one(p.role, 28), cls: clsOf(p.role), company, note });
  }
  const packages = (Array.isArray(brief.procurement) ? brief.procurement : []).map((x) => ({ package: one(x?.package, 60), status: String(x?.status || '').toLowerCase(), holder: co(x?.holder), date: one(x?.date, 14) }))
    .filter((x) => x.package && /^(planned|tender open|bids in|awarded)$/.test(x.status) && (!x.holder || has(x.holder))
      && x.package.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length >= 5 && text.includes(w))).slice(0, 6);
  const next = (Array.isArray(brief.next_steps) ? brief.next_steps : []).map((x) => ({ when: one(x?.when, 22), what: one(x?.what, 80) })).filter((x) => x.when && x.what).slice(0, 2);
  log(`research brief (${String(brief.done_at).slice(0, 10)}): ${opened} source pages read, ${parties.length} companies found in them${dropped.length ? ', not found: ' + dropped.slice(0, 5).join(', ') : ''}`);
  if (!opened || parties.length < 2) return null;
  return { date: String(brief.done_at).slice(0, 10), pages: opened, sources: (brief.sources || []).length, parties, packages, next };
}
