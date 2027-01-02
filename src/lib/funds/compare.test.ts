// fund2b: the comparison of a stored report with the SEC's own page, on a made-up store, a made-up SEC and a made-up clock. No
// request leaves here. The point: it asks nothing by itself, one page a report and never twice, in this reader's turn; it finds
// what was put in wrong; and a stock number that others own is in no answer and not in the row it keeps.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Sql } from "../db.ts";
import { setSwitch } from "../history/switches.ts";
import { SecRefused } from "../outside/sec-facts.ts";
import { COMPARE_KEY, COMPARE_LOT, compareReports, lotOf, pageUrl } from "./compare.server.ts";
import { compare, readPage, type OurReport } from "./compare.ts";
import { madeStore, type MadeMarket, type MadeReport } from "./made-store.ts";
import type { Deps, Got } from "./store.server.ts";

process.env.SEC_CONTACT = "Test test@site.example";
const HALF = 1_800_000, OPEN = Date.parse("2027-01-04T15:00:00Z"), NOW = OPEN + 8 * 60_000 + 5_000, Q = "2026-09-30", NUMBER = /ZZ0\d{5}\d/;
const eight = (d: string) => d.replaceAll("-", "");
/** A filing's text file as the SEC keeps it; `ns`: with a prefix before every name of the list. */
function pageOf(r: MadeReport, name: string, ns = ""): string {
  const t = (k: string, v: string | number) => `<${ns}${k}>${v}</${ns}${k}>`;
  return `<SEC-DOCUMENT>${r.acc}.txt : ${eight(r.filed)}\n<SEC-HEADER>${r.acc}.hdr.sgml : ${eight(r.filed)}\nACCESSION NUMBER:\t\t${r.acc}\nCONFORMED SUBMISSION TYPE:\t${r.form}\nPUBLIC DOCUMENT COUNT:\t\t2\nCONFORMED PERIOD OF REPORT:\t${eight(r.quarter)}\nFILED AS OF DATE:\t\t${eight(r.filed)}\n</SEC-HEADER>\n<DOCUMENT>\n<XML>\n<edgarSubmission><formData><coverPage><filingManager><name>${name.replaceAll("&", "&amp;")}</name><address/></filingManager></coverPage><summaryPage><tableEntryTotal>${r.rows.length}</tableEntryTotal><tableValueTotal>${r.rows.reduce((n, x) => n + Math.round(x.val), 0)}</tableValueTotal></summaryPage></formData></edgarSubmission>\n</XML>\n</DOCUMENT>\n<DOCUMENT>\n<XML>\n<${ns}informationTable>${r.rows.map((x) => `<${ns}infoTable>${t("nameOfIssuer", "MADE UP")}${t("titleOfClass", "COM")}${t("cusip", x.n)}${t("value", Math.round(x.val))}<${ns}shrsOrPrnAmt>${t("sshPrnamt", x.sh)}${t("sshPrnamtType", x.prn ? "PRN" : "SH")}</${ns}shrsOrPrnAmt>${x.pc ? t("putCall", x.pc === 1 ? "Put" : "Call") : ""}${t("investmentDiscretion", "SOLE")}</${ns}infoTable>`).join("\n")}</${ns}informationTable>\n</XML>\n</DOCUMENT>\n</SEC-DOCUMENT>\n`;
}
const papersDone = (sql: Sql, at: number) => sql`insert into kv (key, value, at) values ('filings-new', ${JSON.stringify({ ranAt: new Date(at + 180_000).toISOString(), due: [] })}::jsonb, now()) on conflict (key) do update set value = excluded.value`;
type World = { sql: Sql; deps: Deps; asked: string[]; by: Map<string, MadeReport>; names: Map<string, string>; set: (ms: number) => Promise<void>; at: () => number };
async function world(answer?: (url: string, r: MadeReport | undefined) => Got): Promise<World> {
  const { sql, market }: { sql: Sql; market: MadeMarket } = await madeStore({}); await setSwitch(sql, "filings", true); await setSwitch(sql, "filings-new", true); await papersDone(sql, OPEN);
  const made = market.sets[1], names = new Map((await sql<{ cik: string; name: string }>`select cik, name from fund_managers`).map((r) => [r.cik, r.name])), by = new Map(made.map((r) => [pageUrl(r.cik, r.acc), r]));
  let t = NOW; const asked: string[] = [];
  const deps: Deps = { now: () => t, wait: async (ms) => { t += ms; }, get: async (url) => { asked.push(url); t += 700; const r = by.get(url); return answer ? answer(url, r) : r ? { status: 200, bytes: new TextEncoder().encode(pageOf(r, names.get(r.cik)!, asked.length % 2 ? "ns1:" : "")), total: null } : { status: 404, bytes: new Uint8Array(0), total: null }; } };
  return { sql, deps, asked, by, names, set: async (ms) => { t = ms; await papersDone(sql, Math.floor(ms / HALF) * HALF); }, at: () => t };
}

