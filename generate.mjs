// Daily LinkedIn queue generator for World Trade Pro.
//
// Reads the site's PUBLIC API (no secrets needed), picks the day's posts for the two
// accounts, writes them as JSON + a readable preview under queue/YYYY-MM-DD/.
//   main  = "World Trade Pro"                 -> single Trade Flow news posts
//   infra = "World Trade Pro · Infrastructure" -> single project posts
// Single news / project posts carry the SOURCE LINK, so LinkedIn builds the preview from the
// article's own image. Own-artwork cards (daily flash, weekly summary) are a separate step.
//
// Usage:  node generate.mjs [--date YYYY-MM-DD] [--dry]
//   --dry  = print only, do not write files or update state/used.json

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayShift, fetchJson, ISO, regionNames, isoOf, flagOf, countryName, SECTOR_EMOJI, emojiOf, LANES, laneOf, clean, summaryOf, hostOf, STOP, tokens, similar, score } from './common.mjs';
import { factsOf } from './fact_card.mjs';
import { biddersOf } from './bench_card.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(HERE, 'config.json'), 'utf8'));
const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const dateArg = args.includes('--date') ? args[args.indexOf('--date') + 1] : null;
const TODAY = dateArg || new Date().toISOString().slice(0, 10);
// since 2026-12-06 daily.yml builds the posts two days before they go out: the data windows end at the real today, not the post date
const DATA_DAY = [TODAY, new Date().toISOString().slice(0, 10)].sort()[0];
const API = cfg.site + '/wp-json/wtp/v1/opportunities';
const STATE_FILE = join(HERE, 'state', 'used.json');
const RECENT_FILE = join(HERE, 'state', 'recent_posts.json');   // headlines of the last days' news posts (topic repeats across days)


const TIER_HINT = (n) => n >= 12 ? 'Likely to move prices or disrupt flows now' : (n >= 8 ? 'Material development worth tracking' : 'Background signal');

function whyNews(it) {
  const lane = laneOf(it);
  if (lane) return `Hits the ${lane.name} lane — ${lane.flow.replace(/\s*\(([^)]*)\)/, ', $1')}.`;
  return `${TIER_HINT(score(it))} — ${it.sector || 'trade'}${it.country ? ', ' + countryName(it.country) : ''}.`;
}
function newsTags(it) {
  const lane = laneOf(it);
  const t = [];
  const secTag = { Shipping: 'Shipping', Energy: 'Energy', Metals: 'Metals', Agriculture: 'Agriculture', Policy: 'TradePolicy' }[it.sector];
  if (secTag) t.push(secTag);
  if (lane) t.push(lane.tag);
  for (const x of ['SupplyChain', 'Commodities', 'TradeFlows']) if (t.length < 5) t.push(x);
  return t.slice(0, 5).map((x) => '#' + x).join(' ');
}

// ---------------------------------------------------------------- selection
function pickNews(items, n, minScore, used, blocked) {
  const cands = items
    .filter((it) => score(it) >= minScore && it.source_url && !used.has(it.source_url))
    .filter((it) => !blocked.some((w) => clean(it.project_name + ' ' + it.description).toLowerCase().includes(w)))
    .sort((a, b) => score(b) - score(a) || (b.report_date > a.report_date ? 1 : -1));
  const picks = [];
  const pass = (strict) => {
    for (const it of cands) {
      if (picks.length >= n) return;
      if (picks.includes(it)) continue;
      if (picks.some((p) => p.source_url === it.source_url || similar(p.project_name, it.project_name))) continue;
      if (recentNews.some((r) => similar(r.title, it.project_name))) continue;   // same story from another outlet on a later day
      const lane = laneOf(it);
      if (strict) {
        // same country + sector posted in the last 2 days (2026-09-26: two Saudi Red Sea export stories on consecutive days) - only when nothing else qualifies
        if (isoOf(it.country) && recentNews.some((r) => r.date >= dayShift(TODAY, -2) && r.iso === isoOf(it.country) && r.sector === it.sector)) continue;
        if (lane && picks.some((p) => laneOf(p)?.id === lane.id)) continue;             // one post per lane per day
        if (picks.filter((p) => p.sector === it.sector).length >= Math.ceil(n / 2)) continue; // spread across sectors
      }
      picks.push(it);
    }
  };
  pass(true); pass(false);
  return picks;
}

const STAGE_NOTE = {
  S1: 'earliest lead',
  S2: 'before tender',
  S3: 'nearing a decision',
  S4: 'in tender',
  S5: 'awarded — track the winner and subcontract openings',
};
const stageNote = (st) => STAGE_NOTE[(st || '').slice(0, 2)] || '';
const isEarly = (it) => /^S[123]/.test(it.stage || '');
const SCALE_RANK = { mega: 4, large: 3, medium: 2, small: 1 };
const scaleRank = (s) => SCALE_RANK[(s || '').trim().toLowerCase()] || 0;

