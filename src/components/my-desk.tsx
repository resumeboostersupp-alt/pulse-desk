import { useEffect, useMemo, useState, type ReactNode } from "react";
import { QuoteAge } from "@/components/ui/live-quote";
import { SessionAsOf } from "@/components/ui/session-as-of";
import { Pencil, Plus, Rows3, Rows4, Trash2, X } from "lucide-react";
import { DeskCard, DeskGrid, useDeskLayout } from "@/components/ui/desk-grid";
import { CsvButton } from "@/components/ui/csv-button";
import { Delta } from "@/components/ui/delta";
import { fmtPrice, fundLabel } from "@/components/ui/format";
import type { Span } from "@/lib/desk-layout";
import { WATCHLISTS_KEY, addSymbols, boardIdFor, createList, deleteList, parseSymbols, readWatchlists, removeSymbol, renameList, type Watchlist } from "@/lib/watchlists";
import { navItem, type Tab } from "@/lib/nav";
import { useServerFn } from "@tanstack/react-start";
import { closeDayLabel, deskPrice, storedCloseSymbols, type StoredClose } from "@/lib/stored-closes";
import { loadStoredCloses } from "@/lib/stored-closes.functions";
import { marketHref } from "@/lib/market-address";

/** One card the desk can draw on its own tab and on My desk (UI round 5, 2026-12-08). */
export type DeskCardDef = {
  tab: Tab;
  id: string;
  title: string;
  span?: Span;
  /** Very tall cards scroll inside themselves past about a screen ("Show the whole card" lets them run). */
  cap?: boolean;
  pinnable?: boolean;
  at?: number | string | null;
  every?: string;
  live?: boolean;
  delayMin?: number | null;
  node: ReactNode;
};

export function renderDeskCard(def: DeskCardDef | undefined, extra?: { origin?: string; onOrigin?: () => void; asTab?: string; asId?: string }) {
  if (!def) return null;
  return (
    <DeskCard
      key={`${extra?.asTab ?? def.tab}:${extra?.asId ?? def.id}`}
      tab={extra?.asTab ?? def.tab}
      id={extra?.asId ?? def.id}
      title={def.title}
      span={def.span}
      cap={def.cap}
      pinnable={def.pinnable}
      at={def.at}
      every={def.every}
      live={def.live}
      delayMin={def.delayMin}
      origin={extra?.origin}
      onOrigin={extra?.onOrigin}
    >
      {def.node}
    </DeskCard>
  );
}

/** Compact or comfortable rows and gaps, kept in this browser (the header's density button). */
export function DensityToggle() {
  const { density, setDensity } = useDeskLayout();
  const next = density === "compact" ? "comfortable" : "compact";
  return (
    <button
      type="button"
      onClick={() => setDensity(next)}
      aria-label={`Density: ${density}. Press for ${next}.`}
      title={`Density: ${density} (press for ${next})`}
      className="hidden h-9 w-9 shrink-0 place-items-center rounded-md border border-border bg-surface text-muted hover:border-border-strong hover:text-fg sm:grid"
    >
      {density === "compact" ? <Rows4 size={15} aria-hidden="true" /> : <Rows3 size={15} aria-hidden="true" />}
    </button>
  );
}

type BoardRow = { id: string; symbol: string; name: string; kind: "equity" | "crypto" | "fx" | "futures"; price: number; change: number; asOf?: number };

const store = {
  get: (k: string) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string) => {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* private mode */
    }
  },
};

/**
 * My desk: named watchlists (kept in this browser) and the cards pinned from any tab, on one page. A pinned card is the
 * same card as on its own tab, with the same sources and times; "from Explosive" goes back to its tab.
 */
export function MyDesk({ cards, board, starred, onOpen, onGo }: { cards: Readonly<Record<string, DeskCardDef>>; board: readonly BoardRow[]; starred: ReadonlyArray<{ id: string; symbol: string; name: string }>; onOpen: (row: BoardRow) => void; onGo: (tab: Tab) => void }) {
  const { pins } = useDeskLayout();
  const pinned = pins.map((p) => ({ p, def: cards[`${p.tab}:${p.card}`] }));
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold leading-tight tracking-tight">My desk</h1>
        <p className="prose-width mt-1 text-sm text-muted">Your watchlists and the cards you pinned from any page, together. Kept in this browser only; nothing is sent anywhere.</p>
      </header>
      <Watchlists board={board} starred={starred} onOpen={onOpen} />
      <section aria-labelledby="pinned-cards">
        <h2 id="pinned-cards" className="t-label mb-2">Pinned cards · {pinned.length}</h2>
        {pinned.length === 0 ? (
          <div className="rounded-[var(--radius-card)] border border-dashed border-border bg-surface px-4 py-6 text-sm text-muted">
            Nothing pinned yet. Every card on Today, the price pages, Explosive, Under $10 and Options has a pin button at its top right: press it and the card appears here, live, with its source and time.
          </div>
        ) : (
          <DeskGrid tab="desk" label="Pinned cards">
            {pinned.map(({ p, def }) =>
              def ? (
                renderDeskCard(def, { asTab: "desk", asId: `${p.tab}:${p.card}`, origin: navItem(p.tab)?.label ?? p.tab, onOrigin: () => onGo(p.tab as Tab) })
              ) : (
                <DeskCard key={`${p.tab}:${p.card}`} tab="desk" id={`${p.tab}:${p.card}`} title={p.card} pinnable>
                  <p className="card px-4 py-3 text-sm text-muted">This card is no longer on its page ({navItem(p.tab)?.label ?? p.tab}); unpin it with the pin button.</p>
                </DeskCard>
              ),
            )}
          </DeskGrid>
        )}
      </section>
    </div>
  );
}

