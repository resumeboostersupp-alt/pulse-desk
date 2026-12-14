import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CornerDownLeft, FileText, FlaskConical, History, LayoutGrid, LineChart, Pin, Rows3, Search, Server, Ticket, X } from "lucide-react";
import { searchUniverse, type Found } from "@/lib/screener.functions";
import { loadRegister } from "@/lib/model.functions";
import { loadQuestions } from "@/lib/bets.functions";
import { navItem, type Tab } from "@/lib/nav";
import { betEntry, changeAnchor, flatten, marketSectionEntries, marketWords, norm, rankPalette, sectionEntries, sourceAnchor, subTabEntries, splitSymbolQuery, testAnchor, type PaletteEntry, type PaletteGroup } from "@/lib/palette";

/**
 * The command palette (UI/UX round 4, 2026-12-08; owner: "Info is still hard to find"). Cmd/Ctrl-K, "/" or the
 * header's search box open it: one search for pages, sections inside pages, markets (and a part of one market's page:
 * "AAPL dark pool"), registered tests, sources and changelog entries. Keyboard first: type, arrows, Enter. On a phone
 * it fills the screen. The old page finder's behaviour is kept: pinned and recent first, pins toggled here.
 *
 * Markets come from the board already loaded and the site's own symbol search (one request after a pause in typing,
 * as the old header search did). Tests, sources and the changelog are read only once something is typed: the test
 * register through the site's own register read (the Model tab's), the other two from the site's own lists.
 */

export type BoardQuote = { id: string; symbol: string; name: string; kind: "equity" | "crypto" | "futures" | "fx"; group?: string };

type Extras = { tests: PaletteEntry[]; sources: PaletteEntry[]; changes: PaletteEntry[] };
let extrasRead: Promise<Extras> | null = null;

const KIND_WORD: Record<BoardQuote["kind"], string> = { equity: "Stock or fund", crypto: "Coin", futures: "Future", fx: "Currency" };

const ICON: Record<string, typeof Search> = { bet: Ticket, page: LayoutGrid, section: Rows3, market: LineChart, "market-section": LineChart, test: FlaskConical, source: Server, change: FileText, pinned: Pin, recent: History };

export function marketEntry(q: BoardQuote, boost = 0, sector?: string): PaletteEntry {
  return {
    kind: "market",
    key: `market:${q.id}`,
    title: `${q.symbol} · ${q.name}`,
    sub: `${sector || (q.group === "World stock indexes" || q.group === "Treasury yields" ? q.group : KIND_WORD[q.kind])} · open its page: chart, signals, events, flows, news`,
    words: marketWords(q),
    tab: "markets",
    market: { id: q.id, symbol: q.symbol, name: q.name, kind: q.kind },
    boost,
  };
}

