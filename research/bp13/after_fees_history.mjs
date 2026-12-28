// Register 2026-12-28-bp13-own-chance-after-fees-history, scored once, run in Actions only:
//   node --experimental-strip-types research/bp13/after_fees_history.mjs
// Pages the estimates table through the site's read-only export route, inside the database window, and keeps only kind
// crowd, groups Weather and Props: subject, made, due, the price's middle, the outcome and our own chance. No
// challenger's field is kept. Prints sums only.
import { feeFields, feesCell } from "../../src/lib/bp13/own-fees.ts";

const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 400; };

const first = new Map();
let after = null, pages = 0, read = 0, fails = 0;
for (;;) {
  while (!inWindow()) await sleep(5000);
  const url = `${base}?backup=page&table=estimates&limit=2000${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ""}`;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(110_000) }).catch(() => null);
  if (!res || res.status !== 200) {
    if (++fails > 6) throw new Error(`the export answered ${res?.status ?? "nothing"} on page ${pages}`);
    await sleep(15_000);
    continue;
  }
  const page = await res.json();
  for (const line of page.lines) {
    read += 1;
    const r = JSON.parse(line);
    if (r.kind !== "crowd") continue;
    const d = typeof r.detail === "string" ? JSON.parse(r.detail) : r.detail ?? {};
    if (d.group !== "Weather" && d.group !== "Props") continue;
    const made = Date.parse(r.made_at);
    const was = first.get(r.subject);
    if (was && was.made <= made) continue;
    first.set(r.subject, { group: d.group, made, day: new Date(r.due_at).toISOString().slice(0, 10), quoted: r.quoted == null ? null : Number(r.quoted), hit: r.hit, ours: typeof d.ours === "number" ? d.ours : null });
  }
  pages += 1;
  if (page.done) break;
  after = page.next;
  await sleep(400);
}
const out = { registerId: "2026-12-28-bp13-own-chance-after-fees-history", rowsRead: read, pages, groups: {} };
const rd = (x) => (x == null ? null : Math.round(x * 1e4) / 1e4);
for (const group of ["Weather", "Props"]) {
  const rows = [...first.values()].filter((r) => r.group === group);
  const graded = rows.filter((r) => typeof r.hit === "boolean" && r.ours != null && r.quoted > 0 && r.quoted < 1);
  const g = { firstRows: rows.length, graded: graded.length };
  for (const half of [0.01, 0.02]) {
    const flags = [];
    for (const r of graded) {
      const f = feeFields(r.ours, r.quoted - half, r.quoted + half, new Date(r.made).toISOString(), r.made);
      if (f.feesSide) flags.push({ day: r.day, side: f.feesSide, cost: f.feesCost, yes: r.hit });
    }
    const c = feesCell(flags);
    g[`halfSpread${half}`] = { ...Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Array.isArray(v) ? v.map(rd) : rd(v)])), share: rd(flags.length / Math.max(1, graded.length)), yesSide: feesCell(flags.filter((f) => f.side === "yes")).mean, noSide: feesCell(flags.filter((f) => f.side === "no")).mean };
  }
  // The money spread and the pace the power read needs: per-share spread and rows a due day.
  const days = new Map();
  for (const r of rows) days.set(r.day, (days.get(r.day) ?? 0) + 1);
  g.rowsPerDueDay = [...days.entries()].sort().slice(-21);
  g.meanAbsGap = rd(graded.reduce((a, r) => a + Math.abs(r.ours - r.quoted), 0) / Math.max(1, graded.length));
  out.groups[group] = g;
}
console.log(JSON.stringify(out, null, 1));
