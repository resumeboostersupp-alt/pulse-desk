// tabs24: every tab, next round. Each block names the live-check row it answers.
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import assert from "node:assert/strict";
import { test } from "node:test";

// ---------------------------------------------------------------- Currencies in context: policy rates "not read"
// Live check 50734319098 (after tabs22), fx/context: every pair's rate gap said "no USD or … rate read" and all nine
// policy-rate cards were empty: a cold server's first answer goes out before the eight banks are read (tabs7's 4 s
// wait), and the read was kept only in that server's memory. The built set is now kept in kv and stands in.

test("fx rates: the fresh read wins; a late or empty one falls back to a kept copy under seven days old", async () => {
  const { pickRates, KEPT_RATES_MAX_MS } = await import("./tab-extras.server.ts");
  const NOW = Date.now();
  const r = (rate: number) => ({ CAD: { ccy: "CAD", bank: "Bank of Canada", rate, label: "x", date: "d", source: "s", url: "u" } }) as never as import("./tab-extras.server.ts").KeptRates["value"];
  const fresh = { value: r(2.25), at: NOW };
  const kept = { value: r(2.5), at: NOW - 3 * 86400_000 };
  assert.equal(pickRates(fresh, kept, NOW), fresh);
  assert.equal(pickRates("late", kept, NOW), kept);
  assert.equal(pickRates(null, kept, NOW), kept);
  assert.equal(pickRates({ value: {}, at: NOW }, kept, NOW), kept);
  assert.equal(pickRates("late", { ...kept, at: NOW - KEPT_RATES_MAX_MS - 1 }, NOW), null);
  assert.equal(pickRates("late", { value: {}, at: NOW }, NOW), null);
  assert.equal(pickRates("late", null, NOW), null);
});

test("fx rates: a cold server answers with the kept rates while the banks are read, then keeps the fresh set", async () => {
  const { forgetTabExtras, loadFxExtra } = await import("./tab-extras.server.ts");
  forgetTabExtras();
  const NOW = Date.now();
  const closes = Array.from({ length: 300 }, (_, i) => ({ t: NOW - (300 - i) * 86400_000, c: 1.1 + i / 1000 }));
  let release: () => void = () => {};
  const gate = new Promise<void>((res) => (release = res));
  const keptOne = { value: { EUR: { ccy: "EUR", bank: "ECB", rate: 2, label: "deposit facility rate", date: "2026-01-01", source: "ECB", url: "u" }, USD: { ccy: "USD", bank: "Federal Reserve", rate: 3.625, label: "range", date: "2026-01-01", source: "NY Fed", url: "u" } }, at: NOW - 86400_000 };
  const written: unknown[] = [];
  const deps = {
    now: () => NOW,
    waitMs: 30,
    closes: async () => closes,
    cot: async () => [],
    bank: async () => null,
    fed: async () => null,
    moreRates: async () => {
      await gate;
      return { CHF: { ccy: "CHF", bank: "Swiss National Bank", rate: 0, label: "policy rate", date: "2026-12-11", source: "Swiss National Bank", url: "https://www.snb.ch/" } };
    },
    keptRates: async () => keptOne,
    keepRates: async (v: unknown) => void written.push(v),
  };
  const item = { id: "EURUSD", symbol: "EURUSD", name: "Euro", feed: "EURUSD=X" };
  const first = await loadFxExtra({ items: [item] }, deps as never);
  assert.equal(first.rates?.value.EUR?.rate, 2, "the kept copy stands in");
  assert.equal(first.rates?.at, new Date(keptOne.at).toISOString(), "with its own read time, so the chip shows its age");
  assert.deepEqual(first.late, ["rates"], "the page still asks again for the fresh set");
  assert.equal(first.rows[0].gap?.gap != null, true, "the pair's rate gap is filled from it");
  release();
  await new Promise((res) => setTimeout(res, 5));
  assert.equal(written.length, 1, "the fresh set is kept");
  const second = await loadFxExtra({ items: [item] }, deps as never);
  assert.equal(second.rates?.value.CHF?.rate, 0);
  assert.deepEqual(second.late, []);
  forgetTabExtras();
});

// ---------------------------------------------------------------- Sources › Research: the report card's layout shift
// Live check 50734319098: sources/research 0.43 wide, 0.40 phone. "Reading the report card…" (one line) became the
// whole card, about 1,850 px wide and 2,470 px on a phone, and "Upgrades tested this round" below went off the screen.

