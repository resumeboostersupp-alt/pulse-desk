// signals1 (owner 2026-12-14: "We need to give buying signals and indicators that are easy to read"): the Signal card at
// the top of every stock, fund, coin and futures page. One reading (Buy signal, Watch, No signal, Sell signal) with the
// rule that fired and that rule's own record, then six indicator chips with a traffic light and one line each.
// The arithmetic is src/lib/signals/asset-signal.ts; the records are read from the shipped results files
// (src/lib/signals/records.ts). Stocks and funds read their stored daily closes; other markets read this page's own
// daily chart (no new request). No orders, no sizes: it says what the rule says and how it has done.
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadAssetSignal, type AssetSignalAnswer } from "@/lib/signals/signal.functions";
import { ModelRating } from "@/components/model-rating";
import {
  COMPOSITE_ID, READING_LIGHT, READING_WORDS, cardReading, untested, indicatorRead, indicatorRule, recordLine, recordPasses, verdictOf,
  type Chip, type DayBar, type Light, type MarketKind, type Reading, type RuleRecord,
} from "@/lib/signals/asset-signal";

const LIGHT: Record<Light, { text: string; edge: string; dot: string; word: string }> = {
  green: { text: "text-up", edge: "border-up/50", dot: "bg-up", word: "green" },
  red: { text: "text-down", edge: "border-down/50", dot: "bg-down", word: "red" },
  amber: { text: "text-warn", edge: "border-warn/50", dot: "bg-warn", word: "amber" },
  grey: { text: "text-muted", edge: "border-border", dot: "bg-muted", word: "grey" },
};

/**
 * stage 3 (owner: "You need To clearly indicate if something is a buy or not"): the one binary verdict, BUY (green) or
 * NOT A BUY (red for a sell, else grey), with the strength word or the one short reason. Large on the card, small in
 * lists and on Today. The finer reading and the honesty line sit under it, smaller.
 */
export function VerdictBadge({ buy, strength, reason, sell = false, size = "lg" }: { buy: boolean; strength: "strong" | "weak" | null; reason: string; sell?: boolean; size?: "lg" | "sm" }) {
  const tone = buy ? "border-up bg-up/10 text-up" : sell ? "border-down/60 text-down" : "border-border text-muted";
  const big = size === "lg";
  return (
    <span data-verdict={buy ? "buy" : "not-a-buy"} className={`inline-flex flex-col ${big ? "" : "leading-tight"}`}>
      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border-2 font-extrabold tracking-wide ${tone} ${big ? "px-3 py-1 text-2xl" : "px-1.5 py-0 text-xs"}`}>
        {buy ? "BUY" : "NOT A BUY"}
        {buy && strength ? <span className={`font-semibold ${big ? "text-sm" : "text-[10px]"}`}>{strength}</span> : null}
      </span>
      {!buy && reason ? <span className={`${big ? "mt-1 text-sm" : "text-[10px]"} text-muted`}>{reason}</span> : null}
    </span>
  );
}

/** The reading as a badge: colour plus a dot plus the word, so it never rests on colour alone. */
export function ReadingBadge({ reading, small = false }: { reading: Reading; small?: boolean }) {
  const l = LIGHT[READING_LIGHT[reading]];
  return (
    <span data-reading={reading} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border ${l.edge} ${l.text} ${small ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-sm"} font-semibold`}>
      <span className={`${small ? "h-1.5 w-1.5" : "h-2 w-2"} rounded-full ${l.dot}`} aria-hidden="true" />
      {READING_WORDS[reading]}
    </span>
  );
}

function RecordText({ record }: { record: RuleRecord }) {
  return (
    <span className={record.tested ? "" : "text-muted"}>
      {recordLine(record)}
      <span className="ml-1 font-mono text-[11px] text-muted">({record.registerId})</span>
    </span>
  );
}

function ChipBox({ chip, record }: { chip: Chip; record: RuleRecord | null }) {
  const l = LIGHT[chip.light];
  const tested = record?.tested ? `Its direction was tested: ${record.verdict} (hit ${Math.round((record.hit ?? 0) * 100)}% vs ${Math.round((record.baseHit ?? 0) * 100)}% base rate, ${record.horizon}).` : "Not tested yet as a signal.";
  return (
    <li className={`rounded-lg border ${l.edge} bg-surface px-3 py-2`} data-chip={chip.id} data-light={chip.light}>
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <span className={`h-2 w-2 shrink-0 rounded-full ${l.dot}`} aria-hidden="true" />
        <span>{chip.label}</span>
        <span className="sr-only">: {l.word}</span>
      </p>
      <p className={`mt-0.5 text-sm font-semibold ${l.text}`}>{chip.value}</p>
      <p className="mt-0.5 text-xs leading-snug">{chip.line}</p>
      <p className="mt-0.5 text-[11px] leading-snug text-muted">{tested}</p>
    </li>
  );
}

type ChartBar = { t: number; c: number; v?: number };

const NO_ANSWER: AssetSignalAnswer = { bars: null, barsSource: null, bench: [], firing: [], boardAt: null, ruleRecord: untested(COMPOSITE_ID, "20 trading days"), chipRecords: {}, stored: null, context: [], unavailable: null };

const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

