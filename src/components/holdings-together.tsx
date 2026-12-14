import { nyToday } from "@/lib/game-day";
import { useMemo } from "react";
import type { Series } from "@/lib/market.functions";
import type { Holding } from "@/lib/holdings";
import { togetherRead, type DayBar, type PairRead } from "@/lib/together";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Pill } from "@/components/ui/pill";
import { Fold } from "@/components/ui/fold";

const r2 = (x: number) => x.toFixed(2).replace("-", "−");

/** The whole-record figure with its decades beside it, as one compact cell. */
function PairCell({ pair }: { pair: PairRead }) {
  return (
    <li className="min-w-0 rounded-lg border border-border bg-bg px-3 py-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="min-w-0 truncate font-mono text-sm font-semibold">
          {pair.a} <span className="font-sans font-normal text-muted">and</span> {pair.b}
        </p>
        <p className="shrink-0 font-mono text-lg">{r2(pair.rho)}</p>
      </div>
      <p className="text-xs text-muted">
        {pair.sentence} ({pair.bands}{pair.layerNote ? `; ${pair.layerNote}` : ""})
      </p>
      {pair.decades && <p className="mt-1 text-xs text-muted">{pair.decades.sentence}</p>}
    </li>
  );
}

function PairDetail({ pair }: { pair: PairRead }) {
  return (
    <li className="space-y-1">
      <p className="font-mono text-sm font-semibold text-fg">{pair.a} and {pair.b}</p>
      <p>
        {pair.sentence} <span className="text-xs">({pair.bands}{pair.layerNote ? `; ${pair.layerNote}` : ""})</span>
      </p>
      {pair.decades && <p>{pair.decades.sentence}</p>}
      <p>
        {pair.stress.sentence} <span className="text-xs">({pair.stress.forbesRigobon}; {pair.stress.bandWarning})</span>
      </p>
    </li>
  );
}

/**
 * "How your holdings move together": a description of how the held markets have moved with each other, from the
 * registered record, plus the tested quarterly estimate where both funds' prices are on the page. Not a forecast of
 * direction and not advice. Nothing renders with no holdings.
 */
export function HoldingsTogether({ holdings, series }: { holdings: Holding[]; series: Record<string, Series> }) {
  const today = nyToday(Date.now());
  const bars = useMemo(() => {
    const out: Record<string, DayBar[]> = {};
    for (const h of holdings) {
      const s = series[h.id];
      if (s?.bars?.length) out[h.symbol] = s.bars;
    }
    return out;
  }, [holdings, series]);
  const read = useMemo(
    () => togetherRead(holdings.map((h) => ({ symbol: h.symbol, kind: h.kind, name: h.name })), today, bars),
    [holdings, today, bars],
  );
  if (!read) return null;

  const { headline, single } = read;
  const shownPairs = single ? [single] : read.pairs;
  const estimates = shownPairs.filter((p) => p.estimate);
  const first = estimates[0]?.estimate;
  const notes = read.holdings.map((h) => h.mapping.note).filter((n): n is string => !!n);
  const perHolding = read.holdings.filter((h) => h.vsUS || h.downWeeks || h.falls);
  const stressed = read.stressState.includes(": stressed");

  let title: string;
  if (headline) title = headline.most;
  else if (single) title = `${single.a} and US large stocks`;
  else if (read.singleNote) title = read.singleNote;
  else title = "The record has no pair among what you hold";
  const headDecades = headline?.mostPair.decades ?? (single ? single.decades : null);
  const leastDecades = headline?.leastPair?.decades;

  return (
    <Panel label="How your holdings move together">
      <PanelHeader eyebrow="How your holdings move together" title={title} aside={<Pill tone={stressed ? "accent" : "muted"} dot>{stressed ? "Stressed" : "Calm"}</Pill>}>
        {single && !headline && (
          <p>
            {single.sentence} <span className="text-xs">({single.bands}{single.layerNote ? `; ${single.layerNote}` : ""})</span>
          </p>
        )}
        {headDecades && <p>{headDecades.sentence}</p>}
        {headline?.least && <p className="mt-1">{headline.least}</p>}
        {leastDecades && <p>{leastDecades.sentence}</p>}
      </PanelHeader>

      <div className="space-y-3 px-4 py-3 sm:px-5">
        <p className="text-sm text-muted">
          How these have moved in the past: a correlation of weekly returns, where 1 is in lockstep, 0 is unrelated and below 0 is opposite. {read.stressState}
        </p>
        {read.pairs.length > 0 && (
          <ul className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            {read.pairs.map((pair) => (
              <PairCell key={`${pair.a}-${pair.b}`} pair={pair} />
            ))}
          </ul>
        )}
        {(notes.length > 0 || read.sameClass.length > 0 || read.notInRecord.length > 0) && (
          <ul className="space-y-1 text-xs text-muted">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
            {read.sameClass.map((s) => (
              <li key={`${s.a}-${s.b}`}>{s.a} and {s.b} are both read as {s.className}, so the record has no figure between them.</li>
            ))}
            {read.notInRecord.length > 0 && <li>Not in the record: {read.notInRecord.join(", ")}.</li>}
          </ul>
        )}
      </div>

      <div className="divide-y divide-border border-t border-border">
        {shownPairs.length > 0 && (
          <Fold summary="Each pair in full" hint={`${shownPairs.length} pair${shownPairs.length === 1 ? "" : "s"}, calm and stressed weeks`}>
            <ul className="space-y-3 text-muted">
              {shownPairs.map((pair) => (
                <PairDetail key={`${pair.a}-${pair.b}`} pair={pair} />
              ))}
            </ul>
          </Fold>
        )}

        {first && (
          <Fold summary="Estimate for this quarter" hint="half last quarter, half the long-run figure">
            <div className="space-y-2 text-muted">
              <ul className="space-y-1.5">
                {estimates.map((pair) => (
                  <li key={`${pair.a}-${pair.b}`}>
                    <span className="font-mono text-fg">{pair.a} and {pair.b}</span>: {pair.estimate!.sentence}
                  </li>
                ))}
              </ul>
              <p className="text-xs">
                Correlation of daily returns, {first.testedLabel}. Test result: {first.verdict} (one-sided p {first.pOneSided == null ? "not given" : first.pOneSided.toPrecision(2)}). Computed from the closing prices on this page. {first.disclosure} (register {read.registerIds.estimate})
              </p>
            </div>
          </Fold>
        )}

        {perHolding.length > 0 && (
          <Fold summary="Each holding against US stocks" hint="bad weeks and falls">
            <ul className="space-y-3 text-muted">
              {perHolding.map((h) => (
                <li key={h.mapping.symbol} className="space-y-1">
                  <p className="font-mono text-sm font-semibold text-fg">{h.mapping.symbol}</p>
                  {h.vsUS && (
                    <p>
                      {h.vsUS.sentence} <span className="text-xs">({h.vsUS.bands}{h.vsUS.layerNote ? `; ${h.vsUS.layerNote}` : ""})</span>
                    </p>
                  )}
                  {h.vsUS?.decades && <p className="text-xs">{h.vsUS.decades.sentence}</p>}
                  {h.downWeeks && <p>{h.downWeeks.sentence}</p>}
                  {h.falls && <p>{h.falls.sentence}</p>}
                </li>
              ))}
            </ul>
          </Fold>
        )}
      </div>

      <p className="border-t border-border px-4 py-2 text-xs text-muted sm:px-5">
        A description of how these markets have moved (register {read.registerIds.record}), not a forecast of direction and not advice.
      </p>
    </Panel>
  );
}
