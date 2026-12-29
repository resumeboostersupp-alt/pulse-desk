// The forward reads of every shown chance that has a models5 entry (stage A, 2026-12-13). Pure: the rows come from
// chance-record.server.ts, which keeps the result in kv "m5-chance-record" for "How our calls are doing" and the cards.
//
//   S, G     2026-12-12-m5-chance-table-forward: the swing ranking's chance and the revenue-growth chance, as issued and
//            read through their registered history tables (chance-table.ts scoreTableForward).
//   H        that entry's part H cannot run as written (the swing record stores no horizon chance): it stays not yet
//            run. hit5 and dd5 are read under 2026-12-13-m5-drawer-horizons-forward from the range record's weekly row.
//   btc15    2026-12-12-m5-btc15-forward: the estimate against the price-so-far rule.
//   exchange 2026-12-13-m5-btc15-vs-exchange-forward: the estimate against the exchange's own stored quote.
import { scoreTableForward, tableMap, type ForwardRow, type TableForward, type TableRow } from "./chance-table.ts";

export const CHANCE_TABLE_ID = "2026-12-12-m5-chance-table-forward";
export const HORIZONS_ID = "2026-12-13-m5-drawer-horizons-forward";
export const BTC_ID = "2026-12-12-m5-btc15-forward";
export const BTC_EXCHANGE_ID = "2026-12-13-m5-btc15-vs-exchange-forward";

/** Rows written before an entry's registration decide nothing (each entry: "rows written after this entry is committed"). */
export const FORWARD_FROM: Readonly<Record<string, string>> = {
  [CHANCE_TABLE_ID]: "2026-12-12T23:30:00Z",
  [HORIZONS_ID]: "2026-12-13T17:33:00Z",
  [BTC_ID]: "2026-12-12T23:30:00Z",
  [BTC_EXCHANGE_ID]: "2026-12-13T17:33:00Z",
};

export type ChanceId = "S" | "G" | "H5" | "D5";
export const CHANCE_WORDS: Readonly<Record<ChanceId, { name: string; registerId: string; history: string }>> = {
  S: { name: "Swing ranking: chance the target comes before the stop", registerId: CHANCE_TABLE_ID, history: "2026-12-08-sw2-ensemble-history" },
  G: { name: "Revenue growth: chance next quarter beats a year ago", registerId: CHANCE_TABLE_ID, history: "2026-12-08-revgrowth-a-keeps-growing-history" },
  H5: { name: "Swing drawer: chance of a close 5% higher within 20 sessions", registerId: HORIZONS_ID, history: "2026-12-08-sw2-horizons-history" },
  D5: { name: "Swing drawer: chance of a close 5% lower within 20 sessions", registerId: HORIZONS_ID, history: "2026-12-08-sw2-horizons-history" },
};

/** A history table as the results files store it ({ n, meanP, rate }) in the chance-table shape. */
export const asTable = (rows: ReadonlyArray<{ n: number; meanP: number; rate: number }>): TableRow[] => rows.map((r) => ({ said: r.meanP, happened: r.rate, n: r.n }));

export type ChanceRead = {
  id: ChanceId;
  name: string;
  registerId: string;
  history: string;
  /** The history table's said-versus-happened rows and whether the map is flat. */
  table: TableRow[];
  flat: boolean;
  groupRate: number | null;
  forward: TableForward;
};

export function readChance(id: ChanceId, table: readonly TableRow[], rows: readonly ForwardRow[], nw: (xs: number[], lag: number) => { mean: number; t: number }): ChanceRead {
  const w = CHANCE_WORDS[id];
  const map = tableMap(table);
  return { id, name: w.name, registerId: w.registerId, history: w.history, table: [...table], flat: map?.flat ?? false, groupRate: map?.rate ?? null, forward: scoreTableForward(rows, table, nw) };
}

// ------------------------------------------------------------------ Bitcoin 15 minutes against the price-so-far rule

export type BtcRow = { slot: string; madeAt: string; pAbove: number; price: number; line: number; above: boolean; inRange: boolean | null };
export type BtcForward = {
  n: number;
  leftOut: number;
  before: number;
  brierModel: number | null;
  brierRule: number | null;
  brierFlat: number | null;
  ruleWon: number | null;
  gain: number | null;
  t: number | null;
  halves: [number | null, number | null];
  bands: Array<{ lo: number; hi: number; n: number; said: number | null; happened: number | null }>;
  worstGap: number | null;
  inRange: { n: number; held: number } ;
  verdict: "too few to tell" | "passed" | "did not pass";
  line: string;
};

