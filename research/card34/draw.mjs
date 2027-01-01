// card35: the ten pages as a reader gets them, and the count of words, with the first visit's three sentences off (old) or on.
//   node research/card34/draw.mjs <folder> [old|new]
import { mkdirSync, writeFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
const R = process.cwd(), out = process.argv[2], which = process.argv[3] ?? "new";
const { tsxImports } = await import(`${R}/src/lib/test-tsx.ts`);
tsxImports();
const { BetCardsPart } = await import(`${R}/src/components/bet-cards.tsx`), { READ, NOW } = await import("./pages.mjs");
const lines = (html) => html.replace(/<(\w+) class="[^"]*sr-only[^"]*"[^>]*>[^<]*<\/\1>/g, "").replace(/<details(?![^>]* open)[^>]*><summary/g, "\n(closed, tap to open) <summary").replace(/<\/dt>/g, ": ").replace(/<(li|p|div|dl|ul|button|h\d|label|summary)\b|<span class="(?:block|flex)/g, "\n$&").replace(/<span class="[^"]*" data-soon|<span class="text-muted"/g, "\n$&").replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/›/g, "").split("\n").map((x) => x.replace(/\s+/g, " ").replace(/ ([:,.])/g, "$1").trim()).filter(Boolean).join("\n");
/** What a closed fold holds is not on the page a visitor sees. */
const shut = (html) => html.replace(/(<details(?![^>]* open)[^>]*><summary[\s\S]*?<\/summary>)[\s\S]*?<\/details>/g, "$1</details>");
const words = (t) => t.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
/** To the end of the last open card's four lines, or of the sentence that there is none. */
const top = (html) => { const none = html.indexOf('data-bet-cards-none=""'); return none > 0 ? html.slice(0, html.indexOf("</div>", none)) : html.slice(0, html.indexOf("</dl>", Math.max(html.lastIndexOf('data-bet-card="PRACTICE ONLY"', html.indexOf("Shown earlier") > 0 ? html.indexOf("Shown earlier") : undefined), html.lastIndexOf('data-bet-card="BET"')))); };
mkdirSync(out, { recursive: true });
const text = [], counts = [];
for (const p of READ) {
  const t = lines(top(shut(renderToStaticMarkup(h(BetCardsPart, { view: which === "new" ? { ...p.view, first: true } : p.view, venue: p.venue, now: NOW })))));
  text.push(`===== PAGE ${p.n}${p.venue ? " (the Kalshi page)" : ""} =====\n${p.heard ? `YOU HEARD: ${p.heard}\nTHE PAGE:\n` : ""}${t}`);
  counts.push({ page: p.n, words: words(t) });
}
writeFileSync(`${out}/read-${which}.txt`, text.join("\n\n\n"));
console.table(counts);
