// Scores heavy-volume days: after a stock jumps or drops on several times its
// usual volume, did the move carry on, hold, or give back?
//
//   npm run backtest:volume
//
// Ten years of daily bars for the 400 largest stocks in the universe. A kind
// of day is counted once per stock and then skipped for five sessions. Each
// is set against the same stocks' ordinary move over the same number of
// sessions, in each half of the years. Writes src/lib/volume-results.ts.
// The download is kept in data/cache for a day and a half.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => new URL(p, import.meta.url).href;
const { universe } = await import(at("../src/lib/universe-data.ts"));
const { SPIKE_KINDS, SPIKE_HORIZONS, spikeAt, spikeVerdict } = await import(at("../src/lib/volume.ts"));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const symbols = [...universe.markets].sort((a, b) => b.cap - a.cap).slice(0, 400).map((m) => m.s);
const cacheDir = fileURLToPath(new URL("../data/cache/", import.meta.url));
const cacheFile = `${cacheDir}daily-volume.json`;
let data = {};
if (existsSync(cacheFile) && Date.now() - statSync(cacheFile).mtimeMs < 36 * 3600 * 1000) {
  data = JSON.parse(readFileSync(cacheFile, "utf8"));
  console.log(`Using the daily history saved ${Math.round((Date.now() - statSync(cacheFile).mtimeMs) / 3600000)} hours ago.`);
} else {
  let refused = false;
  const one = async (symbol) => {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=10y`, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; PulseDesk/1.0)" }, signal: AbortSignal.timeout(25000) });
    if (res.status === 429 || res.status === 403) {
      refused = true;
      return;
    }
    if (!res.ok) return;
    const r = (await res.json()).chart?.result?.[0];
    const q = r?.indicators?.quote?.[0];
    const rows = [];
    (r?.timestamp ?? []).forEach((stamp, k) => {
      const c = q?.close?.[k];
      const h = q?.high?.[k];
      const l = q?.low?.[k];
      const v = q?.volume?.[k];
      if ([c, h, l, v].every((x) => x != null && Number.isFinite(x)) && c > 0) rows.push([stamp, c, h, l, v]);
    });
    // The newest row can be an unfinished session.
    if (rows.length > 600) data[symbol] = rows.slice(0, -1);
  };
  for (let i = 0; i < symbols.length && !refused; i += 5) {
    await Promise.all(symbols.slice(i, i + 5).map((symbol) => one(symbol).catch(() => {})));
    if ((i / 5) % 10 === 0) process.stdout.write(".");
    await sleep(250);
  }
  if (refused) throw new Error("Yahoo refused the request. Stop and try again later.");
  if (!existsSync(cacheDir)) mkdirSync(cacheDir, { recursive: true });
  writeFileSync(cacheFile, JSON.stringify(data));
  console.log("");
}

// The halves are split by date, the same day for every stock.
const stamps = Object.values(data).flatMap((rows) => [rows[0][0], rows.at(-1)[0]]);
const firstDay = Math.min(...stamps);
const lastDay = Math.max(...stamps);
const middle = (firstDay + lastDay) / 2;

const blank = () => ({ n: 0, sum: 0, sumSq: 0, kept: 0 });
// A control for the held-or-faded question. A heavy-volume day is usually a
// bigger move too, and half of a bigger move is easier to keep. So the same
// comparison is also made among moves of one size only: two to four times usual.
const sameSize = (d) => Math.abs(d.z) >= 2 && Math.abs(d.z) < 4;
const CONTROL = [
  { id: "up@", side: 1, is: (d) => sameSize(d) && d.z > 0 && d.volumeRatio >= 3 },
  { id: "up-quiet@", side: 1, is: (d) => sameSize(d) && d.z > 0 && d.volumeRatio < 1.5 },
  { id: "down@", side: -1, is: (d) => sameSize(d) && d.z < 0 && d.volumeRatio >= 3 },
  { id: "down-quiet@", side: -1, is: (d) => sameSize(d) && d.z < 0 && d.volumeRatio < 1.5 },
];
const ALL_KINDS = [...SPIKE_KINDS, ...CONTROL];
const tally = Object.fromEntries(ALL_KINDS.map((k) => [k.id, SPIKE_HORIZONS.map(() => [blank(), blank()])]));
const base = SPIKE_HORIZONS.map(() => [{ n: 0, sum: 0 }, { n: 0, sum: 0 }]);
const maxH = Math.max(...SPIKE_HORIZONS);
let names = 0;
for (const rows of Object.values(data)) {
  const bars = rows.map(([, c, h, l, v]) => ({ c, h, l, v }));
  names += 1;
  const wait = Object.fromEntries(ALL_KINDS.map((k) => [k.id, 0]));
  for (let i = 21; i + maxH < bars.length; i++) {
    const half = rows[i][0] < middle ? 0 : 1;
    SPIKE_HORIZONS.forEach((h, hi) => {
      if (i % h === 0) {
        base[hi][half].n += 1;
        base[hi][half].sum += bars[i + h].c / bars[i].c - 1;
      }
    });
    const day = spikeAt(bars, i);
    if (!day) continue;
    for (const kind of ALL_KINDS) {
      if (!kind.is(day) || i < wait[kind.id]) continue;
      wait[kind.id] = i + 5;
      SPIKE_HORIZONS.forEach((h, hi) => {
        const move = bars[i + h].c / bars[i].c - 1;
        const t = tally[kind.id][hi][half];
        t.n += 1;
        t.sum += move;
        t.sumSq += move * move;
        // Kept: at least half of the day's own move is still there.
        const halfway = bars[i - 1].c + (bars[i].c - bars[i - 1].c) / 2;
        if (kind.side > 0 ? bars[i + h].c >= halfway : kind.side < 0 ? bars[i + h].c <= halfway : false) t.kept += 1;
      });
    }
  }
}

const rows = SPIKE_KINDS.map((kind) => ({
  id: kind.id,
  horizons: SPIKE_HORIZONS.map((sessions, hi) => {
    const stat = (half) => {
      const t = tally[kind.id][hi][half];
      const ordinary = base[hi][half].n ? base[hi][half].sum / base[hi][half].n : 0;
      if (!t.n) return { n: 0, mean: 0, t: 0, kept: 0 };
      const mean = t.sum / t.n;
      const variance = Math.max(0, t.sumSq / t.n - mean * mean);
      const se = Math.sqrt(variance / t.n);
      // The move after the day, less what the same stocks ordinarily did over as many sessions.
      return { n: t.n, mean: mean - ordinary, t: se > 0 ? (mean - ordinary) / se : 0, kept: t.kept / t.n };
    };
    const first = stat(0);
    const second = stat(1);
    return { sessions, first, second, verdict: spikeVerdict(kind.side, first, second) };
  }),
}));

// The plainest form of the visitor's question: of the days that moved this
// much, how many still held at least half the move later, on heavy volume
// against ordinary volume? Counted in each half, with the gap in standard errors.
const heldOf = (pairs) => pairs.map(([heavyId, quietId]) => ({
  heavy: heavyId.replace("@", ""),
  quiet: quietId.replace("@", ""),
  horizons: SPIKE_HORIZONS.map((sessions, hi) => {
    const part = (half) => {
      const a = tally[heavyId][hi][half];
      const b = tally[quietId][hi][half];
      const pa = a.n ? a.kept / a.n : 0;
      const pb = b.n ? b.kept / b.n : 0;
      const se = Math.sqrt((pa * (1 - pa)) / Math.max(1, a.n) + (pb * (1 - pb)) / Math.max(1, b.n));
      return { heavy: pa, quiet: pb, heavyN: a.n, quietN: b.n, t: se > 0 ? (pa - pb) / se : 0 };
    };
    const first = part(0);
    const second = part(1);
    return { sessions, first, second, holds: first.t >= 2 && second.t >= 2 };
  }),
}));
const held = heldOf([["up", "up-quiet"], ["down", "down-quiet"]]);
const heldSameSize = heldOf([["up@", "up-quiet@"], ["down@", "down-quiet@"]]);

const day = (stamp) => new Date(stamp * 1000).toISOString().slice(0, 10);
const out = { generatedAt: new Date().toISOString(), names, from: day(firstDay), to: day(lastDay), split: day(middle), rows, held, heldSameSize };
const header = `// Generated by \`npm run backtest:volume\` (scripts/backtest-volume.mjs). Do not edit by hand.
import type { SpikeRow } from "./volume.ts";

export type HeldPart = { heavy: number; quiet: number; heavyN: number; quietN: number; t: number };
export type HeldRow = { heavy: string; quiet: string; horizons: Array<{ sessions: number; first: HeldPart; second: HeldPart; holds: boolean }> };

export const volumeResults: { generatedAt: string; names: number; from: string; to: string; split: string; rows: SpikeRow[]; held: HeldRow[]; heldSameSize: HeldRow[] } = `;
const target = fileURLToPath(new URL("../src/lib/volume-results.ts", import.meta.url));
writeFileSync(target, `${header}${JSON.stringify(out)};\n`);

const pc = (x) => `${x >= 0 ? "+" : "-"}${Math.abs(100 * x).toFixed(2)}%`.padStart(7);
console.log(`${names} stocks, ${out.from} to ${out.to}, halves split at ${out.split}. Move after the day, less the ordinary move.\n`);
for (const kind of SPIKE_KINDS) {
  const row = rows.find((r) => r.id === kind.id);
  console.log(kind.label);
  for (const h of row.horizons) console.log(`   ${String(h.sessions).padStart(2)} sessions: 1st ${pc(h.first.mean)} (t ${h.first.t.toFixed(1)}, n ${h.first.n}, kept ${(100 * h.first.kept).toFixed(0)}%)   2nd ${pc(h.second.mean)} (t ${h.second.t.toFixed(1)}, n ${h.second.n}, kept ${(100 * h.second.kept).toFixed(0)}%)   ${h.verdict}`);
}
console.log("\nStill held half the move, heavy volume against ordinary:");
for (const h of held) for (const z of h.horizons) console.log(`  ${h.heavy.padEnd(5)} ${String(z.sessions).padStart(2)} sessions: 1st ${(100 * z.first.heavy).toFixed(0)}% vs ${(100 * z.first.quiet).toFixed(0)}% (t ${z.first.t.toFixed(1)})   2nd ${(100 * z.second.heavy).toFixed(0)}% vs ${(100 * z.second.quiet).toFixed(0)}% (t ${z.second.t.toFixed(1)})   ${z.holds ? "holds" : "does not hold"}`);
console.log("\nThe same, among moves of two to four times usual only:");
for (const h of heldSameSize) for (const z of h.horizons) console.log(`  ${h.heavy.padEnd(5)} ${String(z.sessions).padStart(2)} sessions: 1st ${(100 * z.first.heavy).toFixed(0)}% vs ${(100 * z.first.quiet).toFixed(0)}% (t ${z.first.t.toFixed(1)}, n ${z.first.heavyN})   2nd ${(100 * z.second.heavy).toFixed(0)}% vs ${(100 * z.second.quiet).toFixed(0)}% (t ${z.second.t.toFixed(1)}, n ${z.second.heavyN})   ${z.holds ? "holds" : "does not hold"}`);
console.log(`\nWrote ${target}`);
