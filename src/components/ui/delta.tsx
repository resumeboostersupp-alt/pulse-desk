import { arrowFor, fmtPct, toneOf } from "@/components/ui/format";

const TONE = { up: "text-up", down: "text-down", flat: "text-muted" } as const;

/**
 * A change, written the one way (UI/UX round 3): the ▲▼ shape, then the signed percent, in the up or down colour,
 * on one line with tabular figures. `value` is a fraction (0.012 is +1.20%). The shape is hidden from screen readers,
 * which hear the sign.
 */
export function Delta({ value, digits = 2, className = "", text }: { value: number | null | undefined; digits?: number; className?: string; /** Write something other than the percent (a points change), keeping the tone. */ text?: string }) {
  const tone = toneOf(value);
  const arrow = arrowFor(value);
  return (
    <span className={`num inline-flex items-baseline gap-1 whitespace-nowrap ${TONE[tone]} ${className}`}>
      {arrow && (
        <span aria-hidden="true" className="text-[0.7em] leading-none">
          {arrow}
        </span>
      )}
      {text ?? fmtPct(value, digits)}
    </span>
  );
}
