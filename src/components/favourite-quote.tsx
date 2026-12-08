import { Pill } from "@/components/ui/pill";
import { favouriteLine, THIN_WORDS, verdictOf, type FavouriteLine, type RowQuote } from "@/lib/favourite-quote";

// The money line under each of "The likeliest winners" (owner 2026-12-07): both sides' bid and ask, the spread, the
// depth at the ask, what buying the favourite at the ask returns after the fee, the break-even chance and a plain
// verdict. Its own component so the row can take other lines (settlement facts) without a merge fight.

const cents = (x: number | null) => (x == null ? "–" : `${(x * 100).toFixed(x * 100 < 10 || Math.round(x * 1000) % 10 ? 1 : 0)}¢`);
const pct = (x: number | null) => (x == null || !Number.isFinite(x) ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(Math.abs(x) < 0.1 ? 1 : 0)}%`);
const size = (x: number | null) => (x == null ? null : x >= 10000 ? `${Math.round(x / 1000)}k` : Math.round(x).toLocaleString());
const ago = (ms: number | null) => (ms == null ? "time unknown" : ms < 90000 ? "just now" : ms < 3600000 ? `${Math.round(ms / 60000)} min ago` : `${(ms / 3600000).toFixed(ms < 36000000 ? 1 : 0)} h ago`);
const when = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "–";
};

/** The line worked out again at the visitor's clock, so a quote that has aged in the ten-minute board cache says so. */
export function lineNow(venue: string, rq: RowQuote, now = Date.now()): FavouriteLine {
  return favouriteLine(venue, rq.line.side, rq.quote, now);
}

export function FavouriteQuote({ venue, rq, now = Date.now() }: { venue: string; rq: RowQuote; now?: number }) {
  const line = lineNow(venue, rq, now);
  const q = rq.quote;
  const favourite = line.side === "yes" ? "Yes" : "No";
  const units = venue === "kalshi" ? "contracts" : "shares";
  return (
    <span className="mt-2 block rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-[13px]">
      <span className="grid grid-cols-2 gap-x-4 gap-y-0.5 tabular-nums sm:grid-cols-4">
        <span>
          <span className="text-muted">Yes </span>
          {cents(q.yesBid)} / {cents(q.yesAsk)}
        </span>
        <span>
          <span className="text-muted">No </span>
          {cents(q.noBid)} / {cents(q.noAsk)}
        </span>
        <span>
          <span className="text-muted">Spread </span>
          {line.spread == null ? "–" : `${(line.spread * 100).toFixed(1)}¢`}
        </span>
        <span>
          <span className="text-muted">At the ask </span>
          {line.depth == null ? "not given" : `${size(line.depth)} ${units}`}
        </span>
      </span>
      <span className="mt-1 block text-muted">Bid / ask in cents. Buying {favourite} (the favourite) at {cents(line.ask)}:</span>
      {line.returns != null ? (
        <span className="block" suppressHydrationWarning>
          If right, it returns <span className="font-semibold">{pct(line.returns)}</span> after the {feeWords(line)}
          {venue === "kalshi" && line.returnsOne != null && Math.abs(line.returnsOne - line.returns) > 0.0005 ? ` (${pct(line.returnsOne)} on a single contract, whose fee rounds up to a whole cent)` : ""}. Break-even chance {line.breakEven == null ? "–" : `${(line.breakEven * 100).toFixed(1)}%`}.
        </span>
      ) : (
        <span className="block">No ask on the favourite: nothing to buy at a stated price.</span>
      )}
      <span className={`mt-1 block ${line.losesOnAverage ? "text-down" : ""}`}>{verdictOf(line)}</span>
      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-muted" suppressHydrationWarning>
        {line.thin.length ? (
          <Pill tone="muted" title={line.thin.map((t) => THIN_WORDS[t]).join("; ")}>
            Thin or stale: {line.thin.map((t) => THIN_WORDS[t]).join("; ")}
          </Pill>
        ) : (
          <Pill tone="up">Two-sided, {Math.round((line.spread ?? 0) * 100) <= 1 ? "a cent or less" : `${((line.spread ?? 0) * 100).toFixed(0)} cents`} apart</Pill>
        )}
        <span>
          {rq.source === "live" ? "Asked of the exchange" : "Stored quote"} {ago(line.ageMs)}
        </span>
        {rq.close.eventTime && (
          <span>
            · event {when(rq.close.eventTime)}, trading closes {when(rq.close.closeTime)}
            {rq.close.closesLate ? " (the market stays listed until it is settled)" : ""}
          </span>
        )}
      </span>
    </span>
  );
}

function feeWords(line: FavouriteLine): string {
  if (line.feeBasis === "kalshi") return `taker fee (${line.fee == null ? "–" : `${(line.fee * 100).toFixed(2)}¢`} a contract on a 100-contract order)`;
  if (line.feeBasis === "polymarket listed") return line.fee ? `taker fee at this market's listed rate (${(line.fee * 100).toFixed(2)}¢ a share)` : "fee (this market charges none)";
  return `fee at Polymarket's highest listed rate (${line.fee == null ? "–" : `${(line.fee * 100).toFixed(2)}¢`} a share; this market's own rate could not be read)`;
}
