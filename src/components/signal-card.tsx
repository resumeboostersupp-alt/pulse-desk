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
import { LaggardWarning } from "@/components/laggard-warning";
import { STRONG_NOTE } from "@/lib/sig3/strong";
import { PhoneFold } from "@/components/ui/phone-list";
import { learn8Bases } from "@/lib/learn/learn8-arms";
import { cardHistoryLine, cardHistoryShown } from "@/lib/learn/learn8-words";
import { boardOfKind as boardOfMarketKind, ratingWords, type Board } from "@/lib/rating-words";
import { leadRead, quietUntested, testStatus } from "@/lib/uiux9/lead";
import { TRUST_MARK, TRUST_MARK_WHY, trustMarked } from "@/lib/sig13/trust-band";
import { UntestedTag } from "@/components/uiux9/untested-tag";
import { pastWords, type PastWords } from "@/lib/sig22/shown";
import { ratingEvidence, type StockBoard } from "@/lib/rating-evidence";
import { buyNote } from "@/lib/buys11/words";
import { isMiss, missLine, strictEvidence, strictNote } from "@/lib/buys6/shown";
import { WordDay } from "@/components/word-day";
import { shownVerdict } from "@/lib/buys6/shown-views";
import {
  COMPOSITE_ID, READING_LIGHT, READING_WORDS, cardReading, untested, ruleRecordFor, indicatorRead, indicatorRule, recordLine, recordPasses, verdictOf,
  type Chip, type DayBar, type Light, type MarketKind, type Reading, type RuleRecord,
} from "@/lib/signals/asset-signal";

const LIGHT: Record<Light, { text: string; edge: string; dot: string; word: string }> = {
  green: { text: "text-up", edge: "border-up/50", dot: "bg-up", word: "green" },
  red: { text: "text-down", edge: "border-down/50", dot: "bg-down", word: "red" },
  amber: { text: "text-warn", edge: "border-warn/50", dot: "bg-warn", word: "amber" },
  grey: { text: "text-muted", edge: "border-border", dot: "bg-muted", word: "grey" },
};

/**
 * stage 3 (owner: "You need To clearly indicate if something is a buy or not"): the one binary verdict, BUY side (green)
 * or NOT A BUY (red for a sell, else grey), with the strength word or the one short reason. Large on the card, small in
 * lists and on Today. The finer reading and the honesty line sit under it, smaller.
 * learn5 item 2: the BUY side's words come from rating-words.ts. Plain "BUY" only when the call comes from a rule whose
 * own test passed (`passingRule`) or the board's live record passed; otherwise "LEANS UP" with "not a proven edge".
 */
