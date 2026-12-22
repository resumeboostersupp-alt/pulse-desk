import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadAssetContextView, type AssetContext as View } from "@/lib/asset-context.functions";
import { venueGap, type VenueStats } from "@/lib/outside/exchange-stats";
import { BackdropList } from "@/components/backdrop-strip";
import { DarkPoolLine } from "@/components/finra-ats-line";
import type { DayVolume } from "@/lib/outside/finra-ats";
import { useSpotBackup } from "@/lib/use-spot-backup";
import { liveItems, spotFor, type LiveTick } from "@/lib/backdrop";
import { UNTESTED_LINE } from "@/lib/factor-tilt";
import { pythCoinIdFor, pythIdFor } from "@/lib/pyth-feeds";
import { sharedStreamClient } from "@/lib/stream-client";
import type { StreamQuote, StreamSource } from "@/lib/stream-hub";

const num = (x: number | null, quote = "") => (x == null ? "–" : `${quote === "USD" ? "$" : ""}${x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : x >= 1 ? x.toFixed(x >= 100 ? 2 : 3) : x.toPrecision(4)}`);
const big = (x: number | null) => (x == null ? "–" : x >= 1e9 ? `${(x / 1e9).toFixed(2)} billion` : x >= 1e6 ? `${(x / 1e6).toFixed(1)} million` : Math.round(x).toLocaleString("en-US"));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–");
const change = (v: VenueStats) => (v.open ? `${v.last >= v.open ? "+" : ""}${((v.last / v.open - 1) * 100).toFixed(2)}%` : "–");

