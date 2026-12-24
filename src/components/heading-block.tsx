// models5 stage B: "Where prices are heading" on a market page. Direction only from a passed test (none passed, so
// "No tested direction reading"); the conformal range with its measured coverage; the expected size of move from the
// swing forecast that passed (stocks); the market state with the range's coverage in that state; and the three inputs
// that moved the size reading most. Says / means / trust for each line.
import { PhoneFold } from "@/components/ui/phone-list";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadHeading, type HeadingView } from "@/lib/heading.functions";
import { m5Ranker, m5Regime, m5Vol } from "@/lib/models5-b-results";
import { NO_DIRECTION } from "@/lib/chance-reading";
import { RANKER_ID, REGIME_ID, STATE_WORDS, VOL_ID, type MarketState } from "@/lib/vol-panel";
import { SURVIVOR_LIMIT } from "@/lib/models5-summary";
import { SaysMeansTrust } from "@/components/models5-scorecard";
import { AssetRangeLine, StockRangeLine } from "@/components/models5-lines";
import { TestLink } from "@/components/ui/site-link";
import { belowBaseline, demotionWords } from "@/lib/leaderboard";

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const in100 = (x: number | null | undefined) => (x == null ? "–" : `${Math.round(x * 100)} in 100`);

/** The direction line: a chance up only for a horizon whose ranker try passed; none did. */
export function directionLine(): { says: string; means: string; trust: string } {
  const tries: Array<{ id: string; verdict: string; net: { mean: number } }> = m5Ranker?.tries ?? [];
  const passed = tries.filter((t) => t.verdict === "passed on survivors");
  if (!tries.length) return { says: `${NO_DIRECTION}.`, means: "The direction test has not been run.", trust: "Nothing to trust yet." };
  if (passed.length) return { says: `${NO_DIRECTION} yet.`, means: `A ranking try passed (${passed.map((t) => t.id).join(", ")}); its chance is shown only after a registered calibration.`, trust: "Survivors only." };
  const worst = Math.min(...tries.map((t) => t.net.mean)), best = Math.max(...tries.map((t) => t.net.mean));
  return {
    says: `${NO_DIRECTION}.`,
    means: `None of ${tries.length} ranking models (two kinds, 5 and 20 sessions) picked stocks whose top tenth beat the bottom tenth after trading costs: the gap was ${pct(worst)} to ${pct(best)} per holding period.`,
    trust: "Tested on five years of US stocks listed today, with models refitted monthly on earlier data only. Published as it came out.",
  };
}

/** How often the stock range held on history on days in this market state, per horizon. */
function stateCoverage(state: MarketState): string | null {
  const hs: Array<{ h: number; cells: Record<string, { held80: number; n: number }> }> = m5Regime?.horizons ?? [];
  const parts = hs.filter((h) => h.cells?.[state]).map((h) => `${in100(h.cells[state].held80)} at ${h.h} sessions (${h.cells[state].n.toLocaleString("en-US")} cases)`);
  return parts.length ? `On history the stock range held ${parts.join(" and ")} on ${state} days.` : null;
}

