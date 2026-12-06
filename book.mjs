// Books the outbox (state/outbox/*.json, written by push.mjs and globe/publish.mjs) on Buffer. Runs every hour (book.yml).
// Owner 2026-12-06: posts are made one day ahead; Buffer only gets what is due within buffer.bookWindowHours, so a channel
// never holds more than about a day of posts (Buffer's limit is 10 per channel). A post whose slot has passed is booked in the
// next free spot (min gap buffer.minGapMinutes) and the owner gets an e-mail; more than buffer.maxLateHours late = dropped + e-mail.
//   node book.mjs [--dry]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAll, save } from './outbox.mjs';
import { sendMail } from './ses_mail.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(HERE, 'config.json'), 'utf8'));
const B = cfg.buffer || {};
const DRY = process.argv.includes('--dry');
const KEY = process.env.BUFFER_API_KEY || '';
const WINDOW = (B.bookWindowHours ?? 26) * 3600000;
const GAP = (B.minGapMinutes ?? 180) * 60000;
const MAX_LATE = (B.maxLateHours ?? 12) * 3600000;
const LIMIT = B.maxScheduledPerChannel ?? 10;
const MAIL_TO = cfg.globe?.previewTo;
const log = (...a) => console.log(...a);

if (process.env.BOT_PAUSED === 'true' || cfg.automation?.paused) { log('Paused - nothing booked.'); process.exit(0); }
const now = Date.now();
const todo = readAll().filter((e) => !e.postId && !e.dropped).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
const due = todo.filter((e) => Date.parse(e.dueAt) <= now + WINDOW);
log(`Outbox: ${todo.length} waiting, ${due.length} due within ${WINDOW / 3600000} h`);
if (!due.length) process.exit(0);
if (!KEY) { console.error('ERROR: BUFFER_API_KEY is not set'); process.exit(1); }

async function gql(query, variables) {
  const r = await fetch('https://api.buffer.com', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ query, variables }) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || b.errors) throw new Error(`Buffer ${r.status}: ${JSON.stringify(b.errors || b).slice(0, 300)}`);
  return b.data;
}

// channel ids + what is already scheduled on them
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const channels = {}, dues = {};
for (const o of (await gql('query { account { organizations { id } } }')).account.organizations) {
  const chans = (await gql('query($id: OrganizationId!) { channels(input: { organizationId: $id }) { id name service } }', { id: o.id })).channels;
  for (const [acct, name] of Object.entries(B.channels || {})) {
    const hit = chans.filter((c) => /linkedin/i.test(c.service)).find((c) => norm(c.name) === norm(name));
    if (hit && !channels[acct]) channels[acct] = hit.id;
  }
  const d = await gql('query($id: OrganizationId!) { posts(input: { organizationId: $id, filter: { status: [scheduled, sending] } }, first: 100) { edges { node { dueAt channelId } } } }', { id: o.id });
  for (const { node: n } of d.posts.edges) if (n.dueAt) (dues[n.channelId] ||= []).push(Date.parse(n.dueAt));
}

// first time >= wanted (and >= now + 15 min) that keeps GAP from every post already on the channel
function placeAt(list, wanted) {
  let t = Math.max(wanted, Date.now() + 15 * 60000);
  for (let i = 0; i < 60; i++) { const c = list.find((d) => Math.abs(d - t) < GAP); if (!c) return t; t = c + GAP; }
  return t;
}

const M = `mutation($input: CreatePostInput!) { createPost(input: $input) { __typename ... on PostActionSuccess { post { id dueAt } } ... on MutationError { message } } }`;
const notes = []; let failed = 0, booked = 0;
for (const e of due) {
  const ch = channels[e.account];
  if (!ch) { console.error(`- ${e.key}: no Buffer channel for "${e.account}"`); failed++; continue; }
  const list = (dues[ch] ||= []);
  const wanted = Date.parse(e.dueAt);
  const at = placeAt(list, wanted);
  if (at - wanted > MAX_LATE) {
    e.dropped = new Date().toISOString(); e.dropReason = `slot passed more than ${MAX_LATE / 3600000} h ago`;
    if (!DRY) save(e);
    notes.push(`NOT POSTED (too late): ${e.account} ${e.dueAt.slice(0, 16)} UTC - ${e.text.slice(0, 80)}`); log(`- ${e.key}: dropped, too late`);
    continue;
  }
  if (list.length >= LIMIT) { log(`- ${e.key}: ${list.length} posts already waiting on ${e.account} - next run`); if (wanted < now) notes.push(`WAITING (Buffer full): ${e.account} ${e.dueAt.slice(0, 16)} ${e.text.slice(0, 70)}`); continue; }
  const input = { text: e.text, channelId: ch, schedulingType: 'automatic', mode: 'customScheduled', dueAt: new Date(at).toISOString(), assets: e.assets || [] };
  if (DRY) { log(`- ${e.key} -> ${e.account} at ${input.dueAt}${at - wanted > 60000 ? ' (wanted ' + e.dueAt + ')' : ''}`); list.push(at); continue; }
  try {
    const res = (await gql(M, { input })).createPost;
    if (!res.post) throw new Error(res.message || res.__typename);
    const back = (await gql('query($id: PostId!) { post(input: { id: $id }) { id status dueAt } }', { id: res.post.id })).post;   // a green run is not proof
    if (!back?.dueAt) throw new Error('not found on read-back');
    e.postId = res.post.id; e.bookedAt = new Date().toISOString(); e.bookedFor = back.dueAt;
    save(e); list.push(at); booked++;
    log(`- ${e.key}: booked ${e.postId} for ${back.dueAt}`);
    if (at - wanted > 30 * 60000) notes.push(`LATE: ${e.account} slot ${e.dueAt.slice(0, 16)} UTC -> posted ${back.dueAt.slice(0, 16)} UTC - ${e.text.slice(0, 70)}`);
  } catch (err) { console.error(`- ${e.key}: ${err.message}`); failed++; }
  await new Promise((r) => setTimeout(r, 700));
}

log(`Done: ${booked} booked · ${failed} failed`);
if (notes.length && !DRY && MAIL_TO) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  try { await sendMail({ to: MAIL_TO, subject: `LinkedIn: ${notes.length} post(s) off schedule`, html: `<div style="font-family:Arial,sans-serif;font-size:15px"><p>The hourly booker found posts that missed their slot:</p><ul>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` }); log('owner mailed'); }
  catch (err) { console.error('mail failed: ' + err.message); }
}
if (failed) process.exit(1);