function Exchanges({ view }: { view: View }) {
  const x = view.exchanges;
  if (!x) return null;
  const venues = [x.coinbase, x.binance].filter((v): v is VenueStats => !!v);
  const gap = venueGap(x);
  const rows: Array<[string, (v: VenueStats) => string]> = [
    ["Last price", (v) => `${num(v.last, v.quote)}${v.quote === "USDT" ? " USDT" : ""}`],
    ["Change, 24 hours", change],
    ["Best bid / ask", (v) => (v.bid && v.ask ? `${num(v.bid, v.quote)} / ${num(v.ask, v.quote)}` : "–")],
    ["High, 24 hours", (v) => num(v.high, v.quote)],
    ["Low, 24 hours", (v) => num(v.low, v.quote)],
    ["Coins traded, 24 hours", (v) => big(v.volume)],
    ["Value traded, 24 hours", (v) => (v.quoteVolume == null ? "–" : `${v.quote === "USD" ? "$" : ""}${big(v.quoteVolume)}${v.quote === "USDT" ? " USDT" : ""}`)],
    ["Coins traded, 30 days", (v) => big(v.volume30d)],
    ["Trades, 24 hours", (v) => big(v.trades)],
    ["Figure from", (v) => when(v.at)],
  ];
  return (
    <div className="mt-3">
      <h3 className="text-sm font-semibold">On the exchanges now</h3>
      {venues.length > 0 && (
        <div className="mt-1 overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="py-1 pr-2 font-normal" />
                {venues.map((v) => (
                  <th key={v.venue} className="py-1 pr-2 text-right font-normal">
                    <a className="underline" href={v.url} target="_blank" rel="noreferrer">
                      {v.venue}
                    </a>{" "}
                    ({v.pair})
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, cell]) => (
                <tr key={label} className="border-t border-border">
                  <td className="py-1 pr-2 text-muted">{label}</td>
                  {venues.map((v) => (
                    <td key={v.venue} className="py-1 pr-2 text-right font-mono">
                      {cell(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {gap != null && (
        <p className="mt-1 text-xs text-muted">
          Binance's price is {Math.abs(gap * 100).toFixed(2)}% {gap >= 0 ? "above" : "below"} Coinbase's. Binance prices in USDT, a coin pegged to the dollar but not exactly a dollar, so a small gap is normal.
        </p>
      )}
      {x.notes.map((n) => (
        <p key={n} className="mt-1 text-xs text-muted">
          {n}
        </p>
      ))}
    </div>
  );
}

/**
 * The newest tick of one streamed symbol from Pyth and from its own venue (Yahoo or Coinbase), kept apart, repainted
 * at most once a second. Watching adds the symbol to the page's one shared stream; nothing else is asked.
 */
function useSidedTicks(source: StreamSource, id: string | null): { pyth: LiveTick | null; venue: LiveTick | null } {
  const [state, setState] = useState<{ pyth: LiveTick | null; venue: LiveTick | null }>({ pyth: null, venue: null });
  useEffect(() => {
    const client = sharedStreamClient();
    setState({ pyth: null, venue: null });
    if (!client || !id) return;
    let next = { pyth: null as LiveTick | null, venue: null as LiveTick | null };
    let timer = 0;
    const take = (q: StreamQuote | null) => {
      if (!q || !(q.price > 0)) return;
      const t = { price: q.price, asOf: q.asOf, source: q.source };
      next = q.source === "pyth" ? { ...next, pyth: t } : { ...next, venue: t };
      if (!timer)
        timer = window.setTimeout(() => {
          timer = 0;
          setState(next);
        }, 1_000);
    };
    take(client.latest(source, id));
    const stop = client.watch(source, id, take);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [source, id]);
  return state;
}

/** The live part of the backdrop: Pyth's price and time, Pyth against Coinbase for a coin, the basis for gold and silver futures. */
function LiveBackdrop({ kind, symbol, streamId, price }: { kind: string; symbol: string; streamId: string; price: number | null | undefined }) {
  const source: StreamSource = kind === "crypto" ? "coinbase" : "yahoo";
  const pythCarries = kind === "crypto" ? pythCoinIdFor(streamId) != null : pythIdFor(streamId) != null;
  const own = useSidedTicks(source, pythCarries ? streamId : null);
  const spotId = kind === "futures" ? spotFor(symbol) : null;
  const spot = useSidedTicks("yahoo", spotId);
  // sources3: Gold-API's spot while Pyth sends none (Pyth Pro has refused the site's key since 2026-12-14).
  const backup = useSpotBackup(spotId != null && !spot.pyth);
  const spotTick = spot.pyth ?? (spotId && backup[spotId] ? backup[spotId] : null);
  const items = liveItems({ kind, symbol, pythCarries, pyth: own.pyth, venue: own.venue, spot: spotTick, spotName: spotId === "XAUUSD=X" ? "gold" : spotId === "XAGUSD=X" ? "silver" : null, future: price != null && price > 0 ? price : null });
  return <BackdropList items={items} />;
}

/** Everything the site's outside sources say about one asset, on its own page. Context only. */
export function AssetContext({ symbol, kind, name, price, id, streamId, closes, volumes, splitDays }: { symbol: string; kind: string; name: string; price: number | null | undefined; id?: string; streamId?: string; /** Stocks and funds: the open chart's daily closes; undefined while the chart loads, null when it has none. */ closes?: Array<[string, number]> | null; /** Stocks and funds: the open chart's daily volumes and split days, for FINRA's week-matched dark-pool share. */ volumes?: DayVolume[] | null; splitDays?: string[] }) {
  const fetchView = useServerFn(loadAssetContextView);
  const [view, setView] = useState<View | null | undefined>(undefined);
  // The price only shapes the question put to the readers; the first usable one is enough, so a ticking price does not re-ask.
  const asked = useRef<string | null>(null);
  // A stock or fund waits for its chart's closes (for its factor tilt); other kinds need none.
  const needsCloses = kind === "equity" || kind === "fund";
  const ready = price != null && price > 0 && (!needsCloses || closes !== undefined);
  useEffect(() => {
    const key = `${kind}:${symbol}`;
    if (!ready || asked.current === key) return;
    asked.current = key;
    let alive = true;
    setView(undefined);
    fetchView({ data: { symbol, kind, name, price: price as number, id: id ?? symbol, closes: needsCloses ? closes ?? null : null } })
      .then((v) => alive && setView(v))
      .catch(() => alive && setView(null));
    return () => {
      alive = false;
      asked.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchView, symbol, kind, name, ready]);

  const empty = view && !view.exchanges && view.reads.length === 0 && view.lines.length === 0 && !view.backdrop?.length;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">What outside sources say</h2>
      {view === undefined && <p className="mt-2 text-sm text-muted">{ready ? "Asking the outside sources…" : "Waiting for a price."}</p>}
      {/* tabs31: the failed state says what failed and when it is asked again (it said only "did not load"). */}
      {view === null && <p className="mt-2 text-sm text-muted">The outside sources did not load: the server sent no answer for {symbol}. They are asked again when this page is next opened; the price and chart above do not depend on them.</p>}
      {empty && <p className="mt-2 text-sm text-muted">None of the site's outside sources has anything on record for this one.</p>}
      {view && <Exchanges view={view} />}
      {view && view.reads.length > 0 && (
        <ul className="mt-3 space-y-2 text-sm">
          {view.reads.map((r) => (
            <li key={`${r.id}|${r.label}`}>
              <span className="font-medium">{r.label}:</span> <span className="font-mono">{r.value}</span>
              <span className="block text-xs text-muted">
                {r.detail}{" "}
                <a className="underline" href={r.url} target="_blank" rel="noreferrer">
                  {r.source}
                </a>
                , {r.asOf ? when(r.asOf) : "the source gives no time for this figure"}.
              </span>
            </li>
          ))}
        </ul>
      )}
      {view && view.lines.length > 0 && (
        <ul className="mt-3 space-y-2 text-sm">
          {view.lines.map((l) => (
            <li key={l.source}>
              {l.text}{" "}
              <a className="text-xs text-muted underline" href={l.url} target="_blank" rel="noreferrer">
                {l.source}
              </a>
            </li>
          ))}
        </ul>
      )}
      {(kind === "equity" || kind === "etf" || kind === "fund") && volumes && volumes.length > 0 && (
        <ul className="mt-3 space-y-2 text-sm">
          <DarkPoolLine symbol={symbol} volumes={volumes} splitDays={splitDays} />
        </ul>
      )}
      <div className="mt-4 border-t border-border pt-3">
        <h3 className="text-sm font-semibold">Backdrop</h3>
        {view === undefined && <p className="mt-1 text-xs text-muted">Reading the kept figures…</p>}
        {view && !view.backdrop?.length && <p className="mt-1 text-xs text-muted">No kept figure bears on this kind of asset yet.</p>}
        {view && view.backdrop?.length > 0 && <BackdropList items={view.backdrop} className="mt-2" />}
        <LiveBackdrop kind={kind} symbol={symbol} streamId={streamId ?? id ?? symbol} price={price} />
        <p className="mt-2 text-xs text-muted">{UNTESTED_LINE} Each line names its source and date; "–" means the site does not have that figure. The live price above stays live.</p>
      </div>
      <p className="mt-3 text-xs text-muted">
        {view?.asked ? `Where a source gives a chance, it is that market's own answer to: "${view.asked}" ` : ""}Facts and other markets' prices, shown as they are. None is used by any rule or ranking here, and none has been tested on this site as a sign of where the price goes. Not advice.
      </p>
    </section>
  );
}
