// The Fed and money-market parsers against replies read live on 2026-12-07 (one request per endpoint) and trimmed:
// the New York Fed's reference rates, repo results and SOMA summary, and the Board's H.4.1 and H.8 DDP packages.
//
//   node --experimental-strip-types --test src/lib/outside/fed-money.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, fixtureText } from "../__fixtures__/free-feeds/kit.ts";
import {
  DDP_PACKAGES, H41_SERIES, buildH41, buildH8, changeOver, daysAboveTop, ddpUrl, nyfedRatesUrl, nyfedRpUrl, parseDdp, parseRefRates, parseRpOps, parseSomaHistory, policySpread,
} from "./fed-money.ts";

test("reference rates: five rates oldest first, the SOFR averages skipped, the target range kept on EFFR", () => {
  const r = parseRefRates(fixture("fed-nyfed-rates.json"))!;
  for (const k of ["SOFR", "EFFR", "OBFR", "TGCR", "BGCR"] as const) {
    assert.equal(r[k].length, 26, k);
    assert.ok(r[k].every((p, i) => i === 0 || r[k][i - 1].d < p.d), `${k} oldest first`);
  }
  assert.deepEqual(r.SOFR.at(-1), { d: "2026-12-04", r: 3.91, p1: 3.87, p25: 3.88, p75: 3.95, p99: 3.98, v: 3243 });
  assert.deepEqual([r.EFFR.at(-1)?.lo, r.EFFR.at(-1)?.hi], [3.75, 4]);
  assert.equal(r.SOFR[0].lo, undefined, "only EFFR carries the range");
  assert.equal(parseRefRates({ refRates: [{ type: "SOFRAI", effectiveDate: "2026-12-07", average30day: 3.9 }] }), null);
  assert.equal(parseRefRates(null), null);
  assert.equal(parseRefRates({ refRates: [{ type: "SOFR", effectiveDate: "bad", percentRate: 3 }] }), null);
  assert.equal(nyfedRatesUrl("2025-12-01", "2026-12-07"), "https://markets.newyorkfed.org/api/rates/all/search.json?startDate=2025-12-01&endDate=2026-12-07");
});

test("SOFR against the fed funds range: spread to the top in basis points, SOFR less EFFR, days above the range", () => {
  const r = parseRefRates(fixture("fed-nyfed-rates.json"))!;
  assert.deepEqual(policySpread(r), { date: "2026-12-04", sofr: 3.91, effr: 3.89, lo: 3.75, hi: 4, sofrVsTopBp: -9, sofrVsEffrBp: 2, p99VsTopBp: -2 });
  const d = daysAboveTop(r, 30)!;
  assert.equal(d.of, 21);
  assert.equal(d.above, 2, "two November days printed above 4.00%");
  // No EFFR published yet for SOFR's day: the range comes from the day before, SOFR less EFFR is left out.
  const late = { ...r, SOFR: [...r.SOFR, { d: "2026-12-07", r: 4.02, p1: null, p25: null, p75: null, p99: null, v: null }] };
  const s = policySpread(late)!;
  assert.equal(s.sofrVsTopBp, 2);
  assert.equal(s.sofrVsEffrBp, null);
  assert.equal(policySpread(null), null);
});

test("repo results: reverse repo and repo per day, dollars to billions, counterparties kept", () => {
  const rp = parseRpOps(fixture("fed-nyfed-rp.json"))!;
  assert.deepEqual(rp.rrp.at(-1), { d: "2026-12-04", bn: 0.504, cpty: 6, rate: 3.75 });
  assert.deepEqual(rp.rrp.find((x) => x.d === "2026-12-02"), { d: "2026-12-02", bn: 0.876, cpty: 17, rate: 3.75 });
  // Two repo operations on 2 December (morning and afternoon): added up.
  assert.deepEqual(rp.repo.find((x) => x.d === "2026-12-02"), { d: "2026-12-02", bn: 2.604, ops: 2 });
  assert.ok(rp.rrp.every((x, i) => i === 0 || rp.rrp[i - 1].d < x.d));
  assert.equal(parseRpOps({ repo: { operations: [] } }), null);
  assert.equal(parseRpOps("<html>"), null);
  assert.match(nyfedRpUrl("2025-12-01", "2026-12-07"), /\/api\/rp\/results\/search\.json\?startDate=2025-12-01&endDate=2026-12-07$/);
});

