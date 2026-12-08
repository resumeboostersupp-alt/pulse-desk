import { accuracy, type AccuracyBand, type AccuracyVenue } from "@/lib/accuracy-results";
import { archiveAtlas } from "@/lib/archive-atlas-results";
import { archiveDiscover } from "@/lib/archive-discover-results";
import { WideTable } from "@/components/ui/wide-table";
import { favouriteRows, favouriteTotals } from "@/components/ui/wrong-record";

const NAME: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };
const one = (x: number) => (x * 100).toFixed(1);

// The two lookups live in the prediction engine, so the prediction box, the picks board and this panel cannot disagree.
export { auditedBand, auditedChance } from "@/lib/predict";

function Table({ bands }: { bands: AccuracyBand[] }) {
  return (
    <WideTable className="overflow-x-auto">
    <table className="w-full text-left text-sm">
      <thead className="text-xs uppercase tracking-wider text-muted">
        <tr>
          <th className="px-3 py-1.5 font-medium" title="The band of prices (chance, in cents on the dollar) the bets were bought at">Priced at</th>
          <th className="px-2 py-1.5 text-right font-medium" title="How many settled bets fell in this band">Bets</th>
          <th className="px-2 py-1.5 text-right font-medium" title="The average chance the price gave">Price said</th>
          <th className="px-2 py-1.5 text-right font-medium" title="How often those bets actually came true">Came true</th>
          <th className="px-3 py-1.5 text-right font-medium" title="Came true less price said, in points; more than chance when it is two standard errors or more on 30 bets or more, counting several bets on one question as one group (they settle together)">Gap</th>
        </tr>
      </thead>
      <tbody className="font-mono text-xs">
        {bands.filter((b) => b.n > 0).map((b) => {
          const gap = b.came - b.said;
          const firm = Math.abs(b.z) >= 2 && b.n >= 30;
          return (
            <tr key={b.from} className="border-t border-border">
              <td className="px-3 py-1">{Math.round(b.from * 100)} to {Math.round(b.to * 100)}</td>
              <td className="px-2 py-1 text-right">{b.n.toLocaleString("en-US")}</td>
              <td className="px-2 py-1 text-right">{one(b.said)}%</td>
              <td className="px-2 py-1 text-right">{one(b.came)}%</td>
              <td className={`px-3 py-1 text-right ${firm ? "text-fg" : "text-muted"}`}>
                {gap >= 0 ? "+" : "−"}{one(Math.abs(gap))}{firm ? " (more than chance)" : ""}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </WideTable>
  );
}

function Venue({ id, v }: { id: string; v: AccuracyVenue }) {
  const name = NAME[id];
  if (v.bets < 600) {
    return (
      <p className="text-muted">
        <span className="text-fg">{name}:</span> not audited yet. {v.refused ? `The exchange refused the read after ${v.bets} bets (${v.dropped.unread.toLocaleString("en-US")} still to read), and it was not asked again; the script carries on from there the next time it is run.` : `${v.bets} bets have been read so far, too few to show.`}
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
        <span className="text-fg">{name}:</span> {v.bets.toLocaleString("en-US")} settled bets in {v.blocks.toLocaleString("en-US")} questions, {v.from} to {v.to}, each priced a day before its scheduled end and chosen without regard to how heavily it ended up trading.{" "}
        {used
          ? `A correction learned on the earliest third beat the price on both later thirds (${told(used)} standard errors; two were needed in both), so ${name} questions here show the corrected chance beside the exchange's price.`
          : `Neither correction learned on the earliest third beat the price on both later thirds (one for the whole exchange: ${told(whole)} standard errors; one with a shift for each category: ${told(cats)}; two above zero were needed in both, and below zero means worse than the price). The prediction stays the exchange's price.`}
        {v.refused ? ` The exchange refused part-way; ${v.dropped.unread.toLocaleString("en-US")} chosen bets were not read.` : ""}
      </p>
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table bands={v.bands} />
      </div>
      {v.categories.filter((c) => c.bets >= 200).map((c) => (
        <details key={c.category} className="rounded-lg border border-border">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-1 px-3 py-1.5 text-xs">
            {c.category} <span className="text-muted">{c.bets.toLocaleString("en-US")} bets</span>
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
        Written down on {accuracy.registered} before the data was read. A gap marked "more than chance" is wider than two standard errors for that row alone, with several bets on one question counted as one group since they settle together; with this many rows, one or two such marks are expected by luck. Prices are the middle of the quote or the last trade, which nobody can buy at, and no fee is taken off, so a gap here is about accuracy, not yet about money.
      </p>
    </div>
  );
}

const HORIZON: Record<string, string> = { "1d": "a day ahead", "7d": "a week ahead", "30d": "a month ahead", G: "an hour before the game", S: "shortly before the close" };
const band = (b: string) => b.replace(/[[\]()]/g, "").replace(",", " to ");

/**
 * How often, and where, the market has been wrong: the registered results re-read as "the favourite lost". It says
 * three things in order: single prices are wrong all the time, which is what a chance means; on average they have
 * been right; and the places where the record is off by more than luck have not, on later data, been a way to win.
 */
export function WrongRecord({ only }: { only?: string }) {
  const poly = accuracy.polymarket;
  const rows = favouriteRows(poly.bands);
  const total = favouriteTotals(rows);
  const byCat = poly.corrections.find((c) => c.id === "by-category");
  const recal = poly.corrections.find((c) => c.id === "recalibrated");
  const polyChecked = poly.categories.reduce((a, c) => a + c.bands.filter((b) => b.n >= 30).length, 0);
  const polyOff = poly.categories.flatMap((c) => c.bands.filter((b) => b.n >= 30 && Math.abs(b.z) >= 2).map((b) => ({ category: c.category, ...b })));
  const shown = archiveAtlas.cells.filter((c) => c.shown);
  const off = shown.filter((c) => c.z != null && Math.abs(c.z) >= 2);
  const biggest = [...off].sort((a, b) => Math.abs(b.z ?? 0) - Math.abs(a.z ?? 0)).slice(0, 5);
  const luck = archiveAtlas.placebo.meanShareAbsZOver2;
  const showPoly = only !== "kalshi" && poly.bets >= 600;
  const showKalshi = only !== "polymarket" && shown.length > 0;
  return (
    <div className="space-y-4 text-sm">
      {showPoly && (
        <div>
          <p className="font-medium">Polymarket: how often the favourite lost</p>
          <p className="mt-1 text-muted">
            Of {poly.bets.toLocaleString("en-US")} settled Polymarket bets, each priced a day before it closed ({poly.from} to {poly.to}), the side the price favoured lost {Math.round(total.lost).toLocaleString("en-US")} times. The prices themselves said it would lose about {Math.round(total.saidLose).toLocaleString("en-US")} times. So the market was wrong on single bets often, and about as often as its own prices said: that is what a chance of 90 in 100 means.
          </p>
          <div className="mt-2 overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th scope="col" className="px-3 py-1.5 font-medium">Favourite priced at</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">Bets</th>
                  <th scope="col" className="px-2 py-1.5 text-right font-medium">Price said it loses</th>
                  <th scope="col" className="px-3 py-1.5 text-right font-medium">It lost</th>
                </tr>
              </thead>
              <tbody className="font-mono text-xs">
                {rows.map((r) => {
                  const firm = Math.abs(r.z) >= 2 && r.n >= 30;
                  return (
                    <tr key={r.from} className="border-t border-border">
                      <td className="px-3 py-1.5">{Math.round(r.from * 100)} to {Math.round(r.to * 100)} in 100</td>
                      <td className="px-2 py-1.5 text-right">{r.n.toLocaleString("en-US")}</td>
                      <td className="px-2 py-1.5 text-right">{one(r.saidLose)}%</td>
                      <td className={`px-3 py-1.5 text-right ${firm ? "text-fg" : "text-muted"}`}>{one(r.lost)}%{firm ? " (more than chance)" : ""}{r.n < 30 ? " (too few)" : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-muted">
            A "yes" priced 0 to 10 is a "no" favourite at 90 to 100, so both are counted in the top row. Prices are the middle of the quote or the last trade a day ahead, with no fee taken off. "More than chance" marks a row whose gap is wider than two standard errors on its own; with {rows.length} rows, one can look like that by luck{recal ? `, and a correction of the whole price curve, learned on earlier bets, ${recal.pass ? "beat" : "did not beat"} the price on later ones` : ""}.
          </p>
          {polyOff.length > 0 && (
            <p className="mt-2 text-muted">
              Where the record is off by more than chance, by category: {polyOff.map((b) => `${b.category}, "yes" priced ${Math.round(b.from * 100)} to ${Math.round(b.to * 100)}: priced ${one(b.said)}%, came true ${one(b.came)}% (${b.n} bets)`).join("; ")}. With {polyChecked} category rows checked, luck alone would mark about {(polyChecked * 0.0455).toFixed(1)} of them (a gap of two standard errors happens about one time in 22 by chance){byCat ? `, and a correction for each category, learned on earlier bets, ${byCat.pass ? "beat" : byCat.check.t < 0 && byCat.test.t < 0 ? "did worse than" : "did not beat"} the price on later ones` : ""}.{byCat?.pass ? "" : " So none of these is a known way to beat the market."}
            </p>
          )}
        </div>
      )}
      {showKalshi && (
        <div>
          <p className="font-medium">Kalshi: where its record has been off</p>
          <p className="mt-1 text-muted">
            In Kalshi's own trade history ({String(archiveAtlas.archiveDateRange.kalshiAnchors.firstAnchor).slice(0, 7)} to {String(archiveAtlas.archiveDateRange.kalshiAnchors.lastAnchor).slice(0, 7)}), {off.length} of {shown.length} rows of kind of question, time ahead and price came true more or less often than priced by over two standard errors. Luck alone would mark about {luck != null ? Math.round(luck * shown.length) : "—"} of them. The largest:
          </p>
          <ul className="mt-1 space-y-0.5 text-xs text-muted">
            {biggest.map((c) => (
              <li key={c.id}>
                <span className="text-fg">{c.category}</span>, {HORIZON[c.horizon] ?? c.horizon}, priced {band(c.band)}: priced {c.avgPrice == null ? "—" : one(c.avgPrice)}%, came true {c.cameTrue == null ? "—" : one(c.cameTrue)}% ({c.markets.toLocaleString("en-US")} bets)
              </li>
            ))}
          </ul>
          <p className="mt-2 text-muted">
            Being off on average is not the same as being beatable. {archiveDiscover.verdict.siteHeader ?? archiveDiscover.verdict.kalshi} The search used the price a buyer actually paid and the fee, found its candidates on the earlier half of the history and judged them only on the later half.
          </p>
        </div>
      )}
      <p className="text-xs text-muted">
        These are records of the past, from registered tests whose rules were written down before the data was read. They do not say which open price is wrong today. The one kind of wrong this site can prove on the day is two prices that contradict each other, listed under "Prices that are provably wrong".
      </p>
    </div>
  );
}
