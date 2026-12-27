// sig18 (register 2026-12-27-sig18-props-wide-gap-label, descriptive): what the gap between our Props chance and the
// exchange's price has meant so far, per distance band of the registered scoreboard (bp2, disagreement.bySize). A wide
// gap looks like a mispriced contract; on graded rows it has been our miss. The figures come from a dated results file
// (props-gap-results.ts, written by scripts/sig18-props-gap.mjs from one scoreboard read). Pure and client-safe; it
// changes no chance, price or order. Not advice.
export type GapBand = { from: number; to: number; n: number; days: number; brierOurs: number; brierPrice: number; gap: number; t: number | null };
export type PropsGapResults = { registerId: string; readAt: string; rows: number; days: number; brierOurs: number; brierPrice: number; t: number | null; bands: GapBand[] };
export type GapReading = "price was closer" | "ours was closer" | "no clear difference" | "too few to read";

/** The entry's reading rule: |t| of 2 on 30 rows over two due days. */
export function gapReading(b: Pick<GapBand, "n" | "days" | "t">): GapReading {
  if (b.n < 30 || b.days < 2 || b.t == null || !Number.isFinite(b.t)) return "too few to read";
  return b.t >= 2 ? "price was closer" : b.t <= -2 ? "ours was closer" : "no clear difference";
}

/** The band a row falls in, by the gap the reader sees: the rounded percents' difference, in points (desk-figures shownGapPts). */
export function bandOfGap(r: PropsGapResults, ours: number | null | undefined, price: number | null | undefined): GapBand | null {
  if (typeof ours !== "number" || typeof price !== "number" || !Number.isFinite(ours) || !Number.isFinite(price)) return null;
  const points = Math.abs(Math.round(ours * 100) - Math.round(price * 100));
  return r.bands.find((b) => points >= Math.round(b.from * 100) && points < Math.round(b.to * 100)) ?? null;
}

/** The words under a row's gap: only a directional reading is printed. */
export function gapNote(r: PropsGapResults, ours: number | null | undefined, price: number | null | undefined): string | null {
  const b = bandOfGap(r, ours, price);
  const reading = b ? gapReading(b) : null;
  return reading === "price was closer" || reading === "ours was closer" ? reading : null;
}

const points = (b: GapBand) => (b.to > 1 ? `${Math.round(b.from * 100)} points or more` : b.from === 0 ? `under ${Math.round(b.to * 100)} points` : `${Math.round(b.from * 100)} to ${Math.round(b.to * 100)} points`);
const day = (r: PropsGapResults) => r.readAt.slice(0, 10);

/** The Gap column's hover: every band with its rows and both miss scores, and how the graded rows differ from the table's. */
export function gapTitle(r: PropsGapResults): string {
  const bands = r.bands.map((b) => `${points(b)}: ${gapReading(b)} (${b.n.toLocaleString("en-US")} lines, ours ${b.brierOurs.toFixed(3)}, price ${b.brierPrice.toFixed(3)})`).join("; ");
  return `Projection minus the exchange's price, in points. Miss scores by how far apart the two were, lower is closer, on ${r.rows.toLocaleString("en-US")} settled lines over ${r.days} settlement days to ${day(r)}. Gap ${bands}. Those are each line's first reading, mostly days before kickoff and at every number listed, not only the ones here.`;
}

/** The lead's sentence: how our projection has done against the price on every graded line, then the widest band when it reads "price was closer". */
export function propsLead(r: PropsGapResults): string {
  const all = gapReading({ n: r.rows, days: r.days, t: r.t });
  const n = r.rows.toLocaleString("en-US");
  const score = `${r.brierOurs.toFixed(3)} against ${r.brierPrice.toFixed(3)}, lower is closer`;
  const how = all === "price was closer" ? `The site's own projection has been further from the result than the price on ${n} settled lines to ${day(r)} (${score}).`
    : all === "ours was closer" ? `The site's own projection has been closer to the result than the price on ${n} settled lines to ${day(r)} (${score}), which is a description and not a passed test.`
    : `The site's own projection and the price cannot be told apart yet on ${n} settled lines to ${day(r)} (${score}).`;
  const b = r.bands[r.bands.length - 1];
  const wide = b && gapReading(b) === "price was closer" ? ` A wide gap has been our miss, not a mispriced line: where the two were ${points(b)} apart, ours scored ${b.brierOurs.toFixed(3)} and the price ${b.brierPrice.toFixed(3)} on ${b.n.toLocaleString("en-US")} lines.` : "";
  return `Read each line's price as the exchange's chance; nothing here is a call. ${how}${wide}`;
}
