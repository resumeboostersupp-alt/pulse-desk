import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { PICKS_RULE, READINGS, VERDICT_WORDS, type PicksResults, type SideBlock, type SideResult } from "@/lib/picks-engine";
import { picksEngineResults } from "@/lib/picks-engine-results";
import { signedMinus } from "@/lib/signed-text";
import { yearlyBasisHeadline } from "@/lib/model-portfolio";

const pc = (x: number | null | undefined, digits = 1) => (x == null || !Number.isFinite(x) ? "n/a" : `${signedMinus(x * 100, digits, { plus: false })}%`);
const fallText = (x: number | null | undefined) => (x == null ? "n/a" : pc(Math.abs(x), 0));
const tText = (x: number) => `${signedMinus(x, 1, { plus: false })}`;
const monthsText = (x: number | null | undefined) => (x == null ? "n/a" : `${Number.isInteger(x) ? x : x.toFixed(1)} month${x === 1 ? "" : "s"}`);

const TONE: Record<SideResult["verdict"], "up" | "muted"> = { "PASS ON HISTORY": "up", "NO EDGE": "muted", VOID: "muted" };
const PILL: Record<SideResult["verdict"], string> = { "PASS ON HISTORY": "Passed on history, flattered", "NO EDGE": "No edge on history", VOID: "No valid result" };

/** Four figures given the same weight: the return, the hit rate, the share that went the wrong way, the worst fall. */
function Tiles({ side, b }: { side: "buy" | "avoid"; b: SideBlock }) {
  const tiles: Array<[string, string, string]> =
    side === "buy"
      ? [
          ["A year (average month × 12), after costs", pc(b.list.yearly), `The average stock: ${pc(b.average.yearly)}`],
          ["Picks that beat the average stock", pc(b.hitRate, 0), `Over the months each was held, out of ${b.picks.toLocaleString("en-US")} picks`],
          ["Picks that trailed it", pc(b.missRate, 0), `${pc(b.lostMoney, 0)} lost money outright`],
          ["Worst fall from a peak", fallText(b.list.worstFall), `The average stock: ${fallText(b.average.worstFall)}`],
        ]
      : [
          ["A year (average month × 12), no cost", pc(b.list.yearly), `The average stock: ${pc(b.average.yearly)}`],
          ["Named stocks that did trail", pc(b.hitRate, 0), `Over the months each was named, out of ${b.picks.toLocaleString("en-US")}`],
          ["Named stocks that beat the average", pc(b.missRate, 0), `${pc(b.lostMoney, 0)} lost money outright`],
          ["Worst fall from a peak", fallText(b.list.worstFall), `The average stock: ${fallText(b.average.worstFall)}`],
        ];
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {tiles.map(([label, value, note]) => (
        <div key={label} className="rounded-lg border border-border p-3">
          <p className="text-xs uppercase tracking-wider text-muted">{label}</p>
          <p className="font-mono text-2xl">{value}</p>
          <p className="text-xs text-muted">{note}</p>
        </div>
      ))}
    </div>
  );
}

function PeriodRow({ label, b, buy }: { label: string; b: SideBlock; buy: boolean }) {
  return (
    <tr className="border-t border-border">
      <td className="py-1.5 pr-3 font-sans text-xs">
        {label}
        <span className="block text-muted">
          {b.from} to {b.to}, {b.months} months
        </span>
      </td>
      <td className="py-1.5 pr-3 text-right">{pc(b.list.yearly)} / {pc(b.average.yearly)}</td>
      <td className="py-1.5 pr-3 text-right">{pc(b.hitRate, 0)}</td>
      <td className="py-1.5 pr-3 text-down text-right">{fallText(b.list.worstFall)} / {fallText(b.average.worstFall)}</td>
      <td className="py-1.5 pr-3 text-right">{pc(b.list.swing, 0)} / {pc(b.average.swing, 0)}</td>
      <td className="py-1.5 pr-3 text-right">{pc(b.ahead, 0)}</td>
      <td className="py-1.5 pr-3 text-right">{b.tradesPerYear.toFixed(0)}</td>
      <td className="py-1.5 pr-3 text-right">{monthsText(b.holding.median)}</td>
      {buy && <td className="py-1.5 pr-3 text-right">{pc(b.doubleCost?.list.yearly)}</td>}
      <td className="py-1.5 text-right">{tText(b.gap.t)}</td>
    </tr>
  );
}

