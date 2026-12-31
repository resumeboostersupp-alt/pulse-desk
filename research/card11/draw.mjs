// card11: the ten days as a reader gets them: the words of the closed page in their order, cards shown earlier opened below it.
//   node research/card11/draw.mjs <folder> [coin word]      writes page-1.txt .. page-10.txt, all.txt and counts.json
import { writeFileSync, mkdirSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
const R = process.cwd(), out = process.argv[2];
if (process.argv[3]) globalThis.CARD11_COINS = process.argv[3];
const { tsxImports } = await import(`${R}/src/lib/test-tsx.ts`);
tsxImports();
const { BetCard, BetCardsPart } = await import(`${R}/src/components/bet-cards.tsx`), { DAYS, NOW } = await import("./days.mjs");
const lines = (html) => html.replace(/<summary/g, "\n(closed, tap to open) <summary").replace(/<details[^>]*><summary/g, "<summary").replace(/(<\/dt>)/g, ": ").replace(/<(li|p|div|dl|ul|button|h\d|label)\b/g, "\n<$1").replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/›/g, "").split("\n").map((x) => x.replace(/\s+/g, " ").replace(/ ([:,.])/g, "$1").trim()).filter(Boolean).join("\n");
const words = (t) => t.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
mkdirSync(out, { recursive: true });
const all = [], counts = [];
for (const d of DAYS) {
  const page = lines(renderToStaticMarkup(h(BetCardsPart, { view: d.view, venue: d.venue, now: NOW }))).replace(/\(closed, tap to open\) (?=Your budget)[\s\S]*?(?=\nThis is general)/, "(closed, tap to open) Your budget and loss limit");
  const past = d.view.past.map((c) => lines(renderToStaticMarkup(h(BetCard, { card: c, view: d.view, mine: null, now: NOW }))).replace(/\n\(closed.*$/s, "")).join("\n");
  const text = `${d.venue ? "THE KALSHI PAGE\n" : ""}${page}${past ? `\n\nTHE READER OPENED "SHOWN EARLIER":\n${past}` : ""}${d.board ? `\n\n${d.board}` : ""}`;
  counts.push({ day: d.n, cards: d.view.cards.length, words: words(page) });
  writeFileSync(`${out}/page-${d.n}.txt`, text);
  all.push(`===== PAGE ${d.n} =====\nIt is Thursday, January 10, 7:12 p.m. in New York.\n\n${text}`);
}
writeFileSync(`${out}/all.txt`, all.join("\n\n\n"));
writeFileSync(`${out}/counts.json`, JSON.stringify(counts));
console.log(JSON.stringify(counts));
