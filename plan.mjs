// Main LinkedIn page plan A (owner 2026-12-07: "以视频为主", "按方案A"): two posts a day.
//   09:00 UTC  ONE picture, subjects in turn (owner: "就是早上1张照片，几个主体轮换"): config globe.morningCycle from globe.morningFrom -
//              "rank" = industry / region ranking (globe.yml), "makers" = supplier ranking (makers.yml); a deep post, when the daily
//              run produced one, takes the supplier ranking's morning
//   13:00 UK   the "project world why" video on video days (config videoQueue.everyDays from videoQueue.from). No ranking picture
//              in this slot any more (owner: "排行不发了，就发视频吧"): a day without a video has only the morning picture.
// Used by the workflows:  node plan.mjs <YYYY-MM-DD> rank|makers   -> exit 0 = make that picture for this day, exit 1 = skip
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(HERE, 'config.json'), 'utf8'));
const VQ = cfg.videoQueue || {};
const readJson = (f, d) => (existsSync(join(HERE, f)) ? JSON.parse(readFileSync(join(HERE, f), 'utf8')) : d);

// Is this UTC day a video day? Before videoQueue.from: never (the page had no video then).
export function isVideoDay(day) {
  if (!VQ.from || day < VQ.from) return false;
  const i = Math.round((Date.parse(day + 'T00:00:00Z') - Date.parse(VQ.from + 'T00:00:00Z')) / 86400000);
  return i % Math.max(1, VQ.everyDays || 1) === 0;
}
// Statuses push_video.mjs books. "queued_linkedin" = LinkedIn main page only (the Pinterest / Instagram posters read only "queued").
export const LI_STATUS = ['queued', 'queued_linkedin'];

// Which picture has the 09:00 slot on this UTC day?
export function morningKind(day) {
  const G = cfg.globe || {}; const cyc = G.morningCycle?.length ? G.morningCycle : ['rank', 'makers'];
  const i = Math.round((Date.parse(day + 'T00:00:00Z') - Date.parse((G.morningFrom || '2026-12-08') + 'T00:00:00Z')) / 86400000);
  return cyc[((i % cyc.length) + cyc.length) % cyc.length];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [day, kind] = process.argv.slice(2);
  if (kind !== 'rank' && kind !== 'makers') { console.error('usage: node plan.mjs <YYYY-MM-DD> rank|makers'); process.exit(2); }
  let make = morningKind(day) === kind, why = `morning picture of ${day} = ${morningKind(day)}`;
  if (make && kind === 'makers') {
    const p = readJson('state/pushed.json', { pushed: {} });
    if (Object.keys(p.pushed || p).includes(`${day}:main-deep`)) { make = false; why = 'the deep post has this morning'; }
  }
  console.log(`${day} ${kind}: ${make ? 'make' : 'skip'} - ${why}`);
  process.exit(make ? 0 : 1);
}
