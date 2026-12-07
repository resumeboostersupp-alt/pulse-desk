import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadFactorTiltsView, type TiltRow, type TiltsView } from "@/lib/backdrop.functions";
import { tiltChipText, tiltTitle } from "@/lib/factor-tilt";

// One factor-tilt chip per stock row, on any picker list. Requests made within a moment of each other go as one, and
// an answer is kept for ten minutes, so a page of forty rows asks the server once. A stock with no tilt shows nothing.
// Context only: the chip changes no pick, rank, score, flag or size.
type Got = { row: TiltRow | null; at: string | null };
const cache = new Map<string, { at: number; got: Got }>();
const waiting = new Map<string, Array<(g: Got) => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;

function ask(symbol: string, fetchTilts: (o: { data: { symbols: string[] } }) => Promise<TiltsView | null>, done: (g: Got) => void) {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < 600_000) return done(hit.got);
  waiting.set(symbol, [...(waiting.get(symbol) ?? []), done]);
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const batch = new Map(waiting);
    waiting.clear();
    const symbols = [...batch.keys()];
    fetchTilts({ data: { symbols } })
      .then((res) =>
        symbols.forEach((s) => {
          const got = { row: res?.rows?.[s] ?? null, at: res?.at ? res.at.slice(0, 10) : null };
          cache.set(s, { at: Date.now(), got });
          batch.get(s)?.forEach((f) => f(got));
        }),
      )
      .catch(() => symbols.forEach((s) => batch.get(s)?.forEach((f) => f({ row: null, at: null }))));
  }, 80);
}

/** The chip itself, from a row (exported for tests): nothing when there is no tilt. */
export function TiltChipView({ row, at, className = "", focusable = true }: { row: TiltRow | null | undefined; at?: string | null; className?: string; focusable?: boolean }) {
  if (!row) return null;
  const title = tiltTitle(row, at ?? null);
  return (
    <span
      className={`inline-flex items-center rounded border border-border px-1.5 py-0.5 text-xs text-muted ${className}`}
      title={title}
      aria-label={`Factor tilt: ${title}`}
      tabIndex={focusable ? 0 : undefined}
    >
      <span className="mr-1 text-fg/80">Style:</span>{tiltChipText(row)}
    </span>
  );
}

/**
 * A stock's factor-tilt chip, for a row in any picker list. Renders nothing while loading or when the stock has none.
 * `focusable={false}` inside a button (the button takes the focus; the hover text still shows).
 */
export function TiltChip({ symbol, className = "", focusable = true }: { symbol: string; className?: string; focusable?: boolean }) {
  const fetchTilts = useServerFn(loadFactorTiltsView);
  const sym = symbol.toUpperCase();
  const [got, setGot] = useState<Got | null>(() => cache.get(sym)?.got ?? null);
  useEffect(() => {
    let alive = true;
    setGot(cache.get(sym)?.got ?? null);
    ask(sym, fetchTilts, (g) => alive && setGot(g));
    return () => {
      alive = false;
    };
  }, [fetchTilts, sym]);
  return <TiltChipView row={got?.row} at={got?.at} className={className} focusable={focusable} />;
}
