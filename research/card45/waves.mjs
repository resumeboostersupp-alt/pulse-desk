// card46: how many times one after another the server waits for the database before the cards can be sent: questions asked together count as
// one wait. No clock is used. In-memory Postgres, made-up cards, every switch on.   node research/card45/waves.mjs [other store file]
import { pathToFileURL } from "node:url";
import { aliasImports, migratedDb } from "../../src/lib/test-pglite.ts";
import { fourCards } from "../../src/lib/card20/made-up.ts";
import { T0 } from "../../src/lib/kpm157/made-up.ts";

aliasImports();
const store = await import(process.argv[2] ? pathToFileURL(process.argv[2]).href : "../../src/lib/kpm157/store.server.ts"), sql = await migratedDb(), at = new Date(T0).toISOString(), four = fourCards(), soFar = { cards: 1, games: 1, over: 0 };
const put = (k, v) => sql.query("insert into kv (key, value, at) values ($1, $2::jsonb, now()) on conflict (key) do update set value = excluded.value", [k, JSON.stringify(v)]);
for (const k of ["kpm157-switch", "card1-coins-switch", "card7-nba-cards-switch", "card13-weather-cards-switch", "card2-cards-switch", "card2-read-switch", "card42-when", "card15-know", "card18-winter", "card20-easy", "card29-look", "card33-ends", "card34-first", "card44-find", "card45-line"]) await put(k, { on: true });
await put("kpm157-cards", { v: 1, at, cards: [four.hockey], past: [], next: null, counts: { at, checked: {}, cards: {}, none: {}, closed: {}, buys: {}, leans: 0, written: {}, notWritten: 0, programsDiffer: 0, note: "" }, soFar });
await put("card1-coin-cards", { v: 1, at, cards: [four.coin], past: [], counts: { at, listed: 1, checked: 1, cards: 1, none: {}, coinPriceMinutes: {}, written: 1, notWritten: 0, programsDiffer: 0, note: "" }, soFar });
const whole = await store.readView({ query: sql.query.bind(sql) }, T0); // loads every file first
let waiting = [], asked = 0, waves = 0, done = false;
const slow = { query: (q, p) => { asked++; return new Promise((ok, no) => waiting.push(() => sql.query(q, p).then(ok, no))); } };
const p = store.readView(slow, T0).then((v) => { done = true; return v; });
while (!done) {
  const n = waiting.length;
  for (let i = 0; i < 50; i++) await new Promise((ok) => setImmediate(ok));
  if (waiting.length && waiting.length === n) { const now = waiting; waiting = []; waves++; await Promise.allSettled(now.map((f) => f())); }
}
const { line, ...got } = await p;
console.log(JSON.stringify({ questions: asked, waits: waves, cards: got.cards.length, marks: Object.keys(got).sort(), same: JSON.stringify(Object.entries(got).sort()) === JSON.stringify(Object.entries(whole).filter(([k]) => k !== "line").sort()) }));
console.log("picture", (await import("node:crypto")).createHash("sha256").update(JSON.stringify(Object.entries(got).sort())).digest("hex").slice(0, 16), "line" in (await p) ? "(and the line's mark)" : "");
process.exit(0);
