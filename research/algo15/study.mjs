// Register 2026-12-28-algo15-which-contracts-mispriced-history. Run once, in Actions only:
//   node --experimental-strip-types research/algo15/study.mjs
// Counts first. The stored rows come page by page through the site's read-only export route, inside the database window.
// While counting, which way a contract settled is dropped on the line that reads it. Outcomes are read only if a cell
// opened, and only for contracts of the cells that opened. Prints counts and sums only.
import { CELLS, countCells, FENCES, fencesOf, readCells, REGISTER_ID, unitOf } from "../../src/lib/algo15/cells.ts";

const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 420; };
const ms = (x) => (x == null ? null : Date.parse(x));
const num = (x) => (x == null ? null : Number(x));

async function table(name, take) {
  let after = null, rows = 0, pages = 0, fails = 0;
  for (;;) {
    while (!inWindow()) await sleep(5000);
    const url = `${base}?backup=page&table=${name}&limit=5000${after ? `&after=${encodeURIComponent(JSON.stringify(after))}` : ""}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(110_000) }).catch(() => null);
    if (!res || res.status !== 200) {
      if (++fails > 4) throw new Error(`${name}: the export answered ${res?.status ?? "nothing"} on page ${pages}`);
      await sleep(15_000);
      continue;
    }
    const page = await res.json();
    for (const line of page.lines) { rows += 1; take(JSON.parse(line)); }
    pages += 1;
    if (page.done) break;
    after = page.next;
    await sleep(300);
  }
  console.log(`${name}: ${rows} rows, ${pages} pages, ${new Date().toISOString()}`);
}

const settled = new Set();
await table("bet_results", (r) => { if (r.venue === "kalshi" && (r.yes === true || r.yes === false)) settled.add(r.id); });
const ticks = new Map();
await table("bet_ticks", (r) => {
  if (r.venue !== "kalshi" || !settled.has(r.id)) return;
  if (!ticks.has(r.id)) ticks.set(r.id, []);
  ticks.get(r.id).push({ at: ms(r.at), bid: num(r.bid), ask: num(r.ask), bidSize: num(r.bid_size), askSize: num(r.ask_size) });
});
const marks = new Map();
await table("bet_marks", (r) => {
  if (r.venue !== "kalshi" || !ticks.has(r.id)) return;
  if (!marks.has(r.id)) marks.set(r.id, []);
  marks.get(r.id).push({ day: r.day, markedAt: ms(r.marked_at), closesAt: ms(r.closes_at), category: r.category ?? "" });
});
const question = new Map();
await table("bet_mark_events", (r) => { if (r.venue === "kalshi" && ticks.has(r.id)) question.set(r.id, r.event_id); });
const tape = new Set();
await table("bet_trades", (r) => { if (r.venue === "kalshi" && ticks.has(r.id)) tape.add(r.id); });

const units = [], allowed = [];
const by = Object.fromEntries(FENCES.map((f) => [f, 0]));
let noMark = 0;
for (const [id, ts] of ticks) {
  const m = (marks.get(id) ?? []).sort((a, b) => a.day.localeCompare(b.day)).at(-1);
  if (!m) { noMark += 1; continue; }
  const u = unitOf(id, question.get(id) ?? id.replace(/-[^-]*$/, ""), m.category, m.closesAt, ts);
  if (!u) continue;
  units.push(u);
  const f = fencesOf(marks.get(id), ts, m.closesAt, tape.has(id));
  for (const x of f) by[x] += 1;
  if (!f.length) allowed.push(u);
}
const tell = (us) => ({ contracts: us.length, questions: new Set(us.map((u) => u.question)).size, closeDays: new Set(us.map((u) => u.closeDay)).size });
const counts = countCells(allowed);
console.log(JSON.stringify({ registerId: REGISTER_ID, at: new Date().toISOString(), settledKalshi: settled.size, withAnyStoredQuote: ticks.size, noMark, withAPriceAndASize: tell(units), leftOut: by, allowed: tell(allowed), beforeExclusions: countCells(units), cells: counts }, null, 1));

const open = new Set(counts.filter((c) => c.open).map((c) => c.cell));
if (!open.size) {
  console.log("NO CELL OPENED: TOO FEW TO TELL for all twelve. No outcome was read.");
} else {
  const want = new Set(allowed.filter((u) => CELLS.some((c) => open.has(c.name) && c.has(u))).map((u) => u.id));
  const yes = new Map();
  await table("bet_results", (r) => { if (r.venue === "kalshi" && want.has(r.id)) yes.set(r.id, r.yes === true); });
  console.log(JSON.stringify(readCells(allowed, (id) => { if (!yes.has(id)) throw new Error("an outcome outside the open cells was asked for"); return yes.get(id); }), null, 1));
}
