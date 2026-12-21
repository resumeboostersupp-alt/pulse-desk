import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { View } from "@/components/ui/page-views";
import { useServerFn } from "@tanstack/react-start";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Fold } from "@/components/ui/fold";
import { Pill } from "@/components/ui/pill";
import { fmt, pct } from "@/lib/signals";
import { ageText, filterRows, kindOfInstrumentType, sortRows, type GridRow, type LiveKind, type LiveStatus, type SortKey } from "@/lib/live-hub";
import { loadCoinProducts, loadMonitorList, type CoinProducts, type Extra, type MonitorItem } from "@/lib/live-monitor.functions";
import { useLivePrices, type LivePrice } from "@/lib/use-live-prices";
import * as nyse from "@/lib/nyse-calendar";
import { SESSION_WORD, stockSession, topMovers } from "@/lib/desk-figures";
import { LiveTopBlocks } from "@/components/live-top";

const STATUS_WORD: Record<LiveStatus, string> = { live: "Live", delayed: "Delayed", closed: "Closed", waiting: "No price yet" };

/**
 * A small mark for how fresh a price is: live (a trade in the last minute while its market is open), delayed (the
 * market is open but the newest price is older), closed (the market is shut; the price is its last one) or waiting.
 * compact shows the price's age beside a dot, for dense lists.
 */
