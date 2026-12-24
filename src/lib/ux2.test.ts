// ux2 (owner 2026-12-19: "give the platform a new and sexy color design and keep upgrading our ui/ux"). Stage A, the
// colour design: the tokens' own guarantees (contrast, colour-blind distance, one typeface served from the site) and
// the source facts that keep components on the tokens. ux1.test.ts still checks every text and chart colour's contrast.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { contrast, over, seenApart, themesOf } from "./theme-contrast.ts";

const src = fileURLToPath(new URL("..", import.meta.url));
const read = (rel: string) => readFileSync(join(src, rel), "utf8");
const css = read("styles.css");
const themes = themesOf(css);

test("stage A: the colour-vision distance is zero for one colour and matches a known pair", () => {
  assert.equal(seenApart("#3ee0b0", "#3ee0b0", "deuteranopia"), 0);
  // Black and white: OKLab lightness 0 and 1.
  assert.equal(Math.round(seenApart("#000000", "#ffffff") * 1000) / 1000, 1);
  // Pure red and green nearly merge for a deuteranope, far less so for normal vision.
  assert.ok(seenApart("#ff0000", "#00ff00", "deuteranopia") < seenApart("#ff0000", "#00ff00") / 2);
});

test("stage A: up (BUY) and down (SELL) stay apart for colour-blind readers in both themes, twice the old pair's distance", () => {
  // The pre-ux2 pair (#3fb97a / #f0675a dark) measured 0.047 under deuteranopia and 0.141 under protanopia.
  for (const [name, t] of Object.entries(themes)) {
    const normal = seenApart(t.up, t.down);
    const deut = seenApart(t.up, t.down, "deuteranopia");
    const prot = seenApart(t.up, t.down, "protanopia");
    assert.ok(normal >= 0.25, `${name}: normal ${normal.toFixed(3)}`);
    assert.ok(deut >= 0.1, `${name}: deuteranopia ${deut.toFixed(3)}`);
    assert.ok(prot >= 0.1, `${name}: protanopia ${prot.toFixed(3)}`);
  }
  assert.ok(seenApart("#3fb97a", "#f0675a", "deuteranopia") < 0.05, "the old pair, for the record");
});

test("stage A: the accent, the price line and the brand mark", () => {
  for (const [name, t] of Object.entries(themes)) {
    // The price line is a graphic: 3:1 on the card. The grid is quieter than a border but still drawn.
    assert.ok(contrast(t["chart-price"], t.surface) >= 3, `${name}: price line ${contrast(t["chart-price"], t.surface).toFixed(2)}`);
    assert.ok(contrast(t["chart-grid"], t.surface) < contrast(t.border, t.surface), `${name}: grid quieter than a border`);
    assert.ok(contrast(t["chart-grid"], t.surface) > 1.03, `${name}: grid still visible`);
    // The brand square's letter on both ends of its gradient.
    for (const end of ["primary", "info"]) assert.ok(contrast(t["primary-ink"], t[end]) >= 4.5, `${name}: brand ink on ${end} ${contrast(t["primary-ink"], t[end]).toFixed(2)}`);
    // The active nav item: text on a 14% accent tint over surface-2.
    assert.ok(contrast(t.fg, over(t.primary, t["surface-2"], 0.14)) >= 4.5, `${name}: nav item`);
    // NOT A BUY / SELL badge: red words on a 10% red tint.
    assert.ok(contrast(t.down, over(t.down, t.surface, 0.1)) >= 4.5, `${name}: SELL badge ${contrast(t.down, over(t.down, t.surface, 0.1)).toFixed(2)}`);
    // Surfaces step up in lightness in the dark theme (layered depth), down in the light one.
    const L = ["bg", "surface", "surface-2", "surface-3"].map((k) => contrast(t[k], "#000000"));
    const rising = L.every((v, i) => i === 0 || v > L[i - 1]);
    if (name === "dark") assert.ok(rising, "dark: bg < surface < surface-2 < surface-3");
  }
});

