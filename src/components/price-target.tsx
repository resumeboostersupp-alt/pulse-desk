import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { loadPriceTargetView, type PriceTargetView } from "@/lib/price-target.functions";
import { money, monthWords, reasons, TARGET_CAVEATS } from "@/lib/price-target";
import { priceTargetResults as R } from "@/lib/price-target-results";
import { wordIs } from "@/lib/verdict-words";
import { RuleFlagLines } from "@/components/rule-sweep";
import { sharedPageRead } from "@/lib/shared-read";

const pc = (x: number) => `${Math.round(x * 100)}%`;

/** One stock's 12-month target and ranges with the reasons, and analysts' average target beside it (register 2026-12-02-price-target-12m). */
export function PriceTarget({ symbol, price }: { symbol: string; price?: number | null }) {
  const fetchView = useServerFn(loadPriceTargetView);
  const [view, setView] = useState<PriceTargetView | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setView(undefined);
    // tabs22: one read shared with the chart's range band (shared-read.ts).
    sharedPageRead(`price-target:${symbol}`, () => fetchView({ data: { symbol } }))
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
    };
  }, [fetchView, symbol]);

  const passed = wordIs(R.verdict, "passFail", "PASS");
  const own = passed ? view?.own ?? null : null;
  const analyst = view?.analyst ?? null;
  const now = price != null && price > 0 ? price : view?.price ?? null;
  const half = (R.halves[0].in50 + R.halves[1].in50) / 2;
  const wide = (R.halves[0].in80 + R.halves[1].in80) / 2;
  const n = analyst ? analyst.buy + analyst.hold + analyst.sell : 0;

  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Price target, 12 months</h2>
        <Pill tone={passed ? "accent" : "muted"}>{passed ? "Range tested" : "Range failed its test"}</Pill>
      </div>
      {view === undefined && <p className="mt-2 text-sm text-muted">Working out the range…</p>}
      {view === null && <p className="mt-2 text-sm text-muted">The target did not load.</p>}
      {view && !passed && <p className="mt-2 text-sm">This site shows no range of its own: the 12-month range failed its test ({R.why}).</p>}
      {view && passed && !own && <p className="mt-2 text-sm text-muted">{view.ownNote}</p>}
      {own && (
        <>
          <p className="mt-2 text-sm">
            This site's target for the end of {monthWords(own.forMonth)}: <span className="font-mono text-xl font-semibold">{money(own.target)}</span>
          </p>
          <ul className="mt-2 space-y-1 text-sm">
            <li>
              Likely range, about 5 times in 10: <span className="font-mono">{money(own.r50[0])}</span> to <span className="font-mono">{money(own.r50[1])}</span>
            </li>
            <li>
              Wider range, about 8 times in 10: <span className="font-mono">{money(own.r80[0])}</span> to <span className="font-mono">{money(own.r80[1])}</span>
            </li>
          </ul>
          <p className="mt-2 text-xs text-muted">
            A single number is rarely right: on history the target missed the price a year later by {pc(R.miss.median)} at the median. The ranges are the part that was tested. The narrower one held {pc(half)} of the time and the wider one {pc(wide)}. Set at the {monthWords(own.setAt)} month-end close of {money(own.setClose)} (payouts folded in) and not redrawn until the next month-end.
          </p>
        </>
      )}
      {view && (
        <p className="mt-3 text-sm">
          {analyst ? (
            <>
              Analysts' average target: <span className="font-mono font-semibold">{money(analyst.mean)}</span>
              {analyst.low != null && analyst.high != null && <> (lowest {money(analyst.low)}, highest {money(analyst.high)})</>}
              {n > 0 && <>, from {n} analysts</>}
              {now != null && <>; that is {pc(Math.abs(analyst.mean / now - 1))} {analyst.mean >= now ? "above" : "below"} today's price</>}. Source: Nasdaq, read {analyst.readAt.slice(0, 10)}. This is what analysts say, not this site's view, and it is untested here; each one read is stored so it can be graded in a year.
            </>
          ) : (
            <span className="text-muted">{view.analystNote}</span>
          )}
        </p>
      )}
      {own && (
        <Fold summary="Why this target" hint="the reasons and how accurate it has been" className="mt-3" inset>
          <ul className="list-disc space-y-2 pl-5">
            {reasons(own, analyst, now).map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">{R.headline} Register entry {R.registerId}.</p>
        </Fold>
      )}
      {view !== undefined && <RuleFlagLines rules={view?.rules} />}
      <div className="mt-3 space-y-1 text-xs text-muted">
        {TARGET_CAVEATS.map((c) => (
          <p key={c}>{c}</p>
        ))}
      </div>
    </section>
  );
}
