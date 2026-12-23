// The components the plain-reading round has converted. The guards read each one's source: plain-guard.test.ts
// (no bare jargon) and plain-read.test.ts (sentence length and reading grade). A card joins when it is converted.
/** Stage A's ten cards first, then stage B's. */
export const CONVERTED = [
  "explosive4.tsx",
  "swing2-panel.tsx",
  "breakout.tsx",
  "options-unusual.tsx",
  "evidence-block.tsx",
  "call-scorecard.tsx",
  "action-board.tsx",
  // Stage B (2026-12-13): the blocks other rounds landed, and the tabs whose visible text was put in plain words.
  "best-bets.tsx",
  "shortages.tsx",
  "dividends-tab.tsx",
  "bet-outside-view.tsx",
  "desk.tsx",
  "options-activity.tsx",
  "squeeze-watch.tsx",
  "live-now.tsx",
  "challenge.tsx",
  "picks-models.tsx",
  "picks.tsx",
  "picks-history.tsx",
  "spikes.tsx",
  "spikes-extra.tsx",
  "drivers-panel.tsx",
  "options-flow.tsx",
  "revenue-lag-body.tsx",
  "today-digest.tsx",
  "top-picks.tsx",
  "what-changed.tsx",
  "works.tsx",
  // u10explode (2026-12-13): Today's 10 on Explosive and the Under $10 setup column, screens and drawer summary.
  "explosive-today.tsx",
  "under10-setup.tsx",
  // sentiment3 (2026-12-13): "What people are saying" on every market page.
  "saying-block.tsx",
  // smalldeals (2026-12-13): the Small-company deals tab, its drawer and the company page's Deals block.
  "small-deals.tsx",
  // bbsqueeze (2026-12-14): the Swing tab's "Tightest Bollinger bands" list.
  "bb-squeeze.tsx",
  // u10explode2 (2026-12-14): Under $10's Today's 10 and the two price rules' card (backlog: cheap-stocks.tsx was not listed).
  "under10-today.tsx",
  "cheap-stocks.tsx",
  // catalysts6 (2026-12-14): the Catalysts tab and the catalyst chips (backlog plainread-bc:26).
  "catalysts-tab.tsx",
  "catalyst-id-chips.tsx",
  // signals1 (2026-12-14): the Signal card on every market page and Signals today on Today.
  "signal-card.tsx",
  "signals-today.tsx",
] as const;
