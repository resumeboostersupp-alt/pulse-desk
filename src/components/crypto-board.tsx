import { useEffect, useMemo, useState } from "react";
import { WideTable } from "@/components/ui/wide-table";
import { useServerFn } from "@tanstack/react-start";
import { loadExchangeBoard, type BoardRow, type ExchangeBoard } from "@/lib/exchange-board.functions";
import { nyTime } from "@/lib/feed-freshness";
import { SectorHeatmap } from "@/components/crypto-dev";
import { moversOf as moversFrom, PEGGED } from "@/lib/markets-lead";
import { fmtPct } from "@/components/ui/format";
import { ReadAt } from "@/components/ui/read-at";

const moversOf = (rows: readonly BoardRow[]) => moversFrom(rows, move);

const usd = (x: number | null | undefined) => {
  if (x == null) return "–";
  if (x < 0.01) return `$${x.toPrecision(3)}`;
  const d = x >= 1000 ? 0 : x >= 1 ? 2 : 4;
  return `$${x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
};
const big = (x: number | null | undefined) => (x == null ? "–" : x >= 1e9 ? `$${(x / 1e9).toFixed(2)}B` : x >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : `$${Math.round(x).toLocaleString("en-US")}`);
const pct = (x: number | null | undefined, d = 2) => (x == null ? "–" : fmtPct(x, d));
const tone = (x: number | null | undefined) => (x == null ? "" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");

type Sort = "traded" | "up" | "down" | "swing" | "name";
const SORTS: Array<[Sort, string]> = [["traded", "Most traded"], ["up", "Biggest rise"], ["down", "Biggest fall"], ["swing", "Widest day's swing"], ["name", "A to Z"]];
const move = (r: BoardRow) => r.changeCoinbase;
const STEP = 50;
/** Every coin Coinbase trades against the dollar. Facts from the exchange; not a forecast. */
export function CryptoBoard() {
  const fetchBoard = useServerFn(loadExchangeBoard);
  const [board, setBoard] = useState<ExchangeBoard | null | undefined>(undefined);
  const [sort, setSort] = useState<Sort>("traded");
  const [showPegged, setShowPegged] = useState(false);
  const [find, setFind] = useState("");
  const [shown, setShown] = useState(STEP);
  useEffect(() => {
    let alive = true;
    // A failed re-read keeps the figures already on screen: the table never blanks.
    const read = () =>
      fetchBoard()
        .then((v) => alive && setBoard((old) => v ?? old ?? null))
        .catch(() => alive && setBoard((old) => old ?? null));
    read();
    const t = setInterval(read, 120_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [fetchBoard]);
  const rows = useMemo(() => {
    const q = find.trim().toUpperCase();
    const list = (board?.rows ?? []).filter((r) => !q || r.coin.includes(q)).filter((r) => showPegged || q || !PEGGED.has(r.coin));
    const by: Record<Sort, (a: BoardRow, b: BoardRow) => number> = {
      traded: (a, b) => (b.traded ?? 0) - (a.traded ?? 0),
      up: (a, b) => (move(b) ?? -Infinity) - (move(a) ?? -Infinity),
      down: (a, b) => (move(a) ?? Infinity) - (move(b) ?? Infinity),
      // tabs7: the widest 24-hour swing first (high over low); a row without one last.
      swing: (a, b) => (b.swing ?? -Infinity) - (a.swing ?? -Infinity),
      name: (a, b) => a.coin.localeCompare(b.coin),
    };
    return [...list].sort(by[sort]);
  }, [board, sort, find, showPegged]);
  const pegged = (board?.rows ?? []).filter((r) => PEGGED.has(r.coin)).length;
  const movers = useMemo(() => moversOf(board?.rows ?? []), [board]);
  const heat = useMemo(() => (board?.rows ?? []).map((r) => ({ coin: r.coin, change: move(r), traded: r.traded ?? null })), [board]);
  const chip = (on: boolean) => `rounded-full border px-2.5 py-0.5 text-xs ${on ? "border-primary text-primary" : "border-border text-muted hover:text-fg"}`;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Every coin on Coinbase</h2>
        {board && <ReadAt at={board.at} every="2 min" from="live-price" />}
      </div>
      {board === undefined && <p className="mt-2 min-h-[100dvh] text-sm text-muted">Reading Coinbase…</p>}
      {board === null && <p className="mt-2 text-sm text-muted">The exchange figures did not load.</p>}
      {board && board.rows.length === 0 && <p className="mt-2 text-sm text-muted">Coinbase gave no figures just now.</p>}
      {board && board.rows.length > 0 && (
        <>
          <p className="mt-2 rounded-lg border border-border bg-bg px-3 py-2 text-sm">
            <span className="mr-2 inline-block rounded-full border border-border px-2 py-0.5 text-xs text-muted">Not a forecast</span>
            Up or down? This table shows what already happened in the last 24 hours. No test on this site has shown that any of these figures tells you where a coin goes next.
          </p>
          <SectorHeatmap rows={heat} at={board.at} />
          <p className="mt-3 text-sm">
            {board.rows.length} coins traded against the dollar on Coinbase in the last 24 hours, <span className="font-mono">{big(board.totals.coinbase)}</span> in all.
          </p>
          {(movers.up || movers.down) && (
            <p className="mt-2 text-sm">
              Biggest 24-hour moves among the {movers.counted} coins with $1 million or more traded:{" "}
              {movers.up && <><span className="font-mono">{movers.up.coin}</span> <span className={`font-mono ${tone(move(movers.up))}`}>{pct(move(movers.up), 1)}</span></>}
              {movers.up && movers.down ? "; " : ""}
              {movers.down && <><span className="font-mono">{movers.down.coin}</span> <span className={`font-mono ${tone(move(movers.down))}`}>{pct(move(movers.down), 1)}</span></>}
              . <span className="text-xs text-muted">On Coinbase; read {nyTime(Date.parse(board.at))}.</span>
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input value={find} onChange={(e) => { setFind(e.target.value); setShown(STEP); }} placeholder="Find a coin, e.g. SOL" aria-label="Find a coin" className="w-44 rounded-md border border-border bg-bg px-2 py-1 text-sm" />
            {SORTS.map(([k, label]) => (
              <button key={k} type="button" className={chip(sort === k)} onClick={() => { setSort(k); setShown(STEP); }}>{label}</button>
            ))}
            {pegged > 0 && (
              <button type="button" className={chip(showPegged)} aria-pressed={showPegged} onClick={() => { setShowPegged((on) => !on); setShown(STEP); }} title="Dollar, euro and pound coins and gold tokens, which are meant to hold a fixed price">
                {showPegged ? "Hide" : "Show"} {pegged} fixed-price coins
              </button>
            )}
            <span className="text-xs text-muted">Showing {Math.min(shown, rows.length)} of {rows.length} {rows.length === board.rows.length ? "coins" : `matching (${board.rows.length} in all)`}</span>
          </div>
          <WideTable className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Coin</th>
                  <th className="py-1 pr-2 text-right font-normal">Coinbase price</th>
                  <th className="py-1 pr-2 text-right font-normal" title="Change over the last 24 hours on Coinbase">24 hours</th>
                  <th className="py-1 pr-2 text-right font-normal" title="Lowest price in the last 24 hours">Low</th>
                  <th className="py-1 pr-2 text-right font-normal" title="Highest price in the last 24 hours">High</th>
                  <th className="py-1 pr-2 text-right font-normal"><span title="Where the last price sits between the 24-hour low (0%) and high (100%)" className="underline decoration-dotted underline-offset-2">Where in the day's range</span></th>
                  <th className="py-1 pr-2 text-right font-normal"><span title="The 24-hour high over the 24-hour low: (high − low) / low" className="underline decoration-dotted underline-offset-2">Day's swing</span></th>
                  <th className="py-1 pr-2 text-right font-normal" title="Dollars traded on Coinbase in 24 hours">Coinbase traded</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, shown).map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="py-1 pr-2 font-mono font-semibold">
                      <a className="cell-tap underline underline-offset-2" href={`?tab=markets&s=${encodeURIComponent(r.id)}&k=crypto&n=${encodeURIComponent(r.coin)}`}>{r.coin}</a>
                    </td>
                    <td className="py-1 pr-2 text-right font-mono">{usd(r.coinbase?.last)}</td>
                    <td className={`py-1 pr-2 text-right font-mono ${tone(r.changeCoinbase)}`}>{pct(r.changeCoinbase)}</td>
                    <td className="py-1 pr-2 text-right font-mono">{usd(r.coinbase?.low)}</td>
                    <td className="py-1 pr-2 text-right font-mono">{usd(r.coinbase?.high)}</td>
                    <td className="py-1 pr-2 text-right font-mono">{r.inRange == null ? "–" : `${Math.round(r.inRange * 100)}%`}</td>
                    <td className="py-1 pr-2 text-right font-mono">{r.swing == null ? "–" : pct(r.swing, 1)}</td>
                    <td className="py-1 pr-2 text-right font-mono">{big(r.coinbase?.traded)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </WideTable>
          {rows.length > shown && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={chip(false)} onClick={() => setShown((n) => n + STEP)}>Show {Math.min(STEP, rows.length - shown)} more</button>
              <button type="button" className={chip(false)} onClick={() => setShown(rows.length)}>Show all {rows.length}</button>
            </div>
          )}
          {board.notes.map((n) => (
            <p key={n} className="mt-2 text-xs text-muted">{n}</p>
          ))}
        </>
      )}
      <div className="mt-3 space-y-1 text-xs text-muted">
        <p>Prices are in US dollars. "Where in the day's range" is where the last price sits between the 24-hour low (0%) and high (100%). "Day's swing" is the 24-hour high over the low, (high − low) / low. Binance's figures are no longer shown: Binance refused this site's requests.</p>
        <p>The list includes coins meant to hold a fixed price and very small coins that barely trade. Being listed here says nothing about a coin's quality. A coin's name opens its own page; the large coins there also show funding, options, fund flows and positions, and a small coin may show little beyond these figures.</p>
        <p>These are facts from the exchange, not a forecast and not advice. Nothing in this table changes any prediction on this site; no test here has shown that any of these figures tells you where a coin goes next.</p>
        <p>Source: Coinbase Exchange public market data, no key.</p>
      </div>
    </section>
  );
}
