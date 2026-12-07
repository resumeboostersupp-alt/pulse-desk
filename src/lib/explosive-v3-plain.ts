// The plain answer the Explosive tab leads with (owner 2026-12-07: "is the price of a stock or asset going to go down
// or up", in everyday words, with how far to trust it). Every figure is read from src/lib/explosive-v3-results.ts and
// src/lib/breakout-results.ts; nothing here is typed in. Pure and display only: it decides nothing.
import { explosiveV3Results as R } from "./explosive-v3-results.ts";
import { breakoutResults } from "./breakout-results.ts";
import { A_WORDS, D_WORDS, R_WORDS, type AId, type AssetFlags, type AssetGroup } from "./explosive-v3.ts";

export type Trust = "passed" | "no edge" | "untested";
export const TRUST_WORDS: Record<Trust, string> = {
  passed: "passed a registered test",
  "no edge": "tested, no edge",
  untested: "untested",
};
export type Answer = { lead: string; trust: Trust; detail: string };

const in100 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${Math.round(x * 100)} in 100`);
const in100p = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? "–" : `${(Math.round(x * 1000) / 10).toString()} in 100`);

/** The stock lists: can they tell up from down? */
export function stockAnswer(): Answer {
  const t = R.targets.find((x) => x.target === "UP25_10");
  const d = R.downside;
  const tried = d.candidates.map((c) => D_WORDS[c.id].name.toLowerCase()).join(", ");
  const v3Passed = t?.verdict === "PASSED";
  const lead =
    d.verdict === "PASSED"
      ? "A tested filter separates the risers from the fallers on this list; see below."
      : "These lists cannot tell you whether a stock will go up or down. They find stocks likely to move a lot, either way.";
  const detail = t
    ? `On ${t.months} held-out months, of the 20 stocks ranked highest each time ${v3Passed ? "by v3" : "by v1"}, ${in100(v3Passed ? t.top20.v3 : t.top20.v1)} rose 25% within two weeks and ${in100(v3Passed ? t.top20.v3Down : t.top20.v1Down)} fell 25% (any stock: ${in100(t.top20.base)} and ${in100(t.top20.baseDown)}). ${d.verdict === "PASSED" ? "" : `No filter we tested (${tried}) separated the risers from the fallers.`}`
    : "No results file.";
  return { lead, trust: d.verdict === "PASSED" ? "passed" : "no edge", detail: detail.trim() };
}

/** Coins: which reading passed, and what it says about direction. */
export function coinAnswer(): Answer {
  const up = R.assets.tests.filter((x) => x.group === "coins" && x.side === "UP" && x.verdict === "PASSED");
  const dir = R.assets.tests.filter((x) => x.group === "coins" && x.side === "DIRECTION" && x.verdict === "PASSED");
  if (!up.length && !dir.length) return { lead: "For coins nothing we tested can tell you up or down: after every signal, coins rose about as often as any coin.", trust: "no edge", detail: "" };
  const parts = up.map((x) => `${A_WORDS[x.id].name.toLowerCase()}: on the held-out months coins showing it rose ${movedWords("coin")} ${in100p(x.judge.flaggedUp)} times against ${in100p(x.judge.unflaggedUp)} for other coins, and fell as far ${in100p(x.judge.flaggedDown)} against ${in100p(x.judge.unflaggedDown)}`);
  const lead = dir.length
    ? `For coins, one reading points up and passed both tests: ${A_WORDS[dir[0].id].name.toLowerCase()}.`
    : `For coins, one reading passed: ${up.map((x) => A_WORDS[x.id].name.toLowerCase()).join(", ")} came before more sharp rises. Whether it also means fewer falls is not proven.`;
  return { lead, trust: "passed", detail: `${parts.join("; ")}. ${dir.length ? "" : "The test of rises against falls did not hold on the earlier years, so read it as 'more likely to jump', not 'will go up'."}`.trim() };
}

/** Futures: nothing new passed; the trend template (2026-12-05) is the one tested rule. */
export function futuresAnswer(): Answer {
  const up = R.assets.tests.filter((x) => x.group === "futures" && x.verdict === "PASSED");
  const tt = breakoutResults.classes.futures?.rules.find((x) => x.id === "trendTemplate");
  const ttPassed = tt?.verdict === "PASS";
  if (up.length) return { lead: `For futures, ${up.map((x) => A_WORDS[x.id].name.toLowerCase()).join(", ")} passed.`, trust: "passed", detail: "" };
  return {
    lead: `For commodities, currencies, stock-index and rate futures, none of this round's signals can tell you up or down.${ttPassed ? " The one tested rule is the trend template: futures showing it rose sharply more often than others." : ""}`,
    trust: ttPassed ? "passed" : "no edge",
    detail: "Leading the class, pulling ahead faster, speeding up, coiled tight, higher lows under a ceiling, the year's big winner, several things abnormal at once: after each, futures rose about as often as any future.",
  };
}

