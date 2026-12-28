// algo16, counts only: how many contracts a day would gain a stored number on offer beside their daily mark, and how
// soon each algo15 kind could hold 300 contracts on 30 close days. Run in Actions only:
//   node --experimental-strip-types research/algo16/counts.mjs
// Reads bet_results, bet_marks, bet_ticks and bet_trades page by page through the site's read-only export, inside the
// database window. Of a result only "settled yes or no" is kept: which way it settled is dropped on the line that reads
// it. The algo15 study is not run: no register entry is read, no kind is judged.
import { BARS, CELLS, fencesOf, unitOf, utcDay } from "../../src/lib/algo15/cells.ts";

const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 420; };
const ms = (x) => (x == null ? null : Date.parse(x));
const num = (x) => (x == null ? null : Number(x));
const H = 3_600_000;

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
const perDay = new Map(), marks = new Map();
await table("bet_marks", (r) => {
  const d = perDay.get(r.day) ?? { kalshi: 0, polymarket: 0, firstTimeKalshi: 0 };
  perDay.set(r.day, d);
  d[r.venue] += 1;
  if (r.venue !== "kalshi") return;
  if (!marks.has(r.id)) marks.set(r.id, []);
  marks.get(r.id).push({ day: r.day, markedAt: ms(r.marked_at), closesAt: ms(r.closes_at), category: r.category ?? "", bid: num(r.bid), ask: num(r.ask) });
});
for (const ms1 of marks.values()) { ms1.sort((a, b) => a.day.localeCompare(b.day)); perDay.get(ms1[0].day).firstTimeKalshi += 1; }

// How often a stored Kalshi quote with both prices has both sizes: the only stored rows that show it.
const share = { quotes: 0, bothSizes: 0, zeroSize: 0, atLeast100: 0 }, ticked = new Map(), ticks = new Map();
await table("bet_ticks", (r) => {
  if (r.venue !== "kalshi") return;
  const t = { at: ms(r.at), bid: num(r.bid), ask: num(r.ask), bidSize: num(r.bid_size), askSize: num(r.ask_size) };
  if (marks.has(r.id)) { if (!ticks.has(r.id)) ticks.set(r.id, []); ticks.get(r.id).push(t); }
  if (!(t.bid > 0 && t.ask < 1 && t.ask != null)) return;
  share.quotes += 1;
  if (t.bidSize === 0 || t.askSize === 0) share.zeroSize += 1;
  if (t.bidSize > 0 && t.askSize > 0) share.bothSizes += 1;
  const deep = t.bidSize >= BARS.minSize && t.askSize >= BARS.minSize;
  if (deep) share.atLeast100 += 1;
  if (!ticked.has(r.id)) ticked.set(r.id, deep); // its first stored quote
});
const tape = new Set();
await table("bet_trades", (r) => { if (r.venue === "kalshi" && marks.has(r.id)) tape.add(r.id); });

// A trial on past rows: every settled contract, with its own marks as the quotes and a size taken as known and large
// enough. The two size kinds cannot be split this way and are left out of the table.
const kinds = CELLS.filter((c) => !/on offer on the thinner side|on the thinner side/.test(c.name));
const FROM = "2026-12-10", TO = "2026-12-26"; // close days whose results have mostly arrived
const tally = (allowedOnly) => {
  const by = Object.fromEntries(kinds.map((c) => [c.name, new Map()]));
  const all = new Map();
  for (const [id, m] of marks) {
    if (!settled.has(id)) continue;
    const last = m.at(-1);
    const day = utcDay(last.closesAt);
    if (day < FROM || day > TO) continue;
    if (allowedOnly && fencesOf(m, ticks.get(id) ?? [], last.closesAt, tape.has(id)).length) continue;
    const u = unitOf(id, id, last.category, last.closesAt, m.filter((x) => x.markedAt != null).map((x) => ({ at: x.markedAt, bid: x.bid, ask: x.ask, bidSize: BARS.minSize, askSize: BARS.minSize })));
    if (!u) continue;
    all.set(day, (all.get(day) ?? 0) + 1);
    for (const c of kinds) if (c.has(u)) by[c.name].set(day, (by[c.name].get(day) ?? 0) + 1);
  }
  const tell = (g) => { const v = [...g.values()].sort((a, b) => a - b); return { contracts: v.reduce((a, b) => a + b, 0), daysWithAny: v.length, medianOnThoseDays: v[Math.floor(v.length / 2)] ?? 0, fewest: v[0] ?? 0 }; };
  return { all: tell(all), perDay: Object.fromEntries([...all].sort()), kinds: Object.fromEntries(Object.entries(by).map(([n, g]) => [n, tell(g)])) };
};
const hours = [...marks.values()].flatMap((m) => m.filter((x) => x.markedAt != null && x.day >= FROM && x.day <= TO).map((x) => new Date(x.markedAt).getUTCHours()));
const byHour = {};
for (const h of hours) byHour[h] = (byHour[h] ?? 0) + 1;
console.log(JSON.stringify({ at: new Date().toISOString(), note: "counts only; no outcome was kept", closeDays: [FROM, TO, Math.round((Date.parse(TO) - Date.parse(FROM)) / (24 * H)) + 1], marksPerDay: Object.fromEntries([...perDay].sort()), kalshiMarksByUtcHour: byHour, kalshiStoredQuotes: { ...share, contracts: ticked.size, contractsFirstQuote100: [...ticked.values()].filter(Boolean).length }, everyContract: tally(false), outsideOpenTests: tally(true) }, null, 1));