export function VerdictBadge({ buy, strength, reason, sell = false, size = "lg", board: shownBoard = "stocks-indicator", passingRule = false, tested = false, older = false, tag = "beside", wordDay = null, past = null }: { /** sig22: the words about this rule's own test on this coin, future or currency; they take the Untested tag's place. */ past?: PastWords | null; /** buys9: the session the word is for, when it is not the day of the price beside it (the new close is still being checked). */ wordDay?: string | null; /** buys6: a listing that keeps the older rule (a fund, a preferred, a warrant), so its word reads the funds board. */ older?: boolean; buy: boolean; strength: "strong" | "weak" | null; reason: string; sell?: boolean; size?: "lg" | "sm"; board?: Board; passingRule?: boolean; /** uiux9: the row names a rule whose own test passed (Today's "Named by a rule whose test passed"), so it keeps full emphasis. */ tested?: boolean; /** uiux9: where the Untested tag sits: beside the badge (one-line rows: the page header, list cells), or under it (Today's calls). */ tag?: "under" | "beside" }) {
  const big = size === "lg";
  // tests1: a fund, a preferred or a warrant keeps the older rule, which no test judges on it: its own board.
  const board: Board = older ? "funds" : shownBoard;
  const w = ratingWords(board, "buy", { passingRule });
  // uiux9 item 2 (focus G3): an untested buy call ("LEANS UP strong") was the boldest thing on Today. It now has the one
  // Untested tag and a quieter look (thin outline, no fill, semibold); a tested or passed call keeps the full emphasis.
  // Same words and same verdict: only the weight changes.
  const quiet = quietUntested(buy, w.proven, tested);
  const tone = buy ? (quiet ? "border border-up/40 text-up font-semibold" : "border-2 border-up bg-up/10 text-up font-extrabold") : sell ? "border-2 border-down/60 text-down font-extrabold" : "border-2 border-border text-muted font-extrabold";
  // ratings4: a stock's buy word carries its evidence line (rating-evidence.ts): live n, the first grade's date, the past record.
  const ev = board.startsWith("stocks-") ? ratingEvidence(board as StockBoard, "buy", { passingRule, strong: strength === "strong" }) : null;
  return (
    <span data-verdict={buy ? "buy" : "not-a-buy"} data-proven={buy ? (w.proven ? "1" : "0") : undefined} data-quiet={quiet ? "untested" : undefined} data-evidence={buy && ev ? "" : undefined} className={`inline-flex ${quiet && tag === "beside" ? "flex-row items-center gap-1.5 [&>[data-untested-badge]]:mt-0" : "flex-col"} ${big ? "" : "leading-tight"}`} title={buy ? (ev ? (w.proven ? ev.line : strictEvidence(w.phrase)) : past ? `${w.phrase}. ${past.short}.` : `${w.phrase}: ${w.why}.`) : undefined}>
      <span className={`verdict ${buy ? "verdict-buy" : sell ? "verdict-sell" : "verdict-none"} inline-flex items-center gap-1.5 whitespace-nowrap rounded-md tracking-wide ${tone} ${big ? "px-3 py-1 text-2xl" : "px-1.5 py-0 text-sm"}`}>
        {buy ? w.word : "NOT A BUY"}
        {buy && strength ? <span className={`${quiet ? "font-normal" : "font-semibold"} ${big ? "text-sm" : "text-[10px]"}`} title={strength === "strong" ? STRONG_NOTE : undefined}>{strength}</span> : null}
      </span>
      {quiet ? <UntestedTag big={big} past={past} /> : null}
      {buy && w.note && big ? <span className="mt-1 text-sm text-muted">{w.note}</span> : null}
      {!buy && reason ? <span className={`${big ? "mt-1 text-sm" : "text-[10px]"} text-muted`}>{reason}</span> : null}
      {wordDay ? <WordDay day={wordDay} /> : null}
    </span>
  );
}

/** The Signal card's board for a market kind (rating-words.ts). */
export const boardOfKind = (kind: MarketKind): Board => boardOfMarketKind(kind);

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

/**
 * tabs32 (owner 2026-12-22, a photo of CCL's Signal card: each reading was a paragraph, "Insider trades: off" over five
 * lines of why): one reading cell, the answer first. The label and the value lead; the reading's one line sits under
 * them cut to one line, and opening it (a native <details>, so keyboard and screen readers work as they do for every
 * fold) shows the whole line and the record or source line. Nothing is dropped: every word is still in the page.
 */
function ReadingCell({ id, kind, light, label, value, line, note, asOf, valueTone }: { id: string; kind: "chip" | "context"; light: Light | null; label: string; value: string; line: string; note: string; asOf?: string | null; valueTone?: string }) {
  const l = light ? LIGHT[light] : null;
  return (
    <li className={`rounded-lg border ${l ? l.edge : "border-border"} bg-surface px-3 py-2`} {...(kind === "chip" ? { "data-chip": id, "data-light": light ?? undefined } : { "data-context": id })}>
      <p className="flex items-center gap-1.5 text-xs text-muted">
        {l ? <span className={`h-2 w-2 shrink-0 rounded-full ${l.dot}`} aria-hidden="true" /> : null}
        <span className="min-w-0 truncate">{label}</span>
        {l ? <span className="sr-only">: {l.word}</span> : null}
        {asOf ? <span className="ml-auto shrink-0 text-[11px]" title={`As of ${asOf}`}>{asOf}</span> : null}
      </p>
      <p className={`mt-0.5 text-sm font-semibold ${valueTone ?? (l ? l.text : "")}`} data-reading-value="">{value}</p>
      <details className="group mt-0.5" data-reading-fold="">
        <summary className="flex cursor-pointer list-none items-start gap-1 text-xs leading-snug marker:hidden [&::-webkit-details-marker]:hidden" title={line}>
          <span className="min-w-0 flex-1 truncate group-open:whitespace-normal">{line}</span>
          <span aria-hidden="true" className="shrink-0 text-muted group-open:rotate-90">›</span>
        </summary>
        <p className="mt-0.5 text-[11px] leading-snug text-muted">{note}</p>
      </details>
    </li>
  );
}

