// algo15, counts only, before any registration: how many settled contracts our own store holds, how many of them belong
// to an open forward test, and how many are left. Run in Actions only:
//   node --experimental-strip-types research/algo15/counts.mjs
// Reads bet_results, bet_marks, bet_mark_events and bet_ticks page by page through the site's read-only export route,
// inside the database window. Of a result only "settled yes or no, or void" is kept: WHICH WAY a contract settled is
// dropped on the line that reads it, so no figure here can say anything about an outcome.
import { bandOf } from "../../src/lib/bet-value.ts";
import { subjectOf } from "../../src/lib/bets-board.ts";

const base = `${process.env.SITE}/api/jobs`;
const headers = { Authorization: `Bearer ${process.env.CRON_SECRET}` };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const inWindow = () => { const s = Math.floor(Date.now() / 1000) % 1800; return s >= 20 && s < 420; };
const H = 3_600_000;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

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
let voids = 0;
await table("bet_results", (r) => { if (r.yes === true || r.yes === false) settled.add(`${r.venue}|${r.id}`); else voids += 1; });
const question = new Map();
await table("bet_mark_events", (r) => { const k = `${r.venue}|${r.id}`; if (settled.has(k)) question.set(k, r.event_id); });
const FENCE_DAY = "2026-12-09"; // the first mark day 2026-12-08-favourite-longshot-bands-forward reads
const LATE_FROM = Date.parse("2026-12-08T00:00:00Z"); // the first day 2026-12-08-late-favourite-drift-forward writes
const TIER_FROM = Date.parse("2026-12-02T00:00:00Z"); // the first mark 2026-12-02-live-scorecard-tier-test reads
const C = new Map();
const markDays = new Map();
await table("bet_marks", (r) => {
  markDays.set(r.day, (markDays.get(r.day) ?? 0) + 1);
  const k = `${r.venue}|${r.id}`;
  if (!settled.has(k)) return;
  const close = Date.parse(r.closes_at), at = r.marked_at ? Date.parse(r.marked_at) : null;
  const c = C.get(k) ?? { venue: r.venue, subject: subjectOf(r.category ?? ""), close, bands: false, late: false, tier: false, first: null, ticks: 0, sized: false };
  c.close = close;
  if (r.day >= FENCE_DAY && r.day <= day(close - 24 * H)) c.bands = true;
  if (at != null && at >= TIER_FROM && close - at >= 24 * H) c.tier = true;
  if (at != null && at >= LATE_FROM && close - at >= 20 * H && close - at <= 28 * H) c.late = true;
  if (r.bid > 0 && r.ask < 1 && r.ask >= r.bid && (!c.first || r.day < c.first.day)) c.first = { day: r.day, at, price: r.price, spread: r.ask - r.bid, hours: at == null ? null : (close - at) / H };
  C.set(k, c);
});
let tickRows = 0;
await table("bet_ticks", (r) => {
  tickRows += 1;
  const c = C.get(`${r.venue}|${r.id}`);
  if (!c) return;
  c.ticks += 1;
  const at = Date.parse(r.at);
  if (at >= LATE_FROM && c.close - at >= 20 * H && c.close - at <= 28 * H) c.late = true;
  if (r.ask > 0 && r.ask < 1 && r.ask_size > 0) c.sized = true;
});

const all = [...C.entries()].map(([k, c]) => ({ k, q: question.get(k) ?? k, ...c }));
const tell = (rows) => {
  const days = [...new Set(rows.map((c) => day(c.close)))].sort();
  return { contracts: rows.length, questions: new Set(rows.map((c) => c.q)).size, closeDays: days.length, from: days[0] ?? null, to: days.at(-1) ?? null };
};
const by = (rows, key) => {
  const g = new Map();
  for (const c of rows) { const x = key(c); if (!g.has(x)) g.set(x, []); g.get(x).push(c); }
  return Object.fromEntries([...g].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([x, r]) => [x, tell(r)]));
};
const hoursBand = (h) => (h == null ? "no time stored" : h < 6 ? "under 6 h" : h < 24 ? "6 to 24 h" : h < 72 ? "1 to 3 d" : h < 168 ? "3 to 7 d" : "7 d and more");
const spreadBand = (s) => (s <= 0.0101 ? "1c or less" : s <= 0.0201 ? "2c" : s <= 0.0501 ? "3 to 5c" : s <= 0.1001 ? "6 to 10c" : "over 10c");
const groups = {
  "every settled contract with a mark": all,
  "off limits: in the price-band forward test": all.filter((c) => c.bands),
  "left after that": all.filter((c) => !c.bands),
  "off limits: in the wide-quote forward test": all.filter((c) => c.tier),
  "left after both": all.filter((c) => !c.bands && !c.tier),
  "left after both, and no stored quote 20 to 28 h before the close": all.filter((c) => !c.bands && !c.tier && !c.late),
  "closed before the first of both tests (to 12-08)": all.filter((c) => !c.bands && day(c.close) <= "2026-12-08"),
  "with an asking price AND a size (ticks)": all.filter((c) => c.sized),
  "with a size, left after both": all.filter((c) => c.sized && !c.bands && !c.tier),
};
const out = { at: new Date().toISOString(), note: "counts only; no outcome was kept", voids, settled: settled.size, tickRows, markDays: Object.fromEntries([...markDays].sort()), groups: {} };
for (const [name, rows] of Object.entries(groups)) out.groups[name] = { all: tell(rows), byVenueSubject: by(rows, (c) => `${c.venue} ${c.subject}`), byHours: by(rows, (c) => hoursBand(c.first?.hours)), bySpread: by(rows.filter((c) => c.first), (c) => spreadBand(c.first.spread)), byPrice: by(rows.filter((c) => c.first), (c) => `band ${bandOf(c.first.price)}`) };
const free = groups["left after both"];
out.freePerCloseDay = Object.fromEntries(Object.entries(by(free, (c) => day(c.close))).map(([d, t]) => [d, t.contracts]));
console.log(JSON.stringify(out, null, 1));
