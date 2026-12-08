// Display audit (math audit round 3, 2026-12-08; owner: "We need all of our formulas and math correct and displaying
// accurately"). Opens every tab of the site in a headless browser at desktop and phone width and flags what a visitor
// should never see:
//   - broken figures: NaN, undefined, Infinity, Invalid Date, "null%", a signed zero ("−0.0", "+0.00%");
//   - sign and colour that disagree: a figure coloured up that reads negative, coloured down that reads positive, or a
//     figure that rounds to zero coloured either way;
//   - the same stock's price written differently on two tabs (rows with a ticker link and a Price/Last/Close column).
//
//   node --experimental-strip-types scripts/display-audit.mjs [--base https://pulse-desk-kappa-two.vercel.app]
//        [--tabs today,swing] [--widths 1440,375] [--out display-audit.json] [--wait 9000]
//
// One page at a time (the site's own pages only; no other host). Exit code 1 when any broken figure or sign-colour
// mismatch is found; price disagreements across tabs are reported but are not failures on their own, because a live
// price and a stored close of the same stock can differ for good reason (the report shows both and their age labels).
// The checks are pure functions exported below and tested in scripts/display-audit.test.mjs.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Text patterns no figure should ever show. Each: id, regex, what it means. */
export const BROKEN = [
  ["nan", /(^|[^A-Za-z])NaN([^A-Za-z]|$)/, "NaN shown"],
  ["undefined", /(^|[^A-Za-z_])undefined([^A-Za-z_]|$)/, "the word undefined shown"],
  ["infinity", /(^|[^A-Za-z])-?Infinity([^A-Za-z]|$)/, "Infinity shown"],
  ["invalid-date", /Invalid Date/, "Invalid Date shown"],
  ["null-figure", /(^|[\s(])null(%|¢| ?pts|x)(?![A-Za-z])/, "a missing figure printed as null"],
  ["signed-zero", /(^|[\s(:])[−+-]0(\.0+)?(%|¢| ?pts| ?pp)?(?=[\s),;]|\.(?!\d)|$)/, "a zero written with a sign"],
  ["dollar-minus", /\$[−-]\d/, "a minus after the dollar sign ($-5 instead of −$5)"],
];

/** Every broken-figure finding in a page's text, with a little context. */
export function brokenFigures(text) {
  const out = [];
  for (const line of String(text).split(/\n+/)) {
    for (const [id, re, what] of BROKEN) {
      const m = re.exec(line);
      // Context centred on the match, so a long line still shows the offending figure.
      if (m) out.push({ id, what, context: line.slice(Math.max(0, m.index - 70), m.index + 70).trim() });
    }
  }
  return out;
}

/** A cell's text read as a signed figure: +1, −1, 0 (rounds to zero), or null (not a lone figure). */
export function signOfFigure(raw) {
  const t = String(raw).replace(/[▲▼]/g, "").replace(/\s+/g, " ").trim();
  // A lone figure: optional sign, optional $, digits, optional unit. Anything with words in it is not judged.
  const m = /^([+−-])?\s?\$?([0-9][0-9,]*(?:\.[0-9]+)?)\s?(%|¢|x|×| ?pts| ?pp| ?bp| ?R|[KMBT])?$/.exec(t);
  if (!m) return null;
  const value = Number(m[2].replace(/,/g, ""));
  if (!Number.isFinite(value)) return null;
  if (value === 0) return 0;
  if (m[1] === "+") return 1;
  if (m[1] === "−" || m[1] === "-") return -1;
  return null; // an unsigned non-zero figure: its colour may mean something else (a level, a count)
}

/** A colour/sign disagreement for one coloured element, or null. tone is "up" or "down". */
export function signColourMismatch(tone, text) {
  const s = signOfFigure(text);
  if (s == null) return null;
  if (s === 0) return `a figure that reads zero (${text.trim()}) is coloured ${tone}`;
  if (tone === "up" && s < 0) return `a negative figure (${text.trim()}) is coloured up`;
  if (tone === "down" && s > 0) return `a positive figure (${text.trim()}) is coloured down`;
  return null;
}

/** Parse a price cell: "$1,234.50" → 1234.5; null when it is not a plain price. */
export function priceOf(raw) {
  const t = String(raw).replace(/[▲▼]/g, "").trim();
  const m = /^\$?([0-9][0-9,]*(?:\.[0-9]+)?)$/.exec(t);
  return m ? Number(m[1].replace(/,/g, "")) : null;
}

/**
 * Prices of the same symbol seen on different tabs that differ by more than `tol` (relative). Input rows:
 * { tab, symbol, price, header }. Output: one entry per symbol with every reading.
 */
export function crossTabDisagreements(rows, tol = 0.005) {
  const by = new Map();
  for (const r of rows) {
    if (!(r.price > 0)) continue;
    if (!by.has(r.symbol)) by.set(r.symbol, []);
    by.get(r.symbol).push(r);
  }
  const out = [];
  for (const [symbol, list] of by) {
    const tabs = new Set(list.map((r) => r.tab));
    if (tabs.size < 2) continue;
    const lo = Math.min(...list.map((r) => r.price));
    const hi = Math.max(...list.map((r) => r.price));
    if (hi / lo - 1 > tol) out.push({ symbol, spread: hi / lo - 1, readings: list.map((r) => ({ tab: r.tab, price: r.price, header: r.header })) });
  }
  return out.sort((a, b) => b.spread - a.spread);
}

// ---------------------------------------------------------------- the crawl (browser part)

/** Runs inside the page: coloured figures, and ticker rows with a price column. */
function inPage() {
  const coloured = [];
  for (const el of document.querySelectorAll(".text-up, .text-down")) {
    if (el.closest("[hidden], details:not([open]) > :not(summary)")) continue;
    // Only the element's own figure: skip containers whose text comes from several children.
    if (el.children.length > 1) continue;
    const text = el.textContent ?? "";
    if (text.length > 24) continue;
    // Where it sits: the nearest section's heading, so a finding can be traced to its card.
    const sec = el.closest("section, [id]");
    const where = (sec?.querySelector("h2, h3")?.textContent ?? sec?.id ?? "").trim().slice(0, 60);
    coloured.push({ tone: el.classList.contains("text-up") ? "up" : "down", text, where });
  }
  const prices = [];
  for (const table of document.querySelectorAll("table")) {
    const heads = [...table.querySelectorAll("thead th")].map((th) => (th.textContent ?? "").replace(/[▲▼↑↓]/g, "").trim());
    const col = heads.findIndex((h) => /^(price|last|last price|close|last close|price now|entry ref)\b/i.test(h));
    if (col < 0) continue;
    for (const tr of table.querySelectorAll("tbody tr")) {
      // The ticker: a market-page link ("Open AAPL's page"), else a first cell that is a bare symbol.
      const link = tr.querySelector('a[title^="Open "]');
      const first = (tr.children[0]?.textContent ?? "").trim();
      const symbol = link ? (/^Open (.+)'s page$/.exec(link.getAttribute("title") ?? "")?.[1] ?? (link.textContent ?? "").trim()) : /^[A-Z][A-Z0-9.=^-]{0,11}$/.test(first) ? first : null;
      const cell = tr.children[col];
      if (!symbol || !cell) continue;
      prices.push({ symbol, text: (cell.textContent ?? "").trim(), header: heads[col] });
    }
  }
  return { text: document.body.innerText, coloured, prices };
}

function arg(name, dflt) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
}

async function main() {
  const { chromium } = await import("playwright");
  const { NAV } = await import("../src/lib/nav.ts");
  const base = arg("base", "https://pulse-desk-kappa-two.vercel.app").replace(/\/$/, "");
  const want = arg("tabs", "");
  const tabs = NAV.flatMap((g) => g.items.map((i) => i.id)).filter((id) => !want || want.split(",").includes(id));
  const widths = arg("widths", "1440,375").split(",").map(Number);
  const wait = Number(arg("wait", "9000"));
  const outFile = arg("out", "");
  // Playwright's own browser when installed, else the machine's Chrome (no download).
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: "chrome" }));
  const report = { base, at: new Date().toISOString(), tabs: {}, crossTab: [] };
  const priceRows = [];
  let failures = 0;
  try {
    for (const width of widths) {
      const ctx = await browser.newContext({ viewport: { width, height: width < 768 ? 812 : 900 }, isMobile: width < 768 });
      const page = await ctx.newPage();
      for (const tab of tabs) {
        const url = `${base}/?tab=${tab}`;
        const entry = { url, width, broken: [], colour: [], error: null };
        try {
          await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
          await page.waitForTimeout(wait);
          const got = await page.evaluate(inPage);
          entry.broken = brokenFigures(got.text);
          entry.colour = got.coloured.map((c) => { const m = signColourMismatch(c.tone, c.text); return m ? `${m}${c.where ? ` [${c.where}]` : ""}` : null; }).filter(Boolean);
          if (width >= 768) for (const p of got.prices) priceRows.push({ tab, symbol: p.symbol, price: priceOf(p.text), header: p.header });
        } catch (e) {
          entry.error = String(e?.message ?? e).slice(0, 200);
        }
        failures += entry.broken.length + entry.colour.length;
        (report.tabs[tab] ??= []).push(entry);
        console.log(`${String(width).padStart(4)} ${tab.padEnd(12)} broken ${entry.broken.length} colour ${entry.colour.length}${entry.error ? ` ERROR ${entry.error}` : ""}`);
        for (const b of entry.broken.slice(0, 5)) console.log(`       ${b.id}: ${b.context}`);
        for (const c of entry.colour.slice(0, 5)) console.log(`       colour: ${c}`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  report.prices = priceRows;
  report.crossTab = crossTabDisagreements(priceRows);
  console.log(`price readings ${priceRows.length}; symbols written differently across tabs: ${report.crossTab.length}`);
  for (const d of report.crossTab.slice(0, 15)) console.log(`  ${d.symbol} ${(d.spread * 100).toFixed(2)}%: ${d.readings.map((r) => `${r.tab} ${r.price} (${r.header})`).join("; ")}`);
  if (outFile) writeFileSync(outFile, JSON.stringify(report, null, 1));
  process.exitCode = failures ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