export const BTC_RULE = { readAt: 1000, tBar: 2, gapBar: 0.06, bandMin: 30, bands: 5, warm: 50, lag: 4 } as const;

/** 2026-12-12-m5-btc15-forward's procedure on rows in time order (all graded rows; those before the entry are counted apart). */
export function scoreBtc(all: readonly BtcRow[], nw: (xs: number[], lag: number) => { mean: number; t: number }): BtcForward {
  const R = BTC_RULE;
  const from = Date.parse(FORWARD_FROM[BTC_ID]);
  const after = (r: BtcRow) => Date.parse(r.madeAt) >= from;
  const rows = [...all].filter(after).sort((a, b) => Date.parse(a.madeAt) - Date.parse(b.madeAt));
  const before = all.length - rows.length;
  let leftOut = 0, won = 0, seen = 0;
  const scored: Array<{ p: number; q: number; y: number }> = [];
  for (const r of rows) {
    // algo21: "READ at 1,000 graded forward rows" is the first 1,000. Without this the answer was worked out again on more rows every hour and could change.
    if (scored.length === R.readAt) break;
    if (!(r.pAbove >= 0 && r.pAbove <= 1) || !Number.isFinite(r.price) || !Number.isFinite(r.line) || r.price === r.line) { leftOut++; continue; }
    const sideAbove = r.price > r.line;
    const q = seen >= R.warm ? won / seen : 0.5;
    const base = sideAbove ? q : 1 - q;
    const y = r.above ? 1 : 0;
    scored.push({ p: r.pAbove, q: base, y });
    seen++;
    if (sideAbove === r.above) won++;
  }
  const n = scored.length;
  const mean = (f: (s: (typeof scored)[number]) => number, xs = scored) => (xs.length ? xs.reduce((a, s) => a + f(s), 0) / xs.length : null);
  const rate = mean((s) => s.y);
  const inRange = all.filter((r) => after(r) && r.inRange != null).reduce((t, r) => ({ n: t.n + 1, held: t.held + (r.inRange ? 1 : 0) }), { n: 0, held: 0 });
  const bands = Array.from({ length: R.bands }, (_, k) => {
    const lo = k / R.bands, hi = (k + 1) / R.bands;
    const part = scored.filter((s) => s.p >= lo && (k === R.bands - 1 ? s.p <= hi : s.p < hi));
    return { lo, hi, n: part.length, said: mean((s) => s.p, part), happened: mean((s) => s.y, part) };
  });
  const solid = bands.filter((b) => b.n >= R.bandMin && b.said != null && b.happened != null);
  const worstGap = solid.length ? Math.max(...solid.map((b) => Math.abs((b.happened as number) - (b.said as number)))) : null;
  const gains = scored.map((s) => (s.q - s.y) ** 2 - (s.p - s.y) ** 2);
  const half = Math.floor(n / 2);
  const hm = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
  const base: BtcForward = {
    n, leftOut, before,
    brierModel: mean((s) => (s.p - s.y) ** 2), brierRule: mean((s) => (s.q - s.y) ** 2), brierFlat: rate == null ? null : rate * (1 - rate),
    ruleWon: seen ? won / seen : null, gain: null, t: null, halves: [hm(gains.slice(0, half)), hm(gains.slice(half))], bands, worstGap, inRange,
    verdict: "too few to tell", line: "",
  };
  const f4 = (x: number | null) => (x == null ? "–" : x.toFixed(4));
  if (n < R.readAt) return { ...base, line: `${n.toLocaleString("en-US")} graded since the entry (it is read at ${R.readAt.toLocaleString("en-US")}): miss score ${f4(base.brierModel)} for the estimate, ${f4(base.brierRule)} for the price-so-far rule. Too few to read.` };
  const g = nw(gains, R.lag);
  const pass = g.mean > 0 && g.t >= R.tBar && (base.halves[0] ?? 0) > 0 && (base.halves[1] ?? 0) > 0 && worstGap != null && worstGap <= R.gapBar;
  return { ...base, gain: g.mean, t: g.t, verdict: pass ? "passed" : "did not pass", line: `${n.toLocaleString("en-US")} graded: miss score ${f4(base.brierModel)} for the estimate against ${f4(base.brierRule)} for the price-so-far rule (t ${g.t.toFixed(2)}). ${pass ? "Passed: it says more than the price already says." : "Did not pass: it says no more than the price already says."}` };
}