export function LiveBadge({ status, asOf, now, compact = false }: { status: LiveStatus; asOf: number | null; now?: number; compact?: boolean }) {
  const at = now ?? Date.now();
  const age = asOf != null ? ageText(at - asOf) : null;
  const title = `${STATUS_WORD[status]}${age ? `: price from ${age} ago` : asOf == null && status !== "waiting" ? ": the source gave no time for this price" : ""}`;
  if (compact) {
    const dot = status === "live" ? "bg-up" : status === "delayed" ? "bg-primary" : "bg-muted";
    return (
      <span title={title} className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot} ${status === "live" ? "" : "opacity-70"}`} aria-hidden="true" />
        <span className="sr-only">{STATUS_WORD[status]}, </span>
        <span className="tabular-nums">{age ?? (status === "waiting" ? "—" : "no time")}</span>
      </span>
    );
  }
  return (
    <Pill tone={status === "live" ? "up" : status === "delayed" ? "accent" : "muted"} dot title={title}>
      {STATUS_WORD[status]}
      {age ? ` · ${age}` : ""}
    </Pill>
  );
}

type Group = "stocks" | "funds" | "fx" | "coins";
const GROUPS: Array<{ id: Group; label: string }> = [
  { id: "stocks", label: "Stocks" },
  { id: "funds", label: "Funds and futures" },
  { id: "fx", label: "Currencies" },
  { id: "coins", label: "Coins" },
];
const groupOf = (kind: LiveKind): Group => (kind === "stock" ? "stocks" : kind === "fund" || kind === "future" ? "funds" : kind === "fx" ? "fx" : "coins");

const PAGE = 50;
const n = (x: number) => x.toLocaleString("en-US");

function priceText(price: number | null, kind: LiveKind): string {
  if (price == null) return "—";
  if (kind === "fx") return price.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  if (price < 1) return price.toLocaleString("en-US", { maximumSignificantDigits: 4 });
  return fmt(price);
}

type Row = GridRow & { live?: LivePrice };

/** The ids starred on the market pages (kept in this browser), pinned to the top of each group. */
function readWatch(): Set<string> {
  try {
    const raw = window.localStorage.getItem("pulse-desk-watch");
    const list = raw ? (JSON.parse(raw) as Array<{ id?: unknown }>) : [];
    return new Set(Array.isArray(list) ? list.map((item) => String(item?.id ?? "")).filter(Boolean) : []);
  } catch {
    return new Set();
  }
}

const GridLine = memo(function GridLine({ row, now, pinned = false, onOpen }: { row: Row; now: number; pinned?: boolean; onOpen?: (row: GridRow) => void }) {
  const [flash, setFlash] = useState<"" | "up" | "down">("");
  const prev = useRef(row.price);
  useEffect(() => {
    const before = prev.current;
    prev.current = row.price;
    if (before == null || row.price == null || before === row.price) return;
    setFlash(row.price > before ? "up" : "down");
    const t = window.setTimeout(() => setFlash(""), 700);
    return () => window.clearTimeout(t);
  }, [row.price]);
  const tone = row.change == null ? "text-muted" : row.change > 0 ? "text-up" : row.change < 0 ? "text-down" : "text-muted";
  return (
    <div
      role="row"
      // Every row opens the Chart and the asset panel, by click or Enter (tabs upgrade 2026-12-07).
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen ? () => onOpen(row) : undefined}
      onKeyDown={onOpen ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(row); } } : undefined}
      title={onOpen ? `Open ${row.symbol} on the Chart` : undefined}
      className={`grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 border-b border-border px-4 py-2 text-sm sm:grid-cols-[6rem_minmax(0,1fr)_7rem_5.5rem_5.5rem] sm:px-5 ${onOpen ? "cursor-pointer hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" : ""} ${flash === "up" ? "bg-up/15" : flash === "down" ? "bg-down/15" : ""}`}
      style={{ transition: flash ? "none" : "background-color 700ms ease-out" }}
    >
      <div role="cell" className="min-w-0 sm:contents">
        <span className="block truncate font-medium sm:font-semibold">{pinned ? <span className="text-primary" title="On your watchlist">★ </span> : null}{row.symbol}</span>
        <span className="block truncate text-xs text-muted sm:text-sm sm:text-fg">{row.name}</span>
      </div>
      <div role="cell" className="text-right tabular-nums">
        {priceText(row.price, row.kind)}
        <span className={`block text-xs sm:hidden ${tone}`}>{pct(row.change)}</span>
      </div>
      <div role="cell" className={`hidden text-right tabular-nums sm:block ${tone}`} title={row.live ? `Change from ${row.live.changeBasis}` : undefined}>
        {pct(row.change)}
      </div>
      <div role="cell" className="text-right">
        <LiveBadge status={row.status} asOf={row.live?.asOf ?? null} now={now} compact />
      </div>
    </div>
  );
});

function SortButton({ id, label, sort, onSort, className = "" }: { id: SortKey; label: string; sort: { key: SortKey; dir: "asc" | "desc" }; onSort: (key: SortKey) => void; className?: string }) {
  const on = sort.key === id;
  return (
    <button type="button" onClick={() => onSort(id)} className={`min-h-9 text-xs font-semibold uppercase tracking-wider ${on ? "text-primary" : "text-muted hover:text-fg"} ${className}`} aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}>
      {label}
      {on ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
    </button>
  );
}

/**
 * The Live page: every market the site watches, with how fresh each price is. extra adds symbols to watch (the
 * cheap-stock list); they get a streaming socket ahead of the universe's long tail.
 */
export function LiveMonitorPage({ extra, onOpen, after }: { extra?: Extra[]; onOpen?: (row: GridRow) => void; /** A card the desk adds under the monitor (it joins the monitor's sub-tab). */ after?: ReactNode }) {
  const fetchList = useServerFn(loadMonitorList);
  const fetchCoins = useServerFn(loadCoinProducts);
  const extraKey = JSON.stringify(extra ?? []);
  const [items, setItems] = useState<MonitorItem[] | null>(null);
  const [coins, setCoins] = useState<CoinProducts | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancel = false;
    setError(null);
    fetchList({ data: { extra: JSON.parse(extraKey) as Extra[] } })
      .then((res) => !cancel && setItems(res.items))
      .catch(() => !cancel && setError("The list of markets could not be loaded. Reload to try again."));
    fetchCoins()
      .then((res) => !cancel && setCoins(res))
      .catch(() => !cancel && setCoins({ products: [], fetchedAt: null, refused: false, error: "Coinbase's product list could not be loaded." }));
    return () => {
      cancel = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extraKey]);

  const symbols = useMemo(() => (items ?? []).map((i) => i.id), [items]);
  const coinIds = useMemo(() => (coins?.products ?? []).map((p) => p.id), [coins]);
  const kinds = useMemo(() => Object.fromEntries((items ?? []).map((i) => [i.id, i.kind])), [items]);
  const live = useLivePrices(symbols, coinIds, { kinds });

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, []);

  const [group, setGroup] = useState<Group>("stocks");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "rank", dir: "asc" });
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [group, query, sort]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const add = (id: string, symbol: string, name: string, listKind: LiveKind, rank: number) => {
      const p = live.prices.get(id);
      // The feed's own instrument type, once known, decides the group (a trust listed as a company is a fund).
      const kind = listKind === "coin" ? "coin" : kindOfInstrumentType(p?.instrumentType) ?? listKind;
      out.push({ id, symbol, name, kind, rank, price: p?.price ?? null, change: p?.change ?? null, age: p?.asOf != null ? Math.max(0, now - p.asOf) : null, status: p?.status ?? "waiting", live: p });
    };
    (items ?? []).forEach((i, r) => add(i.id, i.symbol, i.name, i.kind, r));
    (coins?.products ?? []).forEach((c, r) => add(c.id, c.symbol, c.name, "coin", 100_000 + r));
    return out;
  }, [items, coins, live.prices, now]);

  const counts = useMemo(() => {
    const c: Record<Group, { all: number; live: number }> = { stocks: { all: 0, live: 0 }, funds: { all: 0, live: 0 }, fx: { all: 0, live: 0 }, coins: { all: 0, live: 0 } };
    for (const r of rows) {
      const g = groupOf(r.kind);
      c[g].all++;
      if (r.status === "live") c[g].live++;
    }
    return c;
  }, [rows]);

  // Watchlist names first (audit upgrade); read again whenever the page is shown, since the star lives on other pages.
  const [watchIds, setWatchIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const read = () => document.visibilityState === "visible" && setWatchIds(readWatch());
    setWatchIds(readWatch());
    document.addEventListener("visibilitychange", read);
    window.addEventListener("focus", read);
    return () => {
      document.removeEventListener("visibilitychange", read);
      window.removeEventListener("focus", read);
    };
  }, []);
  // "Freeze order": the rows keep their places while prices tick, so a sorted list does not jump under the thumb.
  const [frozen, setFrozen] = useState<string[] | null>(null);
  const sorted = useMemo(() => {
    const list = sortRows(filterRows(rows.filter((r) => groupOf(r.kind) === group), query) as GridRow[], sort.key, sort.dir) as Row[];
    return [...list.filter((r) => watchIds.has(r.id)), ...list.filter((r) => !watchIds.has(r.id))];
  }, [rows, group, query, sort, watchIds]);
  useEffect(() => setFrozen(null), [group, query, sort]);
  const shown = useMemo(() => {
    if (!frozen) return sorted;
    const byId = new Map(sorted.map((r) => [r.id, r]));
    return frozen.map((id) => byId.get(id)).filter((r): r is Row => r != null);
  }, [sorted, frozen]);
  const movers = useMemo(() => topMovers(rows.filter((r) => groupOf(r.kind) === group), 3), [rows, group]);
  // Every stock this monitor prices, for the top's session lead, breadth and timeline (no second stream for them).
  const universe = useMemo(() => rows.filter((r) => r.kind === "stock").map((r) => ({ id: r.symbol, price: r.price ?? 0, change: r.change, status: r.price == null ? ("waiting" as const) : r.status, asOf: r.live?.asOf ?? null })), [rows]);
  const session = stockSession(now, nyse);
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const view = shown.slice(page * PAGE, page * PAGE + PAGE);
  const onSort = (key: SortKey) => setSort((cur) => (cur.key === key ? { key, dir: cur.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "change" || key === "price" ? "desc" : "asc" }));

  const t = live.totals;
  const stockSockets = live.sockets.stocks;
  const stockUp = stockSockets.filter((s) => s === "up").length;
  const stockDown = stockSockets.filter((s) => s === "down" || s === "gave up").length;
  const loading = !items && !error;

  return (
    <div className="space-y-4">
      {/* The information that matters most first (owner 2026-12-06); the full monitor follows. */}
      <LiveTopBlocks universe={universe}>
      <View k="monitor" className="space-y-4">
      <Panel label="Live prices">
        <PanelHeader eyebrow="Every market" title="Every market we watch, live" lineage="live-price">
          {loading ? (
            <p>Loading the list of markets…</p>
          ) : error ? (
            <p className="text-down">{error}</p>
          ) : (
            <p>
              <strong className="text-fg">{n(t.live)}</strong> of <strong className="text-fg">{n(t.asked)}</strong> markets have a price less than a minute old right now.
            </p>
          )}
        </PanelHeader>
        {!loading && !error && t.pollRefused && <p className="px-4 pb-2 text-sm text-down sm:px-5">The price poll was refused by Yahoo, so it is paused for half an hour. Streamed prices are not affected.</p>}
        {!loading && !error && (
          <Fold summary="How these prices arrive" hint="feeds, delays and what live means" className="border-t border-border">
          <div className="space-y-2 text-sm text-muted">
            <p>
              Watching {n(t.asked)} markets. {n(t.live)} have a price less than a minute old right now
              {t.live ? ` (${n(t.streaming)} of them from the stream)` : ""}. {n(t.delayed)} are delayed and {n(t.closed)} are closed
              {t.waiting ? `; ${n(t.waiting)} have no price yet` : ""}. {t.newestTickAt != null ? `Newest streamed price arrived ${ageText(now - t.newestTickAt)} ago.` : "No streamed price has arrived yet."}
            </p>
            <p>
              Stock feed: {stockUp} of {stockSockets.length || live.totals.socketsPlanned - (coinIds.length ? 1 : 0)} connections open
              {stockDown ? `; ${stockDown} down and being retried (never given up: every 30 seconds to 5 minutes after the quick retries, and at once when the network comes back or you return to this tab)` : ""}. Coin feed:{" "}
              {live.sockets.coins === "up" ? "open" : live.sockets.coins === "down" || live.sockets.coins === "gave up" ? "down and being retried; Kraken carries the coins it lists meanwhile" : live.sockets.coins ?? "not started"}
              {coins?.error ? ` (${coins.error} Watching the board's own coins instead.)` : ""}.
            </p>
            {t.overflow > 0 && <p>{n(t.overflow)} stocks are past what the stream connections carry here; their prices come from a slower poll instead, and show as delayed when that price is over a minute old.</p>}
            {t.pollViaAlpaca > 0 && <p>{t.pollViaAlpaca} stock price{t.pollViaAlpaca === 1 ? " is" : "s are"} coming from Alpaca's free feed instead: the last trade on the IEX exchange, which for a quiet stock can be minutes old.</p>}
            <p>These feeds are free and unofficial: Yahoo's streaming quotes for stocks, funds, futures and currencies, and Coinbase's public ticker for coins. Either can stop or change without notice.</p>
            <p>Stock prices stream only while the market is open, including pre-market and after-hours when the feed sends them. Outside those hours the price shown is the last one before the market shut.</p>
            <p>A price marked delayed is not live. It is the newest price we have, and its age is shown beside it. Live means a trade in the last minute while that market is open.</p>
            <p>Day change is from the previous close. For coins it is the change over the last 24 hours, on Coinbase, in US dollars.</p>
          </div>
          </Fold>
        )}
      </Panel>

      <Panel label="Price grid">
        <div className="flex flex-wrap gap-2 border-b border-border px-4 py-3 sm:px-5" role="tablist" aria-label="Groups">
          {GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={group === g.id}
              onClick={() => setGroup(g.id)}
              className={`min-h-11 rounded-full border px-3 text-sm ${group === g.id ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted hover:text-fg"}`}
            >
              {g.label} <span className="tabular-nums">{n(counts[g.id].all)}</span>
              {counts[g.id].live ? <span className="ml-1 text-xs text-up tabular-nums">· {n(counts[g.id].live)} live</span> : null}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs sm:px-5">
          {group !== "coins" && group !== "fx" && (
            <Pill tone={session === "regular" ? "up" : session === "pre" || session === "after" ? "accent" : "muted"} dot title="The US stock session by the New York clock and the exchange calendar">
              {SESSION_WORD[session]}
            </Pill>
          )}
          {group === "coins" && <Pill tone="up" dot>Coins trade around the clock</Pill>}
          {group === "fx" && <Pill tone="muted" dot>Currencies: Sunday 5 PM to Friday 5 PM ET</Pill>}
          <button type="button" onClick={() => setFrozen((cur) => (cur ? null : sorted.map((r) => r.id)))} aria-pressed={frozen != null} className={`min-h-9 rounded-full border px-3 ${frozen ? "border-primary text-primary" : "border-border text-muted hover:text-fg"}`}>
            {frozen ? "Order frozen · unfreeze" : "Freeze order"}
          </button>
          {watchIds.size > 0 && <span className="text-muted">★ your watchlist is pinned first</span>}
        </div>
        {(movers.up.length > 0 || movers.down.length > 0) && (
          <div className="grid grid-cols-2 gap-px border-b border-border bg-border text-xs">
            {([["Most up", movers.up], ["Most down", movers.down]] as const).map(([label, list]) => (
              <div key={label} className="min-w-0 bg-surface px-4 py-2 sm:px-5">
                <p className="text-[11px] uppercase tracking-wider text-muted">{label} {group === "coins" ? "over 24 h" : "today"}</p>
                <ul className="mt-1 space-y-0.5 font-mono">
                  {list.length ? list.map((r) => (
                    <li key={r.id} className="flex justify-between gap-2">
                      <span className="truncate">{r.symbol}</span>
                      <span className={(r.change ?? 0) >= 0 ? "text-up" : "text-down"}>{pct(r.change)}</span>
                    </li>
                  )) : <li className="text-muted">–</li>}
                </ul>
              </div>
            ))}
          </div>
        )}
        <div className="border-b border-border px-4 py-3 sm:px-5">
          <label className="sr-only" htmlFor="live-search">Search by symbol or name</label>
          <input
            id="live-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by symbol or name"
            className="min-h-11 w-full rounded-lg border border-border bg-bg px-3 text-base sm:text-sm"
          />
        </div>
        <div role="table" aria-label="Prices">
          <div role="row" className="sticky top-[3.75rem] z-10 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 border-b border-border bg-surface px-4 py-1 sm:grid-cols-[6rem_minmax(0,1fr)_7rem_5.5rem_5.5rem] sm:px-5 lg:top-[4.25rem]">
            <div className="flex gap-3 sm:contents">
              <span className="flex gap-3">
                <SortButton id="symbol" label="Symbol" sort={sort} onSort={onSort} className="text-left" />
                <SortButton id="rank" label="List" sort={sort} onSort={onSort} className="text-left" />
              </span>
              <SortButton id="name" label="Name" sort={sort} onSort={onSort} className="text-left" />
            </div>
            <SortButton id="price" label="Price" sort={sort} onSort={onSort} className="text-right" />
            <SortButton id="change" label={group === "coins" ? "24 h" : "Day"} sort={sort} onSort={onSort} className="hidden text-right sm:block" />
            <SortButton id="age" label="Age" sort={sort} onSort={onSort} className="text-right" />
          </div>
          {view.map((row) => (
            <GridLine key={row.id} row={row} now={now} pinned={watchIds.has(row.id)} onOpen={onOpen} />
          ))}
          {!view.length && <p className="px-4 py-6 text-sm text-muted sm:px-5">{loading ? "Loading…" : query ? "Nothing matches that search." : "Nothing in this group yet."}</p>}
        </div>
        {pages > 1 && (
          <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5">
            <button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))} className="min-h-11 rounded-lg border border-border px-3 disabled:opacity-40">
              Previous
            </button>
            <span className="text-muted tabular-nums">
              {n(page * PAGE + 1)}–{n(Math.min(shown.length, page * PAGE + PAGE))} of {n(shown.length)}
            </span>
            <button type="button" disabled={page >= pages - 1} onClick={() => setPage((p) => Math.min(pages - 1, p + 1))} className="min-h-11 rounded-lg border border-border px-3 disabled:opacity-40">
              Next
            </button>
          </div>
        )}
      </Panel>
      {after}
      </View>
      </LiveTopBlocks>

      <p className="px-1 text-xs text-muted">This page shows prices only. It gives no advice and places no trades.</p>
    </div>
  );
}
