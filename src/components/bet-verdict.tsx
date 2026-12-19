// bets5: the verdict on a Kalshi or Polymarket market, large and coloured (owner 2026-12-14: "You need To clearly
// indicate if something is a buy or not"), with one reason line and one line for the edge's tested record. The rule,
// the reason and the record come from the server (bet-verdict.ts); nothing here works anything out.
import type { Verdict } from "@/lib/bet-verdict";
import { VERDICT_ID } from "@/lib/bet-verdict";

const TONE = {
  buy: "border-up/60 bg-up/15 text-up",
  none: "border-border bg-transparent text-muted",
} as const;

/** BUY YES / BUY NO in the rise colour, NO BET in muted grey; the title gives the reason and the rule's register id. */
export function VerdictBadge({ verdict, className = "" }: { verdict: Verdict | null | undefined; className?: string }) {
  if (!verdict) return null;
  const buy = verdict.call !== "NO BET";
  return (
    <span
      className={`verdict ${buy ? "verdict-buy" : "verdict-none"} inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-base font-extrabold tracking-wide ${buy ? TONE.buy : TONE.none} ${className}`}
      title={`${verdict.call}: ${verdict.reason}. Rule registered before any outcome as ${VERDICT_ID}. Never a stake, a size or an order.`}
    >
      {verdict.call}
    </span>
  );
}

/** The reason line, and for a buy the record line and any liquidity or time flags. */
export function VerdictLines({ verdict, outcome, className = "" }: { verdict: Verdict | null | undefined; /** The outcome a question's verdict names (question cards). */ outcome?: string | null; className?: string }) {
  if (!verdict) return null;
  const buy = verdict.call !== "NO BET";
  return (
    <span className={`block text-xs ${className}`}>
      <span className={buy ? "text-fg" : "text-muted"}>{buy ? (outcome ? <span className="font-medium">{outcome}: </span> : "") : "No bet: "}{verdict.reason}</span>
      {buy && verdict.flags.length ? <span className="text-muted"> · {verdict.flags.join(" · ")}</span> : null}
      {buy && verdict.record ? <span className="block text-[11px] text-muted" title={`Register ${VERDICT_ID}`}>{verdict.record}</span> : null}
    </span>
  );
}
