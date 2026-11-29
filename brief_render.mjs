// Buyer Briefing: turn a checked issue (brief_build.mjs + brief_review.mjs) into HTML. Inline styles only, so the same
// blocks work in an e-mail and inside a WordPress post. No model call here: everything printed is either the editor's
// checked text or a figure taken straight from the material.

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const F = `font-family:'IBM Plex Sans','Segoe UI',Arial,sans-serif`;
const SERIF = `font-family:Newsreader,Georgia,'Times New Roman',serif`;
const S = {
  h2: `${SERIF};font-weight:600;font-size:22px;line-height:1.2;color:#111111;margin:34px 0 4px;padding-top:18px;border-top:2px solid #111111`,
  q: `${F};color:#475467;font-size:14.5px;line-height:1.5;margin:0 0 14px`,
  p: `${F};color:#111111;font-size:15.5px;line-height:1.55;margin:10px 0`,
  th: `${F};font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#555555;text-align:left;padding:0 10px 6px 0`,
  td: `${F};font-size:14.5px;line-height:1.45;color:#111111;padding:9px 10px 9px 0;border-top:1px solid #e4e2dc;vertical-align:top;text-align:left`,
  sub: `display:block;color:#777777;font-size:13px`,
  src: `${F};color:#777777;font-size:13px;line-height:1.5`,
  grp: `${F};font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#7a5f14;font-weight:700;padding:18px 0 6px`,
  li: `${F};color:#111111;font-size:15.5px;line-height:1.5;margin:7px 0`,
  btn: `${F};display:inline-block;background:#111111;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:11px 18px`,
};
const h2 = (n, t) => `<h2 style="${S.h2}">${n}. ${esc(t)}</h2>`;
const sign = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(1) + '%';
const nice = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const INDUSTRIAL = /petro|oil|gas\b|energy|steel|metal|alumin|copper|mining|mineral|chemic|polymer|engineer|machin|equipment|electr|technolog|industr|manufactur|shipping|marine|maritime|tanker|logistic|aviation|aerospace|construct|cement|building material|raw material|spare part|infrastructure/i;

