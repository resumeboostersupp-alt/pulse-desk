import { useEffect, useMemo, useState } from "react";
import { notOnVenue } from "@/lib/gap-words";
import { WideTable } from "@/components/ui/wide-table";
import { useServerFn } from "@tanstack/react-start";
import { loadExchangeBoard, type BoardRow, type ExchangeBoard } from "@/lib/exchange-board.functions";
import { nyTime } from "@/lib/feed-freshness";
import { Fold } from "@/components/ui/fold";
import { SectorHeatmap } from "@/components/crypto-dev";
import { moversOf as moversFrom, PEGGED } from "@/lib/markets-lead";
import { fmtPct } from "@/components/ui/format";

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
const count = (x: number | null | undefined) => (x == null ? "–" : x >= 1e6 ? `${(x / 1e6).toFixed(2)}M` : Math.round(x).toLocaleString("en-US"));

type Sort = "traded" | "up" | "down" | "gap" | "swing" | "name";
type Where = "all" | "both" | "coinbase" | "binance";
const SORTS: Array<[Sort, string]> = [["traded", "Most traded"], ["up", "Biggest rise"], ["down", "Biggest fall"], ["gap", "Widest gap"], ["swing", "Widest day's swing"], ["name", "A to Z"]];
const WHERES: Array<[Where, string]> = [["all", "Either exchange"], ["both", "On both"], ["coinbase", "Coinbase"], ["binance", "Binance"]];
const move = (r: BoardRow) => r.changeCoinbase ?? r.changeBinance;
const STEP = 50;
/** Every coin Coinbase and Binance trade against the dollar, side by side. Facts from the two exchanges; not a forecast. */
export function CryptoBoard() {
  const fetchBoard = useServerFn(loadExchangeBoard);
  const [board, setBoard] = useState<ExchangeBoard | null | undefined>(undefined);
  const [sort, setSort] = useState<Sort>("traded");
  const [where, setWhere] = useState<Where>("all");
  const [showPegged, setShowPegged] = useState(false);
  // tabs7-b: Binance's tokenised shares (NVDAB tracks NVDA) are shown, labelled, and can be hidden.
  const [showTokenised, setShowTokenised] = useState(true);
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
    const list = (board?.rows ?? []).filter((r) => (where === "all" ? true : where === "both" ? r.coinbase && r.binance : where === "coinbase" ? r.coinbase : r.binance)).filter((r) => !q || r.coin.includes(q)).filter((r) => showPegged || q || !PEGGED.has(r.coin)).filter((r) => showTokenised || q || !r.tokenised);
    const by: Record<Sort, (a: BoardRow, b: BoardRow) => number> = {
      traded: (a, b) => (b.traded ?? 0) - (a.traded ?? 0),
      up: (a, b) => (move(b) ?? -Infinity) - (move(a) ?? -Infinity),
      down: (a, b) => (move(a) ?? Infinity) - (move(b) ?? Infinity),
      gap: (a, b) => Math.abs(b.gap ?? 0) - Math.abs(a.gap ?? 0),
      // tabs7: the widest 24-hour swing first (high over low on the row's own exchange); a row without one last.
      swing: (a, b) => (b.swing ?? -Infinity) - (a.swing ?? -Infinity),
      name: (a, b) => a.coin.localeCompare(b.coin),
    };
    return [...list].sort(by[sort]);
  }, [board, sort, where, find, showPegged, showTokenised]);
  const pegged = (board?.rows ?? []).filter((r) => PEGGED.has(r.coin)).length;
  // Coins only: tokenised shares are left out of the movers, the heat map and the counts.
  const coinRows = useMemo(() => (board?.rows ?? []).filter((r) => !r.tokenised), [board]);
  const tokenisedN = (board?.rows.length ?? 0) - coinRows.length;
  const movers = useMemo(() => moversOf(coinRows), [coinRows]);
  const heat = useMemo(() => coinRows.map((r) => ({ coin: r.coin, change: move(r), traded: r.traded ?? null })), [coinRows]);
  const hasBinance = (board?.rows ?? []).some((r) => r.binance);
  const hasCoinbase = (board?.rows ?? []).some((r) => r.coinbase);
  const chip = (on: boolean) => `rounded-full border px-2.5 py-0.5 text-xs ${on ? "border-primary text-primary" : "border-border text-muted hover:text-fg"}`;
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Every coin on Coinbase and Binance</h2>
        {board && <span className="text-xs text-muted" suppressHydrationWarning>Read {nyTime(Date.parse(board.at))}; re-read every two minutes</span>}
      </div>
      {board === undefined && <p className="mt-2 text-sm text-muted">Reading the two exchanges…</p>}
      {board === null && <p className="mt-2 text-sm text-muted">The exchange figures did not load.</p>}
      {board && board.rows.length === 0 && <p className="mt-2 text-sm text-muted">Neither exchange gave figures just now.</p>}
      {board && board.rows.length > 0 && (
        <>
          <p className="mt-2 rounded-lg border border-border bg-bg px-3 py-2 text-sm">
            <span className="mr-2 inline-block rounded-full border border-border px-2 py-0.5 text-xs text-muted">Not a forecast</span>
            Up or down? This table shows what already happened in the last 24 hours. No test on this site has shown that any of these figures tells you where a coin goes next.
          </p>
          <SectorHeatmap rows={heat} at={board.at} />
          <p className="mt-3 text-sm">
            {coinRows.length} coins traded against the dollar in the last 24 hours: {board.counts.coinbase} on Coinbase (<span className="font-mono">{big(board.totals.coinbase)}</span> traded), {board.counts.binance} on Binance (<span className="font-mono">{big(board.totals.binance)}</span>), {board.counts.both} on both.
            {tokenisedN > 0 && <span className="text-muted"> Beside them, {tokenisedN} tokenised share{tokenisedN === 1 ? "" : "s"} on Binance (a token that tracks a US stock or fund, such as NVDAB for NVDA), labelled in the table and left out of these counts.</span>}
          </p>
          {(movers.up || movers.down) && (
            <p className="mt-2 text-sm">
              Biggest 24-hour moves among the {movers.counted} coins with $1 million or more traded:{" "}
              {movers.up && <><span className="font-mono">{movers.up.coin}</span> <span className={`font-mono ${tone(move(movers.up))}`}>{pct(move(movers.up), 1)}</span></>}
              {movers.up && movers.down ? "; " : ""}
              {movers.down && <><span className="font-mono">{movers.down.coin}</span> <span className={`font-mono ${tone(move(movers.down))}`}>{pct(move(movers.down), 1)}</span></>}
              . <span className="text-xs text-muted">Coinbase where it trades the coin, else Binance; read {nyTime(Date.parse(board.at))}.</span>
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
            {tokenisedN > 0 && (
              <button type="button" className={chip(!showTokenised)} aria-pressed={!showTokenised} onClick={() => { setShowTokenised((on) => !on); setShown(STEP); }} title="Binance tokens that track a US stock or fund (NVDAB tracks NVDA): not coins">
                {showTokenised ? "Hide" : "Show"} {tokenisedN} tokenised share{tokenisedN === 1 ? "" : "s"}
              </button>
            )}
            <span className="text-xs text-muted">Showing {Math.min(shown, rows.length)} of {rows.length} {rows.length === board.rows.length ? "coins" : `matching (${board.rows.length} in all)`}</span>
          </div>
          <Fold summary="Filter by exchange" hint={where === "all" ? "either exchange" : WHERES.find(([k]) => k === where)?.[1]} className="mt-2 rounded-lg border border-border">
            <div className="flex flex-wrap items-center gap-2">
              {WHERES.map(([k, label]) => (
                <button key={k} type="button" className={chip(where === k)} onClick={() => { setWhere(k); setShown(STEP); }}>{label}</button>
              ))}
            </div>
          </Fold>
          <WideTable className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[1110px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1 pr-2 font-normal">Coin</th>
                  {hasCoinbase && <th className="py-1 pr-2 text-right font-normal">Coinbase price</th>}
                  {hasCoinbase && <th className="py-1 pr-2 text-right font-normal" title="Change over the last 24 hours on Coinbase">24 hours</th>}
                  <th className="py-1 pr-2 text-right font-normal" title="Lowest price in the last 24 hours">Low</th>
                  <th className="py-1 pr-2 text-right font-normal" title="Highest price in the last 24 hours">High</th>
                  <th className="py-1 pr-2 text-right font-normal"><span title="Where the last price sits between the 24-hour low (0%) and high (100%)" className="underline decoration-dotted underline-offset-2">Where in the day's range</span></th>
                  <th className="py-1 pr-2 text-right font-normal"><span title="The 24-hour high over the 24-hour low: (high − low) / low. Coinbase's where it trades the coin, else Binance's (marked B)." className="underline decoration-dotted underline-offset-2">Day's swing</span></th>
                  {hasCoinbase && <th className="py-1 pr-2 text-right font-normal" title="Dollars traded on Coinbase in 24 hours">Coinbase traded</th>}
                  {hasBinance && <th className="py-1 pr-2 text-right font-normal">Binance price</th>}
                  {hasBinance && <th className="py-1 pr-2 text-right font-normal" title="Change over the last 24 hours on Binance">24 hours</th>}
                  {hasBinance && <th className="py-1 pr-2 text-right font-normal" title="Dollars traded on Binance in 24 hours">Binance traded</th>}
                  {hasBinance && <th className="py-1 pr-2 text-right font-normal" title="Number of trades on Binance in 24 hours">Binance trades</th>}
                  {hasBinance && hasCoinbase && <th className="py-1 text-right font-normal"><span title="How far Binance's price (in USDT) sits above Coinbase's (in dollars). Small gaps are normal; a wide one on a thin coin usually means no recent trade on one side." className="underline decoration-dotted underline-offset-2">Gap between exchanges</span></th>}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, shown).map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="py-1 pr-2 font-mono font-semibold">
                      {/* A coin page reads Coinbase's daily candles, so only a coin Coinbase trades against the dollar links to one. */}
                      {r.coinbase ? (
                        <a className="underline underline-offset-2" href={`?tab=markets&s=${encodeURIComponent(r.id)}&k=crypto&n=${encodeURIComponent(r.coin)}`}>{r.coin}</a>
                      ) : (
                        <span title="Binance only: no Coinbase dollar market, so no page of its own">{r.coin}</span>
                      )}
                      {r.tokenised && <span className="ml-1 rounded bg-primary/15 px-1 font-sans text-[10px] font-normal text-fg" title={`A Binance token that tracks ${r.tokenised}, a US-listed stock or fund: not a coin. Left out of the coin counts, movers and heat map.`}>tokenised share</span>}
                      {r.tokenised && <span className="block font-sans text-[10px] font-normal text-muted">tracks {r.tokenised}</span>}
                    </td>
                    {hasCoinbase && <td className="py-1 pr-2 text-right font-mono">{r.coinbase ? usd(r.coinbase.last) : <span className="text-xs text-muted">{notOnVenue("Coinbase")}</span>}</td>}
                    {hasCoinbase && <td className={`py-1 pr-2 text-right font-mono ${tone(r.changeCoinbase)}`}>{pct(r.changeCoinbase)}</td>}
                    <td className="py-1 pr-2 text-right font-mono">{usd((r.coinbase ?? r.binance)?.low)}</td>
                    <td className="py-1 pr-2 text-right font-mono">{usd((r.coinbase ?? r.binance)?.high)}</td>
                    <td className="py-1 pr-2 text-right font-mono">{r.inRange == null ? "–" : `${Math.round(r.inRange * 100)}%`}</td>
                    <td className="py-1 pr-2 text-right font-mono" title={r.rangeFrom === "binance" ? "Low, high, place in the range and swing are Binance's (USDT): Coinbase does not trade this coin against the dollar." : undefined}>
                      {r.swing == null ? "–" : pct(r.swing, 1)}
                      {r.rangeFrom === "binance" && <span className="ml-1 font-sans text-xs text-muted">B</span>}
                    </td>
                    {hasCoinbase && <td className="py-1 pr-2 text-right font-mono">{big(r.coinbase?.traded)}</td>}
                    {hasBinance && <td className="py-1 pr-2 text-right font-mono">{r.binance ? usd(r.binance.last) : <span className="text-xs text-muted">{notOnVenue("Binance")}</span>}</td>}
                    {hasBinance && <td className={`py-1 pr-2 text-right font-mono ${tone(r.changeBinance)}`}>{pct(r.changeBinance)}</td>}
                    {hasBinance && <td className="py-1 pr-2 text-right font-mono">{big(r.binance?.traded)}</td>}
                    {hasBinance && <td className="py-1 pr-2 text-right font-mono">{count(r.binance?.trades)}</td>}
                    {hasBinance && hasCoinbase && <td className="py-1 text-right font-mono" title={r.gapNote === "thin" ? "Not compared: one side's last print rests on under 10 trades or under $1,000 traded in 24 hours, so it may be hours old." : r.gapNote === "apart" ? "Not compared: the two prices are more than 50% apart, so they are not one coin's price (another token under the same ticker, or a market that has stopped)." : undefined}>{r.gapNote === "thin" ? <span className="font-sans text-xs text-muted">thin</span> : r.gapNote === "apart" ? <span className="font-sans text-xs text-muted">not the same market</span> : r.gap == null && (!r.coinbase || !r.binance) ? <span className="font-sans text-xs text-muted">one exchange only</span> : pct(r.gap, 3)}</td>}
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
        <p>Coinbase prices are in US dollars; Binance prices are in USDT, a coin meant to be worth a dollar but not exactly one, so a small gap between the two is normal. A wide gap on a thinly traded coin usually means one exchange has had no recent trade, not a profit to collect. "Where in the day's range" is where the last price sits between the 24-hour low (0%) and high (100%). "Day's swing" is the 24-hour high over the low, (high − low) / low. Low, high, range and swing are Coinbase's where it trades the coin, else Binance's (marked B).</p>
        <p>The list includes coins meant to hold a fixed price and very small coins that barely trade. Being listed here says nothing about a coin's quality. A coin's name opens its own page (coins Coinbase trades against the dollar; a Binance-only coin has none); the large coins there also show funding, options, fund flows and positions, and a small coin may show little beyond these two exchanges.</p>
        <p>These are facts from the two exchanges, not a forecast and not advice. Nothing in this table changes any prediction on this site; no test here has shown that any of these figures tells you where a coin goes next.</p>
        <p>Sources: Coinbase Exchange and Binance public market data, no key.</p>
      </div>
    </section>
  );
}
