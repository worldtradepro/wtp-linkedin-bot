// After globe/build.mjs and the images-branch upload: e-mails the owner a preview (video link + caption + what was checked) and,
// ONLY when config.json globe.post is true, books the video on the main LinkedIn page via Buffer at globe.slotUtc.
// Owner 2026-12-03: deploy on GitHub; posting starts after the one-week series test (~12-09) - until then post stays false.
//   IMAGES_SHA=<sha> node globe/publish.mjs --date YYYY-MM-DD [--no-buffer] [--no-mail]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sendMail } from '../ses_mail.mjs';
import { outboxOn, enqueue } from '../outbox.mjs';
const H = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(H, '..');
const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
const cfg = all.globe;
const P = arg('date') || new Date().toISOString().slice(0, 10);
// --kind makers = the supplier ranking image: own folder (<date>-makers), own slot (globe.makersSlotUtc) and own state file
const MAKERS = arg('kind') === 'makers', K = MAKERS ? P + '-makers' : P, SLOT = MAKERS ? (cfg.makersSlotUtc || '17:00') : cfg.slotUtc;
const dir = path.join(ROOT, 'reports', 'out', 'globe', K);
const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const STATE = path.join(ROOT, 'state', MAKERS ? 'makers.json' : 'globe.json');
const state = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : (MAKERS ? { index: 0, no: 0, runs: {} } : { projectNo: 0, supplierNo: 0, catIndex: 0, runs: {} });
const repo = process.env.GITHUB_REPOSITORY || 'worldtradepro/wtp-linkedin-bot';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

let postId = null, dueAt = null;
const url = man.file ? `https://cdn.jsdelivr.net/gh/${repo}@${process.env.IMAGES_SHA}/globe/${K}/${man.file}` : null;
const postOn = cfg.post && (!cfg.postFrom || new Date().toISOString().slice(0, 10) >= cfg.postFrom || P >= cfg.postFrom);
if (man.file && postOn && !process.argv.includes('--no-buffer')) {
  const KEY = process.env.BUFFER_API_KEY;
  const gql = async (query, variables) => {
    const r = await fetch('https://api.buffer.com', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY }, body: JSON.stringify({ query, variables }) });
    const b = await r.json().catch(() => ({}));
    if (!r.ok || b.errors) throw new Error(`Buffer ${r.status}: ${JSON.stringify(b.errors || b).slice(0, 300)}`);
    return b.data;
  };
  const head = await fetch(url, { method: 'HEAD' });
  const isImage = /\.jpe?g$/i.test(man.file);
  if (!head.ok || !(isImage ? /image/ : /video/).test(head.headers.get('content-type') || '')) throw new Error(`media URL not ready: ${head.status} ${head.headers.get('content-type')}`);
  if (outboxOn()) {
    // 2026-12-06 owner: queue it; book.yml books it within a day of the slot (Buffer holds only 10 per channel)
    const key = `globe:${K}`;
    const e = enqueue({ key, account: cfg.account || 'main', dueAt: `${P}T${SLOT}:00Z`, text: man.caption,
      assets: [isImage ? { image: { url } } : { video: { url, metadata: { thumbnailOffset: 100 } } }], source: 'globe/publish.mjs' });
    postId = 'outbox:' + key; dueAt = e.dueAt;
    console.log('queued in the outbox for', dueAt);
  } else {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const want = norm(all.buffer.channels[cfg.account || 'main']);
  let channelId = null;
  for (const o of (await gql('query { account { organizations { id } } }')).account.organizations) {
    const ch = (await gql('query($id: OrganizationId!) { channels(input: { organizationId: $id }) { id name service } }', { id: o.id })).channels;
    const hit = ch.filter((c) => /linkedin/i.test(c.service)).find((c) => norm(c.name) === want);
    if (hit) { channelId = hit.id; break; }
  }
  if (!channelId) throw new Error('Buffer LinkedIn channel not found');
  // owner 2026-12-04: post every day at slotUtc. Scheduled runs on this repo start hours late, so book the NEXT FREE slot:
  // today's if it is still 45+ min away, else tomorrow's; a day that already has a main-page post (scheduled) is skipped.
  const busy = new Set((await gql('query($id:OrganizationId!){posts(input:{organizationId:$id,filter:{status:[scheduled,sending]}},first:100){edges{node{dueAt channelId}}}}',
    { id: (await gql('query { account { organizations { id } } }')).account.organizations[0].id })).posts.edges.filter((e) => e.node.channelId === channelId).map((e) => Date.parse(e.node.dueAt)));
  // owner 2026-12-05: the main page now carries 3-5 posts a day, so a slot is taken only when another post sits within two hours of it
  const taken = (t) => [...busy].some((b) => Math.abs(b - t) < 120 * 60000);
  let due = Date.parse(`${P}T${SLOT}:00Z`);
  if (due < Date.now() + 45 * 60000) due += 86400000;
  for (let k = 0; k < 3 && taken(due); k++) due += 86400000;
  if (cfg.postFrom && new Date(due).toISOString().slice(0, 10) < cfg.postFrom) due = Date.parse(`${cfg.postFrom}T${SLOT}:00Z`);
  if (taken(due)) { console.log('next three slots are taken - not booked'); }
  else {
    const input = { text: man.caption, channelId, schedulingType: 'automatic', mode: 'customScheduled', dueAt: new Date(due).toISOString(),
      assets: [isImage ? { image: { url } } : { video: { url, metadata: { thumbnailOffset: 100 } } }] };
    const res = (await gql(`mutation($input: CreatePostInput!) { createPost(input: $input) { __typename ... on PostActionSuccess { post { id dueAt } } ... on MutationError { message } } }`, { input })).createPost;
    if (!res.post) throw new Error('Buffer refused: ' + (res.message || res.__typename));
    postId = res.post.id; dueAt = res.post.dueAt;
    // a green run is not proof (2026-10-01 lesson): read the post back
    const back = (await gql('query($id: PostId!) { post(input: { id: $id }) { id status dueAt } }', { id: postId })).post;
    if (!back || !back.dueAt) throw new Error('booked post not found on read-back');
    console.log('booked', postId, back.status, back.dueAt);
  }
  }
}

