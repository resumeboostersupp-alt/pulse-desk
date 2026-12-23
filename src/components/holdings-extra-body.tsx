import { Fold } from "@/components/ui/fold";
import { fmtSignedPct } from "@/components/ui/format";
import { WideTable } from "@/components/ui/wide-table";
import { useEffect, useMemo, useState } from "react";
import { PriceAt } from "@/components/ui/price-at";
import { priceAge } from "@/lib/feed-freshness";
import { useServerFn } from "@tanstack/react-start";
import { loadHoldingsExtra, type HoldingsExtra as Extra } from "@/lib/holdings-extra.functions";
import { positionRows } from "@/lib/holdings-extra";
import type { Quote } from "@/lib/market.functions";
import { StockFactsFor } from "@/components/stock-facts";
import { ReadAt } from "@/components/ui/read-at";

type HoldingLike = { id: string; symbol: string; name: string; kind: string; paid: number; since?: string };

const price = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 0 }) : x >= 1 ? x.toFixed(2) : x.toPrecision(3));
const pct = (x: number | null | undefined, d = 1) => (x == null || !Number.isFinite(x) ? "–" : fmtSignedPct(x, d));
const share = (x: number) => (Number.isFinite(x) ? `${Math.round(x * 100)}%` : "–");
const tone = (x: number | null | undefined) => (x == null ? "" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");
const dayText = (d: string | null) => {
  if (!d) return "–";
  const t = Date.parse(`${d}T12:00:00Z`);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "–";
};
const isStock = (h: HoldingLike) => h.kind === "equity";

/**
 * Under the Holdings list: what the site already has on each holding, read from its own store. Facts beside a
 * holding, not advice; nothing here changes a prediction, pick or ranking.
 */
export function HoldingsExtra({ holdings, board }: { holdings: HoldingLike[]; board: Quote[] }) {
  const fetchExtra = useServerFn(loadHoldingsExtra);
  const stocks = useMemo(() => [...new Set(holdings.filter(isStock).map((h) => h.symbol.toUpperCase()))].sort(), [holdings]);
  const key = stocks.join(",");
  const [extra, setExtra] = useState<Extra | null | undefined>(undefined);
  useEffect(() => {
    if (!key) {
      setExtra(null);
      return;
    }
    let alive = true;
    const read = () =>
      fetchExtra({ data: { symbols: key.split(",") } })
        .then((v) => alive && setExtra(v))
        .catch(() => alive && setExtra((old) => old ?? null));
    read();
    const t = setInterval(read, 5 * 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [fetchExtra, key]);
  // dataaudit9 stage B: splits the site holds for each stock, so "since paid" survives a split.
  const rows = useMemo(() => positionRows(holdings, board.map((q) => ({ id: q.id, price: q.price })), (sym) => extra?.rows[sym]?.splits), [holdings, board, extra]);
  // The held quote that is most behind its own market's hours (feed audit 2026-12-05): a trade time is not a read
  // time, so it is judged with the market's hours, not as "read N ago" (which went red every weekend).
  const boardAt = useMemo(() => {
    const held = board.filter((q) => holdings.some((h) => h.id === q.id) && q.asOf != null && Number.isFinite(q.asOf) && q.asOf > 0);
    if (!held.length) return null;
    const now = Date.now();
    const rank = { late: 0, recent: 1, closed: 2, live: 3, unknown: 4 } as const;
    const worst = [...held].sort((a, b) => rank[priceAge(a.asOf, a.kind, now).state] - rank[priceAge(b.asOf, b.kind, now).state] || (a.asOf as number) - (b.asOf as number))[0];
    return { asOf: worst.asOf as number, kind: worst.kind };
  }, [board, holdings]);

  if (!holdings.length) return <HoldingsExample />;

  const priced = rows.filter((r) => r.price != null).length;
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">What the site has on your holdings</h2>
        <span className="flex gap-3">
          {boardAt && <span className="text-xs text-muted">Prices (Yahoo, Coinbase): <PriceAt asOf={boardAt.asOf} kind={boardAt.kind} /></span>}
          {extra && <span className="text-xs text-muted">Stored facts: <ReadAt at={extra.at} every="5 min" /></span>}
        </span>
      </div>
      <p className="mt-2 text-sm">
        {holdings.length} holding{holdings.length === 1 ? "" : "s"}, {priced} with a price on the site's board now.
      </p>
      <Fold summary="How this works" hint="shares, sources and limits" className="mt-2" inset>
      <p className="text-sm text-muted">
        Holdings here are kept as a price paid without a quantity, so a total value and each holding's share of the money cannot be worked out; the share shown is by count (each holding counts once), and the largest position is {share(holdings.length ? 1 / holdings.length : NaN)} of the list by count.
      </p>
      <p className="mt-2 text-xs text-muted">
        Prices from the site's board (Yahoo). Earnings dates are what Nasdaq gave when the stock's earnings were last read on this site; a "–" means none is stored yet (opening the stock's page reads it). The beat chance is the share of past reports beaten by companies with the same record, written by the site's earnings-beat rule. Facts beside a holding are context, not advice, and none changes a prediction or pick.
      </p>
      </Fold>
      {extra === undefined && stocks.length > 0 && <p className="mt-2 text-sm text-muted">Reading the site's stored facts…</p>}
      {extra === null && stocks.length > 0 && <p className="mt-2 text-sm text-muted">The stored facts did not load; prices and shares below are still current.</p>}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted">
              <th className="py-1.5 pr-3 font-medium">Holding</th>
              <th className="py-1.5 pr-3 text-right font-medium">Paid</th>
              <th className="py-1.5 pr-3 text-right font-medium">Now</th>
              <th className="py-1.5 pr-3 text-right font-medium">Since paid</th>
              <th className="py-1.5 pr-3 text-right font-medium">Share (count)</th>
              <th className="py-1.5 pr-3 font-medium">Next earnings</th>
              <th className="py-1.5 font-medium">Beat chance</th>
            </tr>
          </thead>
          <tbody>
            {holdings.map((h, i) => {
              const r = rows[i];
              const x = isStock(h) ? extra?.rows[h.symbol.toUpperCase()] : undefined;
              return (
                <tr key={h.id} className="border-b border-border/60 align-top">
                  <td className="py-2 pr-3">
                    <div className="font-medium">{h.symbol} <span className="font-normal text-muted">{h.name}</span></div>
                    {isStock(h) && <StockFactsFor symbol={h.symbol} className="mt-1 text-xs" />}
                    {x?.lists && <p className="mt-1 text-xs text-muted">Site lists: {x.lists}</p>}
                  </td>
                  <td className="py-2 pr-3 text-right font-mono">{price(h.paid)}</td>
                  <td className="py-2 pr-3 text-right font-mono">{price(r?.price)}</td>
                  <td className={`py-2 pr-3 text-right font-mono ${tone(r?.sincePaid)}`}>{pct(r?.sincePaid)}</td>
                  <td className="py-2 pr-3 text-right font-mono">{share(r?.countShare ?? NaN)}</td>
                  <td className="py-2 pr-3 text-xs">
                    {!isStock(h) ? "–" : x?.earnings ? (
                      <>
                        {dayText(x.earnings.date)}
                        {x.earnings.timing ? `, ${x.earnings.timing}` : ""}
                        <div className="text-muted">Nasdaq, <ReadAt at={x.earnings.readAt} every="1 day" /></div>
                      </>
                    ) : (
                      "–"
                    )}
                  </td>
                  <td className="py-2 text-xs">
                    {x?.beat ? (
                      <>
                        {Math.round(x.beat.chance * 100)}%{x.beat.forQuarter ? ` for ${x.beat.forQuarter}` : ""}
                        <div className="text-muted">site's earnings-beat rule{extra?.beatVerdict ? ` (history test: ${extra.beatVerdict})` : ""}, <ReadAt at={x.beat.madeAt} every="1 day" /></div>
                      </>
                    ) : (
                      "–"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** With nothing entered: what entering holdings shows, and an example layout with made-up figures. */
function HoldingsExample() {
  return (
    <section className="mt-4 rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">What this section shows</h2>
      <p className="mt-2 text-sm">Add a holding above and this section lists, for each one, its price now against the price you paid, its share of your list, the site's stored facts on the stock (trading halts, short selling, analysts and insiders, options), its next earnings date and the site's beat chance, and any of the site's own lists that name it.</p>
      <p className="mt-1 text-sm text-muted">Holdings stay in this browser only. Below is an example layout; every figure in it is made up.</p>
      <WideTable className="mt-3 overflow-x-auto text-muted grayscale" ariaLabel="Example layout with made-up figures">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted">
              <th className="py-1.5 pr-3 font-medium">Holding (example)</th>
              <th className="py-1.5 pr-3 text-right font-medium">Paid</th>
              <th className="py-1.5 pr-3 text-right font-medium">Now</th>
              <th className="py-1.5 pr-3 text-right font-medium">Since paid</th>
              <th className="py-1.5 pr-3 text-right font-medium">Share (count)</th>
              <th className="py-1.5 font-medium">Next earnings</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["EXMPL", "Example Corp", "100.00", "112.00", "+12.0%", "50%", "example date, after the close"],
              ["SMPL", "Sample Inc", "40.00", "38.00", "-5.0%", "50%", "example date, before the open"],
            ].map(([s, n, p, now, ch, sh, e]) => (
              <tr key={s} className="border-b border-border/60">
                <td className="py-2 pr-3"><span className="font-medium">{s}</span> <span className="text-muted">{n} (example)</span></td>
                <td className="py-2 pr-3 text-right font-mono">{p}</td>
                <td className="py-2 pr-3 text-right font-mono">{now}</td>
                <td className="py-2 pr-3 text-right font-mono">{ch}</td>
                <td className="py-2 pr-3 text-right font-mono">{sh}</td>
                <td className="py-2 text-xs">{e}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </WideTable>
    </section>
  );
}