function ChipBox({ chip, record }: { chip: Chip; record: RuleRecord | null }) {
  const tested = record?.tested ? `Its direction was tested: ${record.verdict} (hit ${Math.round((record.hit ?? 0) * 100)}% vs ${Math.round((record.baseHit ?? 0) * 100)}% base rate, ${record.horizon}).` : "Not tested yet as a signal.";
  return <ReadingCell id={chip.id} kind="chip" light={chip.light} label={chip.label} value={chip.value} line={chip.line} note={tested} />;
}

type ChartBar = { t: number; c: number; v?: number };

const NO_ANSWER: AssetSignalAnswer = { bars: null, barsSource: null, bench: [], firing: [], boardAt: null, ruleRecord: untested(COMPOSITE_ID, "20 trading days"), chipRecords: {}, stored: null, context: [], unavailable: null };

const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

// ux1 (server functions cached where repeated): the page header's verdict and the Signal card read the same answer,
// so one request per market serves both (kept five minutes in this tab).
const ANSWER_MS = 60_000; // buys9: as signals-today.tsx, so two pages opened in turn do not hold two closes' words
const answerMemo = new Map<string, { at: number; p: Promise<AssetSignalAnswer> }>();

/** The Signal card's reading and binary verdict for one market: the card and the page header share it. */
export function useAssetVerdict(kind: MarketKind, id: string, chartBars: readonly ChartBar[] | null, chartSource: string) {
  const ask = useServerFn(loadAssetSignal);
  const [got, setGot] = useState<{ id: string; value: AssetSignalAnswer } | null>(null);
  useEffect(() => {
    let alive = true;
    const key = `${kind}:${id}`;
    let hit = answerMemo.get(key);
    if (!hit || Date.now() - hit.at > ANSWER_MS) {
      const p = ask({ data: { kind, id } }).catch(() => ({ ...NO_ANSWER, unavailable: "The store could not be reached just now." }));
      hit = { at: Date.now(), p };
      answerMemo.set(key, hit);
      // A failed read is not kept: the next page view asks again.
      void p.then((v) => v.unavailable && answerMemo.get(key) === hit && answerMemo.delete(key));
    }
    void hit.p.then((value) => alive && setGot({ id, value }));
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
    return { r, closes: bars.map((b) => b.close), close: bars[bars.length - 1]?.close ?? null, source: useStored ? answer!.barsSource ?? "stored daily closes" : chartSource };
  }, [answer, chartBars, kind, chartSource]);

  // Until this page's daily chart is in, a coin, future or currency (or a stock with no stored closes) has nothing to read.
  const waitingForChart = !read && !(answer?.bars && answer.bars.length >= 2) && !chartBars;
  const card = useMemo(() => {
    if (!read && (!answer || waitingForChart)) return null;
    // buys6: a stock's word waits for the stored answer, so it never flashes NOT A BUY first.
    if (kind === "equity" && !answer) return null;
    const rule = read ? indicatorRule(read.r.facts, read.r.bars) : null;
    const c = cardReading(rule, answer?.firing ?? [], kind === "equity" ? answer?.ruleRecord : ruleRecordFor(kind, id));
    const verdict = verdictOf(c, rule, read?.r.facts ?? null);
    if (kind !== "equity") return { ...c, verdict, strict: null, older: false, wordDay: null };
    // buys6: a stock is a BUY here only by the stricter rule every page shows (one stored answer a session); the
    // indicator rule's own sentence stays under it. Funds keep the indicator rule's verdict.
    const fund = answer?.strict?.kind != null && answer.strict.kind !== "stock" && answer.strict.kind !== "adr";
    const day = read?.r.asOf ?? null;
    const shown = shownVerdict(verdict, { symbol: id, day, kind: answer?.strict?.kind, closes: read?.closes, spy: (answer?.bench ?? []).map((b) => b.close) }, answer?.strict?.days);
    const missed = isMiss(shown.code) ? missLine(shown.code) : null;
    return { ...c, verdict: shown, reading: shown.reading, older: fund, wordDay: shown.wordDay ?? null, sentence: missed ? `${missed} The older uptrend rule alone still reads up: ${c.sentence}` : c.sentence, strict: fund ? null : (shown.buy ? buyNote : strictNote)(answer?.strict?.days, day) };
  }, [read, answer, waitingForChart, kind, id]);
  return { answer, loading, read, waitingForChart, card };
}

