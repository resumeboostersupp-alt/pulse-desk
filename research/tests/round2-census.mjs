// tests round 2 ("only what was known"), first read: every time-like value inside every stored forward row, against the row's own write.
// Run in Actions only (builder/tests2-run):  node --max-old-space-size=6000 research/tests/round2-census.mjs OUT_DIR
// Pages `estimates` through the site's read-only export, inside the database window. graded_at, hit and outcome are dropped on the
// line that reads a row, so how a contract or a stock ended is never held, printed or kept. No price or chance is printed either: only
// where a time stands in a row, how many, and how far from the write.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = process.argv[2];
const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 420; };

const ISO = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)?$/, DAY = /^\d{4}-\d\d-\d\d$/;
/** The key a path is filed under: list places and names of things (tickers, ids, dates) are folded. */
const fold = (k) => (/^[a-z][A-Za-z0-9_]*$/.test(k) && !/\d{4,}/.test(k) ? k : "{}");
/** A value read as a time: [ms, kind] or null. */
export function timeOf(v) {
  if (typeof v === "string") {
    if (ISO.test(v)) { const t = Date.parse(/(Z|[+-]\d\d(:?\d\d)?)$/.test(v) ? v : `${v}Z`); return Number.isFinite(t) ? [t, "time"] : null; }
    if (DAY.test(v)) return [Date.parse(`${v}T00:00:00Z`), "day"];
    return null;
  }
  if (typeof v === "number" && v > 1.5e12 && v < 2.2e12) return [v, "ms"];
  if (typeof v === "number" && Number.isInteger(v) && v > 1.5e9 && v < 2.2e9) return [v * 1000, "s"];
  return null;
}
export function walk(v, path, take) {
  const t = timeOf(v);
  if (t) return take(path, t[0], t[1]);
  if (Array.isArray(v)) { for (const x of v) walk(x, `${path}[]`, take); return; }
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
    const day = DAY.test(k) ? Date.parse(`${k}T00:00:00Z`) : null;
    if (day != null) take(`${path}.{day}`, day, "daykey");
    walk(x, `${path}.${fold(k)}`, take);
  }
}

