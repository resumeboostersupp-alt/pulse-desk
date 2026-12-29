// algo19, counts only: of our own graded contracts, how many belong to no open forward test, and on how many due days?
// Run in Actions only:  node --max-old-space-size=6000 --experimental-strip-types research/algo19/counts.mjs
// Pages estimates, bet_marks, bet_ticks and bet_trades through the site's read-only export, inside the database window.
// Of a result only "graded yes or no" is kept: which way it went is dropped on the line that reads it. A test version's
// own chance is never read. Our chance and the price are used for nothing but "is it there" and the fixed slices.
import { fencesOf } from "../../src/lib/algo15/cells.ts";
import { canRun, countSlices, inOwnTest } from "../../src/lib/algo19/weekly.ts";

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

const C = new Map();
await table("estimates", (r) => {
  if (r.kind !== "crowd") return;
  const group = r.detail?.group, made = Date.parse(r.made_at);
  if (!["Weather", "Props", "Climate"].includes(group)) return;
  let c = C.get(r.subject);
  if (!c) C.set(r.subject, (c = { first: Infinity, lastMade: 0, marks: [], ticks: [], tape: false }));
  c.lastMade = Math.max(c.lastMade, made);
  if (made >= c.first) return;
  Object.assign(c, { first: made, ticker: r.subject, group, due: new Date(r.due_at).toISOString(), made: new Date(made).toISOString(), ours: typeof r.detail?.ours === "number" ? r.detail.ours : null,
    hoursLeft: typeof r.detail?.hoursLeft === "number" ? r.detail.hoursLeft : (Date.parse(r.due_at) - made) / 3600_000, priced: Number(r.quoted) > 0 && Number(r.quoted) < 1, judged: r.hit === true || r.hit === false });
});
await table("bet_marks", (r) => {
  if (r.venue === "kalshi") C.get(r.id)?.marks.push({ day: r.day, markedAt: ms(r.marked_at), closesAt: ms(r.closes_at), category: r.category ?? "" });
});
await table("bet_ticks", (r) => {
  if (r.venue === "kalshi") C.get(r.id)?.ticks.push({ at: ms(r.at), bid: num(r.bid), ask: num(r.ask), bidSize: null, askSize: null });
});
await table("bet_trades", (r) => { const c = r.venue === "kalshi" ? C.get(r.id) : null; if (c) c.tape = true; });

const judged = [...C.values()].filter((c) => c.judged && c.priced && c.ours != null);
for (const c of judged) {
  c.own = inOwnTest(c.group, new Date(c.lastMade).toISOString());
  c.fences = fencesOf(c.marks, c.ticks, c.marks.at(-1)?.closesAt ?? Date.parse(c.due), c.tape);
}
const tell = (rows) => {
  const counts = countSlices(rows);
  const families = Object.fromEntries(["Weather", "Props", "Climate"].map((g) => {
    const days = [...new Set(rows.filter((r) => r.group === g).map((r) => r.due.slice(0, 10)))].sort();
    return [g, { contracts: rows.filter((r) => r.group === g).length, dueDays: days.length, from: days[0] ?? null, to: days.at(-1) ?? null }];
  }));
  return { families, openSlices: counts.filter((c) => c.open).length, canRun: canRun(counts), slices: Object.fromEntries(counts.map((c) => [c.slice, `${c.contracts} on ${c.days} days`])) };
};
const groups = {
  "all judged": judged,
  "in no open test of our own chance": judged.filter((c) => !c.own),
  "in no open test of the price": judged.filter((c) => !c.fences.length),
  "in no open test at all": judged.filter((c) => !c.own && !c.fences.length),
};
const by = {};
for (const c of judged) for (const f of [...(c.own ? ["our own chance"] : []), ...c.fences]) { by[c.group] ??= {}; by[c.group][f] = (by[c.group][f] ?? 0) + 1; }
console.log(JSON.stringify({ at: new Date().toISOString(), note: "counts only; which way a contract ended was dropped as it was read", contractsSeen: C.size, noMark: judged.filter((c) => !c.marks.length).length, heldBy: by, ...Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, tell(v)])) }, null, 1));