function audienceOf(it) {
  const t = `${it.subsector || ''} ${it.sector || ''}`.toLowerCase();
  // Word boundaries matter: "Rail & Inland Transport" used to match /port/ and got the port-equipment line (2026-10-05).
  // Specific modes (rail, airport, shipyard) go before the generic port rule.
  const rules = [
    [/data ?cent/, 'data-centre builders, power, cooling and electrical equipment suppliers'],
    [/\brail|metro|mrt\b|tram/, 'rolling-stock and signalling suppliers, civil EPC, track contractors'],
    [/airport|airfield/, 'airfield and terminal contractors, baggage and security systems suppliers'],
    [/shipyard|fleet|vessel|newbuild/, 'shipyards, marine equipment and propulsion suppliers, ship finance'],
    [/\bports?\b|terminal|harbour|harbor|dredg/, 'terminal equipment suppliers, marine & civil EPC, port operators'],
    [/refin|petrochem/, 'process EPC, licensors, static and rotating equipment suppliers'],
    [/renewable|solar|wind|battery|storage/, 'EPC partners, inverter / battery / turbine suppliers, grid contractors'],
    [/\bpower\b|transmission|grid|substation/, 'transmission EPC, transformer and cable suppliers, substation contractors'],
    [/\blng\b|\boil\b|\bgas\b|pipeline|upstream|offshore/, 'process EPC, pipeline contractors, compressor and valve suppliers'],
    [/hydrogen|ammonia/, 'electrolyser and process-equipment suppliers, EPC'],
    [/\bmine\b|mining|lithium|copper|critical|metal|smelt/, 'mining-equipment makers, process-plant EPC, materials suppliers'],
    [/fertili[sz]er|urea/, 'process EPC and equipment suppliers'],
    [/desalin|\bwater\b|wastewater/, 'water-treatment and desalination EPC, membrane, pump and valve suppliers'],   // 2026-10-24: desalination got the agri line
    [/grain|food|irrigation|agri/, 'agri-processing equipment makers, civil and irrigation contractors'],
  ];
  for (const [re, txt] of rules) if (re.test(t)) return txt;
  return 'EPC contractors, developers and equipment suppliers';
}
function projectTags(it) {
  const sub = (it.subsector && it.subsector !== '(unspecified)' ? it.subsector : it.sector || '').replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  const c = countryName(it.country).replace(/[^A-Za-z]/g, '');
  return ['#Infrastructure', sub && '#' + sub, c && '#' + c, '#EPC', '#BusinessDevelopment'].filter(Boolean).slice(0, 5).join(' ');
}

// A bot wall / aggregator blurb that the radar fetched instead of the article must never become a post's description
// (2026-10-05: three Infra posts carried "This website uses a security service to protect against malicious bots").
const BAD_DESC = /security service|malicious bots?|not a bot|verif(y|ies|ying) (that )?you|access denied|enable javascript|checking your browser|just a moment|cloudflare|handpick the biggest stories|skip the noise|digest you can trust|all rights reserved|cookies?\b|subscribe to/i;
const descOf = (it) => (BAD_DESC.test(it.description || '') ? '' : it.description || '');

function pickProjects(items, n, used) {
  const cands = items
    // 2026-10-24: only rows whose facts were checked (fields v3 full / project_only). 2026-11-06: rows with NO verification yet
    // (null) also used to pass and posted news that is not a project ("Dangote crude deliveries", "Maersk order, location unknown").
    .filter((it) => it.source_url && !used.has(it.source_url) && it.project_name && ['full', 'project_only'].includes(it.verification))
    .filter((it) => !/^(unknown|global|multiple|)$/i.test(clean(it.country || '')) && infraSource(it))   // a project post needs a place and a named source
    // importance first: bigger scale, then earlier (pre-tender) stage, then newest
    .sort((a, b) => (scaleRank(b.scale) - scaleRank(a.scale)) || (isEarly(b) - isEarly(a)) || (b.report_date > a.report_date ? 1 : -1));
  const picks = [];
  const pass = (strict) => {
    for (const it of cands) {
      if (picks.length >= n) return;
      if (picks.includes(it)) continue;
      if (picks.some((p) => similar(p.project_name, it.project_name))) continue;
      // 2026-10-05: the posts that reached beyond our followers were all big, named projects (SABIC FID 99 impressions,
      // Morocco procurement plan 120, Ima FID 62); the strict pass wants a company name and at least medium scale.
      if (strict && (!it.company_name || scaleRank(it.scale) < 2)) continue;
      if (strict && picks.some((p) => p.sector === it.sector || isoOf(p.country) === isoOf(it.country))) continue;  // different sector and country each
      picks.push(it);
    }
  };
  pass(true); pass(false);
  return picks;
}

// ---------------------------------------------------------------- post builders
const utm = (view, kind, date, i) => `${cfg.site}/?view=${view}&utm_source=linkedin&utm_medium=social&utm_campaign=${kind}-${date.replace(/-/g, '')}-${i}`;

