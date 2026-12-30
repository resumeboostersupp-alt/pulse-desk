// signals1: "Signals today" on Today (your starred markets' readings first, then the strongest buy readings across the
// stocks, coins and futures the site reads) and the Signal column the lists sort on. One stored read (kv
// "signals1-today", written after each stored session by the collector step "signals today"); no outside host.
import { useEffect, useMemo, useState } from "react";
import { withSameContracts } from "@/lib/signals/same-contract";
import { useServerFn } from "@tanstack/react-start";
import { loadSignalsToday, loadWideReadings, type SignalsTodayAnswer } from "@/lib/signals/signal.functions";
import { mergeWide, wideAsk, wideCell, type WideReading } from "@/lib/signals/wide-cells";
import { READING_WORDS, REASON_WORDS, isBuyCode, verdictRank, type Reading, type SignalLite, type VerdictCode } from "@/lib/signals/asset-signal";
import { VerdictBadge } from "@/components/signal-card";
import { PhoneList, phoneCut } from "@/components/ui/phone-list";
import { marketHref, screenerHref } from "@/lib/market-address";
import { boardOfAsset, boardOfKind, verdictWord, type Board } from "@/lib/rating-words";
import { SinceCall } from "@/components/since-call";
import { lineageNote } from "@/lib/lineage";
import { kindOfStored, pastWords, type PastWords } from "@/lib/sig22/shown";
import { SessionAsOf } from "@/components/ui/session-as-of";
import { useCatalystIndex } from "@/components/catalysts";
import { recordOfLite } from "@/lib/catalysts";
import { newYorkNow } from "@/lib/nyse-calendar";
import { reportSoon } from "@/lib/report-soon";
import type { ShownLite } from "@/lib/buys6/shown-views";
import { OTHERS_LINE, PAST_LINE, RULE_LINE, type StockState } from "@/lib/buys6/shown";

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
    if (!shared || Date.now() - sharedAt > 60_000) {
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

export type SignalCell = { reading: Reading; rank: number; why: string | null; day: string; code: VerdictCode; reason: string; /** buys9: the session the word is for, when it is not `day`. */ wordDay?: string; /** tests1: whose words the badge takes when the cell is not a common stock. */ board?: Board; /** sig22: the words about the rule's own test on this coin, future or currency. */ past?: PastWords | null };

/** The verdict code of a stored row; rows stored before stage 3 carry none, so it follows their reading. */
export const codeOf = (reading: Reading, v: number | null | undefined): VerdictCode =>
  (v != null ? v : reading === "buy" ? 1 : reading === "sell" ? -1 : reading === "watch" ? -3 : -6) as VerdictCode;

// tabs10: the Screener's readings for listed stocks outside the view (every US stock outside the nightly scan), asked
// once per symbol per page load and shared by every list: one reading per stock site-wide (wide-cells.ts).
const wideGot = new Map<string, WideReading>();
const wideWhy = new Map<string, string>();
const wideAsked = new Set<string>();
const wideQueue = new Set<string>();
const wideSubs = new Set<() => void>();
let wideTimer: ReturnType<typeof setTimeout> | null = null;
function askWide(symbols: readonly string[]) {
  for (const s of symbols) wideQueue.add(s);
  if (wideTimer || !wideQueue.size) return;
  wideTimer = setTimeout(() => {
    wideTimer = null;
    const batch = [...wideQueue];
    wideQueue.clear();
    for (const s of batch) wideAsked.add(s);
    loadWideReadings({ data: { symbols: batch } })
      .then((a) => {
        for (const [s, w] of Object.entries(a.rows)) wideGot.set(s, w);
        for (const [s, why] of Object.entries(a.notRead)) wideWhy.set(s, why);
        // A failed read is asked again by the next list that needs it.
        if (a.unavailable) for (const s of batch) if (!wideGot.has(s)) wideAsked.delete(s);
      })
      .catch(() => batch.forEach((s) => wideAsked.delete(s)))
      .finally(() => wideSubs.forEach((f) => f()));
  }, 40);
}

/**
 * Symbol -> reading for the list columns: stocks from the view's map, coins and futures from their stored copy, and
 * (tabs10) with `symbols`, each listed stock the view does not read from its Screener row.
 */
export function useSignalCells(symbols?: readonly string[]): { cells: ReadonlyMap<string, SignalCell>; day: string | null; note: string | null; notRead: ReadonlyMap<string, string>; /** buys6: the stricter rule's note for stock lists. */ strictNote: string | null; /** e2e15: why the stock BUYs are what they are (buys6/shown.ts stockState). */ stock: StockState | null } {
  const got = useSignalsToday();
  const [wideVer, setWideVer] = useState(0);
  useEffect(() => {
    const f = () => setWideVer((x) => x + 1);
    wideSubs.add(f);
    return () => void wideSubs.delete(f);
  }, []);
  const asked = symbols ? symbols.join(",") : "";
  const base = useMemo(() => {
    const cells = new Map<string, SignalCell>();
    const v = got?.view;
    // tabs9: a coin the rule could not read carries why (too few daily closes, its exchange did not answer, ...).
    const notRead = new Map(Object.entries(v?.assets?.notRead ?? {}));
    if (!v) return { cells, day: null, note: got?.unavailable ?? (got ? "No stored readings yet: the site writes them after each trading day's close is stored." : null), notRead, strictNote: null, stock: null };
    const why = new Map(v.top.map((x) => [x.s, x.why]));
    const reason = new Map(v.top.map((x) => [x.s, x.reason]));
    for (const [s, [r, rank, code, wordDay]] of Object.entries(v.all)) {
      const c = codeOf(r, code);
      cells.set(s, { reading: r, rank: code == null ? verdictRank(c, r, 0) ?? 0 : rank, why: why.get(s) ?? null, day: v.day, code: c, reason: reason.get(s) || REASON_WORDS[c] || "", wordDay });
    }
    for (const a of v.assets?.rows ?? []) {
      const c = codeOf(a.r, a.v);
      cells.set(a.s, { reading: a.r, rank: verdictRank(c, a.r, a.score) ?? 0, why: a.why, day: a.day, code: c, reason: a.reason || REASON_WORDS[c] || "", board: boardOfAsset(a.s), past: pastWords(kindOfStored(a.s), a.s) });
    }
    // tabs8: micro and mini futures carry their full-size contract's reading (same settlement price), labelled.
    return { cells: withSameContracts(cells), day: v.day, note: null, notRead, strictNote: v.strictNote, stock: v.stock };
  }, [got]);
  useEffect(() => {
    // Asked once the view is in, for the listed stocks it does not read.
    if (!asked || !got) return;
    askWide(wideAsk(asked.split(","), base.cells, wideAsked));
  }, [asked, got, base]);
  return useMemo(() => {
    if (!asked || (!wideGot.size && !wideWhy.size)) return base;
    const listed = new Set(asked.split(","));
    const wide = new Map([...wideGot].filter(([s]) => listed.has(s)));
    const notRead = new Map(base.notRead);
    for (const s of listed) if (!base.cells.has(s) && !wide.has(s) && wideWhy.has(s) && !notRead.has(s)) notRead.set(s, wideWhy.get(s)!);
    return { ...base, cells: mergeWide(base.cells, wide, wideCell), notRead };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, asked, wideVer]);
}

/** A list cell: BUY or NOT A BUY (with the strength or the short reason), or a dash when the rule was not read. */
export function SignalCellView({ cell, notRead }: { cell: SignalCell | undefined; notRead?: string | null }) {
  if (!cell && notRead) return <span className="text-xs text-muted" title={notRead} data-not-read="">not read<span className="sr-only">: {notRead}</span></span>;
  if (!cell) return <span className="text-xs text-muted" title="Not read: too few stored daily closes, or not in the stored readings.">–</span>;
  const buy = isBuyCode(cell.code);
  return (
    <span title={`Reading: ${READING_WORDS[cell.reading]} on ${cell.day}${cell.why ? `. ${cell.why}` : ""}`}>
      <VerdictBadge size="sm" board={cell.board} buy={buy} strength={buy ? (cell.code === 2 ? "strong" : "weak") : null} reason={cell.reason} sell={cell.code === -1} wordDay={cell.wordDay} past={cell.past} />
    </span>
  );
}

/**
 * tabs10: a listed stock's two addresses, its market page and its Screener row, beside its ticker. Small links
 * (each named in full for screen readers) so a list row does not grow.
 */
export function StockLinks({ symbol, page = true }: { symbol: string; page?: boolean }) {
  const link = "cell-tap inline-flex min-h-6 items-center text-[11px] text-muted underline decoration-border underline-offset-2 hover:text-fg hover:decoration-fg";
  return (
    <span className="inline-flex items-center gap-1.5" data-stock-links={symbol} onClick={(e) => e.stopPropagation()}>
      {page && <a href={marketHref(symbol)} className={link} aria-label={`${symbol}'s market page`}>page</a>}
      <a href={screenerHref(symbol)} className={link} aria-label={`${symbol} in the Screener`}>screener</a>
    </span>
  );
}

/** tabs10: a listed stock's one reading (the list's useSignalCells(symbols)) and its two addresses, for lists without a Signal column. */
export function StockSignal({ symbol, read, page = true }: { symbol: string; read: ReturnType<typeof useSignalCells>; page?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" data-stock-signal={symbol}>
      <SignalCellView cell={read.cells.get(symbol)} notRead={read.notRead.get(symbol)} />
      <StockLinks symbol={symbol} page={page} />
    </span>
  );
}

/**
 * e2e15: the one sentence that says why a page's stock BUYs are what they are: SPY under its 200-day average (no stock is
 * a BUY), the close not checked yet, no stock met the rule, or how far SPY is above the line. The place is held while the
 * readings load, so nothing under it moves.
 */
export function StockBuyState({ read, className = "" }: { read: { stock: StockState | null; note: string | null }; className?: string }) {
  return <p className={`min-h-12 text-xs text-muted sm:min-h-4 ${className}`} data-stock-state={read.stock?.state ?? "reading"}>{read.stock?.line || read.note || ""}</p>;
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

/**
 * tabs10: while the stored view is read, the section holds the height it will have (the two lists' headings, a row a
 * starred market, the 12 strongest BUYs and the footnote), drawn with the same rows made invisible, so Today does not
 * jump when the readings land (the live check measured the page under it moving 573 to 637 px).
 */
/**
 * tabs38: the calls list across the whole card in two columns (computer width) when no starred market has a reading. A
 * row's top rule comes from the row above it in the same column: none on the first row of each column (the first on a
 * phone, where it is one column).
 */
/** uiux9: a phone starts the strongest calls with this many (the holder keeps the same cut, so nothing moves when they land). */
const CALLS_PHONE_FIRST = 5;
const CALLS_TWO_COLUMNS = "grid md:grid-cols-2 md:gap-x-6 [&>li]:border-t [&>li]:border-border [&>li:first-child]:border-t-0 md:[&>li:nth-child(2)]:border-t-0";

function SignalsTodayHolder({ starred }: { starred: number }) {
  const row = (k: number) => (
    <li key={k} className="flex min-w-0 items-start gap-2 py-1">
      <VerdictBadge size="sm" buy strength="weak" reason="" tag="under" />
      <span className="min-w-0 text-sm">
        <span className="font-mono font-medium">XXXX</span> <span className="text-muted">Company name</span>
        <span className="block truncate text-[11px] text-muted">Reading: Buy signal · Not tested yet</span>
        <span className="block truncate text-[11px] text-muted">Dec 18 close 12.10</span>
      </span>
    </li>
  );
  return (
    <div className="relative">
      <p role="status" className="absolute inset-x-0 top-8 z-[1] text-center text-sm text-muted">Reading the stored readings…</p>
      <div className="invisible" aria-hidden="true" data-signals-holder>
        <div className={`mt-2 grid gap-3 ${starred ? "md:grid-cols-2" : ""}`}>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">Your starred markets</h3>
            {starred ? <ul className="divide-y divide-border">{Array.from({ length: starred }, (_, i) => row(i))}</ul> : <p className="mt-1 text-xs text-muted">Star a market (the ☆ on its page) to see its reading here first.</p>}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">Today&apos;s {verdictWord("stocks-indicator", true)} calls, strongest first</h3>
            <ul className={`${starred ? "divide-y divide-border" : CALLS_TWO_COLUMNS} ${phoneCut(CALLS_PHONE_FIRST, 12, false)}`}>{Array.from({ length: 12 }, (_, i) => row(i))}</ul>
            <span className="block min-h-11 sm:hidden" />
          </div>
        </div>
        <p className="mt-2 text-[11px] text-muted">
          Stocks: the count read on the last stored day (how many buy, watch, no signal and sell), from the stored daily closes. Coins and futures: the count read that day, from the daily charts the breakout check reads. {RULE_LINE} {PAST_LINE} {OTHERS_LINE} These are readings, not orders.
        </p>
      </div>
    </div>
  );
}

export function SignalsToday({ watch, onOpen }: { watch: readonly Starred[]; onOpen: (m: Starred) => void }) {
  const got = useSignalsToday();
  const v = got?.view ?? null;
  const noStock = v?.stock && v.stock.state !== "some" ? v.stock : null;
  const rows = useMemo(() => {
    if (!v) return { starred: [] as Array<ShownLite & { kind: Kind }>, strongest: [] as Array<ShownLite & { kind: Kind }> };
    const full = new Map<string, ShownLite>([...v.top, ...(v.assets?.rows ?? [])].map((x) => [x.s, x]));
    const starred: Array<ShownLite & { kind: Kind }> = [];
    for (const w of watch) {
      const lite = full.get(w.symbol) ?? full.get(w.id);
      const r = v.all[w.symbol];
      if (lite) starred.push({ ...lite, kind: w.kind });
      else if (r) starred.push({ s: w.symbol, n: w.name, r: r[0], score: 0, why: "", rule: "", tested: false, note: "Open its page for the rule and its record", close: 0, day: v.day, kind: w.kind, v: codeOf(r[0], r[2]), reason: REASON_WORDS[codeOf(r[0], r[2])] ?? "", wordDay: r[3] });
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

  const assetSet = useMemo(() => new Set((v?.assets?.rows ?? []).map((a) => a.s)), [v]);

  // tabs25: a stock that reports soon says so beside its call: a BUY into a report is a different trade.
  const idx = useCatalystIndex()?.index ?? null;
  const reports = (x: { s: string; kind: Kind }) => (idx && x.kind === "equity" ? reportSoon(recordOfLite(x.s, idx.recs[x.s]).earnings, newYorkNow(Date.now()).day) : null);

  const item = (x: ShownLite & { kind: Kind }) => {
    const soon = reports(x);
    return (
    <li key={x.s} className="flex min-w-0 items-start gap-2 py-1">
      {/* uiux9: a call named by a rule whose test passed keeps the full badge; an untested one is drawn quieter with the Untested tag. */}
      <VerdictBadge size="sm" past={assetSet.has(x.s) ? pastWords(kindOfStored(x.s), x.s) : null} board={assetSet.has(x.s) ? boardOfAsset(x.s) : boardOfKind(x.kind)} buy={isBuyCode(codeOf(x.r, x.v))} strength={isBuyCode(codeOf(x.r, x.v)) ? (codeOf(x.r, x.v) === 2 ? "strong" : "weak") : null} reason={x.reason || REASON_WORDS[codeOf(x.r, x.v)] || ""} sell={x.r === "sell"} tested={x.tested && x.kind !== "equity"} tag="under" wordDay={x.wordDay} />
      <button type="button" onClick={() => onOpen({ id: x.s, symbol: x.s, name: x.n, kind: x.kind })} className="min-w-0 text-left text-sm hover:text-primary" title={x.why || undefined}>
        <span className="font-mono font-medium">{x.s}</span>{soon ? <span className="ml-1 whitespace-nowrap text-xs text-warn" title={soon.title} data-report-soon="">{soon.word}</span> : null} <span className="text-muted">{x.n !== x.s ? x.n : ""}</span>
        {/* tabs39: the rule's record ("Rule not tested yet · judged by …") was cut after "Rul…" on a phone (key shot
            today@phone, run 51528287152). A Buy reading no longer repeats "Reading: Buy signal" beside its LEANS UP
            badge, and the line may take two lines; still clipped inside the card, never widening it. */}
        <span className="line-clamp-2 text-[11px] text-muted" data-reading-line="">{x.r === "buy" && isBuyCode(codeOf(x.r, x.v)) ? "" : `Reading: ${READING_WORDS[x.r]} · `}{x.note ?? (x.tested && x.kind !== "equity" ? "Named by a rule whose test passed" : "Not tested yet")}</span>
        {/* tabs21: the close the reading was made on, and the move since once the stream has a newer print. */}
        <SinceCall symbol={x.s} kind={x.kind} close={x.close} day={x.day} />
      </button>
    </li>
    );
  };

  return (
    <section aria-label="Signals today" className="card mb-4 p-3" data-signals-today>
      <p className="text-xs text-muted">
        <span className="font-semibold text-fg" data-lineage="stock-close" title={lineageNote("stock-close")}>Signals today</span> · what the site&apos;s rules read after the last stored close · open a name for its record
      </p>
      {!v && got ? (
        <p className="mt-2 text-sm text-muted">{got.unavailable ?? "No stored readings yet. The site writes them after each trading day's close is stored."}</p>
      ) : !v ? (
        <SignalsTodayHolder starred={Math.min(12, watch.length)} />
      ) : (
        <>
          {/* tabs35: each column may shrink below its longest line (min-w-0); the one-line "Reading: …" rows are cut with an
              ellipsis inside the card instead of widening it past a phone's screen (live check key shot, Today at 375 px). */}
          {/* tabs38: with no starred reading, the left column held one line beside twelve calls (key shot today@wide, run
              51508659654); the note is one line above and the calls run in two columns across the card instead. */}
          <div className={`mt-2 grid gap-3 ${rows.starred.length ? "md:grid-cols-2" : ""}`} data-signals-stars={rows.starred.length ? "" : "none"}>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">Your starred markets</h3>
              {rows.starred.length ? <ul className="divide-y divide-border">{rows.starred.map(item)}</ul> : <p className="mt-1 text-xs text-muted">{watch.length ? "None of your starred markets has a stored reading yet." : "Star a market (the ☆ on its page) to see its reading here first."}</p>}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">Today&apos;s {verdictWord("stocks-indicator", true)} calls, strongest first</h3>
              {/* e2e15: a day with no stock BUY says why above the funds, coins and futures left on the list. */}
              {noStock ? <p className="mt-1 text-sm" data-stock-state={noStock.state}>{noStock.line}</p> : null}
              {/* uiux9 item 5 (Today on a phone, 11,000+ px): the first five calls, then "Show all 12 calls"; a computer shows all. */}
              {rows.strongest.length ? <PhoneList first={CALLS_PHONE_FIRST} total={rows.strongest.length} noun="calls" className={rows.starred.length ? "divide-y divide-border" : CALLS_TWO_COLUMNS}>{rows.strongest.map(item)}</PhoneList> : <p className="mt-1 text-xs text-muted">No {noStock ? "fund, coin or future reads" : "other market reads"} {verdictWord("stocks-indicator", true)} on the last stored trading day.</p>}
            </div>
          </div>
          <p className="mt-2 text-[11px] text-muted">
            <SessionAsOf day={v.day} className="mr-1" />
            Stocks: {v.read.toLocaleString("en-US")} read on {v.day} ({v.counts.buy.toLocaleString("en-US")} buy, {v.counts.watch.toLocaleString("en-US")} watch, {v.counts.none.toLocaleString("en-US")} no signal, {v.counts.sell.toLocaleString("en-US")} sell), from {v.source}.
            {v.assets ? ` Coins and futures: ${v.assets.rows.length} read on ${v.assets.day}, from the daily charts the breakout check reads.` : " Coins and futures: no stored readings yet."} <span data-strict-note="">{noStock ? `${RULE_LINE} ${PAST_LINE}` : v.strictNote}</span> {OTHERS_LINE} These are readings, not orders.
          </p>
        </>
      )}
    </section>
  );
}
