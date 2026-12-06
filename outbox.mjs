// Outbox: finished LinkedIn posts wait here until book.mjs puts them on Buffer.
// Owner 2026-12-06: making a post must be early (GitHub starts scheduled runs hours late), but booking early fills Buffer's
// 10-posts-per-channel limit. So the makers (push.mjs, globe/publish.mjs) only write state/outbox/<key>.json, and book.yml
// (hourly) books whatever is due in the next buffer.bookWindowHours hours.
// One file per post: a maker only ever creates files and the booker only ever edits them, so their git pushes never conflict.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const OUTBOX_DIR = path.join(ROOT, 'state', 'outbox');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));

export const outboxOn = () => (cfg.buffer || {}).outbox === true && (cfg.buffer || {}).pushMode !== 'draft';

const fileFor = (key) => path.join(OUTBOX_DIR, key.replace(/[^A-Za-z0-9._-]+/g, '_') + '.json');

// account: 'main' | 'infra' (config.json buffer.channels) · dueAt: ISO time wanted · assets: Buffer CreatePostInput assets
export function enqueue({ key, account, dueAt, text, assets = [], source }) {
  if (!key || !account || !dueAt || !text) throw new Error('outbox: key, account, dueAt and text are required');
  fs.mkdirSync(OUTBOX_DIR, { recursive: true });
  const f = fileFor(key);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));   // a repeated run never queues the same post twice
  const entry = { key, account, dueAt: new Date(dueAt).toISOString(), text, assets, source: source || null, createdAt: new Date().toISOString(), postId: null };
  fs.writeFileSync(f, JSON.stringify(entry, null, 1));
  return entry;
}

export function readAll() {
  if (!fs.existsSync(OUTBOX_DIR)) return [];
  return fs.readdirSync(OUTBOX_DIR).filter((f) => f.endsWith('.json'))
    .map((f) => ({ file: path.join(OUTBOX_DIR, f), ...JSON.parse(fs.readFileSync(path.join(OUTBOX_DIR, f), 'utf8')) }));
}

export function save(entry) {
  const { file, ...rest } = entry;
  fs.writeFileSync(file || fileFor(rest.key), JSON.stringify(rest, null, 1));
}