test("report card: the whole card draws its frame at once and holds every row's height while it reads", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/rating-report-card.tsx", import.meta.url), "utf8");
  assert.ok(!src.includes('if (!got && !bets) return'), "no bare loading line in place of the card");
  assert.match(src, /bets \? BET_KINDS\.length \* \(venue \? 1 : 2\) : heldRows\(group\)/);
  assert.match(src, /min-h-\[calc\(var\(--card-rows\)\*6\.5rem\)\] sm:min-h-\[calc\(var\(--card-rows\)\*5rem\)\]/);
  const { CARDS } = await import("./learn/report-card.ts");
  const rows = CARDS.length;
  assert.ok(rows >= 15, `the card has its ${rows} rows`);
  // Held within a quarter of what the check measured (about 1,770 px of table wide, 2,330 px on a phone).
  assert.ok(Math.abs(rows * 5 * 16 - 1770) / 1770 < 0.25, `wide hold ${rows * 80} px`);
  assert.ok(Math.abs(rows * 6.5 * 16 - 2330) / 2330 < 0.25, `phone hold ${rows * 104} px`);
});

// ---------------------------------------------------------------- Everything on ten more tabs
// Live check 50734319098: options/all settled at 7.4 s wide (every sub-tab's reads in eight waves; Unusual alone 3.3 s),
// events/all moved 0.37 wide as the news stream pushed the company headlines off the screen, and fx/all (27,982 px),
// crypto/all (20,783), today/all (19,971), windows/all (19,663), macro/all (19,279), picks/all (18,682),
// live/all (17,694) and swing/all (13,837) were over the 12,000 px phone budget.

test("Everything folds the other sub-tabs on ten more tabs; the default is drawn and each sub-tab still draws itself", async () => {
  const { viewsOf, foldsInAll, ALL_VIEW } = await import("./page-views.ts");
  for (const tab of ["options", "events", "fx", "crypto", "today", "windows", "macro", "picks", "live", "swing"]) {
    const def = viewsOf(tab)!;
    assert.ok(def.foldInAll, `${tab} folds Everything`);
    assert.equal(foldsInAll(tab, def.fallback, ALL_VIEW), false, `${tab}: its default is drawn`);
    const other = def.views.find((v) => !v.key.split(" ").includes(def.fallback))!;
    assert.equal(foldsInAll(tab, other.key, ALL_VIEW), true, `${tab}: ${other.key} folds`);
    assert.equal(foldsInAll(tab, other.key, other.key), false, `${tab}: its own sub-tab draws it`);
  }
});

// ---------------------------------------------------------------- holds for what loads late (live check 50734319098)
// bets/all and polymarket/all 0.548 on a phone (the title and live line each grew a line: 52 px under the h1);
// sources/status 0.42 wide (the stores needing a look arrived under the heading); model/all 0.35 wide (the scorecard's
// one loading line became the register's table); exploder/research 0.41 on a phone (the trials list filled its card).

test("the pages hold the place of what loads late: Bets' header lines, Data status, the Model scorecard, the trials card", async () => {
  const { readFileSync } = await import("node:fs");
  const src = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");
  assert.match(src("bets.tsx"), /<h1 className="mt-0\.5 min-h-16 text-2xl font-semibold tracking-tight sm:min-h-0">/);
  assert.match(src("bets.tsx"), /<p className="mt-1 flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted sm:min-h-0" suppressHydrationWarning>/);
  assert.match(src("data-status.tsx"), /\{view === undefined && <div className="min-h-\[100dvh\]" data-status-held aria-hidden="true" \/>\}/);
  // tabs42: the scorecard's table is drawn from the first paint and only its register cells read "reading…" (the
  // one-line hold still let the table move the page: model/scorecard 0.134 wide, live check 51589205865).
  assert.match(src("model-scorecard.tsx"), /<div className="mt-3 overflow-x-auto" aria-busy=\{reading \|\| undefined\}>/);
  assert.doesNotMatch(src("model-scorecard.tsx"), /data-scorecard-held/);
  assert.match(src("free-sweep-2.tsx"), /\{feed === undefined && <p className=\{`text-sm text-muted \$\{hold \?\? ""\}`\}>Reading…<\/p>\}/);
  assert.match(src("free-sweep-2.tsx"), /<Block feed=\{f\} hold="min-h-\[40rem\]">\n\s*\{\(d\) => \(\n\s*<div className="space-y-1">\n\s*<p className="text-sm">\n\s*<span className="font-mono font-semibold">\{num\(d\.total\)\}<\/span> trials due/);
});

// ---------------------------------------------------------------- Undervalued: each row's place in its 52-week range
// tabs23's list for Undervalued, item 2: a cheap stock at its 52-week low is a different buy from one at its high; the
// list showed neither. From the Screener's stored rows (screener_rows.range52), one read for the page's rows.

test("52-week place: the cell's words, colour and hover", async () => {
  const { rangeWords } = await import("./range52.ts");
  assert.deepEqual(rangeWords({ place: 0.07, high: false, day: "2026-12-18" }, "2026-12-18").text, "7% · near low");
  assert.equal(rangeWords({ place: 0.07, high: false, day: "2026-12-18" }, "2026-12-18").tone, "low");
  assert.equal(rangeWords({ place: 0.1, high: false, day: null }, null).text, "10% · near low");
  assert.equal(rangeWords({ place: 0.55, high: false, day: null }, null).text, "55%");
  assert.equal(rangeWords({ place: 0.55, high: false, day: null }, null).tone, "mid");
  assert.equal(rangeWords({ place: 0.93, high: false, day: null }, null).text, "93% · near high");
  assert.equal(rangeWords({ place: 1, high: true, day: null }, null).text, "100% · at high");
  assert.equal(rangeWords({ place: 1.2, high: false, day: null }, null).text, "100% · at high", "clamped");
  assert.equal(rangeWords({ place: null, high: null, day: "2026-12-18" }, null).text, "< 52 weeks");
  assert.equal(rangeWords(null, null).text, "not read");
  assert.match(rangeWords({ place: 0.5, high: false, day: "2026-12-17" }, "2026-12-18").title, /Measured on the 2026-12-17 close; the score above used the 2026-12-18 close\./);
});

test("52-week place: one query for the page's rows, bad symbols dropped, nulls kept as 'under 52 weeks'", async () => {
  const { readRange52 } = await import("./range52.server.ts");
  const asked: unknown[][] = [];
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    asked.push(values);
    assert.match(strings.join("?"), /from screener_rows where symbol = any\(\?::text\[\]\)/);
    return [{ symbol: "PFE", range52: "0.0412", high52: false, day: "2026-12-18" }, { symbol: "NEW", range52: null, high52: null, day: "2026-12-18" }];
  }) as never;
  const got = await readRange52(sql, ["PFE", "NEW", "PFE", "bad sym;"]);
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0][0], ["PFE", "NEW"]);
  assert.deepEqual(got.PFE, { place: 0.0412, high: false, day: "2026-12-18" });
  assert.deepEqual(got.NEW, { place: null, high: null, day: "2026-12-18" });
  assert.deepEqual(await readRange52(sql, []), {});
});