test("stage A: the browser bar's theme colour is each theme's page background", () => {
  const root = read("routes/__root.tsx");
  assert.match(root, new RegExp(`content: "${themes.light.bg}", media: "\\(prefers-color-scheme: light\\)"`));
  assert.match(root, new RegExp(`content: "${themes.dark.bg}", media: "\\(prefers-color-scheme: dark\\)"`));
});

test("stage A: one typeface, served from the site; no outside font host; the font files stay small", () => {
  const root = read("routes/__root.tsx");
  assert.doesNotMatch(root + css, /fonts\.googleapis|fonts\.gstatic/);
  assert.match(root, /rel: "preload", href: geistLatin, as: "font", type: "font\/woff2", crossOrigin: "anonymous"/);
  const faces = [...css.matchAll(/src: url\("\.\/(assets\/fonts\/[a-z-]+\.woff2)"\) format\("woff2"\)/g)].map((m) => m[1]);
  assert.deepEqual(faces.sort(), ["assets/fonts/geist-latin-ext.woff2", "assets/fonts/geist-latin.woff2"]);
  const bytes = faces.reduce((s, f) => s + statSync(join(src, f)).size, 0);
  // Before: DM Sans (62.6 KB, latin) and IBM Plex Mono 400 + 500 (20 KB) from Google. Now 29 KB for latin text, 16.5 KB
  // more only when a page draws a latin-extended letter.
  assert.ok(bytes < 50_000, `${bytes} bytes`);
  assert.ok(readFileSync(join(src, "assets/fonts/OFL.txt"), "utf8").includes("SIL Open Font License"));
  // font-mono is the same sans: figures line up by tabular digits, not by a second typeface.
  const sans = css.match(/--font-sans: ([^;]+);/)![1];
  const mono = css.match(/--font-mono: ([^;]+);/)![1];
  assert.equal(mono, sans);
  assert.match(css, /body \{[^}]*font-variant-numeric: tabular-nums;/);
});

test("stage A: motion is 150-200 ms and stops for readers who ask for less", () => {
  const dur = Number(css.match(/--dur: (\d+)ms;/)![1]);
  assert.ok(dur >= 150 && dur <= 200, `${dur} ms`);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^]*?transition-duration: 0\.01ms !important;/);
  assert.match(css, /transition-duration: var\(--dur\);/);
});

