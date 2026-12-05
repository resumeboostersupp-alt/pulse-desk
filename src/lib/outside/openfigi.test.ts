import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFetch, fixture, status } from "../__fixtures__/free-feeds/kit.ts";
import { OPENFIGI_GAP_MS, mapTickers, parseFigiAnswer } from "./openfigi.ts";

test("OpenFIGI answer: aligned with the tickers asked; misses and warnings are skipped", () => {
  const m = parseFigiAnswer(["IBM"], fixture("openfigi-mapping.json"));
  assert.deepEqual(m.get("IBM"), { ticker: "IBM", figi: "BBG000BLNNH6", compositeFigi: "BBG000BLNNH6", shareClassFigi: "BBG001S5S399", name: "INTL BUSINESS MACHINES CORP", securityType: "Common Stock", marketSector: "Equity", exchCode: "US" });
  const two = parseFigiAnswer(["ZZZZ", "IBM"], [{ warning: "No identifier found." }, ...(fixture("openfigi-mapping.json") as unknown[])]);
  assert.deepEqual([...two.keys()], ["IBM"]);
  assert.equal(parseFigiAnswer(["IBM"], { error: "x" }).size, 0);
});

test("mapTickers: 10 per request, paced 2.5 s apart, cleaned and de-duplicated; a 429 stops at once with no retry", async () => {
  const waits: number[] = [];
  const sleep = async (ms: number) => void waits.push(ms);
  const ff = fakeFetch([[/openfigi/, (_u: string, init?: RequestInit) => {
    const jobs = JSON.parse(String(init?.body)) as Array<{ idValue: string }>;
    return new Response(JSON.stringify(jobs.map((j) => ({ data: [{ figi: `BBG-${j.idValue}`, ticker: j.idValue }] }))), { status: 200 });
  }]]);
  const tickers = Array.from({ length: 23 }, (_, i) => `T${i}`).concat(["t0", " bad ticker ", ""]);
  const r = await mapTickers(tickers, { fetch: ff.fetch, sleep });
  assert.equal(ff.calls.length, 3);
  assert.deepEqual(waits, [OPENFIGI_GAP_MS, OPENFIGI_GAP_MS]);
  assert.equal(r.mapped.size, 23);
  assert.deepEqual(r.missing, []);
  assert.equal(r.stopped, null);
  const body = JSON.parse(ff.calls[0].body!);
  assert.deepEqual(body[0], { idType: "TICKER", idValue: "T0", exchCode: "US" });
  assert.equal(ff.calls[0].method, "POST");
  assert.equal(ff.calls[0].headers["User-Agent"], "PulseDesk/1.0 (personal research)");

  const limited = fakeFetch([[/openfigi/, status(429)]]);
  const s = await mapTickers(tickers, { fetch: limited.fetch, sleep });
  assert.equal(limited.calls.length, 1);
  assert.equal(s.stopped, 429);
  assert.equal(s.missing.length, 23);
});