// ---- friend-style post: flags + emoji + headline / 2-3 sentence description / "Source ➡️ link" / hashtags ----
const isoFlag = (i) => String.fromCodePoint(0x1F1E6 + i.charCodeAt(0) - 65, 0x1F1E6 + i.charCodeAt(1) - 65);
// Up to two flags, in the order the countries appear in the headline (e.g. "US, China discuss ..." -> US CN); falls back to the item's own country.
// projectFirst: a project post leads with the flag of the country the project is IN; a country named in the headline (the investor's) comes second.
function flagsFor(it, projectFirst = false) {
  const text = clean(it.project_name);
  const found = [];
  for (const [name, iso] of Object.entries(ISO)) {
    const re = new RegExp('\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b(?!\\s?\\$)', name.length <= 3 ? '' : 'i');   // "US", "UK", "UAE": case-sensitive; "US$1.21 billion" is a currency, not a country (2026-10-10: a Tokyo project got the US flag)
    const m = re.exec(text);
    if (m && !found.some((f) => f.iso === iso)) found.push({ iso, pos: m.index });
  }
  found.sort((x, y) => x.pos - y.pos);
  const isos = found.map((f) => f.iso);
  const prim = isoOf(it.country);
  if (projectFirst && prim) { const k = isos.indexOf(prim); if (k >= 0) isos.splice(k, 1); isos.unshift(prim); }
  if (!isos.length && prim) isos.push(prim);
  return isos.slice(0, 2).map(isoFlag).join(' ');
}
const KEYWORD_TAGS = [[/\blng\b/i, 'LNG'], [/\b(crude|oil)\b/i, 'Oil'], [/\bcoal\b/i, 'Coal'], [/\bcopper\b/i, 'Copper'], [/\blithium\b/i, 'Lithium'], [/\b(wheat|grain|corn|soy\w*)\b/i, 'Grain'], [/\btariffs?\b/i, 'Tariffs'], [/\bcontainers?(ships?)?\b/i, 'Containerships'], [/\btankers?\b/i, 'Tankers'], [/\bfreight\b/i, 'Freight'], [/\b(ports?|terminals?)\b/i, 'Ports'], [/\b(battery|storage|bess)\b/i, 'EnergyStorage'], [/\bsolar\b/i, 'Solar'], [/\bwind\b/i, 'Wind'], [/\bhydrogen\b/i, 'Hydrogen'], [/\bammonia\b/i, 'Ammonia'], [/\bpipelines?\b/i, 'Pipelines'], [/\brefiner(s|ies|y)\b/i, 'Refining'], [/\bgold\b/i, 'Gold'], [/\bsteel\b/i, 'Steel'], [/\b(fertili[sz]ers?|urea)\b/i, 'Fertilizer'], [/\bsanctions?\b/i, 'Sanctions'], [/\brail(way)?s?\b/i, 'Rail'], [/\bairports?\b/i, 'Airports'], [/\bmin(e|es|ing)\b/i, 'Mining'], [/\b(shipbuild\w*|newbuild\w*)\b/i, 'Shipbuilding']];
// Specific hashtags like the friend's (#LNG #tariffs #Maersk): what the story is about, not generic labels.
function hashtagsFor(it, extra = []) {
  const text = clean(it.project_name + ' ' + it.description);
  const tags = [];
  const add = (t) => { if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t); };
  for (const [re, t] of KEYWORD_TAGS) if (re.test(text)) add(t);
  const lane = laneOf(it); if (lane) add(lane.tag);
  for (const t of extra) add(t);
  const c = countryName(it.country).replace(/[^A-Za-z]/g, ''); if (c && c.length > 2) add(c);
  return tags.slice(0, 5).map((t) => '#' + t).join(' ');
}

// Where the source link goes: in the FIRST COMMENT (better reach for image posts) or in the body like the friend's posts.
const sourceLine = (it) => cfg.sourceLink === 'body' ? `Source ➡️ ${it.source_url}` : `Source ➡️ ${it.source_name || hostOf(it.source_url)} (link in comments)`;
const commentFor = (it, mapLink) => [cfg.sourceLink === 'body' ? '' : `Source: ${it.source_url}`, cfg.mapLinkInFirstComment ? mapLink : ''].filter(Boolean).join('\n');

