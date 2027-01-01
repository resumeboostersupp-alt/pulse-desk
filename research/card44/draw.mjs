// card44: the list with one card open, and the record, as plain text for a reader who sees nothing else. Made-up cards.
//   node research/card44/draw.mjs <folder>
import { mkdirSync, writeFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
const R = process.cwd(), out = process.argv[2];
const { tsxImports } = await import(`${R}/src/lib/test-tsx.ts`);
tsxImports();
const { CardRecord, OldCard, OldCards } = await import(`${R}/src/components/past-cards.tsx`), { fourOld, NOW, waiting } = await import(`${R}/src/lib/card44/made-up.ts`), W = await import(`${R}/src/lib/card44/words.ts`);
const text = (html) => html.replace(/<(p|div|dl|section|summary|ul|li|h\d|span class="block)/g, "\n$&").replace(/<dt/g, "\n$&").replace(/<\/dt>/g, ": ").replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/›/g, "").split("\n").map((x) => x.replace(/\s+/g, " ").replace(/ ([:,.])/g, "$1").trim()).filter(Boolean).join("\n");
const o = fourOld(), draw = (c, p) => text(renderToStaticMarkup(h(c, p)));
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/read.txt`, [`== ${W.FIND_TITLE} ==`, W.FIND_ABOUT, "[Kind: All kinds]  [Day it was first shown]", draw(OldCards, { rows: [o.weather, o.coin, o.nba, o.hockey], now: NOW, filtered: false }), "", "-- the Bitcoin card of the list, opened --", draw(OldCard, { card: o.coin, now: NOW }), "", `== ${W.RECORD_TITLE} ==`, draw(CardRecord, { lines: waiting() })].join("\n"));
