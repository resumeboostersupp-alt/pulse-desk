import { accuracy, type AccuracyBand, type AccuracyVenue } from "@/lib/accuracy-results";

const NAME: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const one = (x: number) => (x * 100).toFixed(1);

/** The audited record for the price band a "yes" price falls in, or null where too few bets settled there to say. */
export function auditedBand(venue: string, yesPrice: number): { band: AccuracyBand; venue: AccuracyVenue } | null {
  const v = venue === "kalshi" ? accuracy.kalshi : venue === "polymarket" ? accuracy.polymarket : null;
  if (!v) return null;
  const band = v.bands.find((b) => yesPrice >= b.from && (b.to >= 1 ? yesPrice <= 1 : yesPrice < b.to));
  return band && band.n >= 100 ? { band, venue: v } : null;
}

/**
 * The site's own chance for a "yes" priced at `p`, where the audit found a correction that beat the price on
 * later bets. Null where none passed, which leaves the exchange's price as the prediction.
 */
export function auditedChance(venue: string, p: number): number | null {
  const v = venue === "kalshi" ? accuracy.kalshi : venue === "polymarket" ? accuracy.polymarket : null;
  const c = v?.corrections.find((x) => x.id === v.use && x.pass);
  // Only a correction for the whole exchange can be applied here: one with a shift for each category would need the
  // audit's own category of this question, which the page does not have.
  if (!v || !c || c.shifts.all == null) return null;
  const hold = Math.min(0.995, Math.max(0.005, p));
  const shift = c.shifts.all;
  return 1 / (1 + Math.exp(-(shift + c.b * Math.log(hold / (1 - hold)))));
}

function Table({ bands }: { bands: AccuracyBand[] }) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-[11px] uppercase tracking-wider text-muted">
        <tr>
          <th className="px-3 py-1.5 font-medium">Priced at</th>
          <th className="px-2 py-1.5 text-right font-medium">Bets</th>
          <th className="px-2 py-1.5 text-right font-medium">Price said</th>
          <th className="px-2 py-1.5 text-right font-medium">Came true</th>
          <th className="px-3 py-1.5 font-medium">Gap</th>
        </tr>
      </thead>
      <tbody className="font-mono text-xs">
        {bands.filter((b) => b.n > 0).map((b) => {
          const gap = b.came - b.said;
          const firm = Math.abs(b.z) >= 2 && b.n >= 30;
          return (
            <tr key={b.from} className="border-t border-border">
              <td className="px-3 py-1">{Math.round(b.from * 100)} to {Math.round(b.to * 100)}</td>
              <td className="px-2 py-1 text-right">{b.n.toLocaleString()}</td>
              <td className="px-2 py-1 text-right">{one(b.said)}%</td>
              <td className="px-2 py-1 text-right">{one(b.came)}%</td>
              <td className={`px-3 py-1 ${firm ? "text-fg" : "text-muted"}`}>
                {gap >= 0 ? "+" : "−"}{one(Math.abs(gap))}{firm ? " (more than chance)" : ""}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Venue({ id, v }: { id: string; v: AccuracyVenue }) {
  const name = NAME[id];
  if (v.bets < 600) {
    return (
      <p className="text-muted">
        <span className="text-fg">{name}:</span> not audited yet. {v.refused ? `The exchange refused the read after ${v.bets} bets (${v.dropped.unread.toLocaleString()} still to read), and it was not asked again; the script carries on from there the next time it is run.` : `${v.bets} bets have been read so far, too few to show.`}
      </p>
    );
  }
  const used = v.corrections.find((c) => c.id === v.use);
  const whole = v.corrections.find((c) => c.id === "recalibrated");
  const cats = v.corrections.find((c) => c.id === "by-category");
  const told = (c: typeof whole) => (c ? `${c.check.t.toFixed(1)} and ${c.test.t.toFixed(1)}` : "—");
  return (
    <div className="space-y-2">
      <p className="text-muted">
        <span className="text-fg">{name}:</span> {v.bets.toLocaleString()} settled bets in {v.blocks.toLocaleString()} questions, {v.from} to {v.to}, each priced a day before its scheduled end and chosen without regard to how heavily it ended up trading.{" "}
        {used
          ? `A correction learned on the earliest third beat the price on both later thirds (${told(used)} standard errors; two were needed in both), so ${name} questions here show the corrected chance beside the exchange's price.`
          : `Neither correction learned on the earliest third beat the price on both later thirds (one for the whole exchange: ${told(whole)} standard errors; one with a shift for each category: ${told(cats)}; two above zero were needed in both, and below zero means worse than the price). The prediction stays the exchange's price.`}
        {v.refused ? ` The exchange refused part-way; ${v.dropped.unread.toLocaleString()} chosen bets were not read.` : ""}
      </p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table bands={v.bands} />
      </div>
      {v.categories.filter((c) => c.bets >= 200).map((c) => (
        <details key={c.category} className="rounded-lg border border-border">
          <summary className="cursor-pointer px-3 py-1.5 text-xs">
            {c.category} <span className="text-muted">{c.bets.toLocaleString()} bets</span>
          </summary>
          <div className="overflow-x-auto border-t border-border">
            <Table bands={c.bands} />
          </div>
        </details>
      ))}
    </div>
  );
}

/** How accurate the price a day ahead has been on each exchange, and whether a correction learned on earlier bets beats it. */
export function AccuracyAudit() {
  return (
    <div className="space-y-3">
      <Venue id="polymarket" v={accuracy.polymarket} />
      <Venue id="kalshi" v={accuracy.kalshi} />
      <p className="text-xs text-muted">
        Written down on {accuracy.registered} before the data was read. A gap marked "more than chance" is wider than two standard errors for that row alone; with this many rows, one or two such marks are expected by luck. Prices are the middle of the quote or the last trade, which nobody can buy at, and no fee is taken off, so a gap here is about accuracy, not yet about money.
      </p>
    </div>
  );
}