test("52-week place: Undervalued's column reads the page's rows once and sits after Next report", async () => {
  const { readFileSync } = await import("node:fs");
  const u = readFileSync(new URL("../components/undervalued-tab.tsx", import.meta.url), "utf8");
  assert.match(u, /const places = useRange52\(page \? page\.rows\.map\(\(r\) => r\.s\) : \[\]\);/);
  assert.match(u, /<NextReport symbol=\{r\.s\} \/> \},\n\s*\{ key: null, group: "", label: "52-week place"/);
  assert.match(u, /<Range52s\.Provider value=\{places\}>/);
});

// ---------------------------------------------------------------- Dividends: the next report in the row's drawer
// tabs23's list for Dividends, item 3: dividend decisions come with results; the drawer gave the next ex-day only.

test("dividends: the drawer's facts add the company's next report, read for the open row only", async () => {
  const { readFileSync } = await import("node:fs");
  const d = readFileSync(new URL("../components/dividends-tab.tsx", import.meta.url), "utf8");
  assert.match(d, /const earnings = useNextEarnings\(\[row\.s\]\);/);
  assert.match(d, /\["Next ex-day", [^\n]+\n\s*\["Next report", <EarningsCell key="er" got=\{earnings\} symbol=\{row\.s\} \/>/);
});

// ---------------------------------------------------------------- the live check names a tall phone page's tallest parts
// cheap/price stood at 38,853 px on a phone for three rounds with no way to see which section to fold without opening
// the page here (never done from this machine). The check now names up to three of its tallest parts.

test("live check: a phone page over the height budget names its tallest parts", async () => {
  const { budgetFindings, tallestWords } = await import("../../scripts/smoke-lib.mjs");
  assert.equal(tallestWords(undefined), "");
  assert.equal(tallestWords([{ what: 'section "Flags still running"', h: 9_800.4 }, { what: "ul", h: 3_000 }, { what: "x", h: 2_000 }, { what: "y", h: 1_600 }]), '; tallest parts: section "Flags still running" 9,800 px, ul 3,000 px, x 2,000 px');
  const [line] = budgetFindings({ viewport: "phone", pageHeightPx: 38_853, tallest: [{ what: 'section "Flags still running"', h: 9_800 }] });
  assert.equal(line, 'page 38,853 px tall on a phone before any fold is opened (budget 12,000); tallest parts: section "Flags still running" 9,800 px');
  assert.equal(budgetFindings({ viewport: "phone", pageHeightPx: 38_853 })[0], "page 38,853 px tall on a phone before any fold is opened (budget 12,000)");
  const { readFileSync } = await import("node:fs");
  const smoke = readFileSync(new URL("../../scripts/smoke.mjs", import.meta.url), "utf8");
  assert.match(smoke, /return \{ domWords, pageHeightPx, tallest \};/);
});

// ---------------------------------------------------------------- holds named by the live check after tabs23
// equity/catalysts 0.55 wide (federal contracts table, 2,300 px), events/themes 0.43 wide (Hugging Face, Epoch and FDA
// blocks), works/all 0.42 wide (What holds up, the passed tests, the holdings), swing/all 0.34 wide (the ranking).

test("the late blocks named after tabs23 hold their place while read", async () => {
  const { readFileSync } = await import("node:fs");
  const src = (f: string) => readFileSync(new URL(`../components/${f}`, import.meta.url), "utf8");
  assert.match(src("free-sweep-2.tsx"), /<Block feed=\{f\} hold="min-h-\[100dvh\]">\n\s*\{\(d\) => \(\n\s*<Table\n\s*head=\{\["Starts", "Recipient", "Amount", "Agency", "What for"\]\}/);
  assert.match(src("ai-attention.tsx"), /<FeedBlock title="Trending on Hugging Face" feed=\{f\("trending"\)\} href="https:\/\/huggingface\.co\/models" hold="min-h-\[42rem\]">/);
  assert.match(src("ai-attention.tsx"), /href="https:\/\/epoch\.ai\/data\/ai-models"\n\s*hold="min-h-\[24rem\]"/);
  assert.match(src("health-signals.tsx"), /<FeedBlock title="FDA drug approvals and recalls" feed=\{f\("fda"\)\} href="https:\/\/open\.fda\.gov\/apis\/drug\/" hold="min-h-\[50rem\]"/);
  assert.match(src("holds-up.tsx"), /<section className="min-h-\[100dvh\] rounded-xl[^"]*" data-holds-up-held>Reading what holds up…<\/section>/);
  assert.match(src("passed-table.tsx"), /<p className="min-h-\[100dvh\] text-sm text-muted" role="status">Reading the tests that passed…<\/p>/);
  assert.match(src("works.tsx"), /<p className="min-h-\[36rem\] px-4 py-6 text-sm text-muted">Loading the funds…<\/p>/);
  assert.match(src("swing2-panel.tsx"), /<div className="min-h-\[100dvh\] p-4" data-swing-held><Skeleton rows=\{8\} label="Loading the ranking" \/><\/div>/);
  // FeedBlock applies the hold to its reading line only (bets10).
  assert.match(src("feed-panel.tsx"), /feed === undefined && <p className=\{`text-sm text-muted \$\{hold \?\? ""\}`\}>Reading…<\/p>/);
});

// ---------------------------------------------------------------- Options: the Deribit read starts with the page
// Live check after tabs23: options median 3.9 s, max 7.7 s; the last thing each Options load drew was "BTC options
// (Deribit)", whose read began only after the prints had arrived and drawn the index strip.

test("options: the BTC and ETH cards' read starts with the page and is shared with the strip", async () => {
  const { readFileSync } = await import("node:fs");
  const o = readFileSync(new URL("../components/options-unusual.tsx", import.meta.url), "utf8");
  const lead = o.slice(o.indexOf("export function UnusualOptions()"), o.indexOf("export function UnusualOptions()") + 900);
  assert.match(lead, /const fetchCrypto = useServerFn\(loadCryptoOptionsMarket\);\n\s*useEffect\(\(\) => \{\n\s*void cryptoOnce\(fetchCrypto\);/);
  const strip = o.slice(o.indexOf("function IndexStrip("));
  assert.match(strip.slice(0, 600), /cryptoOnce\(fetchCrypto\)\n\s*\.then/);
  assert.doesNotMatch(strip.slice(0, 600), /\n\s*fetchCrypto\(\)\n/);
});

// ---------------------------------------------------------------- Record views on a phone
// Live check after tabs23: econ/record 13,547 px on a phone against 1,909 wide, politics/record 13,810 / 2,111,
// bets/record 16,053 / 3,207, weather/record 17,678 / 3,967: the strategy board's 60 market rows become ~200 px cards.

test("record views: a phone draws the first 12 market cards and Show all; a computer keeps every row", async () => {
  const { readFileSync } = await import("node:fs");
  const b = readFileSync(new URL("../components/bets-strategy.tsx", import.meta.url), "utf8");
  assert.match(b, /export const QUALITY_PHONE_ROWS = 12;/);
  assert.match(b, /className=\{`border-t border-border align-top \$\{i >= QUALITY_PHONE_ROWS && !all \? "phone-cut" : ""\}`\}/);
  assert.match(b, /rows\.length > QUALITY_PHONE_ROWS && \(\n\s*<button type="button" className="min-h-11 px-4 text-xs text-primary hover:underline sm:hidden"/);
  // The hook sits before the empty-list return, so the hook order never changes.
  const fn = b.slice(b.indexOf("function QualityTable("));
  assert.ok(fn.indexOf("useState(false)") < fn.indexOf("if (!rows.length) return"));
});