if (!process.argv.includes('--no-mail')) {
  const checked = fs.existsSync(path.join(dir, 'checked.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'checked.json'), 'utf8')) : [];
  const title = man.skip ? `Globe ${P}: nothing posted - ${man.skip}`
    : `${man.type === 'makers' ? 'Supplier ranking: ' + man.key : man.type === 'rank' ? 'Top 3 ' + man.group + ' (' + man.days + ' days)' : man.type === 'project' ? 'Daily Project Globe' : 'WHO MAKES IT?'} No. ${String(man.no).padStart(3, '0')} - ${postId ? (String(postId).startsWith('outbox:') ? 'queued for ' : 'booked for ') + dueAt : 'preview, not posted'}`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5">
<p><b>${esc(title)}</b></p>
${url ? (/.jpe?g$/i.test(man.file) ? `<p><a href="${url}"><img src="${url}" width="360" alt="ranking card"></a></p>` : `<p><a href="${url}">Watch the video</a> (${man.duration} s, ${man.mb} MB)</p>`) : ''}
${man.caption ? `<p><b>Post text</b></p><pre style="white-space:pre-wrap;font-family:Arial,sans-serif">${esc(man.caption)}</pre>` : ''}
${checked.length ? `<p><b>Fact check</b> (each item was checked against its sources before it could go on a card)</p><ul>${checked.map((c) =>
    `<li>${c.ok ? '✅' : '❌'} ${esc(c.name)} - ${esc(c.reason || c.skip || '')}${(c.sources || []).slice(0, 2).map((s) => ` <a href="${esc(s)}">source</a>`).join('')}</li>`).join('')}</ul>` : ''}
<p style="color:#777">${postOn ? 'Posting is ON.' : 'Posting is OFF (preview only). Turn on: config.json globe.post = true.'} If something is wrong after it posts, delete the post on LinkedIn.</p></div>`;
  await sendMail({ to: cfg.previewTo, subject: title, html });
  console.log('preview mailed');
}

if (man.file) {
  // episode numbers count only what really went out (previews keep No. 001 until posting starts); categories rotate anyway
  if (postId) { if (man.type === 'rank') state.rankNo = man.no; else if (man.type === 'project') state.projectNo = man.no; else state.supplierNo = man.no; }
  // ranking: the next run starts with the next industry; a group's last three names stop it from coming back unchanged
  if (man.type === 'rank') { state.rankIndex = man.groupIndex + 1; if (postId) { state.rankShown = { ...(state.rankShown || {}), [man.group]: man.picks }; state.rankTurns = { ...(state.rankTurns || {}), [man.group]: (state.rankTurns?.[man.group] || 0) + 1 }; } }
  if (man.type === 'supplier') state.catIndex = man.catIndex + 1;
  if (man.type === 'makers') { state.index = man.index + 1; if (postId) state.no = man.no; }
}
state.runs ||= {};
state.runs[P] = { type: man.type, key: man.key || undefined, no: man.no || null, file: man.file || null, skip: man.skip || null, url, postId, dueAt, picks: man.picks || undefined, group: man.group || undefined, days: man.days || undefined };
fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