export function SignalCard({ kind, id, symbol, chartBars, chartSource }: { kind: MarketKind; id: string; symbol: string; chartBars: readonly ChartBar[] | null; chartSource: string }) {
  const ask = useServerFn(loadAssetSignal);
  const [got, setGot] = useState<{ id: string; value: AssetSignalAnswer } | null>(null);
  useEffect(() => {
    let alive = true;
    ask({ data: { kind, id } }).then((value) => alive && setGot({ id, value })).catch(() => alive && setGot({ id, value: { ...NO_ANSWER, unavailable: "The store could not be reached just now." } }));
    return () => {
      alive = false;
    };
  }, [ask, kind, id]);
  const answer = got?.id === id ? got.value : null;
  const loading = got?.id !== id;

  const read = useMemo(() => {
    const stored = answer?.bars && answer.bars.length >= 2 ? answer.bars : null;
    // Finished days only: today's bar (UTC) is still moving until 22:00 UTC, after the US close and the coins' midnight.
    const now = new Date();
    const openDay = now.getUTCHours() >= 22 && kind !== "crypto" ? null : now.toISOString().slice(0, 10);
    const chart: DayBar[] | null = chartBars && chartBars.length >= 2 ? chartBars.filter((b) => Number.isFinite(b.c) && b.c > 0 && dayOf(b.t) !== openDay).map((b) => ({ day: dayOf(b.t), close: b.c, volume: typeof b.v === "number" ? b.v : null })) : null;
    // A stock's stored closes when the store holds a full year; else this page's own chart.
    const useStored = stored && (stored.length >= 210 || !chart || chart.length < stored.length);
    const bars = useStored ? stored : chart;
    if (!bars) return null;
    const r = indicatorRead(bars, kind, answer?.bench ?? []);
    if (!r) return null;
    return { r, source: useStored ? answer!.barsSource ?? "stored daily closes" : chartSource };
  }, [answer, chartBars, kind, chartSource]);

  // Until this page's daily chart is in, a coin, future or currency (or a stock with no stored closes) has nothing to read.
  const waitingForChart = !read && !(answer?.bars && answer.bars.length >= 2) && !chartBars;
  const card = useMemo(() => {
    if (!read && (!answer || waitingForChart)) return null;
    const rule = read ? indicatorRule(read.r.facts, read.r.bars) : null;
    const c = cardReading(rule, answer?.firing ?? [], answer?.ruleRecord);
    return { ...c, verdict: verdictOf(c, rule, read?.r.facts ?? null) };
  }, [read, answer, waitingForChart]);

  const head = (
    <p className="mb-2 text-xs text-muted">
      <span className="font-semibold text-fg">Signal</span> · what the site&apos;s rules say about {symbol} today, and how each rule has done
    </p>
  );
  if (!card) {
    return (
      <section aria-label="Signal" className="card mb-4 p-3" data-signal-card="empty">
        {head}
        <p className="text-sm text-muted">{loading ? "Reading the stored closes…" : waitingForChart ? "Waiting for this page's daily chart…" : answer?.unavailable ?? "No daily closes for this market yet, so there is no reading."}</p>
      </section>
    );
  }
  const stored = answer?.stored ?? null;
  return (
    <section aria-label="Signal" className="card mb-4 p-3" data-signal-card={card.reading}>
      {head}
      <div className="mb-2" data-signal-verdict={card.verdict.buy ? "buy" : "not-a-buy"}>
        <VerdictBadge buy={card.verdict.buy} strength={card.verdict.strength} reason={card.verdict.reason} sell={card.reading === "sell"} />
        <p className="mt-1 text-[11px] text-muted">{card.verdict.honesty}</p>
        {kind === "equity" ? <ModelRating symbol={id} passingRuleBuy={card.verdict.buy && recordPasses(card.record)} /> : null}
      </div>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <span className="text-xs text-muted">Reading:</span>
        <ReadingBadge reading={card.reading} small />
        <div className="min-w-0 flex-1 text-sm">
          <p>{card.sentence}</p>
          <p className="mt-1 text-xs">
            <span className="text-muted">Rule: </span>
            {card.ruleName}
            <span className="text-muted"> · Record: </span>
            <RecordText record={card.record} />
          </p>
          {card.also.length ? (
            <ul className="mt-1 space-y-0.5 text-xs">
              {card.also.map((a) => (
                <li key={a.name}>
                  <span className="text-muted">Also: </span>
                  {a.name} reads <ReadingBadge reading={a.reading} small /> · <RecordText record={a.record} />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
      {read ? (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Indicators">
          {read.r.chips.map((c) => (
            <ChipBox key={c.id} chip={c} record={answer?.chipRecords?.[c.id] ?? null} />
          ))}
        </ul>
      ) : null}
      {answer?.context?.length ? (
        <div className="mt-3">
          <p className="text-xs font-semibold text-muted">Context (not part of the reading)</p>
          <ul className="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Context">
            {answer.context.map((c) => (
              <li key={c.id} className="rounded-lg border border-border bg-surface px-3 py-2" data-context={c.id}>
                <p className="text-xs text-muted">{c.label}</p>
                <p className="mt-0.5 text-sm font-semibold">{c.value}</p>
                <p className="mt-0.5 text-xs leading-snug">{c.line}</p>
                <p className="mt-0.5 text-[11px] leading-snug text-muted">
                  Not tested yet as a signal. From {c.source}{c.asOf ? `, as of ${c.asOf}` : ""}.
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="mt-2 text-[11px] text-muted">
        {read ? <>Computed from {read.source}, {read.r.bars.toLocaleString("en-US")} daily closes through {read.r.asOf}; SPY from the site&apos;s stored closes{answer?.bench.length ? ` through ${answer.bench[answer.bench.length - 1].day}` : " (not stored, so no strength reading)"}. </> : null}
        {answer?.boardAt ? <>Today&apos;s board was worked out {answer.boardAt.slice(0, 16).replace("T", " ")} UTC. </> : null}
        {stored ? <>The nightly stored reading for {stored.s} ({stored.day}) was {READING_WORDS[stored.r]}. </> : null}
        These are rule readings and their records, not orders: the site gives no sizes and no instructions.
      </p>
    </section>
  );
}
