import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { Quote } from "@/lib/market.functions";
import { loadFuturesExtraView, loadFxExtraView, type FuturesExtra, type FxExtra } from "@/lib/tab-extras.functions";
import { loadExchangeBoard, type ExchangeBoard } from "@/lib/exchange-board.functions";
import { loadCoinDriverStripView } from "@/lib/crypto-drivers.functions";
import { loadBreakoutRadarBoard, type RadarLoad } from "@/lib/breakout.functions";
import { breakoutResults } from "@/lib/breakout-results";
import { useBoardItems } from "@/components/market-extra";
import { Fold } from "@/components/ui/fold";
import { CLASS_ONE, CLASS_WORDS, assetSentence, futuresClass, fromCoins, fromExtra, hasTestedSignal, isUnusual, sortAssets, withReadings, type AssetClass, type AssetRow, type StripLike } from "@/lib/explosive-assets";
import { A_WORDS, type AId, type AssetGroup } from "@/lib/explosive-v3";
import { AnswerLine } from "@/components/ui/answer-line";
import { WideTable } from "@/components/ui/wide-table";
import { explosiveV3Results } from "@/lib/explosive-v3-results";
import { TRUST_WORDS, assetRowAnswer, coinAnswer, futuresAnswer, readingTrust, type Answer, type Trust } from "@/lib/explosive-v3-plain";

// The Explosive tab's coins, commodities, currencies, stock-index and rate futures (owner 2026-12-07: "I can't see
// assets or crypto. Fix this and upgrade it"; and "is the price going to go down or up", plainly, first). Reads only
// loaders the Futures, Currencies and Crypto tabs already run, plus the breakout radar's after-close store (its
// trend template and explosive round 3's readings for each coin and future, register 2026-12-07-explosive-assets-history).
// Display only: nothing here is graded, ranked for a record or a forecast beyond what its test passed.

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const signed = (x: number | null | undefined, d = 1) => (num(x) ? `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(d)}%` : "–");
const tone = (x: number | null | undefined) => (!num(x) ? "text-muted" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");
const money = (x: number | null) => (!num(x) ? "–" : x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 0 }) : x >= 1 ? x.toFixed(2) : x.toPrecision(3));
const CLASSES: AssetClass[] = ["coin", "commodity", "currency", "index", "rates"];
const SHOW = 12;
const TRUST_TONE: Record<Trust, string> = { passed: "border-up/50 text-up", "no edge": "border-border text-muted", untested: "border-border text-muted" };

