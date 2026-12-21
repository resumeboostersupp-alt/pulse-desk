import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadStockFacts, type StockFacts } from "@/lib/stock-facts.functions";
import { sharedPageRead } from "@/lib/shared-read";
import { FACT_LABELS, FACT_ORDER, FACTS_NOTE } from "@/lib/stock-facts";

export type FactsBySymbol = Record<string, StockFacts> | null | undefined;

/** One request for a whole list of stocks; undefined while loading, null when it failed. */
export function useStockFacts(symbols: readonly string[]): FactsBySymbol {
  const fetchFacts = useServerFn(loadStockFacts);
  const key = useMemo(() => [...new Set(symbols.map((s) => s.toUpperCase()))].sort().join(","), [symbols]);
  const [facts, setFacts] = useState<FactsBySymbol>(undefined);
  useEffect(() => {
    if (!key) {
      setFacts({});
      return;
    }
    let alive = true;
    setFacts(undefined);
    sharedPageRead(`stock-facts:${key}`, () => fetchFacts({ data: { symbols: key.split(",") } }))
      .then((f) => alive && setFacts(f))
      .catch(() => alive && setFacts(null));
    return () => {
      alive = false;
    };
  }, [fetchFacts, key]);
  return facts;
}

/** The facts on record for one stock, as short labelled lines. Renders nothing when there are none (unless `always`). */
export function StockFactLines({ symbol, facts, always = false, className = "" }: { symbol: string; facts: FactsBySymbol; always?: boolean; className?: string }) {
  const f = facts?.[symbol.toUpperCase()];
  const rows = f ? FACT_ORDER.filter((k) => f[k]).map((k) => ({ k, text: f[k] as string })) : [];
  if (!rows.length) {
    if (!always) return null;
    return <p className={`text-xs text-muted ${className}`}>{facts === undefined ? "Reading what is on record…" : facts === null ? "The facts on record did not load." : "Nothing is on record for this stock yet: no halt this week, and its short interest, analyst and options figures have not been read."}</p>;
  }
  return (
    <dl className={`space-y-1 text-xs ${className}`} title={FACTS_NOTE}>
      {rows.map((r) => (
        <div key={r.k}>
          <dt className="inline font-medium">{FACT_LABELS[r.k]}: </dt>
          <dd className="inline text-muted">{r.text}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A framed block for a stock's own page. */
export function StockFactsCard({ symbol }: { symbol: string }) {
  const list = useMemo(() => [symbol], [symbol]);
  const facts = useStockFacts(list);
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">On record for {symbol.toUpperCase()}</h2>
      {facts?.[symbol.toUpperCase()]?.lists && (
        <p className="mt-2 text-sm">
          <span className="font-medium">On this site's lists: </span>
          <span className="text-muted">{facts[symbol.toUpperCase()].lists}</span>
        </p>
      )}
      <StockFactLines symbol={symbol} facts={facts} always className="mt-2 !text-sm" />
      <p className="mt-2 text-xs text-muted">{FACTS_NOTE}</p>
    </section>
  );
}

// ---------------------------------------------------------------- one line per stock, anywhere on a page
// Any list can drop <StockFactsFor symbol="X" /> into each row. Requests made within a moment of each other are
// sent as one, and an answer is kept for ten minutes, so a page of forty stocks asks the server once.
const cache = new Map<string, { at: number; facts: StockFacts | null }>();
const waiting = new Map<string, Array<(f: StockFacts | null) => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;

function ask(symbol: string, fetchFacts: (o: { data: { symbols: string[] } }) => Promise<Record<string, StockFacts>>, done: (f: StockFacts | null) => void) {
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < 600_000) return done(hit.facts);
  waiting.set(symbol, [...(waiting.get(symbol) ?? []), done]);
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    const batch = new Map(waiting);
    waiting.clear();
    const symbols = [...batch.keys()].sort();
    sharedPageRead(`stock-facts:${symbols.join(",")}`, () => fetchFacts({ data: { symbols } }))
      .then((res) => symbols.forEach((s) => { cache.set(s, { at: Date.now(), facts: res[s] ?? null }); batch.get(s)?.forEach((f) => f(res[s] ?? null)); }))
      .catch(() => symbols.forEach((s) => batch.get(s)?.forEach((f) => f(null))));
  }, 60);
}

/** The facts on record for one stock, for a row in any list. Renders nothing while loading or when there are none. */
export function StockFactsFor({ symbol, className = "" }: { symbol: string; className?: string }) {
  const fetchFacts = useServerFn(loadStockFacts);
  const sym = symbol.toUpperCase();
  // Start from what is already in hand: a row that is re-mounted (a live price tick re-draws some lists) must not
  // blank its lines and fetch them back, which made whole pages jump.
  const [facts, setFacts] = useState<StockFacts | null>(() => cache.get(sym)?.facts ?? null);
  useEffect(() => {
    let alive = true;
    setFacts(cache.get(sym)?.facts ?? null);
    ask(sym, fetchFacts, (f) => alive && setFacts(f));
    return () => {
      alive = false;
    };
  }, [fetchFacts, sym]);
  return <StockFactLines symbol={sym} facts={facts ? { [sym]: facts } : {}} className={className} />;
}
