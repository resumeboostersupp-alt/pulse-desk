// The drivers view as it travels from the server to the page (speed round 2026-12-07). Every row used to carry its own
// copy of the market-wide catalysts (Fed, CPI, jobs, auctions, holidays), which made the Explosive list's view about
// four fifths repeated text. On the wire each distinct catalyst is sent once in `pool`, and a row names its catalysts
// by position. unpackDriversView rebuilds exactly the rows the server assembled. Pure; safe in the browser.
import type { Catalyst } from "./catalysts.ts";
import type { DriverInput } from "./drivers-live.ts";
import type { DriversView } from "./drivers.server.ts";

export type PackedRow = Omit<DriverInput, "catalysts"> & { cat: number[] };
export type PackedDriversView = Omit<DriversView, "rows"> & { packed: 1; pool: Catalyst[]; rows: PackedRow[] };

const keyOf = (c: Catalyst) => JSON.stringify([c.kind, c.scope, c.title, c.date, c.time, c.confidence, c.source, c.url, c.detail ?? null]);

export function packDriversView(view: DriversView): PackedDriversView {
  const pool: Catalyst[] = [];
  const at = new Map<string, number>();
  const rows = view.rows.map((r) => {
    // The SEC history result travels once on the view, not on every row.
    const { catalysts, secHistory: _sec, ...rest } = r;
    const cat = (catalysts ?? []).map((c) => {
      const k = keyOf(c);
      let i = at.get(k);
      if (i == null) {
        i = pool.length;
        pool.push(c);
        at.set(k, i);
      }
      return i;
    });
    return { ...rest, cat };
  });
  return { ...view, packed: 1, pool, rows };
}

export function unpackDriversView(p: PackedDriversView | DriversView): DriversView {
  if (!("packed" in p)) return p;
  const { pool, packed: _packed, rows, ...rest } = p;
  const sec = rest.secHistory ?? null;
  return { ...rest, rows: rows.map(({ cat, ...r }) => ({ ...r, ...(sec && r.kind === "equity" ? { secHistory: sec } : {}), catalysts: cat.map((i) => pool[i]).filter(Boolean) }) as DriverInput) };
}
