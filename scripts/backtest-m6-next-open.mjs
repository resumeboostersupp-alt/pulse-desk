// Scores research/register.json 2026-12-14-m6-next-open-rescore (models6 audit F5): the two Under $10 arms of
// 2026-12-02-cheap-stock-jump, re-measured from the NEXT session's open with costs by price band. Group, arms, the
// first-flag rule, comparisons and placebo are src/lib/cheap-screen.ts (imported, never copied); only the outcome's
// entry price changes. Meant for the models6 GitHub Actions job, never the builders' Mac:
//
//   M6_CACHE=<dir> node --max-old-space-size=6144 --experimental-strip-types scripts/backtest-m6-next-open.mjs <out.json>
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ARMS, CHEAP_RULE, flagHistory, halfCut, historyVerdict, mulberry32, runPlacebo, scoreArm, summarize } from "../src/lib/cheap-screen.ts";
import { benjaminiHochberg, normCdf } from "../src/lib/harness.ts";
import { cheapStocksResults } from "../src/lib/cheap-stocks-results.ts";

export const ID = "2026-12-14-m6-next-open-rescore";
export const CUTOFF = "2026-12-01";
export const SEED = 20261214;
export const GAP = 0.1;
/** Round-trip cost by entry price (the entry's table). */
export const costAt = (price) => (price < 5 ? 0.02 : price < 10 ? 0.01 : 0.003);

/** Yahoo's chart to bars with opens, the same bar filter as the original parser (a close and a volume). */
export function parseWithOpens(json, cutoff = CUTOFF) {
  const r = json?.chart?.result?.[0];
  const stamps = r?.timestamp ?? [];
  const q = r?.indicators?.quote?.[0] ?? {};
  const days = [], closes = [], volumes = [], opens = [];
  stamps.forEach((t, k) => {
    const c = q.close?.[k], v = q.volume?.[k], o = q.open?.[k];
    if (c == null || v == null || !Number.isFinite(c) || !(c > 0) || !Number.isFinite(v) || v < 0) return;
    const day = new Date(t * 1000).toISOString().slice(0, 10);
    if (day > cutoff) return;
    const open = typeof o === "number" && Number.isFinite(o) && o > 0 ? o : null;
    if (days.length && days[days.length - 1] === day) {
      closes[closes.length - 1] = c;
      volumes[volumes.length - 1] = v;
      opens[opens.length - 1] = open;
      return;
    }
    days.push(day);
    closes.push(c);
    volumes.push(v);
    opens.push(open);
  });
  return { days, closes, volumes, opens };
}

/** The entry's outcome from the next open, or null (no open, or fewer than 20 later sessions). */
export function nextOpenOutcome(bars, i, costMult = 1) {
  const H = CHEAP_RULE.horizon;
  if (i + H >= bars.closes.length) return null;
  const entry = bars.opens[i + 1];
  if (entry == null) return null;
  let jump = false, drop = false;
  for (let k = i + 1; k <= i + H; k++) {
    const c = bars.closes[k];
    if (!(c > 0)) return null;
    if (c >= entry * (1 + CHEAP_RULE.jump)) jump = true;
    if (c <= entry * (1 - CHEAP_RULE.drop)) drop = true;
  }
  return { jump, drop, ret: bars.closes[i + H] / entry - 1 - costMult * costAt(entry), gap: entry / bars.closes[i] - 1 };
}

const at = (p) => fileURLToPath(new URL(p, import.meta.url));

