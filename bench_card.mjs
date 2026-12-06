// "Who will build / who builds" card in the look of the Gulf BD account the owner follows (2026-12-04: "颜色字体布局和选题要向对标账号学习"):
// photo band on top with an orange sweep and the flag, heavy black capitals as a question, one grey line of facts, orange section bars,
// orange-outlined rows (TEAM 1 | names). Company NAMES in type, no logos (trademarks). Every word comes from our fields; no model text.
//   bid race  : stage before award and >= 2 named bidders in the row  -> "WHO WILL BUILD ...?" + one row per bidder / team
//   award     : a named builder won                                   -> "WHO BUILDS ...?"     + builder / client / dates rows
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isoOf } from './common.mjs';
import { builderOf, isWin, valueText, ownerOf } from './deep_post.mjs';
import { eventWhat, soWhat, stageName, shortCo, artKey } from './fact_card.mjs';
import { refFor } from './capex_ref.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOGO = 'data:image/png;base64,' + readFileSync(join(HERE, 'assets', 'logo_white_v2.png')).toString('base64');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const flag = (c) => { const i = isoOf(c).toLowerCase(); return i ? `https://cdn.jsdelivr.net/npm/flag-icons@7.2.3/flags/4x3/${i}.svg` : ''; };
const day = (d) => (/^\d{4}-\d{2}-\d{2}/.test(d || '') ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : String(d || ''));
const poss = (s) => (/s$/i.test(s) ? s + '’' : s + '’s');
const co = (s) => shortCo(s).replace(/(\s+(Co|S|S\.A|Ltd|Limited)\.?)+$/i, '').replace(/[\s,]+$/, '').trim();

// named bidders of a row that is still open (raw contractors JSON: [{name, role}]); a loser or the winner of a closed tender is not a bidder
export function biddersOf(row) {
  if (Array.isArray(row?.bidders) && row.bidders.length) return row.bidders;
  const bb = /^S5/.test(String(row?.stage || '')) ? [] : (row?.brief?.parties || []).filter((p) => p.cls === 'bidder').map((p) => p.company);
  if (bb.length >= 2) return bb.slice(0, 5);
  if (Array.isArray(row?.bidders)) return row.bidders;
  let c = row?.contractors; if (typeof c === 'string') { try { c = JSON.parse(c); } catch { c = []; } }
  if (!Array.isArray(c) || /^S5/.test(String(row.stage || ''))) return [];
  const out = [];
  for (const x of c) { const n = co(x?.name || ''), role = String(x?.role || ''); if (n && /bid|shortlist|prequal|contender|consortium/i.test(role) && !/unsuccessful|lost|winning|successful/i.test(role) && !out.includes(n)) out.push(n); }
  return out.length >= 2 ? out.slice(0, 5) : [];
}
const isOpen = (f) => !isWin(f) && !/^S5/.test(String(f.stage || '')) && (f.brief?.parties || []).length >= 3;
export const benchKind = (f, row = f) => (biddersOf(row).length ? 'race' : isOpen(f) ? 'open' : isWin(f) && !/^(chinese|local|foreign|various|several|multiple)\b|\b(contractors|companies|firms)$/i.test(builderOf(f)) && !/^$|unnamed|undisclosed|unknown/i.test(ownerOf(f)) && (f.capacity || f.financing || /d{4}/.test(String(f.keyDates || ''))) ? 'award' : '');

