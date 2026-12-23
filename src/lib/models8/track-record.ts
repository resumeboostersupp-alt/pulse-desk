// models8 (2026-12-23): "How good are our predictions?" and the one-line track record beside each shown chance, from the
// one dated read in src/lib/models8-results.ts (register 2026-12-23-models8-live-scorecard-read, descriptive, and the three
// held-out challengers). Pure: the results object is handed in. Miss scores are read from the stored Brier fields only
// (the stored `gainVsBaseline` is the model's Brier minus the baseline's, a loss, despite its name; it is not read here).

export type Band = { lo: number; hi: number; n: number; said: number | null; happened: number | null };
export type LiveRow = { kind: string; name: string; whose: string; baseline: string; n: number; days: number; from: string | null; to: string | null; said: number | null; happened: number | null; brier: { model: number; baseline: number } | null; tVsBaseline: number | null; bands: Band[] };
export type HeldCell = { registerId: string; verdict: string; failed: string[]; adjustedP: number | null; result: { n: number; days: number; brier: { current: number; challenger: number; baseline: number } | null; vsCurrent: { mean: number | null; t: number | null } } };
export type Results = { readAt: string | null; live: LiveRow[]; ranges: Array<{ model: string; horizon: string; stated: number; n: number; periods: number; held: number | null }>; held: Record<"pooled" | "recalibrated" | "btc15", HeldCell> };

/** A comparison is called only on at least this many rows over this many days, and with |t| of 2 or more (day-clustered). */
export const READ_MIN = { n: 300, days: 5, t: 2 } as const;

const f3 = (x: number) => x.toFixed(3);
const int = (n: number) => n.toLocaleString("en-US");

/** Which of the two scored better, in plain words, or "too close to call" / "too few to tell". */
export function standing(r: Pick<LiveRow, "n" | "days" | "brier" | "tVsBaseline" | "baseline">): { word: "better" | "worse" | "close" | "few"; text: string } {
  if (!r.brier || r.n < READ_MIN.n || r.days < READ_MIN.days) return { word: "few", text: `too few to tell (${int(r.n)} graded)` };
  // tVsBaseline is stored with the loss's sign: positive means the model's miss score was higher (worse).
  const t = r.tVsBaseline;
  if (t != null && t <= -READ_MIN.t) return { word: "better", text: `closer than ${r.baseline}` };
  if (t != null && t >= READ_MIN.t) return { word: "worse", text: `${r.baseline} has been closer` };
  return { word: "close", text: `no clear difference from ${r.baseline}` };
}

/**
 * tabs34: the scorecard's answer in one line, from the rows' own standings (no figure of its own): how many shown chances
 * beat the figure they have to beat, did worse, show no clear difference, or have too few graded rows to tell.
 */
export function scorecardLead(rows: ReadonlyArray<Pick<LiveRow, "n" | "days" | "brier" | "tVsBaseline" | "baseline">>): string {
  const n = { better: 0, worse: 0, close: 0, few: 0 };
  for (const r of rows) n[standing(r).word]++;
  const parts = [
    n.better ? `${n.better} beat the figure they have to beat` : null,
    n.worse ? `${n.worse} did worse than it` : null,
    n.close ? `${n.close} show no clear difference` : null,
    n.few ? `${n.few} have too few graded rows to tell` : null,
  ].filter(Boolean);
  if (!rows.length) return "No chance shown on the site has graded rows yet.";
  return `Of the ${rows.length} chances the site shows: ${parts.join(", ")}.`;
}

/** The largest said-versus-happened gap among bands with at least 30 rows, in points. */
export function worstGap(bands: readonly Band[]): number | null {
  const solid = bands.filter((b) => b.n >= 30 && b.said != null && b.happened != null);
  return solid.length ? Math.max(...solid.map((b) => Math.abs((b.happened as number) - (b.said as number)))) * 100 : null;
}

/** The hover line for a shown chance: its live record in one sentence, dated, with where the full scorecard is. */
export function trackLine(res: Results | null, kind: string): string | null {
  const r = res?.live.find((x) => x.kind === kind);
  if (!r) return null;
  const asOf = r.to ?? (res?.readAt ?? "").slice(0, 10);
  const s = standing(r);
  const miss = r.brier ? `miss score ${f3(r.brier.model)} against ${f3(r.brier.baseline)} for ${r.baseline}` : "no miss score";
  return `Live record to ${asOf}: ${int(r.n)} graded, ${miss} (lower is better): ${s.text}. More under "How good are our predictions?" on the Track record tab.`;
}

/** The three held-out challengers as shadow records: plain verdict, both miss scores, and why it did not pass. */
export function challengerLines(res: Results | null): Array<{ id: string; name: string; verdict: string; line: string }> {
  if (!res) return [];
  const names: Record<string, string> = { pooled: "Bet cards' own chance moved toward the price (weight fitted on the earlier period)", recalibrated: "Bet cards' own chance, recalibrated on the earlier period", btc15: "Bitcoin 15-minute chance, recalibrated on the earlier period" };
  return (["pooled", "recalibrated", "btc15"] as const).map((k) => {
    const c = res.held[k];
    const b = c.result.brier;
    const gain = c.result.vsCurrent;
    const line = b ? `On ${int(c.result.n)} held-out rows over ${c.result.days} days: miss score ${f3(b.challenger)} against ${f3(b.current)} for the current chance and ${f3(b.baseline)} for the ${k === "btc15" ? "plain rate" : "price"} (gain ${gain.mean == null ? "–" : gain.mean.toFixed(4)}, t ${gain.t == null ? "–" : gain.t.toFixed(2)}).${c.verdict === "passed" ? "" : ` Kept as a shadow record; the shown chance is unchanged.`}` : "Not scored.";
    return { id: c.registerId, name: names[k], verdict: c.verdict, line };
  });
}

/** The scorecard rows, in the order a reader needs them: the site's own chances first, most graded first. */
export function scorecardRows(res: Results | null): LiveRow[] {
  if (!res) return [];
  return res.live.filter((r) => r.n > 0).sort((a, b) => (a.whose === b.whose ? b.n - a.n : a.whose === "the site's model" ? -1 : 1));
}
