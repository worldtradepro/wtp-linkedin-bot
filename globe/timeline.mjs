// Fills the timing of an episode script from its picks (in flight order): camera keyframes, card in/out, duration, music hits.
// Same numbers as the hand-made samples (video/autopost/projects/_explainers/_globe_daily/make_timeline.py).
const INTRO = 2.4, DWELL = 3.4, PULL = 1.6, OUTRO = 3.8, LAT_OFF = 2.2, ALT_NEAR = 0.95, ALT_FAR = 2.5;
const rad = (d) => (d * Math.PI) / 180;
function gc(a, b) {
  const v = Math.sin(rad(a.lat)) * Math.sin(rad(b.lat)) + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (Math.acos(Math.min(1, Math.max(-1, v))) * 180) / Math.PI;
}
export function addTimeline(S) {
  const P = S.picks, f = P[0];
  const r2 = (x) => Math.round(x * 100) / 100;
  const cam = [{ t: 0, lat: f.lat + 18, lng: f.lng + 30, alt: 1.85 }, { t: INTRO, lat: f.lat + 12, lng: f.lng + 18, alt: 1.8 }];
  let t = INTRO, prev = null;
  const flights = [], cards = [];
  for (const k of P) {
    const d = prev ? gc(prev, k) : 60;
    const fl = d < 25 ? 1.3 : d < 70 ? 1.8 : 2.4;
    const arr = t + fl;
    const key = { t: r2(arr), lat: k.lat - LAT_OFF, lng: k.lng, alt: ALT_NEAR };
    if (prev) key.arc = d >= 25 ? r2(Math.min(1.6, d / 60)) : 0.2;
    cam.push(key, { t: r2(arr + DWELL), lat: k.lat - LAT_OFF - 0.6, lng: k.lng + 1.2, alt: ALT_NEAR - 0.05 });
    k.in = r2(arr - 0.2); k.out = r2(arr + DWELL);
    flights.push([r2(t), r2(arr)]); cards.push(k.in);
    t = arr + DWELL; prev = k;
  }
  const midLat = (P.reduce((s, k) => s + k.lat, 0) / P.length) * 0.3, last = P[P.length - 1];
  cam.push({ t: r2(t + PULL), lat: midLat, lng: last.lng - 10, alt: ALT_FAR });
  S.outroAt = r2(t + PULL - 0.3);
  S.duration = r2(t + PULL + OUTRO);
  cam.push({ t: S.duration, lat: midLat, lng: last.lng - 18, alt: ALT_FAR });
  S.titleOut = INTRO; S.cam = cam;
  S.music = { flights, cards, outro: S.outroAt };
  return S;
}