export function render(issue, M, { site = 'https://worldtradepro.com' } = {}) {
  const GROUPS = [...new Set(issue.suppliers.map((r) => r.group))];
  const deal = new Map(M.deals.map((d) => [d.n, d]));
  let n = 0;
  const parts = [];
  // top three
  parts.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#111111"><tr><td style="padding:14px 20px">${issue.top.map((t, i) =>
    `<p style="${F};color:#ffffff;font-size:15.5px;line-height:1.5;margin:8px 0"><b style="color:#ffffff">${i + 1}. ${esc(t.label)}.</b> ${esc(t.text)}</p>`).join('')}</td></tr></table>`);
  // 1 suppliers
  parts.push(h2(++n, 'Which suppliers took orders this week'));
  parts.push(`<p style="${S.q}">A supplier that is winning work has less room for your order. From about ${Math.round(M.stats.deals / 10) * 10} contracts and orders we recorded this week.</p>`);
  parts.push(`<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><th style="${S.th}">Supplier</th><th style="${S.th}">Won</th><th style="${S.th};text-align:right;padding-right:0">Value</th></tr>${GROUPS.map((g) =>
    `<tr><td colspan="3" style="${S.grp}">${esc(g)}</td></tr>` + issue.suppliers.filter((r) => r.group === g).map((r) => {
      const d = deal.get(Number(r.deal)) || {};
      const who = [r.buyer, r.country].filter(Boolean).join(', ');
      return `<tr><td style="${S.td};width:30%"><b>${esc(r.supplier)}</b></td><td style="${S.td}">${esc(r.won)}<span style="${S.sub}">${esc(who)}${d.url ? ` · <a href="${esc(d.url)}" style="color:#777777">${esc(d.source || 'source')}</a>` : ''}</span></td><td style="${S.td};text-align:right;padding-right:0;white-space:nowrap">${esc(r.value)}</td></tr>`;
    }).join('')).join('')}</table>`);
  if (M.tenders?.length) parts.push(`<p style="${S.src}">Values as reported by the source. Next to ask the same suppliers: ${M.stats.tenders} new tenders opened this week, among them ${M.tenders.slice(0, 2).map((t) => `${esc(t.project)} (${esc(t.buyer)})`).join(' and ')}.</p>`);
  // 2 other suppliers
  const cat = M._finder && issue.alt && M._finder.cats.find((c) => c.c === issue.alt.category);
  if (cat) {
    const mx = cat.top[0][1];
    parts.push(h2(++n, `Other suppliers to ask: ${cat.c.toLowerCase()}`));
    parts.push(`<p style="${S.q}">One category each week. ${esc(issue.alt.why)}</p>`);
    parts.push(`<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${cat.top.map(([c, v]) =>
      `<tr><td style="${F};font-size:14.5px;color:#111111;padding:5px 8px 5px 0;width:34%">${esc(c)}</td><td style="padding:5px 8px 5px 0"><div style="height:14px;background:#111111;width:${Math.max(2, Math.round(100 * v / mx))}%;font-size:1px;line-height:1px">&nbsp;</div></td><td style="${F};font-size:14.5px;font-weight:600;color:#111111;text-align:right;width:52px;padding:5px 0">${v.toLocaleString('en')}</td></tr>`).join('')}</table>`);
    parts.push(`<p style="${S.p}">${cat.n.toLocaleString('en')} suppliers of ${esc(cat.c.toLowerCase())} in ${cat.k} countries are in our Supplier Finder.</p><p style="margin:10px 0"><a href="${site}/suppliers/" style="${S.btn}">See who they are &rarr;</a></p>`);
  }
  // 3 prices
  if (M.prices) {
    parts.push(h2(++n, 'What equipment costs'));
    parts.push(`<p style="${S.q}">US factory prices for ${esc(M.prices.month)}, the latest month.</p>`);
    parts.push(`<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><th style="${S.th}">Equipment</th><th style="${S.th};text-align:right">In one month</th><th style="${S.th};text-align:right;padding-right:0">In one year</th></tr>${M.prices.rows.map((r) =>
      `<tr><td style="${S.td}">${esc(r.name)}</td><td style="${S.td};text-align:right">${sign(r.month)}</td><td style="${S.td};text-align:right;padding-right:0;${r.year >= 10 ? 'font-weight:700;color:#b42318' : ''}">${sign(r.year)}</td></tr>`).join('')}</table>`);
    parts.push(`<p style="${S.src}">Source: ${esc(M.prices.source)}. These are US prices; use them as a direction, not as your price.</p>`);
  }
  if (issue.question) parts.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-left:4px solid #111111;background:#f6f5f1;padding:14px 16px"><p style="${S.p};margin:0"><b>One question to ask your supplier this week.</b> ${esc(issue.question)}</p></td></tr></table>`);
  // 4 delivery times
  if (M._lead?.rows?.length) {
    parts.push(h2(++n, 'How long delivery takes'));
    parts.push(`<p style="${S.q}">The latest figure we can find for each item, with its date. Makers and analysts do not agree, so treat these as a starting point.</p>`);
    parts.push(`<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr><th style="${S.th}">Equipment</th><th style="${S.th}">Delivery time</th><th style="${S.th}">Date and source</th></tr>${M._lead.rows.map((r) =>
      `<tr><td style="${S.td}">${esc(r.item)}</td><td style="${S.td}"><b>${esc(r.time)}</b></td><td style="${S.td}">${esc(r.date)}<span style="${S.sub}"><a href="${esc(r.url)}" style="color:#777777">${esc(r.source)}</a></span></td></tr>`).join('')}</table>`);
  }
  // 5 freight and rules
  const fl = new Map(M.flows.map((f) => [f.i, f]));
  const items = (issue.flows || []).map((f) => ({ ...f, src: fl.get(Number(f.i)) })).filter((f) => f.src);
  if (items.length || M.rates) {
    parts.push(h2(++n, 'Freight and rules'));
    parts.push(`<ul style="padding-left:20px;margin:8px 0">${items.map((f) => `<li style="${S.li}"><b>${esc(f.label)}.</b> ${esc(f.text)} <span style="color:#777777;font-size:13px"><a href="${esc(f.src.url)}" style="color:#777777">${esc(f.src.source)}</a>, ${shortDate(f.src.date)}</span></li>`).join('')}${M.rates
      ? `<li style="${S.li}"><b>Exchange rates, ${shortDate(M.rates.date)}.</b> 1 euro = US$${esc(M.rates.usd)} = ${esc(M.rates.cny)} Chinese yuan = ${esc(M.rates.inr)} Indian rupees. <span style="color:#777777;font-size:13px">${esc(M.rates.source)}</span></li>` : ''}</ul>`);
  }
  // 6 lists (code only: names exactly as printed on the official list)
  const L = M._lists;
  if (L && L.items.length) {
    const by = (p) => L.items.filter((i) => i.list.startsWith(p));
    const us = by('US Treasury'), uk = by('UK'), wb = by('World Bank'), bis = by('US Commerce');
    const blocks = [];
    if (us.length) {
      const notices = [...new Map(us.map((i) => [i.url, i])).values()];
      const ind = us.filter((i) => INDUSTRIAL.test(i.name)).slice(0, 5);
      blocks.push(`<p style="${S.p}"><b>US Treasury: ${us.length} ${us.length === 1 ? 'company' : 'companies'} added</b> (${notices.map((x) => `<a href="${esc(x.url)}" style="color:#111111">${esc(x.notice)}, ${shortDate(x.date)}</a>`).join('; ')}).${ind.length ? ' Names that sound like suppliers or traders:' : ''}</p>`
        + (ind.length ? `<ul style="padding-left:20px;margin:8px 0">${ind.map((i) => `<li style="${S.li}">${esc(i.name)}${i.country ? ` <span style="color:#777777;font-size:13px">${esc(i.country)}</span>` : ''}</li>`).join('')}</ul>` : ''));
    }
    if (wb.length) blocks.push(`<p style="${S.p}"><b>World Bank: ${wb.length} ${wb.length === 1 ? 'firm' : 'firms'} debarred.</b> A debarred firm cannot win contracts paid for by the Bank.</p><ul style="padding-left:20px;margin:8px 0">${wb.slice(0, 6).map((i) =>
      `<li style="${S.li}">${esc(i.name)} <span style="color:#777777;font-size:13px">${esc([i.country, i.notice, i.reason].filter(Boolean).join('. '))}</span></li>`).join('')}</ul>${wb.length > 6 ? `<p style="${S.src}">And ${wb.length - 6} more on the official list.</p>` : ''}`);
    if (uk.length) blocks.push(`<p style="${S.p}"><b>UK Sanctions List: ${uk.length} ${uk.length === 1 ? 'company' : 'companies'} added.</b></p><ul style="padding-left:20px;margin:8px 0">${uk.slice(0, 5).map((i) => `<li style="${S.li}">${esc(i.name)} <span style="color:#777777;font-size:13px">${esc([i.country, i.reason].filter(Boolean).join('. '))}</span></li>`).join('')}</ul>`);
    if (bis.length) blocks.push(`<p style="${S.p}"><b>US export-control lists: ${bis.length} new ${bis.length === 1 ? 'name' : 'names'}.</b></p>`);
    parts.push(h2(++n, 'New on the sanction and debarment lists'));
    parts.push(`<p style="${S.q}">Companies added to official lists this week. Check a new supplier or agent against them before you sign.</p>`);
    parts.push(blocks.join(''));
    parts.push(`<p style="${S.src}">Sources: <a href="https://ofac.treasury.gov/recent-actions" style="color:#777777">US Treasury</a>, <a href="https://www.worldbank.org/en/projects-operations/procurement/debarred-firms" style="color:#777777">World Bank</a>, <a href="https://www.gov.uk/government/publications/the-uk-sanctions-list" style="color:#777777">UK Sanctions List</a>. Names are as printed on the official list. Another company can have a similar name, so check the official entry before you act.</p>`);
  }
  // 7 guide
  const g = M.guides.find((x) => x.url === issue.guide?.url);
  if (g) {
    parts.push(h2(++n, 'Guide of the week'));
    parts.push(`<p style="${S.p}"><b><a href="${esc(g.url)}" style="color:#111111">${esc(g.title)}</a></b><br>${esc(issue.guide.blurb)}</p>`);
  }
  const body = parts.join('\n');
  const range = `${nice(issue.from)} to ${nice(issue.to)} ${issue.year}`;
  const kicker = `Buyer Briefing · Week ${issue.week}, ${issue.year}`;
  const foot = `<p style="${S.src};margin:30px 0 0;border-top:1px solid #e4e2dc;padding-top:14px">World Trade Pro Research. Orders and tenders come from public announcements, company filings and official tender notices in our project tracker; a deal reported by several sources is counted once.</p>`;
  const sponsor = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:30px"><tr><td style="border:2px solid #c8a94a;background:#fffaf0;padding:14px 16px"><p style="${F};font-size:11.5px;letter-spacing:.08em;text-transform:uppercase;color:#7a5f14;font-weight:700;margin:0">Sponsored supplier</p><p style="${S.p};margin:6px 0 0">This position is open: one supplier in each issue, seen by every buyer who receives the Briefing. <a href="${site}/partner/" style="color:#111111">Suppliers, ask about it</a>.</p></td></tr></table>`;
  const url = `${site}/blog/${issue.slug}/`;
  const web = `<p style="${S.q};font-size:16px">Week of ${range}. Who can supply, what it should cost, and how long it takes. The Buyer Briefing is a free Thursday e-mail for people who buy for projects: <a href="${site}/suppliers/#supJoin" style="color:#111111">get it with a free Supplier Finder account</a>.</p>\n${body}\n${sponsor}\n${foot}\n<p style="margin:26px 0 0"><a href="${site}/suppliers/#supJoin" style="${S.btn}">Get the Buyer Briefing free &rarr;</a></p>`;
  const email = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(issue.title)}</title></head>
