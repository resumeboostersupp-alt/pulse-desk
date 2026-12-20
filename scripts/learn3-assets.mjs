// learn3 item 4: the 12-month trend rule per asset class (register 2026-12-20-learn3-asset-trend, written before this
// script). Reads only the local research cache (data/cache, Yahoo daily charts the builders saved earlier); asks no host.
// Writes src/lib/learn/learn3-assets-results.ts (aggregates only) with every file's SHA-256.
//
//   node --experimental-strip-types scripts/learn3-assets.mjs [out-file]
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as A from "../src/lib/learn/learn3-assets.ts";
import { holm, pUpperNormal } from "../src/lib/learn/wl-challengers.ts";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CACHE = (process.env.PULSE_CACHE ?? here("../data/cache")).replace(/\/?$/, "/");
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

const FILE = {
  "EURUSD=X": "entry-oc-yahoo-EURUSD=X.json", "GBPUSD=X": "entry-oc-yahoo-GBPUSD=X.json", "AUDUSD=X": "entry-oc-yahoo-AUDUSD=X.json",
  "NZDUSD=X": "entry-oc-yahoo-NZDUSD=X.json", "JPY=X": "entry-oc-yahoo-JPY=X.json", "USDCAD=X": "entry-oc-yahoo-USDCAD=X.json",
  "USDCHF=X": "entry-oc-yahoo-USDCHF=X.json", DBC: "xasset-yahoo-DBC.json", USO: "xasset-yahoo-USO.json", GLD: "xasset-yahoo-GLD.json",
  "BTC-USD": "entry-oc-yahoo-BTC-USD.json", "ETH-USD": "entry-oc-yahoo-ETH-USD.json",
};
const ADJUSTED = new Set(["DBC", "USO", "GLD"]);

function entryHash(id) {
  const e = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries.find((x) => x.id === id);
  if (!e) throw new Error(`register entry ${id} is missing: register before running`);
  return createHash("sha256").update(JSON.stringify(e)).digest("hex");
}

function load(id) {
  const path = CACHE + FILE[id];
  if (!existsSync(path)) throw new Error(`${FILE[id]} is not in the cache: no result`);
  const buf = readFileSync(path);
  const res = JSON.parse(buf.toString("utf8"))?.chart?.result?.[0];
  const off = Number(res?.meta?.gmtoffset ?? 0);
  const ts = res?.timestamp ?? [];
  const px = ADJUSTED.has(id) ? res?.indicators?.adjclose?.[0]?.adjclose : res?.indicators?.quote?.[0]?.close;
  const d = [], c = [];
  ts.forEach((t, i) => {
    const x = Number(px?.[i]);
    if (!(x > 0)) return;
    const day = new Date((Number(t) + off) * 1000).toISOString().slice(0, 10);
    if (d.length && d[d.length - 1] === day) { c[c.length - 1] = x; return; }
    d.push(day); c.push(x);
  });
  if (d.length < A.TREND.minCloses) throw new Error(`${FILE[id]}: ${d.length} closes, fewer than ${A.TREND.minCloses}: no result`);
  return { s: { id, d, c }, file: FILE[id], sha256: createHash("sha256").update(buf).digest("hex"), from: d[0], to: d.at(-1), closes: d.length, basis: ADJUSTED.has(id) ? "adjusted close" : "close" };
}

