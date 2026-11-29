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
