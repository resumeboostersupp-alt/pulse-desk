// signals1: "Signals today" on Today (your starred markets' readings first, then the strongest buy readings across the
// stocks, coins and futures the site reads) and the Signal column the lists sort on. One stored read (kv
// "signals1-today", written after each stored session by the collector step "signals today"); no outside host.
import { useEffect, useMemo, useState } from "react";
import { withSameContracts } from "@/lib/signals/same-contract";
import { useServerFn } from "@tanstack/react-start";
import { loadSignalsToday, type SignalsTodayAnswer } from "@/lib/signals/signal.functions";
import { READING_WORDS, REASON_WORDS, isBuyCode, verdictRank, type Reading, type SignalLite, type VerdictCode } from "@/lib/signals/asset-signal";
import { VerdictBadge } from "@/components/signal-card";

type Kind = "equity" | "crypto" | "fx" | "futures";
type Starred = { id: string; symbol: string; name: string; kind: Kind };

let shared: Promise<SignalsTodayAnswer> | null = null;
let sharedAt = 0;

/** The stored view, read once per page load and shared by every list and the Today strip. */
export function useSignalsToday(): SignalsTodayAnswer | null {
  const ask = useServerFn(loadSignalsToday);
  const [got, setGot] = useState<SignalsTodayAnswer | null>(null);
  useEffect(() => {
    let alive = true;
    if (!shared || Date.now() - sharedAt > 5 * 60_000) {
      sharedAt = Date.now();
      shared = ask().catch(() => ({ view: null, unavailable: "The stored readings could not be reached just now." }));
    }
    shared.then((v) => alive && setGot(v));
    return () => {
      alive = false;
    };
  }, [ask]);
  return got;
}

export type SignalCell = { reading: Reading; rank: number; why: string | null; day: string; code: VerdictCode; reason: string };

/** The verdict code of a stored row; rows stored before stage 3 carry none, so it follows their reading. */
export const codeOf = (reading: Reading, v: number | null | undefined): VerdictCode =>
  (v != null ? v : reading === "buy" ? 1 : reading === "sell" ? -1 : reading === "watch" ? -3 : -6) as VerdictCode;

/** Symbol -> reading for the list columns: stocks from the view's map, coins and futures from their stored copy. */
export function useSignalCells(): { cells: ReadonlyMap<string, SignalCell>; day: string | null; note: string | null; notRead: ReadonlyMap<string, string> } {
  const got = useSignalsToday();
  return useMemo(() => {
    const cells = new Map<string, SignalCell>();
    const v = got?.view;
    // tabs9: a coin the rule could not read carries why (too few daily closes, its exchange did not answer, ...).
    const notRead = new Map(Object.entries(v?.assets?.notRead ?? {}));
    if (!v) return { cells, day: null, note: got?.unavailable ?? (got ? "No stored readings yet: the site writes them after each trading day's close is stored." : null), notRead };
    const why = new Map(v.top.map((x) => [x.s, x.why]));
    const reason = new Map(v.top.map((x) => [x.s, x.reason]));
    for (const [s, [r, rank, code]] of Object.entries(v.all)) {
      const c = codeOf(r, code);
      cells.set(s, { reading: r, rank: code == null ? verdictRank(c, r, 0) ?? 0 : rank, why: why.get(s) ?? null, day: v.day, code: c, reason: reason.get(s) || REASON_WORDS[c] || "" });
    }
    for (const a of v.assets?.rows ?? []) {
      const c = codeOf(a.r, a.v);
      cells.set(a.s, { reading: a.r, rank: verdictRank(c, a.r, a.score) ?? 0, why: a.why, day: a.day, code: c, reason: a.reason || REASON_WORDS[c] || "" });
    }
    // tabs8: micro and mini futures carry their full-size contract's reading (same settlement price), labelled.
    return { cells: withSameContracts(cells), day: v.day, note: null, notRead };
  }, [got]);
}

