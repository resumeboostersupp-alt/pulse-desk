// "Before you buy or bet": the one risk strip (picks round 2026-12-08). The same component on every pick row and on
// the market page; rules in src/lib/risk-strip.ts. Warnings and notes are named; what is clear and what is not stored
// is counted and listed on hover. Each chip's tip gives the line, its source and its as-of time. Descriptions from
// stored figures: not a forecast, and none has been tested as a signal.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadRiskStrip } from "@/lib/top-picks.functions";
import { riskSummary, type RiskItem } from "@/lib/risk-strip";
import { Tooltip } from "@/components/ui/tooltip";

const when = (iso: string | null) => {
  if (!iso) return "";
  const t = Date.parse(iso);
  return Number.isFinite(t) && iso.length > 10 ? `, as of ${new Date(t).toISOString().slice(0, 16).replace("T", " ")} UTC` : `, as of ${iso}`;
};
const tipOf = (i: RiskItem) => `${i.text} Source: ${i.source}${when(i.asOf)}.`;

const LOOK: Record<"warn" | "note", { cls: string; mark: string; word: string }> = {
  warn: { cls: "border-down/50 text-down", mark: "!", word: "Warning" },
  note: { cls: "border-warn/50 text-warn", mark: "i", word: "Note" },
};

export function RiskStrip({ items, label = "Before you buy or bet" }: { items: readonly RiskItem[]; label?: string }) {
  if (!items.length) return null;
  const s = riskSummary(items);
  const named = items.filter((i) => i.level === "warn" || i.level === "note");
  const clear = items.filter((i) => i.level === "clear");
  const unread = items.filter((i) => i.level === "unread");
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" data-risk-strip>
      <span className="t-label text-muted">{label}</span>
      {named.map((i) => (
        <Tooltip key={i.id} tip={tipOf(i)}>
          <span tabIndex={0} className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 ${LOOK[i.level as "warn" | "note"].cls}`}>
            <span aria-hidden="true" className="font-semibold">{LOOK[i.level as "warn" | "note"].mark}</span>
            <span className="sr-only">{LOOK[i.level as "warn" | "note"].word}: </span>
            {i.label}
          </span>
        </Tooltip>
      ))}
      {!named.length && <span className="text-muted">{s.text}</span>}
      {clear.length > 0 && (
        <Tooltip tip={clear.map(tipOf).join(" ")}>
          <span tabIndex={0} className="rounded-md border border-border px-1.5 py-0.5 text-muted">{clear.length} checked, clear</span>
        </Tooltip>
      )}
      {unread.length > 0 && (
        <Tooltip tip={unread.map((i) => i.text).join(" ")}>
          <span tabIndex={0} className="rounded-md border border-dashed border-border px-1.5 py-0.5 text-muted">{unread.length} not stored</span>
        </Tooltip>
      )}
    </div>
  );
}

/** The strip for one stock on its market page: one stored read; draws nothing until it has an answer. */
export function RiskStripFor({ symbol }: { symbol: string }) {
  const read = useServerFn(loadRiskStrip);
  const [items, setItems] = useState<RiskItem[] | null>(null);
  useEffect(() => {
    let live = true;
    setItems(null);
    read({ data: { symbol } })
      .then((r) => live && setItems(r.items))
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, [symbol, read]);
  if (!items || !items.length) return null;
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-2">
      <RiskStrip items={items} label="Before you buy" />
      <p className="mt-1 text-[11px] text-muted">From stored figures, for the next 10 sessions. Descriptions, not a forecast; hover a chip for its source and time.</p>
    </div>
  );
}