function movedWords(g: AssetGroup): string {
  return g === "coin" ? "25% within 10 days" : g === "commodity" ? "7% within 10 sessions" : g === "index" ? "5% within 10 sessions" : "two usual 10-session moves";
}

/** The verdict word of one coin/futures reading, for its hover. */
export function readingTrust(id: AId, group: AssetGroup): Trust {
  const gk = group === "coin" ? "coins" : "futures";
  const t = R.assets.tests.filter((x) => x.id === id && x.group === gk);
  if (!t.length) return "untested";
  return t.some((x) => x.verdict === "PASSED") ? "passed" : "no edge";
}

/** One coin or future's row answer: the plain word, how far to trust it and why. */
export function assetRowAnswer(group: AssetGroup, flags: AssetFlags | null, trendTemplate: boolean | null, notListed = false): { word: string; tone: "up" | "muted"; trust: Trust; why: string } {
  const on = flags ? (Object.keys(flags) as AId[]).filter((k) => flags[k] === true) : [];
  const passedOn = on.filter((k) => readingTrust(k, group) === "passed");
  if (passedOn.length) {
    const x = R.assets.tests.find((t) => t.id === passedOn[0] && t.group === (group === "coin" ? "coins" : "futures") && t.side === "UP");
    return {
      word: "Bigger jump odds",
      tone: "up",
      trust: "passed",
      why: `${A_WORDS[passedOn[0]].name} is on. In held-out tests ${group === "coin" ? "coins" : "markets"} like this rose ${movedWords(group)} ${in100p(x?.judge.flaggedUp)} times against ${in100p(x?.judge.unflaggedUp)}; they fell as far ${in100p(x?.judge.flaggedDown)} against ${in100p(x?.judge.unflaggedDown)}. More likely to jump, not proven to go up.`,
    };
  }
  if (trendTemplate === true) return { word: "Bigger rise odds", tone: "up", trust: "passed", why: "Trend template at the last close: passed its history test (2026-12-05-breakout-rules-history). Not a promise." };
  const words = on.map((k) => A_WORDS[k].name.toLowerCase());
  return {
    word: "Can't tell",
    tone: "muted",
    trust: flags ? "no edge" : "untested",
    why: on.length
      ? `On now: ${words.join(", ")}. Tested, no edge: after these, ${group === "coin" ? "coins" : "futures"} rose about as often as others.`
      : flags
        ? "None of the tested readings is on, and the ones that are tested found no edge."
        : notListed
          ? "Not on the readings list (spot currency pairs and small coins are not read; currency futures and 28 coins are). Nothing tested says which way."
          : "Not read yet: the readings are taken after each close.",
  };
}

/** R-ingredient trust for the stock table: carried and used by v3, or not. */
export function stockReadingTrust(id: keyof typeof R_WORDS): Trust {
  const ing = R.ingredients.find((x) => x.id === id);
  if (!ing) return "untested";
  return R.targets.some((t) => t.verdict === "PASSED" && t.uses.includes(id)) ? "passed" : "no edge";
}
