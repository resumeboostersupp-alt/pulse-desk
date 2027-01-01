// card12: the count on copies of the site's stored rows that an earlier round had already kept. node research/card12/count.mjs <copy.json> ... ; no request.
import { readFileSync } from "node:fs";
import { pairsOf, readAll, tally } from "../../src/lib/card12/twins.ts";
const seen = new Map(), at = [];
for (const f of process.argv.slice(2)) { const d = JSON.parse(readFileSync(f, "utf8")); at.push(Date.parse(d.at)); for (const r of d.rows) seen.set(`${r.venue}|${r.id}`, r); }
const now = Math.max(...at), rows = [...seen.values()].map((r) => ({ q: { venue: r.venue, id: r.id, event: r.event, outcome: r.outcome, closes: r.closes, rule: r.rule }, other: "", bid: r.bid ?? null, ask: r.ask ?? null, feeRate: null, seenAt: r.seen, held: { rule: r.rule, terms: null } }));
const read = readAll(rows), { pairs, several } = pairsOf(read), on = (v) => read.filter((r) => r.row.q.venue === v).length;
console.log("at", new Date(now).toISOString(), "rows", rows.length, "read: kalshi", on("kalshi"), "polymarket", on("polymarket"), "several on one side", several);
for (const league of [...new Set(pairs.map((p) => p.league))].sort()) for (const kind of ["winner", "spread", "total"]) { const some = pairs.filter((p) => p.league === league && p.kind === kind); if (some.length) console.log(league, kind, JSON.stringify(tally(some, now))); }
console.log("all", JSON.stringify(tally(pairs, now)));
