// card20: the two pages of the reading test, from made-up rows and cards, as the page's own components draw them, before (old) or after.
//   node research/card20/draw.mjs [old]
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fourCards, GAME_RULE, GAME_TERMS, sixRows } from "../../src/lib/card20/made-up.ts";
import { T0 } from "../../src/lib/kpm157/made-up.ts";
import { tsxImports } from "../../src/lib/test-tsx.ts";
tsxImports();
const { BestBets } = await import("../../src/components/best-bets.tsx");
const { BetCardsPart, CardMore } = await import("../../src/components/bet-cards.tsx");
const { ruleLine } = await import("../../src/lib/card20/rules.ts");
const old = process.argv[2] === "old";
/** Takes out every element the easy reading hides, with all that is in it. */
function visible(html) {
  let out = "", at = 0;
  for (;;) {
    const m = /<(\w+)[^>]*class="[^"]*detail-only[^"]*"[^>]*>/.exec(html.slice(at));
    if (!m) return out + html.slice(at);
    out += html.slice(at, at + m.index);
    const tag = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, "g");
    tag.lastIndex = at + m.index;
    for (let deep = 0, t; (t = tag.exec(html)); ) { deep += t[1] ? -1 : 1; if (!deep) { at = tag.lastIndex; break; } }
  }
}
const words = (html) => visible(html).replace(/<div class="grid w-fit[\s\S]*?<\/div>/g, (m) => `\n[a small picture: ${[...m.matchAll(/<span class="([^"]*)"/g)].map((x) => (/ bg-muted/.test(x[1]) ? "■" : "□")).join("")}]\n`).replace(/<h4/g, "\n\n<h4").replace(/<summary/g, "\n<summary").replace(/<\/dt>/g, ": ").replace(/<(li|p|div|dl|ul|button|h\d|label|section|details)\b|<span class="block/g, "\n$&").replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/›/g, "").split("\n").map((x) => x.replace(/\s+/g, " ").replace(/ ([:,.])/g, "$1").trim()).filter(Boolean).join("\n");
const { easy: _easy, ...plain } = sixRows(Date.now()), part = old ? plain : { ...plain, easy: true };
const drawn = renderToStaticMarkup(h(BestBets, { part })).replace(/<details data-notes="">[\s\S]*?<\/details>/, ""), end = drawn.lastIndexOf("</details>", drawn.indexOf("How this is ranked"));
const list = words(drawn.slice(0, end));
const c = fourCards(), cards = [c.hockey, c.nba, c.coin, c.weather], held = { rule: GAME_RULE, terms: GAME_TERMS };
const rules = { "kalshi|MADE-UP-1": ruleLine("game", "kalshi", held), "polymarket|MADE-UP-2": ruleLine("game", "polymarket", undefined), "kalshi|MADE-UP-3": ruleLine("coin", "kalshi", { rule: "Made up.", terms: null }), "kalshi|MADE-UP-4": ruleLine("weather", "kalshi", { rule: "Made up.", terms: null }) };
const n = (cardsNow, over) => ({ cards: cardsNow, games: cardsNow, over }), view = { ...(old ? {} : { easy: true, rules }), winter: true, know: true, at: new Date(T0).toISOString(), cards, past: [], why: "", when: "", soFar: n(3, 1), nbaSoFar: n(2, 0), coinsSoFar: n(4, 2), wxSoFar: n(5, 3) };
console.log(`===== PAGE 1: a list of bets. Every row is shown opened (its first lines are what is seen before a tap on "Why") =====\n${list}\n\n===== PAGE 2: practice cards. It is Thursday, January 10, 6 PM in New York =====\n${words(renderToStaticMarkup(h(BetCardsPart, { view, now: T0 })))}`);
for (const [name, card] of [["Bears", c.hockey], ["Lynx", c.nba], ["Bitcoin", c.coin], ["Lakeside weather", c.weather]]) console.log(`\n===== PAGE 2, "Show me more" opened on the ${name} card =====\n${words(renderToStaticMarkup(h(CardMore, { card, view, mine: null, now: T0 })))}`);
