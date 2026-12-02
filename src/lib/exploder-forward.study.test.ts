// The forward path against the history study's OWN stored output (src/lib/exploder-results.ts,
// "strongest": 30 stock-days with every condition's reading and group as the study computed
// them). For each of those days this reads the whole cached stock list (about 3,900 cached charts,
// no network), computes every stock's readings the forward way, takes fifths among the study's
// sample for that day, and checks the stored readings and groups are reproduced.
//
//   node --experimental-strip-types --test src/lib/exploder-forward.study.test.ts   (about a minute)
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as L from "../../scripts/exploder-lib.mjs";
import { exploderResults } from "./exploder-results.ts";
import { cheapUniverse } from "./cheap-universe-data.ts";
import { FUNDS, READ_IDS, cutBars, groupsForDay, parseBars, parseCloses, readStock, sectorFund, type Closes, type Member } from "./exploder-forward.ts";

const CACHE = fileURLToPath(new URL("../../data/cache/", import.meta.url));
const stockFile = (s: string) => `${CACHE}cheap-stocks-yahoo-${s}.json`;
const marketFile = (s: string) => `${CACHE}exploder/yahoo-${s}.json`;
const haveCache = existsSync(marketFile("SPY"));
const CUTOFF = "2026-12-01"; // the study's CUTOFF (scripts/backtest-exploder.mjs)
const r6 = (x: number | null) => (x == null || !Number.isFinite(x) ? null : Number(x.toPrecision(6)));

test("the forward path reproduces the study's stored readings and groups for its 30 strongest stock-days", { skip: !haveCache, timeout: 600_000 }, () => {
  const strongest = exploderResults.strongest;
  const dates = [...new Set(strongest.map((s) => s.date))].sort();
  const spy = parseCloses(JSON.parse(readFileSync(marketFile("SPY"), "utf8")));
  const funds: Record<string, Closes> = {};
  for (const f of FUNDS) funds[f] = parseCloses(JSON.parse(readFileSync(marketFile(f), "utf8")));
  // For each date: members in the study's sample (eligible, with 60 later bars) and forward-only ones.
  const inSample = new Map<string, Member[]>(dates.map((d) => [d, []]));
  const forwardOnly = new Map<string, number>(dates.map((d) => [d, 0]));
  const seen = new Set<string>();
  for (const m of cheapUniverse.markets) {
    if (seen.has(m.s)) continue;
    seen.add(m.s);
    if (!existsSync(stockFile(m.s))) continue;
    const bars = parseBars(JSON.parse(readFileSync(stockFile(m.s), "utf8")));
    const cut = cutBars(bars, CUTOFF);
    const fundSym = sectorFund(m.sec);
    for (const d of dates) {
      const r = readStock(bars, d, spy, fundSym ? funds[fundSym] : null);
      if (r.status !== "eligible") continue;
      const k = cut.days.indexOf(d);
      const member = JSON.parse(JSON.stringify({ symbol: m.s, close: r.close, reading: r.reading })) as Member;
      if (L.outcomeAt(cut.closes, k)) inSample.get(d)!.push(member);
      else forwardOnly.set(d, forwardOnly.get(d)! + 1);
    }
  }
  let checkedGroups = 0;
  for (const row of strongest) {
    const members = inSample.get(row.date)!;
    const k = members.findIndex((m) => m.symbol === row.symbol);
    assert.ok(k >= 0, `${row.symbol} ${row.date} is in the sample forward`);
    const groups = groupsForDay(members, row.date)[k];
    for (const id of [...READ_IDS, 30]) {
      const stored = row.conditions.find((c) => c.id === id)!;
      if (id !== 30) assert.equal(r6(members[k].reading[READ_IDS.indexOf(id as (typeof READ_IDS)[number])]), stored.value, `${row.symbol} ${row.date} condition ${id} reading`);
      const want = stored.group == null ? undefined : id === 30 ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(stored.group) + 1 : Number(/fifth (\d)/.exec(stored.group)![1]);
      assert.equal(groups[id as keyof typeof groups], want, `${row.symbol} ${row.date} condition ${id} group`);
      checkedGroups += 1;
    }
  }
  assert.equal(checkedGroups, 30 * 15);
  const extra = [...forwardOnly.values()].reduce((s, x) => s + x, 0);
  const total = [...inSample.values()].reduce((s, x) => s + x.length, 0);
  console.log(`# ${dates.length} dates, ${total} study stock-days reproduced; ${extra} stock-days eligible forward but outside the study's sample (no 60 later bars)`);
});
