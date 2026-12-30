// sig24 (2026-12-30): closes in the Screener's packs (universe_bars) that were copied from Marketstack's history at
// another price than the site's own daily close. Before that day only the middle shared session was compared, so another
// listing's rows could come in with the good ones (screener-scan.ts marketstackFill; since then each day is judged).
//   /api/jobs?mode=history-fills-screener&dry=1[&after=SYM]       counts; stores nothing. `next` continues.
//   /api/jobs?mode=history-fills-screener&run=NAME[&after=SYM]    puts the site's own stored close in, the old one kept
//   /api/jobs?mode=history-fills-screener-undo&run=NAME           puts the old closes back
// Only a pack that took closes from Marketstack (`ms`) is read. Judged as history-fills.ts planWrong judges a history: the
// two stores agree on a day either side, so only the days between are wrong. No outside request, no price worked out.
// Only days up to MIXED_TO (2026-12-10) are changed: the forward records label their names from these packs, and every
// recorded session is later, so no close that grades a running test can move. Later days are counted, not touched.
import type { Sql } from "../db.ts";
import { readPacks, writePacks } from "../screener-every.server.ts";
import type { Pack } from "../screener-every.ts";
import { planWrong } from "./history-fills.ts";
import { MIXED_FROM, MIXED_TO } from "./trusted.ts";

export const CLEAN_BATCH = 200;
type Fix = { symbol: string; day: string; old: number; oldVol: number | null; close: number };
export type CleanReport = {
  dry: boolean; run: string | null; packs: number; copied: number; wrongListings: number; wrongDays: number; fixed: number;
  /** Days from the stretch where other listings' rows were mixed in that no other store holds: not judged, not changed. */
  unjudged: { listings: number; days: number };
  top: Array<[string, number, number, string, string]>; next: string | null;
};

/** One pack's wrong closes, those a stored close replaces, and the days nothing can judge. Pure. */
export function planPack(pack: Pack, own: ReadonlyMap<string, number>): { wrong: number; fixes: Array<Omit<Fix, "symbol">>; unjudged: number } {
  const p = planWrong({ d: pack.d, c: pack.c, vol: pack.v, sf: pack.d.map(() => 1) }, { closes_daily: { closes: own } });
  return {
    wrong: p.wrong.length,
    fixes: p.fixes.filter((f) => f.day <= MIXED_TO).map((f) => ({ day: f.day, old: f.was!.close, oldVol: f.was!.volume, close: f.close })),
    unjudged: pack.d.filter((d) => d >= MIXED_FROM && d <= MIXED_TO && !own.has(d)).length,
  };
}

export async function cleanUniverse(sql: Sql, opts: { run: string | null; after?: string; until: number; now?: () => number }): Promise<CleanReport> {
  const now = opts.now ?? Date.now;
  const out: CleanReport = { dry: !opts.run, run: opts.run, packs: 0, copied: 0, wrongListings: 0, wrongDays: 0, fixed: 0, unjudged: { listings: 0, days: 0 }, top: [], next: null };
  let after = opts.after ?? "";
  for (;;) {
    const list = (await sql<{ symbol: string }>`select symbol from universe_bars where symbol > ${after} order by symbol limit ${CLEAN_BATCH}`).map((r) => r.symbol);
    if (!list.length) return out;
    after = list[list.length - 1];
    out.packs += list.length;
    const packs = new Map([...(await readPacks(sql, list))].filter(([, p]) => (p.pack.ms ?? 0) > 0));
    out.copied += packs.size;
    const own = new Map<string, Map<string, number>>();
    if (packs.size) for (const r of await sql<{ symbol: string; day: string; c: number }>`select symbol, day::text as day, close * adj_factor as c from closes_daily where symbol = any(${[...packs.keys()]}::text[]) and source not like 'marketstack%'`)
      own.set(r.symbol, (own.get(r.symbol) ?? new Map<string, number>()).set(String(r.day).slice(0, 10), Number(r.c)));
    const fixes: Fix[] = [];
    const write: Array<{ symbol: string; pack: Pack; longRead: string | null; reseed: boolean }> = [];
    for (const [symbol, p] of packs) {
      const r = planPack(p.pack, own.get(symbol) ?? new Map());
      if (r.unjudged) { out.unjudged.listings++; out.unjudged.days += r.unjudged; }
      if (!r.wrong) continue;
      out.wrongListings++;
      out.wrongDays += r.wrong;
      out.fixed += r.fixes.length;
      out.top.push([symbol, r.wrong, r.fixes.length, r.fixes[0]?.day ?? "", r.fixes.at(-1)?.day ?? ""]);
      if (!r.fixes.length) continue;
      const at = new Map(r.fixes.map((f) => [f.day, f.close]));
      write.push({ symbol, longRead: p.longRead, reseed: p.reseed, pack: { ...p.pack, c: p.pack.c.map((c, i) => at.get(p.pack.d[i]) ?? c), v: p.pack.v.map((v, i) => (at.has(p.pack.d[i]) ? null : v)) } });
      for (const f of r.fixes) fixes.push({ ...f, symbol });
    }
    if (opts.run && fixes.length) {
      // The old values first: a run stopped between the two can still be taken back.
      await sql`
        insert into universe_fixes (symbol, day, old_close, old_volume, new_close, source, run)
        select r.symbol, r.day::date, r.old, r."oldVol", r.close, 'closes_daily', ${opts.run} from jsonb_to_recordset(${JSON.stringify(fixes)}::jsonb) as r(symbol text, day text, old float8, "oldVol" float8, close float8)
        on conflict (run, symbol, day) do nothing`;
      await writePacks(sql, write);
    }
    if (now() >= opts.until) return { ...out, next: after };
  }
}

/** Puts a run's old closes back, on each day the pack still holds the close the run wrote. */
export async function undoUniverse(sql: Sql, run: string): Promise<{ ok: true; run: string; back: number; moved: number }> {
  const rows = await sql<{ symbol: string; day: string; oc: number; ov: number | null; nc: number }>`select symbol, day::text as day, old_close as oc, old_volume as ov, new_close as nc from universe_fixes where run = ${run} order by symbol, day`;
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.symbol, [...(by.get(r.symbol) ?? []), r]);
  let back = 0;
  const names = [...by.keys()];
  for (let i = 0; i < names.length; i += CLEAN_BATCH) {
    const packs = await readPacks(sql, names.slice(i, i + CLEAN_BATCH));
    const write: Parameters<typeof writePacks>[1][number][] = [];
    for (const [symbol, p] of packs) {
      const old = new Map(by.get(symbol)!.map((r) => [String(r.day).slice(0, 10), r]));
      const pack: Pack = { ...p.pack, c: [...p.pack.c], v: [...p.pack.v] };
      pack.d.forEach((d, k) => {
        const r = old.get(d);
        if (!r || Math.abs(pack.c[k] / Number(r.nc) - 1) > 1e-6) return;
        pack.c[k] = Number(r.oc);
        pack.v[k] = r.ov == null ? null : Number(r.ov);
        back++;
      });
      write.push({ symbol, pack, longRead: p.longRead, reseed: p.reseed });
    }
    await writePacks(sql, write);
  }
  return { ok: true, run, back, moved: rows.length - back };
}
