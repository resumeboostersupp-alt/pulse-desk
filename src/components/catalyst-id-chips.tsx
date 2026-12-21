// The typed catalyst identifier on screen (catalysts4 stage A): a chip that says what kind of event an item is, which
// way that kind of news usually points, and the words that decided it. Display only. Not used in any score or pick.
import { PhoneList } from "@/components/ui/phone-list";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadCatalystIdIndex, loadStockCatalystIds, type IdChip, type IdIndex, type StockIds } from "@/lib/catalyst-id.functions";
import { ACCURACY, MIN_HELDOUT } from "@/lib/catalyst-id/accuracy-results";
import { identify } from "@/lib/catalyst-id/identify";
import { chipWord, TYPE_WORD, type CatalystType, type Direction, type Magnitude } from "@/lib/catalyst-id/types";
import { recordWords } from "@/lib/catalyst-study";

/** What is known of the stock's size, for the record of "events like this" (catalysts4 stage B). */
export type SizeCtx = { price?: number | null; dollarVolume?: number | null };

const TONE: Record<Direction, string> = { positive: "border-up/50 text-up", negative: "border-down/50 text-down", unknown: "border-border text-muted" };
const HINT: Record<Direction, string> = { positive: "This kind of news usually counts as good for the stock.", negative: "This kind of news usually counts as bad for the stock.", unknown: "This kind of news can cut either way." };

const usd = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : `$${Math.round(n / 1e3)}K`);

