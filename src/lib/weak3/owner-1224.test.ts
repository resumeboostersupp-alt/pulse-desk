// weak3 (owner decisions 2026-12-24): EIA paused in code, reversibly, and named "paused (owner 2026-12-24)", not failed;
// Climate logged again in the daily ledger without the temperature cards the weather reader already writes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GATE_HEADER, NetMeter, meteredFetch } from "../net-meter.ts";
import { OWNER_PAUSE_ON, OWNER_PAUSE_WORDS, REFUSED_HOSTS, gateWords, gatedHost, ownerPausedHost } from "../ingest/refused-hosts.ts";
import { gateNote } from "../connections.ts";
import { pauseItem } from "../health-daily.ts";

test("EIA: both hosts paused by default, stopped at the one gate, and the pause is not a refusal", async () => {
  assert.equal(OWNER_PAUSE_ON, true);
  for (const h of ["api.eia.gov", "www.eia.gov"]) {
    assert.equal(gatedHost(h)?.ownerPause, true, h);
    assert.equal(REFUSED_HOSTS.some((r) => r.host === h), false, `${h} is not on the refused list`);
  }
  // ir.eia.gov (the storage report Commodities and the explosive board read) is not paused.
  assert.equal(gatedHost("ir.eia.gov"), null);
  assert.equal(ownerPausedHost("api.eia.gov", false), null, "reversible: with the switch off nothing is paused");
  let sent = 0;
  const f = meteredFetch((async () => { sent += 1; return new Response("{}"); }) as typeof fetch, new NetMeter());
  const res = await f("https://api.eia.gov/v2/petroleum/pri/gnd/data/");
  assert.equal(res.status, 403);
  assert.equal(res.headers.get(GATE_HEADER), "refused-host");
  assert.equal(sent, 0, "nothing left the server");
});

test("EIA: health and the connection check say paused (owner 2026-12-24), never refused or failed", () => {
  assert.equal(gateWords(["api.eia.gov"], "refused"), OWNER_PAUSE_WORDS);
  assert.equal(gateWords(["api.nasdaq.com"], "refused"), "refused");
  assert.match(gateNote({ host: "api.eia.gov" })!, /paused \(owner 2026-12-24\)/);
  assert.doesNotMatch(gateNote({ host: "api.eia.gov" })!, /refused list/);
  const item = pauseItem({ key: "macro-extra:pause:api.eia.gov", source: "EIA stocks", rule: "manual", at: "2026-12-23T00:00:00Z", hours: 30, gated: true, hosts: ["api.eia.gov"] } as Parameters<typeof pauseItem>[0]);
  assert.equal(item.level, "green");
  assert.match(item.text, /paused \(owner 2026-12-24\)/);
});

test("Climate: the daily ledger builds the rain and global cards only, and skips a temperature series", () => {
  const ledger = readFileSync(new URL("../ledger.server.ts", import.meta.url), "utf8");
  assert.match(ledger, /buildBoardRead\(\{ climate: "no-temps" \}\)/);
  assert.doesNotMatch(ledger, /if \(card\.group === "Climate"\) continue;/);
  const series = /export const CLIMATE_TEMP_SERIES = (\/.+\/);/.exec(ledger)![1];
  const re = new RegExp(series.slice(1, -1));
  for (const t of ["KXHIGHCHI-26DEC25-B45.5", "KXLOWTNYC-26DEC25-T30", "KXHIGHTBOS-26DEC25-T40"]) assert.ok(re.test(t), t);
  for (const t of ["KXRAINLAXM-26DEC-2", "KXGTEMP-26-T1.5"]) assert.equal(re.test(t), false, t);
  const market = readFileSync(new URL("../market.functions.ts", import.meta.url), "utf8");
  assert.match(market, /climateCards\(\{ temps: opts\.climate === true \}[,)]/);
  assert.match(market, /if \(opts\.temps\) await Promise\.all\(temps\.map/);
  // The board page still builds every Climate card.
  assert.match(market, /buildBoard\(\{ climate: true \}\)/);
});