function Watchlists({ board, starred, onOpen }: { board: readonly BoardRow[]; starred: ReadonlyArray<{ id: string; symbol: string; name: string }>; onOpen: (row: BoardRow) => void }) {
  const [lists, setLists] = useState<Watchlist[]>([]);
  const [current, setCurrent] = useState<string>("starred");
  const [typed, setTyped] = useState("");
  const [naming, setNaming] = useState<string | null>(null);
  useEffect(() => {
    const got = readWatchlists(store.get(WATCHLISTS_KEY));
    setLists(got);
    if (got[0]) setCurrent(got[0].id);
  }, []);
  const save = (next: Watchlist[]) => {
    setLists(next);
    store.set(WATCHLISTS_KEY, JSON.stringify(next));
  };
  const list = lists.find((l) => l.id === current);
  const symbols = list ? list.symbols : starred.map((s) => s.id);
  // tabs1 stage A: a symbol the live board does not carry shows the last close the nightly scan stored, with its date.
  const readCloses = useServerFn(loadStoredCloses);
  const [closes, setCloses] = useState<Record<string, StoredClose>>({});
  const missing = useMemo(() => storedCloseSymbols(symbols.filter((sym) => !(boardIdFor(board, sym)?.price ?? 0))), [symbols, board]);
  const missingKey = missing.filter((sym) => !(sym in closes)).join(",");
  useEffect(() => {
    if (!missingKey) return;
    let cancel = false;
    readCloses({ data: { symbols: missingKey.split(",") } })
      .then((res) => !cancel && setCloses((cur) => ({ ...cur, ...res.rows })))
      .catch(() => { /* the row keeps its dash */ });
    return () => {
      cancel = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingKey]);
  const rows = useMemo(
    () =>
      symbols.map((sym) => {
        const q = boardIdFor(board, sym);
        const star = starred.find((s) => s.id === sym);
        return { sym, q, name: q?.name ?? star?.name ?? "", shown: deskPrice(q, closes[sym.toUpperCase()]) };
      }),
    [symbols, board, starred, closes],
  );
  const add = () => {
    const parsed = parseSymbols(typed);
    if (!parsed.length) return;
    if (list) save(addSymbols(lists, list.id, parsed));
    else {
      const id = `w${Date.now().toString(36)}`;
      const made = addSymbols(createList(lists, "My list", id), id, parsed);
      save(made);
      setCurrent(id);
    }
    setTyped("");
  };
  const newList = () => {
    const id = `w${Date.now().toString(36)}`;
    save(createList(lists, "New list", id));
    setCurrent(id);
    setNaming(id);
  };
  return (
    <section className="card overflow-hidden" aria-labelledby="watchlists-h">
      <header className="card-head">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="watchlists-h" className="t-h3">Watchlists</h2>
          <p className="mt-0.5 text-xs text-muted">Live prices from the site&apos;s board; a symbol the board does not carry shows its last stored close, dated, or a dash when none is stored. Open any row for its market page.</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <CsvButton name={`watchlist-${(list?.name ?? "starred").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} header={["symbol", "name", "price", "day_change", "price_from", "close_date"]} rows={rows.map((r) => [r.sym, r.name, r.shown.price, r.shown.change == null ? null : Number(r.shown.change.toFixed(4)), r.shown.from, r.shown.day])} />
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <div role="tablist" aria-label="Your watchlists" className="no-scrollbar flex max-w-full gap-1 overflow-x-auto">
          <button type="button" role="tab" aria-selected={current === "starred"} onClick={() => setCurrent("starred")} className={`min-h-8 shrink-0 rounded-md px-2.5 text-sm ${current === "starred" ? "bg-surface-3 font-medium text-fg" : "text-muted hover:text-fg"}`}>
            Starred · {starred.length}
          </button>
          {lists.map((l) => (
            <button key={l.id} type="button" role="tab" aria-selected={current === l.id} onClick={() => setCurrent(l.id)} className={`min-h-8 shrink-0 whitespace-nowrap rounded-md px-2.5 text-sm ${current === l.id ? "bg-surface-3 font-medium text-fg" : "text-muted hover:text-fg"}`}>
              {l.name} · {l.symbols.length}
            </button>
          ))}
        </div>
        <button type="button" onClick={newList} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border px-2 text-xs text-muted hover:text-fg">
          <Plus size={13} aria-hidden="true" /> New list
        </button>
        {list && (
          <>
            <button type="button" onClick={() => setNaming(list.id)} className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs text-muted hover:text-fg">
              <Pencil size={12} aria-hidden="true" /> Rename
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm(`Delete the list "${list.name}"? Its ${list.symbols.length} symbols go with it.`)) {
                  save(deleteList(lists, list.id));
                  setCurrent("starred");
                }
              }}
              className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs text-muted hover:text-down"
            >
              <Trash2 size={12} aria-hidden="true" /> Delete
            </button>
          </>
        )}
      </div>
      {naming && list && naming === list.id && (
        <form
          className="flex items-center gap-2 border-b border-border px-4 py-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget).get("name");
            save(renameList(lists, list.id, String(v ?? "")));
            setNaming(null);
          }}
        >
          <label className="text-xs text-muted" htmlFor="wl-name">Name</label>
          <input id="wl-name" name="name" defaultValue={list.name} autoFocus maxLength={40} className="min-h-9 flex-1 rounded-md border border-border bg-bg px-2 text-sm" />
          <button type="submit" className="min-h-9 rounded-md bg-primary px-3 text-sm font-medium text-primary-ink">Save</button>
        </form>
      )}
      <form
        className="flex items-center gap-2 px-4 py-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <label htmlFor="wl-add" className="sr-only">Add symbols</label>
        <input id="wl-add" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={list ? `Add to ${list.name}: AAPL, MSFT, BTC-USD` : "Add symbols to a new list: AAPL, MSFT, BTC-USD"} className="min-h-9 flex-1 rounded-md border border-border bg-bg px-2 text-sm" />
        <button type="submit" disabled={!parseSymbols(typed).length} className="min-h-9 rounded-md border border-border px-3 text-sm hover:border-primary hover:text-primary disabled:opacity-50">Add</button>
      </form>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-sm text-muted">{list ? "This list is empty: add symbols above." : "Nothing starred yet. The star on any market page adds it here; or make a named list with New list."}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border-strong text-left text-xs text-muted">
                <th className="px-4 py-2 font-medium">Symbol</th>
                <th className="hidden px-3 py-2 font-medium sm:table-cell">Name</th>
                <th className="px-3 py-2 text-right font-medium">Price</th>
                <th className="px-3 py-2 text-right font-medium" title="Stocks, funds, futures and currencies: against the prior close. Coins: over the last 24 h.">Day change</th>
                {list && <th className="w-10 px-2 py-2"><span className="sr-only">Remove</span></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ sym, q, name, shown }) => (
                <tr key={sym} className="border-b border-border last:border-0 hover:bg-surface-2">
                  <td className="px-4 py-1.5">
                    {q ? (
                      <button type="button" onClick={() => onOpen(q)} className="min-h-9 font-mono font-medium hover:text-primary">{q.symbol}</button>
                    ) : (
                      <a href={marketHref(sym)} className="font-mono font-medium hover:text-primary">{sym}</a>
                    )}
                  </td>
                  <td className="hidden max-w-[20rem] truncate px-3 py-1.5 text-muted sm:table-cell" title={name}>{name ? fundLabel(q?.symbol ?? sym, name) : "–"}</td>
                  <td className="num px-3 py-1.5 text-right">
                    {shown.price != null ? fmtPrice(shown.price) : "–"}
                    {/* fresh1: a stored close carries its session chip (amber a session behind); a board price its age. */}
                    {shown.from === "close" && shown.day ? <span className="block text-[11px]" title={`Not live: the last close the nightly scan stored (${closeDayLabel(shown.day)})`}><SessionAsOf day={shown.day} /></span> : q && shown.price != null ? <QuoteAge id={q.id} kind={q.kind} fallback={{ price: q.price, asOf: q.asOf ?? null }} className="text-[11px]" /> : null}
                  </td>
                  <td className="px-3 py-1.5 text-right">{shown.change != null ? <Delta value={shown.change} /> : <span className="text-muted">–</span>}</td>
                  {list && (
                    <td className="px-2 py-1.5 text-right">
                      <button type="button" onClick={() => save(removeSymbol(lists, list.id, sym))} aria-label={`Remove ${sym} from ${list.name}`} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:text-down">
                        <X size={14} aria-hidden="true" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
