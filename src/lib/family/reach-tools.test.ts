// reach (nextlevel bet 11): the family MCP endpoint's personal tools read only the token's own person, read-only.
import { closeAfter } from "../test-pglite.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FAMILY_TOOLS } from "./mcp-tools.server.ts";
import { reachTools } from "./reach-tools.server.ts";

async function memory() {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = closeAfter(new PGlite());
  await pg.exec(`
    create table kv (key text primary key, value jsonb not null, at timestamptz not null default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null, quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    create table closes_daily (symbol text not null, day date not null, close double precision not null, adj_factor double precision not null default 1, primary key (symbol, day));
    create table bets (venue text not null, id text not null, event text not null, outcome text not null, price double precision, bid double precision, ask double precision, volume_day double precision not null default 0, closes_at timestamptz, primary key (venue, id));
    create table bet_results (venue text not null, id text not null, yes boolean, primary key (venue, id));
    create table bet_marks (venue text not null, id text not null, day date not null, price double precision not null, primary key (venue, id, day));
  `);
  await pg.exec(readFileSync(new URL("../../../migrations/0135_reach.sql", import.meta.url), "utf8"));
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    values.forEach((_, i) => (text += "$" + (i + 1) + strings[i + 1]));
    return (await pg.query(text, values)).rows;
  }) as unknown as import("../db.ts").Sql;
  return sql;
}

test("my_day and my_alerts are on the family MCP endpoint, take no person argument and say they are read-only", () => {
  const names = FAMILY_TOOLS.map((t) => t.name);
  assert.ok(names.includes("my_day"));
  assert.ok(names.includes("my_alerts"));
  for (const t of FAMILY_TOOLS.filter((x) => x.name.startsWith("my_"))) {
    assert.match(t.description, /Read-only/);
    assert.deepEqual(Object.keys((t.inputSchema.properties as object) ?? {}).filter((k) => /person|user|name/i.test(k)), [], t.name);
  }
});

test("each person's tools read only their own watchlist, bets and alerts", async () => {
  const sql = await memory();
  await sql`insert into person_watch (person, symbol) values ('pat', 'AAPL'), ('sam', 'TSLA')`;
  await sql`insert into alert_outbox (person, id, kind, symbol, title, body, immediate) values ('pat', 'a1', 'move', 'AAPL', 'AAPL rose', 'b', false), ('sam', 's1', 'move', 'TSLA', 'TSLA fell', 'b', false)`;
  const tools = reachTools(async () => sql);
  const day = tools.find((t) => t.name === "my_day")!;
  const alerts = tools.find((t) => t.name === "my_alerts")!;
  const patDay = (await day.run({ person: "sam" }, { person: "pat" })).data as { stocks: Array<{ symbol: string }> };
  assert.deepEqual(patDay.stocks.map((s) => s.symbol), ["AAPL"]);
  const patAlerts = (await alerts.run({}, { person: "pat" })).data as { alerts: Array<{ title: string }> };
  assert.deepEqual(patAlerts.alerts.map((a) => a.title), ["AAPL rose"]);
  const samAlerts = (await alerts.run({ days: 2 }, { person: "sam" })).data as { alerts: Array<{ title: string }> };
  assert.deepEqual(samAlerts.alerts.map((a) => a.title), ["TSLA fell"]);
});
