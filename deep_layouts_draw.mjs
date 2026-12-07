// Main page 09:00 deep card, six layouts on one skeleton (owner 2026-12-06: "按这几种做模板，先出样图").
// Skeleton = the benchmark account's card, as our bench_card.mjs already draws it: photo band with an accent wave + flag box,
// heavy capitals headline with the money in it, one grey fact line, a middle block that depends on the post type, 3 KPI tiles,
// dark bottom line (what gets bought next), Project Alerts bar, sources + "Own infographic © World Trade Pro Research".
// Middle blocks (one per post type, see 社交媒体视频质量提升/infographic模版库/README.md):
//   teams      before award, named bidding teams              (alexei/01, 02)
//   winners    several awards by one buyer / a league table   (alexei/03, 07)
//   shares     new owner / operator, shareholding             (alexei/04)
//   timeline   a deadline is coming: dated steps + countdown  (alexei/06)
//   lowbids    tender cancelled / re-bid: last round's bids   (alexei/05)
//   moneysteps approved, no EPC let yet: money steps + status (alexei/08)
// Company NAMES in type, no logos (trademarks). Every word comes from the spec; nothing is made up here.
import { readFileSync } from 'node:fs';
const LOGO = 'data:image/png;base64,' + readFileSync(new URL('./assets/wtp-logo-horizontal-color-240.png', import.meta.url)).toString('base64');
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const flagUrl = (iso) => `https://cdn.jsdelivr.net/npm/flag-icons@7.2.3/flags/4x3/${String(iso).toLowerCase()}.svg`;
// Flag-filled bars (benchmark league table, owner 2026-12-07): the bar IS the flag of the country where the work is.
// Each country gets an equal segment; in a segment the flag sits at its own shape on the left, and the rest of the
// segment is the flag's right-hand edge stretched (so stripes run on, a plain field stays plain, emblems never distort).
const isosOf = (r) => (r.isos || (r.iso ? [r.iso] : [])).filter(Boolean);
// Local flag files (assets/flags/<iso>.svg, flag-icons MIT); the stretched copy needs preserveAspectRatio="none".
const flagSvg = (iso) => { try { return readFileSync(new URL(`./assets/flags/${String(iso).toLowerCase()}.svg`, import.meta.url), 'utf8'); } catch { return null; } };
const dataUri = (svg) => 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
const segs = (r) => isosOf(r).map((iso) => { const svg = flagSvg(iso);
  if (!svg) { const u = flagUrl(iso); return `<i style="background:url(${u}) left center/auto 100% no-repeat"></i>`; }
  const stretched = svg.replace('<svg ', '<svg preserveAspectRatio="none" ');
  return `<i style="background:url(${dataUri(svg)}) left center/auto 100% no-repeat,url(${dataUri(stretched)}) right center/8000% 100% no-repeat"></i>`; }).join('');
const barS = (r, w) => `<s style="width:${w}"${isosOf(r).length ? ' class="fb"' : ''}>${segs(r)}</s>`;
// **text** in a headline = accent colour
const mark = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<em>$1</em>');
const bar = (num, max, min = 4) => `calc((100% - 170px) * ${Math.max(min, Math.round((num / max) * 100)) / 100})`;

