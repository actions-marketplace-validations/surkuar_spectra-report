// usage: node extract-hints.mjs <elDir> <out.json> [hintsFileName]
// Collects every hint from runs/<id>/hints.txt (and hints-29698-<id>.txt), keyed by failure signature.
import fs from 'node:fs';
import path from 'node:path';
const [elDir, outFile, hintsName = 'hints.txt'] = process.argv.slice(2);
const files = [];
for (const id of fs.readdirSync(path.join(elDir, 'runs'))) {
  const f = path.join(elDir, 'runs', id, hintsName);
  if (fs.existsSync(f)) files.push([id, f]);
}
if (hintsName === 'hints.txt') for (const f of fs.readdirSync(elDir)) {
  const m = f.match(/^hints-29698-(\d+)\.txt$/);
  if (m) files.push([m[1], path.join(elDir, f)]);
}
const textOf = (raw) => {
  try {
    const j = JSON.parse(raw);
    if (j.content) return j.content.filter((c) => c.type === 'text').map((c) => c.text).join('');
    return raw;
  } catch { return raw; }
};
const parseHint = (t) => { const m = t.match(/\{[\s\S]*\}/); try { return JSON.parse(m[0]); } catch { return { raw: t.slice(0, 400) }; } };
const groups = new Map();
for (const [run, f] of files) {
  const s = fs.readFileSync(f, 'utf8');
  for (const block of s.split(/\n(?=### group )/)) {
    const h = block.match(/^### group (\S+) \((\d+) tests?\): (.*)/m);
    if (!h) continue;
    const prompt = (block.split('--- response ---')[0].split(/--- prompt \(\d+ chars\) ---\n/)[1] ?? '').trim();
    const resp = (block.split('--- response ---\n')[1] ?? '').split('\nusage:')[0].trim();
    const hint = parseHint(textOf(resp));
    const key = h[1];
    const g = groups.get(key) ?? { cluster: key, title: h[3], hints: [], prompt };
    g.hints.push({ run, tests: +h[2], ...hint });
    groups.set(key, g);
  }
}
const out = [...groups.values()].sort((a, b) => b.hints.length - a.hints.length);
fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
console.log('signatures', out.length, 'hints', out.reduce((s, g) => s + g.hints.length, 0));
for (const g of out) console.log(`${g.cluster}\t${g.hints.length}x\t${g.hints.map((h) => h.run).join(',')}\t${g.hints[0].tests}t\t${g.title.slice(0, 110)}`);