// owner 2026-12-04: "一个颜色有点过度单调" -> "每一个类型的项目可以是一个颜色": the accent belongs to the project type, so the feed changes
// colour from post to post and a reader learns that blue is ships, green is solar. All dark enough for white type on the bars.
export const ACCENTS = {
  oilgas: '#e8641b', lng: '#d4500f', refinery: '#b3261e', pipeline: '#8d4a1f', gaspower: '#c2185b', fertilizer: '#6d7a12',
  ship: '#1565c0', port: '#00838f', rail: '#5b3fa8', power: '#b26a00', solar: '#1b8a4b', wind: '#0a8f8f', renewables: '#2e7d32',
  battery: '#7b1fa2', hydrogen: '#0277bd', datacenter: '#37474f', water: '#0b72b5', irrigation: '#2f8f6b', mine: '#795548', smelter: '#5d4037',
  silos: '#9e7a00', default: '#e8641b',
};
export const accentFor = (f) => ACCENTS[artKey(f.sector, f.subsector, f.name, f.capacity)] || ACCENTS.default;
// The headline question in several wordings with one meaning; the project name picks one, so the same project always reads the same.
const ASK = {
  will: [(s) => `Who will build ${s}?`, (s) => `Who wins ${s}?`, (s) => `${cap(s)}: who gets the job?`, (s) => `Still open: who builds ${s}?`],
  race: [(s) => `Who will build ${s}?`, (s) => `Who wins ${s}?`, (s) => `${cap(s)}: who gets the job?`, (s) => `Who is in the race for ${s}?`],
  won: [(s) => `Who builds ${s}?`, (s) => `Who won ${s}?`, (s) => `${cap(s)}: who got the job?`, (s) => `Who is building ${s}?`],
  ship: [(s) => `Who builds ${s}?`, (s) => `Which yard builds ${s}?`, (s) => `${cap(s)}: which yard got the order?`, (s) => `Who won the order for ${s}?`],
  feed: [(s) => `Who designs ${s}?`, (s) => `Who won the FEED for ${s}?`, (s) => `${cap(s)}: who does the FEED?`],
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export function askLine(s, { future = false, race = false, ship = false, feed = false, seed = '' } = {}) {
  const set = race ? ASK.race : future ? ASK.will : feed ? ASK.feed : ship ? ASK.ship : ASK.won;
  return set[hash(seed) % set.length](s);
}
// Everything the card SAYS (both looks share it): headline, fact line, rows, open packages, typical cost split, bottom line.
export function benchData(f, { row = null, accent = '' } = {}) {
  const bidders = biddersOf(row || f), race = bidders.length > 0, con = builderOf(f), owner = ownerOf(f), val = valueText(f), what0 = eventWhat(f).replace(/\u00a0/g, ' '), what = owner && what0.toLowerCase().startsWith(owner.toLowerCase() + ' ') ? what0.slice(owner.length + 1) : what0;
  const reported = day(f.reportDate), ship = /^Shipyard/.test(f.contractorLabel || '');
  const open = !race && isOpen(f), bp = f.brief?.parties || [], grp = (c) => bp.filter((p) => p.cls === c);
  const names = (a) => a.slice(0, 4).map((p) => p.company + (a.length <= 2 && p.note ? ` (${p.note})` : '')).join(a.length <= 2 ? ' + ' : ' · ');
  // owner 2026-12-05: every card opened "Who builds ..." -> "可以不变原意，只变语言": same question, the wording rotates by project
  const own = owner.replace(/\s*\([^)]*$/, '');   // "BarMar consortium (Enagás, GRTgaz)" is cut at its comma by ownerOf
  const subj = (v) => `${own && !/unnamed|undisclosed|unknown/i.test(own) ? poss(own) + ' ' : 'the '}${v ? v + ' ' : ''}${what}`;
  const ask = (v) => askLine(subj(v), { future: race || open, race, ship, feed: f.eventType === 'Study/FEED', seed: f.name || what });
  const head = ask(val);
  const sub = [f.country, race ? `bids reported ${reported}` : open ? `${stageName(f.stage) || 'before award'}, reported ${reported}` : `${ship ? 'order' : 'award'} reported ${reported}`, f.capacity && f.capacity.length <= 44 ? f.capacity : ''].filter(Boolean).join(' · ');
  let kd = f.keyDates; if (typeof kd === 'string') { try { kd = JSON.parse(kd); } catch { kd = []; } }
  const dates = (Array.isArray(kd) ? kd : []).filter((x) => /^\d{4}/.test(x?.date || '') && x?.label).sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(0, 3)
    .map((x) => `${/^\d{4}-\d{2}-\d{2}/.test(x.date) ? day(x.date) : x.date}: ${String(x.label).replace(/\s+/g, ' ').trim().toLowerCase()}`).join(' · ');
  const others = grp('builder').filter((p) => !con || p.company.toLowerCase() !== con.toLowerCase());
  const rows = race ? [...bidders.map((b, i) => [`Team ${i + 1}`, b + ((x) => (x?.note ? ` (${x.note})` : ''))(bp.find((p) => p.company === b))]), ['FEED', names(grp('feed'))]].filter(([, x]) => x).slice(0, 5)
    : open ? [['Owner', names(grp('owner')) || owner], ['Partners', names(grp('partner'))], ['FEED', names(grp('feed'))], ['Licensor', names(grp('licensor'))], ['Picked so far', names(grp('builder'))], ['Money', names(grp('money')) || f.financing], ['Scope', f.capacity && f.capacity.length <= 60 ? f.capacity : '']].filter(([, x]) => x).slice(0, 5)
    : [[ship ? 'Shipyard' : f.eventType === 'Study/FEED' ? 'FEED' : 'Contractor', con], ['Also building', names(others)], ['Client', owner], ['Partners', names(grp('partner'))], ['FEED', f.eventType === 'Study/FEED' ? '' : names(grp('feed'))], ['Money', names(grp('money')) || f.financing], ['Scope', f.capacity && f.capacity.length <= 60 ? f.capacity : ''], ['Dates', dates]].filter(([, x]) => x).slice(0, 5);
  const openPk = (f.brief?.packages || []).filter((x) => x.status !== 'awarded').slice(0, rows.length >= 4 ? 2 : 3);
  const dense = rows.length + (openPk.length >= 2 ? openPk.length : 0) >= 6;
  const ref = openPk.length >= 2 ? null : refFor(f), packs = ref ? ref.packages.slice(0, 3) : [];
  const bottom = open ? `${soWhat(f)} No builder is named yet: vendor lists form before the award.` : race ? 'No award yet. Vendor lists form now, before the award: bidders ask suppliers for quotes at this stage.'
    : `${soWhat(f)} The vendor list to get on is ${poss(con)}.`;
  const ac = accent || accentFor(f);
  const secTitle = race ? `Bidders named, as reported ${reported}` : open ? `Who is in so far, reported ${reported}` : `Who is in, reported ${reported}`;
  // the infographic shows the money as its own hook number, so its question leaves the value out
  const qHead = ask('');
  return { race, open, val, what, head, qHead, sub, rows, openPk, dense, ref, packs, bottom, ac, reported, secTitle };
}

export function benchCardHtml(f, { row = null, accent = '', photo = '', photoCredit = '', cta = 'projects like this that match your product, sent the same day on WhatsApp.' } = {}) {
  const { race, open, head, sub, rows, openPk, dense, ref, packs, bottom, ac, reported } = benchData(f, { row, accent });
  const fs = head.length <= 40 ? 76 : head.length <= 58 ? 64 : head.length <= 82 ? 54 : 46;
  const rowFs = rows.length <= 3 ? 46 : 38;
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800;900&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--or:${ac};--ink:#111;--grey:#6b6b6b;--navy:#0f2d5e}
body{width:1080px;height:1350px;font-family:'Montserrat',sans-serif;background:#fff;overflow:hidden;color:var(--ink);display:flex;flex-direction:column}
.ph{flex:1 1 0;min-height:150px;max-height:520px;position:relative;overflow:hidden;background:color-mix(in srgb,var(--or) 18%,#fff)}
.ph img.p{position:absolute;left:0;top:0;width:${flag(f.country) ? 780 : 1080}px;height:100%;object-fit:cover;object-position:50% 45%}
.ph svg{position:absolute;left:0;bottom:-1px;width:100%;height:46px}
.ph .side{position:absolute;right:0;top:0;bottom:0;width:300px;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding-bottom:30px}
.ph .side img.f{height:min(100px,46%);border-radius:4px;box-shadow:0 0 0 1px rgba(0,0,0,.18)}
.ph .side span{background:var(--navy);border-radius:8px;padding:7px 12px}.ph .side span img{height:34px;display:block}
.ph i{position:absolute;left:10px;top:8px;font:500 12px 'Montserrat';font-style:normal;color:#fff;background:rgba(0,0,0,.55);padding:3px 8px;border-radius:4px}
h1,.sub,.sec,.box,.bl,.cta,.ft{flex:none}
h1{font:900 ${fs}px/1.0 'Montserrat';text-transform:uppercase;letter-spacing:-.02em;padding:8px 40px 0;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.sub{padding:10px 40px 0;font:700 25px/1.2 'Montserrat';color:var(--grey);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sec{margin:16px 28px 0;background:var(--or);color:#fff;border-radius:14px 14px 0 0;padding:10px 20px;font:800 30px/1.1 'Montserrat';display:flex;justify-content:space-between;align-items:center;gap:12px}
.sec small{font:700 12px/1 'Montserrat';white-space:nowrap}
.box{margin:0 28px;border:3px solid var(--or);border-top:0;border-radius:0 0 14px 14px;padding:${dense ? '9px 12px' : '12px 14px'};display:flex;flex-direction:column;gap:${dense ? 7 : 10}px}
.r{border:3px solid var(--or);border-radius:16px;display:grid;grid-template-columns:290px 1fr;align-items:center;min-height:${dense ? 56 : rows.length <= 3 ? 82 : 66}px}
.r b{font:900 30px/1 'Montserrat';color:var(--or);text-transform:uppercase;padding:0 0 0 22px}
.r span{font:800 ${rowFs}px/1.05 'Montserrat';padding:0 18px 0 24px;margin:8px 0;border-left:3px solid var(--or);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.r span.s{font-size:${Math.min(rowFs, 28)}px;font-weight:700}
.pk{display:grid;grid-template-columns:repeat(${packs.length || 1},1fr);gap:10px}
.pk div{border:3px solid var(--or);border-radius:14px;padding:10px 12px;text-align:center}
.pk b{display:block;font:900 46px/1 'Montserrat';color:var(--or)}.pk span{display:block;font:700 18px/1.15 'Montserrat';margin-top:4px}
.bl{margin:14px 28px 0;background:var(--ink);color:#fff;border-radius:14px;padding:14px 22px;font:700 25px/1.2 'Montserrat'}
.bl b{color:color-mix(in srgb,var(--or) 45%,#fff);text-transform:uppercase;font-weight:900}
.cta{margin:10px 28px 0;border:3px solid var(--or);border-radius:14px;padding:10px 20px;font:700 22px/1.2 'Montserrat';text-align:center}
.cta b{color:var(--or);font-weight:900;text-transform:uppercase}.cta small{display:block;font:800 21px/1.2 'Montserrat';color:var(--or);margin-top:3px}
.ft{margin:10px 28px 12px;display:flex;justify-content:space-between;gap:18px;font:500 13px/1.35 'Montserrat';color:var(--grey)}
.ft div:last-child{text-align:right;min-width:300px}.ft b{color:var(--ink)}
</style></head><body>
<div class="ph">${photo ? `<img class="p" src="${photo}">` : ''}${flag(f.country) ? `<div class="side"><img class="f" src="${flag(f.country)}"><span><img src="${LOGO}"></span></div>` : ''}
<svg viewBox="0 0 1080 46" preserveAspectRatio="none"><path d="M0 46 L0 30 Q 300 -14 700 16 T 1080 4 L1080 46 Z" fill="#fff"/><path d="M0 30 Q 300 -14 700 16 T 1080 4" fill="none" stroke="${ac}" stroke-width="9"/></svg>
${photoCredit ? `<i>${esc(photoCredit)}</i>` : ''}</div>
<h1>${esc(head)}</h1>
<div class="sub">${esc(sub)}</div>
<div class="sec">${esc(race ? `Bidders named, as reported ${reported}` : open ? `Who is in so far, reported ${reported}` : `Who is in, reported ${reported}`)}<small>© World Trade Pro Research</small></div>
<div class="box">${rows.map(([k, x]) => `<div class="r"><b>${esc(k)}</b><span${String(x).length > 34 ? ' class="s"' : ''}>${esc(x)}</span></div>`).join('')}</div>
${openPk.length >= 2 ? `<div class="sec">Packages still to be let<small>Research brief, ${esc(day(f.brief.date))}</small></div><div class="box">${openPk.map((x) => `<div class="r"><b>${esc(x.status)}</b><span class="s">${esc(x.package)}${x.date ? ' · ' + esc(x.date) : ''}</span></div>`).join('')}</div>` : ''}
${packs.length ? `<div class="sec">What gets bought, typical share of build cost<small>Not this project’s contract</small></div><div class="box"><div class="pk">${packs.map((p) => `<div><b>${esc(p.share)}%</b><span>${esc(p.name)}</span></div>`).join('')}</div></div>` : ''}
<div style="flex:0 1 20px"></div>
<div class="bl"><b>Bottom line:</b> ${esc(bottom)}</div>
<div class="cta"><b>Project Alerts:</b> ${esc(cta)}<small>worldtradepro.com/project-leads</small></div>
<div class="ft"><div>Sources: ${esc(f.source || 'public reports')}${reported ? ', ' + esc(reported) : ''}${ref ? '; package shares: ' + esc(ref.source || 'published reference') : ''}${f.brief ? `; World Trade Pro research brief, ${esc(day(f.brief.date))} (${f.brief.pages} public source pages read)` : ''}.</div><div><b>Own infographic © World Trade Pro Research</b><br>Share with credit · worldtradepro.com</div></div>
</body></html>`;
}

// 2026-12-05 owner ("非常好" on the IJmuiden Ver sample, then "接进去"): the same facts as an INFOGRAPHIC - the money as a hook number,
// the question, our tracker stage as an S1-S5 bar, the rows, open packages or the typical cost split as one stacked bar, bottom line.
// Layout of the sample built in the strategy session (bench_infographic.mjs there); the words come from benchData(), no model text.
const STEPS = [['S1', 'Lead'], ['S2', 'Development'], ['S3', 'Decision'], ['S4', 'Tender'], ['S5', 'Awarded']];
const PALETTE = ['#0f2d5e', '#e8641b', '#1b8a4b', '#6d7a12', '#7b1fa2'];
export function benchInfographicHtml(f, { row = null, accent = '', photo = '', photoCredit = '', cta = 'Projects like this for your product, same day on WhatsApp' } = {}) {
  const d = benchData(f, { row, accent }), ac = d.ac;
  const cur = STEPS.findIndex(([k]) => k === String(f.stage || '').slice(0, 2));
  const hook = d.val || '';
  const hookFs = hook.length <= 6 ? 190 : hook.length <= 9 ? 150 : hook.length <= 13 ? 112 : 88;
  const hookSub = f.capacity && f.capacity.length <= 34 ? f.capacity : '';
  const head = hook ? d.qHead : d.head;
  const hasPk = d.openPk.length >= 2, bar = !hasPk && d.packs.filter((p) => p.share >= 8);
  const rows = d.rows.slice(0, hasPk || (bar && bar.length) ? 4 : 5);
  const qFs = head.length <= 50 ? 54 : head.length <= 80 ? 48 : head.length <= 110 ? 42 : 36;
  const day = (s) => (/^\d{4}-\d{2}-\d{2}/.test(s || '') ? new Date(s.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : String(s || ''));
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800;900&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{width:1080px;height:1350px;font-family:'Montserrat',sans-serif;background:#fff;overflow:hidden;color:#111;display:flex;flex-direction:column}
body>*{flex:none}
.ph{flex:4 1 0;min-height:120px;max-height:${photo ? 470 : 170}px;position:relative;overflow:hidden;background:color-mix(in srgb,${ac} 18%,#fff)}
.ph>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 45%}
.ph svg{position:absolute;left:0;bottom:-1px;width:100%;height:46px}
.ph .tag{position:absolute;left:24px;top:20px;background:#0f2d5e;border-radius:8px;padding:8px 14px}
.ph .tag img{height:52px;display:block}
.ph .cr{position:absolute;right:0;top:0;background:rgba(11,22,38,.72);color:#fff;font:600 14px/1.3 'Montserrat';padding:6px 12px;border-bottom-left-radius:8px;max-width:78%}
.hook{padding:6px 40px 0;font:900 ${hookFs}px/0.92 'Montserrat';color:${ac};letter-spacing:-.03em;white-space:nowrap}
.hook small{display:block;font:800 26px/1.1 'Montserrat';color:#6b6b6b;letter-spacing:0;margin-top:8px;white-space:normal}
.q{padding:12px 40px 0;font-weight:900;font-size:calc(${qFs}px * var(--k) * var(--qk));line-height:1.02;font-family:'Montserrat';text-transform:uppercase;letter-spacing:-.01em;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.sub{padding:8px 40px 0;font:700 24px/1.2 'Montserrat';color:#6b6b6b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.stepper{margin:14px 40px 0;display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
.stepper div{height:calc(62px * var(--k));border-radius:10px;background:#eef1f5;color:#6b6b6b;display:flex;flex-direction:column;justify-content:center;align-items:center;font:800 17px/1.05 'Montserrat';text-transform:uppercase}
.stepper div b{font:900 22px/1 'Montserrat'}
.stepper div.on{background:${ac};color:#fff}
.sec{margin:16px 40px 0;background:${ac};color:#fff;border-radius:12px 12px 0 0;padding:9px 18px;font:800 calc(25px * var(--k))/1.1 'Montserrat';display:flex;justify-content:space-between;align-items:center;gap:12px}
.sec small{font:700 13px 'Montserrat';white-space:nowrap}
.box{margin:0 40px;border:3px solid ${ac};border-top:0;border-radius:0 0 12px 12px;padding:10px 14px;display:flex;flex-direction:column;gap:8px}
.r{border:3px solid ${ac};border-radius:14px;display:grid;grid-template-columns:calc(215px * var(--k)) 1fr;align-items:center;min-height:calc(52px * var(--k) * var(--k))}
.r b{font:900 calc(24px * var(--k))/1 'Montserrat';color:${ac};text-transform:uppercase;padding-left:16px}
.r span{font:800 calc(30px * var(--k))/1.08 'Montserrat';padding:0 16px;margin:7px 0;border-left:3px solid ${ac};display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.r span.s{font-size:calc(24px * var(--k));font-weight:700}
.pk{display:flex;height:calc(60px * var(--k));border-radius:10px;overflow:hidden}
.pk div{height:100%;display:flex;flex-direction:column;justify-content:center;align-items:center;color:#fff;font:800 14px/1.1 'Montserrat';text-align:center;padding:0 6px;overflow:hidden}
.pk div b{font:900 21px/1 'Montserrat'}
:root{--k:1;--qk:1}
.gap,.sp{flex:1 1 0;min-height:6px}
.fit .gap,.fit .sp{display:none}.fit .ph{flex:none;height:${photo ? 300 : 150}px}
.bl{background:#111;color:#fff;border-radius:14px;margin:0 40px;padding:13px 22px;font:700 calc(23px * var(--k))/1.25 'Montserrat'}
.bl b{color:color-mix(in srgb,${ac} 45%,#fff);text-transform:uppercase;font-weight:900}
.cta{margin:10px 40px 0;border:3px solid ${ac};border-radius:14px;padding:9px 18px;font:700 21px/1.2 'Montserrat';text-align:center}
.cta small{display:block;font:800 20px/1.2 'Montserrat';color:${ac};margin-top:2px}
.ft{margin:8px 40px 12px;font:500 13px/1.35 'Montserrat';color:#6b6b6b}
.ft b{color:#111}
</style></head><body>
<div class="ph">${photo ? `<img src="${photo}" alt="">` : ''}<div class="tag"><img src="${LOGO}" alt=""></div>${photoCredit ? `<div class="cr">${esc(photoCredit)}</div>` : ''}
<svg viewBox="0 0 1080 46" preserveAspectRatio="none"><path d="M0 46 L0 30 Q 300 -14 700 16 T 1080 4 L1080 46 Z" fill="#fff"/><path d="M0 30 Q 300 -14 700 16 T 1080 4" fill="none" stroke="${ac}" stroke-width="9"/></svg></div>
${hook ? `<div class="hook">${esc(hook)}${hookSub ? `<small>${esc(hookSub)}</small>` : ''}</div>` : ''}
<div class="sp"></div><div class="q">${esc(head)}</div>
<div class="sub">${esc(d.sub)}</div>
<div class="sp"></div>${cur >= 0 ? `<div class="stepper">${STEPS.map(([k, l], i) => `<div class="${i === cur ? 'on' : ''}"><b>${k}</b>${l}</div>`).join('')}</div>` : ''}
<div class="sp"></div>${rows.length ? `<div class="sec">${esc(d.secTitle)}<small>© World Trade Pro Research</small></div><div class="box">${rows.map(([k, x]) => `<div class="r"><b>${esc(k)}</b><span${String(x).length > 30 ? ' class="s"' : ''}>${esc(x)}</span></div>`).join('')}</div>` : ''}
${hasPk ? `<div class="sec">Packages still to be let<small>Research brief, ${esc(day(f.brief.date))}</small></div><div class="box">${d.openPk.map((x) => `<div class="r"><b>${esc(x.status)}</b><span class="s">${esc(x.package)}${x.date ? ' · ' + esc(x.date) : ''}</span></div>`).join('')}</div>` : ''}
<div class="sp"></div>${bar && bar.length ? `<div class="sec">What gets bought<small>typical share of build cost, not this project’s contract</small></div><div class="box"><div class="pk">${bar.map((p, i) => `<div style="flex:${p.share};background:${PALETTE[i % PALETTE.length]}"><b>${esc(p.share)}%</b>${esc(p.name)}</div>`).join('')}</div></div>` : ''}
<div class="gap"></div>
<div class="bl"><b>Bottom line:</b> ${esc(d.bottom)}</div>
<div class="cta"><b>Project Alerts</b> · ${esc(cta)}<small>worldtradepro.com/project-leads</small></div>
<div class="ft"><b>Sources:</b> ${esc(f.source || 'public reports')}${d.reported ? ', ' + esc(d.reported) : ''}${bar && bar.length && d.ref ? '; package shares: ' + esc(d.ref.source || 'published reference') : ''}${f.brief ? `; World Trade Pro research brief, ${esc(day(f.brief.date))} (${f.brief.pages} public source pages read)` : ''}. Own infographic © World Trade Pro Research · Share with credit.</div>
<script>(function(){const fit=()=>{const b=document.body,r=document.documentElement,ft=document.querySelector('.ft');b.classList.add('fit');const q=document.querySelector('.q'),qok=()=>!q||q.scrollHeight<=q.clientHeight+parseFloat(getComputedStyle(q).lineHeight)/2,ok=()=>ft.getBoundingClientRect().bottom+12<=1350&&qok();let qk=1;while(!qok()&&qk>0.72){qk-=0.04;r.style.setProperty('--qk',qk.toFixed(2));}let k=1;while(k<1.4){r.style.setProperty('--k',(k+0.05).toFixed(2));if(!ok()){r.style.setProperty('--k',k.toFixed(2));break;}k+=0.05;}b.classList.remove('fit');};(document.fonts&&document.fonts.ready?document.fonts.ready:Promise.resolve()).then(fit);})();</script>
</body></html>`;
}
