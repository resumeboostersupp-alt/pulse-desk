// card33: the pages a reader gets, in words, with the new words off (old) or on.
//   node research/card33/draw.mjs <folder> [old|new]    writes read-<which>.txt and one drawn page each
import { mkdirSync, writeFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
const R = process.cwd(), out = process.argv[2], which = process.argv[3] ?? "new";
const { tsxImports } = await import(`${R}/src/lib/test-tsx.ts`);
tsxImports();
const { BetCard, BetCardsPart, CardMore } = await import(`${R}/src/components/bet-cards.tsx`), { ENDS, OPEN, LIST } = await import("./ends.mjs");
const lines = (html) => html.replace(/<\/dt>/g, ": ").replace(/<(li|p|div|dl|ul|button|h\d|label|section|summary)\b|<span class="(?:block|flex)/g, "\n$&").replace(/<span class="[^"]*" data-soon|<span class="text-muted"/g, "\n$&").replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/›/g, "").split("\n").map((x) => x.replace(/\s+/g, " ").replace(/ ([:,.])/g, "$1").trim()).filter(Boolean).join("\n");
mkdirSync(out, { recursive: true });
const on = (v) => (which === "new" ? { ...v, ends: true } : v), text = [];
for (const p of [...ENDS, OPEN]) {
  const x = { card: p.card, view: on(p.view), mine: null, now: p.now }, html = renderToStaticMarkup(h(BetCard, x)), more = renderToStaticMarkup(h(CardMore, x));
  text.push(`===== PAGE ${p.n} =====\nYOU HEARD: ${p.heard}\nTHE PAGE:\n${lines(html)}\n${lines(more)}`);
  writeFileSync(`${out}/${which}-${p.n}.html`, html.replace(/<\/details>/, `${more}</details>`));
}
const list = renderToStaticMarkup(h(BetCardsPart, { view: on(LIST.view), now: LIST.now }));
writeFileSync(`${out}/${which}-12.html`, list);
text.push(`===== PAGE 12 =====\nTHE PAGE (only its top is shown to you; the two lines at the end are buttons):\n${lines(list.slice(0, list.indexOf("<ul class=\"grid")))}`);
writeFileSync(`${out}/read-${which}.txt`, text.join("\n\n\n"));
