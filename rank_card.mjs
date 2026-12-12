// "The week's biggest <industry> deals" as ONE image (owner 2026-12-05: the globe video carries too little for its length; the
// benchmark account's league-table image was one of its best posts). Look of our own site rankings (rankings/build_infographics.py,
// owner: "那个网站上有很多关于排名的，做的挺好的"): dark base, a photo of the industry behind the top, Oswald capitals with one accent
// word, a No. 1 callout, flags. Ranks 1-3 wear a gold, silver and bronze medal (owner: "金银铜牌").
// Rows come from the checked globe picks (name, where, chip, big, what, next).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isoOf } from './common.mjs';
const HERE = dirname(fileURLToPath(import.meta.url));
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const flag = (where) => { const i = isoOf(String(where || '').split('·')[0].trim().toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())).toLowerCase(); return i ? `https://cdn.jsdelivr.net/npm/flag-icons@7.2.3/flags/4x3/${i}.svg` : ''; };
const MEDALS = { 1: ['#F6C945', '#C9961A', '#FBE38A', '#5A3D00'], 2: ['#D5D9DF', '#8F969F', '#F1F3F6', '#30343A'], 3: ['#D48F52', '#9A5A24', '#EDBE93', '#4A2400'] };
const medal = (rank) => { const m = MEDALS[rank]; if (!m) return `<div class="k">${rank}</div>`;
  return `<svg class="md" viewBox="0 0 116 140"><path d="M30 0h22l14 44H44z" fill="#2f6fc4"/><path d="M86 0H64L50 44h22z" fill="#d23a30"/>
<circle cx="58" cy="86" r="50" fill="${m[1]}"/><circle cx="58" cy="86" r="42" fill="${m[0]}"/><circle cx="58" cy="86" r="42" fill="none" stroke="${m[2]}" stroke-width="3"/>
<text x="58" y="109" text-anchor="middle" font-family="Oswald" font-weight="700" font-size="64" fill="${m[3]}">${rank}</text></svg>`; };

