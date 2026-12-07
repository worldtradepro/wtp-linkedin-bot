// Main LinkedIn page plan A (owner 2026-12-07: "以视频为主", "按方案A"): two posts a day.
//   09:00 UTC  one picture: the single-project deep post when the daily run produced one, otherwise the supplier ranking (makers.yml)
//   13:00 UK   the "project world why" video on video days (config videoQueue.everyDays from videoQueue.from),
//              otherwise the industry / region ranking picture (globe.yml)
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

async function videoFor(day) {
  const pushed = readJson('state/video_pushed.json', { pushed: {} }).pushed || {};
  if (Object.values(pushed).some((p) => String(p.dueAt || '').slice(0, 10) === day)) return 'booked';
  try {
    const q = await (await fetch(`${VQ.publicBase}/wtp/video_queue.json?t=${Date.now()}`)).json();
    if (q.some((e) => LI_STATUS.includes(e.status) && (e.account || 'main') === 'main' && !pushed[e.name])) return 'waiting';
  } catch (e) { console.log('could not read the video queue: ' + String(e.message).slice(0, 80)); }
  return null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [day, kind] = process.argv.slice(2);
  let make = true, why = '';
  if (kind === 'rank') {
    const v = isVideoDay(day) ? await videoFor(day) : null;
    if (v) { make = false; why = `video day (${v}) - the 13:00 slot is the video's`; } else why = isVideoDay(day) ? 'video day but no video is ready - ranking picture fills 13:00' : 'not a video day';
  } else if (kind === 'makers') {
    const p = readJson('state/pushed.json', { pushed: {} }); const keys = Object.keys(p.pushed || p);
    if (keys.includes(`${day}:main-deep`)) { make = false; why = 'the deep post has the 09:00 slot'; } else why = 'no deep post for that day';
  } else { console.error('usage: node plan.mjs <YYYY-MM-DD> rank|makers'); process.exit(2); }
  console.log(`${day} ${kind}: ${make ? 'make' : 'skip'} - ${why}`);
  process.exit(make ? 0 : 1);
}
