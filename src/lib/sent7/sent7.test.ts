// sent7: what central banks said, beside the currency it is about. Made-up titles and figures only.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setSwitch } from "../history/switches.ts";
import type { DayValue } from "../sent4/rule.ts";
import { migratedDb } from "../test-pglite.ts";
import { sent7Judged } from "./judged-results.ts";
import { COUNTED, CREDIT, linesAt, managersLine, MANAGERS_CREDIT, moveSaid, NO_SIGNAL, NO_TONE, saidLines, SUBJECTS, TITLE } from "./lines.ts";
import { dryManagers, MANAGERS_KEY, managersDue, MANAGERS_URL, parseManagers, warmManagers } from "./managers.server.ts";
import { currencyOf, ecbSaid, onePiece, withoutSpeaker, type Piece } from "./pieces.ts";
import { buildSaid, checkSaid, pageSaid } from "./said.server.ts";

const NOW = Date.parse("2026-12-31T17:00:00Z"), DAY = 86_400_000;
const day = (back: number) => new Date(NOW - back * DAY).toISOString().slice(0, 10);
const piece = (who: string, title: string, back: number, source = "bis"): Piece => ({ source, who, title, day: day(back), link: `https://www.bis.org/review/${encodeURIComponent(title)}-${back}.htm` });

test("sent7: a bank's words belong to its own currency, and to no other", () => {
  const is = { dollar: ["Federal Reserve Board", "Federal Reserve Bank of New York, its economists", "Federal Reserve Board, its economists", "Federal Reserve Bank of Dallas"], euro: ["European Central Bank", "European Central Bank, its blog", "Bank of France", "Deutsche Bundesbank", "Central Bank of Ireland"], yen: ["Bank of Japan"], pound: ["Bank of England"], franc: ["Swiss National Bank"], cad: ["Bank of Canada"], aud: ["Reserve Bank of Australia"] };
  for (const [c, banks] of Object.entries(is)) for (const b of banks) assert.equal(currencyOf(b), c, b);
  for (const b of ["a central bank", "Reserve Bank of India", "Bank of Israel", "Central Bank of Chile", "Sveriges Riksbank", "National Bank of Ukraine", "Bank of Mauritius"]) assert.equal(currencyOf(b), null, b);
});

test("sent7: the same bank's same words within 45 days are one piece, and the earliest day stands", () => {
  const got = onePiece([piece("Federal Reserve Board", "The Outlook: A View", 3), piece("Federal Reserve Board", "the outlook – a view", 10, "fed"), piece("Bank of England", "The Outlook: A View", 3), piece("Federal Reserve Board", "The outlook: a view", 70, "fed")]);
  assert.equal(got.doubles, 1);
  assert.deepEqual(got.pieces.map((p) => [p.who, p.day]), [["Federal Reserve Board", day(70)], ["Federal Reserve Board", day(10)], ["Bank of England", day(3)]]);
  assert.ok(ecbSaid("https://www.ecb.europa.eu//press/key/date/2026/html/ecb.sp1.en.html"));
  assert.equal(ecbSaid("https://www.ecb.europa.eu//press/pr/date/2026/html/ecb.pr1.en.html"), false, "a press release is nobody's speech");
});

test("sent7: a line says how many, how old, by whom and the move before; nothing after the newest piece is read", () => {
  const rows = [piece("Bank of Japan", "Prices and wages", 5), piece("Bank of Japan", "Our economy", 20), piece("Bank of Japan", "Long ago", 31), piece("Bank of Japan", "Tomorrow", -1), piece("Bank of Chile", "Copper prices", 2)];
  const closes: DayValue[] = [[day(33), 150], [day(5), 165], [day(4), 900]];
  const got = saidLines(rows, (t) => (t.startsWith("Copper") ? ["commodity:HG=F"] : []), (s) => (s.id === "yen" ? closes : []), NOW), yen = got.lines.find((l) => l.id === "yen");
  assert.equal(yen?.said, "The Japanese yen: 2 pieces from the Bank of Japan in the last 30 days, 1 of them in the last 7.");
  assert.equal(yen?.by, "Bank of Japan (2)");
  assert.match(yen?.before ?? "", /^The yen fell 9\.1% in the four weeks to December 26, the day of the newest piece\./);
  assert.deepEqual(yen?.titles.map((t) => t.title), ["Prices and wages", "Our economy"]);
  const copper = got.lines.find((l) => l.id === "copper");
  assert.match(copper?.said ?? "", /^Copper: 1 piece from central banks in the last 30 days, all in the last 7\./);
  assert.match(copper?.before ?? "", /no price/);
  assert.equal(got.elsewhere, 1);
  assert.equal(got.lines.length, 2, "a subject with nothing said has no line");
  assert.deepEqual(linesAt(got.lines, "EURJPY", "fx").map((l) => l.id), ["yen"]);
  assert.deepEqual(linesAt(got.lines, "HG=F", "futures").map((l) => l.id), ["copper"]);
  assert.deepEqual(linesAt(got.lines, "AAPL", "equity"), []);
  assert.equal(moveSaid("Gold", 0.0001, "x"), "Gold: no change in price in x.");
});

