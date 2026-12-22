// Coin catalysts: the hand table covers the next 90 days or says none known, expiries by rule, the halving. No network.
//
//   node --experimental-strip-types --test src/lib/coin-catalysts.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "./coin-catalysts.ts";

const TODAY = new Date().toISOString().slice(0, 10);

test("past 60 days from its check the network table says so on each row instead of failing (pipeline12)", () => {
  const late = new Date(Date.parse(`${C.TABLE_CHECKED}T12:00:00Z`) + 61 * 86400_000).toISOString().slice(0, 10);
  assert.equal(C.staleTableText(C.TABLE_CHECKED), null);
  assert.match(C.staleTableText(late) ?? "", new RegExp(`^Not re-checked since ${C.TABLE_CHECKED} \\(61 days\\)`));
  const fresh = C.coinCatalysts("ETH", "2026-12-22", { days: 90 }).find((x) => x.kind === "network-upgrade")!;
  assert.match(fresh.source, /\(read 2026-12-22\)$/);
  assert.equal(fresh.confidence, "estimated", "Glamsterdam mainnet is pencilled, not locked (ethereum.org, read 2026-12-22)");
  const ahead = C.NETWORK_UPGRADES.find((u) => u.date > late);
  if (ahead) {
    const row = C.coinCatalysts(ahead.coin, late, { days: 400 }).find((x) => x.scope === "network" && x.date === ahead.date)!;
    assert.match(row.detail ?? "", /^Not re-checked since/);
  }
});

test("every checked coin's next 90 days either lists a network event or says none is known", () => {
  for (const coin of C.CHECKED_COINS) {
    const list = C.coinCatalysts(coin, TODAY, { height: coin === "BTC" ? 979_021 : null });
    const network = list.filter((x) => x.scope === "network");
    if (!network.length) assert.match(C.noneKnownText(coin), /No network upgrade or hard fork with a date is known/);
    for (const x of network) assert.ok(x.source && x.date >= TODAY, `${coin} ${x.title}`);
  }
  assert.match(C.noneKnownText("DOGE"), /not in the site's table/);
  for (const u of C.NETWORK_UPGRADES) assert.ok(/^https:\/\//.test(u.url) && u.source.length > 10, `${u.coin} ${u.name} needs a cited source`);
});

test("as of 2026-12-06 the table gives ETH the Hoodi fork and a pencilled (estimated) mainnet date", () => {
  const eth = C.coinCatalysts("ETH", "2026-12-06", { days: 90 });
  const hoodi = eth.find((x) => x.kind === "testnet-upgrade")!;
  assert.equal(hoodi.date, "2026-12-15");
  const main = eth.find((x) => x.kind === "network-upgrade")!;
  assert.equal(main.date, "2027-01-26");
  assert.equal(main.confidence, "estimated");
  // No earnings, dividends or splits anywhere for a coin.
  assert.ok(eth.every((x) => !/earnings|dividend|split/i.test(x.title)));
  assert.ok(eth.some((x) => x.kind === "fomc" && x.scope === "market-wide"));
});

test("Deribit expiries: last Friday 08:00 UTC, quarterlies in Mar/Jun/Sep/Dec; CME moves off a US holiday", () => {
  const d = C.deribitExpiries("2026-12-01", 120);
  assert.deepEqual(d.map((x) => [x.date, x.kind]), [["2026-12-25", "deribit-quarterly"], ["2027-01-29", "deribit-monthly"], ["2027-02-26", "deribit-monthly"], ["2027-03-26", "deribit-quarterly"]]);
  assert.ok(d.every((x) => x.time === "08:00 UTC"));
  const cme = C.cmeExpiries("2026-12-01", 60);
  assert.equal(cme[0].date, "2026-12-24", "Christmas Friday moves to Thursday");
  assert.equal(cme[1].date, "2027-01-29");
  assert.equal(C.coinCatalysts("SOL", "2026-12-01").filter((x) => x.scope === "derivatives").length, 0);
});

test("halving countdown from the block height; Bitcoin's yearly issuance", () => {
  const h = C.halvingCountdown(979_021, Date.parse("2026-12-06T12:00:00Z"))!;
  assert.equal(h.nextHeight, 1_050_000);
  assert.equal(h.blocksLeft, 70_979);
  assert.equal(h.subsidyNow, 3.125);
  assert.equal(h.subsidyNext, 1.5625);
  assert.equal(h.estDate, new Date(Date.parse("2026-12-06T12:00:00Z") + 70_979 * 600_000).toISOString().slice(0, 10));
  assert.equal(C.halvingCountdown(null, 0), null);
  assert.equal(C.halvingCountdown(840_000, 0)!.nextHeight, 1_050_000);
  assert.ok(Math.abs(C.btcInflation(979_021, 19_960_000)! - (3.125 * 52_560) / 19_960_000) < 1e-12);
  // A halving inside the window shows up as an estimated network event.
  const near = C.coinCatalysts("BTC", "2026-12-06", { height: 1_049_000, nowMs: Date.parse("2026-12-06T12:00:00Z") });
  assert.equal(near.find((x) => x.kind === "halving")?.confidence, "estimated");
  assert.equal(C.nextTechCatalyst(near)?.kind, "halving");
});

test("chip words", () => {
  const x = C.coinCatalysts("ETH", "2026-12-06").find((c) => c.kind === "testnet-upgrade")!;
  assert.equal(C.coinChipText(x, "2026-12-06"), "Testnet upgrade Tue · 9 days");
});
