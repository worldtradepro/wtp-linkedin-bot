// Fills the timing of an episode script from its picks (in flight order): camera keyframes, card in/out, duration, music hits.
// Same numbers as the hand-made samples (video/autopost/projects/_explainers/_globe_daily/make_timeline.py).
const INTRO = 2.4, DWELL = 3.4, PULL = 1.6, OUTRO = 3.8, LAT_OFF = 2.2, ALT_NEAR = 0.95, ALT_FAR = 2.5;
const rad = (d) => (d * Math.PI) / 180;
function gc(a, b) {
  const v = Math.sin(rad(a.lat)) * Math.sin(rad(b.lat)) + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (Math.acos(Math.min(1, Math.max(-1, v))) * 180) / Math.PI;
}
// Owner 2026-12-05 ("项目跟项目之间太拖沓 ... 信息密度太低"): the globe only TURNS behind the list, it does not fly down to each
// project. A row lands every ~1.9 s, the headline stays on, the whole episode is about 10 s for three rows.
function spinTimeline(S) {
  const P = S.picks, r2 = (x) => Math.round(x * 100) / 100;
  const ALT = 1.3, FIRST = 1.3, HOLD = 0.7, READ = 2.0, END = 2.8;
  const cam = [{ t: 0, lat: P[0].lat * 0.5 + 6, lng: P[0].lng + 75, alt: 1.6 }];
  const flights = [], cards = [];
  let t = 0, prev = null;
  for (const k of P) {
    const d = prev ? gc(prev, k) : 75, rot = !prev ? FIRST : d < 60 ? 0.9 : 1.2, arr = t + rot;
    cam.push({ t: r2(arr), lat: k.lat * 0.6 - 4, lng: k.lng, alt: ALT }, { t: r2(arr + HOLD), lat: k.lat * 0.6 - 4, lng: k.lng - 3, alt: ALT });
    k.in = r2(arr - 0.15); k.pinOut = r2(arr + HOLD + 0.1);
    flights.push([r2(t), r2(arr)]); cards.push(k.in);
    t = arr + HOLD; prev = k;
  }
  const last = P[P.length - 1];
  last.pinOut = r2(t + READ - 0.4);
  S.outroAt = r2(t + READ);
  S.duration = r2(S.outroAt + END);
  cam.push({ t: S.outroAt, lat: last.lat * 0.6 - 4, lng: last.lng - 12, alt: ALT }, { t: S.duration, lat: 8, lng: last.lng - 40, alt: 2.5 });
  for (const k of P) k.out = r2(S.outroAt - 0.3);
  S.titleOut = r2(S.outroAt - 0.5); S.cam = cam;
  S.music = { flights, cards, outro: S.outroAt };
  return S;
}
export function addTimeline(S) {
  if (S.spin) return spinTimeline(S);
  const P = S.picks, f = P[0];
  const r2 = (x) => Math.round(x * 100) / 100;
  // 2026-12-05 owner ("地球视频也要改进以增加前三秒留存"): no waiting intro. The camera flies from frame 0 and the first card lands at
  // about 2 s (it was 4.4 s); the title stays on during that first flight. S.slowIntro = true gives the old 2.4 s opening back.
  const intro = S.slowIntro ? INTRO : 0;
  const cam = S.slowIntro ? [{ t: 0, lat: f.lat + 18, lng: f.lng + 30, alt: 1.85 }, { t: INTRO, lat: f.lat + 12, lng: f.lng + 18, alt: 1.8 }]
    : [{ t: 0, lat: f.lat + 16, lng: f.lng + 50, alt: 2.2 }];
  let t = intro, prev = null;
  const flights = [], cards = [];
  for (const k of P) {
    const d = prev ? gc(prev, k) : 60;
    const fl = !prev && !S.slowIntro ? 2.4 : d < 25 ? 1.3 : d < 70 ? 1.8 : 2.4;
    const arr = t + fl;
    const key = { t: r2(arr), lat: k.lat - LAT_OFF, lng: k.lng, alt: ALT_NEAR };
    if (prev) key.arc = d >= 25 ? r2(Math.min(1.6, d / 60)) : 0.2;
    cam.push(key, { t: r2(arr + DWELL), lat: k.lat - LAT_OFF - 0.6, lng: k.lng + 1.2, alt: ALT_NEAR - 0.05 });
    k.in = r2(arr - 0.2); k.out = r2(arr + DWELL); k.pinOut = k.out;
    flights.push([r2(t), r2(arr)]); cards.push(k.in);
    t = arr + DWELL; prev = k;
  }
  const midLat = (P.reduce((s, k) => s + k.lat, 0) / P.length) * 0.3, last = P[P.length - 1];
  cam.push({ t: r2(t + PULL), lat: midLat, lng: last.lng - 10, alt: ALT_FAR });
  S.outroAt = r2(t + PULL - 0.3);
  if (S.rank) for (const k of P) k.out = r2(S.outroAt - 0.4);   // ranking rows stay until the ending
  S.duration = r2(t + PULL + OUTRO);
  cam.push({ t: S.duration, lat: midLat, lng: last.lng - 18, alt: ALT_FAR });
  S.titleOut = S.slowIntro ? INTRO : r2(P[0].in - 0.3); S.cam = cam;
  S.music = { flights, cards, outro: S.outroAt };
  return S;
}