// Every component reads the tokens. Files whose pages are standalone server HTML (no stylesheet) and the changelog's
// text are not components; tests are not drawn.
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const drawn = [...walk(join(src, "components")), ...walk(join(src, "lib")), ...walk(join(src, "routes"))].filter(
  (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !/\.server\.tsx?$/.test(f) && !f.endsWith("changelog.ts"),
);

test("stage A: no component draws a raw colour (hex, rgb(), or a Tailwind palette colour)", () => {
  const palette = /\b(?:bg|text|border|from|to|via|ring|fill|stroke|outline|decoration|divide|accent|caret|placeholder)-(?:red|green|emerald|blue|slate|gray|zinc|neutral|stone|yellow|amber|orange|sky|indigo|violet|purple|pink|rose|teal|cyan|lime|fuchsia)-\d{2,3}\b/;
  const raw = /(?:["'`(\s:,]#[0-9a-fA-F]{6}\b|\brgba?\(\s*\d|\bhsla?\(\s*\d)/;
  const bad: string[] = [];
  for (const f of drawn) {
    const lines = readFileSync(f, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (/theme-color/.test(line)) return; // the browser bar: checked against the tokens above
      if (palette.test(line) || raw.test(line)) bad.push(`${f.slice(src.length)}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
  assert.ok(drawn.length > 300, `${drawn.length} files read`);
});

test("stage A: the price chart draws the accent line over a gradient fill, one gradient id per chart", () => {
  // charts2: the chart engine draws the fill. The price is an area series in the price token, its fill a gradient of
  // that token from 28% to nothing; each chart is its own canvas, so no gradient id is shared between charts on a page.
  const plot = read("lib/price-plot.ts");
  assert.match(plot, /series\.push\(\{ id: "price", type: "area", pane: 0, data: lineData\(slots, regRows, value\("c"\)\), color: tok\("chart-price", only \? 0\.25 : 1\), top: tok\("chart-price", only \? 0\.08 : 0\.28\), bottom: tok\("chart-price", 0\)/);
  assert.match(read("lib/lwc-apply.ts"), /chart\.addSeries\(AreaSeries, \{ \.\.\.common, lineColor: s\.color, topColor: s\.top, bottomColor: s\.bottom/);
  const chart = read("components/price-chart.tsx");
  // The accent belongs to the price: the 20-day average moved off it.
  assert.match(chart, /\{ id: "sma20", label: "SMA 20", group: "Averages", color: "var\(--color-series-amber\)", first: true \}/);
  assert.doesNotMatch(plot, /value\("c"\)\), color: tok\("fg"/);
  // Every chart's grid reads the grid token (the price chart's through its palette).
  assert.match(plot, /grid: pal\["chart-grid"\]/);
  assert.match(read("components/ui/chart-frame.tsx"), /export const chartGrid = \{ stroke: "var\(--color-chart-grid\)", vertical: false \}/);
  assert.match(css, /\.recharts-cartesian-grid line \{\s*stroke: var\(--color-chart-grid\);/);
});

// ------------------------------------------------------------------ stage B1: the phone pass

test("stage B1: controls are at least 44 px on a phone and on touch screens; words-styled buttons keep their line", () => {
  const block = css.slice(css.indexOf("ux2 B: every control a thumb can reach"));
  assert.match(block, /@media \(max-width: 639px\), \(pointer: coarse\) \{/);
  assert.match(block, /:where\(button, \[role="button"\], \[role="tab"\], summary, select, a\[href\]\[class\*="rounded"\]\):not\(\[class\*="underline"\]\) \{\s*min-height: 2\.75rem;\s*min-width: 2\.75rem;/);
});

test("stage B1: the three overlaps the live check found on 12-19 are laid out to wrap, not to spill", () => {
  // bets/markets and kalshi/markets@phone: the coverage chip ("… · not tested") ran under the BUY NO badge.
  const chip = read("components/ui/bet-card-line.tsx");
  assert.match(chip, /<span className=\{`max-w-full rounded-md border px-1\.5 text-\[11px\] \$\{MOOD_TONE\[m\.tone\]\}`\}/);
  assert.doesNotMatch(chip, /shrink-0 rounded-full border px-1\.5 text-\[11px\] \$\{MOOD_TONE/);
  // screener/unusual: the company name ran under the "Style:" chip.
  const desk = read("components/desk.tsx");
  assert.match(desk, /<span className="ml-2 inline-block max-w-full truncate align-bottom text-xs text-muted">\{market\.n\}<\/span>/);
  assert.match(desk, /<TiltChip symbol=\{row\.symbol\} className="max-w-full !px-1 !py-0 text-left" focusable=\{false\} \/>/);
  assert.doesNotMatch(desk, /grid-cols-\[1fr_auto\] items-baseline gap-3 px-4 py-2/);
});

test("stage B1: the live check counts tap targets under 44 px on the phone pass", () => {
  const smoke = readFileSync(join(src, "../scripts/smoke.mjs"), "utf8");
  // tabs41: measured on `box` (a checkbox's label, else the control itself).
  assert.match(smoke, /if \(box\.width < 44 \|\| box\.height < 44\) \{/);
  assert.match(smoke, /return \{ width: W, scrollWidth: document\.documentElement\.scrollWidth, overflow, overlaps, taps \};/);
});

// ------------------------------------------------------------------ stage B2: the answer reads first

test("stage B2: every verdict badge carries a shape beside its word and colour; the bet verdict is the row's largest word", () => {
  assert.match(css, /\.verdict::before \{\s*content: "○" \/ "";/);
  assert.match(css, /\.verdict-buy::before \{\s*content: "▲" \/ "";/);
  assert.match(css, /\.verdict-sell::before \{\s*content: "▼" \/ "";/);
  const bet = read("components/bet-verdict.tsx");
  assert.match(bet, /className=\{`verdict \$\{buy \? "verdict-buy" : "verdict-none"\} inline-flex[^`]*text-base font-extrabold/);
  const card = read("components/signal-card.tsx");
  assert.match(card, /`verdict \$\{buy \? "verdict-buy" : sell \? "verdict-sell" : "verdict-none"\}/);
  // In lists the small badge is 14 px, a step above the 12-13 px facts beside it.
  assert.match(card, /big \? "px-3 py-1 text-2xl" : "px-1\.5 py-0 text-sm"/);
});

// ------------------------------------------------------------------ stage B3: personal

import { buyFlips, readFlipState, verdictFromAnswer, FLIP_MAX, FLIP_EVERY_MS } from "./buy-flip.ts";
import { homeTabOf, canBeHome } from "./home-tab.ts";
import { verdictHistory } from "./signals/verdict-history.ts";
import { ALERT_KINDS_ON_BY_DEFAULT, kindOn } from "./board.ts";
import type { DayBar } from "./signals/asset-signal.ts";

test("stage B3: a starred stock alerts only when it turns BUY from NOT A BUY; a first sighting never alerts", () => {
  const { flipped, next } = buyFlips({ AAPL: "NOT A BUY", MSFT: "BUY", NVDA: "NOT A BUY" }, { AAPL: "BUY", MSFT: "BUY", NVDA: null, TSLA: "BUY", KO: "NOT A BUY" });
  assert.deepEqual(flipped, ["AAPL"]);
  // NVDA had no reading now: its last one is kept. TSLA is new: recorded, not alerted.
  assert.deepEqual(next, { AAPL: "BUY", MSFT: "BUY", NVDA: "NOT A BUY", TSLA: "BUY", KO: "NOT A BUY" });
  // BUY to NOT A BUY is not an alert either.
  assert.deepEqual(buyFlips({ A: "BUY" }, { A: "NOT A BUY" }).flipped, []);
  assert.deepEqual(readFlipState("{bad"), { at: 0, verdicts: {} });
  assert.deepEqual(readFlipState(JSON.stringify({ at: 5, verdicts: { A: "BUY", B: "maybe" } })), { at: 5, verdicts: { A: "BUY" } });
  assert.ok(FLIP_MAX <= 20 && FLIP_EVERY_MS >= 30 * 60_000, "bounded reads");
});

test("stage B3: the alert's verdict is the page's own: it equals the replayed verdict on the newest close", () => {
  const mk = (n: number, f: (i: number) => number): DayBar[] => {
    let c = 100;
    const t0 = Date.parse("2024-01-01T00:00:00Z");
    return Array.from({ length: n }, (_, i) => ((c *= 1 + f(i)), { day: new Date(t0 + i * 86_400_000).toISOString().slice(0, 10), close: c, volume: 1000 }));
  };
  const bench = mk(600, (i) => (i % 2 ? -0.005 : 0.0055));
  const bars = mk(600, (i) => (i < 450 ? 0.002 : -0.002) + 0.015 * Math.sin(i / 7));
  const answer = { bars, barsSource: "stored", bench, firing: [], boardAt: null, ruleRecord: undefined, chipRecords: {}, stored: null, context: [], unavailable: null } as never;
  for (const n of [430, 600]) {
    const a = { ...(answer as object), bars: bars.slice(0, n), bench: bench.slice(0, n) } as never;
    const h = verdictHistory(bars.slice(0, n), "equity", bench.slice(0, n));
    const last = h.points.at(-1)!;
    assert.equal(verdictFromAnswer(a, "equity"), (last.code ?? 0) > 0 ? "BUY" : "NOT A BUY", `${n} closes`);
  }
  assert.equal(verdictFromAnswer({ ...(answer as object), unavailable: "down" } as never, "equity"), null);
  assert.equal(verdictFromAnswer({ ...(answer as object), bars: null } as never, "equity"), null);
});

test("stage B3: the BUY alert is opt-in and has its switch on the Alerts panel; the watcher is mounted with the poller", () => {
  assert.ok(!ALERT_KINDS_ON_BY_DEFAULT.includes("buy-flip"));
  assert.equal(kindOn("buy-flip", new Set()), false);
  assert.equal(kindOn("buy-flip", new Set(["buy-flip"])), true);
  assert.match(read("components/board.tsx"), /onChange=\{\(e\) => setKind\("buy-flip", e\.target\.checked\)\}/);
  assert.match(read("components/desk.tsx"), /<AlertsPoller \/>\s*<BuyFlipWatcher \/>/);
  const poller = read("components/alerts-poller.tsx");
  assert.match(poller, /if \(!kindOn\("buy-flip", kinds\.on, kinds\.off\)\) return;/);
  assert.match(poller, /readWatch\(\)\.filter\(\(x\) => x\.kind === "equity"\)\.slice\(0, FLIP_MAX\)/);
});

test("stage B3: a saved start page opens when the address names none; gone, Today or a market page is never one", () => {
  assert.equal(homeTabOf("bets"), "bets");
  assert.equal(homeTabOf("today"), null);
  assert.equal(homeTabOf("markets"), null);
  assert.equal(homeTabOf("no-such-page-xyz"), null);
  assert.equal(homeTabOf(null), null);
  assert.equal(canBeHome("markets"), false);
  const desk = read("components/desk.tsx");
  assert.match(desk, /if \(!id && firstRead\) \{/);
  assert.match(desk, /setTab\(id \? "markets" : home \?\? "today"\);/);
  assert.match(desk, /read\(\);\s*firstRead = false;\s*window\.addEventListener\("popstate", read\);/);
});

// ------------------------------------------------------------------ stage B4: accessibility

test("stage B4: the live check counts controls with no name a screen reader can say, and lists where", () => {
  const smoke = readFileSync(join(src, "../scripts/smoke.mjs"), "utf8");
  assert.match(smoke, /const named = \(el\.getAttribute\("aria-label"\) \|\| ""\)\.trim\(\) \|\| /);
  assert.match(smoke, /\[\.\.\.\(el\.labels \?\? \[\]\)\]\.map\(\(l\) => l\.textContent\)/);
  const lib = readFileSync(join(src, "../scripts/smoke-lib.mjs"), "utf8");
  assert.match(lib, /Controls with no name a screen reader can say/);
  // One focus ring and a soft glow on every control, in the page, the header, the side bar and the phone bar.
  assert.match(css, /:where\(main, header, aside, nav\) :where\(button, a\[href\], \[tabindex\]\):focus-visible \{\s*outline: 2px solid var\(--color-primary\);/);
  assert.match(css, /:where\(button, a\[href\], \[role="button"\], \[role="tab"\], summary, input, select, textarea\):focus-visible \{\s*box-shadow: var\(--ring-accent\);/);
});

// ------------------------------------------------------------------ stage B5: perceived speed, measured first

test("stage B5: the live check measures layout shift on every load from the first paint", () => {
  const smoke = readFileSync(join(src, "../scripts/smoke.mjs"), "utf8");
  assert.match(smoke, /\.observe\(\{ type: "layout-shift", buffered: true \}\)/);
  assert.match(smoke, /if \(e\.hadRecentInput\) continue;\n\s+window\.__pdShift \+= e\.value;/);
  assert.match(readFileSync(join(src, "../scripts/smoke-lib.mjs"), "utf8"), /export function shiftSummary\(records\)/);
});

test("stage C: the typeface never re-flows a page after its first paint, and its fallback takes the same room", () => {
  assert.doesNotMatch(css, /font-display:\s*swap/);
  assert.equal((css.match(/font-display:\s*optional;/g) ?? []).length, 2);
  assert.match(css, /font-family: "Geist Fallback";[\s\S]{0,120}size-adjust: 104\.76%;/);
  assert.match(css, /--font-sans: "Geist", "Geist Fallback",/);
  assert.match(css, /--font-mono: "Geist", "Geist Fallback",/);
});

test("stage C: the chart's span buttons sit in the same one row while loading, failed or drawn", () => {
  const chart = read("components/price-chart.tsx");
  assert.equal((chart.match(/<div className=\{SPAN_ROW\}>/g) ?? []).length, 3);
  assert.doesNotMatch(chart, /<div className="mb-2 flex flex-wrap gap-2">\{spanButtons\}<\/div>/);
  // A currency has no volume pane, so its holder is the plot's height alone. charts2-b: on a phone the plot is 6rem
  // taller (the price pane takes it), and so is the holder.
  assert.match(chart, /kind === "fx" \? "h-\[24rem\] sm:h-72 lg:h-\[26rem\]" : "h-\[27\.5rem\] sm:h-\[21\.5rem\] lg:h-\[29\.5rem\]"/);
  assert.match(chart, /className="relative h-\[calc\(var\(--plot-h\)\+6rem\)\] w-full touch-pan-y rounded-md sm:h-\[var\(--plot-h\)\]/);
});

test("stage C: Track record's scorecard and every wide table take their final room before the first paint", () => {
  const card = read("components/call-scorecard.tsx");
  assert.match(card, /if \(!state\) return <CallScorecardSkeleton \/>;/);
  assert.match(card, /export function CallScorecardSkeleton\(\)[\s\S]{0,200}min-h-\[100dvh\]/);
  const desk = read("components/desk.tsx");
  assert.match(desk, /<Suspense fallback=\{<CallScorecardSkeletonLazy \/>\}><CallScorecardPanel \/><\/Suspense>/);
  assert.match(desk, /<main ref=\{mainRef\} id="main"[^>]*min-h-\[100dvh\]/);
  const wide = read("components/ui/wide-table.tsx");
  assert.match(wide, /const useBeforePaint = typeof window === "undefined" \? useEffect : useLayoutEffect;/);
  assert.match(wide, /useBeforePaint\(\(\) => \{\n    const box = ref\.current;/);
});

test("stage C: the signal strip's hint has its own line, in the loading line too, so a longer hint never adds rows", () => {
  const fold = read("components/ui/fold.tsx");
  assert.match(fold, /hintLine \? <span className="block truncate text-muted">\{hint\}<\/span>/);
  assert.match(read("components/signals-strip.tsx"), /<Fold\n\s+hintLine\n/);
  assert.match(read("components/desk.tsx"), /<Fold hintLine summary="Signals firing on this page \(–\)" hint="reading…">/);
});

test("stage C: the Glossary link and lone links in table cells are 44 px tall on a phone", () => {
  assert.match(read("components/plain/plain.tsx"), /className="inline-flex min-h-11 items-center px-1 text-xs text-muted">Glossary<\/SiteLink>/);
  assert.match(css, /main td > a\[href\]:only-child:not\(\[class\*="underline"\]\) \{\s*display: inline-flex;\s*align-items: center;\s*min-height: 2\.75rem;/);
});

test("stage C: the live check names what is drawn just above each shift, and skips hidden and in-text controls", () => {
  const smoke = readFileSync(join(src, "../scripts/smoke.mjs"), "utf8");
  assert.match(smoke, /window\.__pdShiftAbove/);
  assert.match(smoke, /if \(r\.width <= 2 \|\| r\.height <= 2 /);
  assert.match(readFileSync(join(src, "../scripts/smoke-lib.mjs"), "utf8"), /\| Drawn just above what moved \|/);
});
