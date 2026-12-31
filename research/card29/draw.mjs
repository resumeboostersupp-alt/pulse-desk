// card29: the ten evenings as a reader gets them, and the count of words, with the one list off (old) and on.
//   node research/card29/draw.mjs <folder>    writes read.txt (the first look, for the readers), old.txt, counts.json and one drawn page each
import { mkdirSync, writeFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
const R = process.cwd(), out = process.argv[2];
const { tsxImports } = await import(`${R}/src/lib/test-tsx.ts`);
tsxImports();
const { BetCardsPart } = await import(`${R}/src/components/bet-cards.tsx`), { DAYS, NOW } = await import("./days.mjs"), { nextLook } = await import(`${R}/src/lib/card3/empty.ts`);
const lines = (html) => html.replace(/<details[^>]*><summary/g, "\n(closed, tap to open) <summary").replace(/<\/dt>/g, ": ").replace(/<(li|p|div|dl|ul|button|h\d|label)\b|<span class="(?:block|flex)/g, "\n$&").replace(/<span class="[^"]*" data-soon|<span class="text-muted"/g, "\n$&").replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/›/g, "").split("\n").map((x) => x.replace(/\s+/g, " ").replace(/ ([:,.])/g, "$1").trim()).filter(Boolean).join("\n");
const words = (t) => t.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
/** The first look a reader gets: with one card, to the end of its four lines. Else what firstLook() gives. */
const toRead = (html, cards, rows) => (cards === 1 && rows < 2 ? html.slice(0, html.indexOf("</dl>", html.indexOf('data-bet-card="'))) : firstLook(html, true, cards, rows));
/** The part from its title to the place where all five answers have been read. Old: the last card's "How much". On: the end of the list; one card: its "How much" too. */
function firstLook(html, on, cards, rows) {
  if (!cards) { const at = html.indexOf('data-bet-cards-none=""'), end = html.indexOf("</summary>", at); return on && end > 0 && end < html.indexOf("Your budget", at) ? html.slice(0, end) : html.slice(0, html.indexOf("</div>", at)); }
  if (on && rows > 1) return html.slice(0, html.indexOf('role="group"')).replace(/<div[^>]*$/, "");
  const last = html.lastIndexOf('data-bet-card="' + (html.includes('data-bet-card="BET"') && html.lastIndexOf('data-bet-card="BET"') > html.lastIndexOf('data-bet-card="PRACTICE') ? "BET" : "PRACTICE")), at = html.indexOf("How much</dt>", last);
  return html.slice(0, html.indexOf("</dd>", at));
}
mkdirSync(out, { recursive: true });
const read = [], old = [], counts = [];
for (const d of DAYS) {
  const n = d.view.cards.filter((c) => !d.venue || c.venue === d.venue).length, draw = (view) => renderToStaticMarkup(h(BetCardsPart, { view, venue: d.venue, now: NOW }));
  const before = draw(d.view), after = draw({ ...d.view, look: { now: new Date(NOW).toISOString(), when: nextLook(d.view.ats, NOW) } }), rows = (after.match(/<li><a /g) ?? []).length;
  const a = lines(firstLook(before, false, n, 0)), b = lines(firstLook(after, true, n, rows)), top = `===== PAGE ${d.n}${d.venue ? " (the Kalshi page)" : ""} =====`;
  read.push(`${top}\n${lines(toRead(after, n, rows))}`); old.push(`${top}\n${a}`);
  counts.push({ page: d.n, cards: n, before: words(a), after: words(b), secondsBefore: Math.round(words(a) * 0.3), secondsAfter: Math.round(words(b) * 0.3) });
  writeFileSync(`${out}/before-${d.n}.html`, before); writeFileSync(`${out}/after-${d.n}.html`, after);
}
writeFileSync(`${out}/read.txt`, read.join("\n\n\n")); writeFileSync(`${out}/old.txt`, old.join("\n\n\n")); writeFileSync(`${out}/counts.json`, JSON.stringify(counts));
console.table(counts);
