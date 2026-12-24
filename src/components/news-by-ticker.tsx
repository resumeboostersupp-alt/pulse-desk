import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { loadNewsBoard } from "@/lib/news-board.functions";
import { loadNewsQuotesFn } from "@/lib/news-moves.functions";
import { HEADLINE_ONLY, groupByTicker, moveSince, quoteSymbols } from "@/lib/news-moves";
import { dash, useFeed } from "@/components/feed-panel";
import { ReadAt } from "@/components/ui/read-at";
import { showingLine } from "@/lib/tabs-upgrade";
import { signedFixed } from "@/lib/signed-text";

const SHOWN = 5;
/** Groups shown before "Show every group" (it used to stop at 12 with no word of the rest). */
const GROUPS_SHOWN = 12;
const nyTime = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }) : dash;
};

/** News tab: headlines grouped by the company or market they name, with the price move since each was published. */
export function NewsByTicker({ onOpen }: { onOpen?: (symbol: string) => void } = {}) {
  const readBoard = useServerFn(loadNewsBoard);
  const readQuotes = useServerFn(loadNewsQuotesFn);
  const board = useFeed(readBoard, 10 * 60_000);
  const groups = useMemo(() => groupByTicker(board?.items ?? []), [board]);
  const symbols = useMemo(() => quoteSymbols(groups, 10), [groups]);
  const key = symbols.join(",");
  const [quotes, setQuotes] = useState<Awaited<ReturnType<typeof readQuotes>> | undefined>(undefined);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [allGroups, setAllGroups] = useState(false);
  const groupsShown = allGroups ? groups : groups.slice(0, GROUPS_SHOWN);
  const ask = useCallback(() => (symbols.length ? readQuotes({ data: { symbols } }) : Promise.resolve(null)), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true;
    if (!symbols.length) return;
    ask().then((q) => alive && setQuotes((old) => q ?? old ?? null)).catch(() => alive && setQuotes((old) => old ?? null));
    return () => {
      alive = false;
    };
  }, [ask, symbols.length]);
  const bars = quotes?.data?.bars ?? {};
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Headlines by company and market</h2>
        {quotes?.readAt || quotes === undefined ? <span className={`text-xs text-muted ${quotes === undefined ? "invisible" : ""}`} aria-hidden={quotes === undefined ? "true" : undefined}>Prices: Yahoo Finance, 15-minute bars · <ReadAt at={quotes?.readAt} every="30 min" from="live-price" hold /></span> : null}
      </div>
      <p className="mt-1 text-sm text-muted">{HEADLINE_ONLY} Companies are those on the site's lists that the headline names; a market group (oil, gold, bitcoin, the S&amp;P 500, yields, the dollar) comes from words in the title. The same story from several outlets is shown once.</p>
      {quotes?.note ? <p className="mt-1 text-xs text-muted">{quotes.note}</p> : null}
      {board === undefined && <p className="mt-2 min-h-[100dvh] text-sm text-muted">Reading the news feeds…</p>}
      {board === null && <p className="mt-2 text-sm text-muted">– The news could not be read just now.</p>}
      {board && groups.length === 0 && <p className="mt-2 text-sm text-muted">– No headline names a listed company or a market just now.</p>}
      <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {groupsShown.map((g) => {
          const b = bars[g.key] ?? [];
          const all = open[g.key];
          const shown = all ? g.items : g.items.slice(0, SHOWN);
          return (
            <div key={g.key} className="min-w-0 rounded-lg border border-border px-3 py-2">
              <h3 className="text-sm font-medium">
                {g.label} {g.kind === "market" ? <span className="font-mono text-xs text-muted">{g.key}</span> : null} <span className="font-normal text-muted">({g.items.length})</span>
                {onOpen && g.kind !== "market" ? (
                  <button type="button" onClick={() => onOpen(g.key)} className="ml-2 text-xs font-normal text-primary hover:underline" title={`Open ${g.key} on the Chart`}>
                    Chart →
                  </button>
                ) : null}
              </h3>
              {!b.length && <p className="text-xs text-muted">– No quote read for {g.key}{quotes === undefined ? " yet" : ""}, so no move is shown.</p>}
              <ul className="mt-1 divide-y divide-border">
                {shown.map((i) => {
                  const mv = moveSince(b, i.date);
                  return (
                    <li key={i.url} className="py-1.5">
                      <a href={i.url} target="_blank" rel="noreferrer" className="text-sm hover:underline max-sm:block max-sm:min-h-11 max-sm:py-0.5">{i.title}</a>
                      <p className="font-mono text-xs text-muted" suppressHydrationWarning>
                        {i.outlet}{i.via !== i.outlet ? ` via ${i.via}` : ""} · {nyTime(i.date)} ET
                        {b.length ? (mv ? <span className={Number(signedFixed(mv.pct, 2)) > 0 ? "text-up" : Number(signedFixed(mv.pct, 2)) < 0 ? "text-down" : ""}>{` · ${signedFixed(mv.pct, 2)}% since (${nyTime(mv.fromAt)} to ${nyTime(mv.lastAt)})`}</span> : " · move –: no bar after it, or it predates the bars") : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
              {g.items.length > shown.length && (
                <button type="button" className="mt-1 min-h-9 text-xs text-primary hover:underline" onClick={() => setOpen((o) => ({ ...o, [g.key]: true }))}>Show all {g.items.length}</button>
              )}
            </div>
          );
        })}
      </div>
      {groups.length > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted">
          <span>{showingLine(groupsShown.length, groups.length, "companies and markets")}</span>
          {groups.length > GROUPS_SHOWN && (
            <button type="button" className="min-h-9 text-primary hover:underline" onClick={() => setAllGroups((v) => !v)}>
              {allGroups ? `Show the first ${GROUPS_SHOWN}` : `Show every group (${groups.length})`}
            </button>
          )}
        </p>
      )}
    </section>
  );
}