/**
 * ux1 (owner: "You need To clearly indicate if something is a buy or not"; brief: one page header per asset with its
 * rating and verdict): the verdict beside the price at the top of every market page, the same one the Signal card
 * shows, with a link down to the card. Nothing while it is read.
 */
/** tabs14: the header verdict's row: never wraps, so its height is the same before and after the verdict lands. */
/**
 * The Signal card's height while it reads: a screen on a phone (every loaded card there is taller than a screen), and
 * 40rem from the small width up. tabs20: it held nothing there, and on a computer the card grew from 74 px to 773-987 px
 * with the chart in view under it (0.11-0.27 of layout shift on the wide market pages in the live check of 814ab6f6);
 * 640 px puts the chart under the fold of a 900 px screen until the card is read.
 */
export const SIGNAL_READING_HOLD = "min-h-[100dvh] sm:min-h-[40rem]";
export const HEADER_VERDICT_ROW = "flex min-w-0 flex-nowrap items-center gap-x-2 overflow-hidden whitespace-nowrap";

export function HeaderVerdict({ kind, id, name, chartBars, chartSource }: { kind: MarketKind; id: string; name?: string | null; chartBars: readonly ChartBar[] | null; chartSource: string }) {
  const { card, loading, read } = useAssetVerdict(kind, id, chartBars, chartSource);
  if (!card) return <span className="inline-block h-6 w-24 rounded-md bg-surface-2 motion-safe:animate-pulse" aria-hidden={!loading} aria-label={loading ? "Reading the verdict" : undefined} data-header-verdict="pending" />;
  return (
    // tabs14: one line at every width (the reason is cut short; the Signal card below gives it whole). On a phone the
    // reason wrapped onto a second line when the verdict landed and every block under the header moved down 19 px.
    <span className={HEADER_VERDICT_ROW} data-header-verdict={card.verdict.buy ? "buy" : "not-a-buy"}>
      <span className="shrink-0"><VerdictBadge buy={card.verdict.buy} strength={card.verdict.strength} reason="" sell={card.reading === "sell"} size="sm" board={boardOfKind(kind)} older={card.older} passingRule={kind !== "equity" && card.verdict.buy && recordPasses(card.record)} past={pastWords(kind, id)} tag="beside" wordDay={card.wordDay} /></span>
      {kind === "equity" && trustMarked({ buy: card.verdict.buy, name, close: read?.close }) ? <span className="shrink-0 rounded border border-warn/50 px-1 text-[11px] text-warn" title={TRUST_MARK_WHY} data-trust-mark="">{TRUST_MARK}</span> : null}
      <span className="shrink-0"><ReadingBadge reading={card.reading} small /></span>
      {!card.verdict.buy && card.verdict.reason ? <span className="min-w-0 truncate text-xs text-muted" title={card.verdict.reason}>{card.verdict.reason}</span> : null}
      <a
        href="#signal"
        onClick={(e) => {
          const el = document.querySelector<HTMLElement>("[data-signal-card]");
          if (!el) return;
          e.preventDefault();
          el.scrollIntoView({ block: "start" });
        }}
        className="shrink-0 text-xs text-muted underline decoration-border-strong underline-offset-2 hover:text-primary"
      >
        why
      </a>
    </span>
  );
}

