// buytest2: stored histories as worlds for the bench. Every file read is outside the repository and stays there; no request.
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { blank, stamps } from "../src/lib/buytest/worlds.ts";
import { readMarket } from "./rise3-after.mjs";
import { siteStocks } from "./rise1-list.mjs";

export const HOUR = 3_600_000, NIGHT = 7 * HOUR;
/** The oldest open test began on 2026-12-02: nothing after this day is used. */
export const LAST = "2026-12-01";
const dayOf = (s) => new Date(s * 1000).toISOString().slice(0, 10);

/** One kept daily chart, as sig24 read it: a day needs a close and a volume. */
export function chart(path) {
  const r = JSON.parse(readFileSync(path, "utf8")).chart?.result?.[0], q = r?.indicators?.quote?.[0], out = new Map();
  (r?.timestamp ?? []).forEach((s, i) => { const c = q.close?.[i], v = q.volume?.[i], d = dayOf(s); if (c > 0 && v >= 0 && v != null && d <= LAST) out.set(d, [q.open?.[i], q.high?.[i], q.low?.[i], c, v]); });
  return out;
}
/** The kept charts on SPY's days from `from`. Prices then are not in these files: they are split-adjusted, so a price line reads today's basis. */
export function chartWorld(cache, from, only = null) {
  const spy = chart(`${cache}/exploder/yahoo-SPY.json`), days = [...spy.keys()].filter((d) => d >= from).sort(), at = new Map(days.map((d, i) => [d, i])), T = days.length, sector = siteStocks(), names = new Map();
  const lay = (s, rows, sec, kind) => {
    const n = blank(T, kind, sec);
    for (const [d, [o, h, l, c, v]] of rows) { const t = at.get(d); if (t === undefined) continue; n.c[t] = n.traded[t] = c; n.o[t] = o > 0 ? o : Number.NaN; n.h[t] = h > 0 ? h : Number.NaN; n.l[t] = l > 0 ? l : Number.NaN; n.vol[t] = v; }
    names.set(s, n);
  };
  lay("SPY", spy, null, "fund");
  for (const f of readdirSync(cache).filter((x) => x.startsWith("cheap-stocks-yahoo-")).sort()) {
    const s = f.slice("cheap-stocks-yahoo-".length, -5);
    if (only && !only.has(s)) continue;
    let rows; try { rows = chart(`${cache}/${f}`); } catch { continue; }
    if (rows.size) lay(s, rows, sector.get(s.replace(/-/g, ".")) ?? null, "stock");
  }
  // a day three times the one before either way: the studies leave its window out, so it is a doubt here
  for (const n of names.values()) { let p = -1; const d = []; for (let t = 0; t < T; t++) { if (!(n.c[t] > 0)) continue; if (p >= 0) { const r = n.c[t] / n.c[p]; if (r > 3 || r < 1 / 3) d.push([t, "three times in a day"]); } p = t; } n.doubts = d; }
  return { ...stamps(days), asOf: T - 1, spy: "SPY", cash: null, names };
}
/** rise2's board of today's companies with rise3's opens, 2011 to 2026. Its usual dollars are its own. */
export function boardWorld(dir) {
  const m = readMarket(dir), T = m.days.length, none = new Float64Array(T).fill(Number.NaN), at = new Map(m.days.map((d, i) => [d, i])), names = new Map();
  const base = { basis: "price", h: none, l: none, divs: null, ended: false, takeover: null };
  // a stored doubt on a day the board does not hold moves to the next day it does
  const place = (d) => at.get(d) ?? m.days.findIndex((x) => x >= d);
  names.set("SPY", { ...base, kind: "fund", sector: null, o: m.spyO, c: m.spy, traded: m.spy, vol: Float64Array.from(m.spy, () => 1e8), doubts: [] });
  m.syms.forEach((s, i) => names.set(s, { ...base, kind: "stock", sector: m.sector[i] === "not stated" ? null : m.sector[i], o: m.O[i], c: m.C[i], traded: m.P[i], vol: none, dollars: m.D[i], doubts: m.doubts[i].map((x) => [place(x.day), x.kind]).filter((x) => x[0] >= 0) }));
  return { m, world: { ...stamps(m.days), asOf: T - 1, spy: "SPY", cash: null, names } };
}
/** The checked reader's own rows (scripts/rise1-fetch.mjs bars) for a stretch of days: every field, for both programs alike. */
export function barsWorld(dir, from, to, known) {
  const names = new Map(), rows = [];
  let days = null;
  for (const f of readdirSync(dir).filter((x) => /^bars-\d+\.json\.gz$/.test(x)).sort()) for (const x of JSON.parse(gunzipSync(readFileSync(`${dir}/${f}`)).toString("utf8")).symbols) {
    if (x.s !== "SPY" && !known.has(x.s)) continue;
    const d = x.d.map((n) => new Date(n * 86_400_000).toISOString().slice(0, 10)), keep = d.flatMap((z, i) => (z >= from && z <= to ? [i] : []));
    if (!keep.length) continue;
    const pick = (a) => keep.map((i) => a[i] ?? Number.NaN);
    const r = { s: x.s, d: keep.map((i) => d[i]), o: pick(x.o), h: pick(x.h), l: pick(x.l), c: pick(x.c), t: pick(x.t), v: pick(x.v), doubts: x.doubts.filter((z) => z.day >= from && z.day <= to) };
    if (x.s === "SPY") days = r.d;
    rows.push(r);
  }
  const at = new Map(days.map((d, i) => [d, i])), T = days.length;
  for (const r of rows) {
    const n = blank(T, r.s === "SPY" ? "fund" : "stock", r.s === "SPY" ? null : known.get(r.s));
    if (n.sector === "not stated") n.sector = null;
    r.d.forEach((d, i) => { const t = at.get(d); if (t === undefined) return; n.o[t] = r.o[i]; n.h[t] = r.h[i]; n.l[t] = r.l[i]; n.c[t] = r.c[i]; n.traded[t] = r.t[i]; n.vol[t] = r.v[i]; });
    n.doubts = r.doubts.flatMap((z) => (at.has(z.day) ? [[at.get(z.day), z.kind]] : []));
    names.set(r.s, n);
  }
  return { ...stamps(days), asOf: T - 1, spy: "SPY", cash: null, names };
}
