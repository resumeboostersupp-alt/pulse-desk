// learn2 stage 2 (owner 2026-12-20, "Yes, register it"): the likely-laggard list as a sell-side warning, on Stocks and
// on each listed stock's Signal card, with its live record beside it (register 2026-12-20-learn2-laggard-forward).
// Never a BUY, an order or a size. buys6: the shown BUY leaves these stocks out (buys6/shown.ts).
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadLaggardFor, loadLaggards, type LaggardAnswer } from "@/lib/learn/laggard.functions";

export function LaggardWarning({ symbol }: { symbol: string }) {
  const ask = useServerFn(loadLaggardFor);
  const [got, setGot] = useState<Awaited<ReturnType<typeof loadLaggardFor>> | null>(null);
  useEffect(() => {
    let alive = true;
    setGot(null);
    ask({ data: { symbol } }).then((v) => alive && setGot(v)).catch(() => alive && setGot(null));
    return () => {
      alive = false;
    };
  }, [ask, symbol]);
  if (!got || !got.listed || !got.words) return null;
  return (
    <div className="mt-2 rounded border border-warn/60 px-2 py-1" data-laggard="listed" title={got.history}>
      <p className="text-xs font-semibold text-warn">{got.words}</p>
      <p className="text-[11px] text-muted">
        On the {got.day} list ({got.names} of {got.eligible} stocks): ranked most likely to trail SPY over 120 sessions after costs{got.verdict === "passed" ? "" : " (not proven)"}. A warning, not an order. Live record: {got.record}.
      </p>
    </div>
  );
}

export function LaggardList({ onOpen }: { onOpen?: (symbol: string) => void }) {
  const ask = useServerFn(loadLaggards);
  const [got, setGot] = useState<LaggardAnswer | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let alive = true;
    ask().then((v) => alive && setGot(v)).catch(() => alive && setGot(null));
    return () => {
      alive = false;
    };
  }, [ask]);
  // tabs23: the list draws about 180 px (eight lines of symbols); the loading line holds that, so what sits under it does
  // not jump (equity/directory 0.36 of its 0.52 shift, sources/research).
  if (!got) return <p className="min-h-[11.5rem] text-xs text-muted" data-laggard-loading="">Loading the likely-laggard list…</p>;
  const shown = all ? got.symbols : got.symbols.slice(0, 40);
  return (
    <div className="space-y-2 text-sm" data-laggard-list={got.day ?? "none"}>
      <p className="text-xs font-semibold text-warn">{got.words ?? "Likely laggard: did not pass live, no longer shown as a warning"}</p>
      <p className="text-xs text-muted">
        A sell-side warning only: stocks the model ranks most likely to trail SPY over the next 120 sessions after trading costs; its history test did not pass. Never a buy, a sell order or a size. Live record: {got.record}.
      </p>
      {!got.words ? null : got.day ? (
        <>
          <p className="text-xs text-muted">List of {got.day}: {got.names} of {got.eligible} eligible US stocks (the top tenth). A new list on the first session of each month.</p>
          <div className="flex flex-wrap gap-1">
            {shown.map((s) => (
              <button key={s} type="button" onClick={() => onOpen?.(s)} className="rounded border border-border px-1.5 py-0.5 text-xs hover:bg-surface-2">
                {s}
              </button>
            ))}
            {got.symbols.length > shown.length ? (
              <button type="button" onClick={() => setAll(true)} className="rounded px-1.5 py-0.5 text-xs text-muted underline">
                all {got.symbols.length}
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <p className="text-xs text-muted">The first list is written on the first trading session of January 2027; nothing is listed before it.</p>
      )}
      <p className="text-[11px] text-muted">{got.history} Register {got.registerId}.</p>
    </div>
  );
}
