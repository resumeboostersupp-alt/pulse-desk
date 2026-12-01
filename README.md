# Pulse Desk

Scored estimates for markets, weather contracts and NFL games.
Live at https://pulse-desk-kappa-two.vercel.app. A push to `main` deploys it.

Nothing on screen that carries a number is typed by hand. Each figure comes
from a script that can be re-run, and a claim is shown as an edge only when it
beats its own base rate on history it was not built on.

## Run it

```sh
npm install
npm run dev        # http://localhost:8080
npm test
```

## Refresh the scored results

Each command rewrites a generated file under `src/lib/`. Commit and push the
result to publish it.

| Command | What it scores | How often |
| --- | --- | --- |
| `npm run nfl:update` | Box scores, red-zone looks and the projection methods | Weekly, after the games |
| `npm run macro:update` | Saved copy of the macro readings, used when the live source refuses the host | Daily or weekly |
| `npm run backtest` | Pullback, trend break and moving-average states | Monthly |
| `npm run backtest:entry` | Entry-level fill odds for stocks, coins, currencies and futures | Monthly |
| `npm run backtest:trend` | Trend rules in each asset class | Monthly |
| `npm run backtest:macro` | Macro states against sectors | Monthly |
| `npm run backtest:props` | NFL prop model on settled contracts, and against the crowd | Weekly, after `nfl:update` |
| `npm run backtest:crowd` | The crowd on weather contracts, and the station-corrected forecast | Monthly |
| `npm run backtest:screens` | The four stock screens | Monthly |
| `npm run backtest:factors` | Stock-selection rules on the whole universe since 2001. Several minutes; the download is kept in `data/cache` for a day and a half | Monthly |
| `npm run compare:plays` | Six ways of narrowing the twelve-month-winners list, each against the list itself. Seconds, from the saved history | Monthly |
| `npm run compare:fundtrend` | The fund uptrend rule read six ways, with idle money in Treasury bills: is the protection the idea or the setting? Seconds | Monthly |
| `npm run backtest:challenge` | What $1,000 became since 2001 under the winners-list rule, and years to $1,000,000 at each rate. Seconds, from the saved history | Monthly |
| `npm run backtest:french` | Fifteen stock rules on Kenneth French's complete data, failed companies included, over each rule's whole record and since 2001. About a minute | Monthly |
| `npm run backtest:signals` | Eight published non-price stock signals on complete data, to rules registered in `research/register.json` before the data was read. Seconds once the two 25 MB files are cached | Yearly, with each data release |
| `npm run backtest:bets` | Registered test: backing the favourite on about 700 settled bets from each exchange, priced a day before the close. Ten minutes on first run; settled prices are kept in `data/cache` | Monthly |
| `npm run backtest:fundtiming` | Registered test on the nine funds: pullback entry, daily trend check and a trailing stop against the month-end check. Seconds | Monthly |
| `npm run backtest:pullbackrepeat` | The pullback entry, corrected measure, on three samples the first test never read. Seconds | Monthly |
| `npm run backtest:shortsignals` | Registered test: eight short-horizon stock signals on complete data, with a random-choice check. Seconds once the files are cached | Monthly |
| `npm run backtest:bettrend` | Registered test: does a bet's price trend show which way it is wrong? About twenty minutes on first run; what is read is kept in `data/cache` | Monthly |
| `npm run backtest:calibration` | Registered test: do three corrections to the price a day ahead predict better than the price? Thirty minutes on first run; kept in `data/cache`. Then `npm run diagnose:calibration` | Monthly |
| `npm run backtest:shrink` and `npm run backtest:cheapyes` | Two follow-up registered tests on earlier Polymarket bets: a frozen shrink toward 50, and cheap "yes" bets | Monthly |
| `npm run backtest:volume` | Heavy-volume days on the 400 largest stocks over ten years: how often the move held, and what came after. A few minutes; the download is kept in `data/cache` | Monthly |
| `npm run backtest:rotation` | The winners rule on sector, country and asset-class funds, where no failed funds are missing | Monthly |
| `npm run backtest:portfolio` | Five portfolio rules across nine funds, and the risk forecast | Monthly |
| `npm run universe:update` | The list of US stocks worth $1B or more | Monthly |
| `node --experimental-strip-types scripts/compare-vol.mjs` | Which volatility measure the entry levels should use | When changing the measure |

## Where things live

- `src/lib/signals.ts` describes where a price sits against its averages.
- `src/lib/entry.ts` quotes buy levels with a chance of filling.
- `src/lib/btc-estimate.ts` estimates the close of the running 15-minute Bitcoin window.
- `src/lib/nfl-model.ts` projects running backs, receivers and tight ends.
- `src/lib/macro.ts` and `src/lib/trend.ts` hold the rules that were scored.
- `src/lib/live-feed.ts` decodes the streaming quote feed.
- `src/components/desk.tsx` is the screen.

## Adding an idea

Write the rule down first, add it to the matching script, and score it before
it is shown. Do not tune a threshold until a row passes; add a new rule and let
it be scored cold.

If `npm ci` fails in CI after a dependency change, regenerate the lock file
with `npx npm@10 install --package-lock-only`, since CI runs Node 22.
