import { calibration, type CalibrationBand } from "@/lib/calibration-results";
import { WideTable } from "@/components/ui/wide-table";
import { calibrationDiagnostic } from "@/lib/calibration-diagnostic";
import { shrinkResults } from "@/lib/shrink-results";
import { cheapYes } from "@/lib/cheap-yes-results";
import { fieldCoherence } from "@/lib/field-coherence-results";
import { accuracy } from "@/lib/accuracy-results";
import { kalshiFills } from "@/lib/kalshi-fills-results";
import { ArchiveTests } from "@/components/archive-tests";
import { AccuracyAudit } from "@/components/bet-accuracy";
import { CalibrationCurve } from "@/components/accuracy-charts";
import type { BetRecord } from "@/lib/bets.server";

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

function Bands({ bands, caption }: { bands: CalibrationBand[]; caption: string }) {
  return (
    <WideTable className="overflow-x-auto rounded-lg border border-border px-2 sm:px-0">
      <table className="w-full text-left text-sm">
        <caption className="px-3 py-2 text-left text-xs text-muted">{caption}</caption>
        <thead className="text-xs uppercase tracking-wider text-muted">
          <tr>
            <th className="px-3 py-1.5 font-medium">Priced at</th>
            <th className="px-2 py-1.5 text-right font-medium">Bets</th>
            <th className="px-2 py-1.5 text-right font-medium">Price said</th>
            <th className="px-2 py-1.5 text-right font-medium">Came true</th>
            <th className="px-3 py-1.5 font-medium">Gap</th>
          </tr>
        </thead>
        <tbody className="font-mono text-xs">
          {bands.filter((band) => band.n > 0).map((band) => {
            const gap = band.came - band.said;
            return (
              <tr key={band.from} className="border-t border-border">
                <td className="px-3 py-1">{Math.round(band.from * 100)} to {Math.round(band.to * 100)}</td>
                <td className="px-2 py-1 text-right">{band.n}</td>
                <td className="px-2 py-1 text-right">{pct(band.said)}</td>
                <td className="px-2 py-1 text-right">{pct(band.came)}</td>
                <td className={`px-3 py-1 ${Math.abs(band.z) >= 2 ? (gap > 0 ? "text-up" : "text-down") : "text-muted"}`}>
                  {gap >= 0 ? "+" : "−"}{Math.abs(gap * 100).toFixed(1)} <span className="font-sans">{Math.abs(band.z) >= 2 ? "more than chance" : "within chance"}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </WideTable>
  );
}

/**
 * Whether anything predicts these bets better than their own price. Three
 * registered tests on Polymarket; Kalshi could not be sampled. The tables are
 * shown whether or not anything passed, so the reader can see how the price leans.
 */
export function BetForecastTests({ record }: { record: BetRecord | null }) {
  const poly = calibration.polymarket;
  const kalshi = calibration.kalshi;
  const best = poly.results.find((r) => r.id === "stretched");
  const low = accuracy.polymarket.bands.filter((b) => b.to <= 0.2 + 1e-9);
  const lowN = low.reduce((a, b) => a + b.n, 0);
  const cheapAudit = { n: lowN, said: lowN ? low.reduce((a, b) => a + b.said * b.n, 0) / lowN : 0, came: lowN ? low.reduce((a, b) => a + b.came * b.n, 0) / lowN : 0 };
  const audited = accuracy.polymarket.use != null || accuracy.kalshi.use != null;
  const anyPass = poly.passed.length > 0 || shrinkResults.pass || cheapYes.pass || fieldCoherence.pass || audited;
  // The accuracy audit chose its bets without regard to how heavily they traded. Where it saw no cheap-yes lean, the
  // lean in the three earlier samples came from how those samples chose their bets.
  const leanGone = cheapAudit.n >= 500 && cheapAudit.came <= cheapAudit.said;
  return (
    <details className="mt-3 rounded-xl border border-border bg-bg">
      <summary className="flex min-h-11 cursor-pointer list-none items-start gap-2 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="fold-chev text-muted">›</span>
        <span className="min-w-0 flex-1">
        <span className="font-medium">Can anything predict these bets better than the price?</span> <span className="text-muted">{anyPass ? "One pattern held; it is a forecast, not yet a way to make money." : `Nine tests, the largest on ${(accuracy.polymarket.bets + accuracy.kalshi.bets).toLocaleString("en-US")} settled bets: nothing beat the price. What outside sources say is now being tracked forward at real asking prices.`}</span>
        </span>
      </summary>
      <div className="space-y-4 border-t border-border px-4 py-3 text-sm">
        <div>
          <p className="font-medium">1. Three corrections to the price, learned on earlier bets and judged on later ones: none passed</p>
          <p className="mt-1 text-muted">
            {poly.bets.toLocaleString("en-US")} settled Polymarket bets in {poly.questions} questions, each priced a day before it closed. A correction had to beat the price by two standard errors in both later periods. The best, moving every price toward 50, was better in both but not by enough ({best ? `${Math.abs(best.check.t).toFixed(1)} and ${Math.abs(best.test.t).toFixed(1)}` : "—"} standard errors). Fixing each price band by what came true in it, and adding how much was traded, did no better.
          </p>
        </div>
        <Bands bands={poly.bands} caption={`First sample: how often bets came true against their price, all ${poly.bets} bets`} />
        <CalibrationCurve bands={poly.bands} caption={`First sample, ${poly.bets} settled Polymarket bets: price said against came true`} />
        <p className="text-xs text-muted">
          This table leaned: bets priced 90 or more came true less often than priced, and cheap ones more often. I first put that down to bets that close early when their event happens, whose "price a day before the close" is a price before a surprise. That was wrong: among the {calibrationDiagnostic.scheduled.bets} bets that closed on schedule the lean was just as strong.
        </p>

        <div>
          <p className="font-medium">2. The shrink toward 50, frozen and tried on {shrinkResults.bets.toLocaleString("en-US")} bets it was not learned from: did not pass</p>
          <p className="mt-1 text-muted">
            The correction's two numbers were fixed before these bets were read ({shrinkResults.from} to {shrinkResults.to}, scheduled closes only). It beat the price by {Math.abs(shrinkResults.first.t).toFixed(1)} and {Math.abs(shrinkResults.second.t).toFixed(1)} standard errors in the two halves, which is nothing. The lean at the top did not repeat: bets priced 90 or more came true every time.
          </p>
        </div>
        <Bands bands={shrinkResults.bands} caption={`Second sample: ${shrinkResults.bets} earlier bets that closed on schedule`} />

        <div>
          <p className="font-medium">
            3. Cheap "yes" bets, priced 2 to 20: <span className={cheapYes.pass ? "text-up" : ""}>{cheapYes.pass ? "came true more often than priced, a third time" : cheapYes.enough ? "leaned the same way a third time, but missed the bar" : "too few bets to read"}</span>
          </p>
          <p className="mt-1 text-muted">
            In both samples above, low-priced "yes" came true more often than its price. Seeing a thing twice after the fact is not a test, so it was written down as its own claim and tried on a third set ({cheapYes.from} to {cheapYes.to}). Of {cheapYes.scored} bets priced 2 to 20, the price said {pct(cheapYes.whole.said)} and {pct(cheapYes.whole.came)} came true: {cheapYes.first.t.toFixed(1)} and {cheapYes.second.t.toFixed(1)} standard errors in the two halves, where two were needed in both. Priced 2 to 10: said {pct(cheapYes.low.said)}, came true {pct(cheapYes.low.came)}. Priced 10 to 20: said {pct(cheapYes.high.said)}, came true {pct(cheapYes.high.came)}.
          </p>
          <p className="mt-1 text-muted">
            {leanGone
              ? `So by the rule written down beforehand it is a fail, and it is recorded as one. It looked like the one leaning of the price that pointed the same way in all three samples, but the accuracy audit (test 5) found it was produced by how those samples chose their bets: chosen without that, cheap "yes" bets came true no more often than priced. There is no lean left to buy.`
              : `So by the rule written down beforehand it is a fail, and it is recorded as one. It is also the only leaning of the price that pointed the same way in all three samples. All three used the middle of the quote, which nobody can buy at: a "yes" quoted at 15 may cost 20 or more. Whether there is money in it can only be settled at the asking price, going forward.`}
          </p>
          <div className="mt-2 rounded-lg border border-border px-3 py-2">
            <p className="text-xs uppercase tracking-wider text-muted">Forward tally: buying cheap "yes" at the asking price{record ? `, ${record.venue === "polymarket" ? "Polymarket" : "Kalshi"}` : ""}</p>
            {leanGone && <p className="mt-1 text-xs text-muted">Kept running because it was written down before it started, but no longer a live question: the lean it tracks was shown above to come from how bets were chosen, and this tally has faults of its own, recorded when the outside-sources record replaced it (it picks each bet's mark after the result can be guessed, which over-counts "yes", takes no fee off, and does not group bets on one question).</p>}
            {!record ? (
              <p className="mt-1 text-sm text-muted">Shown on the Kalshi and Polymarket tabs, one exchange at a time.</p>
            ) : record.cheapYes.settled === 0 ? (
              <p className="mt-1 text-sm">No scored bet has settled yet. The tally counts bets whose price was written down from {record.cheapYes.since}, so the first results arrive over the coming days. It decides nothing until {record.cheapYes.needed} have settled.</p>
            ) : (
              <p className="mt-1 text-sm">
                {record.cheapYes.settled} settled of the {record.cheapYes.needed} needed. Priced {pct(record.cheapYes.said)}, cost {pct(record.cheapYes.asked)} to buy, came true {pct(record.cheapYes.came)}. Result {record.cheapYes.result >= 0 ? "+" : "−"}{Math.abs(record.cheapYes.result * 100).toFixed(1)}¢ a share ({record.cheapYes.t.toFixed(1)} standard errors; three are needed, and bets on one question are not grouped, so the true uncertainty is wider).{record.cheapYes.settled < record.cheapYes.needed ? " Still filling in: this decides nothing yet." : record.cheapYes.t >= 3 ? (leanGone ? " Over the bar its rule set, but for the faults above it is not used." : " Passed.") : " Not usable."}
              </p>
            )}
          </div>
        </div>

        <div>
          <p className="font-medium">4. Using the rest of the question: {fieldCoherence.pass ? "scaling the outcomes to add to 100 beat the raw price" : fieldCoherence.enough ? "did not beat the price" : "too few questions to read"}</p>
          <p className="mt-1 text-muted">
            Where only one outcome can win, the chances must add to 100. On {fieldCoherence.events} settled one-winner questions ({fieldCoherence.outcomes.toLocaleString("en-US")} outcomes, {fieldCoherence.from} to {fieldCoherence.to}), each outcome's price a day before the winner was settled was divided by what the question's prices added to. That beat the raw prices by {Math.abs(fieldCoherence.first.t).toFixed(1)} and {Math.abs(fieldCoherence.second.t).toFixed(1)} standard errors in the two halves, where two were needed in both. The reason is plain in the data: the prices already added to {(fieldCoherence.avgSum * 100).toFixed(1)} on average, and {fieldCoherence.near} of the {fieldCoherence.events} were within 3 of 100. The crowd keeps its own prices consistent, so there is nothing left to correct.
          </p>
        </div>

        <div>
          <p className="font-medium">5. The accuracy audit: how often each price came true, by exchange and category</p>
          <p className="mt-1 text-muted">The largest test here, and the only one whose bets were chosen without regard to how heavily they ended up trading. It answers two things: how accurate the price has been, and whether this site should ever show a different chance from the exchange's.</p>
          {cheapAudit.n >= 500 && (
            <p className="mt-1 text-muted">
              It also settles test 3. The three earlier samples each took the most heavily traded bets of a day, and a long shot that comes true is traded heavily at the end, so they were leaning on the result. Chosen without that, {cheapAudit.n.toLocaleString("en-US")} Polymarket "yes" bets priced under 20 were priced {pct(cheapAudit.said)} on average and {pct(cheapAudit.came)} came true: {cheapAudit.came > cheapAudit.said ? "still more often than priced." : "no more often than priced. The cheap-yes lean was produced by how the bets were chosen, not by the market."}
            </p>
          )}
          <div className="mt-2">
            <AccuracyAudit />
          </div>
        </div>

        <div>
          <p className="font-medium">6. Kalshi's own trade history: cheap "yes" and resting "no" orders on favourites: neither held up</p>
          <p className="mt-1 text-muted">
            {kalshiFills.archive.tradeRows.toLocaleString("en-US")} recorded Kalshi trades to {kalshiFills.archive.lastTrade.slice(0, 10)}, on daily weather, coin and economic-release questions, each fill at least a day before the close. "Yes" bought at 2 to 15 cents did not come true less often than its price in a way that held up: before May 2025 it came true more often, by {((kalshiFills.armA.halves.pre.mean ?? 0) * 100).toFixed(1)} cents a contract ({kalshiFills.armA.halves.pre.events.toLocaleString("en-US")} questions); after, slightly less often, but within chance ({Math.abs(kalshiFills.armA.halves.post.t ?? 0).toFixed(1)} standard errors).
          </p>
          <p className="mt-1 text-muted">
            A resting "no" order filled at 85 to 98 cents lost {Math.abs((kalshiFills.armB.fullFee.pre.mean ?? 0) * 100).toFixed(1)} cents per dollar after fees before May 2025, and made {((kalshiFills.armB.fullFee.post.mean ?? 0) * 100).toFixed(1)} cents per dollar from May to November 2025, but not steadily: the first half of that stretch did not clear the bar. By the rule written down beforehand that is a fail, so this site does not claim resting orders on favourites pay. A newcomer's order also waits behind the ones in this record, and one wrong favourite at 91 cents wipes out about ten wins. The trades are a third party's collection, not checked against the exchange.
          </p>
        </div>

        <ArchiveTests />

        <p className="text-xs text-muted">
          {accuracy.kalshi.bets < 600 ? "In all five tests Kalshi could not be sampled." : "In the first four tests Kalshi could not be sampled."} {kalshi.refused ? "Each day of its settled list opens with thousands of fifteen-minute crypto bets, the heavier read that needs was refused by the exchange, and it was not asked again." : `Only ${kalshi.bets} of its bets could be scored.`} Checked afterwards, the first and third samples were too small to have had much chance of passing even if the lean they looked for were real, so a fail there means too few to tell, not that the price is perfect. Each test and its pass rule were written down before its data was read.
        </p>
      </div>
    </details>
  );
}
