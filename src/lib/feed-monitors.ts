// Data-quality monitors per feed (feeds round 3, 2026-12-08). Pure: feed-warm.server.ts gathers the inputs from the
// store after each warm pass (no outside request) and keeps the report in kv "feed-monitors"; /api/health?detail=1 and
// the Sources page show it. Every finding is AMBER at worst: a monitor says "look at this", it never hides a figure.
//
//   shape      the kept answer's top-level shape (type and field names) against the one seen before: a changed shape
//              is how a source's format change shows up before a parser quietly reads nothing.
//   range      a figure outside what it can physically be (a 10-year yield of 40%, a Kp index of 12).
//   duplicate  the same day twice in a kept daily series.
//   gap        calendar days missing inside a kept daily series that should have one row a day.
//   jump       a day-on-day change larger than the series has any business making (open interest halving overnight).
//   agreement  two sources for the same figure: the Treasury's 10-year par yield against FRED's DGS10 (FRED republishes
//              the Treasury's own series, so on the same date they must match to the hundredth); Coinbase's BTC price
//              against Kraken's BTC perpetual mark (a perpetual trades within a fraction of a percent of spot, so more
//              than 1% apart is a stale or broken read); and BTC open interest in coins on Deribit and Bitfinex over the
//              same week (venues differ, so only a sharp move on one with none on the other is flagged).
//   content    the newest date inside a kept answer against the source's own cycle (pipeline8/content-age.ts): a source that
//              answers on time with an old figure passes every check of when it was read.
// The daily cross-checks of data-quality.ts (coins Coinbase vs Yahoo, stocks Alpaca vs Yahoo, currencies ECB vs Yahoo)
// and the shown-price audit (Yahoo vs Coinbase, Pyth, ECB, Treasury) stay as they are; this adds the feed-level ones.

import { contentFindings, type ContentRow } from "./pipeline8/content-age.ts";

export type MonitorKind = "shape" | "range" | "duplicate" | "gap" | "jump" | "agreement" | "content";
export type MonitorFinding = { id: string; feed: string; kind: MonitorKind; level: "green" | "amber"; text: string };
export type MonitorReport = { at: string; findings: MonitorFinding[]; shapes: Record<string, string>; checked: number };
export const MONITOR_KEY = "feed-monitors";

/** A shape fingerprint row: the kv key, the top-level JSON type of its data and its field names (first element's for a list). */
export type ShapeRow = { key: string; type: string | null; fields: string | null };

/** The SQL behind the shape rows: types and field names only, never the feeds' data. */
export const SHAPE_ROWS_SQL = `select key, jsonb_typeof(value->'data') as type,
  case jsonb_typeof(value->'data')
    when 'object' then (select string_agg(k, ',' order by k) from jsonb_object_keys(value->'data') k)
    when 'array' then (case when jsonb_typeof(value->'data'->0) = 'object' then (select string_agg(k, ',' order by k) from jsonb_object_keys(value->'data'->0) k) else jsonb_typeof(value->'data'->0) end)
  end as fields
  from kv where key like 'feed:%' and key not like '%:pause:%' and value ? 'data'`;

export type MonitorInputs = {
  now: number;
  shapes: readonly ShapeRow[];
  previousShapes: Readonly<Record<string, string>>;
  /** feed:macro-tsy-curve data (CurveSpreads). */
  treasury: { date?: string; y10?: number | null; y2?: number | null; s2s10?: number | null; history?: ReadonlyArray<{ date: string; s2s10?: number | null; y10?: number | null }> } | null;
  /** FRED's DGS10 reading from kv "macro-readings". */
  fredDgs10: { date: string; value: number } | null;
  /** e2e5: FRED's T10Y2Y reading (kv "macro-readings"), for the Treasury's 2s10s on FRED's own date. */
  fredT10y2y?: { date: string; value: number } | null;
  /**
   * The newest BTC spot price stored (price_points) and Kraken's BTC perpetual mark (feed:kraken-futures). e2e1: the
   * collector stores BTC under its Yahoo symbol "BTC-USD" (only TON goes through Coinbase's candles), so the read asked for
   * "BTC-USD@coinbase" and never found a row, and this check never ran. `from` names the source in the words.
   */
  coinbaseBtc: { at: number; price: number; from?: string } | null;
  krakenBtc: { at: number; mark: number } | null;
  /** feed:deribit-oi-days rows (BTC) and feed:bitfinex-oi-days BTC rows. */
  deribitOi: ReadonlyArray<{ day: string; totalCoins: number | null; coin?: string }>;
  bitfinexOi: ReadonlyArray<{ day: string; coins: number }>;
  /** hazards:swpc-kp data: the latest Kp. */
  kp: number | null;
  /** The newest date inside each feed with a rule (pipeline8/content-age.ts). */
  content?: readonly ContentRow[];
};

