import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { Quote } from "@/lib/market.functions";
import type { ExtraRow } from "@/lib/tab-extras.functions";
import { countText, D1_UNKNOWN, emptyRowNote, levelText, pctText, rollJoinText } from "@/lib/tab-extras";
import { keptRollsText } from "@/lib/e2e9/kept-rolls-text";
import { usePhoneRows } from "@/components/ui/phone-list";
import { ReadAt } from "@/components/ui/read-at";
import { useSavedView } from "@/components/tabs-upgrade";
import { sortBy } from "@/lib/tabs-upgrade";
import { rowGap } from "@/lib/tabs35/extra-rows";

/** The columns the extra tables sort on (tabs upgrade 2026-12-07); "group" keeps the board's order within each group. */
const EXTRA_SORTS = ["group", "symbol", "price", "d1", "w1", "m1", "y1"] as const;
type ExtraSort = (typeof EXTRA_SORTS)[number];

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

// Colour follows the figure as written (pctText: two places of a percent), so "0.00%" is never green or red (math audit 3).
const tone = (x: number | null | undefined) => (x == null || !Number.isFinite(x) || Math.round(Math.abs(x) * 10000) === 0 ? "" : x > 0 ? "text-up" : "text-down");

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
export function ExtraTable({ rows, groups, extra, hideCot = false, name = "extra", onOpen }: { rows: ExtraRow[]; groups: string[]; extra?: { head: string; cell: (row: ExtraRow) => ReactNode } | Array<{ head: string; cell: (row: ExtraRow) => ReactNode }>; hideCot?: boolean; /** The saved-view name for this table's sort. */ name?: string; /** Opens a row's market on the Chart. */ onOpen?: (row: ExtraRow) => void }) {
  const allExtras = extra == null ? [] : Array.isArray(extra) ? extra : [extra];
  // A column that would be nearly all "–" is left out (tabs upgrade 2026-12-07: on Currencies, 1 of 59 rows had a
  // large-speculator figure); the few figures it had are listed under the table instead.
  const cotRows = rows.filter((r) => r.cot);
  const cotThin = !hideCot && cotRows.length < Math.max(3, Math.ceil(rows.length / 10));
  const noCot = hideCot || cotThin;
  const extras = allExtras;
  const span = 7 + (noCot ? 0 : 1) + extras.length;
  const [find, setFind] = useState("");
  const q = find.trim().toUpperCase();
  const { view, sortOn } = useSavedView<ExtraSort>(`extra:${name}`, EXTRA_SORTS, { key: "group", dir: "asc" });
  const found = rows.filter((r) => !q || r.symbol.toUpperCase().includes(q) || r.name.toUpperCase().includes(q));
  // Sorted within each group; missing figures go last whichever way.
  const shown = view.key === "group" ? found : sortBy(found, (r) => (view.key === "symbol" ? r.symbol : view.key === "group" ? null : r.changes[view.key]), view.dir);
  const present = groups.filter((g) => shown.some((r) => r.group === g));
  // tabs26: a phone starts with the first ten markets as drawn; a group's heading goes with its first row. A search shows
  // every match.
  const drawn = present.flatMap((g) => shown.filter((r) => r.group === g));
  const place = new Map(drawn.map((r, i) => [r.feed, i]));
  const phone = usePhoneRows(10, q ? 0 : drawn.length, "markets");
  const head = (id: ExtraSort, label: string, right = true) => {
    const on = view.key === id;
    return (
      <th key={id} className={`py-1.5 pr-3 font-medium ${right ? "text-right" : ""}`} aria-sort={on ? (view.dir === "asc" ? "ascending" : "descending") : "none"}>
        <button type="button" onClick={() => sortOn(id, id === "symbol" ? "asc" : "desc")} className={`hover:text-fg ${on ? "text-primary" : ""}`} title="Sort by this column; again to flip">
          {label}
          {on ? (view.dir === "asc" ? " ↑" : " ↓") : ""}
        </button>
      </th>
    );
  };
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {rows.length > 8 && <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find, e.g. gold" aria-label="Find a market" className="w-44 rounded-md border border-border bg-bg px-2 py-1 text-sm" />}
        <span className="text-xs text-muted">
          {q ? `${shown.length} of ${rows.length} markets match` : `All ${rows.length} markets`}
          {view.key !== "group" && (
            <>
              {" · "}
              <button type="button" className="text-primary hover:underline" onClick={() => sortOn("group", "asc")}>back to the board&apos;s order</button>
            </>
          )}
        </span>
      </div>
      {/* tabs35: the market column stays in view while the figures scroll sideways on a phone (the table is 760 px wide). */}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted [&>th:first-child]:sticky [&>th:first-child]:left-0 [&>th:first-child]:z-10 [&>th:first-child]:bg-surface">
              {head("symbol", "Market", false)}
              {head("price", "Last close")}
              {head("d1", "1 day")}
              {head("w1", "1 week")}
              {head("m1", "1 month")}
              {head("y1", "1 year")}
              <th className="py-1.5 pr-3 font-medium">Place in 52 weeks</th>
              {!noCot && <th className="py-1.5 pr-3 font-medium">Large speculators, net</th>}
              {extras.map((e) => (
                <th key={e.head} className="py-1.5 pr-3 font-medium">{e.head}</th>
              ))}
            </tr>
          </thead>
          {present.map((g) => (
            <tbody key={g}>
              {groups.length > 1 && (
                <tr className={phone.rowClass(drawn.findIndex((r) => r.group === g))}>
                  <td colSpan={span} className="pt-3 pb-1 text-xs font-medium uppercase tracking-wider text-muted">{g}</td>
                </tr>
              )}
              {shown.filter((r) => r.group === g).map((r) => {
                // tabs35: a row whose later figures are not given says why once, in one cell across them, not a dash in each.
                const gap = rowGap(r.changes, r.source);
                const changeCells = [r.changes.d1, r.changes.w1, r.changes.m1, r.changes.y1].map((x, i) => (
                  <td key={i} className={`py-1.5 pr-3 text-right font-mono ${tone(x)}`}>{pctText(x)}</td>
                ));
                return (
                <tr key={r.feed} className={`border-b border-border/60 ${phone.rowClass(place.get(r.feed) ?? 0)}`}>
                  <td className="sticky left-0 z-10 bg-surface py-1.5 pr-3">
                    {onOpen ? (
                      <button type="button" onClick={() => onOpen(r)} className="text-left hover:text-primary" title={`Open ${r.symbol} on the Chart`}>
                        <span className="font-medium">{r.symbol}</span> <span className="text-xs text-muted">{r.name}</span>
                      </button>
                    ) : (
                      <>
                        <span className="font-medium">{r.symbol}</span> <span className="text-xs text-muted">{r.name}</span>
                      </>
                    )}
                    {r.changes.barOff && !gap && <span className="block text-xs text-muted" title="The newest daily bar for this market is more than 2% from the live price, so the changes that rest on the bars are not shown.">daily bar disagrees with the live price</span>}
                    {r.changes.d1From === "board" && !gap && <span className="block text-xs text-muted" title="The day change is the price list's own, against the exchange's previous close. The daily history jumps at its last step (a futures contract roll, or a currency history at another level than its quote), so the week, month, year and 52-week figures that rest on it are not shown.">daily history jumps: day change from the price list</span>}
                    {r.changes.d1Unknown && !gap && <span className="block text-xs text-muted" title={D1_UNKNOWN.title}>{D1_UNKNOWN.text}</span>}
                    {rollJoinText(r.changes.rollJoin) && <span className="block text-xs text-muted" title="Yahoo's continuous future moved to the next contract at its newest daily bar. Every earlier close is scaled by the gap between the old contract's last close and the new one's previous close at the exchange, so the week, month, year and 52-week figures measure moves, not the jump between two contracts. The 52-week low and high are on that joined scale.">{rollJoinText(r.changes.rollJoin)}</span>}
                    {keptRollsText(r.rollsJoined) && <span className="block text-xs text-muted" title="Yahoo's continuous future moved to the next contract on these earlier days. Each close before a roll is scaled by that roll's gap (kept from the day it was seen), so the week, month, year, 52-week and volatility figures compare one contract. The 52-week low and high are on that joined scale.">{keptRollsText(r.rollsJoined)}</span>}
                    {!gap && emptyRowNote(r.changes, r.source) && <span className="block text-xs text-muted">{emptyRowNote(r.changes, r.source)}</span>}
                  </td>
                  {gap?.from === "price" ? null : <td className="py-1.5 pr-3 text-right font-mono">{levelText(r.changes.price)}</td>}
                  {gap ? (
                    <>
                      {gap.from === "w1" ? changeCells[0] : null}
                      <td colSpan={gap.span} className="py-1.5 pr-3 text-xs text-muted" data-row-gap={gap.from}>{gap.why}</td>
                      {gap.place ? <td className="py-1.5 pr-3"><Place row={r} /></td> : null}
                    </>
                  ) : (
                    <>
                      {changeCells}
                      <td className="py-1.5 pr-3"><Place row={r} /></td>
                    </>
                  )}
                  {!noCot && <td className="py-1.5 pr-3"><Cot row={r} /></td>}
                  {extras.map((e) => (
                    <td key={e.head} className="py-1.5 pr-3">{e.cell(r)}</td>
                  ))}
                </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      {phone.more}
      {cotThin && cotRows.length > 0 && (
        <p className="mt-2 text-xs text-muted">
          Large speculators, net (CFTC), for the only {cotRows.length === 1 ? "market here that has" : `${cotRows.length} markets here that have`} a matching contract:{" "}
          {cotRows.map((r, i) => (
            <span key={r.feed}>
              {i ? " · " : ""}
              {r.symbol} <Cot row={r} />
            </span>
          ))}
          .
        </p>
      )}
      {q && !shown.length && (
        <p className="mt-2 text-sm text-muted">
          Nothing matches “{find.trim()}”.{" "}
          <button type="button" className="text-primary hover:underline" onClick={() => setFind("")}>Clear</button>
        </p>
      )}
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

