// Renders globe/page.html frame by frame (deterministic camera, software WebGL: no GPU needed) and encodes a silent mp4.
//   node globe/record.mjs <script.json> <dots.json> <out.mp4>  [--still t1,t2,...]   (stills land next to out.mp4)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const H = path.dirname(fileURLToPath(import.meta.url));
const [scriptFile, dotsFile, mp4] = process.argv.slice(2);
const stillArg = process.argv.indexOf('--still');
const S = JSON.parse(fs.readFileSync(scriptFile, 'utf8'));
const D = JSON.parse(fs.readFileSync(dotsFile, 'utf8'));
const FPS = 30, N = Math.round(S.duration * FPS);
const outDir = path.dirname(mp4), framesDir = mp4.replace(/\.mp4$/, '_frames');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const MIME = { html: 'text/html', js: 'text/javascript', jpg: 'image/jpeg', woff2: 'font/woff2', svg: 'image/svg+xml' };
await page.route('http://globe.local/**', (r) => {
  const f = path.join(H, decodeURIComponent(new URL(r.request().url()).pathname.slice(1)));
  if (!f.startsWith(H) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' });
  r.fulfill({ status: 200, contentType: MIME[f.split('.').pop()] || 'application/octet-stream', body: fs.readFileSync(f) });
});
const GEO = S.style === 'paper' ? JSON.parse(fs.readFileSync(path.join(H, 'assets', 'countries.geojson'), 'utf8')) : null;
await page.addInitScript(({ dots, picks, s, geo }) => { window.__DOTS = dots; window.__PICKS = picks; window.__SCRIPT = s; window.__GEO = geo; },
  { dots: D.dots, picks: S.picks, s: S, geo: GEO });
await page.goto('http://globe.local/page.html');
await page.evaluate(() => window.__ready());
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(1500);
const shot = async (t, file, opts = {}) => {
  await page.evaluate((t) => window.render(t), t);
  await page.evaluate((t) => window.render(t), t);   // second pass: pin positions use the camera just set
  await page.screenshot({ path: file, timeout: 120000, ...opts });
};
if (stillArg > 0) {
  for (const t of process.argv[stillArg + 1].split(',').map(Number)) await shot(t, path.join(outDir, `still_${t}.png`));
  console.log('stills done');
} else {
  fs.rmSync(framesDir, { recursive: true, force: true }); fs.mkdirSync(framesDir, { recursive: true });
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    await shot(i / FPS, path.join(framesDir, `f${String(i).padStart(4, '0')}.jpg`), { type: 'jpeg', quality: 92 });
    if (i % 120 === 0) console.log('frame', i, '/', N, Math.round((Date.now() - t0) / 1000) + 's');
  }
  // crf 22 keeps a ~35 s episode well under jsDelivr's 20 MB file limit
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(framesDir, 'f%04d.jpg'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-preset', 'medium', '-movflags', '+faststart', mp4]);
  fs.rmSync(framesDir, { recursive: true, force: true });
  console.log('saved', mp4);
}
await browser.close();
