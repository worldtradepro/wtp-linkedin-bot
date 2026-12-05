// Owner 2026-12-05 ("主 WTP Instagram 账号, linkedin主页的内容吧"): the main WTP Instagram carries the same pictures as the main
// LinkedIn page - the 09:00 deep card (push.mjs), the 13:00 ranking image and the 17:00 supplier ranking image (globe/publish.mjs).
// Called right after a LinkedIn post was booked: books the same image, same time, on the Buffer Instagram channel
// config.instagram.mainBufferChannelId (by id: the course account's channel shows the same name "worldtradepro" in Buffer).
// Never throws - an Instagram problem must not turn the LinkedIn run red. Off switch: config.instagram.mirrorMain = false.
const IG_MAX = 2200;

// LinkedIn-only lines (repost / follow-this-page asks) are dropped; Instagram caps captions at 2,200 characters.
export function igCaption(text) {
  const lines = String(text || '').split('\n').filter((l) => !/^\s*(♻️|✅)|follow this page|repost/i.test(l));
  let out = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (out.length > IG_MAX) {
    out = out.slice(0, IG_MAX);
    const cut = out.lastIndexOf('\n');
    if (cut > IG_MAX * 0.6) out = out.slice(0, cut);
    out = out.trim();
  }
  return out;
}

// The Instagram channels live in Buffer ACCOUNT 1; the LinkedIn channels (BUFFER_API_KEY) in account 2 - so this step needs its own key,
// secret BUFFER_API_KEY_IG (account 1). Missing key -> skipped with a log line.
async function gql(query, variables) {
  const r = await fetch('https://api.buffer.com', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.BUFFER_API_KEY_IG }, body: JSON.stringify({ query, variables }) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || b.errors) throw new Error(`Buffer ${r.status}: ${JSON.stringify(b.errors || b).slice(0, 300)}`);
  return b.data;
}

export async function mirrorToInstagram({ cfg, text, imageUrl, dueAt, log = console.log }) {
  const IG = cfg.instagram || {};
  if (IG.mirrorMain === false || !IG.mainBufferChannelId) return null;
  if (!process.env.BUFFER_API_KEY_IG) { log('  instagram: secret BUFFER_API_KEY_IG not set - not mirrored'); return null; }
  if (!imageUrl || !dueAt) { log('  instagram: no image or time - not mirrored'); return null; }
  try {
    const channelId = IG.mainBufferChannelId;
    const want = Date.parse(dueAt);
    // a repeated run must not book the same slot twice: skip when the Instagram channel already has a post within 30 min
    const orgs = (await gql('query { account { organizations { id } } }')).account.organizations;
    for (const o of orgs) {
      const d = await gql('query($id:OrganizationId!){posts(input:{organizationId:$id,filter:{status:[scheduled,sending]}},first:100){edges{node{dueAt channelId}}}}', { id: o.id });
      if ((d.posts?.edges || []).some((e) => e.node.channelId === channelId && Math.abs(Date.parse(e.node.dueAt) - want) < 30 * 60000)) {
        log('  instagram: a post already sits within 30 min of ' + dueAt + ' - not mirrored');
        return null;
      }
    }
    const input = { text: igCaption(text), channelId, schedulingType: 'automatic', mode: 'customScheduled', dueAt: new Date(want).toISOString(),
      assets: [{ image: { url: imageUrl } }], metadata: { instagram: { type: 'post', shouldShareToFeed: true } } };
    const res = (await gql(`mutation($input: CreatePostInput!) { createPost(input: $input) { __typename ... on PostActionSuccess { post { id dueAt } } ... on MutationError { message } } }`, { input })).createPost;
    if (!res.post) { log('  instagram: Buffer refused - ' + (res.message || res.__typename)); return null; }
    log('  instagram: booked ' + res.post.id + ' · due ' + res.post.dueAt);
    return res.post.id;
  } catch (e) {
    log('  instagram: failed - ' + String(e.message || e).slice(0, 200));
    return null;
  }
}
