// cause6 (research/cause/round6.md): the FDA's decisions and first postings of trial results that belong to a company we hold,
// from register answers kept outside the repository. Counts only; no price is opened and no request is made.
//   node --experimental-strip-types scripts/cause6-events.mjs <registers dir> <list dir> <papers dir> <events.json outside the repo> <counts.json> [<200 matches by lot>]
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { bookOf } from "../src/lib/cause/drug-names.ts";
import * as N from "../src/lib/cause/drug-news.ts";
import { lots } from "../src/lib/buytest/worlds.ts";
import { touchesHeldBack } from "../src/lib/rise/rises.ts";

export const MAKER = /Biotechnology|Medical\/Dental|Medical Special|Medicinal|Industrial Specialties|Ophthalmic|Pharmaceutical|Medical Electronics|Precision Instr/;
export const LAST = "2026-12-01", SEED = 20261231;
const dot = (s) => s.toUpperCase().replace(/[-/]/g, "."), json = (f) => JSON.parse(readFileSync(f, "utf8"));
/** Every US listing by name; a maker is a health company in a trade that makes drugs, devices or tests, with prices held. */
export async function listedNow(board) {
  const [{ cheapUniverse }, { universe }, { listedDirectory }] = await Promise.all([import("../src/lib/cheap-universe-data.ts"), import("../src/lib/universe-data.ts"), import("../src/lib/listed-directory-data.ts")]);
  const by = new Map([...universe.markets, ...cheapUniverse.markets].map((m) => [dot(m.s), m])), health = new Set(board.syms.filter((s, i) => board.sector[i] === "Health Care" && MAKER.test(by.get(s)?.ind ?? "")));
  const out = [...by].map(([s, m]) => ({ s, n: m.n, maker: health.has(s) }));
  for (const r of listedDirectory.rows) if ((r[3] === "s" || r[3] === "a") && !by.has(dot(r[0]))) out.push({ s: dot(r[0]), n: r[1], maker: false });
  return out;
}
/** Each company's own news papers by session: 7.01 and 8.01 of an 8-K, and a foreign company's 6-K. */
export function ownPapers(dir, papersDir, days) {
  const ev = json(`${dir}/events.json`).events, out = new Map(Object.entries(ev).map(([s, k]) => [s, new Set(k["other-news"] ?? [])])), at = new Map(days.map((d, i) => [Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000), i]));
  for (const f of readdirSync(papersDir).filter((x) => /^papers-\d+\.json\.gz$/.test(x))) for (const x of JSON.parse(gunzipSync(readFileSync(`${papersDir}/${f}`)).toString("utf8")).symbols) for (const [n, k] of x.papers) {
    if (k !== "6-K") continue;
    let d = n; while (!at.has(d) && d < n + 7) d++;
    if (at.has(d)) { if (!out.has(x.s)) out.set(x.s, new Set()); out.get(x.s).add(at.get(d)); }
  }
  return new Map([...out].map(([s, z]) => [s, [...z].sort((a, b) => a - b)]));
}
export function registers(dir) {
  const read = (re) => readdirSync(dir).filter((f) => re.test(f)).sort().flatMap((f) => { const j = json(`${dir}/${f}`); return j.results ?? j.studies; }), seen = new Set();
  return [...N.fromDrugs(read(/^nda\d-\d+\.json$/)), ...N.fromLetters(read(/^crl-\d+\.json$/)), ...N.fromPma(read(/^pma\d-\d+\.json$/)), ...N.fromCleared(read(/^k\d-\d+\.json$/)), ...N.fromTrials(read(/^ct\d-\d+\.json$/))]
    .filter((e) => { const k = `${e.kind}|${e.id}|${e.day}|${e.maker}`; return !seen.has(k) && (seen.add(k), true); });
}
export const openDay = (d) => d >= "2019-01-02" && d <= LAST && !touchesHeldBack(d, d);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [raw, dir, papersDir, out, counts, lot] = process.argv.slice(2), board = json(`${dir}/board.json`), { days } = board;
  const on = (d) => { let lo = 0, hi = days.length; while (lo < hi) { const m = (lo + hi) >> 1; if (days[m] < d) lo = m + 1; else hi = m; } return lo < days.length ? lo : -1; };
  const listed = await listedNow(board), book = bookOf(listed), papers = ownPapers(dir, papersDir, days), all = registers(raw).filter((e) => openDay(e.day)), found = N.belong(all, book, on), of = (s) => papers.get(s);
  const { events, untold } = N.eventsOf(found, of), wide = N.eventsOf(found, of, 4), count = (l, f) => { const o = {}; for (const x of l) { const a = (o[x.kind] ??= {}), k = f(x); a[k] = (a[k] ?? 0) + 1; a.all = (a.all ?? 0) + 1; } return o; };
  const year = (t) => days[t].slice(0, 4), start = on("2019-01-02");
  // how often an own paper would stand there anyway: the same decisions moved 15 to 60 sessions either way
  const chance = {}; for (const k of N.KINDS) if (k.id !== "results-posted") { let n = 0, hit = 0; const l = found.filter((f) => f.kind === k.id), real = l.filter((f) => N.toldOn(of(f.s), f.t) >= 0).length; for (const f of l) for (let m = 15; m <= 60; m += 5) for (const w of [f.t - m, f.t + m]) if (w >= start && w < days.length && openDay(days[w])) { n++; if (N.toldOn(of(f.s), w) >= 0) hit++; } chance[k.id] = { matched: l.length, withOwnPaper: real / l.length, movedAway: hit / n }; }
  const res = { registers: count(all, (x) => x.day.slice(0, 4)), matched: count(found, (x) => x.day.slice(0, 4)), how: found.reduce((o, f) => ((o[f.how] = (o[f.how] ?? 0) + 1), o), {}), makers: listed.filter((x) => x.maker).length, noPublicDay: count(untold, (x) => x.day.slice(0, 4)), events: count(events, (e) => year(e.t)), eventStocks: Object.fromEntries(N.KINDS.map((k) => [k.id, new Set(events.filter((e) => e.kind === k.id).map((e) => e.s)).size])), withinFourSessions: count(wide.events, (e) => year(e.t)), sameSession: count(events.filter((e) => e.t === e.d), (e) => year(e.t)), chance };
  writeFileSync(counts, `${JSON.stringify(res, (k, v) => (typeof v === "number" && !Number.isInteger(v) ? Number(v.toFixed(4)) : v), 1)}\n`);
  writeFileSync(out, JSON.stringify({ days: days.length, found, events }));
  if (lot) { const l = lots(SEED), pool = [...new Map(found.map((f) => [`${f.maker}|${f.s}`, f])).values()], take = []; while (take.length < 200 && pool.length) take.push(pool.splice(Math.floor(l.u() * pool.length), 1)[0]); const name = new Map(listed.map((x) => [x.s, x.n])); writeFileSync(lot, take.map((f) => [f.kind, f.maker, f.day, f.id, f.what.slice(0, 70), f.s, name.get(f.s), f.how].join("\t")).join("\n") + "\n"); }
  console.log(JSON.stringify(res, null, 1));
}