// ------------------------------------------------------------------ Bitcoin 15 minutes against the exchange's price

export type BtcPair = { slot: string; pAbove: number; quote: number; yes: boolean; siteAbove: boolean | null };
export type BtcExchange = {
  paired: number;
  leftOut: Record<string, number>;
  brierModel: number | null;
  brierExchange: number | null;
  disagree: number | null;
  meanGap: number | null;
  gain: number | null;
  t: number | null;
  verdict: "not yet run" | "too few to tell" | "passed" | "the exchange better" | "no difference";
  line: string;
};
export const EXCHANGE_RULE = { readAt: 500, tBar: 2, lag: 4 } as const;

export function scoreExchange(pairs: readonly BtcPair[], leftOut: Record<string, number>, nw: (xs: number[], lag: number) => { mean: number; t: number }): BtcExchange {
  const R = EXCHANGE_RULE;
  const n = pairs.length;
  const m = (f: (p: BtcPair) => number) => (n ? pairs.reduce((a, p) => a + f(p), 0) / n : null);
  const y = (p: BtcPair) => (p.yes ? 1 : 0);
  const withSite = pairs.filter((p) => p.siteAbove != null);
  const base: BtcExchange = {
    paired: n, leftOut,
    brierModel: m((p) => (p.pAbove - y(p)) ** 2), brierExchange: m((p) => (p.quote - y(p)) ** 2),
    disagree: withSite.length ? withSite.filter((p) => p.siteAbove !== p.yes).length / withSite.length : null,
    meanGap: m((p) => p.pAbove - p.quote), gain: null, t: null, verdict: n ? "too few to tell" : "not yet run", line: "",
  };
  if (!n) return { ...base, line: "Untested against the exchange price: no stored quote of the exchange's 15-minute Bitcoin market has been paired with an estimate yet." };
  if (n < R.readAt) return { ...base, line: `Untested against the exchange price: ${n.toLocaleString("en-US")} paired so far (it is read at ${R.readAt}).` };
  const g = nw(pairs.map((p) => (p.quote - y(p)) ** 2 - (p.pAbove - y(p)) ** 2), R.lag);
  const verdict: BtcExchange["verdict"] = g.mean > 0 && g.t >= R.tBar ? "passed" : g.mean < 0 && g.t <= -R.tBar ? "the exchange better" : "no difference";
  const words = verdict === "passed" ? "the estimate's miss score was lower than the exchange price's" : verdict === "the exchange better" ? "the exchange's price was the better forecast" : "no clear difference from the exchange's price";
  return { ...base, gain: g.mean, t: g.t, verdict, line: `Against the exchange price, ${n.toLocaleString("en-US")} paired windows: ${words} (miss score ${base.brierModel!.toFixed(4)} against ${base.brierExchange!.toFixed(4)}, t ${g.t.toFixed(2)}).` };
}

/** Whether an exchange market's question is "closes up" (only those are paired). */
export const isUpQuestion = (outcome: string, event: string): boolean => /\b(up|above|higher|rise)\b/i.test(`${outcome} ${event}`) && !/\b(down|below|lower|fall)\b/i.test(outcome);

export type ChanceRecord = { at: string; chances: ChanceRead[]; notRunnable: Array<{ registerId: string; part: string; why: string }>; btc: BtcForward; exchange: BtcExchange; /** algo21: the test that stores Kalshi's quote on the row itself (2026-12-26-bp4-btc15-exchange-quote-forward) */ quote?: { registerId: string; read: boolean; paired: number; line: string } | null; notes: string[] };

/** What the site says of the Bitcoin chance against an exchange price: the test that can pair, else the older one. */
export const exchangeWords = (r: Pick<ChanceRecord, "exchange" | "quote">): { line: string; registerId: string } => (r.quote ? { line: r.quote.line, registerId: r.quote.registerId } : { line: r.exchange.line, registerId: BTC_EXCHANGE_ID });
