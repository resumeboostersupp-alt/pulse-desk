// card43: what each answer changes, written down before any of these tests is read. `says`: the entry's own words, copied letter by
// letter (after.test.ts looks them up). `silent`: what the entry does not say. `propose`: our idea for that hole, decided by nobody yet.
// Nothing here runs, opens a kind or changes a card. Pure.
import type { KindId } from "./kinds.ts";

export type Answer = "pass" | "fail" | "few" | "void";
export type After = {
  /** the entry's words, and the entry they stand in */ says: ReadonlyArray<{ entry: string; words: string }>;
  words: string; amount: string; switches: string; who: string;
  silent: string | null; propose: string | null;
};
const BASE = "2026-12-31-kpm159-bet-card-rule", HELD = "2026-12-29-algo20-open-test-contracts-rule";
const ENTRY: Record<KindId, string> = {
  hockey: "2026-12-31-kpm159-practice-cards-forward", coins: "2026-12-31-card1-coin-cards-forward", weather: "2026-12-31-card13-weather-cards-forward", nba: "2026-12-31-card7-nba-cards-forward", lines: "2026-12-31-card2-line-cards-forward",
  buys: "2026-12-31-kpm157-shown-buys-forward", leans: "2026-12-31-kpm157-shown-buys-forward", btc15: "2026-12-31-card5-btc15-after-fees-forward", nfl: "2026-12-31-card8-nfl-before-start-forward", mlb: "2026-12-31-card10-mlb-before-start-forward",
};

/** What the code does by itself on the day, whatever the answer. */
export const JUDGE_DAY: readonly string[] = [
  "The looks step reads each part once and keeps the answer; the Tests page shows it.",
  "Cards of that kind that are over begin to say 'The pick was right.' or 'The pick was wrong.' (kpm157/store.server.ts endings), once all parts of the kind are read.",
  "No open card changes: its state comes from PASSED in kpm157/kinds.ts, which only a commit changes.",
  "Cards on days after the last counted day are still shown and written down, but no test counts them.",
];

const STILL = "None by themselves: the card keeps 'not proven yet' and PRACTICE ONLY.", ZERO = "None: $0 of real money, the same made-up amounts.", NONE = "None.", NOBODY = "Nobody has to act.";
const PASS_SAYS: Partial<Record<KindId, string>> = {
  hockey: "The word BET still needs a new entry.", coins: "The word BET still needs a new entry.", weather: "BET needs a pass here and a new entry.", nba: "BET needs a pass here and a new entry.", lines: "BET needs a pass of its part here and a new entry.",
};
const voided = (id: KindId, kill: string): After => ({
  says: [{ entry: ENTRY[id], words: kill }, { entry: HELD, words: "If a frozen part of the test was changed after it, that test is VOID." }],
  words: STILL, amount: ZERO, switches: NONE, who: "The builder who finds it writes it into that round's audit.",
  silent: "The entry does not say what the page tells a visitor, nor whether cards go on being shown.",
  propose: "The kind goes on as PRACTICE ONLY under a new entry with a new day, which counts only cards first shown after it. The line on the page says that the test was spoiled and why.",
});
const card = (id: "hockey" | "coins" | "weather" | "nba" | "lines", kill: string, fail?: string): Record<Answer, After> => ({
  pass: {
    says: [{ entry: ENTRY[id], words: PASS_SAYS[id]! }, { entry: ENTRY[id], words: "It is no promise and no advice." }, { entry: BASE, words: "has passed and a new entry has put that pass on the list." }],
    words: "After the new entry, new cards of that ONE part say BET in place of PRACTICE ONLY, and 'How much' says that this kind made money in its test and can still lose. A pass over 20 cents opens no long shot, and the other way round.",
    amount: "From the visitor's own budget, typed on their device, by the rule that stands: a quarter of the Kelly amount from the near end; at most 5% a bet (1% a long shot), 5% an event, 15% a day, and their own loss limit. No budget typed: no amount.",
    switches: "One line in PASSED (kpm157/kinds.ts) with the entry's name and day. No route or key can do it.",
    who: "The owner says yes; then a builder registers the entry, alone, and changes that line.",
    silent: "The entry does not ask for the owner's yes, does not say how soon the new entry may follow, and does not say when a kind that says BET must stop saying it.",
    propose: "The new entry names a second test on new cards, with its day, and a stop: back to PRACTICE ONLY if that test does not pass.",
  },
  fail: {
    says: [{ entry: ENTRY[id], words: "Anything else: did not pass." }, ...(fail ? [{ entry: ENTRY[id], words: fail }] : []), { entry: BASE, words: "Everything else. The amount is out of a made-up $100 and real money reads $0." }],
    words: STILL, amount: ZERO, switches: NONE, who: NOBODY,
    silent: "The entry does not say whether cards of a kind that did not pass go on being shown, nor that 'not proven yet' should then read otherwise.",
    propose: "Cards stay, at $0. 'Not proven yet' becomes 'did not pass its test on <day>' on that part's cards. The owner chooses whether to take the kind off the page.",
  },
  few: {
    says: [{ entry: ENTRY[id], words: "Fewer: too few to tell." }],
    words: STILL, amount: ZERO, switches: NONE, who: NOBODY,
    silent: "The entry does not say whether counting goes on. Cards after its last day belong to no test.",
    propose: "A new entry before that last day, for cards first shown after it, with a day by which the count can be reached. The old cards are never added to the new ones.",
  },
  void: voided(id, kill),
});
const record = (id: KindId, o: { pass: string; passWho: string; passSilent: string | null; propose: string | null; passWords: string; else: string; few: string; kill: string; shown: string }): Record<Answer, After> => {
  const still = { words: o.shown, amount: "None: this kind has no amount.", switches: NONE, who: NOBODY };
  return {
    pass: { says: [{ entry: ENTRY[id], words: o.pass }], words: o.passWords, amount: "None. A pass names no amount.", switches: NONE, who: o.passWho, silent: o.passSilent, propose: o.propose },
    fail: { says: [{ entry: ENTRY[id], words: o.else }], ...still, silent: "The entry does not say what follows.", propose: "Nothing changes; the answer stands on the Tests page." },
    few: { says: [{ entry: ENTRY[id], words: o.few }], ...still, silent: "The entry does not say whether counting goes on.", propose: "A new entry for new rows only, or an end: decided when the count is known." },
    void: { ...voided(id, o.kill), ...still, silent: "The entry does not say what the page tells a visitor.", propose: "A new entry for new rows only. The Tests page says that this one was spoiled and why." },
  };
};