/** The size facts an item states, in words ("$40M, 25% of the company's value"). Empty when it states none. */
export function sizeWords(m: Magnitude): string {
  const parts: string[] = [];
  if (m.dollars != null) parts.push(`${usd(m.dollars)}${m.pctOfCap != null ? ` (${m.pctOfCap >= 10 ? m.pctOfCap.toFixed(0) : m.pctOfCap.toFixed(1)}% of the company's value)` : ""}`);
  if (m.shares != null) parts.push(`${m.shares >= 1e6 ? `${(m.shares / 1e6).toFixed(m.shares >= 1e7 ? 0 : 1)} million` : Math.round(m.shares).toLocaleString("en-US")} shares`);
  if (m.premiumPct != null) parts.push(`${m.premiumPct}% premium`);
  if (m.phase) parts.push(`phase ${m.phase}`);
  if (m.years != null) parts.push(`${m.years}-year term`);
  if (m.ratio != null) parts.push(`1-for-${m.ratio}`);
  if (m.guidancePct != null) parts.push(`guidance ${m.guidancePct > 0 ? "up" : "down"} ${Math.abs(m.guidancePct)}%`);
  return parts.join(", ");
}

/** How well the text rules do on this type, from the held-out half of the labelled fixture. */
export function measuredWords(type: CatalystType): string {
  const a = ACCURACY.heldout.byType[type];
  if (!a || !a.predicted) return `No real stored case of this type was in the ${ACCURACY.fixtureItems}-item labelled check, so its accuracy is unmeasured.`;
  const thin = a.predicted < MIN_HELDOUT ? ` Too few to lean on (under ${MIN_HELDOUT}), so it is marked possible.` : "";
  return `Labelled check: right ${a.right} of the ${a.predicted} times the rules said this; found ${a.right} of ${a.labelled} real cases.${thin}`;
}

type ChipLike = Pick<IdChip, "type" | "subtype" | "word" | "direction" | "confidence" | "matched" | "magnitude" | "pumpPattern" | "echo"> & Partial<Pick<IdChip, "basis" | "sources" | "day">>;

export function chipTitle(c: ChipLike, ctx: SizeCtx = {}): string {
  const size = sizeWords(c.magnitude);
  const record = c.type === "solicitation" ? null : recordWords(c.type, c.subtype, ctx).long;
  return [
    `${TYPE_WORD[c.type]}.`,
    c.type === "solicitation" ? "A law firm's notice to shareholders, not an event of the company's. Left out of the lawsuit count." : HINT[c.direction],
    c.matched ? `Decided by: "${c.matched}".` : null,
    size ? `Stated size: ${size}.` : null,
    c.pumpPattern ? "A known promotional pattern: the announcement itself is often the product." : null,
    c.echo ? "Read from a story about the stock's reaction, not from the announcement." : null,
    c.sources && c.sources > 1 ? `Carried by ${c.sources} stored items, counted once.` : null,
    c.basis === "code" ? "Decided by a filing or halt code, not by words." : measuredWords(c.type),
    "A label and a direction hint, not a forecast: no direction call here has passed a test.",
    record,
  ].filter(Boolean).join(" ");
}

/** One identified-type chip. Colour follows the direction hint; a dot keeps it from resting on colour alone. */
export function CatalystTypeChip({ chip, className = "", showDay = false, ctx }: { chip: ChipLike; className?: string; showDay?: boolean; ctx?: SizeCtx }) {
  const title = chipTitle(chip, ctx);
  return (
    <span title={title} tabIndex={0} className={`inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[11px] ${TONE[chip.direction]} ${className}`}>
      <span aria-hidden="true">{chip.direction === "positive" ? "▲" : chip.direction === "negative" ? "▼" : "•"}</span>
      {chip.word}
      {showDay && chip.day ? <span className="text-muted"> · {chip.day.slice(5)}</span> : null}
      <span className="sr-only"> {title}</span>
    </span>
  );
}

/** A news row's chip, read in the browser from the headline and summary already on the page. Null when it is not a catalyst. */
export function NewsTypeChip({ id, title, snippet, lane, className }: { id: string; title: string; snippet: string; lane: string; className?: string }) {
  const chip = useMemo(() => {
    const got = identify({ kind: "news", id, title, snippet, source: "", lane, at: null, tickers: [] });
    return got ? { type: got.type, subtype: got.subtype, word: chipWord(got), direction: got.direction, confidence: got.confidence, matched: got.matched[got.matched.length - 1]?.text ?? "", magnitude: got.magnitude, pumpPattern: got.pumpPattern, echo: got.echo, basis: "text" as const } : null;
  }, [id, title, snippet, lane]);
  return chip ? <CatalystTypeChip chip={chip} className={className} /> : null;
}

let indexPromise: Promise<{ index: IdIndex | null; unavailable: string | null }> | null = null;
let indexAt = 0;

/** The per-stock lead chips, read once per ten minutes for every row on the page. */
export function useCatalystIdIndex(): IdIndex | null {
  const fetchIndex = useServerFn(loadCatalystIdIndex);
  const [index, setIndex] = useState<IdIndex | null>(null);
  useEffect(() => {
    let cancel = false;
    if (!indexPromise || Date.now() - indexAt > 10 * 60_000) {
      indexAt = Date.now();
      indexPromise = fetchIndex().catch(() => ({ index: null, unavailable: "The identified catalysts could not be read." }));
    }
    void indexPromise.then((l) => !cancel && setIndex(l.index));
    return () => { cancel = true; };
  }, [fetchIndex]);
  return index;
}

/** A list row's chip: the stock's lead identified catalyst of the last two weeks, or nothing. */
export function SymbolCatalystTypeChip({ symbol, className, price }: { symbol: string; className?: string; price?: number | null }) {
  const index = useCatalystIdIndex();
  const chip = index?.bySymbol[symbol.toUpperCase()];
  return chip ? <CatalystTypeChip chip={chip} className={className} showDay ctx={{ price }} /> : null;
}

/** The stock page's row: every identified catalyst of the last two weeks, with the words that decided each. */
export function StockCatalystIds({ symbol }: { symbol: string }) {
  const fetchIds = useServerFn(loadStockCatalystIds);
  const [ids, setIds] = useState<StockIds | null>(null);
  useEffect(() => {
    let cancel = false;
    setIds(null);
    void fetchIds({ data: { symbol } }).then((l) => !cancel && setIds(l.ids)).catch(() => undefined);
    return () => { cancel = true; };
  }, [fetchIds, symbol]);
  if (!ids || (!ids.events.length && !ids.notices)) return null;
  return (
    <section aria-label="Identified catalysts" className="mb-4 rounded-md border border-border p-3">
      <h3 className="text-sm font-semibold">Identified catalysts · last {ids.days} days</h3>
      <p className="mt-0.5 text-xs text-muted">
        What kind of event each stored headline, filing or halt is, and the words that decided it. Labels and direction hints, not forecasts. Checked on {ids.measured.fixtureItems} hand-labelled stored items ({ids.measured.scoredOn}): {Math.round(ids.measured.heldoutAccuracy * 100)}% of the unseen half typed right, against {Math.round(ids.measured.oldRulesAccuracy * 100)}% for the earlier word rules. Types with few real cases say "Possible".
      </p>
      {ids.events.length ? (
        <PhoneList first={3} total={Math.min(ids.events.length, 8)} noun="catalysts" className="mt-2 space-y-1.5">
          {ids.events.slice(0, 8).map((e) => (
            <li key={`${e.type}:${e.day}:${e.matched}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs">
              <CatalystTypeChip chip={e} showDay />
              {e.title ? (e.url ? <a href={e.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:underline" title={e.title}>{e.title}</a> : <span className="min-w-0 flex-1 truncate" title={e.title}>{e.title}</span>) : <span className="text-muted">{e.matched}</span>}
              {sizeWords(e.magnitude) ? <span className="font-mono text-muted">{sizeWords(e.magnitude)}</span> : null}
              {e.sources > 1 ? <span className="text-muted">{e.sources} sources, one event</span> : null}
              {(() => { const r = recordWords(e.type, e.subtype).short; return r ? <span className="font-mono text-muted" title={recordWords(e.type, e.subtype).long}>events like this: {r}</span> : null; })()}
            </li>
          ))}
        </PhoneList>
      ) : null}
      {ids.notices ? <p className="mt-2 text-xs text-muted">{ids.notices} law-firm notice{ids.notices === 1 ? "" : "s"} to shareholders in the same days: not company events, left out above.</p> : null}
    </section>
  );
}
