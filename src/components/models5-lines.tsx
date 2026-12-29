// models5 stage A on the cards: the new conformal ranges (stocks, funds, coins, currencies) beside the older ones, and
// one live line under every recorded range and chance ("said 80, held x of N"; "when it said 70, it happened y of N").
// History and live are kept apart. New copy is in the says / means / trust shape. Nothing is scored here.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadModels5Live, loadStockRange, type Models5Live, type StockRange } from "@/lib/models5.functions";
import { loadConformalAssetFor, type ConformalAssets } from "@/lib/conformal-assets.functions";
import { marketFor } from "@/lib/ranges";
import { SPOT_NOTE } from "@/lib/conformal-assets";
import { MODEL_WORDS } from "@/lib/range-record";
import { SURVIVOR_LIMIT } from "@/lib/models5-summary";
import { m5Assets, m5Stocks } from "@/lib/models5-ranges-results";
import { SaysMeansTrust } from "@/components/models5-scorecard";
import { TestLink } from "@/components/ui/site-link";
import { exchangeWords } from "@/lib/chance-record";
import { historyLine } from "@/lib/chance-table";
import { belowBaseline, demotionWords } from "@/lib/leaderboard";

// One request for the kept records per page view, asked again after ten minutes.
let sharedLive: { at: number; p: Promise<Models5Live | null> } | null = null;
export function useModels5Live(): Models5Live | null | undefined {
  const fetchLive = useServerFn(loadModels5Live);
  const [data, setData] = useState<Models5Live | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    if (!sharedLive || Date.now() - sharedLive.at > 10 * 60_000) sharedLive = { at: Date.now(), p: fetchLive().catch(() => null) };
    void sharedLive.p.then((d) => { if (on) setData(d); });
    return () => { on = false; };
  }, [fetchLive]);
  return data;
}

type ModelId = keyof typeof MODEL_WORDS;
/** The live line of one recorded range model, or a plain "not written down yet". */
export function LiveRangeNote({ model, className = "" }: { model: ModelId; className?: string }) {
  const live = useModels5Live();
  const rec = live?.ranges?.models.find((m) => m.id === model) ?? null;
  if (live === undefined) return null;
  return (
    <p className={`text-xs text-muted ${className}`} data-live-range={model}>
      {rec && belowBaseline(rec.state) ? <span className="text-warn">{demotionWords(rec.name, rec.graded, "its said 80 in 100")} </span> : null}
      {rec ? rec.line : "Live record: this range is written down before its outcome from 2026-12-13; none graded yet."} <TestLink id={model === "conformal-asset-5" || model === "conformal-asset-20" ? "2026-12-13-m5-conformal-assets-forward" : model === "conformal-5" || model === "conformal-20" ? "2026-12-12-m5-conformal-stocks-forward" : "2026-12-12-m5-shown-ranges-forward"}>live record</TestLink>
    </p>
  );
}

