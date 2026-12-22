// outside3: scores register entry 2026-12-22-outside3-edge-check ONCE from one fresh read of bet_marks, bet_results and
// bet_mark_events (scripts/outside1-read.mjs, inside one database window, pages kept outside the repository), and writes
// src/lib/outside3/edge-results.ts. Units and questions are built exactly as scripts/outside2-score.mjs builds them; each
// mark also carries its stored Yes bid and ask (and venue) through classUnits to the unit.
// Run: node --experimental-strip-types scripts/outside3-edge.mjs <dir>
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const dir = process.argv[2];
if (!dir) throw new Error("usage: outside3-edge.mjs <dir>");
const C = await import("../src/lib/outside2/classes.ts");
const L = await import("../src/lib/outside1/ladder.ts");
const E = await import("../src/lib/outside3/edge.ts");
const { m6RegisterFdr } = await import("../src/lib/m6-register-fdr-results.ts");
const { ladderHistory } = await import("../src/lib/outside1/ladder-results.ts");
const { classHistory } = await import("../src/lib/outside2/class-results.ts");

async function* rows(table) {
  const rl = createInterface({ input: createReadStream(`${dir}/${table}.ndjson`), crlfDelay: Infinity });
  for await (const line of rl) if (line.trim()) yield JSON.parse(line);
}
const day = (x) => String(x).slice(0, 10);
const events = new Map();
for await (const r of rows("bet_mark_events")) events.set(`${r.venue}|${r.id}`, String(r.event_id));
const questionOf = (venue, id) => events.get(`${venue}|${id}`) ?? (venue === "kalshi" && id.includes("-") ? id.replace(/-[^-]*$/, "") : id);
const results = new Map();
for await (const r of rows("bet_results")) if (r.yes === true || r.yes === false) results.set(`${r.venue}|${r.id}`, r.yes);
const field = new Map();
const bets = new Map();
let markRows = 0;
for await (const m of rows("bet_marks")) {
  markRows++;
  const q = questionOf(m.venue, m.id);
  const fk = `${m.venue}|${q}|${day(m.day)}`;
  const s = field.get(fk) ?? new Set();
  s.add(m.id);
  field.set(fk, s);
  const k = `${m.venue}|${m.id}`;
  if (!results.has(k)) continue;
  const closes = Date.parse(m.closes_at);
  if (!Number.isFinite(closes) || m.price == null || m.bid == null || m.ask == null) continue;
  const b = bets.get(k) ?? { venue: m.venue, id: m.id, question: q, category: String(m.category ?? ""), closesAt: new Date(closes).toISOString(), yes: results.get(k), marks: [] };
  b.marks.push({ day: day(m.day), price: Number(m.price), q, ref: { venue: m.venue, bid: Number(m.bid), ask: Number(m.ask) } });
  bets.set(k, b);
}
const settled = [...bets.values()].map((b) => ({ ...b, marks: b.marks.map((m) => ({ day: m.day, price: m.price, field: field.get(`${b.venue}|${m.q}|${m.day}`)?.size ?? 1, ref: m.ref })) }));
const { units, counts } = C.classUnits(settled);
// The whole-register family, built as outside2 built it, plus outside2's own 32 p values as stored.
const reg = JSON.parse(readFileSync(here("../research/register.json"), "utf8")).entries;
const own = reg.filter((e) => e.family === "outside2-2026-12-22" || e.family === "outside3-2026-12-22").length;
const later = Math.max(0, reg.length - m6RegisterFdr.registerEntries - 1 - own);
const o1 = ladderHistory.cells.flatMap((c) => [c.pMatch ?? 1, c.pBeat ?? 1]);
const h = classHistory;
const o2 = [h.q1.p ?? 1, ...h.q3.map((c) => c.p ?? 1), h.q4.p ?? 1, h.q5.match ?? 1, h.q5.beat ?? 1, h.q6.p ?? 1, ...h.q2.flatMap((c) => [c.pMatch ?? 1, c.pBeat ?? 1])];
if (o2.length !== 32) throw new Error(`outside2 p values: ${o2.length}, expected 32`);
const others = [...L.registerFamily(m6RegisterFdr.m, m6RegisterFdr.bhSurvivors.length, later), ...o1, ...o2];
const res = E.scoreEdge(units, others);
const found = res.cells.filter((c) => c.verdict === "edge found");
const out = {
  registerId: E.EDGE_ID,
  status: "scored",
  scoredAt: new Date().toISOString(),
  read: { markRows, settledBets: results.size, scoredBets: counts.bets, units: counts.units, laterUnits: res.laterUnits, from: units[0]?.day ?? null, to: units[units.length - 1]?.day ?? null },
  family: { m: res.m, rule: "m6's cells (its survivors at p = 0, the rest at 1), one cell at 1 per later register entry, outside1's 18 and outside2's 32 p values as stored, and this entry's 12; Benjamini-Hochberg at q = 0.05" },
  verdict: found.length ? "passed in part" : res.cells.every((c) => c.verdict === "too few to tell") ? "too few to tell" : "did not pass",
  headline: found.length ? `An edge after fees was found in ${found.length} of 12 cells: ${found.map((c) => `${E.RUNG_WORDS[c.rung]} (${c.family})`).join("; ")}.` : `No edge: in none of the 12 cells did trading the side a base-rate view points to, where its gap was larger than the fee and the spread, make money after fees on the later half.`,
  cells: res.cells,
};
writeFileSync(here("../src/lib/outside3/edge-results.ts"), `// Generated by scripts/outside3-edge.mjs (register ${E.EDGE_ID}). Do not edit by hand.\nexport const edgeCheck = ${JSON.stringify(out, null, 1)} as const;\n`);
console.log(JSON.stringify({ read: out.read, m: out.family.m, verdict: out.verdict, cells: res.cells.map((c) => ({ r: c.rung, f: c.family, units: c.units, nq: c.noQuote, trades: c.trades, yes: c.yes, no: c.no, q: c.questions, gap: c.meanGap, ret: c.meanReturn, perDollar: c.perDollar, se: c.se, halves: c.halves, bh: c.bh, v: c.verdict })) }, null, 1));
