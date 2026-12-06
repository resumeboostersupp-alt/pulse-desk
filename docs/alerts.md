# Alerts

What raises an alert, where it is worked out, and the optional e-mail digest (off by default).

## Events

The collector's `board` step (`src/lib/board.server.ts`, at most every 20 minutes, 15-second budget) writes today's
events into one kv row, `alerts-today`:

- **Board**: a signal on Today's board (one that passed its registered test, see `src/lib/board.ts`) names a stock,
  future or coin. Kalshi contracts are listed on the board but do not alert (they are not on the watchlist). Each
  event is dated by its list's own session or month, so a monthly list alerts once, not every day.
- **Move**: a stock in the nightly volume-spike scan (kv `spikes`) moved 10% or more, up or down, on the last stored
  session.
- **Flip**: a stock in the Sentiment builder's "factors agree bullish" list (kv `sentiment-today`) that was in the
  "agree bearish" list on the last stored earlier day, or the other way round. The agreement label is untested
  context.

## In the browser

`src/components/alerts-poller.tsx` is mounted once in the desk. Every five minutes, while the page is visible or
notifications are allowed, it sends the browser's starred symbols (localStorage `pulse-desk-watch`, the same list the
stock page's star keeps) to `loadAlertsView`, which reads the one kv row and filters it in the database. New events
for starred symbols raise a browser notification once (shown ids kept in localStorage `pulse-desk-alerts-shown`).
The watchlist never leaves the browser except as that query. "Turn on alerts" on the Today's board tab asks the
browser for notification permission.

## E-mail digest (optional, off)

`src/lib/alerts-notify.server.ts` sends one digest per new batch of events, only when **all four** are set in the
host's environment:

| Variable | What |
| --- | --- |
| `RESEND_API_KEY` | A Resend API key (resend.com). The only host this would contact: `api.resend.com`. |
| `ALERT_EMAIL` | Where the digest goes. |
| `ALERT_FROM` | The sender, on a domain verified with Resend. |
| `ALERT_SYMBOLS` | Comma-separated symbols to watch, e.g. `AAPL,BTC-USD,ES=F` (the browser's list is not on the server). |

Each event is mailed once (kv `alerts-sent` keeps the day's ids). A refusal (any non-2xx answer) pauses mail for the
rest of the day; nothing is retried and no other provider is tried. The site never creates the account or the key.

## Not built

Web push (VAPID keys and a service worker with stored subscriptions) is not built. It would need the owner to create
the keys and a subscription table; until then browser notifications work only while a page of the desk is open or the
browser keeps it in the background.
