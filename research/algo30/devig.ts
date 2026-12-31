// algo30: the first of two programs for 2026-12-12-devig-two-way-history, read as 2026-12-31-algo30-devig-two-way-reading fixes.
//   node --experimental-strip-types research/algo30/devig.ts <games.csv or .gz> <out.json>
// It reads the file once, joins results to lines, and writes every figure the entry asks for. The second program
// (devig.py) shares nothing with it but the entry.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { power, proportional, shin } from "../../src/lib/bet-models/devig.ts";

export const LAST_SEASON = 2025;
type Row = Record<string, string>;
export type Game = { key: string; cluster: string; season: number; plain: number; power: number; shin: number; home: boolean; margin: number };

/** Lines of a plain CSV; the file quotes nothing we read, but a quoted comma is still kept whole. */
export function rowsOf(csv: string): Row[] {
  const cut = (l: string) => { const out: string[] = []; let at = "", q = false; for (const c of l) { if (c === '"') q = !q; else if (c === "," && !q) { out.push(at); at = ""; } else at += c; } out.push(at); return out; };
  const lines = csv.split(/\r?\n/).filter((l) => l.length), head = cut(lines[0]);
  return lines.slice(1).map((l) => { const v = cut(l); return Object.fromEntries(head.map((h, i) => [h, v[i] ?? ""])); });
}
const num = (s: string | undefined) => (s == null || s.trim() === "" || s === "NA" ? null : Number.isFinite(Number(s)) ? Number(s) : null);
/** American odds as decimal odds; null when they are not a line. */
export const decimalOf = (s: string | undefined): number | null => { const a = num(s); return a == null || Math.abs(a) < 100 ? null : a > 0 ? 1 + a / 100 : 1 + 100 / -a; };

export function gamesOf(rows: readonly Row[], last = LAST_SEASON): { read: number; left: Record<string, number>; games: Game[] } {
  const left: Record<string, number> = {}, games: Game[] = [];
  const out = (why: string) => { left[why] = (left[why] ?? 0) + 1; };
  for (const r of rows) {
    if (Number(r.season) > last) { out("season not finished"); continue; }
    const h = num(r.home_score), a = num(r.away_score), res = num(r.result);
    if (h == null || a == null) { out("no final score"); continue; }
    if (res == null || Math.sign(res) !== Math.sign(h - a)) { out("result and scores disagree"); continue; }
    if (h === a) { out("tie"); continue; }
    const dh = decimalOf(r.home_moneyline), da = decimalOf(r.away_moneyline);
    if (dh == null || da == null) { out("missing or unreadable line"); continue; }
    const sum = 1 / dh + 1 / da;
    if (sum < 1 || sum > 1.25) { out("margin outside 0 to 25%"); continue; }
    const p = proportional([dh, da]), w = power([dh, da]), s = shin([dh, da]);
    if (!p || !w || !s) { out("no chance could be worked out"); continue; }
    games.push({ key: `${r.gameday}|${r.gametime}|${r.game_id}`, cluster: `${r.season}-${r.week}`, season: Number(r.season), plain: p[0], power: w[0], shin: s.p[0], home: h > a, margin: sum - 1 });
  }
  games.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  return { read: rows.length, left, games };
}

/** The mean, its standard error by clusters, and t. */
export function clustered(xs: readonly number[], by: readonly string[]): { n: number; clusters: number; mean: number | null; se: number | null; t: number | null } {
  const n = xs.length, sums = new Map<string, number>();
  if (!n) return { n, clusters: 0, mean: null, se: null, t: null };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  xs.forEach((x, i) => sums.set(by[i], (sums.get(by[i]) ?? 0) + x - mean));
  const G = sums.size;
  if (G < 2) return { n, clusters: G, mean, se: null, t: null };
  const se = Math.sqrt((G / (G - 1)) * [...sums.values()].reduce((a, b) => a + b * b, 0)) / n;
  return { n, clusters: G, mean, se, t: se > 0 ? mean / se : null };
}
const loss = (p: number, home: boolean) => -Math.log(home ? p : 1 - p), brier = (p: number, home: boolean) => (p - (home ? 1 : 0)) ** 2;
const fav = (g: Game) => Math.max(g.plain, 1 - g.plain);

export function judge(games: readonly Game[]) {
  const cut = Math.floor(games.length / 2), set = (gs: readonly Game[], f: (g: Game) => number) => clustered(gs.map(f), gs.map((g) => g.cluster));
  const d = (g: Game) => loss(g.plain, g.home) - loss(g.power, g.home), b = (g: Game) => brier(g.plain, g.home) - brier(g.power, g.home);
  const s = (g: Game) => loss(g.plain, g.home) - loss(g.shin, g.home);
  const parts = { whole: games, first: games.slice(0, cut), second: games.slice(cut) };
  const near = games.filter((g) => Math.abs(g.plain - 0.5) <= 0.02), worst = near.reduce((m, g) => Math.max(m, Math.abs(g.plain - g.power)), 0);
  const three = (f: (g: Game) => number, keep: (g: Game) => boolean = () => true) => Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, set(v.filter(keep), f)]));
  const logLoss = three(d), check = { games: near.length, worst, bar: 0.002, ok: worst <= 0.002 };
  const met = ["first", "second"].every((k) => (logLoss[k].mean ?? 0) > 0 && (logLoss[k].t ?? 0) >= 2);
  const mean = (f: (g: Game) => number) => (games.length ? games.reduce((x, g) => x + f(g), 0) / games.length : null);
  return {
    verdict: !check.ok ? "void" : games.length < 2000 ? "too few to tell" : met ? "passed" : "did not pass",
    used: games.length, seasons: games.length ? [Math.min(...games.map((g) => g.season)), Math.max(...games.map((g) => g.season))] : [], halfStarts: games[cut]?.key.slice(0, 10) ?? null,
    meanMargin: mean((g) => g.margin), meanDifference: mean((g) => Math.abs(g.plain - g.power)), codeCheck: check,
    loss: { plain: mean((g) => loss(g.plain, g.home)), power: mean((g) => loss(g.power, g.home)), shin: mean((g) => loss(g.shin, g.home)) },
    logLoss, brier: three(b), favourites75: three(d, (g) => fav(g) >= 0.75), shin: three(s),
    bands: ([[0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 1.01]] as const).map(([lo, hi]) => {
      const gs = games.filter((g) => fav(g) >= lo && fav(g) < hi), avg = (f: (g: Game) => number) => (gs.length ? gs.reduce((x, g) => x + f(g), 0) / gs.length : null);
      return { from: lo, to: Math.min(1, hi), ...set(gs, d), plainSaid: avg(fav), powerSaid: avg((g) => (g.plain >= 0.5 ? g.power : 1 - g.power)), cameTrue: avg((g) => (g.home === g.plain >= 0.5 ? 1 : 0)) };
    }),
  };
}

if (process.argv[1]?.endsWith("algo30/devig.ts")) {
  const [file, out] = process.argv.slice(2), raw = readFileSync(file), text = (file.endsWith(".gz") ? gunzipSync(raw) : raw).toString("utf8");
  const g = gamesOf(rowsOf(text));
  const res = { registerId: "2026-12-12-devig-two-way-history", reading: "2026-12-31-algo30-devig-two-way-reading", runAt: new Date().toISOString(), sha256: createHash("sha256").update(raw).digest("hex"), read: g.read, left: g.left, ...judge(g.games) };
  writeFileSync(out, `${JSON.stringify(res, null, 1)}\n`);
}
