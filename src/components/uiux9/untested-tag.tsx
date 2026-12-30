// uiux9 item 2 (focus G3: untested calls were styled strongest on Today): the one Untested tag, the trust set's ○ mark
// and the word, drawn under a buy badge whose call is not tested (signal-card.tsx VerdictBadge, Undervalued's badge).
import { UNTESTED_TAG, UNTESTED_TITLE } from "@/lib/uiux9/lead";
import type { PastWords } from "@/lib/sig22/shown";

export function UntestedTag({ big = false, past = null }: { big?: boolean; /** sig22: the rule was tested in this market, so the tag says how that went. */ past?: PastWords | null }) {
  return (
    <span data-untested-badge="" title={past ? past.line : UNTESTED_TITLE} data-past-test={past ? (past.inTest ? "tested" : "not-in-test") : undefined} className={`mt-0.5 inline-flex w-fit items-center gap-1 whitespace-nowrap rounded border border-dashed border-border px-1 font-medium text-muted ${big ? "text-xs" : "text-[10px] leading-4"}`}>
      <span aria-hidden="true">○</span>
      {past ? past.tag : UNTESTED_TAG}
    </span>
  );
}
