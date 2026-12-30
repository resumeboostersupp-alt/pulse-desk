// cause3: the companies' own papers, the pure half: which are read, what is taken from the SEC's file, how a sorter is judged.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PICKS } from "./picks.ts";
import { LEAD_MOST, TITLE_MOST, daysFrom, isWanted, minutesOff, pack, paperUrl, readSoFar, unpack, wordsOf } from "./papers.ts";
import { BARS, judgeSort, lowEnd, sameTwice, type Labelled } from "./sort-judge.ts";
import { DIRECTED, KINDS, SORT_TESTED, SORT_VERSION, sortPaper, type Kind } from "./sort.ts";

const doc = (type: string, name: string, text: string, close = true) => `<DOCUMENT>\n<TYPE>${type}\n<SEQUENCE>1\n<FILENAME>${name}\n<TEXT>\n${text}\n${close ? "</TEXT>\n</DOCUMENT>\n" : ""}`;
const head = "<SEC-DOCUMENT>0000000001-26-000001.txt : 20260504\n<SEC-HEADER>0000000001-26-000001.hdr.sgml : 20260504\n<ACCEPTANCE-DATETIME>20260504070312\n</SEC-HEADER>\n";
const main8k = "<html><body><p>Item 8.01 Other Events.</p><p>On May 4, 2026, Acme Robotics, Inc. issued a press release about an order. A copy is attached as Exhibit 99.1.</p><p>Item 9.01 Financial Statements and Exhibits.</p><p>(d) Exhibits</p></body></html>";
const release = `<html><body><p>Exhibit 99.1</p><p>FOR IMMEDIATE RELEASE</p><p><b>Acme Robotics Wins $40 Million Army Contract</b></p><p>AUSTIN, Texas, May 4, 2026 (GLOBE NEWSWIRE) -- Acme Robotics, Inc. (Nasdaq: ACME) today said the Army has awarded it a contract worth $40 million over three years.</p><p>${"More words about the company. ".repeat(120)}</p></body></html>`;

test("which papers: 8-Ks on the six subjects, never one on results, never a foreign paper", () => {
  assert.ok(isWanted("8-K", "7.01,9.01")); assert.ok(isWanted("8-K", "1.01,3.02")); assert.ok(isWanted("8-K", "5.01")); assert.ok(isWanted("8-K", "1.02"));
  for (const [f, i] of [["8-K", "2.02,7.01"], ["8-K", "5.02"], ["8-K", "9.01"], ["6-K", "7.01"], ["8-K/A", "8.01"], ["8-K", ""]]) assert.ok(!isWanted(f, i), `${f} ${i}`);
  assert.equal(paperUrl("0001234567", "0000000001-26-000001"), "https://www.sec.gov/Archives/edgar/data/1234567/0000000001-26-000001.txt");
  assert.equal(paperUrl("x", "0000000001-26-000001"), null); assert.equal(paperUrl("1", "../../x"), null);
});

test("the days: a move, its like stocks and ordinary days, or one session by lot; none of a closed year", () => {
  const d = daysFrom("J ABC 2026-05-01 2026-05-04 DEF,GHI 2026-06-01:2026-06-02\nN BRK.B 2026-05-04\nN ABC 2024-05-03\n");
  assert.throws(() => daysFrom("not a line"), /not a drawn day/);
  assert.deepEqual(d.map((x) => `${x.s} ${x.from} ${x.to}`), ["ABC 2026-05-01 2026-05-04", "DEF 2026-05-01 2026-05-04", "GHI 2026-05-01 2026-05-04", "ABC 2026-06-01 2026-06-02", "BRK.B 2026-05-04 2026-05-04"]);
  const drawn = daysFrom(PICKS); assert.ok(drawn.length > 6000); assert.ok(drawn.every((x) => x.to < "2023-01-01" || x.from > "2024-12-31"));
});

test("the file: the release is found, the rest is not waited for, and the clock is the head's own", () => {
  const whole = head + doc("8-K", "acme8k.htm", main8k) + doc("EX-10.1", "ex10.htm", "<p>A long agreement</p>") + doc("EX-99.1", "ex99.htm", release) + doc("GRAPHIC", "logo.jpg", "begin 644");
  const r = readSoFar(whole); assert.equal(r.taken, "20260504070312"); assert.equal(r.done, true); assert.equal(r.docs, 3); assert.match(r.release!, /Army Contract/);
  const w = wordsOf(r)!; assert.equal(w.rel, true); assert.equal(w.title, "Acme Robotics Wins $40 Million Army Contract"); assert.match(w.lead, /^AUSTIN, Texas/); assert.ok(w.lead.length <= LEAD_MOST && w.title.length <= TITLE_MOST); assert.deepEqual(unpack(pack(w)), w);
  assert.equal(minutesOff(r.taken, "2026-05-04T11:03:12Z"), 0); assert.equal(minutesOff(r.taken, "2026-05-04T07:03:12Z"), 240); assert.equal(minutesOff(null, "2026-05-04T07:03:12Z"), null);
  assert.equal(minutesOff("20260105070312", "2026-01-05T12:03:12Z"), 0, "winter time");
  // half a file: not done, and nothing is made of the half
  const half = readSoFar(whole.slice(0, whole.indexOf("Army has"))); assert.equal(half.done, false); assert.equal(half.release, null); assert.ok(half.main);
  // the same, cut off for good: what is there is used
  assert.ok(readSoFar(whole.slice(0, whole.indexOf("More words") + 300), true).release);
});

