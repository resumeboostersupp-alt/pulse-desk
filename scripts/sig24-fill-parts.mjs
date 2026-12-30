// sig24 (register 2026-12-30-sig24-missing-sessions-reread): puts the sessions the study export lacks back into a fetched
// copy of it, from the project's own cached Yahoo charts, for the studies read again with and without them. GitHub
// Actions only (the parts are licensed rows: they stay in the runner and are deleted). Prints counts, never a price.
//   node --experimental-strip-types scripts/sig24-fill-parts.mjs <parts-dir> <new-dir> <cache-dir> [all]
// Without `all`: the 24 sessions of that entry and nothing else. With it (register 2026-12-30-sig24-repairs-reread): also
// the longer stretches many listings share, and another listing's closes replaced, as the site's own repair would.
// A close goes in only when the chart's closes on both sides of the hole agree with the export's within 0.2%.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { BAD_SESSIONS, planFills, planWrong, withFills } from "../src/lib/sig24/history-fills.ts";

const ONLY = new Set(BAD_SESSIONS);
const dayOf = (n) => new Date(n * 86_400_000).toISOString().slice(0, 10);
const noOf = (d) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** A cached chart's closes and volumes by New York day, adjusted for splits as the export is. */
export function chartOf(json) {
  const r = json?.chart?.result?.[0], q = r?.indicators?.quote?.[0];
  if (!r?.timestamp || !q?.close) return null;
  const off = Number(r.meta?.gmtoffset ?? 0), closes = new Map(), volumes = new Map();
  r.timestamp.forEach((t, i) => { if (q.close[i] > 0) { const d = new Date((t + off) * 1000).toISOString().slice(0, 10); closes.set(d, q.close[i]); volumes.set(d, q.volume?.[i] ?? null); } });
  return { closes, volumes };
}

/** One export row with its holes filled (`all`: another listing's closes replaced first); the row given is not changed. */
export function fillRow(x, chart, all = false) {
  const pack = { d: x.d.map(dayOf), c: x.c, vol: x.v ?? x.d.map(() => null), sf: x.d.map(() => 1) }; // already on today's shares
  const held = chart ? { universe_bars: chart } : {};
  const right = all ? withFills(pack, planWrong(pack, held).fixes) : { pack, added: [] };
  const plan = planFills(right.pack, held, ONLY);
  if (!all) plan.fills = plan.fills.filter((f) => ONLY.has(f.day));
  const f = withFills(right.pack, plan.fills);
  if (!f.added.length && !right.added.length) return { row: x, added: 0, replaced: 0, left: plan.left.length };
  const sf = new Map(x.d.map((d, i) => [d, x.sf?.[i] ?? 1]));
  const d = f.pack.d.map(noOf);
  return { row: { ...x, d, c: f.pack.c, v: x.v ? f.pack.vol : null, sf: x.sf ? d.map((n) => sf.get(n) ?? 1) : null }, added: f.added.length, replaced: right.added.length, left: plan.left.length };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [from, to, cache, arm] = process.argv.slice(2);
  mkdirSync(to, { recursive: true });
  const n = { listings: 0, filledListings: 0, filled: 0, replaced: 0, left: 0, spy: 0 };
  const chart = (s) => {
    for (const f of s === "SPY" ? ["xasset-yahoo-SPY.json", "cheap-stocks-yahoo-SPY.json"] : [`cheap-stocks-yahoo-${s.replace(/\./g, "-")}.json`]) if (existsSync(`${cache}/${f}`)) return chartOf(JSON.parse(readFileSync(`${cache}/${f}`, "utf8")));
    return null;
  };
  for (const f of readdirSync(from).sort()) {
    if (!/^c5-\d+\.json\.gz$/.test(f)) { copyFileSync(`${from}/${f}`, `${to}/${f}`); continue; }
    const b = JSON.parse(gunzipSync(readFileSync(`${from}/${f}`)).toString("utf8"));
    b.symbols = b.symbols.map((x) => {
      if (x.src !== "ms" || x.foreign) return x;
      n.listings++;
      const r = fillRow(x, chart(x.s), arm === "all");
      n.filled += r.added; n.replaced += r.replaced; n.left += r.left; if (r.added) n.filledListings++; if (x.s === "SPY") n.spy = r.added;
      return r.row;
    });
    writeFileSync(`${to}/${f}`, gzipSync(JSON.stringify(b)));
  }
  console.log(JSON.stringify(n));
  if (!n.filled) throw new Error("nothing was filled: the run stops");
}
