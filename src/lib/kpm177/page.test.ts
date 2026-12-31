// kpm177: the page as a visitor sees it, from made-up rows. Without this round's fields it is the page of before, letter for letter.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { kalshiTerms } from "../bet-terms.ts";
import { sixRows } from "../card20/made-up.ts";
import { tsxImports } from "../test-tsx.ts";
import { pairLine } from "./pair.ts";
import { withPoints } from "./points.ts";

tsxImports();
const { BestBets } = await import("../../components/best-bets.tsx"), { BetTerms } = await import("../../components/bet-terms.tsx");
const draw = (c: unknown, props: Record<string, unknown>) => renderToStaticMarkup(h(c as ComponentType<Record<string, unknown>>, props));

test("Best bets: one line more in the opened row of two bets on two sites, and nothing else", () => {
  const part = sixRows(Date.now()), two = part.rows.filter((r) => r.second);
  assert.equal(two.length, 1);
  const say = pairLine([{ venue: "kalshi", held: undefined }, { venue: "polymarket", held: undefined }]), was = draw(BestBets, { part }), now = draw(BestBets, { part: { ...part, callOffs: { [two[0]!.key]: say } } });
  assert.doesNotMatch(was, /If the event is called off/);
  const added = /<div class="sm:flex sm:gap-2"><dt[^>]*>If the event is called off<\/dt><dd[^>]*>[^<]*<\/dd><\/div>/;
  assert.equal(now.match(/If the event is called off<\/dt>/g)?.length, 1);
  const plain = (s: string) => s.replace(/\d+ min(?:utes?)? ago/g, "ago");
  assert.equal(plain(now.replace(added, "")), plain(was));
});

test("an opened bet: a player who does not play is told, or named as not said", () => {
  const must = "If Ann Example records 20+ points in the Foxes vs Bears game, then the market resolves to Yes.", out = "If the player does not play, the market resolves to No.";
  const show = (second: string) => draw(BetTerms, { venue: "kalshi", closesAt: null, terms: withPoints(kalshiTerms({ rules_primary: must, rules_secondary: second })!, `${must} ${second}`) }).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(show(out), /Someone who does not play “If the player does not play, the market resolves to No\.”/);
  assert.match(show(""), /The rules we hold do not say: .*overtime; a player who does not play\./);
});
