# kpm157 and kpm159: what to bet on, and the record of what was shown

31 December 2026. Register: 2026-12-31-kpm159-bet-card-rule, 2026-12-31-kpm159-practice-cards-forward, 2026-12-31-kpm157-shown-buys-forward.
No ending of any bet was read. What the owner gains: one plain list of what to pick, the most to pay and how much, and a record that later says
whether it was worth it.

## 1. Which kinds may have a card

Read in the running entries' own words. The words are quoted in the rule entry.

| Kind | Card? | Why |
|---|---|---|
| NHL, winning by how much, before the start | Yes, practice | algo29 lets our chance stand beside the bet, "untested" |
| NHL winner and NHL total, during the game | Yes, practice | the same |
| Weather, our chance and its challengers | No | "Shown nowhere"; "Shown nowhere as a bet" |
| Player props, our chance and the shape | No | the same |
| NFL winner | No | its picks failed on past seasons: "no pick of that kind is shown" |
| NFL total during the game | No | it starts from the same model, which may not be shown "with a stake size" |
| Other NHL kinds | No | they failed on past games |
| BUYs already on the boards | No amount | bets5: "the page never sizes anything" |
| Leans in Best bets | No amount | "names no order or size" |
| Coins | Not yet | no chance of our own; opens by its own entry |

The cards need algo29's two switches (record, show). At 00:30 UTC on 31 December the site did not know algo29's route yet, so there is no chance of
ours to make a card from until that is deployed and on.

## 2. How a card is made

`src/lib/kpm157/card.ts`; every figure is in `kinds.ts` and held to the entry by a test.
- **Pay up to:** the highest whole cent at which the bad end of our range still leaves 2 cents after the fee.
- **How much:** a quarter of the Kelly amount from that same bad end. At most 5% a bet (1% at 20 cents or less), 5% a game, 15% a day.
- **One card a game**, the one with the most room. A card keeps the amount of its first showing.
- **BET** needs a pass written in by a new entry. None exists, so real money reads $0.
- A second program (`card-b.ts`) works out the limit and the amount on its own. Both agree in 4,000 made-up cases. It first found that the order's cost left
  out the dearer of the two fees the rule names; mended.

## 3. Adding a kind

A builder with a new chance adds a line to `OPEN` in `kinds.ts` (range, part), turns each question into a `CardIn` as `questions.ts` does, and
registers an entry that allows the card and judges it. The card maker, the words and the record need no change.

## 4. The reading test

Made-up closed cards, four questions each: what, how much, the most to pay, what can be lost. The readers were fresh AI readers, not people.
- First ten: ten of ten right on all four. Before it, a NO pick was made to say how often "this pick is right", and a named side on Polymarket got its own
  question. After it, a card during a game was made to say on its face that a new score ends it.
- Ten new ones: ten of ten. The reader found that a PASS card still showed an old price under its own limit. A PASS card now says "Nothing now".
- Four PASS and DONE cards with the new words: four of four. After it, two things the reader missed were added and not read again: the earlier practice
  amount, and "The pick was right" in place of "Right".

## 5. The record

Table `bet_shown` (migration 0399): each BUY, card and lean below Best bets' first 20, at its first showing, with the first price stored 1 to 60 minutes
later. No result is in it. At most 200 rows a day, about 12 MB a month at the very most and 1 to 3 MB expected; kept until 90 days after 1 July 2027.
Eight parts are judged once on 1 July 2027. Weather, props and NFL rows are written and counted, not judged: other tests hold them longer.
`rowsForMap` hands the rows to kpm151's map, and gives nothing until a kind's day has come and its judge has spoken.

## 6. Routes

`/api/jobs?mode=bet-cards` counts by kind and why the others have none; `bet-cards-make&dry=1` works it out and writes nothing;
`bet-cards-on`, `bet-cards-off`. The step runs after the BUY job, twice an hour.

## Changelog lines

- feature: "What to bet on" sits at the top of the Kalshi, Polymarket, Both and Best bets pages: what to pick, the most to pay, how much and why, in four short lines.
- feature: No kind of card has passed its test, so every amount is out of a made-up $100 and real money reads $0. Hockey is the first kind; most days show few cards or none.
- feature: "Big payouts" lists the cards that pay three times their cost or more, and says how often each is expected to lose.
- data: Every BUY and every card is now written down exactly as shown, with the first price a reader could have had later. It is judged once, on July 1, 2027.