function SideRecord({ s, title }: { s: SideResult; title: string }) {
  const w = s.whole;
  const buy = s.side === "buy";
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        <Pill tone={TONE[s.verdict]} dot>
          {PILL[s.verdict]}
        </Pill>
      </div>
      <p className="mt-1 text-sm font-semibold">{VERDICT_WORDS[s.side][s.verdict]}</p>
      <Tiles side={s.side} b={w} />
      <p className="mt-3 text-sm">{s.headline}</p>
      <ul className="mt-3 list-disc space-y-1 pl-4 text-sm">
        <li>
          The registered test: {buy ? "ahead of the average stock" : "behind the average stock"} by at least 2 standard errors in both halves of history{buy ? ", after costs" : ""}. Result: {s.verdict}, because {s.why}.
        </li>
        <li>
          {buy ? "It was ahead of" : "It trailed"} the average stock in {pc(w.ahead, 0)} of months. It swung {pc(w.list.swing, 0)} a year, against {pc(w.average.swing, 0)} for the average stock.
        </li>
        <li>
          About {w.tradesPerYear.toFixed(0)} trades a year. A stock that left the list had been on it a median of {monthsText(w.holding.median)}; a quarter left within {monthsText(w.holding.q25)} and a quarter stayed beyond {monthsText(w.holding.q75)}.
        </li>
        {buy && w.doubleCost && (
          <li>
            At double the cost, 0.20% of every amount traded, it returned {pc(w.doubleCost.list.yearly)} a year and {s.doubleCostClearsBar ? "still cleared" : "did not clear"} the bar. Taxes are not counted.
          </li>
        )}
        {!buy && <li>No cost is taken off this list: it only names the stocks the model ranks lowest, and nobody is assumed to bet against them.</li>}
        {s.placebo && (
          <li>
            Against chance: the same procedure was fitted {s.placebo.draws} times on results shuffled at random. {buy ? `The real list's lead over the average stock was bigger than in ${pc(s.placebo.beaten, 0)} of those runs, where 95% was needed` : `The real list fell further behind the average stock than in ${pc(s.placebo.beaten, 0)} of those runs, which is reported, not tested`}; {s.placebo.cleared === 0 ? "none of them" : `${s.placebo.cleared} of them`} cleared the bar.
          </li>
        )}
      </ul>
      <div className="mt-3 overflow-x-auto">
        <table className="first-frozen w-full min-w-[52rem] text-left font-mono text-xs">
          <thead className="uppercase tracking-wider text-muted">
            <tr>
              <th className="py-1 pr-3 font-sans font-medium">Period</th>
              <th className="py-1 pr-3 font-sans font-medium text-right">A year: list / average</th>
              <th className="py-1 pr-3 font-sans font-medium text-right">{buy ? "Picks that beat it" : "Named that trailed"}</th>
              <th className="py-1 pr-3 font-sans font-medium text-right">Worst fall</th>
              <th className="py-1 pr-3 font-sans font-medium text-right">Swing</th>
              <th className="py-1 pr-3 font-sans font-medium text-right">Months {buy ? "ahead" : "behind"}</th>
              <th className="py-1 pr-3 font-sans font-medium text-right">Trades a year</th>
              <th className="py-1 pr-3 font-sans font-medium text-right">Median time on the list</th>
              {buy && <th className="py-1 pr-3 font-sans font-medium text-right">A year at double cost</th>}
              <th className="py-1 font-sans font-medium text-right">Standard errors</th>
            </tr>
          </thead>
          <tbody>
            <PeriodRow label="Whole history" b={s.whole} buy={buy} />
            <PeriodRow label="Earlier half" b={s.first} buy={buy} />
            <PeriodRow label="Later half" b={s.second} buy={buy} />
            <PeriodRow label="Latest 5 years" b={s.recent} buy={buy} />
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Singles({ r }: { r: PicksResults }) {
  const buyAll = r.buy?.whole.gap.mean ?? null;
  const avoidAll = r.avoid?.whole.gap.mean ?? null;
  return (
    <Fold summary="Each of the nine readings on its own" className="mt-3">
      <p className="text-muted">
        The same procedure, the same rules and costs, fitted on one reading at a time, so it is plain whether combining them adds anything. The gap is a month: the highest-ranked list's lead over the average stock, and how far the lowest-ranked list fell behind it. Two standard errors in both halves are needed to clear the bar.
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-3 font-medium">Reading</th>
              <th className="py-1 pr-3 font-medium text-right">Highest-ranked: gap, std errors by half</th>
              <th className="py-1 font-medium text-right">Lowest-ranked: gap, std errors by half</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {r.singles.map((s) => (
              <tr key={s.id} className="border-t border-border">
                <td className="py-1 pr-3 font-sans">{s.label}</td>
                <td className="py-1 pr-3 text-right">
                  {pc(s.buyGap, 2)}, {tText(s.buyFirstT)} and {tText(s.buySecondT)}
                  {s.buyClears ? " (clears)" : ""}
                </td>
                <td className="py-1 text-right">
                  {pc(s.avoidGap, 2)}, {tText(s.avoidFirstT)} and {tText(s.avoidSecondT)}
                  {s.avoidClears ? " (clears)" : ""}
                </td>
              </tr>
            ))}
            <tr className="border-t border-border font-semibold">
              <td className="py-1 pr-3 font-sans">All nine together</td>
              <td className="py-1 pr-3 text-right">
                {pc(buyAll, 2)}, {r.buy ? `${tText(r.buy.first.gap.t)} and ${tText(r.buy.second.gap.t)}` : "n/a"}
              </td>
              <td className="py-1 text-right">
                {pc(avoidAll, 2)}, {r.avoid ? `${tText(r.avoid.first.gap.t)} and ${tText(r.avoid.second.gap.t)}` : "n/a"}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </Fold>
  );
}

function Weights({ r }: { r: PicksResults }) {
  // One row a year (each January), plus the latest month-end.
  const rows = r.weights.filter((w, k) => w.month.endsWith("-01") || k === r.weights.length - 1);
  return (
    <Fold summary="How the score's weights changed as it was re-fitted" className="mt-3">
      <p className="text-muted">
        Each month-end the score is fitted again on every finished month so far; this is the only way it changes. A weight above zero means a higher reading pointed to a better next month among the stocks seen so far; below zero, a worse one. The size of a weight is small because next month's order among stocks is mostly noise.
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[52rem] text-left font-mono text-xs">
          <thead className="text-muted">
            <tr>
              <th className="py-1 pr-2 font-sans font-medium">Month-end</th>
              {READINGS.map((rd) => (
                <th key={rd.id} className="py-1 pr-2 font-sans font-medium" title={rd.label}>
                  {rd.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.month} className="border-t border-border">
                <td className="py-1 pr-2">{w.month}</td>
                {w.w.map((x, j) => (
                  <td key={READINGS[j].id} className={`py-1 pr-2 ${x >= 0 ? "text-up" : "text-down"}`}>
                    {x >= 0 ? "+" : "−"}
                    {Math.abs(x).toFixed(3)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Fold>
  );
}

/**
 * The picks engine's history record (register 2026-12-02-picks-engine): for the highest-ranked and the
 * lowest-ranked lists, the verdict first, then the return, the hit rate, the share that went the wrong way
 * and the worst fall side by side, with each reading alone and the weights folded away.
 */
export function PicksHistory({ results = picksEngineResults }: { results?: PicksResults }) {
  const r = results;
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-surface p-4">
        <h2 className="text-lg font-semibold">The picks model's record on past data</h2>
        <p className="mt-1 text-sm font-semibold">{VERDICT_WORDS.buy[r.verdicts.buy]}</p>
        <p className="mt-1 text-sm text-muted">
          One fixed procedure, written down before it was run. Each month-end it scores every stock in the site's list (US stocks worth $1 billion or more) from nine readings of its past prices, using weights learned only from earlier months, and names the {PICKS_RULE.slots} highest and the {PICKS_RULE.slots} lowest scores, at most {PICKS_RULE.maxPerSector} from one sector, leaving out stocks under ${PICKS_RULE.minPrice}. A stock stays on a list while its score stays in the top or bottom fifth.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-4 text-sm">
          <li>No model picks only winners. On history, {pc(r.buy?.whole.missRate, 0)} of the highest-ranked picks trailed the average stock over the time they were held, and {pc(r.buy?.whole.lostMoney, 0)} lost money outright.</li>
          {r.verdicts.buy !== "PASS ON HISTORY" && (r.buy?.whole.hitRate ?? 0) > 0.5 && (
            <li>More than half of the highest-ranked picks beat the average stock, yet the list did not pass its test. A count of picks alone does not show an edge: what matters is by how much the list as a whole was ahead, month after month.</li>
          )}
          <li>{r.survivorNote}</li>
          <li>{r.sectorNote}</li>
          <li>This is one rule, the same for every reader. It does not know anyone's circumstances, it is not advice about anyone's money, and the site places no trades.</li>
        </ul>
      </section>

      {r.buy ? <SideRecord s={r.buy} title={`${r.buyHeading}: the record`} /> : <p className="text-sm text-muted">{yearlyBasisHeadline(r.headline.buy)}</p>}
      {r.avoid ? <SideRecord s={r.avoid} title="What the model ranks lowest: the record" /> : <p className="text-sm text-muted">{yearlyBasisHeadline(r.headline.avoid)}</p>}

      <section className="rounded-xl border border-border bg-surface p-4">
        <h3 className="text-base font-semibold">What else was found</h3>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-sm">
          {r.findings.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
        <Singles r={r} />
        <Weights r={r} />
        <Fold summary="How the history test was run" className="mt-3">
          <ul className="list-disc space-y-1 pl-4">
            {r.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
            {r.choices.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Fold>
        <p className="mt-3 text-xs text-muted">
          Test registered {r.registerId.slice(0, 10)} before any fit was run. History: {r.stocks.toLocaleString("en-US")} stocks, {r.from} to {r.to}, halves split at {r.split}; {r.source}. Run {r.generatedAt.slice(0, 10)}. {r.survivorNote} {r.sectorNote}
        </p>
      </section>
    </div>
  );
}