test("twenty by lot: nothing is asked without go; twelve a half hour, each page once; all right where nothing was changed; no stock number told or kept", async () => {
  const w = await world(), dry = await compareReports(w.sql, Q, {}, w.deps); assert.ok(dry.ok); assert.equal(w.asked.length, 0); assert.equal(dry.lot, COMPARE_LOT); assert.equal(dry.read, 0); assert.equal(dry.mayAskNow, "yes, with go=1");
  const first = [...w.by.values()].filter((r) => r.quarter === Q), lot = dry.rows.map((r) => r.accession); assert.deepEqual(lot, lotOf(lot.concat(first.map((r) => r.acc)).filter((a, i, l) => l.indexOf(a) === i).filter((a) => lot.includes(a))), "the order is the lot's own");
  for (let i = 0; i < 4; i++) await compareReports(w.sql, Q, { go: true }, w.deps);
  assert.equal(w.asked.length, 12); await w.set(NOW + HALF); let end = await compareReports(w.sql, Q, { go: true }, w.deps); while (end.ok && end.stopped) end = await compareReports(w.sql, Q, { go: true }, w.deps);
  assert.ok(end.ok); assert.equal(w.asked.length, COMPARE_LOT); assert.equal(new Set(w.asked).size, COMPARE_LOT); assert.equal(end.read, COMPARE_LOT); assert.deepEqual(end.rows.filter((r) => r.right !== true), []); assert.equal(end.right, COMPARE_LOT);
  await compareReports(w.sql, Q, { go: true }, w.deps); assert.equal(w.asked.length, COMPARE_LOT, "never one twice");
  const [k] = await w.sql<{ v: string }>`select value::text as v from kv where key = ${COMPARE_KEY}`; for (const t of [JSON.stringify(dry), JSON.stringify(end), k.v]) assert.doesNotMatch(t, NUMBER);
});

test("what was changed is found and told: shares, money, a position on one side only, a line, the day, the manager", async () => {
  const w = await world(), r = [...w.by.values()].find((x) => x.form === "13F-HR" && x.rows.filter((y) => !y.pc && !y.prn).length > 8)!, name = w.names.get(r.cik)!, page = readPage(pageOf(r, name))!; assert.equal(page.lines.length, r.rows.length); assert.equal(page.quarter, Q); assert.equal(page.name, name);
  const [o] = await w.sql<{ lines: number; unit: number; unit_why: string; value: number; held: string }>`select lines, unit, unit_why, value, encode(held, 'base64') as held from fund_reports where accession = ${r.acc}`, { unpackHeld } = await import("./pack.ts"), no = new Map((await w.sql<{ cusip: string; s: number }>`select cusip, s from fund_stocks`).map((x) => [x.cusip, Number(x.s)]));
  const ours: OurReport = { accession: r.acc, quarter: Q, filed: r.filed, name, lines: Number(o.lines), unit: Number(o.unit), unitWhy: o.unit_why, value: Number(o.value), held: unpackHeld(Buffer.from(o.held, "base64")) }, good = compare(page, ours, no); assert.equal(good.right, true, JSON.stringify(good)); assert.equal(good.same, ours.held.length);
  const change = (f: (h: OurReport) => void) => { const c = structuredClone(ours) as OurReport; f(c); return compare(page, c, no); }, i = ours.held.findIndex((h) => h.val != null && h.pc === 0), held = (c: OurReport) => c.held as OurReport["held"][number][];
  assert.equal(change((c) => { held(c)[i].sh += 1; }).shown[0].what, "shares"); assert.equal(change((c) => { held(c)[i].val! += 1000; }).shown[0].what, "money"); assert.equal(change((c) => { held(c).splice(i, 1); }).shown[0].what, "only on the page"); assert.equal(change((c) => { held(c).push({ ...held(c)[i], s: 999_999 }); }).shown[0].what, "only with us");
  assert.deepEqual(change((c) => { c.lines += 1; }).why, ["another number of lines"]); assert.deepEqual(change((c) => { c.filed = "2026-10-01"; }).why, ["another filing day"]); assert.deepEqual(change((c) => { c.name = "Somebody Else"; }).why, ["another name"]);
  const unknown = compare(page, ours, new Map([...no].filter(([, s]) => s !== ours.held[i].s))); assert.equal(unknown.right, false); assert.ok(unknown.shown.some((x) => x.s === null)); assert.doesNotMatch(JSON.stringify(unknown), NUMBER);
  assert.equal(readPage(pageOf(r, name).slice(0, -60)), null, "a page cut short is not read"); assert.equal(readPage("<html>Request Rate</html>"), null);
});

test("one report we hold by its number, never an address of the caller's; a missing or odd page is said; a refusal stops all; closed quarters and the wrong minute ask nothing", async () => {
  const w = await world((url) => (url.endsWith("1.txt") ? { status: 404, bytes: new Uint8Array(0), total: null } : { status: 200, bytes: new TextEncoder().encode("<html>x</html>"), total: null })), first = (await w.sql<{ a: string }>`select accession as a from fund_reports where quarter = ${Q}::date and role = 'first' and held is not null order by 1`).map((r) => r.a);
  for (const bad of ["../x", "0000000000-00-000000"]) assert.deepEqual(await compareReports(w.sql, Q, { go: true, report: bad }, w.deps), { ok: false, why: "no first report of that quarter under that number" });
  assert.deepEqual(await compareReports(w.sql, "2024-06-30", { go: true }, w.deps), { ok: false, why: "not an open quarter" }); assert.equal(w.asked.length, 0);
  for (const a of [first.find((x) => x.endsWith("1")), first.find((x) => !x.endsWith("1"))]) if (a) { const r = await compareReports(w.sql, Q, { go: true, report: a }, w.deps); assert.ok(r.ok); assert.equal(r.rows[0].right, null); assert.match(r.rows[0].why[0], a.endsWith("1") ? /no page at that address/ : /not in the expected shape/); }
  const late = await world(); await late.set(OPEN + 3 * 60_000); const no = await compareReports(late.sql, Q, { go: true }, late.deps); assert.ok(no.ok); assert.match(no.stopped ?? "", /only from minute 8/); assert.equal(late.asked.length, 0);
  const shut = await world(() => { throw new SecRefused(403, "", null); }), r = await compareReports(shut.sql, Q, { go: true }, shut.deps); assert.ok(r.ok); assert.match(r.stopped ?? "", /every SEC reader is paused/); await compareReports(shut.sql, Q, { go: true }, shut.deps); assert.equal(shut.asked.length, 1);
});