test("sent7: no class passed its bar, so no tone and no topic reaches the page, and no word asks for a trade", () => {
  assert.equal(sent7Judged.judged, 200);
  assert.ok([...Object.values(sent7Judged.topics), ...Object.values(sent7Judged.tone)].every((v) => !v.passed));
  const l = saidLines([piece("Bank of England", "Risks are rising", 1)], () => [], () => [], NOW).lines[0];
  assert.doesNotMatch(`${l.said} ${l.by} ${l.before}`, /cautious|hopeful|worried/i);
  assert.match(NO_TONE, new RegExp(`only ${sent7Judged.tone.all.n} of 200`));
  assert.match(NO_SIGNAL, /not a reason to buy or sell/);
  for (const w of [TITLE, NO_TONE, COUNTED, CREDIT, MANAGERS_CREDIT]) assert.doesNotMatch(w, /\bbuy|\bsell|should|signal|—/i);
  assert.equal(new Set(SUBJECTS.map((s) => s.id)).size, SUBJECTS.length);
  for (const s of SUBJECTS) assert.ok(Boolean(s.fund) !== Boolean(s.series), s.id);
});

const months = (n: number, last: string): string[] => { const [y, m] = last.split("-").map(Number); return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - 1 - (n - 1 - i), 1)).toISOString().slice(0, 7)); };
/** Two sectors, two names of the euro area: the older one stops a year earlier. */
function table(n = 130, last = "2026-11") {
  const ms = months(n, last), value: Record<string, number> = {};
  for (let k = 0; k < 2; k++) for (let g = 0; g < 2; g++) ms.forEach((_, t) => { if (g === 1 || t < n - 12) value[String((k * 2 + g) * n + t)] = k === 0 ? t : g === 1 ? -t : 5; });
  return { id: ["freq", "indic", "s_adj", "geo", "time"], size: [1, 2, 1, 2, n], value, dimension: { freq: { category: { index: { M: 0 } } }, indic: { category: { index: { "BS-ICI-BAL": 0, "BS-SCI-BAL": 1 } } }, s_adj: { category: { index: { SA: 0 } } }, geo: { category: { index: { EA20: 0, EA21: 1 } } }, time: { category: { index: Object.fromEntries(ms.map((m, t) => [m, t])) } } } };
}
test("sent7: managers' answers come from the euro area's newest name, and are placed among ten years of months", () => {
  const got = parseManagers(table());
  assert.deepEqual([got?.industry.length, got?.industry.at(-1), got?.services.at(-1)], [130, ["2026-11", 129], ["2026-11", -129]]);
  assert.equal(parseManagers({}), null);
  assert.equal(parseManagers({ ...table(), size: [2, 2, 1, 2, 130] }), null, "a dimension we did not ask for");
  const line = managersLine("industry", { date: "2026-11-30", place: 0.95, net: null }, [["2026-11-02", 1], ["2026-11-30", 1.1], ["2026-12-01", 9]], NOW);
  assert.equal(line.said, "Factory managers in the euro area are more hopeful than usual.");
  assert.match(line.how, /more hopeful than in 95% of the months/);
  assert.match(line.before, /^The euro rose 10\.0% in the four weeks to the end of November\. Answers can partly follow/);
  assert.equal(line.age, "Asked in November, which ended 31 days ago");
  assert.match(managersLine("services", { date: "2026-09-30", place: 0.5, net: null }, [], NOW).said, /too old/);
  assert.match(managersLine("services", null, [], NOW).said, /nothing is stored/);
});