function main() {
  const CACHE = (process.env.M6_CACHE ?? at("../data/cache")).replace(/\/?$/, "/");
  const OUT = process.argv[2] ?? "m6-next-open-results.json";
  const entry = JSON.parse(readFileSync(at("../research/register.json"), "utf8")).entries.find((e) => e.id === ID);
  if (!entry) throw new Error("register entry missing; refusing to score");
  const registerHash = createHash("sha256").update(JSON.stringify(entry)).digest("hex");
  const files = readdirSync(CACHE).filter((f) => /^cheap-stocks-yahoo-.+\.json$/.test(f)).sort();
  const dataHash = createHash("sha256").update(files.map((f) => `${f}:${statSync(CACHE + f).size}`).join("\n")).digest("hex");
  const series = new Map();
  for (const f of files) {
    try {
      const b = parseWithOpens(JSON.parse(readFileSync(CACHE + f, "utf8")));
      if (b.closes.length >= 63) series.set(f.slice("cheap-stocks-yahoo-".length, -".json".length), b);
    } catch {
      /* unreadable: left out, counted below */
    }
  }
  const { groupByDay, flags } = flagHistory(series);
  const run = (costMult) => {
    const base = [];
    const pools = new Map();
    for (const [day, members] of groupByDay) {
      const pool = [];
      for (const m of members) {
        const o = nextOpenOutcome(series.get(m.symbol), m.i, costMult);
        if (!o) continue;
        const ob = { symbol: m.symbol, day, jump: o.jump, drop: o.drop, ret: o.ret };
        pool.push(ob);
        base.push(ob);
      }
      if (pool.length) pools.set(day, pool);
    }
    const cut = halfCut([...pools.keys()]);
    const early = (o) => o.day < cut;
    const rng = mulberry32(SEED);
    const arms = ARMS.map((arm) => {
      const obs = [];
      const counts = new Map();
      let gapped = 0;
      for (const f of flags[arm.id]) {
        const o = nextOpenOutcome(series.get(f.symbol), f.i, costMult);
        if (!o) continue;
        if (o.gap >= GAP) gapped++;
        obs.push({ symbol: f.symbol, day: f.day, jump: o.jump, drop: o.drop, ret: o.ret });
        counts.set(f.day, (counts.get(f.day) ?? 0) + 1);
      }
      const scored = scoreArm(obs, base, cut, rng);
      const placebo = costMult === 1 ? runPlacebo(scored.whole.excess, base, pools, counts, cut, rng) : null;
      return {
        id: arm.id,
        label: arm.label,
        verdict: placebo ? historyVerdict(scored, placebo) : "reported only (2x cost)",
        first: scored.first,
        second: scored.second,
        whole: scored.whole,
        passRule: scored.passes,
        placebo,
        gappedShare: obs.length ? gapped / obs.length : null,
        summary: { flagged: summarize(obs), first: summarize(obs.filter(early)), second: summarize(obs.filter((o) => !early(o))) },
      };
    });
    return { cut, sessions: pools.size, base: { whole: summarize(base), first: summarize(base.filter(early)), second: summarize(base.filter((o) => !early(o))) }, arms };
  };
  const one = run(1);
  const two = run(2);
  const pLater = one.arms.map((a) => (Number.isFinite(a.second?.z) ? 1 - normCdf(a.second.z) : 1));
  const bh = benjaminiHochberg(pLater, 0.1);
  let commit = null;
  try {
    commit = execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  } catch {
    commit = null;
  }
  const out = {
    registerId: ID,
    registerHash,
    data: { files: files.length, used: series.size, dataHash, cutoff: CUTOFF },
    commit,
    ranAt: new Date().toISOString(),
    costs: "under $5 2.0%, $5 to $10 1.0%, $10+ 0.3% round trip, by the entry (next open) price",
    oneX: one,
    twoX: two,
    laterHalfBh: one.arms.map((a, i) => ({ id: a.id, p: pLater[i], adjusted: bh.adjusted[i] })),
    sameCloseOriginal: cheapStocksResults.arms.map((a) => ({ id: a.id, verdict: a.verdict, first: a.first, second: a.second })),
  };
  writeFileSync(OUT, JSON.stringify(out, null, 1));
  for (const a of one.arms) console.log(`arm ${a.id}: ${a.verdict}; jump ${a.summary.flagged.jumpRate} vs base ${one.base.whole.jumpRate}; avg ret ${a.summary.flagged.avg} vs ${one.base.whole.avg}; gapped ${a.gappedShare}`);
  console.log(`wrote ${OUT}`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) main();
