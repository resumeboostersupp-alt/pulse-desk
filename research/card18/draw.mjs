// card18: the pages of the reading test, from made-up cards, as the page's own component draws them.  node research/card18/draw.mjs
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cardOf } from "../../src/lib/kpm157/card.ts";
import { madeUp, T0 } from "../../src/lib/kpm157/made-up.ts";
import { tsxImports } from "../../src/lib/test-tsx.ts";
tsxImports();
const { BetCardsPart, CardMore } = await import("../../src/components/bet-cards.tsx");
const words = (html) => html.replace(/<div class="grid w-fit[\s\S]*?<\/div>/g, (m) => `\n[a small picture: ${[...m.matchAll(/<span class="([^"]*)"/g)].map((x) => (/ bg-muted/.test(x[1]) ? "■" : "□")).join("")}]\n`).replace(/<summary/g, "\n(closed, tap to open) <summary").replace(/<\/dt>/g, ": ").replace(/<(li|p|div|dl|ul|button|h\d|label)\b/g, "\n<$1").replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/›/g, "").split("\n").map((x) => x.replace(/\s+/g, " ").replace(/ ([:,.])/g, "$1").trim()).filter(Boolean).join("\n");
const make = (o) => { const r = cardOf(madeUp(o), T0); if (!("card" in r)) throw new Error(r.why); return r.card; };
const hockey = make(), nba = make({ kind: "nba-winner", id: "MADE-UP-3", eventKey: "NBA|3", event: "Kites at Lynx", what: { yes: "Will the Lynx beat the Kites?", no: "Will the Lynx beat the Kites?" }, chance: 0.44, low: 0.36, high: 0.52, bid: 0.27, ask: 0.29 });
const view = (cards) => ({ winter: true, at: new Date(T0).toISOString(), cards, past: [], why: "", when: "", soFar: { cards: 3, games: 3, over: 1 }, nbaSoFar: { cards: 2, games: 2, over: 0 } });
const page = (cards) => words(renderToStaticMarkup(h(BetCardsPart, { view: view(cards), now: T0 }))), more = (c) => words(renderToStaticMarkup(h(CardMore, { card: c, view: view([c]), mine: null, now: T0 })));
console.log(`===== PAGE 1 =====\n${page([hockey, nba])}\n\n===== PAGE 2: the reader opened "Show me more" on the hockey card =====\n${more(hockey)}\n\n===== PAGE 3: the reader opened "Show me more" on the NBA card =====\n${more(nba)}`);