test("SOMA: the last 60 weeks oldest first, Treasuries as bills + notes and bonds + TIPS + FRNs, week-on-week change", () => {
  const s = parseSomaHistory(fixture("fed-nyfed-soma.json"))!;
  assert.equal(s.length, 60);
  assert.equal(s.at(-1)?.d, "2026-12-02");
  assert.ok(Math.abs(s.at(-1)!.total - 6359.7696480674) < 1e-6);
  assert.ok(Math.abs(s.at(-1)!.tsy! - (589438926700 + 3595906194600 + 279614125800 + 22873047100) / 1e9) < 1e-6);
  const w = changeOver(s, (x) => x.tsy, 7)!;
  assert.equal(w.priorDate, "2026-11-25");
  assert.ok(Math.abs(w.diff! - 3.512) < 0.001, "Treasuries up $3.5bn on the week");
  assert.equal(changeOver(s, (x) => x.mbs, 7)?.diff, 0);
  assert.equal(parseSomaHistory({ soma: {} }), null);
});

test("DDP packages: header rows by name, the multiplier applied, NA as missing; H.4.1 and H.8 weeks in billions", () => {
  const t1 = parseDdp(fixtureText("fed-h41-t1.csv"))!;
  const res = t1.get(H41_SERIES.reserves)!;
  assert.equal(res.mult, 1e6);
  assert.match(res.desc, /Reserve balances with Federal Reserve Banks: Wednesday level/);
  const h41 = buildH41(t1, parseDdp(fixtureText("fed-h41-t5.csv")))!;
  assert.deepEqual(h41.at(-1), { d: "2026-12-02", totalAssets: 6737.773, reserves: 2911.233, tga: 944.665, onrrp: 0.876, treasuries: 4596.87, mbs: 1869.59 });
  // The H.4.1's overnight reverse repo line matches the New York Fed's own result for the same Wednesday.
  assert.equal(parseRpOps(fixture("fed-nyfed-rp.json"))!.rrp.find((x) => x.d === "2026-12-02")?.bn, h41.at(-1)?.onrrp);
  const year = changeOver(h41, (w) => w.totalAssets, 364)!;
  assert.equal(year.priorDate, "2025-12-03");
  const h8 = buildH8(parseDdp(fixtureText("fed-h8.csv")))!;
  assert.deepEqual(h8.at(-1), { d: "2026-11-25", deposits: 19899.7066, loans: 14289.0001, securities: 5907.2527, totalAssets: 26239.6904 });
  assert.equal(h8.length, 56);
  // Quoted descriptions with commas, NA cells and a byte-order mark.
  const odd = parseDdp('﻿"Series Description","Bank credit, all banks"\r\n"Multiplier:","1000"\r\n"Time Period","X1"\r\n2026-11-04,NA\r\n2026-11-11,2.5\r\n')!;
  assert.equal(odd.get("X1")?.desc, "Bank credit, all banks");
  assert.deepEqual(odd.get("X1")?.points, [["2026-11-04", null], ["2026-11-11", 2500]]);
  assert.equal(parseDdp("<!doctype html><title>Page not Found</title>"), null);
  assert.equal(parseDdp(""), null);
  assert.equal(buildH8(null), null);
  assert.match(ddpUrl(DDP_PACKAGES.h8AllSa), /^https:\/\/www\.federalreserve\.gov\/datadownload\/Output\.aspx\?rel=H8&series=17951c643555bee48d63bb6957a4a92e&lastobs=60&.*filetype=csv/);
});
