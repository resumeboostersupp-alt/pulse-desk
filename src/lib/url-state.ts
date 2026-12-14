/**
 * A page's filters kept in the address (stocks round 5, 2026-12-08), so a filtered list can be reloaded, shared and
 * bookmarked. Only values from the filter's own list are read back; anything else is the default. The default is
 * never written, so an unfiltered page keeps a short address. Pure, tested in node (url-state.test.ts).
 */
export function readParam<T extends string>(search: string, name: string, allowed: readonly T[], fallback: T): T {
  const got = new URLSearchParams(search).get(name);
  return got != null && (allowed as readonly string[]).includes(got) ? (got as T) : fallback;
}

/** The address's query with `name` set to `value`, or removed when it is the default. Other parameters are kept. */
export function withParam(search: string, name: string, value: string, fallback: string): string {
  const p = new URLSearchParams(search);
  if (value === fallback || value === "") p.delete(name);
  else p.set(name, value);
  const q = p.toString();
  return q ? `?${q}` : "";
}

/**
 * dataaudit7 A1 (live check RED 12-14: options/unusual@wide and markets:coin@wide, forward "Glossary" went back to the
 * page it left). The desk rewrites the address from the open page. After Back, that rewrite ran again and, because the
 * address carried something the rebuilt one does not (a sub-tab's own filter, or a market's name), it PUSHED a new entry,
 * which drops every Forward entry. An address change is a new history entry only when it names another page or another
 * market; the same page and market is never written over (its own controls keep their parameters).
 */
export function addressWrite(currentSearch: string, nextSearch: string): "push" | "none" {
  const read = (search: string) => {
    const p = new URLSearchParams(search);
    const s = p.get("s") ?? "";
    return { tab: p.get("tab") ?? (s ? "markets" : "today"), s, k: p.get("k") };
  };
  const a = read(currentSearch);
  const b = read(nextSearch);
  if (a.tab !== b.tab) return "push";
  if (a.tab !== "markets") return "none";
  // A market's kind is compared only when both addresses name one (?s=AAPL alone is the same page as &k=equity).
  return a.s === b.s && (a.k == null || b.k == null || a.k === b.k) ? "none" : "push";
}