<body style="margin:0;background:#f2f1ed"><div style="display:none;max-height:0;overflow:hidden">${esc(issue.top.map((t) => t.text).join(' ')).slice(0, 180)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f1ed"><tr><td align="center" style="padding:0 8px">
<table role="presentation" width="680" cellpadding="0" cellspacing="0" style="width:100%;max-width:680px;background:#ffffff"><tr><td style="padding:26px 24px 30px">
<p style="${F};font-size:12.5px;letter-spacing:.1em;text-transform:uppercase;font-weight:700;color:#7a5f14;margin:0 0 8px">${esc(kicker)}</p>
<h1 style="${SERIF};font-weight:600;font-size:30px;line-height:1.15;color:#111111;margin:0 0 8px">${esc(issue.title)}</h1>
<p style="${S.q};margin:0 0 18px">Week of ${range}. <a href="${url}" style="color:#475467">Read on the web</a></p>
${body}
${sponsor}
${foot}
<p style="${S.src};margin:14px 0 0">You get this e-mail because you asked for the Buyer Briefing with your Supplier Finder account. <a href="{{UNSUB}}" style="color:#777777">Unsubscribe with one click</a>. Your account keeps working.<br>{{ADDRESS}}</p>
</td></tr></table></td></tr></table></body></html>`;
  const excerpt = issue.top.map((t) => t.text).join(' ').slice(0, 300);
  return { web, email, subject: issue.title, wp: { slug: issue.slug, title: `${issue.title} | Buyer Briefing, week ${issue.week} ${issue.year}`, excerpt, content: web, url } };
}
