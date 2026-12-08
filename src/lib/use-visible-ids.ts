// Which rows of a long price list are on screen (useVisibleIds), and what the board streams (boardWatchList: every
// row since 2026-12-07, not only the visible ones).
//   const { visible, track } = useVisibleIds();
//   <li ref={track(q.id)}>…</li>
// One IntersectionObserver serves every tracked row; the visible set repaints at most every 250 ms. Without
// IntersectionObserver (old browsers, tests) every tracked row counts as visible.
import { useCallback, useEffect, useRef, useState } from "react";

/** Rows within this distance of the viewport (or of their scrolling box) count as on screen. */
export const VISIBLE_MARGIN = "200px";

export function useVisibleIds(): { visible: ReadonlySet<string>; track: (id: string) => (el: Element | null) => void } {
  const [visible, setVisible] = useState<ReadonlySet<string>>(() => new Set());
  const io = useRef<IntersectionObserver | null>(null);
  const idOf = useRef(new Map<Element, string>());
  const elOf = useRef(new Map<string, Element>());
  const on = useRef(new Set<string>());
  const refs = useRef(new Map<string, (el: Element | null) => void>());
  const timer = useRef(0);

  const flush = useCallback(() => {
    if (timer.current) return;
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      const next = new Set(on.current);
      setVisible((cur) => (sameSet(cur, next) ? cur : next));
    }, 250);
  }, []);

  useEffect(
    () => () => {
      io.current?.disconnect();
      io.current = null;
      window.clearTimeout(timer.current);
    },
    [],
  );

  const observer = useCallback((): IntersectionObserver | null => {
    if (io.current || typeof IntersectionObserver === "undefined") return io.current;
    io.current = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = idOf.current.get(e.target);
          if (!id) continue;
          if (e.isIntersecting) on.current.add(id);
          else on.current.delete(id);
        }
        flush();
      },
      { rootMargin: VISIBLE_MARGIN },
    );
    return io.current;
  }, [flush]);

  const track = useCallback(
    (id: string) => {
      let ref = refs.current.get(id);
      if (ref) return ref;
      ref = (el: Element | null) => {
        const old = elOf.current.get(id);
        if (old && old !== el) {
          io.current?.unobserve(old);
          idOf.current.delete(old);
          elOf.current.delete(id);
          on.current.delete(id);
          flush();
        }
        if (!el || old === el) return;
        elOf.current.set(id, el);
        idOf.current.set(el, id);
        const obs = observer();
        if (obs) obs.observe(el);
        else {
          on.current.add(id);
          flush();
        }
      };
      refs.current.set(id, ref);
      return ref;
    },
    [flush, observer],
  );

  return { visible, track };
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/**
 * What the board asks the shared stream for: every row on the board, on screen or not (owner 2026-12-07: a row that
 * scrolled into view used to show "Last print" until its subscription caught up). The whole board is about 630 stream
 * symbols and 62 coins, inside the stream's 1,200-symbol ceiling and one Coinbase connection; anything past the ceiling
 * is priced by the 15-second poll.
 * Coins by Coinbase product id; everything else by its Yahoo feed symbol. Sorted, so scrolling never changes the list.
 */
export function boardWatchList(
  rows: ReadonlyArray<{ id: string; kind: string; feed?: string | null; venue?: string | null }>,
): { coins: string[]; feeds: Array<[feed: string, id: string]> } {
  const coins: string[] = [];
  const feeds: Array<[string, string]> = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    // Kraken coins (2026-12-07) have no socket here: the 15-second poll prices them.
    if (row.kind === "crypto" && row.venue === "kraken") continue;
    if (row.kind === "crypto") coins.push(row.id);
    else if (row.feed) feeds.push([row.feed, row.id]);
  }
  return { coins: coins.sort(), feeds: feeds.sort((a, b) => a[1].localeCompare(b[1])) };
}

/** The order the other kinds follow the active tab's kind in, for stream room. */
const KIND_ORDER = ["equity", "futures", "fx", "crypto"] as const;

/**
 * The order the board's stream symbols claim the stream's room when there are more than it carries (stream-client.ts
 * setPriority): `keep` first (the open chart's market), then the active tab's kind (rows on screen first, then the
 * rest in board order), then the other kinds in board order (stocks, futures, currencies). Yahoo feed symbols only:
 * coins ride their own socket, which has room for all of them. A row's place depends only on the active kind, whether
 * it is on screen and its place on the board, so the same inputs always give the same order.
 */
export function boardStreamPriority(
  rows: ReadonlyArray<{ id: string; kind: string; feed?: string | null }>,
  activeKind: string,
  visible: ReadonlySet<string>,
  keep: ReadonlySet<string> = new Set(),
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (row: { feed?: string | null }) => {
    if (!row.feed || seen.has(row.feed)) return;
    seen.add(row.feed);
    out.push(row.feed);
  };
  const streamRows = rows.filter((row) => row.kind !== "crypto" && row.feed);
  for (const row of streamRows) if (keep.has(row.id)) push(row);
  const active = streamRows.filter((row) => row.kind === activeKind);
  for (const row of active) if (visible.has(row.id)) push(row);
  for (const row of active) push(row);
  for (const kind of KIND_ORDER) if (kind !== activeKind) for (const row of streamRows) if (row.kind === kind) push(row);
  // Any other kind, last.
  for (const row of streamRows) push(row);
  return out;
}

/** The board kind a desk tab shows; tabs that show no one kind give stocks the first room. */
export const kindOfTab = (tab: string): "equity" | "futures" | "fx" | "crypto" => (tab === "futures" || tab === "fx" || tab === "crypto" ? tab : "equity");

/** Calls `apply` with the newest value at most once every `ms` (leading and trailing), so a fast scroll does not re-plan
 * the stream on every frame. Returns a push function and a cancel function. Timers are injected for tests. */
export function throttleLatest<T>(
  apply: (value: T) => void,
  ms: number,
  timers: { now: () => number; set: (fn: () => void, ms: number) => unknown; clear: (h: unknown) => void },
): { push: (value: T) => void; cancel: () => void } {
  let last = -Infinity;
  let pending: { value: T } | null = null;
  let timer: unknown = null;
  const fire = () => {
    timer = null;
    if (!pending) return;
    const { value } = pending;
    pending = null;
    last = timers.now();
    apply(value);
  };
  return {
    push(value: T) {
      pending = { value };
      if (timer != null) return;
      const wait = last + ms - timers.now();
      if (wait <= 0) fire();
      else timer = timers.set(fire, wait);
    },
    cancel() {
      if (timer != null) timers.clear(timer);
      timer = null;
      pending = null;
    },
  };
}
