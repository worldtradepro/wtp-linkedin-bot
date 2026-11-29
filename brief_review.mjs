// Buyer Briefing, step 2 of 3: the reviewer. A second, independent model call reads the editor's issue against the
// material and looks for what code cannot see: a row that is not really a purchase (charter, extension, asset sale, a
// study), a "supplier" that is in fact the buyer or a consultant, two rows about one deal, a sentence that says more than
// the material supports, advice to buy from someone, wording a non-native reader would not follow.
// The reviewer can only REMOVE or BLOCK, never add or rewrite (owner, 2026-11-29: fully automatic, with a reviewer in
// place of his own sign-off):
//   remove_suppliers / remove_flows / remove_top / drop_question / drop_guide -> applied in code, issue is rendered again
//   block: true -> nothing is published or sent this week (exit 2); also when fewer than 5 supplier rows are left,
//                  or when the reviewer cannot be reached (no review = no send).
// Then renders: brief/out/<date>-brief.web.html, .email.html, .wp.json and .review.json.
// Usage: node brief_review.mjs [--date YYYY-MM-DD] [--site URL]

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ask, engine } from './llm.mjs';
import { render } from './brief_render.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(join(HERE, 'config.json'), 'utf8'));
const B = cfg.brief || {};
const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? (args[args.indexOf(k) + 1] ?? true) : d);
const TODAY = arg('--date', new Date().toISOString().slice(0, 10));
const OUT = join(HERE, 'brief', 'out');
const NAME = `${TODAY}-brief`;
const M = JSON.parse(readFileSync(join(OUT, `${NAME}.material.json`), 'utf8'));
const issue = JSON.parse(readFileSync(join(OUT, `${NAME}.issue.json`), 'utf8'));
if (!engine() && !arg('--answer') && !arg('--prompt-only')) { console.log('::error::no model credentials - no review, so no issue'); process.exit(2); }

const SYSTEM = `You are the reviewer of "Buyer Briefing", a weekly e-mail for people who buy equipment and services for energy, mining and industrial projects. An editor wrote the ISSUE from the MATERIAL. Your job is to protect readers and the publisher from mistakes. Be strict and specific. You cannot rewrite; you can only remove items or block the issue.
Check each part of the ISSUE against the MATERIAL:
- suppliers rows: is it really a purchase of equipment, construction or engineering work, won by that supplier from that buyer? Remove rows that are a charter, a contract extension or renewal, an asset sale or acquisition, a financing, an offtake or supply-of-commodity deal, a study with no supplier interest, or where the "supplier" is really the buyer, a subsidiary of the buyer, a consultant or a lender. Remove one of two rows that describe the same deal. Remove a row whose "won" text says something the deal's project, capacity or role does not support.
- top: remove an item that states something the material does not support, gives advice to buy from a named company, or predicts prices.
- flows: remove an item whose text goes beyond its source text, or that is not about freight, ports, duties or export limits.
- question: drop it if its number is not in prices or in a supplier row, or if it accuses a supplier of anything.
- guide: drop it if the blurb promises content the guide title and summary do not show.
- block the whole issue only for something serious: names a company as doing wrong without a source in the material, the supplier table is mostly wrong, or the text reads as paid promotion.
Return ONE JSON object only, no markdown fences:
{"block": false, "block_reason": "", "remove_suppliers": [deal numbers], "remove_flows": [i numbers], "remove_top": [positions 1-3], "drop_question": false, "drop_guide": false, "notes": ["one short line per decision, with the reason"]}`;
const slim = { week: M.week, stats: M.stats, deals: M.deals, tenders: M.tenders, prices: M.prices, rates: M.rates, lists: M.lists, flows: M.flows, guides: M.guides.filter((g) => g.url === issue.guide?.url), finder_category: issue.alt?.category };
const view = { title: issue.title, top: issue.top, suppliers: issue.suppliers, flows: issue.flows, question: issue.question, guide: issue.guide, alt: issue.alt };
const USER = `MATERIAL (JSON):\n${JSON.stringify(slim, null, 1)}\n\nISSUE (JSON):\n${JSON.stringify(view, null, 1)}\n\nReview it now.`;
const parse = (t) => JSON.parse(String(t).replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim());

if (arg('--prompt-only')) { writeFileSync(join(OUT, `${NAME}.review.prompt.txt`), `${SYSTEM}

=====

${USER}`); console.log('review prompt written'); process.exit(0); }
let rv = null, model = '';
if (arg('--answer')) { rv = parse(readFileSync(arg('--answer'), 'utf8')); model = 'answer file'; }
for (let attempt = 1; attempt <= 2 && !rv; attempt++) {
  try {
    const r = await ask(SYSTEM, [{ role: 'user', content: USER }], { model: B.review_model || B.model || cfg.newsletter?.weekly?.model || cfg.weeklyReport?.model, title: 'Buyer Briefing reviewer', maxTokens: 3000, temperature: 0 });
    model = r.model; rv = parse(r.text);
  } catch (e) { console.log(`reviewer attempt ${attempt} failed: ${e.message.slice(0, 200)}`); }
}
if (!rv) { console.log('::error::the reviewer gave no answer - nothing is published without a review'); process.exit(2); }
const nums = (a) => new Set((Array.isArray(a) ? a : []).map(Number));
const rs = nums(rv.remove_suppliers), rf = nums(rv.remove_flows), rt = nums(rv.remove_top);
const before = { suppliers: issue.suppliers.length, flows: (issue.flows || []).length, top: issue.top.length };
issue.suppliers = issue.suppliers.filter((r) => !rs.has(Number(r.deal)));
issue.flows = (issue.flows || []).filter((f) => !rf.has(Number(f.i)));
issue.top = issue.top.filter((_, i) => !rt.has(i + 1));
if (rv.drop_question) issue.question = null;
if (rv.drop_guide) issue.guide = null;
let blocked = !!rv.block, why = rv.block_reason || '';
if (!blocked && issue.suppliers.length < 5) { blocked = true; why = `only ${issue.suppliers.length} supplier rows left after review`; }
if (!blocked && !issue.top.length) { blocked = true; why = 'no top lines left after review'; }
const report = { date: TODAY, slug: issue.slug, model, blocked, why, before, after: { suppliers: issue.suppliers.length, flows: issue.flows.length, top: issue.top.length }, removed: { suppliers: [...rs], flows: [...rf], top: [...rt], question: !!rv.drop_question, guide: !!rv.drop_guide }, notes: rv.notes || [] };
writeFileSync(join(OUT, `${NAME}.review.json`), JSON.stringify(report, null, 1));
console.log(`reviewer (${model}): ${blocked ? 'BLOCKED: ' + why : 'passed'} · suppliers ${before.suppliers} -> ${report.after.suppliers}, flows ${before.flows} -> ${report.after.flows}, top ${before.top} -> ${report.after.top}`);
for (const n of report.notes) console.log('  - ' + n);
if (blocked) { console.log('::error::Buyer Briefing blocked by the reviewer - not published, not sent'); process.exit(2); }
const out = render(issue, M, { site: cfg.site });
writeFileSync(join(OUT, `${NAME}.web.html`), out.web);
writeFileSync(join(OUT, `${NAME}.email.html`), out.email);
writeFileSync(join(OUT, `${NAME}.wp.json`), JSON.stringify(out.wp, null, 1));
writeFileSync(join(OUT, `${NAME}.final.json`), JSON.stringify({ ...issue, subject: out.subject }, null, 1));
console.log(`rendered: ${out.wp.url} · subject "${out.subject}"`);
