// tabs40: headings that moved or were renamed in the code since the site map was last read from rendered pages. A full
// run of scripts/site-map.mjs reads the new names itself; `node scripts/site-map.mjs --moved-only` applies just this list
// to the stored map (no browser, no server), for when a full read cannot be made: a local build with every source refused
// drops the sections that need data, and the live site is not opened in a browser from the builder's machine. Each entry
// names the code that draws the heading now, so a test can check it is still there.
//
// The live check's "missing-section" lines (runs 51549368103 and 51561026746) named these five.

/** @typedef {{ page: string; text: string; level?: 0 | 2 | 3; to?: string; rename?: string; shows?: string; drop?: true; drawnIn: string; drawnAs: string }} Moved */

/** @type {readonly Moved[]} */
export const MOVED = [
  // tabs11 moved the edge table to Proof › Tests (movedView record/edge -> report/edge).
  { page: "record", text: "Do we have an edge? — every test, including the ones that failed", to: "report", drawnIn: "src/components/pm-edge.tsx", drawnAs: 'title="Do we have an edge? — every test, including the ones that failed"' },
  // The Swing tab's Bollinger list is titled "Bollinger bands" (it now holds every list: tightest, broke up or down).
  { page: "swing", text: "Tightest Bollinger bands", rename: "Bollinger bands", shows: "How tight each market's price bands are against its own year.", drawnIn: "src/components/bb-squeeze.tsx", drawnAs: 'title="Bollinger bands"' },
  // Undervalued draws these two as folds (a <summary>), not headings: level 0, which the live check does not expect as a heading.
  { page: "undervalued", text: "How the value score and the verdict are worked out", level: 0, drawnIn: "src/components/undervalued-tab.tsx", drawnAs: '<summary className="cursor-pointer font-medium">How the value score and the verdict are worked out</summary>' },
  { page: "undervalued", text: "What earlier cheap-stock tests found", level: 0, drawnIn: "src/components/undervalued-tab.tsx", drawnAs: "What earlier cheap-stock tests found (" },
  // src21: the coin table lost its Binance columns (Binance refused this site).
  { page: "crypto", text: "Every coin on Coinbase and Binance", rename: "Every coin on Coinbase", drawnIn: "src/components/crypto-board.tsx", drawnAs: ">Every coin on Coinbase</h2>" },
  // The Live tab's lead heading follows the clock (pre-market, intraday, after hours, shut: live-now.tsx); the map was
  // read while the market was shut, so it kept one of four titles that is on the page a few hours a day. Dropped.
  { page: "live", text: "Market shut: what's next", drop: true, drawnIn: "src/components/live-now.tsx", drawnAs: ': "Market shut: what\'s next";' },
];

/** @typedef {{ text: string; level: 0 | 2 | 3; shows?: string }} Section */

/**
 * The map with every MOVED entry applied; an entry whose heading is not on its page is left alone (already applied).
 * @param {Readonly<Record<string, readonly Section[]>>} map
 * @param {readonly Moved[]} [moved]
 * @returns {Record<string, Section[]>}
 */
export function applyMoved(map, moved = MOVED) {
  /** @type {Record<string, Section[]>} */
  const out = Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v.map((/** @type {Section} */ s) => ({ ...s }))]));
  for (const m of moved) {
    const list = out[m.page] ?? [];
    const i = list.findIndex((/** @type {Section} */ s) => s.text === m.text);
    if (i < 0) continue;
    const s = list[i];
    if (m.drop) {
      list.splice(i, 1);
      continue;
    }
    if (m.to) {
      list.splice(i, 1);
      const dest = (out[m.to] ??= []);
      if (!dest.some((/** @type {Section} */ d) => d.text === s.text)) dest.push(s);
      continue;
    }
    if (m.rename) {
      s.text = m.rename;
      if (m.shows) s.shows = m.shows;
    }
    if (m.level !== undefined) {
      s.level = m.level;
      if (m.level !== 2) delete s.shows;
    }
  }
  return out;
}