function TrustChip({ trust }: { trust: Trust }) {
  return <span className={`whitespace-nowrap rounded border px-1.5 text-xs ${TRUST_TONE[trust]}`}>{TRUST_WORDS[trust]}</span>;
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

/** The row's class in the round-3 test's words (coins vs the four futures classes). */
const groupOf = (r: AssetRow): AssetGroup => (r.cls === "coin" ? "coin" : r.cls);

/** A coin direction test (rises against falls) that passed is the only thing here that may show "Up". */
const COIN_DIRECTION_PASSED = explosiveV3Results.assets.tests.some((x) => x.group === "coins" && x.side === "DIRECTION" && x.verdict === "PASSED");

/** The tab's plain answer in the shared answer line; the sentence and detail are the tab's own words. */
function AnswerBox({ title, a, lean = "none", asOf }: { title: string; a: Answer; lean?: "up" | "none"; asOf: string | null }) {
  return (
    <AnswerLine
      label={title}
      lean={lean}
      trust={a.trust}
      sentence={a.lead}
      extra={a.detail || undefined}
      source="registered held-out test, daily charts"
      asOf={asOf ? `the ${asOf} close` : null}
    />
  );
}

/** The readings that are on for a row, each with its test word; shown on hover and in the row's fold. */
function readingsLine(r: AssetRow): string {
  const f = r.x3?.flags;
  if (!f) return "Not read yet: the readings are taken after each close.";
  const on = (Object.keys(f) as AId[]).filter((k) => f[k] === true);
  if (!on.length) return "None of the tested readings is on at the last close.";
  return on.map((k) => `${A_WORDS[k].name} (${TRUST_WORDS[readingTrust(k, groupOf(r))]})`).join("; ");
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
  const live = radar?.view?.assets ?? null;

  const rows = useMemo(() => {
    const out: AssetRow[] = [];
    if (coins?.rows) out.push(...fromCoins(coins.rows, (strip?.coins as StripLike | undefined) ?? null));
    // Crypto futures are left out: the coins themselves are listed from the exchanges.
    if (futData?.rows) out.push(...fromExtra(futData.rows, (r) => futuresClass(r.group), tested).filter((r) => r.cls !== "coin"));
    if (fxData?.rows) out.push(...fromExtra(fxData.rows, "currency", null));
    return sortAssets(withReadings(out, live?.rows));
  }, [coins, strip, futData, fxData, tested, live]);

  const [cls, setCls] = useState<AssetClass | "all">("all");
  const [onlyUnusual, setOnlyUnusual] = useState(true);
  const [all, setAll] = useState(false);
  const passed = (id: string, r: AssetRow) => readingTrust(id as AId, groupOf(r)) === "passed";
  const inClass = cls === "all" ? rows : rows.filter((r) => r.cls === cls);
  // Default view: unusual today, or carrying a reading that passed its test.
  const filtered = onlyUnusual ? inClass.filter((r) => isUnusual(r) || hasTestedSignal(r, passed)) : inClass;
  const ordered = useMemo(() => [...filtered].sort((a, b) => Number(hasTestedSignal(b, passed)) - Number(hasTestedSignal(a, passed))), [filtered]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = all ? ordered : ordered.slice(0, SHOW);
  const counts = useMemo(() => Object.fromEntries(CLASSES.map((c) => [c, rows.filter((r) => r.cls === c).length])) as Record<AssetClass, number>, [rows]);
  const loading = coins === undefined || (fut.key !== "" && futData === undefined);
  const failed = [coins === null ? "coins (exchange board)" : null, futData === null ? "futures" : null, fxData === null ? "currencies" : null].filter(Boolean);
  const coinA = coinAnswer();
  const futA = futuresAnswer();
  // Hide a column no shown row has.
  const hasWeek = shown.some((r) => num(r.w1));
  const hasMonth = shown.some((r) => num(r.m1));

  const open = (r: AssetRow) => (r.open.kind === "crypto" ? onOpenCoin({ id: r.open.id, name: r.name, kind: "crypto" }) : onOpenBoard(r.open.id));

  return (
    <section className="rounded-xl border border-border bg-surface">
      <div className="border-b border-border px-4 py-3">
        <p className="text-xs uppercase tracking-wide text-muted">Coins · commodities · currencies · index and rate futures</p>
        <h2 className="text-sm font-medium">Coins and other assets: going up or down?</h2>
        <div className="mt-2 grid gap-2 lg:grid-cols-2">
          <AnswerBox title="Coins" a={coinA} lean={COIN_DIRECTION_PASSED ? "up" : "none"} asOf={live?.day ?? null} />
          <AnswerBox title="Futures and currencies" a={futA} asOf={live?.day ?? null} />
        </div>
        <p className="mt-1 text-xs text-muted">
          {live?.day ? `Readings from each coin's and future's daily chart after the ${live.day} close.` : "Readings are taken from each coin's and future's daily chart after each close; the first set is written after the next close."}
          {radarDay ? ` Trend template checked after the ${radarDay} close.` : ""} Register 2026-12-07-explosive-assets-history; held-out months {"2024-07"} to {"2026-11"}.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Kind of asset">
          <button type="button" aria-pressed={cls === "all"} onClick={() => setCls("all")} className={`min-h-11 rounded-full border px-3 ${cls === "all" ? "border-primary text-primary" : "border-border text-muted"}`}>All ({rows.length})</button>
          {/* A kind with nothing on the board (interest-rate futures read (0) on 12-07) is hidden rather than offered empty. */}
          {CLASSES.filter((c) => (counts[c] ?? 0) > 0 || cls === c).map((c) => (
            <button key={c} type="button" aria-pressed={cls === c} onClick={() => setCls(c)} className={`min-h-11 rounded-full border px-3 ${cls === c ? "border-primary text-primary" : "border-border text-muted"}`}>
              {CLASS_WORDS[c]} ({counts[c] ?? 0})
            </button>
          ))}
        </div>
      </div>
      {loading && <p className="px-4 py-3 text-sm text-muted">Reading coins, futures and currencies…</p>}
      {failed.length > 0 && <p className="px-4 pt-3 text-xs text-muted">Did not load just now: {failed.join(", ")}. The rest is shown.</p>}
      {!loading && !shown.length && (
        <p className="px-4 py-4 text-sm text-muted">
          {onlyUnusual ? `Nothing ${cls === "all" ? "here" : `in ${CLASS_WORDS[cls].toLowerCase()}`} is moving unusually or carrying a tested signal right now. ` : "Nothing to show. "}
          {onlyUnusual && inClass.length > 0 && <button type="button" className="underline" onClick={() => setOnlyUnusual(false)}>Show all {inClass.length}</button>}
        </p>
      )}
      {shown.length > 0 && (
        <WideTable className="overflow-x-auto px-2 sm:px-0">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-muted">
                <th scope="col" className="px-3 py-2 font-medium" title="The plain answer for this asset, and how far to trust it. 'Can't tell' means nothing tested says which way.">Up or down?</th>
                <th scope="col" className="px-2 py-2 font-medium">Asset and what happened</th>
                <th scope="col" className="px-2 py-2 text-right font-medium" title="The last price on the site's board or the coin exchange list">Price</th>
                <th scope="col" className="px-2 py-2 text-right font-medium" title="Coins: last 24 hours. Futures and currencies: close to close.">Today</th>
                {hasWeek && <th scope="col" className="px-2 py-2 text-right font-medium" title="Change over the last 5 sessions">Past week</th>}
                {hasMonth && <th scope="col" className="px-2 py-2 text-right font-medium" title="Change over the last 21 sessions">Past month</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((r) => {
                const a = assetRowAnswer(groupOf(r), r.x3?.flags ?? null, r.tested, !r.x3 && !!live?.rows?.length);
                return (
                  <tr key={r.key} className="align-top hover:bg-surface-2">
                    <td className="px-3 py-1.5" title={`${a.why} Readings on: ${readingsLine(r)}`}>
                      <span className={`font-medium ${a.tone === "up" ? "text-up" : "text-muted"}`}>{a.word}</span>
                      <span className="mt-0.5 block"><TrustChip trust={a.trust} /></span>
                    </td>
                    <td className="px-2 py-1.5" data-card="wide">
                      <button type="button" className="min-h-11 text-left" onClick={() => open(r)} title="Open the chart">
                        <span className="font-mono font-semibold">{r.symbol}</span>{r.name !== r.symbol && <span className="text-muted"> {r.name.slice(0, 30)}</span>}
                        <span className="ml-1 rounded border border-border px-1 text-xs text-muted">{CLASS_ONE[r.cls]}</span>
                      </button>
                      <span className="block text-xs">{assetSentence(r)}</span>
                      {r.lean ? (
                        <span className="block text-xs text-muted" title={`${r.leanWhy ?? ""}. The coin driver strip has not passed a test; context only.`}>
                          Driver strip: {r.lean === "mixed" ? "mixed" : `leans ${r.lean}`} (untested)
                        </span>
                      ) : null}
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono">{money(r.price)}</td>
                    <td className={`px-2 py-1.5 text-right font-mono ${tone(r.d1)}`}>{signed(r.d1)}</td>
                    {hasWeek && <td className={`px-2 py-1.5 text-right font-mono ${tone(r.w1)}`}>{signed(r.w1)}</td>}
                    {hasMonth && <td className={`px-2 py-1.5 text-right font-mono ${tone(r.m1)}`}>{signed(r.m1, 0)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </WideTable>
      )}
      {ordered.length > SHOW && (
        <p className="px-4 py-2 text-xs">
          <button type="button" className="min-h-8 underline" onClick={() => setAll((v) => !v)}>{all ? `Show the first ${SHOW}` : `Show all ${ordered.length}`}</button>
        </p>
      )}
      <Fold summary="Filters and what the readings are">
        <div className="space-y-2 px-4 pb-3 text-xs">
          <label className="inline-flex min-h-9 items-center gap-2 text-muted">
            <input type="checkbox" checked={onlyUnusual} onChange={(e) => setOnlyUnusual(e.target.checked)} /> Only assets moving unusually today or carrying a tested signal
          </label>
          <ul className="list-disc pl-4 text-muted">
            {(Object.keys(A_WORDS) as AId[]).map((k) => (
              <li key={k}>
                <b className="text-foreground">{A_WORDS[k].name}</b> ({A_WORDS[k].tech}): {A_WORDS[k].line}. Coins: {TRUST_WORDS[readingTrust(k, "coin")]}{A_WORDS[k].coinsOnly ? "" : `; futures: ${TRUST_WORDS[readingTrust(k, "commodity")]}`}.
              </li>
            ))}
            <li><b className="text-foreground">Trend template</b> (futures): {breakoutResults.classes.futures?.rules.find((x) => x.id === "trendTemplate")?.verdict === "PASS" ? "passed a registered test" : "tested"} (2026-12-05-breakout-rules-history).</li>
          </ul>
          <p className="text-xs text-muted">
            Unusual means a day&apos;s move at least twice the asset&apos;s typical daily move (its last 20 sessions), a coin trading at least twice its 30-day average volume, or a price at the edge of its year. Coins: Coinbase 24-hour stats (Binance where Coinbase has none), traded $1M or more{coins?.at ? `, read ${new Date(coins.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : ""}. Futures and currencies: a year of Yahoo daily closes{futData?.pricesAt ? `, read ${new Date(futData.pricesAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : ""}. Round-3 readings: two years of Yahoo daily bars per coin and future, read once after each close by the breakout collector. Not advice.
          </p>
        </div>
      </Fold>
    </section>
  );
}
