// "When it said x, it happened y" (models5 stage A, 2026-12-12; register 2026-12-12-m5-chance-table-forward).
//
// Several of the site's chances have an out-of-sample table in their own registered history test: ten groups of what
// the model said, with how often it happened in each. This file turns such a table into
//   - a MAP from the chance as issued to the rate that was seen (pool adjacent violators over the table's rows, then
//     straight-line interpolation between the pooled rows, flat beyond the ends): fixed, no parameter, no refit;
//   - the plain line a card shows ("on history, when it said about 58 in 100, it happened 30 in 100 of 24,847");
//   - whether the table is FLAT: the mapped chance moves less than FLAT_SPREAD across the whole table, so the number as
//     issued carries no information beyond the group's rate.
// It is a reading of registered results, not a new test: whether the mapped chance scores better live is the forward
// entry above, and a card shows the mapped chance by default only after that passes (isDefaultReading).
// Pure: no imports, no database, no clock.

export type TableRow = { said: number; happened: number; n: number };

export const FLAT_SPREAD = 0.05;

export type ChanceMap = {
  /** Pooled rows, ascending in `said`; `happened` never falls. */
  knots: TableRow[];
  /** Lowest and highest mapped chance, and their difference. */
  low: number;
  high: number;
  spread: number;
  flat: boolean;
  /** The whole table's rate (cases-weighted). */
  rate: number;
  n: number;
  apply: (p: number) => number;
};

/** The monotone map of a registered said-versus-happened table. Null when the table has no usable row. */
export function tableMap(rowsIn: readonly TableRow[]): ChanceMap | null {
  const rows = rowsIn.filter((r) => Number.isFinite(r.said) && Number.isFinite(r.happened) && r.n > 0).sort((a, b) => a.said - b.said);
  if (!rows.length) return null;
  const blocks: Array<{ said: number; happened: number; n: number }> = [];
  for (const r of rows) {
    blocks.push({ said: r.said * r.n, happened: r.happened * r.n, n: r.n });
    while (blocks.length > 1 && blocks[blocks.length - 2].happened / blocks[blocks.length - 2].n >= blocks[blocks.length - 1].happened / blocks[blocks.length - 1].n) {
      const top = blocks.pop()!;
      const prev = blocks[blocks.length - 1];
      prev.said += top.said;
      prev.happened += top.happened;
      prev.n += top.n;
    }
  }
  const knots = blocks.map((b) => ({ said: b.said / b.n, happened: b.happened / b.n, n: b.n }));
  const n = rows.reduce((s, r) => s + r.n, 0);
  const rate = rows.reduce((s, r) => s + r.happened * r.n, 0) / n;
  const low = knots[0].happened, high = knots[knots.length - 1].happened;
  const apply = (p: number): number => {
    if (!Number.isFinite(p)) return rate;
    if (p <= knots[0].said) return low;
    if (p >= knots[knots.length - 1].said) return high;
    let i = 1;
    while (knots[i].said < p) i++;
    const a = knots[i - 1], b = knots[i];
    return a.happened + ((p - a.said) / (b.said - a.said)) * (b.happened - a.happened);
  };
  return { knots, low, high, spread: high - low, flat: high - low < FLAT_SPREAD, rate, n, apply };
}

/** The registered row a chance falls in: the row whose `said` is nearest. */
export function nearestRow(rows: readonly TableRow[], p: number): TableRow | null {
  let best: TableRow | null = null;
  for (const r of rows) if (r.n > 0 && Number.isFinite(r.said) && (!best || Math.abs(r.said - p) < Math.abs(best.said - p))) best = r;
  return best;
}

const in100 = (x: number) => `${Math.round(x * 100)} in 100`;

/** "On history, when it said about 58 in 100, it happened 30 in 100 (24,847 cases)." Null when there is no row. */
export function historyLine(rows: readonly TableRow[], p: number): string | null {
  const r = nearestRow(rows, p);
  if (!r) return null;
  return `On history, when it said about ${in100(r.said)}, it happened ${in100(r.happened)} (${r.n.toLocaleString("en-US")} cases).`;
}

export type ChanceReading = {
  /** The chance as the model issued it. */
  issued: number;
  /** The same chance read through its history table. */
  mapped: number | null;
  /** Which of the two a card leads with. */
  lead: "issued" | "mapped" | "group rate";
  /** says / means / trust: the three parts of the card's line. */
  says: string;
  means: string;
  trust: string;
  history: string | null;
};

/**
 * What a card shows for one chance.
 *   forwardPassed  the forward test of the mapped chance passed: the mapped chance leads.
 *   flat table     the group's history rate leads, worded "no tested direction reading"; the issued number is kept
 *                  for the detailed view with its record (coordinator's default, 2026-12-12).
 *   otherwise      the issued number leads, with the history line beside it.
 */
