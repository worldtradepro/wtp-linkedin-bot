// Was this week's World Trade Pro Weekly already sent?  Exit 0 = yes (skip), 1 = no (go ahead).
//
// ses_send.mjs stops a second send by the key "<UTC date>-weekly", so it only catches a repeat on the SAME day.
// GitHub starts this repo's scheduled runs very late: on 2026-12-16 the third Tuesday trigger started at 00:21 UTC
// Wednesday, found no "2026-12-16-weekly" record and began building a second issue for every subscriber (it failed
// in the build step by chance). This check looks at the whole Monday-Sunday week (UTC) instead.
//
// Usage: node newsletter_week_guard.mjs [state.json] [--date YYYY-MM-DD]
import { readFileSync, existsSync } from 'node:fs';

const args = process.argv.slice(2);
const di = args.indexOf('--date');
const today = di >= 0 ? args[di + 1] : new Date().toISOString().slice(0, 10);
const file = args.find((a, i) => !a.startsWith('--') && (di < 0 || i !== di + 1)) || 'state/newsletter.json';

const monday = (iso) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const week = monday(today);
const sent = Object.entries(state).find(([k, v]) => {
  const m = /^(\d{4}-\d{2}-\d{2})-weekly$/.exec(k);
  return m && v?.done && monday(m[1]) === week;
});

if (sent) {
  console.log(`This week's Weekly is already sent: ${sent[0]} (${sent[1].sent} messages) - nothing to do on ${today}`);
  process.exit(0);
}
console.log(`No Weekly sent yet in the week of ${week} - go ahead on ${today}`);
process.exit(1);