/** A list cell: BUY or NOT A BUY (with the strength or the short reason), or a dash when the rule was not read. */
export function SignalCellView({ cell, notRead }: { cell: SignalCell | undefined; notRead?: string | null }) {
  if (!cell && notRead) return <span className="text-xs text-muted" title={notRead} data-not-read="">not read<span className="sr-only">: {notRead}</span></span>;
  if (!cell) return <span className="text-xs text-muted" title="Not read: too few stored daily closes, or not in the stored readings.">–</span>;
  const buy = isBuyCode(cell.code);
  return (
    <span title={`Reading: ${READING_WORDS[cell.reading]} on ${cell.day}${cell.why ? `. ${cell.why}` : ""} Not tested yet unless the card on its page says otherwise.`}>
      <VerdictBadge size="sm" buy={buy} strength={buy ? (cell.code === 2 ? "strong" : "weak") : null} reason={cell.reason} sell={cell.code === -1} />
    </span>
  );
}

/** "Buys only": keeps the rows whose stored verdict is BUY. */
export const buysOnly = <T,>(rows: readonly T[], symbolOf: (row: T) => string, cells: ReadonlyMap<string, SignalCell>): T[] => rows.filter((r) => isBuyCode(cells.get(symbolOf(r))?.code));

/** The "Buys only" filter button every list with a Signal column shows. */
export function BuysOnlyToggle({ on, onChange, count }: { on: boolean; onChange: (on: boolean) => void; count?: number }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onChange(!on)} className={`min-h-8 rounded-full border px-2.5 py-0.5 text-xs ${on ? "border-up bg-up/10 font-semibold text-up" : "border-border text-muted hover:text-fg"}`} data-buys-only={on ? "on" : "off"}>
      Buys only{count != null ? ` (${count.toLocaleString("en-US")})` : ""}
    </button>
  );
}

/** Sorts rows by their verdict: strong BUY, weak BUY, then NOT A BUY (watch, no signal, sell); rows with no reading last. */
export function bySignal<T>(rows: readonly T[], symbolOf: (row: T) => string, cells: ReadonlyMap<string, SignalCell>, desc = true): T[] {
  return [...rows].sort((a, b) => {
    const x = cells.get(symbolOf(a))?.rank;
    const y = cells.get(symbolOf(b))?.rank;
    if (x == null && y == null) return symbolOf(a).localeCompare(symbolOf(b));
    if (x == null) return 1;
    if (y == null) return -1;
    return (desc ? y - x : x - y) || symbolOf(a).localeCompare(symbolOf(b));
  });
}

const kindOf = (s: string): Kind => (s.endsWith("=F") ? "futures" : /-USD$/.test(s) ? "crypto" : "equity");

