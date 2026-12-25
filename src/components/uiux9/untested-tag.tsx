// uiux9 item 2 (focus G3: untested calls were styled strongest on Today): the one Untested tag, the trust set's ○ mark
// and the word, drawn under a buy badge whose call is not tested (signal-card.tsx VerdictBadge, Undervalued's badge).
import { UNTESTED_TAG, UNTESTED_TITLE } from "@/lib/uiux9/lead";

export function UntestedTag({ big = false }: { big?: boolean }) {
  return (
    <span data-untested-badge="" title={UNTESTED_TITLE} className={`mt-0.5 inline-flex w-fit items-center gap-1 whitespace-nowrap rounded border border-dashed border-border px-1 font-medium text-muted ${big ? "text-xs" : "text-[10px] leading-4"}`}>
      <span aria-hidden="true">○</span>
      {UNTESTED_TAG}
    </span>
  );
}
