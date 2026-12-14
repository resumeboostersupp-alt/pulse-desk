import { useEffect, useMemo, useRef, useState } from "react";
import { EXTRA_PAGE, lateRetryMs, mergePages, orderForPaging, pageWords, pagesOf, type PageItem } from "@/lib/extra-pages";

type SectionLike = { rows: unknown[]; pricesAt: string | null; cotAt: string | null; missing: string[]; late?: string[] };

/**
 * The Futures and Currencies panels' reads, a page of markets at a time (src/lib/extra-pages.ts). The first page is read
 * with the tab; `more()` adds the next page. Every page read is asked again every `everyMs`; a failed re-read keeps
 * what is on screen. `data` is undefined until the first page answers, null when it failed.
 */
export function usePagedExtra<T extends SectionLike>(items: PageItem[], key: string, kind: "futures" | "fx", everyMs: number, ask: (items: PageItem[]) => Promise<T | null>) {
  const pages = useMemo(() => pagesOf(orderForPaging(items, kind), EXTRA_PAGE), [items, kind]);
  // Both are kept with the price list they belong to, so a new list starts over at one page with nothing read.
  const [want, setWant] = useState<{ key: string; n: number }>({ key: "", n: 1 });
  const [store, setStore] = useState<{ key: string; parts: Array<T | null | undefined> }>({ key: "", parts: [] });
  const wanted = want.key === key ? want.n : 1;
  const got = store.key === key ? store.parts : [];
  const asked = useRef(new Set<string>());
  const askRef = useRef(ask);
  askRef.current = ask;
  const keyRef = useRef(key);
  keyRef.current = key;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!key) return;
    // An answer is kept while the panel is on screen and the price list is the one it was asked for, even when "show
    // more" has re-run this effect since (the first page is asked once).
    const alive = () => mounted.current && keyRef.current === key;
    const put = (i: number, v: T | null | undefined) =>
      setStore((old) => {
        const next = [...(old.key === key ? old.parts : [])];
        // A part named late keeps what the page already had for it (a re-read on a cold server never blanks the rates).
        const had = next[i] as unknown as Record<string, unknown> | null | undefined;
        const keep = v && had && v.late?.length ? Object.fromEntries(v.late.filter((k) => (v as unknown as Record<string, unknown>)[k] == null && had[k] != null).map((k) => [k, had[k]])) : null;
        next[i] = (v && keep && Object.keys(keep).length ? ({ ...v, ...keep } as unknown as T) : v) ?? next[i] ?? null;
        return { key, parts: next };
      });
    // tabs7: an answer that names a part still being read (Currencies: the central-bank rates on a cold server) is
    // asked again in 20 s, up to three times, instead of at the next five-minute re-read.
    const soon: Array<ReturnType<typeof setTimeout>> = [];
    const readPage = (i: number, tries = 0): Promise<unknown> =>
      askRef.current(pages[i])
        .then((v) => {
          if (!alive()) return;
          put(i, v);
          const wait = lateRetryMs(v, tries);
          if (wait != null) soon.push(setTimeout(() => void readPage(i, tries + 1), wait));
        })
        .catch(() => alive() && put(i, null));
    const n = Math.min(wanted, pages.length);
    for (let i = 0; i < n; i++) {
      const id = `${key}|${i}`;
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      void readPage(i);
    }
    const t = setInterval(() => {
      for (let i = 0; i < n; i++) void readPage(i);
    }, everyMs);
    return () => {
      clearInterval(t);
      for (const h of soon) clearTimeout(h);
    };
  }, [key, wanted, pages, everyMs]);
  const n = Math.min(wanted, pages.length);
  const first = got[0];
  const data = first === undefined ? undefined : mergePages(got.slice(0, n));
  const shown = pages.slice(0, n).reduce((a, p, i) => a + (got[i] !== undefined ? p.length : 0), 0);
  const loading = got.slice(0, n).some((g) => g === undefined) || got.length < n;
  return { data: first === null && n === 1 ? null : data, shown, total: items.length, loading, more: () => setWant({ key, n: Math.min(wanted + 1, pages.length) }), all: () => setWant({ key, n: pages.length }) };
}

/** The line under a paged table: how many are shown, and buttons for the next page and for all of them. */
export function MorePages({ shown, total, noun, loading, more, all }: { shown: number; total: number; noun: string; loading: boolean; more: () => void; all: () => void }) {
  if (!total) return null;
  const w = pageWords(shown, total, noun);
  return (
    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
      <span>{w.line}</span>
      {loading && <span>Reading the next {noun}…</span>}
      {!loading && w.next > 0 && (
        <>
          <button type="button" onClick={more} className="rounded-md border border-border px-2 py-0.5 text-xs hover:bg-surface-2">
            Show {w.next} more
          </button>
          <button type="button" onClick={all} className="rounded-md border border-border px-2 py-0.5 text-xs hover:bg-surface-2">
            Show all {total}
          </button>
        </>
      )}
    </p>
  );
}