const out = process.argv[2] ?? here("../src/lib/learn/learn3-assets-results.ts");
const classes = [];
for (const cl of A.CLASSES) {
  const loaded = cl.markets.map(load);
  const ms = loaded.map((x) => A.marketMonths(x.s));
  const rows = A.classMonths(ms, cl.rt);
  const inHeld = (m) => m >= cl.heldFrom && m <= cl.heldTo;
  const held = rows.filter((r) => inHeld(r.month));
  const early = rows.filter((r) => r.month < cl.heldFrom);
  const st = A.stat(held.map((r) => r.net));
  const half = Math.floor(held.length / 2);
  const h1 = A.stat(held.slice(0, half).map((r) => r.net)), h2 = A.stat(held.slice(half).map((r) => r.net));
  const pl = A.placebo(ms, cl.rt, inHeld);
  const mean = (f) => (held.length ? held.reduce((a, r) => a + f(r), 0) / held.length : null);
  let changes = 0;
  for (const m of ms) for (let j = 1; j < m.sig.length; j++) if (inHeld(m.months[j]) && m.sig[j] !== m.sig[j - 1]) changes++;
  const worst = held.reduce((w, r) => (w == null || r.net < w.net ? r : w), null);
  const by = Object.fromEntries(cl.markets.map((id) => [id, r6(held.length ? held.reduce((a, r) => a + (r.by[id] ?? 0), 0) / held.length : null)]));
  const hold = A.stat(held.map((r) => r.hold));
  classes.push({
    id: cl.id, name: cl.name, markets: cl.markets, roundTrip: cl.rt, heldFrom: held[0]?.month ?? null, heldTo: held.at(-1)?.month ?? null,
    files: loaded.map(({ s, ...f }) => f),
    months: st.months, meanNet: r6(st.mean), t: r4(st.t), annualNet: r4(st.annual), meanGross: r6(mean((r) => r.gross)), meanCost: r6(mean((r) => r.cost)),
    longShare: r4(mean((r) => r.longShare)), changesYear: r4(held.length ? changes / ms.length / (held.length / 12) : null),
    worst: worst ? { month: worst.month, net: r6(worst.net) } : null,
    halves: [{ from: held[0]?.month, to: held[half - 1]?.month, ...round(h1) }, { from: held[half]?.month, to: held.at(-1)?.month, ...round(h2) }],
    placebo: { ...pl, share: r4(pl.share), void: pl.share > A.TREND.placeboVoid },
    buyAndHold: round(hold),
    byMarket: by,
    earlier: { from: early[0]?.month ?? null, to: early.at(-1)?.month ?? null, ...round(A.stat(early.map((r) => r.net))) },
    recent: held.slice(-24).map((r) => ({ month: r.month, net: r6(r.net), longShare: r4(r.longShare) })),
  });
}
function round(s) { return { months: s.months, mean: r6(s.mean), t: r4(s.t), annual: r4(s.annual) }; }

const ps = classes.map((c) => (c.t == null ? 1 : pUpperNormal(c.t)));
const keep = holm(ps);
classes.forEach((c, i) => {
  c.p = r6(ps[i]); c.holm = keep[i];
  const rules = c.meanNet != null && c.meanNet > 0 && (c.t ?? -Infinity) >= 2 && c.halves.every((h) => (h.mean ?? 0) > 0);
  c.verdict = c.placebo.void ? "void" : rules && keep[i] ? "passed" : "did not pass";
  console.log(`${c.id}: ${c.months} months ${c.heldFrom}..${c.heldTo}, net ${(c.annualNet * 100).toFixed(2)}%/yr, t ${c.t}, halves t ${c.halves.map((h) => h.t).join("/")}, placebo ${c.placebo.share}, holm ${c.holm} -> ${c.verdict}`);
});
const res = { registerId: A.ASSET_TREND_ID, entrySha256: entryHash(A.ASSET_TREND_ID), generatedAt: new Date().toISOString(), classes, passed: classes.filter((c) => c.verdict === "passed").map((c) => c.id) };
writeFileSync(out, `// Generated by scripts/learn3-assets.mjs (register ${A.ASSET_TREND_ID}) from the local research cache; every file's SHA-256 is inside.\n/* eslint-disable */\nexport const learn3Assets: Record<string, any> | null = ${JSON.stringify(res)};\n`);
console.log(`wrote ${out}; passed: ${res.passed.length ? res.passed.join(", ") : "none"}`);