export function SignalsToday({ watch, onOpen }: { watch: readonly Starred[]; onOpen: (m: Starred) => void }) {
  const got = useSignalsToday();
  const v = got?.view ?? null;
  const rows = useMemo(() => {
    if (!v) return { starred: [] as Array<SignalLite & { kind: Kind }>, strongest: [] as Array<SignalLite & { kind: Kind }> };
    const full = new Map<string, SignalLite>([...v.top, ...(v.assets?.rows ?? [])].map((x) => [x.s, x]));
    const starred: Array<SignalLite & { kind: Kind }> = [];
    for (const w of watch) {
      const lite = full.get(w.symbol) ?? full.get(w.id);
      const r = v.all[w.symbol];
      if (lite) starred.push({ ...lite, kind: w.kind });
      else if (r) starred.push({ s: w.symbol, n: w.name, r: r[0], score: 0, why: "", rule: "", tested: false, note: "Open its page for the rule and its record", close: 0, day: v.day, kind: w.kind, v: codeOf(r[0], r[2]), reason: REASON_WORDS[codeOf(r[0], r[2])] ?? "" });
    }
    const rankOf = (x: SignalLite) => v.all[x.s]?.[1] ?? verdictRank(codeOf(x.r, x.v), x.r, x.score) ?? 0;
    starred.sort((a, b) => rankOf(b) - rankOf(a));
    const seen = new Set(starred.map((x) => x.s));
    const buys = [...v.top, ...(v.assets?.rows ?? [])]
      .filter((x) => isBuyCode(codeOf(x.r, x.v)) && !seen.has(x.s))
      .sort((a, b) => rankOf(b) - rankOf(a))
      .slice(0, 12)
      .map((x) => ({ ...x, kind: kindOf(x.s) }));
    return { starred: starred.slice(0, 12), strongest: buys };
  }, [v, watch]);

  const item = (x: SignalLite & { kind: Kind }) => (
    <li key={x.s} className="flex min-w-0 items-start gap-2 py-1">
      <VerdictBadge size="sm" buy={isBuyCode(codeOf(x.r, x.v))} strength={isBuyCode(codeOf(x.r, x.v)) ? (codeOf(x.r, x.v) === 2 ? "strong" : "weak") : null} reason={x.reason || REASON_WORDS[codeOf(x.r, x.v)] || ""} sell={x.r === "sell"} />
      <button type="button" onClick={() => onOpen({ id: x.s, symbol: x.s, name: x.n, kind: x.kind })} className="min-w-0 text-left text-sm hover:text-primary" title={x.why || undefined}>
        <span className="font-mono font-medium">{x.s}</span> <span className="text-muted">{x.n !== x.s ? x.n : ""}</span>
        <span className="block truncate text-[11px] text-muted">Reading: {READING_WORDS[x.r]} · {x.note ?? (x.tested ? "Named by a rule whose test passed" : "Not tested yet")}</span>
      </button>
    </li>
  );

  return (
    <section aria-label="Signals today" className="card mb-4 p-3" data-signals-today>
      <p className="text-xs text-muted">
        <span className="font-semibold text-fg">Signals today</span> · what the site&apos;s rules read after the last stored close · open a name for its record
      </p>
      {!v ? (
        <p className="mt-2 text-sm text-muted">{got ? got.unavailable ?? "No stored readings yet. The site writes them after each trading day's close is stored." : "Reading the stored readings…"}</p>
      ) : (
        <>
          <div className="mt-2 grid gap-3 md:grid-cols-2">
            <div>
              <h3 className="text-sm font-semibold">Your starred markets</h3>
              {rows.starred.length ? <ul className="divide-y divide-border">{rows.starred.map(item)}</ul> : <p className="mt-1 text-xs text-muted">{watch.length ? "None of your starred markets has a stored reading yet." : "Star a market (the ☆ on its page) to see its reading here first."}</p>}
            </div>
            <div>
              <h3 className="text-sm font-semibold">Today&apos;s BUYs, strongest first</h3>
              {rows.strongest.length ? <ul className="divide-y divide-border">{rows.strongest.map(item)}</ul> : <p className="mt-1 text-xs text-muted">No BUY on the last stored trading day.</p>}
            </div>
          </div>
          <p className="mt-2 text-[11px] text-muted">
            Stocks: {v.read.toLocaleString("en-US")} read on {v.day} ({v.counts.buy.toLocaleString("en-US")} buy, {v.counts.watch.toLocaleString("en-US")} watch, {v.counts.none.toLocaleString("en-US")} no signal, {v.counts.sell.toLocaleString("en-US")} sell), from {v.source}.
            {v.assets ? ` Coins and futures: ${v.assets.rows.length} read on ${v.assets.day}, from the daily charts the breakout check reads.` : " Coins and futures: no stored readings yet."} BUY means the indicator rule reads Buy, or a rule whose test passed picked it, and no Sell disagrees. Strong BUYs come first. The indicator rule is not tested yet (register 2026-12-14-signals1-indicator-rule-forward). These are readings, not orders.
          </p>
        </>
      )}
    </section>
  );
}
