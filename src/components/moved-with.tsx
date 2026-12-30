// rise8 (2026-12-30): which stocks moved with one stock on a day, their moves, and how often such a group is there anyway.
// Read only when opened. No name for the group, no reason, no score, no advice.
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { SiteLink } from "@/components/ui/site-link";
import { fmtSignedPct, toneOfText } from "@/components/ui/format";
import { marketLink } from "@/lib/go-event";
import { loadMovedWith, type MovedLoad } from "@/lib/rise-beside.functions";
import { groupsAnyway, groupsMean, movedSaid } from "@/lib/rise/moved-words";

/** `day` null: the newest stored trading day. */
export function MovedWithIt({ symbol, day }: { symbol: string; day: string | null }) {
  const read = useServerFn(loadMovedWith);
  const [got, setGot] = useState<MovedLoad | null>(null);
  useEffect(() => {
    let live = true;
    setGot(null);
    read({ data: { symbol, day } }).then((r) => live && setGot(r)).catch(() => live && setGot({ moved: null, unavailable: "This part could not be read just now." }));
    return () => { live = false; };
  }, [symbol, day, read]);
  if (!got) return <p className="text-xs text-muted">Looking at the stocks that usually move like it…</p>;
  if (!got.moved) return <p className="text-xs text-muted">{got.unavailable}</p>;
  const m = got.moved;
  return (
    <div className="text-xs" data-testid="moved-with">
      <p className={m.state === "group" ? "" : "text-muted"}>{movedSaid(symbol, m)}</p>
      {m.rows.length > 0 && (
        <ul className="mt-1 space-y-0.5">
          {m.rows.map((r) => (
            <li key={r.symbol} className="flex max-w-md justify-between gap-3">
              <SiteLink to={marketLink(r.symbol, r.name)} className="min-w-0 truncate no-underline hover:text-primary"><span className="font-mono">{r.symbol}</span> <span className="text-muted">{r.name}</span></SiteLink>
              <span className={`shrink-0 font-mono ${r.move == null ? "text-muted" : toneOfText(fmtSignedPct(r.move, 1))}`}>{r.move == null ? "–" : fmtSignedPct(r.move, 1)}</span>
            </li>
          ))}
        </ul>
      )}
      {m.state === "group" && <p className="mt-1 text-muted">{groupsAnyway} {groupsMean}</p>}
    </div>
  );
}
