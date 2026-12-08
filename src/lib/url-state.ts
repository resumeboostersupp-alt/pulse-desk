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
