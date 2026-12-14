// The context line under each Today's 10 row (u10explode2 stage b): the small-company deals tab's stored filings for the
// name in the last 30 days and its place on the tightest-Bollinger list. Facts, not tested signals for these lists:
// neither moves a row's rank. One read per list (store only).
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadTodayContext, type ContextLoad } from "@/lib/today-context.functions";
import { DEAL_DAYS, bbWords, dealsWords, type Context } from "@/lib/today-context";
import { shareRead } from "@/lib/share-read";

export type ContextRead = { ctx: (symbol: string) => Context | null; kept: number; ready: boolean };

export function useTodayContext(symbols: readonly string[]): ContextRead {
  const ask = useServerFn(loadTodayContext);
  const key = symbols.join(",");
  const [load, setLoad] = useState<ContextLoad | null>(null);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    shareRead(`today-context:${key}`, () => ask({ data: { symbols: key.split(",") } }))
      .then((l) => alive && setLoad(l))
      .catch(() => alive && setLoad({ view: null, unavailable: "The database did not answer." }));
    return () => {
      alive = false;
    };
  }, [ask, key]);
  const rows = load?.view?.rows ?? null;
  return { ctx: (s) => rows?.[s.toUpperCase()] ?? null, kept: load?.view?.bbKept ?? 0, ready: !!rows };
}

export function TodayContextLine({ c, price, kept }: { c: Context | null; price: number | null; kept: number }) {
  if (!c) return null;
  const deals = dealsWords(c.deals);
  return (
    <p className="mt-0.5 text-xs text-muted sm:ml-9" data-testid="today-row-context" title="Facts for context. Neither is a tested signal for this list, and neither changes the order.">
      <span className="font-semibold text-fg">Also on file: </span>
      {deals ? `deal filings in the last ${DEAL_DAYS} days: ${deals}` : `no deal filing stored in the last ${DEAL_DAYS} days`}
      {" · "}
      {bbWords(c.bb, price, kept)}.
    </p>
  );
}
