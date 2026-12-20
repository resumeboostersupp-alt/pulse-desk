// tabs11 stage b (2026-12-20): Politics' kept polling average, the Portfolio loading rows, the NHL market links and the
// NFL injury card's closed-on-purpose line. In-memory database; no network.
//   node --experimental-strip-types --test src/lib/tabs11-b.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aliasImports, migratedDb } from "./test-pglite.ts";

aliasImports();
const { pollAverageLines } = await import("./politics-groups.ts");
const { loadPollAverages } = await import("./politics-extra.server.ts");
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

const row = (day: string, type: string, subject: string, choice: string, pct: number, polls = 5) => ({ day, type, subject, choice, pct, polls, newest: day });

test("pollAverageLines: one line per answer, oldest day first, the top two answers per question, its as-of day", () => {
  const got = pollAverageLines([
    row("2026-12-21", "approval", "Trump", "Approve", 43.1),
    row("2026-12-20", "approval", "Trump", "Approve", 42.5),
    row("2026-12-20", "approval", "Trump", "Disapprove", 54.2),
    row("2026-12-20", "approval", "Trump", "Unsure", 3.3),
    row("2026-12-20", "generic-ballot", "", "Democrat", 46),
    row("2026-12-20", "generic-ballot", "", "Republican", 44),
    { ...row("2026-12-20", "approval", "Trump", "Bad", NaN) },
  ]);
  assert.equal(got.asOf, "2026-12-21");
  assert.equal(got.days, 2);
  assert.deepEqual(got.lines.map((l) => `${l.type}/${l.choice}`), ["approval/Disapprove", "approval/Approve", "generic-ballot/Democrat", "generic-ballot/Republican"]);
  assert.deepEqual(got.lines[1].points.map((p) => [p.day, p.pct]), [["2026-12-20", 42.5], ["2026-12-21", 43.1]]);
  assert.deepEqual(pollAverageLines([]), { asOf: null, days: 0, lines: [] });
});

test("loadPollAverages reads bets8's poll_daily (store only) and says null when the store cannot be read", async () => {
  const sql = await migratedDb();
  await sql`insert into poll_daily (day, source, poll_type, subject, choice, pct, polls, newest, oldest, read_at, method)
            values (current_date, 'votehub', 'approval', 'Trump', 'Approve', 42.5, 6, current_date, current_date - 20, now(), 'plain-mean'),
                   (current_date, 'votehub', 'approval', 'Trump', 'Disapprove', 54, 6, current_date, current_date - 20, now(), 'plain-mean'),
                   (current_date - 400, 'votehub', 'approval', 'Trump', 'Approve', 40, 6, current_date - 400, current_date - 420, now(), 'plain-mean')`;
  const got = await loadPollAverages(sql as never);
  assert.ok(got);
  assert.equal(got!.days, 1, "only the last 120 days");
  assert.equal(got!.lines.length, 2);
  const broken = (async () => {
    throw new Error("no store");
  }) as never;
  assert.equal(await loadPollAverages(broken), null);
});

test("Politics shows the kept average with its as-of date; Portfolio holds the table's place; NHL links; NFL closed rows", () => {
  const pg = src("../components/politics-groups.tsx");
  assert.match(pg, /<PollAveragesBlock averages=\{extra === undefined \? undefined : extra\?\.averages \?\? null\} \/>/);
  assert.match(pg, /As of \{nyDay\(averages\.asOf/);
  assert.match(pg, /A poll share is not a chance of winning/);
  const desk = src("../components/desk.tsx");
  assert.match(desk, /\{now === undefined && \(\s*<div aria-busy="true" data-holds-table="">[\s\S]{0,200}PORTFOLIO_ASSETS\.map/);
  const sports = src("../components/sports-slate.tsx");
  assert.match(sports, /data-nhl-markets/);
  assert.match(sports, /Kalshi market/);
  assert.match(sports, /Polymarket market/);
  const nfl = src("../components/nfl-injury.tsx");
  assert.match(nfl, /Closed on purpose as not a case of the test/);
});