export function chanceReading(args: { issued: number; rows: readonly TableRow[]; what: string; forwardPassed: boolean; testWords: string }): ChanceReading {
  const map = tableMap(args.rows);
  const history = historyLine(args.rows, args.issued);
  if (!map) return { issued: args.issued, mapped: null, lead: "issued", says: `${in100(args.issued)} ${args.what}.`, means: "The model's own number; no history table is stored for it.", trust: args.testWords, history: null };
  const mapped = map.apply(args.issued);
  if (map.flat)
    return {
      issued: args.issued, mapped, lead: "group rate",
      says: `No tested direction reading. Stocks like these: ${in100(map.rate)} ${args.what}.`,
      means: `The model's own number (${in100(args.issued)}) did not separate stocks on history: every group it formed saw between ${in100(map.low)} and ${in100(map.high)}.`,
      trust: args.testWords,
      history,
    };
  if (args.forwardPassed) return { issued: args.issued, mapped, lead: "mapped", says: `${in100(mapped)} ${args.what}.`, means: `The model said ${in100(args.issued)}; read through its own record that is ${in100(mapped)}.`, trust: args.testWords, history };
  return { issued: args.issued, mapped, lead: "issued", says: `${in100(args.issued)} ${args.what}.`, means: history ?? "", trust: args.testWords, history };
}

// ------------------------------------------------------------------ scoring the forward test (pure)

export type ForwardRow = { unit: string; issued: number; y: 0 | 1 };
export type TableForward = {
  n: number;
  units: number;
  brierIssued: number | null;
  brierMapped: number | null;
  /** Mean per-unit gain of the mapped chance (positive: mapped is better) and its t, from the caller's Newey-West. */
  gain: number | null;
  t: number | null;
  bands: Array<{ n: number; saidIssued: number; saidMapped: number; happened: number }>;
  mappedSpread: number | null;
  worstMappedGap: number | null;
  verdict: "too few to tell" | "passed" | "did not pass" | "flat";
  line: string;
};

export const TABLE_FORWARD_RULE = { minRows: 300, minUnits: 20, tBar: 2, gapBar: 0.05, flatSpread: 0.05, bands: 5, lag: 4 } as const;

/** Scores one chance of 2026-12-12-m5-chance-table-forward from its graded rows. `nw` is harness.neweyWestT. */
export function scoreTableForward(rows: readonly ForwardRow[], table: readonly TableRow[], nw: (xs: number[], lag: number) => { mean: number; t: number }): TableForward {
  const R = TABLE_FORWARD_RULE;
  const map = tableMap(table);
  const ok = rows.filter((r) => Number.isFinite(r.issued) && (r.y === 0 || r.y === 1));
  const units = new Map<string, { s: number; n: number }>();
  let bi = 0, bm = 0;
  const scored = ok.map((r) => ({ ...r, mapped: map ? map.apply(r.issued) : r.issued }));
  for (const r of scored) {
    const a = (r.issued - r.y) ** 2, b = (r.mapped - r.y) ** 2;
    bi += a; bm += b;
    const u = units.get(r.unit) ?? { s: 0, n: 0 };
    u.s += a - b; u.n++;
    units.set(r.unit, u);
  }
  const n = scored.length;
  const base: TableForward = { n, units: units.size, brierIssued: n ? bi / n : null, brierMapped: n ? bm / n : null, gain: null, t: null, bands: [], mappedSpread: null, worstMappedGap: null, verdict: "too few to tell", line: "" };
  if (!map || n < R.minRows || units.size < R.minUnits) return { ...base, line: `${n.toLocaleString("en-US")} graded over ${units.size} periods: too few to read (it needs ${R.minRows} over ${R.minUnits}).` };
  const xs = [...units].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, u]) => u.s / u.n);
  const g = nw(xs, R.lag);
  const sorted = [...scored].sort((a, b) => a.mapped - b.mapped);
  const bands = Array.from({ length: R.bands }, (_, k) => {
    const part = sorted.slice(Math.floor((k * n) / R.bands), Math.floor(((k + 1) * n) / R.bands));
    const m = (f: (r: (typeof part)[number]) => number) => part.reduce((s, r) => s + f(r), 0) / Math.max(1, part.length);
    return { n: part.length, saidIssued: m((r) => r.issued), saidMapped: m((r) => r.mapped), happened: m((r) => r.y) };
  });
  const spread = sorted[n - 1].mapped - sorted[0].mapped;
  const worst = Math.max(...bands.map((b) => Math.abs(b.happened - b.saidMapped)));
  const verdict: TableForward["verdict"] = spread < R.flatSpread ? "flat" : g.mean > 0 && g.t >= R.tBar && worst <= R.gapBar ? "passed" : "did not pass";
  const line =
    verdict === "flat"
      ? `${n.toLocaleString("en-US")} graded: read through its record the chance moves under ${Math.round(R.flatSpread * 100)} points, so it carries no information beyond the group's rate.`
      : `${n.toLocaleString("en-US")} graded: miss score ${(bi / n).toFixed(4)} as issued, ${(bm / n).toFixed(4)} read through its record (t ${g.t.toFixed(2)}); widest band gap ${(worst * 100).toFixed(0)} points. ${verdict === "passed" ? "Passed." : "Did not pass."}`;
  return { ...base, gain: g.mean, t: g.t, bands, mappedSpread: spread, worstMappedGap: worst, verdict, line };
}
