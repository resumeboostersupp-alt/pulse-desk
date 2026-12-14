import { test } from "node:test";
import assert from "node:assert/strict";
import { migratedDb } from "../test-pglite.ts";
import { collectSentiment4Events, gradeSentiment4, sentiment4Tests } from "./events.server.ts";

test("events are written once for the closed session from items fetched in its window; graded at 20 sessions; monthly IC kept", async () => {
  const sql = await migratedDb();
  const item = (id: string, title: string, fetched: string, sym: string, conf: string, kinds: string[]) =>
    sql.query(`insert into news_items (id, source, lane, url, title, title_norm, snippet, published, fetched, tickers, tags, kinds, cluster) values ($1, 's', 'markets', 'u', $2, $2, '', $3, $3, $4, $5::jsonb, $6, $1)`, [id, title, fetched, [sym], JSON.stringify([{ symbol: sym, confidence: conf, how: "t" }]), kinds]);
  await item("n1", "Apple downgraded to sell at big bank", "2026-12-15T14:00:00Z", "AAPL", "high", ["rating"]);
  await item("n2", "Apple cuts outlook", "2026-12-14T22:00:00Z", "AAPL", "high", ["guidance"]);
  await item("n3", "Nvidia wins contract", "2026-12-15T15:00:00Z", "NVDA", "medium", ["contract"]);
  await item("n4", "Apple downgraded again", "2026-12-15T23:00:00Z", "AAPL", "high", ["rating"]);
  const now = new Date("2026-12-16T02:00:00Z");
  const note = await collectSentiment4Events(sql, now);
  assert.match(note, /2026-12-15 2 events from 3 items/);
  assert.match(await collectSentiment4Events(sql, now), /already written/);
  const [rec] = (await sql.query(`select detail from estimates where kind = 'sentiment4-events'`)) as Array<{ detail: { events: unknown[][] } }>;
  assert.deepEqual(rec.detail.events.map((e) => [e[0], e[1], e[3], e[4]]), [["AAPL", "guidance", -1, "large"], ["AAPL", "rating", -1, "large"]]);
  // Nothing graded before the 20th session's closes exist; the IC re-check runs once for the month.
  assert.match(await gradeSentiment4(sql, now), /0 event days graded; IC re-check 2026-12: 0 sessions/);
  assert.doesNotMatch(await gradeSentiment4(sql, now), /IC re-check/);
  const t = await sentiment4Tests(sql);
  assert.equal(t.eventDays, 1);
  assert.equal(t.eventsWritten, 2);
  assert.equal(t.ic?.month, "2026-12");
});
