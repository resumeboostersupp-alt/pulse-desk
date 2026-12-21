// "Price check" under a market's big price (feeds round 4): which source the figure came from, whether the other live
// sources agree, and why this one was chosen (in the hover text). The rule is price-consensus.ts; the server hands in
// each source's own print and the page's live stream adds its own (Pyth, Yahoo's socket, the coin's exchange).
import { useEffect, useState } from "react";
import { consolidate, type SourcePrint } from "@/lib/price-consensus";
import { lastClosedSession, sessionCloseMs } from "@/lib/nyse-calendar";
import { loadPriceCheck, type PriceCheckView } from "@/lib/price-consensus.functions";
import type { StreamQuote } from "@/lib/stream-hub";

const STREAM_NAME: Record<string, string> = { pyth: "Pyth", yahoo: "Yahoo (stream)", coinbase: "Coinbase (stream)", kraken: "Kraken (stream)" };
const REFRESH_MS = 60_000;
const LINE = "mt-0.5 min-h-4 text-[11px] leading-4";

/** The server's prints plus the stream's tick; a stream tick from a source the server also read replaces nothing (both are shown). */
export function printsWithStream(view: PriceCheckView | null, stream: StreamQuote | null): SourcePrint[] {
  const out: SourcePrint[] = [...(view?.prints ?? [])];
  if (stream && Number.isFinite(stream.price) && stream.price > 0) {
    const source = STREAM_NAME[stream.source] ?? stream.source;
    // The exchange's own socket and its REST ticker are one source: the newer print stands for it.
    const same = source.replace(" (stream)", "");
    const i = out.findIndex((p) => p.source === same);
    const tick: SourcePrint = { source: i >= 0 ? same : source === "Pyth" ? "Pyth" : same, price: stream.price, asOf: stream.asOf, readAt: stream.receivedAt };
    if (i >= 0) { if ((out[i].asOf ?? out[i].readAt) < (tick.asOf ?? tick.readAt)) out[i] = tick; }
    else out.push(tick);
  }
  return out;
}

export function PriceCheck({ id, kind, stream }: { id: string; kind: string; stream: StreamQuote | null }) {
  const [view, setView] = useState<PriceCheckView | null | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now());
  const checked = kind === "equity" || kind === "crypto";
  useEffect(() => {
    if (!checked) return;
    let live = true;
    const read = () => loadPriceCheck({ data: { id, kind } }).then((v) => { if (live) { setView(v); setNow(Date.now()); } }).catch(() => { if (live) setView(null); });
    read();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") read(); }, REFRESH_MS);
    return () => { live = false; window.clearInterval(timer); };
  }, [id, kind, checked]);
  if (!checked) return null;
  // tabs27: the line is there from the first paint (it landed late and moved the Signal card 20 px on a phone).
  if (view === undefined) return <p className={`${LINE} text-muted`} data-price-check="reading">Price check: reading…</p>;
  const prints = printsWithStream(view ?? null, stream);
  if (!prints.length) return <p className={`${LINE} text-muted`} data-price-check="none">Price check: no other live price to compare</p>;
  const at = Math.max(now, stream?.receivedAt ?? 0);
  const open = view?.open ?? true;
  // A closed stock market is judged on its session's close (dataaudit5 D4): after-hours trades are not chosen.
  const c = consolidate(prints, kind === "equity" ? "stock" : "coin", at, open, kind === "equity" && !open ? sessionCloseMs(lastClosedSession(at, 0)) : null);
  const tone = c.status === "disagree" ? "text-warn" : "text-muted";
  const list = c.prints.map((p) => `${p.source}: ${p.price} (${p.verdict}${p.gap != null ? `, ${(p.gap * 100).toFixed(3)}% from the others` : ""})`).join("; ");
  return (
    <p className={`${LINE} ${tone}`} title={`${c.why} Prints: ${list}. One source's own print is shown, never a mix.`} data-price-check={c.status}>
      Price check: {c.label}
    </p>
  );
}