const money = (x: number) => `$${x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const in100 = (x: number | null | undefined) => (x == null ? "–" : `${Math.round(x * 100)} in 100`);
const held80 = (r: typeof m5Stocks, h: number) => { const z = r.horizons.find((x) => x.h === h); return z?.primary && z.methods ? z.methods[z.primary].held["0.8"] : null; };
const groupWords = (g: string) => g.replace("report|", "a report inside the window, ").replace("plain|", "").replace("|", ", ").replace("pooled", "all stocks");

/** A stock's conformal 5- and 20-session ranges, as written in the newest weekly row (new version beside the older readings). */
export function StockRangeLine({ symbol, compareDrawer = false, className = "" }: { symbol: string; compareDrawer?: boolean; className?: string }) {
  const fetchRange = useServerFn(loadStockRange);
  const [got, setGot] = useState<{ range: StockRange | null; written: string | null } | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    fetchRange({ data: { symbol } }).then((d) => on && setGot(d)).catch(() => on && setGot(null));
    return () => { on = false; };
  }, [fetchRange, symbol]);
  // The drawer shows it whatever its verdict, labelled (owner 2026-12-14: both ranges on screen); elsewhere only after a pass.
  if (!compareDrawer && m5Stocks.verdict !== "passed" && m5Stocks.verdict !== "passed in part") return null;
  if (got === undefined) return null;
  const r = got?.range ?? null;
  return (
    <div className={`rounded-md border border-border bg-surface px-3 py-2 ${className}`} data-stock-conformal={symbol}>
      <p className="text-xs font-medium">Price range, 5 and 20 sessions <span className="font-normal text-muted">· new version (conformal) · <span data-conformal-status>{m5Stocks.status !== "scored" ? "untested" : m5Stocks.verdict === "passed" ? "tested: passed on history" : m5Stocks.verdict === "passed in part" ? "tested: passed in part" : "tested: did not pass"}</span> · <TestLink id={m5Stocks.registerId}>its test</TestLink></span></p>
      {r && (r.r5 || r.r20) ? (
        <SaysMeansTrust
          className="mt-1"
          says={`From the close of ${r.day} (${money(r.close)}): ${r.r5 ? `5 sessions on, 80 in 100 between ${money(r.r5.low)} and ${money(r.r5.high)}` : ""}${r.r5 && r.r20 ? "; " : ""}${r.r20 ? `20 sessions on, between ${money(r.r20.low)} and ${money(r.r20.high)}` : ""}.`}
          means={`Not a forecast of direction: a band the close should land inside 8 times in 10, wider for a wilder stock and when an earnings report falls inside the window (this one: ${groupWords(r.r20?.group ?? r.r5?.group ?? "pooled")}).${compareDrawer && r.drawer ? ` The drawer's older 8-in-10 interval for 20 sessions, written the same day: ${money(r.drawer.low)} to ${money(r.drawer.high)}; it did not pass its test; the owner keeps both ranges on screen (2026-12-14), each with its own test status.` : ""}`}
          trust={`On history it held ${in100(held80(m5Stocks, 5))} (5 sessions) and ${in100(held80(m5Stocks, 20))} (20 sessions), in both halves and in every group. ${SURVIVOR_LIMIT}`}
        />
      ) : (
        <p className="mt-1 text-xs text-muted">{got?.written ? `No range was written for ${symbol} on ${got.written}: it needs 121 stored closes and a price of at least $1.` : "No weekly range has been written yet: the first is written on the last session of the week."}</p>
      )}
      <LiveRangeNote model="conformal-20" className="mt-1" />
    </div>
  );
}

// tabs23: one read per market (its own chart), shared by every line drawing it; the page no longer waits for all fourteen.
const sharedAssets = new Map<string, { at: number; p: Promise<ConformalAssets | null> }>();

/** A fund, coin or currency's conformal 5- and 20-bar ranges (new version beside the older weekly and monthly range). */
export function AssetRangeLine({ market, className = "" }: { market: string; className?: string }) {
  const m = marketFor(market);
  const fetchAssets = useServerFn(loadConformalAssetFor);
  const [data, setData] = useState<ConformalAssets | null | undefined>(undefined);
  const yahoo = m?.yahoo ?? null;
  useEffect(() => {
    if (!yahoo) return;
    let on = true;
    let got = sharedAssets.get(yahoo);
    if (!got || Date.now() - got.at > 60 * 60_000) {
      got = { at: Date.now(), p: fetchAssets({ data: { yahoo } }).catch(() => null) };
      sharedAssets.set(yahoo, got);
    }
    void got.p.then((d) => { if (on) setData(d); });
    return () => { on = false; };
  }, [fetchAssets, yahoo]);
  if (!m || data === undefined) return null;
  const entry = data?.markets.find((x) => x.yahoo === m.yahoo);
  if (!entry) return null;
  const fund = m.kind === "fund";
  const amt = (x: number) => (fund ? money(x) : x.toLocaleString("en-US", { maximumFractionDigits: x < 10 ? 4 : 2 }));
  const unit = m.kind === "crypto" ? "days" : m.kind === "fx" ? "weekdays" : "sessions";
  const r80 = (h: number) => entry.ranges.find((r) => r.h === h)?.ranges.find((x) => x[0] === 0.8) ?? null;
  const a = r80(5), b = r80(20);
  const held = (h: number) => { const z = m5Assets.horizons.find((x) => x.h === h); return z?.primary && z.methods ? z.methods[z.primary].held["0.8"] : null; };
  const origin = entry.ranges[0]?.origin;
  return (
    <div className={`mt-2 rounded-md border border-border px-3 py-2 ${className}`} data-asset-conformal={m.yahoo}>
      <p className="text-xs font-medium">Range, 5 and 20 {unit} <span className="font-normal text-muted">· new version (conformal) · <TestLink id={m5Assets.registerId}>its test</TestLink></span></p>
      <SaysMeansTrust
        className="mt-1"
        says={`From the close of ${origin}: ${a ? `5 ${unit} on, 80 in 100 between ${amt(a[3])} and ${amt(a[4])}` : ""}${a && b ? "; " : ""}${b ? `20 ${unit} on, between ${amt(b[3])} and ${amt(b[4])}` : ""}${fund ? " (value including payouts)" : ""}.`}
        means="Not a forecast of direction: a band the close should land inside 8 times in 10, read from how far this class of market moved after past days with as wild a recent swing. The older weekly and monthly range above stays, with its own test."
        trust={`On history it held ${in100(held(5))} (5) and ${in100(held(20))} (20), in every class and swing third.${m.kind === "fx" ? ` ${SPOT_NOTE}` : ""}`}
      />
      <LiveRangeNote model="conformal-asset-5" className="mt-1" />
    </div>
  );
}

/** The live line of one chance read through its history table (2026-12-12-m5-chance-table-forward and the drawer entry). */
export function LiveChanceNote({ id, className = "" }: { id: "S" | "G" | "H5" | "D5"; className?: string }) {
  const live = useModels5Live();
  if (live === undefined) return null;
  const c = live?.chances?.chances.find((x) => x.id === id) ?? null;
  return (
    <p className={`text-xs text-muted ${className}`} data-live-chance={id}>
      {c && belowBaseline(c.forward.verdict) ? <span className="text-warn">{demotionWords(c.name, c.forward.n, "the number as issued")} </span> : null}
      {c ? `Live, read through its record: ${c.forward.line}` : "Live record: graded rows are read once the chance record has run."}
    </p>
  );
}

/** The Bitcoin 15-minute estimate's test line: registered against the price-so-far rule; untested against the exchange price. */
export function BtcTestLine({ className = "" }: { className?: string }) {
  const live = useModels5Live();
  if (live === undefined) return null;
  const b = live?.chances?.btc ?? null, x = live?.chances ? exchangeWords(live.chances) : null;
  return (
    <p className={`text-xs text-muted ${className}`} data-btc-test>
      {x ? <>{x.line} <TestLink id={x.registerId}>its test</TestLink></> : "Untested against the exchange price."} {b ? `Against the price-so-far rule: ${b.line}` : "Against the price-so-far rule: the live record has not been read yet."} <TestLink id="2026-12-12-m5-btc15-forward">its test</TestLink>
    </p>
  );
}

/** "On history, when it said about x, it happened y" for a chance whose table is in the kept chance record, then its live line. */
export function ChanceHistoryNote({ id, issued, className = "" }: { id: "S" | "G" | "H5" | "D5"; issued: number | null | undefined; className?: string }) {
  const live = useModels5Live();
  if (live === undefined || issued == null || !Number.isFinite(issued)) return null;
  const c = live?.chances?.chances.find((x) => x.id === id) ?? null;
  if (!c) return null;
  return <p className={`text-xs text-muted ${className}`} data-chance-history={id}>{historyLine(c.table, issued)} Live: {c.forward.line}</p>;
}