function middle(m) {
  if (m.type === 'teams') {
    return `<div class="sec">${esc(m.title)}<small>${esc(m.note || '')}</small></div><div class="box">${m.rows.map((r) =>
      `<div class="r tm"><b>${esc(r.label)}</b><span>${r.team ? `<small>${esc(r.team)}</small>` : ''}${r.names.map(esc).join('<i> · </i>')}</span></div>`).join('')}</div>`;
  }
  if (m.type === 'winners' && m.grid) {
    return `<div class="sec">${esc(m.title)}<small>${esc(m.note || '')}</small></div><div class="box"><div class="gr">${m.rows.map((r) =>
      `<div${r.value ? ' class="hv"' : ''}><b>${esc(r.name)}</b><span>${esc(r.what || '')}${r.value ? ` · <strong>${esc(r.value)}</strong>` : ''}</span></div>`).join('')}</div>
      ${m.total ? `<div class="tot"><b>${esc(m.total.value)}</b><span>${esc(m.total.label)}</span></div>` : ''}</div>`;
  }
  if (m.type === 'winners') {
    const max = Math.max(...m.rows.map((r) => r.num));
    return `<div class="sec">${esc(m.title)}<small>${esc(m.note || '')}</small></div><div class="box">${m.rows.map((r, i) =>
      `<div class="w">${m.ranked ? `<u>${i + 1}</u>` : ''}<b>${esc(r.name)}<small>${esc(r.what || '')}</small></b><div class="bw">${barS(r, bar(r.num, max))}<strong>${esc(r.value)}</strong></div></div>`).join('')}
      ${m.total ? `<div class="tot"><b>${esc(m.total.value)}</b><span>${esc(m.total.label)}</span></div>` : ''}</div>`;
  }
  if (m.type === 'shares') {
    return `<div class="sec">${esc(m.title)}<small>${esc(m.note || '')}</small></div><div class="box">${m.rows.map((r) =>
      `<div class="sh"><b>${r.iso ? `<img src="${flagUrl(r.iso)}">` : ''}${esc(r.name)}</b><div class="bw">${barS(r, bar(r.pct, 100, 3))}<strong>${esc(r.pct)}%</strong></div></div>`).join('')}
      ${m.parties?.length ? `<div class="pt">${m.parties.map((p) => `<div><small>${esc(p.k)}</small><b>${esc(p.v)}</b></div>`).join('')}</div>` : ''}
      ${m.before ? `<div class="pv">${esc(m.before)}</div>` : ''}</div>`;
  }
  if (m.type === 'timeline') {
    return `<div class="sec">${esc(m.title)}${m.countdown ? `<span class="cd">${esc(m.countdown)}</span>` : `<small>${esc(m.note || '')}</small>`}</div><div class="box tl">
      <div class="line"></div><div class="steps" style="grid-template-columns:repeat(${m.steps.length},1fr)">${m.steps.map((s) =>
      `<div class="st${s.now ? ' now' : ''}"><i></i><b>${esc(s.date)}</b><span>${esc(s.text)}</span></div>`).join('')}</div>
      ${m.rows?.length ? `<div class="kv">${m.rows.map((r) => `<div><small>${esc(r.k)}</small><b>${esc(r.v)}</b></div>`).join('')}</div>` : ''}</div>`;
  }
  if (m.type === 'lowbids') {
    const max = Math.max(...m.rows.map((r) => r.num));
    return `<div class="sec">${esc(m.title)}<small>${esc(m.note || '')}</small></div><div class="box"><div class="lh">${(m.heads || ['Package', 'Lowest bidder', 'Bid']).map((h) => `<span>${esc(h)}</span>`).join('')}</div>${m.rows.map((r) =>
      `<div class="lb"><b>${esc(r.pkg)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</b><em>${esc(r.bidder)}</em><div class="bw">${barS(r, bar(r.num, max))}<strong>${esc(r.value)}</strong></div></div>`).join('')}</div>`;
  }
  if (m.type === 'moneysteps') {
    const max = Math.max(...m.rows.map((r) => r.num));
    return `<div class="sec">${esc(m.title)}<small>${esc(m.note || '')}</small></div><div class="box">${m.rows.map((r) =>
      `<div class="ms"><b>${esc(r.label)}<small>${esc(r.date)} <i${r.pending ? ' class="pd"' : ''}>${esc(r.status)}</i></small></b><div class="bw">${barS(r, bar(r.num, max))}<strong>${esc(r.value)}</strong></div></div>`).join('')}
      ${m.parties?.length ? `<div class="pt">${m.parties.map((p) => `<div><small>${esc(p.k)}</small><b>${esc(p.v)}</b></div>`).join('')}</div>` : ''}</div>`;
  }
  throw new Error('unknown middle type ' + m.type);
}

export function cardHtml(c) {
  const ac = c.accent || '#e8641b';
  const hs = c.headSize || 62;
  return `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800;900&display=block" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--ac:${ac};--ink:#111;--grey:#5f6670;--tint:color-mix(in srgb,var(--ac) 10%,#fff)}
body{width:1080px;height:1350px;font-family:Montserrat,sans-serif;background:#fff;overflow:hidden;color:var(--ink);display:flex;flex-direction:column}
.ph{flex:1 1 0;min-height:170px;max-height:560px;position:relative;overflow:hidden;background:var(--tint)}
.ph img.p{position:absolute;left:0;top:0;width:790px;height:100%;object-fit:cover;object-position:${c.photo?.pos || '50% 50%'}}
.ph .side{position:absolute;right:0;top:0;bottom:0;width:290px;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding-bottom:34px}
.ph .fl{display:flex;gap:10px}.ph .fl img{height:${(c.flags || []).length > 1 ? 64 : 92}px;border-radius:4px;box-shadow:0 0 0 1px rgba(0,0,0,.18)}
.ph .fl span{display:block;text-align:center;font:800 13px Montserrat;letter-spacing:.06em;color:var(--grey);margin-top:4px}
.ph img.logo{width:200px}
.ph svg{position:absolute;left:0;bottom:-1px;width:100%;height:46px}
.ph i.cr{position:absolute;left:10px;top:8px;font:600 12px Montserrat;font-style:normal;color:#fff;background:rgba(0,0,0,.55);padding:3px 8px;border-radius:4px}
.kick{flex:none;padding:6px 40px 0;font:800 20px Montserrat;letter-spacing:.12em;color:var(--ac);text-transform:uppercase}
h1{flex:none;font:900 ${hs}px/1.0 Montserrat;text-transform:uppercase;letter-spacing:-.02em;padding:6px 40px 0}
h1 em{font-style:normal;color:var(--ac)}
.sub{flex:none;padding:10px 40px 0;font:700 23px/1.25 Montserrat;color:var(--grey)}
.sec{flex:none;margin:16px 28px 0;background:var(--ac);color:#fff;border-radius:14px 14px 0 0;padding:9px 20px;font:800 26px/1.1 Montserrat;display:flex;justify-content:space-between;align-items:center;gap:12px}
.sec small{font:700 13px/1.1 Montserrat;white-space:nowrap;opacity:.95}
.box{flex:none;margin:0 28px;border:3px solid var(--ac);border-top:0;border-radius:0 0 14px 14px;padding:12px 14px;display:flex;flex-direction:column;gap:9px}
/* teams */
.r{border:3px solid var(--ac);border-radius:14px;display:grid;grid-template-columns:200px 1fr;align-items:center;min-height:74px}
.r b{font:900 28px/1 Montserrat;color:var(--ac);text-transform:uppercase;padding-left:20px}
.r span{font:800 27px/1.15 Montserrat;padding:8px 16px 8px 22px;border-left:3px solid var(--ac)}.r span i{font-style:normal;color:var(--ac)}.r span small{display:block;font:800 17px/1.2 Montserrat;color:var(--ac);text-transform:uppercase;letter-spacing:.04em;margin-bottom:3px}
/* bars shared */
.bw{position:relative;display:flex;align-items:center;gap:12px;height:44px}
.bw s{display:block;height:40px;background:var(--ac);border-radius:6px;flex:none;}
.bw s.fb{display:flex;background:#fff;overflow:hidden;position:relative}
.bw s.fb::after{content:"";position:absolute;inset:0;border-radius:6px;box-shadow:inset 0 0 0 2px rgba(0,0,0,.2);pointer-events:none}
.bw s.fb i{flex:1;height:100%;min-width:0}
.bw s.fb i+i{border-left:2px solid #fff}
.bw strong{font:900 30px Montserrat;white-space:nowrap}
/* winners */
.w{display:grid;grid-template-columns:${'${RANK}'}330px 1fr;align-items:center;gap:12px;border-bottom:2px solid var(--tint);padding-bottom:7px}
.w u{text-decoration:none;font:900 34px Montserrat;color:var(--ac);text-align:center}
.w b{font:800 25px/1.1 Montserrat}.w b small{display:block;font:600 16px/1.2 Montserrat;color:var(--grey);margin-top:3px}
.gr{display:grid;grid-template-columns:1fr 1fr;gap:8px}.gr div{border:3px solid var(--ac);border-radius:12px;padding:5px 14px}.gr b{display:block;font:800 21px/1.1 Montserrat}.gr span{display:block;font:600 16px/1.2 Montserrat;color:var(--grey);margin-top:2px}.gr strong{color:var(--ac);font-weight:900}.gr div.hv{grid-column:1/-1;background:var(--tint)}
.tot{display:flex;align-items:center;justify-content:center;gap:22px;background:var(--tint);border-radius:12px;padding:10px}
.tot b{font:900 56px Montserrat;color:var(--ac)}.tot span{font:800 24px/1.1 Montserrat;max-width:340px}
/* shares */
.sh{display:grid;grid-template-columns:400px 1fr;align-items:center;gap:12px}
.sh b{font:800 26px/1.1 Montserrat;display:flex;align-items:center;gap:10px}.sh b img{height:26px;border-radius:3px;box-shadow:0 0 0 1px rgba(0,0,0,.15)}
.pt{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:10px;margin-top:4px}
.pt div{border:3px solid var(--ac);border-radius:12px;padding:9px 14px}
.pt small{display:block;font:800 15px Montserrat;color:var(--ac);text-transform:uppercase;letter-spacing:.04em}.pt b{font:800 22px/1.15 Montserrat}
.pv{background:var(--tint);border-radius:10px;padding:8px 14px;font:700 21px Montserrat;text-align:center}
/* timeline */
.tl{position:relative;padding-top:18px}
.sec .cd{background:#c62828;color:#fff;font:900 22px Montserrat;padding:4px 12px;border-radius:8px}
.tl .line{position:absolute;left:60px;right:60px;top:44px;height:5px;background:var(--ac)}
.steps{display:grid;gap:6px;margin-top:8px}
.st{text-align:center;position:relative}.st i{display:block;width:30px;height:30px;border-radius:50%;background:#fff;border:6px solid var(--ac);margin:0 auto 8px}
.st.now i{background:#c62828;border-color:#c62828;width:38px;height:38px;margin-top:-4px}
.st b{display:block;font:900 22px/1.1 Montserrat}.st.now b{color:#c62828}.st span{display:block;font:600 17px/1.2 Montserrat;color:#333;margin-top:4px;padding:0 4px}
.kv{display:grid;grid-template-columns:1fr 1fr;gap:8px 10px;margin-top:10px}
.kv div{border:3px solid var(--ac);border-radius:12px;padding:8px 14px}.kv small{display:block;font:800 15px Montserrat;color:var(--ac);text-transform:uppercase}.kv b{font:800 22px/1.15 Montserrat}
/* lowbids */
.lh,.lb{display:grid;grid-template-columns:270px 230px 1fr;align-items:center;gap:12px}
.lh span{font:800 18px Montserrat;color:var(--grey);text-transform:uppercase;letter-spacing:.04em}
.lb{border-top:2px solid var(--tint);padding-top:8px}.lb b small{display:block;font:700 16px/1.2 Montserrat;color:#c62828;margin-top:3px}.lb b{font:800 24px/1.1 Montserrat}.lb em{font:800 23px/1.1 Montserrat;font-style:normal;color:var(--ac)}
/* moneysteps */
.ms{display:grid;grid-template-columns:360px 1fr;align-items:center;gap:12px;border-bottom:2px solid var(--tint);padding-bottom:7px}
.ms b{font:800 24px/1.1 Montserrat}.ms b small{display:block;font:600 16px Montserrat;color:var(--grey);margin-top:4px}
.ms b small i.pd{background:#8a8f96}.ms b small i{font-style:normal;font-weight:800;color:#fff;background:#2e7d32;border-radius:6px;padding:2px 8px;margin-left:6px;text-transform:uppercase;font-size:13px}
/* bottom */
.kp{flex:none;display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:14px 28px 0}
.kp div{background:var(--tint);border-radius:14px;padding:12px 10px;text-align:center}
.kp b{display:block;font:900 46px/1 Montserrat;color:var(--ac)}.kp span{display:block;font:700 19px/1.15 Montserrat;margin-top:5px}
.bl{flex:none;margin:12px 28px 0;background:var(--ink);color:#fff;border-radius:14px;padding:13px 22px;font:700 24px/1.22 Montserrat}
.bl b{color:color-mix(in srgb,var(--ac) 45%,#fff);text-transform:uppercase;font-weight:900}
.cta{flex:none;margin:10px 28px 0;border:3px solid var(--ac);border-radius:14px;padding:8px 20px;font:700 20px/1.2 Montserrat;text-align:center}
.cta b{color:var(--ac);font-weight:900;text-transform:uppercase}.cta small{display:block;font:800 19px/1.2 Montserrat;color:var(--ac);margin-top:2px}
.ft{flex:none;margin:10px 28px 12px;display:flex;justify-content:space-between;gap:18px;font:500 13px/1.35 Montserrat;color:var(--grey)}
.ft div:last-child{text-align:right;min-width:290px}.ft b{color:var(--ink)}
</style></head><body>
<div class="ph">${c.photo?.src ? `<img class="p" src="${esc(c.photo.src)}">` : ''}
<div class="side"><div class="fl">${(c.flags || []).map((f) => `<div><img src="${flagUrl(f.iso)}"><span>${esc(f.name || '')}</span></div>`).join('')}</div><img class="logo" src="${LOGO}"></div>
<svg viewBox="0 0 1080 46" preserveAspectRatio="none"><path d="M0 46 L0 30 Q 300 -14 700 16 T 1080 4 L1080 46 Z" fill="#fff"/><path d="M0 30 Q 300 -14 700 16 T 1080 4" fill="none" stroke="${ac}" stroke-width="9"/></svg>
${c.photo?.credit ? `<i class="cr">${esc(c.photo.credit)}</i>` : ''}</div>
${c.kicker ? `<div class="kick">${esc(c.kicker)}</div>` : ''}
<h1>${mark(c.head)}</h1>
<div class="sub">${esc(c.sub)}</div>
${middle(c.middle)}
<div style="flex:0 1 18px"></div>
<div class="kp">${c.kpis.map((k) => `<div><b>${esc(k.n)}</b><span>${esc(k.l)}</span></div>`).join('')}</div>
<div class="bl"><b>Who gets work:</b> ${esc(c.bottom)}</div>
<div class="cta"><b>Project Alerts:</b> ${esc(c.cta || 'new tenders and awards like this, by e-mail')}<small>worldtradepro.com/project-leads</small></div>
<div class="ft"><div>Sources: ${esc(c.sources)}${c.note ? '<br>' + esc(c.note) : ''}</div><div><b>Own infographic © World Trade Pro Research</b><br>Share with credit</div></div>
</body></html>`.replace('${RANK}', c.middle?.ranked ? '54px ' : '');
}
