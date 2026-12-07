// usage: node score-hints.mjs <hint-scores.json> <hints-all.json>
// Joins the manual scores with the collected hints, checks every hint is scored exactly once,
// and prints accuracy per hint, per failure group, and by the model's own confidence.
import fs from 'node:fs';
const [scoresFile, hintsFile] = process.argv.slice(2);
const S = JSON.parse(fs.readFileSync(scoresFile, 'utf8'));
const hints = JSON.parse(fs.readFileSync(hintsFile, 'utf8'));

const score = new Map(); // `${cluster}/${run}` -> { score, truth }
const set = (key, s, truth) => { if (score.has(key)) throw new Error('scored twice: ' + key); score.set(key, { s, truth }); };
for (const g of S.groups) {
  if (g.cluster === 'unverifiable') {
    for (const c of Object.keys(g.clusters)) for (const h of hints.find((x) => x.cluster === c).hints) set(`${c}/${h.run}`, 'unverifiable', null);
    continue;
  }
  for (const [k, s] of Object.entries(g.scores)) set(k.includes('/') ? k : `${g.cluster}/${k}`, s, g.truth);
}
const rows = hints.flatMap((g) => g.hints.map((h) => ({ cluster: g.cluster, run: h.run, conf: h.confidence, ...(score.get(`${g.cluster}/${h.run}`) ?? {}) })));
const missing = rows.filter((r) => !r.s);
if (missing.length) throw new Error('unscored: ' + missing.map((r) => `${r.cluster}/${r.run}`).join(', '));
if (score.size !== rows.length) throw new Error(`scores ${score.size} vs hints ${rows.length}`);

const count = (rs) => Object.fromEntries(['right', 'partial', 'wrong', 'unverifiable'].map((k) => [k, rs.filter((r) => r.s === k).length]));
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-');
const line = (label, rs) => {
  const c = count(rs), n = c.right + c.partial + c.wrong;
  console.log(`| ${label} | ${rs.length} | ${n} | ${c.right} (${pct(c.right, n)}) | ${c.partial} (${pct(c.partial, n)}) | ${c.wrong} (${pct(c.wrong, n)}) | ${pct(c.right + c.partial, n)} | ${c.unverifiable} |`);
};
console.log('| Set | Hints | Scored | Right | Partial | Wrong | Right or partial | Unverifiable |');
console.log('|---|---|---|---|---|---|---|---|');
line('All hints', rows);
line('Ground truth confirmed', rows.filter((r) => r.truth && r.truth.startsWith('confirmed')));
line('Ground truth probable', rows.filter((r) => r.truth === 'probable'));

// Per failure group: a group counts once, scored by its most common verdict across runs.
const byGroup = new Map();
for (const r of rows) { if (r.s === 'unverifiable') continue; const a = byGroup.get(r.cluster) ?? []; a.push(r.s); byGroup.set(r.cluster, a); }
const majority = (a) => ['right', 'partial', 'wrong'].map((k) => [k, a.filter((x) => x === k).length]).sort((x, y) => y[1] - x[1])[0][0];
const g = [...byGroup.values()].map(majority);
console.log(`\nPer failure group (${g.length} scored groups, majority verdict across runs): right ${g.filter((x) => x === 'right').length}, partial ${g.filter((x) => x === 'partial').length}, wrong ${g.filter((x) => x === 'wrong').length}.`);

const avg = (a) => (a.length ? (a.reduce((s, x) => s + x, 0) / a.length).toFixed(2) : '-');
const conf = (k) => rows.filter((r) => r.s === k && typeof r.conf === 'number').map((r) => r.conf);
console.log(`Mean model confidence: right ${avg(conf('right'))}, partial ${avg(conf('partial'))}, wrong ${avg(conf('wrong'))}, unverifiable ${avg(conf('unverifiable'))}.`);
