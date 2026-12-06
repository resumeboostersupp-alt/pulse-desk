import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Quote } from "@/lib/market.functions";
import type { ExtraRow } from "@/lib/tab-extras.functions";
import { countText, levelText, pctText } from "@/lib/tab-extras";
import { ReadAt } from "@/components/ui/read-at";

/** The board's rows of one kind, as the server batch takes them; a stable key so a price tick does not re-ask. */
export function useBoardItems(board: Quote[] | null | undefined, kind: Quote["kind"]) {
  const items = useMemo(() => (board ?? []).filter((q) => q.kind === kind && q.feed).map((q) => ({ id: q.id, symbol: q.symbol, name: q.name, feed: q.feed as string })), [board, kind]);
  const key = items.map((i) => i.feed).join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({ items, key }), [key]);
}

/** Asks once now and again every `everyMs` while mounted; a failed re-read keeps what is on screen. */
export function useEvery<T>(key: string, everyMs: number, ask: () => Promise<T | null>): T | null | undefined {
  const [value, setValue] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const read = () =>
      ask()
        .then((v) => alive && setValue((old) => v ?? old ?? null))
        .catch(() => alive && setValue((old) => old ?? null));
    read();
    const t = setInterval(read, everyMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, everyMs]);
  return value;
}

const tone = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "" : x > 0 ? "text-up" : x < 0 ? "text-down" : "");

/** A 52-week bar with a dot where the price sits; "–" when the history is shorter than that. */
function Place({ row }: { row: ExtraRow }) {
  const p = row.changes.place52;
  if (p == null) return <span className="text-muted">–</span>;
  return (
    <span className="inline-flex items-center gap-2" title={`52-week range of daily closes ${levelText(row.changes.lo52)} to ${levelText(row.changes.hi52)}`}>
      <span className="relative inline-block h-1.5 w-16 rounded-full bg-surface-2" aria-hidden="true">
        <span className="absolute top-1/2 h-2.5 w-1 -translate-y-1/2 rounded bg-primary" style={{ left: `calc(${Math.round(p * 100)}% - 2px)` }} />
      </span>
      <span className="font-mono text-xs">{Math.round(p * 100)}%</span>
    </span>
  );
}

function Cot({ row }: { row: ExtraRow }) {
  const c = row.cot;
  if (!c) return <span className="text-muted">–</span>;
  return (
    <span title={`${c.plain}; CFTC report of ${c.reportDate}${c.prevDate ? `, change against ${c.prevDate}` : ""}. Large speculators' net share of all open contracts: ${pctText(c.share, 1)}.`}>
      <span className={`font-mono ${tone(c.net)}`}>{countText(c.net, true)}</span>
      <span className="ml-1 font-mono text-xs text-muted">({c.change == null ? "–" : countText(c.change, true)} wk)</span>
    </span>
  );
}

/** The change and range table, one block per group. `extra` adds columns per row (the rate gap on the Currencies tab). */
export function ExtraTable({ rows, groups, extra, hideCot = false }: { rows: ExtraRow[]; groups: string[]; extra?: { head: string; cell: (row: ExtraRow) => ReactNode } | Array<{ head: string; cell: (row: ExtraRow) => ReactNode }>; hideCot?: boolean }) {
  const extras = extra == null ? [] : Array.isArray(extra) ? extra : [extra];
  const span = 7 + (hideCot ? 0 : 1) + extras.length;
  const [find, setFind] = useState("");
  const q = find.trim().toUpperCase();
  const shown = rows.filter((r) => !q || r.symbol.toUpperCase().includes(q) || r.name.toUpperCase().includes(q));
  const present = groups.filter((g) => shown.some((r) => r.group === g));
  return (
    <>
      {rows.length > 8 && <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find, e.g. gold" aria-label="Find a market" className="mt-3 w-44 rounded-md border border-border bg-bg px-2 py-1 text-sm" />}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted">
              <th className="py-1.5 pr-3 font-medium">Market</th>
              <th className="py-1.5 pr-3 text-right font-medium">Last close</th>
              <th className="py-1.5 pr-3 text-right font-medium">1 day</th>
              <th className="py-1.5 pr-3 text-right font-medium">1 week</th>
              <th className="py-1.5 pr-3 text-right font-medium">1 month</th>
              <th className="py-1.5 pr-3 text-right font-medium">1 year</th>
              <th className="py-1.5 pr-3 font-medium">Place in 52 weeks</th>
              {!hideCot && <th className="py-1.5 pr-3 font-medium">Large speculators, net</th>}
              {extras.map((e) => (
                <th key={e.head} className="py-1.5 pr-3 font-medium">{e.head}</th>
              ))}
            </tr>
          </thead>
          {present.map((g) => (
            <tbody key={g}>
              {groups.length > 1 && (
                <tr>
                  <td colSpan={span} className="pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-muted">{g}</td>
                </tr>
              )}
              {shown.filter((r) => r.group === g).map((r) => (
                <tr key={r.feed} className="border-b border-border/60">
                  <td className="py-1.5 pr-3">
                    <span className="font-medium">{r.symbol}</span> <span className="text-xs text-muted">{r.name}</span>
                  </td>
                  <td className="py-1.5 pr-3 text-right font-mono">{levelText(r.changes.price)}</td>
                  {[r.changes.d1, r.changes.w1, r.changes.m1, r.changes.y1].map((x, i) => (
                    <td key={i} className={`py-1.5 pr-3 text-right font-mono ${tone(x)}`}>{pctText(x)}</td>
                  ))}
                  <td className="py-1.5 pr-3"><Place row={r} /></td>
                  {!hideCot && <td className="py-1.5 pr-3"><Cot row={r} /></td>}
                  {extras.map((e) => (
                    <td key={e.head} className="py-1.5 pr-3">{e.cell(r)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {q && !shown.length && <p className="mt-2 text-sm text-muted">Nothing matches “{find.trim()}”.</p>}
    </>
  );
}

/** The sources line under a section: what each figure is and when it was read. */
export function SourcesLine({ pricesAt, cotAt, missing, children, hideCot = false }: { pricesAt: string | null; cotAt: string | null; missing: string[]; children?: ReactNode; hideCot?: boolean }) {
  return (
    <p className="mt-3 text-xs text-muted">
      Changes and the 52-week place are from Yahoo Finance daily closes (the place is where the last close sits between the lowest and highest close of the past 52 weeks; a market with less than about ten months of history shows “–”) <ReadAt at={pricesAt} every="5 min" />.
      {hideCot ? null : <>{" "}Large speculators are the traders the CFTC Commitments of Traders report counts as non-commercial, mostly funds; net is long contracts less short, with the change on the week before in brackets; counted on Tuesdays, published on Fridays; shown only where the CFTC has one matching market <ReadAt at={cotAt} every="1 day" />.</>}
      {missing.length ? ` No price history came back for ${missing.join(", ")} just now.` : ""}
      {" "}All of this describes what has happened; none of it has been tested here as a signal.
      {children}
    </p>
  );
}