const fp = (r: ShapeRow) => `${r.type ?? "none"}:${r.fields ?? ""}`;
const amber = (id: string, feed: string, kind: MonitorKind, text: string): MonitorFinding => ({ id, feed, kind, level: "amber", text });
const green = (id: string, feed: string, kind: MonitorKind, text: string): MonitorFinding => ({ id, feed, kind, level: "green", text });

/**
 * e2e5: the Treasury's figures for FRED's date, from the copy's past year: its 10-year against DGS10 when the point
 * carries it (copies read after e2e5), else its 2s10s against FRED's T10Y2Y (FRED's own difference of the same two
 * Treasury series, rounded to the hundredth, so 0.025 points of slack). Null when the copy holds no such day.
 */
export function agreeOnFredDate(t: NonNullable<MonitorInputs["treasury"]>, dgs10: { date: string; value: number }, t10y2y: { date: string; value: number } | null): MonitorFinding | null {
  const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const day = (t.history ?? []).find((h) => h.date === dgs10.date);
  if (day && fin(day.y10)) {
    const d = Math.abs(day.y10 - dgs10.value);
    return d > 0.015
      ? amber("agree:dgs10", "feed:macro-tsy-curve", "agreement", `10-year yield on ${dgs10.date}: Treasury ${day.y10}% vs FRED DGS10 ${dgs10.value}% (${d.toFixed(2)} points apart; FRED republishes the Treasury's series, so they should match).`)
      : green("agree:dgs10", "feed:macro-tsy-curve", "agreement", `10-year yield on ${dgs10.date} (FRED's newest date): Treasury and FRED agree (${day.y10}%).`);
  }
  const sday = t10y2y ? (t.history ?? []).find((h) => h.date === t10y2y.date) : undefined;
  if (t10y2y && sday && fin(sday.s2s10)) {
    const d = Math.abs(sday.s2s10 - t10y2y.value);
    return d > 0.025
      ? amber("agree:dgs10", "feed:macro-tsy-curve", "agreement", `10-year less 2-year on ${t10y2y.date}: Treasury ${sday.s2s10} vs FRED T10Y2Y ${t10y2y.value} points (${d.toFixed(2)} apart; FRED takes the difference of the Treasury's own series, so they should match).`)
      : green("agree:dgs10", "feed:macro-tsy-curve", "agreement", `10-year less 2-year on ${t10y2y.date} (FRED's newest date): Treasury and FRED agree (${sday.s2s10} points).`);
  }
  return null;
}
const DAY = 86_400_000;
const dayNum = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY);
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
/** Two decimals, for an agreement that would read "within 0.0%" (live 12-24 22:38Z). */
const pct2 = (x: number) => `${(x * 100).toFixed(2)}%`;

/** Duplicate and missing days in a daily series (sorted or not). */
export function seriesGaps(days: readonly string[]): { duplicates: string[]; missing: number } {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const d of days) {
    if (seen.has(d)) duplicates.push(d);
    seen.add(d);
  }
  const nums = [...seen].map(dayNum).filter(Number.isFinite).sort((a, b) => a - b);
  const missing = nums.length > 1 ? nums[nums.length - 1] - nums[0] + 1 - nums.length : 0;
  return { duplicates, missing };
}

/** The largest day-on-day relative change in a daily series, with its day. */
export function biggestJump(rows: ReadonlyArray<{ day: string; v: number }>): { day: string; change: number } | null {
  const s = [...rows].filter((r) => Number.isFinite(r.v) && r.v > 0).sort((a, b) => (a.day < b.day ? -1 : 1));
  let best: { day: string; change: number } | null = null;
  for (let i = 1; i < s.length; i++) {
    if (dayNum(s[i].day) - dayNum(s[i - 1].day) !== 1) continue;
    const c = s[i].v / s[i - 1].v - 1;
    if (!best || Math.abs(c) > Math.abs(best.change)) best = { day: s[i].day, change: c };
  }
  return best;
}