export const AFTER: Readonly<Record<KindId, Record<Answer, After>>> = {
  hockey: card("hockey", "A change of a range, limit, cap, unit, bar or day is a new version with a new entry."),
  coins: card("coins", "A change of the range, hours, ages, caps, unit, bar or day is a new version with a new entry."),
  weather: card("weather", "A change of the range, hours, caps, unit, bar or day is a new version with a new entry.", "'Did not pass' then means 'not shown', and a longer record needs a new entry."),
  nba: card("nba", "A change of the range, hours, caps, unit, bar or day is a new version with a new entry."),
  lines: card("lines", "A change of the range, ages, leagues, caps, unit, bar or day is a new version with a new entry."),
  buys: record("buys", { pass: "None beyond counts.", passWho: "The owner, if anything on the boards is to change.", passSilent: "The entry does not say what a pass changes. The older rule of these BUYs says that the page never names an amount for them.", propose: "The BUYs stay as they are. A line beside them may say that this kind made money in its test.", passWords: "None: a BUY keeps its words.", else: "Anything else: did not pass.", few: "Fewer: too few to tell.", kill: "A change of what is written, a unit, a bar or the day is a new entry.", shown: "None: a BUY keeps its words. BUYs are not hidden." }),
  leans: record("leans", { pass: "None beyond counts.", passWho: "The owner, if anything on Best bets is to change.", passSilent: "The entry does not say what a pass changes. The older rule of the leans names no order or size.", propose: "The leans stay as they are. A line beside them may say that this kind made money in its test.", passWords: "None: a lean keeps its words.", else: "Anything else: did not pass.", few: "Fewer: too few to tell.", kill: "A change of what is written, a unit, a bar or the day is a new entry.", shown: "None: a lean keeps its words." }),
  btc15: record("btc15", { pass: "A pass opens nothing by itself: a new entry would have to say so.", passWho: "The owner, then a builder with a new entry.", passSilent: "The entry does not say what a card for so short a bet would look like.", propose: "First a check whether a visitor could act within the minutes that are left.", passWords: "None: there is no card.", else: "Anything else: DID NOT PASS.", few: "Fewer buys or days: TOO FEW TO TELL.", kill: "this record then ends as it stands.", shown: "None: there is no card." }),
  nfl: record("nfl", { pass: "'Better than a plain share, and honest' only.", passWho: "The owner, then a builder with a new entry that names the range, the switch and the money test with its day (2026-12-31-card8-nfl-cards-rule).", passSilent: null, propose: null, passWords: "After that new entry, practice cards of that one bet type. They say PRACTICE ONLY: this test is about our chance, not about money.", else: "Anything else: did not pass.", few: "Fewer: too few to tell.", kill: "A change of the model, a question, a bar, a day or a limit is a new version with a new entry; this record then ends as it stands.", shown: "None: football stays without a card." }),
  mlb: record("mlb", { pass: "'Better than a plain share, and honest' only.", passWho: "The owner, then a builder with a new entry (2026-12-31-card10-mlb-cards-rule). Winning by two runs or more may be opened that way before this day, since it passed on past seasons.", passSilent: null, propose: null, passWords: "None by itself. After a new entry, practice cards of a bet type that also passed on past seasons. They say PRACTICE ONLY.", else: "Anything else: did not pass.", few: "Fewer: too few to tell.", kill: "A change of the model, a question, a bar, a day or a limit is a new version with a new entry; this record then ends as it stands.", shown: "None: baseball stays without a card." }),
};