function newsPost(it, i, date, slot) {
  const summary = summaryOf(it.description, cfg.maxSummaryChars);
  const prefix = `${flagsFor(it)} ${emojiOf(it.sector)}`.trim();
  // blocks[1] is the description: render.mjs replaces it with 2-3 opening sentences taken from the article itself when it can.
  const blocks = [`${prefix} ${clean(it.project_name)}`, summary, sourceLine(it), hashtagsFor(it, [{ Shipping: 'Shipping', Energy: 'Energy', Metals: 'Metals', Agriculture: 'Agriculture', Policy: 'TradePolicy' }[it.sector]])];
  return {
    account: 'main', type: 'news', id: `main-${i}`, scheduledAtUtc: `${date}T${slot}:00Z`,
    headline: clean(it.project_name), headPrefix: prefix, blocks, descIndex: 1,
    text: blocks.filter(Boolean).join('\n\n'),
    firstComment: commentFor(it, `🗺️ Live map: ${utm('flows', 'news', date, i)}`),
    image: 'screenshot', sourceUrl: it.source_url, sourceName: it.source_name || hostOf(it.source_url),
    meta: { score: score(it), sector: it.sector, country: it.country, lane: laneOf(it)?.id || null, laneName: laneOf(it)?.name || null, reportDate: it.report_date },
  };
}
const STAGE_LONG = { S1: 'Earliest lead', S2: 'Development, before tender', S3: 'Nearing a decision', S4: 'In tender', S5: 'Awarded' };
function snapshotOf(it) {
  const st = STAGE_LONG[(it.stage || '').slice(0, 2)];
  const loc = [countryName(it.country), subOf(it)].filter(Boolean).join(' · ');
  // 2026-10-24 owner: posts state the facts from our database (fields v3), not the media report's wording
  // contractors / financiers arrive as JSON text: [{"name":"CNCEC","role":"EPC"}]
  const list = (v) => { let a = v; if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = a.split(/\s*[;|]\s*/); } }
    return (Array.isArray(a) ? a : []).map((x) => clean(typeof x === 'string' ? x : x?.name || '')).filter(Boolean).slice(0, 3).join(', '); };
  let amt = Number(it.value_amount), unit = it.value_unit || '';
  if (unit === 'million' && amt >= 1000) { amt = +(amt / 1000).toFixed(2); unit = 'billion'; }   // 1620 million -> 1.62 billion
  // unit "unstated" / empty: the number alone is ambiguous ("USD 10,000 unstated", 2026-10-31), so no value line
  const value = it.value_amount && ['thousand', 'million', 'billion'].includes(unit) ? `${it.value_currency || ''} ${Number.isFinite(amt) ? amt.toLocaleString('en-US') : it.value_amount}${unit ? ' ' + unit : ''}`.trim() : '';
  const owner = clean(it.owner || '');   // only the checked owner field; company_name can be a supplier (2026-10-24: "Owner: Energy Recovery")
  const lines = [loc && '📍 ' + loc, owner && '🏢 Owner: ' + owner, it.capacity && '⚡ Capacity: ' + clean(it.capacity), value && '💰 Value: ' + value,
    list(it.contractors) && '🛠️ Contractors: ' + list(it.contractors), list(it.financiers) && '🏦 Financing: ' + list(it.financiers),
    st && '🔧 Stage: ' + st, !it.capacity && !value && it.scale && '📊 Scale: ' + capWord(it.scale), '🎯 Worth a look for: ' + audienceOf(it)].filter(Boolean);
  return lines.length ? ['Project snapshot', ...lines].join('\n') : '';
}
// Title from our own fact fields: "<Owner>: <project name> in <country> (<capacity>)" - never the article's headline (2026-10-24)
function factTitle(it) {
  let name = clean(it.project_name);
  const owner = factsOf(it).owner, country = countryName(it.country), cap = clean(it.capacity || '');
  const low = (x) => x.toLowerCase();
  if (country && !low(name).includes(low(country))) name += ' in ' + country;
  if (cap && cap.length <= 20 && !low(name).includes(low(cap))) name += ` (${cap})`;   // long capacity text stays in the snapshot only
  return owner && !low(name).includes(low(owner)) ? `${owner}: ${name}` : name;
}
function projectPost(it, i, date, slot) {
  const sub = subOf(it);   // skips "(unspecified)" / "Unknown" so no #Unknown hashtag
  const title = factTitle(it);
  const prefix = `${flagsFor({ ...it, project_name: title }, true)} 🏗️`.trim();
  const blocks = [
    `${prefix} ${title}`,
    clean(descOf(it)).replace(/.$/, '') !== title ? summaryOf(descOf(it), cfg.maxSummaryChars) : '',
    snapshotOf(it),
    // 2026-10-09 owner: Infrastructure page posts carry NO links (LinkedIn cuts reach for posts with external links); credit stays as plain text.
    INFRA_LINKS ? sourceLine(it) : `Source: ${infraSource(it)}`,
    BODY_LINKS && INFRA_LINKS ? countryLine(it, date, i) : '',
    hashtagsFor(it, ['Infrastructure', it.company_name && it.company_name.replace(/[^A-Za-z0-9]/g, ''), sub && sub.replace(/[^A-Za-z]/g, '')]),
  ];
  return {
    account: 'infra', type: 'project', id: `infra-${i}`, scheduledAtUtc: `${date}T${slot}:00Z`,
    headline: clean(it.project_name), headPrefix: prefix, blocks, descIndex: 1,
    text: blocks.filter(Boolean).join('\n\n'),
    firstComment: !INFRA_LINKS ? '' : commentFor(it, [`🗂️ All projects with filters: ${utm('infrastructure', 'proj', date, i)}`, BODY_LINKS ? '' : countryLine(it, date, i)].filter(Boolean).join('\n')),
    image: 'screenshot', sourceUrl: it.source_url, sourceName: it.source_name || hostOf(it.source_url),
    meta: { reportId: it.id || null, stage: it.stage, sector: it.sector, subsector: it.subsector, country: countryName(it.country), company: it.company_name || null, scale: it.scale || null, reportDate: it.report_date,
      facts: { ...factsOf(it), bidders: biddersOf(it), audience: audienceOf(it) } },   // render.mjs draws the fact card from these (fact_card.mjs)
  };
}

