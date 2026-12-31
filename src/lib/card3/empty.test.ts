// card3: the empty day in plain words. Every count in a line adds up to the bets looked at, the age is the run's own, and each line
// keeps the rule for easy words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WHY, type Why } from "../kpm157/card.ts";
import { hardWords } from "../kpm157/words.ts";
import { agoWords, lookedWords, nextLook, type Look } from "./empty.ts";

const NOW = Date.parse("2027-01-12T03:23:00Z"), at = "2027-01-12T03:11:00Z";
const look = (none: Look["none"], cards = 0): Look => ({ at, cards, none, checked: cards + Object.values(none).reduce((a, b) => a + b, 0) });
const say = (none: Look["none"], cards = 0) => lookedWords(look(none, cards), "Bitcoin and Ether", NOW);

test("the day this was built for: too dear first, then the largest reason, the rest counted", () => {
  assert.equal(say({ oldPrice: 93, hours: 46, extreme: 20, tooDear: 14, noPrice: 9 }),
    "We checked 182 Bitcoin and Ether bets 12 minutes ago. 14 cost more than we think they are worth, and for 93 our prices were too old. The other 75 failed our other checks.");
  assert.equal(say({ tooDear: 8 }), "We checked 8 Bitcoin and Ether bets 12 minutes ago. All of them cost more than we think they are worth.");
  assert.equal(say({ tooDear: 1 }), "We checked 1 Bitcoin or Ether bet 12 minutes ago. It costs more than we think it is worth.");
  assert.equal(say({ tooDear: 2, hours: 5, wide: 1 }), "We checked 8 Bitcoin and Ether bets 12 minutes ago. 2 cost more than we think they are worth, and 5 end too soon or too late. For 1 nobody offers a fair price.");
  assert.equal(say({ tooDear: 2 }, 1), "We checked 3 Bitcoin and Ether bets 12 minutes ago. 2 cost more than we think they are worth. The card we had is no longer good.");
});

test("whatever the counts, every bet is counted once and every sentence is short and easy", () => {
  const all = Object.keys(WHY) as Why[];
  for (let i = 0; i < 400; i += 1) {
    const none: Look["none"] = {};
    all.forEach((w, k) => { const n = (i * (k + 3) * 7 + k * k) % 11; if (n > 5) none[w] = n * (1 + (i % 9)); });
    const cards = i % 4 === 0 ? i % 3 : 0, l = look(none, cards);
    if (!l.checked) continue;
    const text = lookedWords(l, i % 2 ? "Bitcoin and Ether" : "hockey", NOW), [, ...rest] = text.split(". ");
    const said = rest.join(". ").match(/\d+/g)?.map(Number).reduce((a, b) => a + b, 0) ?? 0;
    if (!text.includes("All of them") && !text.includes("all of them") && l.checked > 1) assert.equal(said + cards, l.checked, text);
    assert.deepEqual(hardWords(text), [], text);
    assert.ok(text.split(". ").length <= 5, text);
  }
});

test("when we look again comes from the runs there were, and an old run promises no time", () => {
  assert.equal(nextLook([at, null], NOW), "We look again at about 10:41 p.m. New York time, and then every half hour.");
  assert.equal(nextLook([at], NOW + 25 * 60_000), "We look again in the next few minutes, and then every half hour.");
  assert.equal(nextLook([at], NOW + 90 * 60_000), "We try again every half hour.");
  assert.equal(nextLook([null], NOW), "We try again every half hour.");
  assert.deepEqual([agoWords(at, Date.parse(at) + 20_000), agoWords(at, Date.parse(at) + 61_000)], ["just now", "1 minute ago"]);
  for (const n of [NOW, NOW + 25 * 60_000, NOW + 90 * 60_000]) assert.deepEqual(hardWords(nextLook([at], n)), []);
});