// rows: [{ rank, name, where, chip, big, what, next }] in rank order; industry: "LNG"; week: "Week to 3 Dec 2026";
// photo: data URI of a photo we may put text on (CC0 / public domain / Unsplash / Pexels), '' = plain dark card
export function rankCardHtml({ industry, week, rows, lead = "The week's", accent = '#ff8a3d', photo = '', cta = 'projects like these that match your product, sent the same day on WhatsApp.', note = '',
  title = null, kicker = '', sub = '', oneLabel = 'NO.1', ctaLabel = 'Project Alerts:', site = 'worldtradepro.com/project-leads' }) {
  const logo = 'data:image/svg+xml;base64,' + readFileSync(join(HERE, 'globe', 'assets', 'wtp-logo.svg')).toString('base64');
  const top = rows[0];
  const [t1, t2, t3] = title || [lead, 'biggest', `${industry} deals`], five = rows.length > 3, longest = Math.max(t1.length, t2.length, t3.length), h1 = Math.max(60, Math.min(104, Math.floor(650 / (longest * 0.47))));
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=Oswald:wght@400;600;700&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--acc:${accent};--base:#07182a;--soft:#a9bbd3}
body{width:1080px;height:1350px;font-family:'IBM Plex Sans',sans-serif;background:var(--base);overflow:hidden;color:#fff;display:flex;flex-direction:column;position:relative}
body>*{flex:none;position:relative;z-index:2}
.ph{position:absolute;left:0;top:0;width:1080px;height:640px;z-index:0;overflow:hidden}
.ph img{width:100%;height:100%;object-fit:cover;object-position:68% 50%}
.ph::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgba(7,24,42,.88) 0%,rgba(7,24,42,.5) 48%,rgba(7,24,42,.12) 100%),linear-gradient(180deg,rgba(7,24,42,.3) 0%,rgba(7,24,42,0) 28%,rgba(7,24,42,.45) 76%,var(--base) 100%)}
.kick{padding:58px 64px 0;font:600 25px/1 'IBM Plex Sans';letter-spacing:.22em;text-transform:uppercase;color:var(--acc);display:flex;align-items:center;gap:16px}
.kick::before{content:'';width:44px;height:3px;background:var(--acc)}
.hd{display:flex;justify-content:space-between;align-items:flex-start;padding:18px 64px 0}
h1{font:700 ${h1}px/.95 'Oswald';white-space:nowrap;text-transform:uppercase;letter-spacing:-.005em;text-shadow:0 2px 22px rgba(0,0,0,.55)}
h1 em{font-style:normal;color:var(--acc)}
.one{flex:none;max-width:400px;text-align:right;padding-top:26px;text-shadow:0 2px 18px rgba(0,0,0,.7)}
.one small{display:block;font:600 22px/1 'IBM Plex Sans';letter-spacing:.2em;color:var(--acc)}
.one b{display:block;font:700 112px/1 'Oswald';margin-top:8px}
.one span{display:block;font:500 26px/1.2 'IBM Plex Sans';color:#dfe7f2;margin-top:6px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sub{padding:22px 64px 0;font:400 27px/1.3 'IBM Plex Sans';color:#dfe7f2;max-width:760px;text-shadow:0 1px 12px rgba(0,0,0,.6)}
.rows{flex:1 1 0;display:flex;flex-direction:column;gap:14px;margin:30px 44px 0;min-height:0}
.r{flex:1 1 0;background:rgba(255,255,255,.055);border:1px solid rgba(255,255,255,.16);border-radius:16px;display:flex;align-items:center;gap:22px;padding:0 28px 0 22px;min-height:0}
.r.first{border:2px solid var(--acc);background:rgba(255,255,255,.085)}
.r .k{flex:none;width:100px;height:100px;border-radius:16px;background:#fff;color:var(--base);font:700 66px/100px 'Oswald';text-align:center}
.r svg.md{flex:none;width:104px;height:126px}
.r .m{flex:1 1 auto;min-width:0}
.r .c{font:600 18px/1.2 'IBM Plex Sans';letter-spacing:.1em;text-transform:uppercase;color:var(--soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:10px}
.r .c img{height:20px;border-radius:2px;box-shadow:0 0 0 1px rgba(255,255,255,.35)}
.r .n{font:700 38px/1.1 'IBM Plex Sans';margin-top:5px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.r .w{font:500 25px/1.2 'IBM Plex Sans';margin-top:5px;color:#e6edf6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.r .x{font:400 21px/1.25 'IBM Plex Sans';color:var(--soft);margin-top:3px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.r .b{flex:none;font:700 70px/1 'Oswald';color:var(--acc)}
.rows.five{gap:10px;margin-top:22px}.five .r svg.md{width:74px;height:90px}.five .r .k{width:70px;height:70px;border-radius:12px;font:700 46px/70px 'Oswald';margin:0 2px}
.five .r .n{font-size:33px;margin-top:2px;-webkit-line-clamp:1}.five .r .w{font-size:22px;margin-top:2px}.five .r .c{font-size:16px}.five .r .b{font-size:60px}
.ft{margin:18px 64px 26px;padding-top:18px;border-top:2px solid var(--acc);display:flex;justify-content:space-between;align-items:flex-end;gap:24px}
.ft p{font:400 17px/1.4 'IBM Plex Sans';color:var(--soft);max-width:600px}.ft p b{color:#fff;font-weight:600}
.ft .wm{text-align:right;white-space:nowrap}.ft .wm span{display:inline-block;background:#fff;border-radius:8px;padding:7px 12px}.ft .wm img{height:34px;display:block}
.ft .wm u{display:block;text-decoration:none;font:600 21px/1 'IBM Plex Sans';color:var(--acc);margin-top:10px}
</style></head><body>
${photo ? `<div class="ph"><img src="${photo}"></div>` : ''}
<div class="kick">${esc(kicker || `Top ${rows.length} · ${week}`)}</div>
<div class="hd"><h1>${esc(t1)}<br><em>${esc(t2)}</em><br>${esc(t3)}</h1>
<div class="one"><small>${esc(oneLabel)}</small><b>${esc(top.big)}</b><span>${esc(top.name)}</span></div></div>
<div class="sub">${esc(sub || 'The biggest on our project list, ranked by the money figure published for each deal.')}</div>
<div class="rows${five ? ' five' : ''}">${rows.map((r) => `<div class="r${r.rank === 1 ? ' first' : ''}">${medal(r.rank)}
<div class="m"><div class="c">${flag(r.where) ? `<img src="${flag(r.where)}">` : ''}${esc(r.chip)}${five ? '' : ' · ' + esc(r.where)}</div><div class="n">${esc(r.name)}</div><div class="w">${esc(r.what)}</div>${r.next ? `<div class="x">${esc(r.next)}</div>` : ''}</div>
<div class="b">${esc(r.big)}</div></div>`).join('')}</div>
<div class="ft"><p><b>${esc(ctaLabel)}</b> ${esc(cta)}<br>${esc(note || 'Figures as published by the companies and the press; each one checked against its source.')}</p>
<div class="wm"><span><img src="${logo}"></span><u>${esc(site)}</u></div></div>
<script>
// the headline never reaches the No.1 figure: it shrinks until there is clear space between them
document.fonts.ready.then(() => { const h = document.querySelector('h1'), o = document.querySelector('.one'); let f = parseFloat(getComputedStyle(h).fontSize);
  while (f > 40 && h.getBoundingClientRect().right > o.getBoundingClientRect().left - 30) { f -= 2; h.style.fontSize = f + 'px'; }
  // 2026-12-12: a one-line row text that is too wide no longer fails the whole card (three runs lost the 12 Dec post): the line
  // first shrinks to 78% of its size, and if it is still too wide it is cut at a word with "…" so the build check sees no cut text
  document.querySelectorAll('.r .w,.r .c').forEach((e) => { const wide = () => e.scrollWidth > e.clientWidth + 1; if (!wide()) return;
    const f0 = parseFloat(getComputedStyle(e).fontSize); let s = f0; while (wide() && s > f0 * 0.78) { s -= 1; e.style.fontSize = s + 'px'; }
    if (!wide()) return; const t = [...e.childNodes].reverse().find((n) => n.nodeType === 3 && n.textContent.trim()); if (!t) return;
    const words = t.textContent.trim().split(/\\s+/); while (wide() && words.length > 1) { words.pop(); t.textContent = words.join(' ').replace(/[\\s,;:·(–-]+$/, '') + '…'; } });
  document.body.dataset.fit = '1'; });
</script>
</body></html>`;
}