const BODY_LINKS = cfg.sourceLink === 'body';
const INFRA_LINKS = cfg.accounts?.infra?.links !== false;   // set accounts.infra.links=false to keep links out of Infrastructure posts
// The site's per-country SEO pages (/projects/<slug>/). Only countries listed in the sitemap get a link
// (the site lists a country once it has enough projects); an unreachable sitemap just means no link.
const slugOf = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const COUNTRY_PAGES = await fetch(`${cfg.site}/wp-sitemap-intel-1.xml`, { headers: { 'user-agent': 'wtp-linkedin-bot/1.0' } })
  .then((r) => (r.ok ? r.text() : ''))
  .then((xml) => new Set([...xml.matchAll(/\/projects\/([a-z0-9-]+)\//g)].map((m) => m[1])))
  .catch(() => new Set());
function countryLine(it, date, i) {
  const name = countryName(it.country);
  const slug = name && slugOf(name);
  if (!slug || !COUNTRY_PAGES.has(slug)) return '';
  return `🗺️ More ${name} projects ➡️ ${cfg.site}/projects/${slug}/?utm_source=linkedin&utm_medium=social&utm_campaign=proj-${date.replace(/-/g, '')}-${i}`;
}   // Buffer Free has no first-comment feature: links go in the post body
// ---- own-data cards (Infrastructure): a small slice of the pipeline + counts; company / source / description stay on the map ----
const vague = (s) => !s || /^\(?(unspecified|unknown|n\/a|other)\)?$/i.test(clean(s));
const subOf = (it) => (!vague(it.subsector) ? it.subsector : !vague(it.sector) ? it.sector : '');
const capWord = (s) => { const t = clean(s); return t ? t[0].toUpperCase() + t.slice(1).toLowerCase() : ''; };
const STAGE_SHORT = { S1: 'earliest lead', S2: 'before tender', S3: 'nearing a decision', S4: 'in tender', S5: 'awarded' };
const metaOf = (it) => [countryName(it.country), subOf(it), STAGE_SHORT[(it.stage || '').slice(0, 2)], it.scale && `${capWord(it.scale)} scale`].filter(Boolean).join(' · ');
const latestDay = (items) => items.reduce((m, it) => (it.report_date > m ? it.report_date : m), '');
const niceDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function dailyCardPost(items, shown, date, slot) {
  const day = latestDay(items) || date;
  const total = items.filter((it) => it.report_date === day).length || items.length;
  const rest = Math.max(0, total - shown.length);
  const rows = shown.map((it) => ({ iso: isoOf(it.country), name: clean(it.project_name), meta: metaOf(it), sector: it.sector || '' }));
  const lines = [
    `🏗️ ${total} new infrastructure projects tracked · ${niceDate(day)}`, '',
    `Top ${shown.length} by scale and stage:`,
    ...shown.map((it) => `• ${flagOf(it.country) ? flagOf(it.country) + ' ' : ''}${clean(it.project_name)} — ${metaOf(it)}`), '',
    BODY_LINKS ? `Showing ${shown.length} of ${total}. The full list, with company, stage, source and filters ➡️ ${utm('infrastructure', 'daily', date, 1)}` : `Showing ${shown.length} of ${total}. The full list, with company, stage, source and filters, is on the Intelligence Map (link in the first comment).`, '',
    '#Infrastructure #EPC #ProjectFinance #BusinessDevelopment',
  ];
  return {
    account: 'infra', type: 'card', id: 'infra-card-daily', scheduledAtUtc: `${date}T${slot}:00Z`,
    headline: `${total} new infrastructure projects`, blocks: [lines.join('\n')], descIndex: 0, text: lines.join('\n'),
    firstComment: BODY_LINKS ? '' : `🗂️ Full pipeline with filters: ${utm('infrastructure', 'daily', date, 1)}`,
    image: 'card', sourceUrl: null, sourceName: '',
    shareFormat: 'projects', pickUrls: shown.map((it) => it.source_url),   // sharecards.mjs redraws the image with the map's own Share card (this hand-drawn card stays as the fallback)
    card: { kind: 'daily', title: 'New Infrastructure Projects', sub: `${niceDate(day)}  ·  ${total} new projects tracked`, heading: `TOP ${shown.length} BY SCALE AND STAGE`, rows, restText: rest > 0 ? `+${rest} more projects today` : '', restSub: 'Company names, stages, sources and filters are on the map' },
    meta: { total, shown: shown.length, day },
  };
}

function weeklyCardPost(items, date, slot) {
  const dates = items.map((it) => it.report_date).filter(Boolean).sort();
  const from = dates[0] || date, to = dates[dates.length - 1] || date;
  const tally = (fn) => { const m = new Map(); for (const it of items) { const k = fn(it); if (k) m.set(k, (m.get(k) || 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
  const sectors = tally((it) => (it.sector && it.sector !== '(unspecified)' ? it.sector : '')).slice(0, 5).map(([name, n]) => ({ name, n }));
  const countries = tally((it) => isoOf(it.country)).slice(0, 5).map(([iso, n]) => ({ iso, name: countryName(iso), n }));
  const largest = [...items].filter((it) => it.project_name).sort((a, b) => (scaleRank(b.scale) - scaleRank(a.scale)) || (isEarly(b) - isEarly(a))).filter((it, i, arr) => arr.findIndex((x) => similar(x.project_name, it.project_name)) === i).slice(0, 3)
      .map((it) => ({ iso: isoOf(it.country), name: clean(it.project_name), meta: metaOf(it), url: it.source_url }));
  const total = items.length, nCountries = new Set(items.map((it) => isoOf(it.country)).filter(Boolean)).size, early = items.filter(isEarly).length;
  const lines = [
    `📊 Infrastructure pipeline · ${niceDate(from)} – ${niceDate(to)}`, '',
    `${total} projects tracked across ${nCountries} countries, ${early} of them still before tender.`,
    sectors.length ? `Most active: ${sectors.slice(0, 3).map((s) => `${s.name} (${s.n})`).join(', ')}.` : '',
    countries.length ? `Hotspots: ${countries.slice(0, 3).map((c) => `${flagOf(c.iso)} ${c.name} (${c.n})`).join(', ')}.` : '', '',
    BODY_LINKS ? `Full pipeline with sector, stage and country filters ➡️ ${utm('infrastructure', 'weekly', date, 1)}` : 'Full pipeline with sector, stage and country filters is on the Intelligence Map (link in the first comment).', '',
    '#Infrastructure #EPC #ProjectFinance #Construction #BusinessDevelopment',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
  return {
    account: 'infra', type: 'card', id: 'infra-card-weekly', scheduledAtUtc: `${date}T${slot}:00Z`,
    headline: `Infrastructure pipeline ${from} to ${to}`, blocks: [lines.join('\n')], descIndex: 0, text: lines.join('\n'),
    firstComment: BODY_LINKS ? '' : `🗂️ Full pipeline with filters: ${utm('infrastructure', 'weekly', date, 1)}`,
    image: 'card', sourceUrl: null, sourceName: '',
    shareFormat: 'projects-weekly', pickUrls: largest.map((x) => x.url),   // image redrawn by sharecards.mjs (hand-drawn card = fallback)
    card: { kind: 'weekly', title: 'Weekly Infrastructure Update', sub: `${niceDate(from)} – ${niceDate(to)}`, kpis: [{ n: total, label: 'projects' }, { n: nCountries, label: 'countries' }, { n: early, label: 'before tender' }], sectors, countries, largest },
    meta: { total, from, to },
  };
}

// ---------------------------------------------------------------- main
const used = new Set(existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')).urls || [] : []);

const recentNews = (existsSync(RECENT_FILE) ? JSON.parse(readFileSync(RECENT_FILE, 'utf8')).posts || [] : []).filter((r) => r.date >= dayShift(TODAY, -3) && r.date < TODAY);

const flow = await fetchJson(`${API}?report_type=flow_distortion&from=${dayShift(DATA_DAY, -2)}&to=${DATA_DAY}&limit=1000`);
// Infrastructure: the freshest 7 days are the paid window, so anonymous requests only ever see 7-15 days back.
// With WTP_BOT_SECRET set (env var / GitHub secret — never commit it) the API skips the gate and the bot posts the
// last 7 days instead; without it the bot falls back to the free window and posts lag ~1 week.
const SECRET = process.env.WTP_BOT_SECRET || '';
const epcFrom = SECRET ? dayShift(DATA_DAY, -6) : dayShift(DATA_DAY, -15);
const epcTo = SECRET ? DATA_DAY : dayShift(DATA_DAY, -7);
const epc = await fetchJson(`${API}?report_type=epc&from=${epcFrom}&to=${epcTo}&limit=1000${SECRET ? '&secret=' + encodeURIComponent(SECRET) : ''}`);

// 2026-11-06 "Source: w" / "Venergy VLCC order - Source: International Mining" (link was splash247.com): a row's source_name is
// often another merged report's name, so the infra credit comes from the link's site. Name = what most rows from that site
// say (>= 2 votes and >= 2/3 of the named rows), else the bare domain (render.mjs turns it into a plain label).
const SOURCE_NAMES = (() => {
  const votes = new Map();
  for (const it of epc.items || []) {
    const h = hostOf(it.source_url), n = clean(it.source_name || '');
    if (!h || !n || n.includes(' / ') || h === 'news.google.com') continue;
    const c = votes.get(h) || new Map(); c.set(n, (c.get(n) || 0) + 1); votes.set(h, c);
  }
  const out = new Map();
  for (const [h, c] of votes) { const all = [...c.values()].reduce((a, b) => a + b, 0), [n, k] = [...c].sort((a, b) => b[1] - a[1])[0]; if (k >= 2 && k * 3 >= all * 2) out.set(h, n); }
  return out;
})();
// Google News links name no site of their own: only the row's own single source_name can credit them
const infraSource = (it) => { const h = hostOf(it.source_url), own = clean(it.source_name || '');
  return h === 'news.google.com' ? (own && !own.includes(' / ') ? own : '') : SOURCE_NAMES.get(h) || h; };

const A = cfg.accounts;
const isWeekend = [0, 6].includes(new Date(TODAY + 'T00:00:00Z').getUTCDay());   // Sat / Sun (UTC)
// Trade Flow Weekly day (the PDF carousel takes the morning slot on the main page): one news post fewer, so 3 posts that day, not 4
const isReportDay = !isWeekend && A.main.weeklyReport && new Date(TODAY + 'T00:00:00Z').getUTCDay() === A.main.weeklyReport.dayUtc;
const newsSlots = isWeekend ? [A.main.weekendSlotUtc || '08:30'] : isReportDay ? A.main.weeklyReport.newsSlotsUtc : A.main.slotsUtc;
// newsPerDay 0 = the main page is video-only (2026-10-05): no news posts on any day, report day included.
const newsN = A.main.newsPerDay === 0 ? 0 : isWeekend ? (A.main.weekendNewsPerDay ?? 1) : isReportDay ? newsSlots.length : A.main.newsPerDay;
if (isReportDay) console.error(`Trade Flow Weekly day: ${newsN} news posts (${newsSlots.join(', ')} UTC), the weekly carousel is at ${A.main.weeklyReport.slotUtc} UTC`);
const infraOn = !(isWeekend && A.infra.weekend === false);
// The Trade Flow daily flash card (made first by "sharecards.mjs --flash-only") names its top stories: the single news posts skip them.
let flashPicks = [];
try {
  const fdir = join(HERE, 'queue', TODAY, '_share', 'main-card-flash');
  const jf = existsSync(fdir) && readdirSync(fdir).find((f) => f.endsWith('.json') && f !== 'picks.json');
  if (jf) flashPicks = JSON.parse(readFileSync(join(fdir, jf), 'utf8')).flashPicks || [];
} catch (e) { console.error('flash picks unreadable: ' + e.message); }
const flashUrls = new Set(flashPicks.map((p) => p.url).filter(Boolean));
const flowForNews = (flow.items || []).filter((it) => !flashUrls.has(it.source_url) && !flashPicks.some((p) => p.title && similar(p.title, it.project_name)));
console.error(`Flash card stories kept out of the news posts: ${(flow.items || []).length - flowForNews.length} of ${flashPicks.length} named`);
const news = pickNews(flowForNews, newsN, A.main.minScore, used, cfg.blockedWords);
// Never expose more than maxProjectsShownPerDay distinct projects a day (the rest stays on the map for subscribers).
// Pool = the last two days of the window (so "today's" projects are actually recent); widen to the whole window if that is too thin.
// A merged project (dedupe_projects.py) carries the most advanced stage any of its reports gave.
// owner 2026-12-05 "no India", 2026-12-06 "Infra页也加上排除印度": countries in config excludeCountries (ISO codes) never reach the
// Infrastructure posts, the cards or the main-page deep card (an India project went out on the Infra page on 12-05)
const NO_ISO = new Set((cfg.excludeCountries || ['IN']).map((x) => String(x).toUpperCase()));
const epcItems = (epc.items || []).filter((it) => !NO_ISO.has(isoOf(it.country))).map((it) => (it.latest_stage ? { ...it, stage: it.latest_stage } : it));
const recentPool = epcItems.filter((it) => it.report_date >= dayShift(latestDay(epcItems) || TODAY, -1));
// 2026-10-25 owner, photo first: write up to photoCandidates ranked projects as candidates; pick_official.mjs (next CI step) keeps the
// projectsPerDay best-ranked ones that have an official photo (topped up by rank when fewer), so most posts show a real photo, not the fact card.
const PHOTO_FIRST = A.infra.officialPhotos === true && (A.infra.photoCandidates || 0) > A.infra.projectsPerDay;
const wantN = PHOTO_FIRST ? A.infra.photoCandidates : A.infra.maxProjectsShownPerDay;
const shown = infraOn ? pickProjects(recentPool.length >= A.infra.maxProjectsShownPerDay ? recentPool : epcItems, wantN, used) : [];
// 2026-11-20: on 11-19 the recent pool held only 16 tender rows (the 11-18 publish was refused by the host) and none had a photo or a
// checked deep card -> no post at all. Top the candidates up with the rest of the 7-day window (recent ones stay first in rank).
if (infraOn && PHOTO_FIRST && shown.length < wantN) {
  const more = pickProjects(epcItems.filter((it) => !shown.includes(it) && !shown.some((s) => similar(s.project_name, it.project_name))), wantN - shown.length, used);
  if (more.length) console.error(`Infrastructure candidates: ${shown.length} from the last two days, topped up with ${more.length} from the 7-day window`);
  shown.push(...more);
}
const projs = PHOTO_FIRST ? shown : shown.slice(0, A.infra.projectsPerDay);
const isWeekly = args.includes('--weekly') || new Date(TODAY + 'T00:00:00Z').getUTCDay() === 1;   // Mondays (UTC)
// The cards say "new / this week": without the secret the data is a week old, so do not publish them (use --allow-stale to test only).
const cardsOk = !!SECRET || args.includes('--allow-stale');
if (!cardsOk) console.error('WARNING: WTP_BOT_SECRET is not set -> Infrastructure cards skipped (data would be a week old).');

const posts = [
  ...news.map((it, k) => newsPost(it, k + 1, TODAY, newsSlots[k % newsSlots.length])),
  ...projs.map((it, k) => ({ ...projectPost(it, k + 1, TODAY, A.infra.slotsUtc[k % A.infra.slotsUtc.length]), ...(PHOTO_FIRST ? { candidate: k + 1 } : {}) })),
  // a null slot in config.json switches the card off (2026-10-05: both Infra cards off)
  ...(cardsOk && A.infra.dailyCardSlotUtc && shown.length && !isWeekly ? [dailyCardPost(epcItems, shown, TODAY, A.infra.dailyCardSlotUtc)] : []),
  ...(cardsOk && A.infra.weeklyCardSlotUtc && infraOn && isWeekly && epcItems.length ? [weeklyCardPost(epcItems, TODAY, A.infra.weeklyCardSlotUtc)] : []),
];

const preview = [`# LinkedIn queue — ${TODAY}`, '',
  `Trade Flow items last 3 days: ${(flow.items || []).length} · Infrastructure ${SECRET ? 'fresh (last 7d)' : 'free-window (7-15d back)'} items: ${(epc.items || []).length}`, ''];
for (const acct of ['main', 'infra']) {
  preview.push(`## ${A[acct].name}`, '');
  const mine = posts.filter((p) => p.account === acct);
  if (!mine.length) preview.push('_Nothing qualified today._', '');
  for (const p of mine) {
    preview.push(`### ${p.id} · ${p.scheduledAtUtc.slice(11, 16)} UTC · image: ${p.image}`, '', '```', p.text, '```', '', `First comment: ${p.firstComment}`, '');
  }
}

console.log(preview.join('\n'));
if (!DRY) {
  const dir = join(HERE, 'queue', TODAY);
  mkdirSync(dir, { recursive: true });
  for (const p of posts) writeFileSync(join(dir, p.id + '.json'), JSON.stringify(p, null, 2));
  writeFileSync(join(dir, 'preview.md'), preview.join('\n'));
  for (const p of posts) if (p.sourceUrl && !p.candidate) used.add(p.sourceUrl);   // candidates: pick_official.mjs marks only the ones it keeps
  for (const u of flashUrls) used.add(u);   // covered by the flash card: do not bring them back as news tomorrow
  for (const it of (PHOTO_FIRST ? [] : isWeekly ? projs : shown)) used.add(it.source_url);   // projects that only appear on the daily card must not come back tomorrow
  mkdirSync(join(HERE, 'state'), { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify({ urls: [...used].slice(-600) }, null, 2));
  const kept = (existsSync(RECENT_FILE) ? JSON.parse(readFileSync(RECENT_FILE, 'utf8')).posts || [] : []).filter((r) => r.date >= dayShift(TODAY, -14) && r.date !== TODAY);
  const today = [...news, ...flashPicks.map((f) => ({ project_name: f.title, country: f.country, sector: f.sector }))].filter((it) => it.project_name)
    .map((it) => ({ date: TODAY, title: it.project_name, iso: isoOf(it.country), sector: it.sector || '' }));
  writeFileSync(RECENT_FILE, JSON.stringify({ posts: [...kept, ...today] }, null, 2));
  console.error(`\nWrote ${posts.length} posts to ${dir}`);
}
