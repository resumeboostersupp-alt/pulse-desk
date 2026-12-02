import type { ReactNode } from "react";

/**
 * The one way a chance is shown: the pick's name, and the chance large beside it. The figure arrives already
 * formatted by its caller, so this never rounds or restates a number differently from the line that made it.
 */
export function Chance({ pick, value, note, size = "lg", tone = "fg" }: { pick?: ReactNode; value: ReactNode; note?: ReactNode; size?: "md" | "lg"; tone?: "fg" | "up" }) {
  return (
    <span className="flex shrink-0 flex-col items-end text-right">
      {pick != null && <span className="block max-w-[10rem] truncate text-sm font-medium text-fg sm:max-w-[16rem]">{pick}</span>}
      <span className={`block font-mono font-semibold leading-tight tabular-nums ${size === "lg" ? "text-2xl" : "text-xl"} ${tone === "up" ? "text-up" : "text-fg"}`}>{value}</span>
      {note != null && <span className="block text-xs text-muted">{note}</span>}
    </span>
  );
}