/** The relative change over the last `days` days of a daily series (newest against the row `days` before it). */
function changeOver(rows: ReadonlyArray<{ day: string; v: number }>, days: number): { from: string; to: string; change: number } | null {
  const s = [...rows].filter((r) => Number.isFinite(r.v) && r.v > 0).sort((a, b) => (a.day < b.day ? -1 : 1));
  const last = s[s.length - 1];
  if (!last) return null;
  const base = s.find((r) => r.day === new Date((dayNum(last.day) - days) * DAY).toISOString().slice(0, 10));
  return base ? { from: base.day, to: last.day, change: last.v / base.v - 1 } : null;
}

export function runMonitors(x: MonitorInputs): MonitorReport {
  const out: MonitorFinding[] = [];
  // shape
  const shapes: Record<string, string> = {};
  for (const r of x.shapes) {
    shapes[r.key] = fp(r);
    const before = x.previousShapes[r.key];
    if (before && before !== shapes[r.key]) out.push(amber(`shape:${r.key}`, r.key, "shape", `${r.key}: the answer's shape changed (was ${before}, now ${shapes[r.key]}); check that its reader still reads every field.`));
  }
  // range: Treasury curve and the Kp index
  const t = x.treasury;
  if (t && t.y10 != null) {
    const bad = [t.y10, t.y2].some((y) => y != null && !(y > -2 && y < 25)) || (t.s2s10 != null && Math.abs(t.s2s10) > 6);
    out.push(bad ? amber("range:tsy", "feed:macro-tsy-curve", "range", `feed:macro-tsy-curve: a yield or spread out of any plausible range (10-year ${t.y10}%, 2-year ${t.y2 ?? "–"}%, 2s10s ${t.s2s10 ?? "–"}).`) : green("range:tsy", "feed:macro-tsy-curve", "range", `feed:macro-tsy-curve: yields in range (10-year ${t.y10}% on ${t.date ?? "–"}).`));
  }
  if (x.kp != null) out.push(x.kp >= 0 && x.kp <= 9 ? green("range:kp", "hazards:swpc-kp", "range", `hazards:swpc-kp: Kp ${x.kp} (0-9).`) : amber("range:kp", "hazards:swpc-kp", "range", `hazards:swpc-kp: Kp ${x.kp} is outside the index's 0-9 scale.`));
  // agreement: Treasury 10-year vs FRED DGS10, same date only
  if (t?.y10 != null && t.date && x.fredDgs10) {
    if (t.date === x.fredDgs10.date) {
      const d = Math.abs(t.y10 - x.fredDgs10.value);
      out.push(d > 0.015 ? amber("agree:dgs10", "feed:macro-tsy-curve", "agreement", `10-year yield on ${t.date}: Treasury ${t.y10}% vs FRED DGS10 ${x.fredDgs10.value}% (${d.toFixed(2)} points apart; FRED republishes the Treasury's series, so they should match).`) : green("agree:dgs10", "feed:macro-tsy-curve", "agreement", `10-year yield on ${t.date}: Treasury and FRED agree (${t.y10}%).`));
    } else {
      // e2e5: FRED's newest date is a day or two behind the Treasury's, so "same date only" almost never compared
      // (live 12-25: Treasury 12-24, FRED 12-22). The Treasury copy's own day for FRED's date is compared instead.
      const back = agreeOnFredDate(t, x.fredDgs10, x.fredT10y2y ?? null);
      out.push(back ?? green("agree:dgs10", "feed:macro-tsy-curve", "agreement", `10-year yield: Treasury's newest date ${t.date}, FRED's ${x.fredDgs10.date}; compared when they meet (FRED publishes a day later).`));
    }
  }
  // agreement: Coinbase BTC vs Kraken perpetual mark, read within an hour of each other
  if (x.coinbaseBtc && x.krakenBtc) {
    const apart = Math.abs(x.coinbaseBtc.at - x.krakenBtc.at);
    if (apart <= 3_600_000) {
      const g = Math.abs(x.coinbaseBtc.price / x.krakenBtc.mark - 1);
      out.push(g > 0.01 ? amber("agree:btc", "feed:kraken-futures", "agreement", `BTC: ${x.coinbaseBtc.from ?? "Coinbase"} $${x.coinbaseBtc.price.toFixed(0)} vs Kraken perpetual mark $${x.krakenBtc.mark.toFixed(0)}, ${pct(g)} apart (read ${Math.round(apart / 60_000)} min apart); one of the two reads is stale or wrong.`) : green("agree:btc", "feed:kraken-futures", "agreement", `BTC: ${x.coinbaseBtc.from ?? "Coinbase"} and Kraken's perpetual mark within ${pct2(g)} (read ${Math.round(apart / 60_000)} min apart).`));
    } else {
      // e2e2: say the check could not compare, instead of leaving it out. A stopped feed is the freshness checks' finding
      // (feed cadence, dead-man), so this stays green and only says why there is no comparison.
      out.push(green("agree:btc", "feed:kraken-futures", "agreement", `BTC: not compared this time; the nearest stored price is ${Math.round(apart / 60_000)} min from Kraken's read (limit 60).`));
    }
  } else if (x.coinbaseBtc || x.krakenBtc) {
    out.push(green("agree:btc", "feed:kraken-futures", "agreement", `BTC: not compared this time; ${x.krakenBtc ? "no stored BTC price" : "no Kraken perpetual mark"} was found.`));
  }
  // duplicates, gaps, jumps and cross-venue agreement in the open-interest histories
  const deribit = x.deribitOi.filter((r) => (r.coin ?? "BTC") === "BTC" && r.totalCoins != null).map((r) => ({ day: r.day, v: r.totalCoins as number }));
  const bitfinex = x.bitfinexOi.map((r) => ({ day: r.day, v: r.coins }));
  for (const [feed, rows] of [["feed:deribit-oi-days", deribit], ["feed:bitfinex-oi-days", bitfinex]] as const) {
    if (!rows.length) continue;
    const g = seriesGaps(rows.map((r) => r.day));
    if (g.duplicates.length) out.push(amber(`dup:${feed}`, feed, "duplicate", `${feed}: BTC has ${g.duplicates.length} day(s) twice (${g.duplicates.slice(0, 3).join(", ")}).`));
    out.push(g.missing > 0 ? amber(`gap:${feed}`, feed, "gap", `${feed}: ${g.missing} day(s) missing inside its BTC history (a missed read leaves a hole; the next reads carry on).`) : green(`gap:${feed}`, feed, "gap", `${feed}: no day missing in ${rows.length} BTC days.`));
    const j = biggestJump(rows);
    if (j && Math.abs(j.change) > 0.5) out.push(amber(`jump:${feed}`, feed, "jump", `${feed}: BTC open interest changed ${pct(j.change)} on ${j.day} in one day; check the read before trusting it.`));
  }
  const a = changeOver(deribit, 7);
  const b = changeOver(bitfinex, 7);
  if (a && b) {
    const sharp = (c: number) => Math.abs(c) > 0.4;
    const flat = (c: number) => Math.abs(c) < 0.05;
    const odd = (sharp(a.change) && flat(b.change)) || (sharp(b.change) && flat(a.change));
    out.push(odd ? amber("agree:oi", "feed:deribit-oi-days", "agreement", `BTC open interest over a week: Deribit ${pct(a.change)}, Bitfinex ${pct(b.change)}; a sharp move on one venue with none on the other is more often a bad read than a market.`) : green("agree:oi", "feed:deribit-oi-days", "agreement", `BTC open interest over a week: Deribit ${pct(a.change)}, Bitfinex ${pct(b.change)}.`));
  }
  for (const f of contentFindings(x.content ?? [], x.now)) out.push((f.level === "amber" ? amber : green)(`content:${f.key}`, f.key, "content", f.text));
  return { at: new Date(x.now).toISOString(), findings: out, shapes, checked: x.shapes.length };
}

/** One sentence for health and the Sources page. */
export function monitorsSentence(r: MonitorReport | null): string {
  if (!r) return "The feed monitors have not run yet (they run after each warm pass of the collector).";
  const amberN = r.findings.filter((f) => f.level === "amber").length;
  return `Feed monitors at ${r.at.slice(0, 16).replace("T", " ")} UTC: ${r.checked} kept answers checked for shape, ${r.findings.length - r.findings.filter((f) => f.kind === "shape").length} range, series and cross-source checks; ${amberN ? `${amberN} to look at` : "nothing to look at"}.`;
}