if (OUT) {
  mkdirSync(OUT, { recursive: true });
  const kinds = new Map();
  let after = null, rows = 0, pages = 0, fails = 0, limit = 2000;
  for (;;) {
    while (!inWindow()) await sleep(5000);
    const url = `${base}?backup=page&table=estimates&limit=${limit}${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ""}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(110_000) }).catch(() => null);
    const page = res && res.status === 200 ? await res.json().catch(() => null) : null;
    if (!page) {
      if (++fails > 8) throw new Error(`the export answered ${res?.status ?? "nothing"} on page ${pages}`);
      limit = Math.max(100, Math.floor(limit / 2));
      await sleep(15_000);
      continue;
    }
    for (const line of page.lines) {
      const { graded_at: _g, hit: _h, outcome: _o, ...r } = JSON.parse(line);
      rows += 1;
      const made = Date.parse(r.made_at);
      let k = kinds.get(r.kind);
      if (!k) kinds.set(r.kind, (k = { n: 0, paths: new Map(), rows: [] }));
      k.n += 1;
      const own = {};
      walk(r.detail, "", (p, t, how) => {
        let q = k.paths.get(p);
        if (!q) k.paths.set(p, (q = { how: {}, rows: 0, last: -1, values: 0, after: 0, afterRows: 0, lastAfter: -1, min: Infinity, max: -Infinity, eg: null }));
        q.how[how] = (q.how[how] ?? 0) + 1;
        q.values += 1;
        if (q.last !== r.id) { q.rows += 1; q.last = r.id; }
        const h = (t - made) / 3600_000;
        if (h > 0) { q.after += 1; if (q.lastAfter !== r.id) { q.afterRows += 1; q.lastAfter = r.id; } }
        if (h < q.min) q.min = h;
        if (h > q.max) { q.max = h; q.eg = { slot: r.slot, made: r.made_at, at: new Date(t).toISOString() }; }
        const o = (own[p] ??= [t, t]);
        if (t < o[0]) o[0] = t;
        if (t > o[1]) o[1] = t;
      });
      k.rows.push({ h: createHash("sha256").update(`tests2|${r.kind}|${r.subject}|${r.slot}`).digest("hex").slice(0, 16), subject: r.subject, slot: r.slot, made, due: Date.parse(r.due_at), own });
    }
    pages += 1;
    if (page.done) break;
    after = page.next;
    await sleep(300);
  }
  console.log(`estimates: ${rows} rows, ${pages} pages, ${kinds.size} kinds, ${new Date().toISOString()}`);

  const iso = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : null);
  const HALF = ["2026-11-27", "2026-12-24"], CLOCKS = ["2026-11-01"];
  const out = {}, sample = {};
  for (const [kind, k] of [...kinds].sort()) {
    const days = [...new Set(k.rows.map((r) => iso(r.made).slice(0, 10)))].sort();
    const gaps = days.slice(1).map((d, i) => (Date.parse(d) - Date.parse(days[i])) / 86400_000);
    const mid = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
    const pauses = days.slice(1).filter((_, i) => gaps[i] >= 2 && gaps[i] > 3 * mid);
    // How long after the end of its slot's day (00:00 UTC of the day named) each row was written.
    const lag = k.rows.map((r) => { const m = /(\d{4}-\d\d-\d\d)/.exec(r.slot); return m ? (r.made - Date.parse(`${m[1]}T00:00:00Z`)) / 3600_000 : null; });
    const have = lag.filter((x) => x != null).sort((a, b) => a - b), q = (p) => (have.length ? Number(have[Math.min(have.length - 1, Math.floor(p * have.length))].toFixed(2)) : null);
    const lateDue = k.rows.filter((r) => r.made > r.due).length;
    out[kind] = { rows: k.n, first: days[0], last: days.at(-1), writeDays: days.length, slotEg: k.rows[0].slot, slotLagHours: have.length ? { min: q(0), p10: q(0.1), p50: q(0.5), p90: q(0.9), max: q(1) } : null, writtenAfterDue: lateDue, pausesEndedOn: pauses,
      paths: Object.fromEntries([...k.paths].sort().map(([p, x]) => [p, { how: Object.keys(x.how).join("+"), rows: x.rows, values: x.values, after: x.after, afterRows: x.afterRows, minH: Number(x.min.toFixed(2)), maxH: Number(x.max.toFixed(2)), eg: x.after ? x.eg : undefined }])) };
    const show = (r, why) => ({ why, subject: r.subject, slot: r.slot, made: iso(r.made), due: iso(r.due), times: Object.fromEntries(Object.entries(r.own).map(([p, [a, b]]) => [p, a === b ? iso(a) : [iso(a), iso(b)]])) });
    const by = [...k.rows].sort((a, b) => (a.h < b.h ? -1 : 1));
    const forced = [];
    const some = (rs, why, n = 6) => { for (const r of [...rs].sort((a, b) => (a.h < b.h ? -1 : 1)).slice(0, n)) forced.push(show(r, why)); return rs.length; };
    const counts = {
      halfDay: some(k.rows.filter((r) => HALF.some((d) => r.slot.includes(d))), "half day"),
      clocks: some(k.rows.filter((r) => CLOCKS.some((d) => r.slot.includes(d) || iso(r.made).startsWith(d))), "clocks changed"),
      afterPause: some(k.rows.filter((r) => pauses.includes(iso(r.made).slice(0, 10))), "after a pause"),
      latest: some([...k.rows].map((r, i) => [r, lag[i] ?? -1e9]).sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0]), "latest against its slot", 3),
    };
    sample[kind] = { counts, hashed: by.slice(0, 20).map((r) => show(r, "hash")), forced };
  }
  writeFileSync(`${OUT}/census.json`, JSON.stringify(out, null, 1));
  writeFileSync(`${OUT}/sample.json`, JSON.stringify(sample));
}
