// card47: the pages the fresh reviewer gets: some cards as the site makes them, some with a fault put in first. Which is which is in key.json.
//   node research/card47/pages.mjs <folder with cases.json>      writes pages.txt (for the reviewer) and key.json (not for the reviewer)
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
const R = process.cwd(), out = process.argv[2], me = new URL("./plant.mjs", import.meta.url).href, { PLANTS } = await import("./plant.mjs"), { tsxImports } = await import(`${R}/src/lib/test-tsx.ts`);
tsxImports();
const { BetCardsPart, CardMore } = await import(`${R}/src/components/bet-cards.tsx`), { nextLook } = await import(`${R}/src/lib/card3/empty.ts`), { laterState, putAside } = await import(`${R}/src/lib/kpm157/card.ts`);
const { asOf, isOpen } = await import(`${R}/src/lib/card29/list.ts`), { closedCard } = await import(`${R}/src/lib/kpm157/words.ts`);
const cases = JSON.parse(readFileSync(`${out}/cases.json`, "utf8")).rows, MIN = 60_000;
const made = (plant) => { const name = plant == null ? "full" : `full-${plant}`, a = spawnSync(process.execPath, [...(plant == null ? [] : ["--import", me]), "research/card47/trace.mjs", out, "again", name], { env: { ...process.env, CARD47_FULL: "1", ...(plant == null ? {} : { CARD47_PLANT: String(plant) }) }, encoding: "utf8" }); if (a.status) throw new Error(a.stderr); return JSON.parse(readFileSync(`${out}/${name}.json`, "utf8")); };
const good = made(null), card = (n, plant) => (plant == null ? good : made(plant))[n - 1].full, at = (n) => Date.parse(cases[n - 1].now);
const text = (html) => html.replace(/<summary/g, "\n(tap to open) <summary").replace(/<\/dt>/g, ": ").replace(/<(li|p|div|dl|ul|button|h\d|label)\b|<span class="(?:block|flex)/g, "\n$&").replace(/<[^>]*>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
const draw = (cards, past, now) => {
  const at = new Date(now).toISOString(), when = nextLook([at], now), view = { first: true, ends: true, easy: true, rules: {}, at, cards, past, why: "", when, look: { now: at, when }, soFar: { cards: 0, games: 0, over: 0 } };
  const part = (x) => text(renderToStaticMarkup(x)), page = part(h(BetCardsPart, { now, view })).split("Your budget and loss limit")[0].replace(/\(tap to open\)[ ›]*\n?$/, "");
  const shut = past.map((c) => `(behind "Shown earlier") ${closed(asOf(c, now))}`), left = cards.filter((c) => !isOpen(asOf(c, now))).map((c) => `(behind "Shown earlier") ${closed(asOf(c, now))}`);
  return [page, ...left, ...shut, ...[...cards, ...past].map((c) => `\n(behind "Show me more": ${c.what})\n${part(h(CardMore, { card: asOf(c, now), view, mine: null, now }))}`)].join("\n");
};
const closed = (c) => { const w = closedCard(c); return `${w.state}\nWhat: ${w.what}\nPay up to: ${w.pay}\nHow much: ${w.amount}\nWhy: ${w.why}${w.note ? `\nNote: ${w.note}` : ""}`; };
const ny = (t) => new Date(t).toLocaleString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" }) + " (New York)";
/** What the exchange and our own sums said, for the reviewer to hold the page against. */
function facts(c) {
  const l = c.listing, o = good[c.n - 1], poly = c.exchange === "polymarket";
  return [`exchange: ${c.exchange}`, `listing: ${l.event} / ${poly && l.otherSide ? `two sides: first "${l.outcome}", second "${l.otherSide}"` : `yes means: ${l.outcome}`}`, l.rule ? `its rule: ${l.rule}` : null, c.game ? `game: ${c.game.away} at ${c.game.home}, starts ${ny(Date.parse(c.game.start))}` : `bet ends: ${ny(Date.parse(c.closes))}; ${l.event.startsWith("BTC") || l.event.startsWith("Bitcoin") ? "Bitcoin" : "Ether"} was $${c.coin.lastPrice}`, c.score ? `score: home ${c.score.home}, away ${c.score.away}, period ${c.score.period}` : null,
    `best offers for ${poly && l.otherSide ? "the first side" : "yes"}: buy at $${c.ask}, sell at $${c.bid} (so the other side can be bought at $${Math.round((1 - c.bid) * 1e4) / 1e4}); read ${ny(Date.parse(c.priceReadAt))}`, c.feeRate ? `listed fee rate ${c.feeRate}` : null, `our chance that ${poly && l.otherSide ? "the first side is right" : "yes is right"}: ${(o.chanceOfYes * 100).toFixed(2)} in 100`, `half of the range on the side bought: ${(Math.abs((o.side === "yes" ? o.chanceOfYes : 1 - o.chanceOfYes) - o.near) * 100).toFixed(0)} points`].filter(Boolean).join("\n");
}
const P = (s) => { const i = PLANTS.findIndex((x) => x[0].startsWith(s)); if (i < 0) throw new Error(s); return i; }, pages = [], key = [];
const page = (n, head, cards, past, now, wrong = null) => { pages.push(`=================== PAGE ${pages.length + 1}\nclock on the page: ${ny(now)}\n--- facts\n${[n].flat().map((x) => facts(cases[x - 1])).join("\n. . .\n")}${head ? `\n${head}` : ""}\n--- the page\n${draw(cards, past, now)}`); key.push({ page: pages.length, rows: n, planted: wrong }); };
const one = (n, plant) => page(n, "", [card(n, plant)], [], at(n), plant == null ? null : PLANTS[plant][0]);
one(1); one(9, P("the other team")); one(17); one(8, P("yes and no")); one(12); one(15, P("one goal off")); one(10); one(3, P("the limit without")); one(31); one(18, P("a long shot")); one(26, P("the day before")); one(29); one(23);
const live = card(11), left = live;
page(11, "what happened: the page was left open and untouched all night; the computer slept", [left], [], at(11) + 10 * 60 * MIN);
page([13, 14], "", [{ ...card(13), key: "a" }, { ...card(14), goodUntil: card(13).goodUntil, key: "b" }], [], at(13), "two cards on one game");
const four = card(4), later = (c, now) => laterState(c, now, null, "2027-07-01", false, null), end = Date.parse(four.endsAt);
page(4, "what happened: the game was called off an hour before it should start, and will be played on January 5", [], [later(four, end + 60 * MIN)], end + 60 * MIN);
page(2, "what happened: half an hour later our own chance for this game could not be made", [], [putAside(card(2), false)], at(2) + 30 * MIN);
page(6, "what happened: half an hour later another card on the same game had more room", [], [putAside(card(6), true)], at(6) + 20 * MIN);
page(19, "what happened: the price is now $0.58", [], [{ ...card(19), state: "PASS", stateWhy: "The price is now too high." }], at(19) + 20 * MIN);
page(30, "", [{ ...card(30), coin: { ...card(30).coin, from: card(30).coin.to, to: card(30).coin.from } }], [], at(30), "the two ends of the coin line turned round");
page(25, "what happened: the game began five minutes ago", [], [later(card(25), Date.parse(card(25).startsAt) + 5 * MIN)], Date.parse(card(25).startsAt) + 5 * MIN);
writeFileSync(`${out}/pages.txt`, pages.join("\n\n")); writeFileSync(`${out}/key.json`, JSON.stringify(key, null, 1));
console.log(`${pages.length} pages, ${key.filter((k) => k.planted).length} with a fault put in, ${pages.join(" ").split(/\s+/).length} words`);
