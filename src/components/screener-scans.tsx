// The Screener's "Scans today" view (screener4 S4, 2026-12-20; owner: "lets also upgrade our scanning capabilities").
// New BUYs and BUYs dropped since the session before, the session's movers from the board's stored prices, the
// pre-market and after-hours movers from their scans' stored views, and every scan's timing and coverage judged now (red
// when late or shrunk). Store only; rules in screener-scan.ts. None of these lists is a BUY claim of its own.
import { PhoneList } from "@/components/ui/phone-list";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadScans } from "@/lib/screener-every.functions";
import type { ScanRow, ScansPage } from "@/lib/screener-scan.server";
import { MOVER_TEXT } from "@/lib/screener-scan";
import { fmtSignedPct } from "@/components/ui/format";
import { Fold } from "@/components/ui/fold";
import { boardOfListing, verdictNote, verdictWord } from "@/lib/rating-words";
import { ReadFailed } from "@/components/ui/states";

const n = (x: number) => x.toLocaleString("en-US");
const pct = (x: number | null) => fmtSignedPct(x, 1);
const time = (iso: string | null) => (iso ? `${iso.slice(0, 16).replace("T", " ")} UTC` : "not stored");
// tabs20 item 1: the Every stock board's words (rating-words.ts): "LEANS UP" until its live record passes.
const BW = verdictWord("stocks-wide", true);
const reading = (r: ScanRow) => (r.verdict != null ? verdictWord(boardOfListing("stocks-wide", r.kind), r.verdict === 1 || r.verdict === 2) : "not read");

