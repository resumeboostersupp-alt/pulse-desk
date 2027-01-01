// kpm184: the count on copies of stored rows that earlier rounds had kept. node research/kpm184/count.mjs <copy.json> ... ; no request.
// The copies hold no second side, so it is taken from the title here (the live route uses the stored one). Prices are a check only.
import { readFileSync } from "node:fs";
import { pairsOf, readAll } from "../../src/lib/card12/twins.ts";
import { formOf, spreadOf, splitEvent } from "../../src/lib/kpm184/read.ts";
import { givenByFirst } from "../../src/lib/kpm184/read-b.ts";
const seen = new Map();
for (const f of process.argv.slice(2)) { const d = JSON.parse(readFileSync(f, "utf8")); for (const r of Array.isArray(d) ? d : d.rows) { const k = `${r.venue}|${r.id}`, had = seen.get(k); if (!had || Date.parse(r.seen) >= Date.parse(had.seen)) seen.set(k, r); } }
const rows = [...seen.values()], poly = rows.filter((r) => r.venue === "polymarket" && /\bvs\.? /.test(r.event)), table = {}, add = (a, b) => { const o = (table[a] ??= {}); o[b] = (o[b] ?? 0) + 1; };
const league = new Map(Object.entries({ "nba.com": "NBA", "nhl.com": "NHL", "nfl.com": "NFL", "ncaa.com": "college", "collegefootballplayoff.com": "college" }));
const old = /^Spread:? (.+?) \(([+-]\d+(?:\.\d+)?)\)$/, winner = new Map(), read = [];
for (const r of poly) if (formOf(r.event) === "winner" && r.price != null) winner.set(`${r.ev}|${r.outcome}`, r.price);
const other = (r) => { const s = /^(.+?) vs\.? (.+)$/.exec(splitEvent(r.event).title); return !s ? null : s[1] === r.outcome ? s[2] : s[2] === r.outcome ? s[1] : null; };
for (const r of poly) {
  const l = league.get(r.settles) ?? "other", form = formOf(r.event);
  add(l, form);
  if (!form.startsWith("spread")) continue;
  if (old.test(splitEvent(r.event).label)) add(l, "  read by the old pattern");
  if (form !== "spread, no team named") continue;
  const b = { event: r.event, outcome: r.outcome, other: other(r) }, s = spreadOf(b, { rule: r.rule }), two = givenByFirst(b, { rule: r.rule });
  if ("why" in s) { add(l, `  left out: ${s.why}`); console.log("  left out:", s.why, "|", r.event, "|", r.outcome, "|", r.rule); continue; }
  add(l, "  read by the new one"); add(l, s.yes ? "  the first side gives the points" : "  the second side gives the points");
  if (two !== (s.yes ? s.line : -s.line)) add(l, "  THE TWO PROGRAMS DIFFER");
  read.push({ r, b, s, l });
}
console.table(table);
// Check 1, by price: to win by N is never likelier than to win. Read the other way round the first side would GET points, and could not be less likely than its win.
const c1 = { looked: 0, fits: 0, fitsTheOtherWay: 0, noWinnerPrice: 0 };
for (const { r, b, s } of read) { const w = winner.get(`${r.ev}|${r.outcome}`) ?? (winner.has(`${r.ev}|${b.other}`) ? 1 - winner.get(`${r.ev}|${b.other}`) : null); if (w == null || r.price == null) { c1.noWinnerPrice++; continue; } c1.looked++; if (s.yes ? r.price <= w : r.price >= w) c1.fits++; if (s.yes ? r.price >= w : r.price <= w) c1.fitsTheOtherWay++; }
console.log("against the winner's price", JSON.stringify(c1));
// Check 2, by Kalshi: its listing of the same game and line names the team in words.
const list = rows.map((r) => ({ q: { venue: r.venue, id: r.id, event: r.event, outcome: r.outcome, closes: r.closes, rule: r.rule }, other: "", bid: null, ask: null, feeRate: null, seenAt: r.seen }));
const by = new Map(read.map((x) => [x.r.id, x])), c2 = { pairs: 0, nearerThisWay: 0, nearerTheOtherWay: 0, level: 0, clear: 0, clearThisWay: 0 }, gaps = [];
for (const p of pairsOf(readAll(list)).pairs) { const x = by.get(p.polymarket.q.id), k = seen.get(`kalshi|${p.kalshi.q.id}`); if (!x || p.kind !== "spread" || k.price == null || x.r.price == null) continue; c2.pairs++; const a = Math.abs(k.price - x.r.price), z = Math.abs(1 - k.price - x.r.price); gaps.push(a); if (Math.abs(k.price - 0.5) >= 0.05 && Math.abs(x.r.price - 0.5) >= 0.05) { c2.clear++; if (a < z) c2.clearThisWay++; } if (Math.abs(a - z) < 1e-9) c2.level++; else if (a < z) c2.nearerThisWay++; else { c2.nearerTheOtherWay++; console.log("  nearer the other way:", x.l, "line", x.s.line, "ours", x.r.price, "Kalshi", k.price); } }
gaps.sort((a, b) => a - b);
console.log("against Kalshi's price of the same line", JSON.stringify(c2), "middle gap", gaps[gaps.length >> 1]);
for (const l of new Set(read.map((x) => x.l))) { const some = read.filter((x) => x.l === l); console.log(l, "spreads read", some.length, "games", new Set(some.map((x) => x.r.ev)).size); }