test("the file: without a release the main paper speaks; a page of pictures is no release; another shape gives nothing", () => {
  const own = readSoFar(head + doc("8-K", "a.htm", main8k) + doc("EX-99.1", "slides.htm", "<img src='a.jpg'>") + doc("GRAPHIC", "a.jpg", "x"));
  assert.equal(own.release, null); assert.equal(own.done, true); const w = wordsOf(own)!; assert.equal(w.rel, false); assert.match(w.lead, /^\[8\.01\]/); assert.match(w.lead, /about an order/); assert.doesNotMatch(w.lead, /Financial Statements/);
  const xbrl = readSoFar(head + doc("8-K", "a.htm", main8k) + doc("EX-101.SCH", "a.xsd", "<x/>") + doc("EX-99.1", "late.htm", release)); assert.equal(xbrl.done, true);
  assert.equal(wordsOf(readSoFar("<html>Request originates from an undeclared tool</html>", true)), null);
});

test("the draft sorter is a draft: version 0, not tested, and it runs", () => {
  assert.equal(SORT_VERSION, 0); assert.equal(SORT_TESTED, false);
  const s = (title: string, lead = "") => { const r = sortPaper({ title, lead }); return `${r.kind} ${r.way}`; };
  assert.equal(s("Acme Robotics Wins $40 Million Army Contract"), "contract 1"); assert.equal(s("Acme to be Acquired by Beta for $20.00 Per Share in Cash"), "takeover-target 0");
  assert.equal(s("Acme's Phase 3 trial did not meet its primary endpoint"), "trial -1"); assert.equal(s("FDA approves Acme's new drug"), "fda 1"); assert.equal(s("Acme Receives Complete Response Letter from FDA"), "fda -1");
  assert.equal(s("Acme Announces $200 Million Share Repurchase Program"), "buyback 0"); assert.equal(s("Acme Raises Full-Year Outlook"), "forecast 1"); assert.equal(s("", "Hello."), "other 0"); assert.equal(s("Acme Comments on Unusual Trading; shares jump"), "move-talk 0");
  assert.equal(new Set(KINDS).size, 19); assert.ok(DIRECTED.every((k) => KINDS.includes(k)));
});

test("the bars: enough papers, right often enough, sure enough, and enough found", () => {
  assert.ok(Math.abs(lowEnd(18, 20) - 0.7367) < 0.005, String(lowEnd(18, 20))); assert.equal(lowEnd(0, 0), 0);
  let n = 0; const labels: Labelled[] = [], said = new Map<string, { kind: Kind; way: -1 | 0 | 1 }>();
  const add = (times: number, label: Kind, rule: Kind, lw: -1 | 0 | 1 = 0, rw: -1 | 0 | 1 = 0) => { for (let i = 0; i < times; i++) { const a = `p${n++}`; labels.push({ a, kind: label, way: lw }); said.set(a, { kind: rule, way: rw }); } };
  add(20, "buyback", "buyback"); add(1, "other", "buyback"); add(2, "buyback", "other"); // passes
  add(9, "dividend", "dividend"); // too few
  add(9, "debt", "debt"); add(1, "legal", "debt"); // 9 of 10: right often enough, not sure enough
  add(10, "chief", "chief"); add(10, "chief", "other"); // half found
  add(12, "trial", "trial", 1, 1); add(1, "trial", "trial", -1, 1); // one of 13 the other way round
  const j = judgeSort(labels, said), v = (k: Kind) => j.kinds.find((x) => x.kind === k)!.verdict;
  assert.deepEqual([v("buyback"), v("dividend"), v("debt"), v("chief"), v("trial"), v("fda")], ["passed", "too few to tell", "did not pass", "did not pass", "passed", "too few to tell"]);
  assert.deepEqual(j.ways.map((w) => w.verdict), ["did not pass", "too few to tell", "too few to tell"]); assert.equal(j.papers, n); assert.equal(j.whole, "passed", `${j.agree} of ${n}`);
  assert.throws(() => judgeSort([{ a: "gone", kind: "other", way: 0 }], new Map()));
  const sixty = Array.from({ length: 60 }, (_, i): Labelled => ({ a: `q${i}`, kind: "other", way: 0 })), other = (k: number) => sixty.map((x, i): Labelled => (i < k ? { ...x, kind: "debt" } : x));
  assert.equal(sameTwice(sixty, other(9)).clear, true); assert.equal(sameTwice(sixty, other(10)).clear, false); assert.equal(BARS.learn + BARS.aside <= BARS.pool, true);
});
