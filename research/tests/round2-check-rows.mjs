// tests round 2: the checker over every stored forward row. Can be run again at any time, in Actions, inside the database window:
//   SITE=... CRON_SECRET=... node --max-old-space-size=6000 --experimental-strip-types research/tests/round2-check-rows.mjs OUT_DIR
// graded_at, hit and outcome are dropped on the line that reads a row. Counts, write times and places only; no price, chance or result.
// It ends with an error when a row breaks the rule and research/tests/round2-known.json does not name it, or a time stands in an unnamed place.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { afterItsClose, readRow, SESSIONS } from "../../src/lib/tests2/rows.ts";

const OUT = process.argv[2];
const KNOWN = JSON.parse(readFileSync(new URL("./round2-known.json", import.meta.url), "utf8")).findings;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 420; };
mkdirSync(OUT, { recursive: true });

const kinds = new Map();
let after = null, rows = 0, pages = 0, fails = 0, limit = 2000;
for (;;) {
  while (!inWindow()) await sleep(5000);
  const res = await fetch(`${process.env.SITE}/api/jobs?backup=page&table=estimates&limit=${limit}${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ""}`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` }, signal: AbortSignal.timeout(110_000) }).catch(() => null);
  if (res && [401, 403, 418, 429, 451].includes(res.status)) throw new Error(`refused (${res.status}): stopped, not asked again`);
  const page = res?.status === 200 ? await res.json().catch(() => null) : null;
  if (!page) {
    if (++fails > 8) throw new Error(`the export answered ${res?.status ?? "nothing"} on page ${pages}`);
    limit = Math.max(100, Math.floor(limit / 2));
    await sleep(15_000);
    continue;
  }
  for (const line of page.lines) {
    const { graded_at: _g, hit: _h, outcome: _o, ...r } = JSON.parse(line);
    rows++;
    const k = kinds.get(r.kind) ?? { rows: 0, inputs: 0, noTimes: 0, found: {}, unnamed: {}, evening: 0, afterClose: {}, traced: [] };
    kinds.set(r.kind, k);
    const x = readRow(r);
    k.rows++;
    k.inputs += x.inputs;
    if (!x.inputs) k.noTimes++;
    if (x.evening) k.evening++;
    for (const p of x.unnamed) k.unnamed[p] = (k.unnamed[p] ?? 0) + 1;
    for (const p of afterItsClose(r)) k.afterClose[p] = (k.afterClose[p] ?? 0) + 1;
    const seen = new Set();
    for (const f of x.findings) {
      const key = `${f.what.replace(/\[\]/g, "")} | ${f.problem}`;
      const g = (k.found[key] ??= { rows: 0, slots: {}, most: 0, eg: [] });
      if (!seen.has(key)) { g.rows++; g.slots[String(r.slot).slice(0, 10)] = (g.slots[String(r.slot).slice(0, 10)] ?? 0) + 1; seen.add(key); }
      g.most = Math.max(g.most, Math.round((f.lateBySeconds ?? 0) / 36) / 100);
      if (g.eg.length < 5) g.eg.push({ subject: r.subject, slot: r.slot, made: f.stored.made, words: f.words });
    }
    k.traced.push([createHash("sha256").update(`tests2|${r.kind}|${r.subject}|${r.slot}`).digest("hex").slice(0, 16), x.inputs, x.findings.length]);
    if (k.traced.length > 400) k.traced = k.traced.sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, 20);
  }
  pages++;
  if (page.done) break;
  after = page.next;
  await sleep(300);
}
const out = {}, news = [];
for (const [kind, k] of [...kinds].sort()) {
  const t = k.traced.sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, 20);
  out[kind] = { rows: k.rows, inputsChecked: k.inputs, rowsWithNoTime: k.noTimes, traced: { rows: t.length, inputs: t.reduce((s, x) => s + x[1], 0), withFinding: t.filter((x) => x[2]).length }, session: SESSIONS[kind] ?? null, afterItsClose: k.afterClose, unnamed: k.unnamed, found: k.found };
  for (const p of Object.keys(k.unnamed)) news.push(`${kind}: a time in a place nobody has named: ${p} (${k.unnamed[p]} rows)`);
  for (const [w, g] of Object.entries(k.found)) if (!KNOWN.some((q) => q.kind === kind && w.startsWith(`${q.what} |`) && Object.keys(g.slots).every((d) => d <= q.lastSlot))) news.push(`${kind}: ${w}: ${g.rows} rows, by up to ${g.most} hours`);
}
writeFileSync(`${OUT}/check-rows.json`, JSON.stringify({ at: new Date().toISOString(), rows, kinds: out, news }, null, 1));
console.log(`${rows} rows, ${kinds.size} kinds, ${pages} pages, ${news.length} not known before`);
for (const n of news) console.log(`- ${n}`);
if (news.length) process.exitCode = 1;
