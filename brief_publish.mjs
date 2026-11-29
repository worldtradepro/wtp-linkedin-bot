// Buyer Briefing, step 3 of 3: hand the reviewed issue to the site. ONE call:
//   POST <site>/wp-json/wtp/v1/sup-brief-issue?secret=…  { slug, subject, title, excerpt, web, email }
// The site (Supplier Finder snippet) then publishes the web issue as a post in the "Buyer Briefing" category and e-mails
// it, through the same Amazon SES sender as the Weekly, to every confirmed Supplier Finder account that asked for the
// Briefing. The site marks each account before its mail goes out and never re-sends a slug, so a second run is harmless.
//   --to someone@company.com   one test mail to that address only: nothing is published, stored or marked
//   --no-send                  publish the web issue, send to nobody
// Env: WTP_BOT_SECRET. Usage: node brief_publish.mjs [--date YYYY-MM-DD] [--site URL] [--to ADDRESS] [--no-send]
// Without the reviewer's output (brief/out/<date>-brief.final.json) there is nothing to publish: no review, no issue.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteFetch } from './common.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(HERE, 'config.json'), 'utf8'));
const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? (args[args.indexOf(k) + 1] ?? true) : d);
const TODAY = arg('--date', new Date().toISOString().slice(0, 10));
const SITE = String(arg('--site', cfg.site)).replace(/\/$/, '');
const OUT = join(HERE, 'brief', 'out');
const NAME = `${TODAY}-brief`;
const SECRET = process.env.WTP_BOT_SECRET;
if (!SECRET) { console.log('::error::WTP_BOT_SECRET missing - Buyer Briefing not published'); process.exit(1); }
const finalFile = join(OUT, `${NAME}.final.json`);
if (!existsSync(finalFile)) { console.log('::error::no reviewed issue for this date - nothing to publish'); process.exit(2); }
const fin = JSON.parse(readFileSync(finalFile, 'utf8'));
const wp = JSON.parse(readFileSync(join(OUT, `${NAME}.wp.json`), 'utf8'));
const email = readFileSync(join(OUT, `${NAME}.email.html`), 'utf8');
const to = arg('--to', '');
const stateFile = join(HERE, 'brief', 'state.json');
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { guides: [], categories: [], issues: [] };
if (!to && state.issues.includes(fin.slug)) { console.log(`already published: ${fin.slug}`); process.exit(0); }

const body = { slug: fin.slug, subject: fin.subject, title: wp.title, excerpt: wp.excerpt, web: to ? '' : wp.content, email };
if (to) body.test_to = to;
if (arg('--no-send', false)) body.no_send = 1;
const r = await siteFetch(`${SITE}/wp-json/wtp/v1/sup-brief-issue?secret=${encodeURIComponent(SECRET)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const j = await r.json().catch(() => ({ message: 'non-JSON reply, HTTP ' + r.status }));
if (r.status !== 200 || !j.ok) { console.log(`::error::site refused the issue (HTTP ${r.status}): ${JSON.stringify(j).slice(0, 300)}`); process.exit(1); }
if (to) { console.log(`test mail sent to ${to.replace(/^(.).*(@.*)$/, '$1***$2')}`); process.exit(0); }
state.issues.push(fin.slug);
if (fin.guide?.url) state.guides.push(fin.guide.url);
if (fin.alt?.category) state.categories.push(fin.alt.category);
writeFileSync(stateFile, JSON.stringify(state, null, 1) + '\n');
console.log(`live: ${j.url} · ${j.to_send} accounts to e-mail`);
