// bets5: the verdict on a Kalshi or Polymarket market, large and coloured (owner 2026-12-14: "You need To clearly
// indicate if something is a buy or not"), with one reason line and one line for the edge's tested record. The rule,
// the reason and the record come from the server (bet-verdict.ts); nothing here works anything out.
import { VERDICT_ID } from "@/lib/bet-verdict";
import { minutesPastCadence, SHOW_RULE, type ShownVerdict } from "@/lib/bets6";
import { ReadAt, useAgeClock } from "@/components/ui/read-at";
import { ratingWords } from "@/lib/rating-words";
import { calledPrice } from "@/lib/algo23/cheap-line";
import { scoreWords } from "@/lib/algo29/buy";
import { coinWords } from "@/lib/kpm158/show";
import { lineWords } from "@/lib/kpm166/show";
import { callWaitWords } from "@/lib/card3/wait";
import { CheapYesLine } from "@/components/cheap-yes-line";

const TONE = {
  buy: "border-up/60 bg-up/15 text-up",
  none: "border-border bg-transparent text-muted",
} as const;

/**
 * BUY YES / BUY NO in the rise colour, NO BET in muted grey; the title gives the reason and the rule's register id.
 * learn5 item 2: the words come from rating-words.ts: until the bets verdict's live record passes, a BUY YES reads
 * "LEANS YES · not a proven edge" (BUY NO: "LEANS NO").
 */
export function VerdictBadge({ verdict, className = "", venue = "kalshi" }: { verdict: ShownVerdict | null | undefined; className?: string; venue?: "kalshi" | "polymarket" }) {
  // bets6: a BUY whose quote is older than the list's half-hour re-read turns grey while the page is open (its as-of
  // line turns amber at the same moment), so an old price never reads as a confident buy.
  const now = useAgeClock(verdict?.quoteAt ?? null);
  if (!verdict) return null;
  const late = minutesPastCadence(verdict.quoteAt, now);
  const greyed = verdict.call !== "NO BET" && late != null && late > 0;
  // Coloured as a buy only while its quote is within the re-read.
  const buy = verdict.call !== "NO BET" && !greyed;
  const w = verdict.call === "NO BET" ? null : ratingWords(venue, verdict.call === "BUY YES" ? "yes" : "no", { passingRule: verdict.proven === true, kind: verdict.kind });
  return (
    <span
      data-verdict-late={greyed ? "1" : undefined}
      className={`verdict ${buy ? "verdict-buy" : "verdict-none"} inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-base font-extrabold tracking-wide ${buy ? TONE.buy : TONE.none} ${greyed ? "grayscale" : ""} ${className}`}
      data-proven={w ? (w.proven ? "1" : "0") : undefined}
      title={`${w ? w.phrase : verdict.call}${greyed ? ` on a quote past its ${SHOW_RULE.cadenceMin}-minute re-read: wait for the next read` : ""}: ${verdict.reason}. Rule registered before any outcome as ${verdict.ruleId ?? VERDICT_ID}. Never a stake, a size or an order.${w && !w.proven ? ` Not a proven edge: ${w.why}.` : ""}`}
    >
      {w ? w.word : verdict.call}
      {w?.note ? <span className="ml-1 text-[10px] font-semibold normal-case tracking-normal">· {w.note}</span> : null}
    </span>
  );
}

/** algo23: the cheap-Yes test's result under a call that pays 2 to 20 in 100 for Yes; nothing under any other call. */
export function CalledCheapLine({ verdict, venue, className = "" }: { verdict: ShownVerdict | null | undefined; venue: string; className?: string }) {
  const paid = calledPrice(verdict);
  return paid ? <CheapYesLine venue={venue} side={paid.side} price={paid.price} pair={paid.pair} className={className} /> : null;
}

/** algo29: our own chance on an NFL or NHL game, untested, or that a BUY on a running game does not know the score. */
function ScoreLineText({ verdict }: { verdict: ShownVerdict }) {
  const now = useAgeClock(verdict.score?.scoreAt ?? verdict.quoteAt ?? null);
  const words = verdict.score ? scoreWords(verdict.score, verdict.call === "NO BET" ? null : verdict.call === "BUY NO" ? "no" : "yes", now) : null;
  return words ? <span data-with-score className="block text-[11px] text-muted">{words}</span> : null;
}

/** kpm158: our own chance on a daily Bitcoin or Ether question, in one sentence. It says nothing about buying. */
function CoinLineText({ verdict }: { verdict: ShownVerdict }) {
  const now = useAgeClock(verdict.coin?.at ?? null);
  const words = verdict.coin ? coinWords(verdict.coin, now) : null;
  return words ? <span data-own-coin-chance className="block text-[11px] text-muted">{words}</span> : null;
}

/** kpm166: the bookmakers' chance on a game, with how old it is. An outside chance; it says nothing about buying. */
function GameLineText({ verdict }: { verdict: ShownVerdict }) {
  const now = useAgeClock(verdict.line?.said ?? null);
  const words = verdict.line ? lineWords(verdict.line, now, verdict.call === "NO BET" ? null : verdict.call === "BUY NO" ? "no" : "yes") : null;
  return words ? <span data-bookmakers-line className="block text-[11px] text-muted">{words}</span> : null;
}

/** card3: two bets bought together: what $100 becomes, when it is paid and the gain a year. */
function WaitLine({ verdict }: { verdict: ShownVerdict }) {
  const now = useAgeClock(verdict.quoteAt ?? null), words = callWaitWords(verdict, now);
  return words ? <span data-wait className="block font-medium text-fg" suppressHydrationWarning>{words}</span> : null;
}

/** The reason line, and for a buy the record line and any liquidity or time flags. */
export function VerdictLines({ verdict, venue, outcome, className = "" }: { verdict: ShownVerdict | null | undefined; venue: string; /** The outcome a question's verdict names (question cards). */ outcome?: string | null; className?: string }) {
  if (!verdict) return null;
  const buy = verdict.call !== "NO BET";
  return (
    <span className={`block text-xs ${className}`}>
      <span className={buy ? "text-fg" : "text-muted"}>{buy ? (outcome ? <span className="font-medium">{outcome}: </span> : "") : "No bet: "}{verdict.reason}</span>
      {buy && verdict.flags.length ? <span className="text-muted"> · {verdict.flags.join(" · ")}</span> : null}
      {buy && verdict.wait ? <WaitLine verdict={verdict} /> : null}
      <CalledCheapLine verdict={verdict} venue={venue} className="text-[11px]" />
      {/* bets6: the depth behind the BUY, and when its quote was read (amber past the half-hour re-read). */}
      {buy && verdict.fill ? <span className="block text-[11px] text-muted">Depth: {verdict.fill.words}</span> : null}
      {buy && verdict.quoteAt ? <span className="block text-[11px]"><ReadAt at={verdict.quoteAt} every={`${SHOW_RULE.cadenceMin} min`} prefix="Quote read " className="text-[11px]" /></span> : null}
      {verdict.score ? <ScoreLineText verdict={verdict} /> : null}
      {verdict.coin ? <CoinLineText verdict={verdict} /> : null}
      {verdict.line ? <GameLineText verdict={verdict} /> : null}
      {buy && verdict.record ? <span className="block text-[11px] text-muted" title={`Register ${verdict.ruleId ?? VERDICT_ID}`}>{verdict.record}</span> : null}
    </span>
  );
}