test("sent7: both switches are off at first; the reader asks nobody until its own is on, and the page reads only the store", async () => {
  const sql = await migratedDb(), asked: string[] = [];
  const fetch = (async (u: string | URL | Request) => { asked.push(String(u)); return new Response(JSON.stringify(table()), { headers: { "content-type": "application/json" } }); }) as typeof globalThis.fetch;
  const put = (p: Piece, at = NOW) => sql`insert into bank_speeches (source, id, day, at, read_at, who, title, link) values (${p.source}, ${p.title + p.day}, ${p.day}::date, null, ${new Date(at).toISOString()}::timestamptz, ${p.who}, ${p.title}, ${p.link})`;
  await put(piece("European Central Bank", "Gold prices and reserves", 3));
  await put(piece("Federal Reserve Board", "Banks", 4, "fed"));
  const news = (id: string, url: string, title: string) => sql`insert into news_items (id, source, lane, url, title, title_norm, published, fetched, cluster) values (${id}, 'ecb-press', 'regulator', ${url}, ${title}, ${title.toLowerCase()}, ${new Date(NOW - 2 * DAY).toISOString()}::timestamptz, ${new Date(NOW).toISOString()}::timestamptz, ${id})`;
  await news("a", "https://www.ecb.europa.eu//press/inter/date/2026/html/a.en.html", "Jane de Vries: An interview");
  await news("b", "https://www.ecb.europa.eu//press/pr/date/2026/html/b.en.html", "A release");
  assert.equal(await pageSaid(sql, NOW), null);
  await warmManagers(sql, { now: NOW, fetch });
  assert.deepEqual(asked, [], "off: no request");
  assert.equal(await managersDue(sql, NOW + 60_000), false);

  const off = await buildSaid(sql, NOW);
  assert.deepEqual(off.lines.map((l) => [l.id, l.n30]), [["dollar", 1], ["euro", 2], ["gold", 1]]);
  assert.deepEqual(off.managers, []);
  assert.ok(off.lines.flatMap((l) => l.titles).some((t) => t.title === "An interview"), "no speaker's name");
  assert.equal(withoutSpeaker("Inflation: what comes next"), "Inflation: what comes next");

  await setSwitch(sql, "managers-survey", true);
  assert.equal(await managersDue(sql, NOW + 60_000), true);
  await warmManagers(sql, { now: NOW, fetch });
  assert.deepEqual(asked, [MANAGERS_URL]);
  assert.equal(await managersDue(sql, NOW + 3_600_000), false);
  const on = await buildSaid(sql, NOW);
  assert.deepEqual(on.managers.map((m) => m.step), ["more", "less"]);
  const [room] = await sql<{ n: number }>`select length(value::text)::int as n from kv where key = ${MANAGERS_KEY}`;
  assert.ok(room.n < 12_000, `${room.n} characters`);

  await setSwitch(sql, "said-lines", true);
  assert.equal((await pageSaid(sql, NOW))?.lines.length, 3);
  const check = JSON.stringify(await checkSaid(sql, NOW));
  assert.doesNotMatch(check, /interview|Gold prices/i, "the check hands out no title");
});

test("sent7: the dry read names no value, and a refusal ends it", async () => {
  const say = (r: Response) => dryManagers({ now: NOW, fetch: (async () => r) as typeof globalThis.fetch });
  const ok = await say(new Response(JSON.stringify(table()), { headers: { "content-type": "application/json" } }));
  assert.deepEqual([ok.ok, "months" in ok && ok.months.industry], [true, { n: 130, first: "2016-02", last: "2026-11" }]);
  const no = await say(new Response("", { status: 403 }));
  assert.equal("refused" in no && no.refused, 403);
});

test("no line takes its move from the plain price of a fund that pays money out", () => {
  const of = (id: string) => SUBJECTS.find((s) => s.id === id)!;
  assert.equal(of("dollar").fund, undefined);
  assert.equal(of("stocks").fund, undefined);
  assert.deepEqual([of("dollar").series, of("dollar").over], [of("euro").series, true]);
  assert.deepEqual(SUBJECTS.flatMap((s) => s.fund ?? []).sort(), ["CORN", "CPER", "GLD", "SLV", "SOYB", "UNG", "USO", "WEAT"]);
});