export function SignalCard({ kind, id, symbol, name, chartBars, chartSource }: { kind: MarketKind; id: string; symbol: string; name?: string | null; chartBars: readonly ChartBar[] | null; chartSource: string }) {
  const { answer, loading, read, waitingForChart, card } = useAssetVerdict(kind, id, chartBars, chartSource);

  const head = (
    <p className="mb-2 text-xs text-muted">
      <span className="font-semibold text-fg">Signal</span> · what the site&apos;s rules say about {symbol} today, and how each rule has done
    </p>
  );
  if (!card) {
    return (
      // tabs14: on a phone the card grew from 94 px to 1,400-2,400 px when the reading landed, and pushed the chart
      // under it off the screen (the live check's largest shift on every market page, listed as "dy -114 under the
      // span row"). While it is still reading it holds a screen's height on a phone, so nothing in view moves then.
      <section id="signal" aria-label="Signal" className={`card mb-4 scroll-mt-28 p-3 ${loading || waitingForChart ? SIGNAL_READING_HOLD : ""}`} data-signal-card="empty">
        {head}
        <p className="text-sm text-muted">{loading ? "Reading the stored closes…" : waitingForChart ? "Waiting for this page's daily chart…" : answer?.unavailable ?? "No daily closes for this market yet, so there is no reading."}</p>
      </section>
    );
  }
  const stored = answer?.stored ?? null;
  // ratings3: the indicator rule's BUY or SELL beside what any stock did on the same past dates (learn8), on a stock.
  const history = kind === "equity" && card.record.registerId === COMPOSITE_ID && cardHistoryShown(card)
    ? cardHistoryLine(learn8Bases, card.reading === "sell" ? "sell" : card.verdict.strength === "strong" ? "strong" : "buy")
    : null;
  const trust = kind === "equity" && trustMarked({ buy: card.verdict.buy, name, close: read?.close });
  // buys6: a stock's BUY is the stricter rule's, which has no pass of its own, whatever rule also named the stock.
  const ruleTested = kind !== "equity" && recordPasses(card.record);
  // The model's words are proven only once its live record passes (rating-words.ts, board stocks-model).
  const modelTested = kind === "equity" && ratingWords("stocks-model", "buy").proven;
  const reads = kind === "equity" ? leadRead(ruleTested, modelTested) : { lead: "rule" as const, other: null };
  const ruleVerdict = (
    <div className="mt-1" data-read="rule">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-xs text-muted">Verdict, as at the top of the page:</span>
        <VerdictBadge buy={card.verdict.buy} strength={card.verdict.strength} reason="" sell={card.reading === "sell"} size="sm" board={boardOfKind(kind)} older={card.older} passingRule={card.verdict.buy && ruleTested} past={pastWords(kind, id)} tag="beside" wordDay={card.wordDay} />
        {!card.verdict.buy && card.verdict.reason ? <span className="text-sm">{card.verdict.reason}</span> : null}
      </p>
      {trust ? <p className="mt-1 text-xs text-warn" data-trust-mark=""><span className="font-semibold">{TRUST_MARK}:</span> {TRUST_MARK_WHY}</p> : null}
      <p className="mt-1 text-[11px] text-muted">{card.verdict.honesty}</p>
      {card.strict ? <p className="mt-0.5 text-[11px] text-muted" data-strict-note="">{card.strict}</p> : null}
      {history ? <p className="mt-0.5 text-[11px] text-muted" data-rule-history>{history}</p> : null}
    </div>
  );
  const modelRating = kind === "equity" ? <ModelRating symbol={id} passingRuleBuy={card.verdict.buy && ruleTested} shownBuy={card.verdict.buy} /> : null;
  return (
    <section id="signal" aria-label="Signal" className="card mb-4 scroll-mt-28 p-3" data-signal-card={card.reading}>
      {head}
      {/* uiux9 item 3 (focus G3): the first screen drew three verdicts: the header's NOT A BUY, this card's large NOT A BUY
          again, and the model's HOLD. One leads (leadRead: the read whose own test passed; with none, the rule's verdict
          the header already shows), drawn here at the header's size; the other is one line under "Other reads" with its
          test status. The same verdicts, words and records: only which is drawn first, and how large. */}
      <div className="mb-2" data-signal-verdict={card.verdict.buy ? "buy" : "not-a-buy"} data-lead-read={reads.lead}>
        {reads.lead === "rule" ? ruleVerdict : modelRating}
        {kind === "equity" ? <LaggardWarning symbol={id} /> : null}
        {kind === "equity" ? (
          <details className="group mt-2 rounded-lg border border-border" data-other-reads="">
            <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 px-3 py-1 text-xs text-muted [&::-webkit-details-marker]:hidden">
              <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">›</span>
              <span className="min-w-0 truncate">
                <span className="font-medium text-fg">Other reads</span> · {reads.other === "model" ? `Model rating, ${testStatus(modelTested)}` : `The indicator rule's verdict, ${testStatus(ruleTested)}`}
              </span>
            </summary>
            <div className="border-t border-border px-3 pb-2">{reads.other === "model" ? modelRating : ruleVerdict}</div>
          </details>
        ) : null}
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
      {/* polish1 item 6: a phone starts with the verdict, the reading and its rule's record; the indicator chips and the
          context readings (about 1,300 px of a 2,400 px card on a phone: six chips of about 145 px and the context cards)
          are one line it opens. A computer draws them as before; the words stay in the page. */}
      {read || answer?.context?.length ? (
      <PhoneFold holds={`the ${read ? `${read.r.chips.length} indicators` : "indicators"}${answer?.context?.length ? ` and ${answer.context.length} context ${answer.context.length === 1 ? "reading" : "readings"}` : ""}`} className="mt-2 sm:mt-0">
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
              <ReadingCell key={c.id} id={c.id} kind="context" light={null} label={c.label} value={c.value} line={c.line} asOf={c.asOf} note={`Not tested yet as a signal. From ${c.source}${c.asOf ? `, as of ${c.asOf}` : ""}.`} />
            ))}
          </ul>
        </div>
      ) : null}
      </PhoneFold>
      ) : null}
      {/* tabs33: the sources took three lines under the readings on every market page; they are one line that opens.
          The line that these are readings, not orders, stays open. */}
      {read || answer?.boardAt || stored ? (
        <details className="group mt-2 text-[11px] text-muted" data-signal-sources="">
          <summary className="flex min-h-6 cursor-pointer list-none items-center gap-1 [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="inline-block transition-transform group-open:rotate-90">›</span>
            <span className="min-w-0 truncate">Sources{read ? `: ${read.r.bars.toLocaleString("en-US")} daily closes through ${read.r.asOf}` : ""}{answer?.boardAt ? ` · board ${answer.boardAt.slice(0, 16).replace("T", " ")} UTC` : ""}</span>
          </summary>
          <p className="mt-0.5">
            {read ? <>Computed from {read.source}, {read.r.bars.toLocaleString("en-US")} daily closes through {read.r.asOf}; SPY from the site&apos;s stored closes{answer?.bench.length ? ` through ${answer.bench[answer.bench.length - 1].day}` : " (not stored, so no strength reading)"}. </> : null}
            {answer?.boardAt ? <>Today&apos;s board was worked out {answer.boardAt.slice(0, 16).replace("T", " ")} UTC. </> : null}
            {stored ? <>The nightly stored reading for {stored.s} ({stored.day}) was {READING_WORDS[stored.r]}. </> : null}
          </p>
        </details>
      ) : null}
      <p className="mt-1 text-[11px] text-muted">These are rule readings and their records, not orders: the site gives no sizes and no instructions.</p>
    </section>
  );
}
