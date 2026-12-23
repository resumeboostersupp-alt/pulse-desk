// bets14: the bet-stance trade's record line on the bet card's news row (register
// 2026-12-23-bets14-stance-first-seen-history and -forward): what buying the side a story leans to has made after the
// spread and fees, the forward record's state and its dates, linked to the test. Context, never a pick, order or size.
// One read per page, shared by every card. Theme colours only.
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadStanceRecord } from "@/lib/bets14/record.functions";
import type { StanceRecordView } from "@/lib/bets14/stance-edge";
import { TestLink } from "@/components/ui/site-link";

let shared: Promise<StanceRecordView | null> | null = null;

export function StanceRecordLine() {
  const read = useServerFn(loadStanceRecord);
  const [view, setView] = useState<StanceRecordView | null>(null);
  useEffect(() => {
    let live = true;
    if (!shared) shared = read().catch(() => null);
    const mine = shared;
    mine.then((v) => {
      if (v == null && shared === mine) shared = null; // a failed read is tried again by the next card
      if (live) setView(v);
    });
    return () => {
      live = false;
    };
  }, [read]);
  if (!view) return null;
  return (
    <p className="mt-0.5 text-[11px] text-muted" data-stance-record>
      <span className="font-medium">Does the stance lead the price?</span> {view.line}{" "}
      <TestLink id={view.historyId} className="underline decoration-dotted">
        {view.word}
      </TestLink>
    </p>
  );
}
