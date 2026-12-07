import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { Quote } from "@/lib/market.functions";
import { loadFuturesExtraView, loadFxExtraView, type FuturesExtra, type FxExtra } from "@/lib/tab-extras.functions";
import { loadExchangeBoard, type ExchangeBoard } from "@/lib/exchange-board.functions";
import { loadCoinDriverStripView } from "@/lib/crypto-drivers.functions";
import { loadBreakoutRadarBoard, type RadarLoad } from "@/lib/breakout.functions";
import { breakoutResults } from "@/lib/breakout-results";
import { useBoardItems } from "@/components/market-extra";
import { CLASS_ONE, CLASS_WORDS, assetSentence, futuresClass, fromCoins, fromExtra, isUnusual, sortAssets, type AssetClass, type AssetRow, type StripLike } from "@/lib/explosive-assets";

// The Explosive tab's coins, commodities, currencies, stock-index and rate futures (owner 2026-12-07: "I can't see
// assets or crypto"). Reads only loaders the Futures, Currencies and Crypto tabs already run, plus the breakout radar's
// after-close check. Display only: nothing here is graded, ranked for a record or a forecast.

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const signed = (x: number | null | undefined, d = 1) => (num(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(d)}%` : "–");
const tone = (x: number | null | undefined) => (!num(x) ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");
const money = (x: number | null) => (!num(x) ? "–" : x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 0 }) : x >= 1 ? x.toFixed(2) : x.toPrecision(3));
const CLASSES: AssetClass[] = ["coin", "commodity", "currency", "index", "rates"];
const SHOW = 12;

function trendTemplateHistory() {
  const r = breakoutResults.classes.futures?.rules.find((x) => x.id === "trendTemplate");
  if (!r || r.halves.length < 2 || r.halves.some((h) => h.rate == null || h.baseRate == null || !(h.n > 0))) return null;
  const n = r.halves.reduce((a, h) => a + h.n, 0);
  const rate = r.halves.reduce((a, h) => a + (h.rate ?? 0) * h.n, 0) / n;
  const base = r.halves.reduce((a, h) => a + (h.baseRate ?? 0) * h.n, 0) / n;
  return { rate: Math.round(rate * 100), base: Math.round(base * 100), n };
}

function useOnce<T>(key: string, ask: () => Promise<T | null>): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    ask().then((x) => alive && setV(x ?? null)).catch(() => alive && setV(null));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return v;
}

export function ExplosiveAssets({ board, onOpenCoin, onOpenBoard }: { board: Quote[] | null | undefined; onOpenCoin: (m: { id: string; name: string; kind: "crypto" }) => void; onOpenBoard: (id: string) => void }) {
  const askFut = useServerFn(loadFuturesExtraView);
  const askFx = useServerFn(loadFxExtraView);
  const askCoins = useServerFn(loadExchangeBoard);
  const askStrip = useServerFn(loadCoinDriverStripView);
  const askRadar = useServerFn(loadBreakoutRadarBoard);
  const fut = useBoardItems(board, "futures");
  const fx = useBoardItems(board, "fx");
  const futData = useOnce<FuturesExtra>(fut.key, () => askFut({ data: { items: fut.items.slice(0, 80) } }));
  const fxData = useOnce<FxExtra>(fx.key, () => askFx({ data: { items: fx.items.slice(0, 80) } }));
  const coins = useOnce<ExchangeBoard>("coins", () => askCoins());
  const strip = useOnce<{ day: string | null; at: string | null; coins: Record<string, unknown> }>("strip", () => askStrip());
  const radar = useOnce<RadarLoad>("radar", () => askRadar());

  const tested = useMemo(() => {
    const rows = radar?.view?.radar?.rows ?? [];
    const m = new Map<string, boolean>();
    for (const r of rows) if (r.kind === "futures") m.set(String(r.id).toUpperCase(), r.flags?.trendTemplate === true);
    return m;
  }, [radar]);
  const radarDay = radar?.view?.radar?.day ?? null;

  const rows = useMemo(() => {
    const out: AssetRow[] = [];
    if (coins?.rows) out.push(...fromCoins(coins.rows, (strip?.coins as StripLike | undefined) ?? null));
    // Crypto futures are left out: the coins themselves are listed from the exchanges.
    if (futData?.rows) out.push(...fromExtra(futData.rows, (r) => futuresClass(r.group), tested).filter((r) => r.cls !== "coin"));
    if (fxData?.rows) out.push(...fromExtra(fxData.rows, "currency", null));
    return sortAssets(out);
  }, [coins, strip, futData, fxData, tested]);

  const [cls, setCls] = useState<AssetClass | "all">("all");
  const [onlyUnusual, setOnlyUnusual] = useState(true);
  const [all, setAll] = useState(false);
  const inClass = cls === "all" ? rows : rows.filter((r) => r.cls === cls);
  const filtered = onlyUnusual ? inClass.filter(isUnusual) : inClass;
  const shown = all ? filtered : filtered.slice(0, SHOW);
  const counts = useMemo(() => Object.fromEntries(CLASSES.map((c) => [c, rows.filter((r) => r.cls === c).length])) as Record<AssetClass, number>, [rows]);
  const tt = trendTemplateHistory();
  const loading = coins === undefined || (fut.key !== "" && futData === undefined);
  const failed = [coins === null ? "coins (exchange board)" : null, futData === null ? "futures" : null, fxData === null ? "currencies" : null].filter(Boolean);

  const open = (r: AssetRow) => (r.open.kind === "crypto" ? onOpenCoin({ id: r.open.id, name: r.name, kind: "crypto" }) : onOpenBoard(r.open.id));

  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <p className="text-[11px] uppercase tracking-wide text-muted">Coins · commodities · currencies · index and rate futures</p>
        <h2 className="text-sm font-medium">Assets making unusual moves: will they keep going up or down?</h2>
        <div className="mt-2 rounded-lg border border-border bg-surface-2 p-3 text-sm">
          <p>
            <strong>Short answer: mostly no one can tell.</strong> We tested ten breakout patterns on five years of coins and futures. For coins none beat chance.
            {tt ? (
              <>
                {" "}For futures one did: the <em>trend template</em> (price above its 50, 150 and 200-day averages, rising, near the year&apos;s high). After it, a sharp rise followed {tt.rate} times in 100, against {tt.base} for any future ({tt.n.toLocaleString()} past cases). Futures showing it are marked <span className="rounded border border-up/50 px-1 text-[11px] text-up">tested ✓</span>.
              </>
            ) : null}{" "}
            Everything else below says what moved and how unusual that is, not what happens next.
          </p>
          <p className="mt-1 text-[11px] text-muted">
            {radarDay ? `Trend template checked after the ${radarDay} close.` : "The trend template is checked after each close; the first check is after today's close, so no future is marked yet."}
          </p>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Kind of asset">
          <button type="button" aria-pressed={cls === "all"} onClick={() => setCls("all")} className={`min-h-9 rounded-full border px-3 ${cls === "all" ? "border-primary text-primary" : "border-border text-muted"}`}>All ({rows.length})</button>
          {CLASSES.map((c) => (
            <button key={c} type="button" aria-pressed={cls === c} onClick={() => setCls(c)} className={`min-h-9 rounded-full border px-3 ${cls === c ? "border-primary text-primary" : "border-border text-muted"}`}>
              {CLASS_WORDS[c]} ({counts[c] ?? 0})
            </button>
          ))}
          <label className="ml-auto inline-flex min-h-9 items-center gap-2 text-muted">
            <input type="checkbox" checked={onlyUnusual} onChange={(e) => setOnlyUnusual(e.target.checked)} /> Only unusual moves
          </label>
        </div>
      </div>
      {loading && <p className="px-4 py-3 text-sm text-muted">Reading coins, futures and currencies…</p>}
      {failed.length > 0 && <p className="px-4 pt-3 text-xs text-muted">Did not load just now: {failed.join(", ")}. The rest is shown.</p>}
      {!loading && !shown.length && (
        <p className="px-4 py-4 text-sm text-muted">
          {onlyUnusual ? `Nothing ${cls === "all" ? "here" : `in ${CLASS_WORDS[cls].toLowerCase()}`} is moving unusually right now (twice its usual move or volume, or at the edge of its year). ` : "Nothing to show. "}
          {onlyUnusual && inClass.length > 0 && <button type="button" className="underline" onClick={() => setOnlyUnusual(false)}>Show all {inClass.length}</button>}
        </p>
      )}
      {shown.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-xs">
            <thead>
              <tr className="border-b border-border text-left text-muted">
                <th scope="col" className="px-3 py-2 font-medium">Asset and what happened</th>
                <th scope="col" className="px-2 py-2 font-medium">Price</th>
                <th scope="col" className="px-2 py-2 font-medium" title="Coins: last 24 hours. Futures and currencies: close to close.">Today</th>
                <th scope="col" className="px-2 py-2 font-medium">Past week</th>
                <th scope="col" className="px-2 py-2 font-medium">Past month</th>
                <th scope="col" className="px-2 py-2 font-medium" title="Futures: the tested trend template at the last after-close check. Coins: the site's untested driver strip (flows, network, liquidity, funding, macro, mood).">Signals</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((r) => (
                <tr key={r.key} className="align-top hover:bg-surface-2">
                  <td className="px-3 py-1.5">
                    <button type="button" className="text-left" onClick={() => open(r)} title="Open the chart">
                      <span className="font-mono font-semibold">{r.symbol}</span>{r.name !== r.symbol && <span className="text-muted"> {r.name.slice(0, 30)}</span>}
                      <span className="ml-1 rounded border border-border px-1 text-[10px] text-muted">{CLASS_ONE[r.cls]}</span>
                    </button>
                    <span className="block text-[11px]">{assetSentence(r)}</span>
                  </td>
                  <td className="px-2 py-1.5 font-mono">{money(r.price)}</td>
                  <td className={`px-2 py-1.5 font-mono ${tone(r.d1)}`}>{signed(r.d1)}</td>
                  <td className={`px-2 py-1.5 font-mono ${tone(r.w1)}`}>{signed(r.w1)}</td>
                  <td className={`px-2 py-1.5 font-mono ${tone(r.m1)}`}>{signed(r.m1, 0)}</td>
                  <td className="px-2 py-1.5">
                    {r.tested === true ? (
                      <span className="rounded border border-up/50 px-1 text-[11px] text-up" title={tt ? `Trend template at the ${radarDay} close. On history a sharp rise followed ${tt.rate} times in 100, against ${tt.base} for any future. Passed its test (2026-12-05-breakout-rules-history); still not a promise.` : undefined}>tested ✓ trend template</span>
                    ) : r.lean ? (
                      <span className={r.lean === "up" ? "text-up" : r.lean === "down" ? "text-down" : "text-muted"} title={`${r.leanWhy ?? ""}. The driver strip has not passed a test; context only.`}>
                        {r.lean === "mixed" ? "mixed" : `lean ${r.lean}`} <span className="text-[10px] text-muted">untested</span>
                      </span>
                    ) : (
                      <span className="text-muted">–</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > SHOW && (
        <p className="px-4 py-2 text-xs">
          <button type="button" className="min-h-8 underline" onClick={() => setAll((v) => !v)}>{all ? `Show the first ${SHOW}` : `Show all ${filtered.length}`}</button>
        </p>
      )}
      <p className="px-4 pb-3 text-[11px] text-muted">
        Unusual means a day&apos;s move at least twice the asset&apos;s typical daily move (its last 20 sessions), a coin trading at least twice its 30-day average volume, or a price at the edge of its year. Coins: Coinbase 24-hour stats (Binance where Coinbase has none), traded $1M or more{coins?.at ? `, read ${new Date(coins.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : ""}. Futures and currencies: a year of Yahoo daily closes{futData?.pricesAt ? `, read ${new Date(futData.pricesAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : ""}. Not advice.
      </p>
    </section>
  );
}