export function CommandPalette({
  open,
  onClose,
  initialQuery = "",
  notice,
  pages,
  sections,
  board,
  current,
  pinned,
  recent,
  recentEntries = [],
  onPick,
  onTogglePin,
}: {
  open: boolean;
  onClose: () => void;
  /** Words to start with (an unknown address's page name). */
  initialQuery?: string;
  /** A line above the list ("No page called X"), with pages it may have meant. */
  notice?: { text: string; suggestions: PaletteEntry[] } | null;
  pages: readonly PaletteEntry[];
  sections: Readonly<Record<string, readonly string[]>>;
  board: readonly BoardQuote[];
  current: string;
  /** Pinned page keys (page:<id>). */
  pinned: readonly string[];
  /** Recent keys, newest first (page:<id> and market:<id>). */
  recent: readonly string[];
  /** Entries for recent markets, so they can lead the list. */
  recentEntries?: readonly PaletteEntry[];
  onPick: (entry: PaletteEntry) => void;
  onTogglePin: (tab: Tab) => void;
}) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const [found, setFound] = useState<Found[] | null>(null);
  const [extras, setExtras] = useState<Extras | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const search = useServerFn(searchUniverse);
  const fetchRegister = useServerFn(loadRegister);
  // ux1: stored bets matching the words, from the site's own bet search (the store, never the exchanges), after a pause.
  const fetchQuestions = useServerFn(loadQuestions);
  const [bets, setBets] = useState<PaletteEntry[]>([]);

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
    setAt(0);
    const before = document.activeElement as HTMLElement | null;
    // Typing goes straight into the palette: focus at once, on the next frame and shortly after.
    const grab = () => {
      if (input.current && document.activeElement !== input.current) input.current.focus({ preventScroll: true });
      input.current?.select();
    };
    grab();
    const frame = requestAnimationFrame(grab);
    const late = window.setTimeout(grab, 60);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(late);
      before?.focus?.({ preventScroll: true });
    };
  }, [open, initialQuery]);

  // Tests, sources and the changelog: read once, the first time something is typed.
  const typed = norm(query).length >= 2;
  useEffect(() => {
    if (!open || !typed || extras) return;
    extrasRead ??= readExtras(() => fetchRegister());
    let live = true;
    void extrasRead.then((x) => live && setExtras(x)).catch(() => {
      extrasRead = null;
    });
    return () => {
      live = false;
    };
  }, [open, typed, extras, fetchRegister]);

  // The site's symbol search, after a pause in typing (one word or the symbol-like word of two).
  const boardSyms = useMemo(() => new Set(board.map((q) => q.symbol.toUpperCase())), [board]);
  const isSymbolish = (w: string) => boardSyms.has(w) || /^[A-Z]{1,5}([.-][A-Z])?$/.test(w);
  const split = splitSymbolQuery(query, isSymbolish);
  const marketWord = split?.symbol ?? (query.trim().split(/\s+/).length <= 3 ? query.trim() : "");
  useEffect(() => {
    if (!open) return;
    const text = marketWord.trim();
    if (!text) {
      setFound(null);
      return;
    }
    let stale = false;
    const timer = window.setTimeout(() => {
      void search({ data: { q: text } })
        .then((rows) => !stale && setFound(rows))
        .catch(() => !stale && setFound([]));
    }, 220);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [open, marketWord, search]);

  const betWords = norm(query).length >= 3 && !split?.symbol ? query.trim().slice(0, 80) : "";
  useEffect(() => {
    if (!open || !betWords) {
      setBets([]);
      return;
    }
    let stale = false;
    const timer = window.setTimeout(() => {
      void fetchQuestions({ data: { q: betWords, sort: "volume" } })
        .then((r) => !stale && setBets(r.unavailable ? [] : r.rows.slice(0, 5).map((row, i) => betEntry(row, i))))
        .catch(() => !stale && setBets([]));
    }, 320);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [open, betWords, fetchQuestions]);

  const groups: PaletteGroup[] = useMemo(() => {
    // nav2: a page's sub-tabs lead its sections (they are the shorter way in).
    const secs = [...subTabEntries(), ...sectionEntries(sections)];
    const q = query.trim();
    const markets: PaletteEntry[] = [];
    if (q) {
      const text = marketWord.toLowerCase();
      const seen = new Set<string>();
      const add = (e: PaletteEntry) => {
        if (seen.has(e.key)) return;
        seen.add(e.key);
        markets.push(e);
      };
      // Board markets by symbol or name; the symbol search's rows after (it ranks its own).
      for (const b of board) {
        const sym = b.symbol.toLowerCase();
        if (text && (sym === text || b.id.toLowerCase() === text)) add(marketEntry(b, 130));
        else if (text && (sym.startsWith(text) || b.name.toLowerCase().includes(text))) add(marketEntry(b, sym.startsWith(text) && !text.includes(" ") ? 90 : 40));
      }
      (found ?? []).forEach((f, i) => {
        const b = board.find((x) => x.id === f.s);
        const quote: BoardQuote = b ?? { id: f.s, symbol: f.s, name: f.n, kind: f.k ?? "equity" };
        // The site's search ranks its own rows; only a symbol match lifts one above the pages and sections.
        const sym = f.s.toLowerCase();
        add(marketEntry(quote, sym === text ? 130 : !text.includes(" ") && sym.startsWith(text) ? Math.max(60, 85 - i * 3) : 20 - Math.min(i, 10), f.sec || undefined));
      });
    }
    const extra: PaletteEntry[] = [...markets];
    // "AAPL dark pool": the matching parts of that market's page, led by the exact symbol.
    if (split) {
      const exact = markets.find((m) => m.market?.symbol.toUpperCase() === split.symbol) ?? null;
      const target = exact?.market ?? null;
      if (target) {
        const fund = (found ?? []).find((f) => f.s === target.id)?.sec === "ETF";
        marketSectionEntries(target, split.rest, fund).forEach((e, i) => extra.push({ ...e, boost: 140 - i }));
      }
    }
    const all = [...pages, ...secs, ...extra, ...bets, ...recentEntries.filter((e) => !extra.some((x) => x.key === e.key)), ...(extras ? [...extras.tests, ...extras.sources, ...extras.changes] : [])];
    return rankPalette(all, q, { pinned, recent });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, pages, sections, board, found, extras, pinned, recent, recentEntries, split?.symbol, split?.rest, marketWord, bets]);
  const flat = flatten(groups);
  useEffect(() => setAt(0), [query]);
  useEffect(() => {
    document.getElementById(`${listId}-${at}`)?.scrollIntoView({ block: "nearest" });
  }, [at, listId]);
  if (!open) return null;

  const pick = (e: PaletteEntry | undefined) => {
    if (!e) return;
    onPick(e);
    onClose();
  };
  let index = -1;
  const waiting = query.trim() && found == null && marketWord;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center sm:px-3 sm:pt-[10vh]" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <button type="button" aria-label="Close the search" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-bg/75 backdrop-blur-sm" />
      <div role="dialog" aria-modal="true" aria-label="Search the site" className="relative flex h-full w-full flex-col overflow-hidden border-border bg-surface shadow-2xl sm:h-auto sm:max-h-[78vh] sm:max-w-2xl sm:rounded-xl sm:border">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search size={16} aria-hidden="true" className="shrink-0 text-muted" />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setAt((i) => Math.min(flat.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setAt((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                pick(flat[at]);
              } else if (e.key === "Tab" && !e.shiftKey && flat[at]?.kind === "page") {
                // Tab on a page fills its name, so a section inside it can be typed next.
                e.preventDefault();
                setQuery(`${flat[at].title} `);
              }
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={flat.length ? `${listId}-${at}` : undefined}
            aria-label="Search pages, sections, markets, bets, tests, sources and changes"
            placeholder="Search: AAPL dark pool, buying windows, cattle, earnings, a test…"
            autoComplete="off"
            spellCheck={false}
            className="min-h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted"
          />
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted hover:text-fg">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {notice && (
          <div role="status" className="border-b border-border bg-warn/10 px-4 py-2.5 text-sm">
            <p>{notice.text}</p>
            {notice.suggestions.length > 0 && (
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                Did you mean
                {notice.suggestions.map((s) => (
                  <button key={s.key} type="button" onClick={() => pick(s)} className="rounded-full border border-border bg-surface px-2.5 py-1 text-xs font-medium text-fg hover:border-primary">
                    {s.title}
                  </button>
                ))}
              </p>
            )}
          </div>
        )}
        <div id={listId} role="listbox" aria-label="Results" className="flex-1 overflow-y-auto p-1.5">
          {flat.length === 0 && (
            <p className="px-3 py-6 text-center text-sm text-muted">
              {waiting ? "Searching…" : <>Nothing matches “{query.trim()}”. Try a ticker, a page or a plain word such as “earnings” or “dark pool”.</>}
            </p>
          )}
          {groups.map((g) => {
            const GroupIcon = ICON[g.kind] ?? LayoutGrid;
            return (
              <div key={g.kind} role="group" aria-label={g.label} className="pb-1">
                <p className="t-label flex items-center gap-1.5 px-3 pb-1 pt-2"><GroupIcon size={12} aria-hidden="true" />{g.label}</p>
                {g.items.map((e) => {
                  index += 1;
                  const i = index;
                  const isPage = e.kind === "page";
                  const pin = isPage && pinned.includes(e.key);
                  const here = isPage && e.tab === current;
                  return (
                    <div key={`${g.kind}|${e.key}`} id={`${listId}-${i}`} role="option" aria-selected={i === at} className={`flex items-center gap-1 rounded-lg ${i === at ? "bg-primary/15" : ""}`}>
                      <button type="button" tabIndex={-1} onMouseMove={() => setAt(i)} onClick={() => pick(e)} className="flex min-h-11 min-w-0 flex-1 flex-col items-start px-3 py-1.5 text-left">
                        <span className="flex w-full items-baseline gap-2">
                          <span className={`truncate text-sm ${here ? "font-semibold text-primary" : "font-medium"}`}>{e.title}</span>
                          {here && <span className="shrink-0 text-xs text-primary">· you are here</span>}
                          {e.tag && <span className="ml-auto shrink-0 text-xs text-muted">{e.tag}</span>}
                        </span>
                        <span className="w-full truncate text-xs text-muted">{e.sub}</span>
                      </button>
                      {i === at && <CornerDownLeft size={13} aria-hidden="true" className="hidden shrink-0 text-muted sm:block" />}
                      {isPage && (
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => onTogglePin(e.tab)}
                          aria-pressed={pin}
                          aria-label={pin ? `Unpin ${e.title}` : `Pin ${e.title}`}
                          title={pin ? "Unpin" : "Pin to the top of the menu"}
                          className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg ${pin ? "text-primary" : "text-muted/70 hover:text-fg"}`}
                        >
                          <Pin size={14} aria-hidden="true" className={pin ? "fill-current" : ""} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        <p className="hidden border-t border-border px-3 py-2 text-xs text-muted sm:block">
          <kbd className="font-mono">↑</kbd> <kbd className="font-mono">↓</kbd> to move · <kbd className="font-mono">Enter</kbd> to open · <kbd className="font-mono">Esc</kbd> to close · type a ticker and a word (“NVDA congress”) to jump into its page
        </p>
      </div>
    </div>
  );
}

/** Tests, sources and changelog entries as palette entries: the register through the site's own read, the lists from the site's own files. */
async function readExtras(readRegister: () => Promise<Array<{ id: string; name: string | null; claim: string; verdict: string; date: string }> | null>): Promise<Extras> {
  const [register, src, log] = await Promise.all([
    readRegister().catch(() => null),
    import("@/lib/sources").catch(() => null),
    import("@/lib/changelog").catch(() => null),
  ]);
  const tests: PaletteEntry[] = (register ?? []).map((t) => ({
    kind: "test",
    key: `test:${t.id}`,
    title: t.name || t.claim.slice(0, 90),
    sub: `${t.id} · ${t.claim.slice(0, 120)}`,
    words: t.id,
    tab: "model",
    anchor: testAnchor(t.id),
    tag: t.verdict,
  }));
  const sources: PaletteEntry[] = (src?.SOURCES_USED ?? []).flatMap((g) =>
    g.sources.map((s) => ({ kind: "source" as const, key: `source:${s.name}`, title: s.name, sub: `${s.gives} · feeds ${s.feeds}`.slice(0, 160), words: `${g.area} ${s.feeds}`, tab: "sources" as Tab, anchor: sourceAnchor(s.name) })),
  );
  const changes: PaletteEntry[] = (log?.CHANGELOG ?? []).slice(0, 400).map((r) => ({ kind: "change" as const, key: `change:${r.date}|${r.title}`, title: r.title, sub: `${r.date} · ${r.changes.length} change${r.changes.length === 1 ? "" : "s"}`, words: r.date, tab: "changelog" as Tab, anchor: changeAnchor(r.date, r.title), tag: r.date }));
  return { tests, sources, changes };
}

/** Page entries for the "did you mean" buttons. */
export function suggestionEntries(ids: readonly Tab[]): PaletteEntry[] {
  return ids.map((id) => ({ kind: "page" as const, key: `page:${id}`, title: navItem(id)?.label ?? id, sub: navItem(id)?.hint ?? "", tab: id }));
}