function Line({ r, right, note, onOpen }: { r: ScanRow; right: string; note?: string | null; onOpen: (symbol: string, name: string) => void }) {
  const thin = r.liquidity === "thin" || r.liquidity === "very-thin";
  return (
    <li>
      <button type="button" onClick={() => onOpen(r.symbol, r.name)} className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 px-4 py-2 text-left hover:bg-surface-2 ${thin ? "text-muted grayscale" : ""}`} data-scan-row={r.symbol}>
        <span className="min-w-0">
          <span className="font-mono text-sm">{r.symbol}</span>
          <span className="ml-2 inline-block max-w-full truncate align-bottom text-xs text-muted">{r.name}</span>
          {note ? <span className="block text-[11px] text-muted">{note}</span> : null}
        </span>
        <span className="text-right font-mono text-xs">
          <span className="block text-sm">{right}</span>
          <span className="block text-[11px] text-muted">{reading(r)}{r.wordDay ? ` at the ${r.wordDay} close` : ""}{thin ? " · thin" : ""}</span>
        </span>
      </button>
    </li>
  );
}

export function ScansToday({ onOpen }: { onOpen: (symbol: string, name: string) => void }) {
  const fetchPage = useServerFn(loadScans);
  const [view, setView] = useState<ScansPage | { unavailable: string } | null>(null);
  useEffect(() => {
    let stale = false;
    fetchPage()
      .then((v) => !stale && setView(v))
      .catch(() => !stale && setView({ unavailable: "The scans could not be reached just now." }));
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // tabs26: holds a screen; the scans landed above the flag tables and pushed them off it (0.16 wide, live check 50776002164).
  if (!view) return <p className="min-h-[100dvh] px-4 py-4 text-sm text-muted" data-scans-held="">Loading today&apos;s scans…</p>;
  if ("unavailable" in view) return <ReadFailed what="The scans" detail={view.unavailable} className="px-4 py-4" />;
  const red = view.health.filter((h) => h.state === "late" || h.state === "shrunk");
  return (
    <section className="space-y-3" data-scans-today>
      <div className="rounded-xl border border-border bg-surface px-4 py-3" data-scan-health>
        <h2 className="text-sm font-medium">{red.length ? `${red.length} scan${red.length === 1 ? "" : "s"} late or short` : "Every scan ran on time"}</h2>
        <ul className="mt-1 space-y-1 text-xs">
          {view.health.map((h) => (
            <li key={h.id} className={h.state === "late" || h.state === "shrunk" ? "text-down" : h.state === "paused" ? "text-warn" : "text-muted"} data-scan-state={h.state}>
              {h.line}
            </li>
          ))}
        </ul>
      </div>
      <div className="rounded-xl border border-border bg-surface">
        <h2 className="border-b border-border px-4 py-3 text-sm font-medium">
          {view.before ? `${n(view.added.length)} new ${BW} at the ${view.buyDay} close · ${n(view.dropped.length)} ${BW} dropped since ${view.before}${verdictNote("stocks-wide")}` : `New and dropped ${BW} start once two sessions under the stricter rule are stored.`}
        </h2>
        <p className="px-4 pt-2 text-[11px] text-muted" data-strict-note="">{view.strictNote}</p>
        {view.added.length ? (
          <Fold summary={`New ${BW} today (${n(view.added.length)})`} open>
            {/* tabs30: 200 rows open on a phone made this page 36,962 px tall (was 12,628); a phone starts with ten. */}
            <PhoneList as="ol" first={10} total={Math.min(200, view.added.length)} noun={BW} className="divide-y divide-border">{view.added.slice(0, 200).map((r) => <Line key={r.symbol} r={r} right={r.close == null ? "–" : `$${r.close.toFixed(2)}`} note={r.reason} onOpen={onOpen} />)}</PhoneList>
          </Fold>
        ) : null}
        {view.dropped.length ? (
          <Fold summary={`${BW} dropped today (${n(view.dropped.length)})`}>
            <ol className="divide-y divide-border">{view.dropped.slice(0, 200).map((r) => <Line key={r.symbol} r={r} right={r.close == null ? "–" : `$${r.close.toFixed(2)}`} note={r.now} onOpen={onOpen} />)}</ol>
          </Fold>
        ) : null}
      </div>
      <div className="rounded-xl border border-border bg-surface">
        <h2 className="border-b border-border px-4 py-3 text-sm font-medium">
          {view.session.open ? "Moving now" : `Movers in the ${view.session.day} session`}: {n(view.session.movers.length)} of {n(view.session.priced)} stocks with stored prices · newest price {time(view.session.at)}
        </h2>
        <p className="px-4 pt-2 text-[11px] text-muted">From the board&apos;s stored prices (read every collector pass during the session), against each stock&apos;s prior close: a gap of 3% or twice its usual day at the open, a move of twice its usual day, or a new 52-week closing high carried higher. Descriptive only, never a BUY of its own.</p>
        <PhoneList as="ol" first={10} total={view.session.movers.length} noun="movers" className="divide-y divide-border">
          {view.session.movers.map((m) => (
            <Line key={m.symbol} r={m} right={`${pct(m.move)}${m.mult != null ? ` · ${m.mult.toFixed(1)}×` : ""}`} note={m.flags.map((f) => MOVER_TEXT[f]).join("; ")} onOpen={onOpen} />
          ))}
        </PhoneList>
      </div>
      <div className="rounded-xl border border-border bg-surface">
        <h2 className="border-b border-border px-4 py-3 text-sm font-medium">Before the open ({view.premarket.day ?? "none stored"}, read {time(view.premarket.at)}) and after hours (from the {view.afterHours.ref ?? "–"} close, read {time(view.afterHours.at)})</h2>
        <Fold summary={`Pre-market movers (${n(view.premarket.rows.length)})`}>
          <ol className="divide-y divide-border">{view.premarket.rows.map((r) => <Line key={r.symbol} r={r} right={`${pct(r.gap)} · ${r.multiple.toFixed(1)}×`} onOpen={onOpen} />)}</ol>
        </Fold>
        <Fold summary={`After-hours movers (${n(view.afterHours.rows.length)})`}>
          <ol className="divide-y divide-border">{view.afterHours.rows.map((r) => <Line key={r.symbol} r={r} right={`${pct(r.move)}${r.mult != null ? ` · ${r.mult.toFixed(1)}×` : ""}`} note={r.leg === "pre" ? "pre-market price" : "after-hours price"} onOpen={onOpen} />)}</ol>
        </Fold>
      </div>
    </section>
  );
}