export function HeadingBlock({ symbol, market, className = "", rangeAbove = false }: { symbol?: string; market?: string; className?: string; /** The page already leads with the range (nextlevel bet 9): say so here instead of drawing it twice. */ rangeAbove?: boolean }) {
  const load = useServerFn(loadHeading);
  const [v, setV] = useState<HeadingView | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    load({ data: { symbol: symbol ?? null } }).then((x) => live && setV(x)).catch(() => live && setV(null));
    return () => { live = false; };
  }, [load, symbol]);
  const dir = directionLine();
  const h = v?.heading ?? null;
  const regime = v?.regime ?? null;
  const fwd = v?.record?.vol ?? [];
  const V = (n: number) => m5Vol?.horizons?.find((x: { h: number }) => x.h === n);
  return (
    <section className={`rounded-lg border border-border bg-surface px-3 py-2 ${className}`} data-testid="heading-block">
      <h3 className="text-sm font-semibold">Where prices are heading</h3>
      <div className="mt-2 space-y-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted">Direction<span className="normal-case tracking-normal sm:hidden">: {dir.says}</span></p>
          {/* tabs39: on a phone the answer stays in view (no tested direction) and why opens with one tap, as the market
              state does below; the block was 1,038 px of markets:stock@phone (live check 51528287152). */}
          <PhoneFold holds="why, and the test behind it"><SaysMeansTrust says={dir.says} means={dir.means} trust={dir.trust} /></PhoneFold>
          <p className="text-xs text-muted"><TestLink id={RANKER_ID}>The ranking test</TestLink></p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wider text-muted">Range</p>
          {rangeAbove ? <p className="text-sm text-muted">Shown at the top of this page, under the price.</p> : symbol ? <StockRangeLine symbol={symbol} /> : market ? <AssetRangeLine market={market} /> : null}
        </div>
        {symbol && (
          <div>
            <p className="text-xs uppercase tracking-wider text-muted">Expected size of move</p>
            {v === undefined ? (
              <p className="text-sm text-muted">Reading the swing…</p>
            ) : h?.size && h.model ? (
              <>
                <SaysMeansTrust
                  says={`A typical move from ${h.day}'s close: about ${pct(h.size.h5.move)} either way over 5 sessions, ${pct(h.size.h20.move)} over 20.`}
                  means={`Roughly two moves in three stay inside that size; it says how far, not which way. The plain swing the range is built on says ${pct(h.size.h5.ewma)} and ${pct(h.size.h20.ewma)}.${h.earningsInWindow.h20 ? " An earnings report falls inside the 20-session window." : ""}`}
                  trust={`On five years of US stocks this forecast's error score was ${V(5) && V(5).qlikeEwma ? Math.round((1 - V(5).tries[h.model.tryId].qlike / V(5).qlikeEwma) * 100) : "–"}% lower than the plain swing's at 5 sessions and ${V(20) && V(20).qlikeEwma ? Math.round((1 - V(20).tries[h.model.tryId].qlike / V(20).qlikeEwma) * 100) : "–"}% lower at 20, in both halves and in earnings windows. ${SURVIVOR_LIMIT}`}
                />
                {h.top.length > 0 && <p className="mt-1 text-xs text-muted">Moved this reading most: {h.top.map((t) => `${t.words} (${t.push})`).join("; ")}.</p>}
                {fwd.some((f) => belowBaseline(f.verdict)) && <p className="text-xs text-warn">{demotionWords("The expected size of move", Math.min(...fwd.map((f) => f.n)), "the plain recent swing")}</p>}
                <p className="text-xs text-muted">{fwd.length ? fwd.map((f) => f.line).join(" ") : "Live record: written from today; nothing graded yet."} <TestLink id={VOL_ID}>The swing test</TestLink></p>
              </>
            ) : (
              <p className="text-sm text-muted">{h?.why ?? "The swing could not be read right now."}</p>
            )}
          </div>
        )}
        <div>
          <p className="text-xs uppercase tracking-wider text-muted">Market state{regime ? <span className="normal-case tracking-normal sm:hidden">: {regime.state} as of {regime.day}</span> : null}</p>
          {/* tabs28: the state's own word stays in view on a phone; what it means and its record open with one tap. */}
          {regime ? (
            <PhoneFold holds="what the market state means and its record"><SaysMeansTrust
              says={`${regime.state[0].toUpperCase()}${regime.state.slice(1)} as of ${regime.day}.`}
              means={`${STATE_WORDS[regime.state]} The label sets nothing about direction; it says what kind of week the range is being used in.`}
              trust={`${stateCoverage(regime.state) ?? ""} The label is fixed in advance from the market fund's swing and the share of ${regime.stocks.toLocaleString("en-US")} stored stocks above their 50-session average.`}
            /></PhoneFold>
          ) : (
            <p className="text-sm text-muted">{v === undefined ? "Reading the market state…" : "The market state has not been read yet (it is written by the range record step)."}</p>
          )}
          <p className="text-xs text-muted"><TestLink id={REGIME_ID}>The market-state test</TestLink></p>
        </div>
      </div>
    </section>
  );
}
