# uiux8 review: the whole product, from the newest live check (round 1 of 30)

Read-only stage of UI/UX round 1 (owner 2026-12-24: "Can you also do 30 rounds on ui/ux"; "Think about the ui/ux of each
tab"). Source: live check 51662443716 (build dfd25842, 2026-12-24 20:47 UTC): report.json (261 addresses x 2 widths,
522 loads), report.md, the quiet sweep (49 of 49 clean), the key shots and shots (today, markets-stock,
bets-opportunities, kalshi-bet-panel, screener, site-status, track-record-scorecard, weather-pick, at 1440 and 375 px).
No browser on the live site from this machine; local renders of the shell only (every outside host refused, every server
answer refused). The per-tab review is research/uiux8/tabs.md.

## Findings, ranked by visible benefit (what was done this round is marked)

1. **Where am I: the breadcrumb lost the page's own name at 1440 px.** Live key shots: "Tests & sources › Pr" (Track
   record), "Bets & sports › Bets" (no part), "Look up a market › AAPL ·…". Local, with the live check's chip words put
   in the header: the page name was cut to 0 px on 7 of 8 pages measured. The status chips (market clock with its
   detail, "Updated just now", "1 feed failing · 3 late", "Health: 11 red", "2 to fix") and a second search box (the
   side column already has one) took the row. **Done** (upgrades 1, 2).
2. **One page, two names.** The part row said "Both exchanges" while the breadcrumb and the browser tab said
   "Kalshi vs Polymarket"; "Prices and flows" against "Crypto prices"; and a family named like its group or page read
   twice ("Economy › Economy › Economic calendar", "Crypto prices › Crypto prices", "Swing setups › Swing setups").
   **Done** (upgrade 3).
3. **The bet panel on a phone** (key shot kalshi-bet-panel@phone): the "LEANS NO · not a proven edge" badge kept its
   reason in a 70 px column beside it, one or two words a line for a whole screen. **Done** (upgrade 5).
4. **Two health counts with nothing saying which is which**: "Health: 11 red" (the site's health check, now) beside a
   bare "2 to fix" (the daily check). On a phone the Health pill was a bare red dot on every page. **Done** (upgrades 6, 7).
5. **Browser tabs all began "Pulse Desk · "**, so a row of open tabs read the same, and the sub-tab was never in the tab
   or the history. **Done** (upgrade 4).
6. **Operational detail on the first screen of every stock page**: "No Marketstack price: Marketstack's latest price was
   not read: waits: the live share of today (194) is spent." **Done in Simple** (upgrade 8; Detailed and the hover keep it).
7. **The first screen opens with shell, not the answer.** On every tab the order is: part row, How-to-read row, the
   "Signals firing on this page (N) · none has shown an edge after costs yet" strip, sometimes "Backdrop today", and only
   then the page's own header (Screener on a phone: the header at about 390 px, the sub-tab bar at about 680 px; the
   market page: the strip above the market's name and price). Not done: the strip is placed by the desk above pages that
   draw their own header inside their component, so moving it under each header is a per-page change (next rounds,
   starting with the market page, Screener and Bets).
8. **Competing verdicts on the market page**: the header's NOT A BUY + Watch, the Signal card's large NOT A BUY again a
   few lines down, and "Model rating: HOLD — no reliable call". One headline answer per card is the rule; three on one
   screen is not. Not done (signal-card.tsx is shared by Today and the windows; round 2 with the market page).
9. **Untested calls look strongest on Today**: bold green "LEANS UP strong" badges, with "Rule not tested yet" in small
   grey under each. Display only, but it touches the verdict badge's look across Today, the market page and the
   screener: round 2 with an owner-visible before/after.
10. **Heavy first renders** (budget 15,000 words): Explosive › Research 36,083; NFL › News 23,559; Options › Unusual and
    Everything 23,400; Board › Everything 21,829; Model › Data 20,331; Model › Tests 19,135; Proof › What passed 18,022.
    Phone pages over 12,000 px: Under $10 › Price 12,847, the stock page 12,962, NFL › News 12,255. Tabs track items.
11. **Loading words**: 49 loads' first loading line is a bare "Loading…" (a Skeleton with no label: screen-reader text
    that names nothing), against "Reading the stored list…" elsewhere; "loading…" lower-case on $1K › Long. Low value
    (screen-reader text); listed in tabs.md per sub-tab.
12. **Thin sub-tabs**: Kalshi/Polymarket/Both › Mismatches 188 words; Volume spikes › Previous 84; Commodities › Weather
    343 and World 283; Sports › Record 479. Candidates for merging into a neighbour (an owner decision per merge).
13. **Empty cells**: Crypto › Sentiment 33.8% (tabs43 folds it; not yet live), Board and Tests › Scoreboard 12.4%,
    Explosive › Squeeze 12.2% (a column empty in all 17 rows), Track record › Events 12.2%.
14. **Two answers to one question**: Buying windows' first card says "Nothing has earned a place yet" while Today's lead
    card shows "Open buying windows: A signal fired for ABTC…". Not checked further this round (it may be two different
    lists by design); next round reads both sources.

## Checked and fine

- Sideways overflow: 0 on all 522 loads. Page errors: 0. Console errors: 0. Quiet sweep: 49 of 49 clean.
- First content: median 0.3 s, 95th percentile 1.3 s (budget 2.5 s); data settled 95th percentile 3.6 s (budget 4 s).
- Keyboard: the sub-tab bar is a tablist with arrow keys, Home and End; one focus ring rule covers buttons, links, tabs
  and summaries; a skip link exists. The part row is a nav of buttons with aria-current (Tab moves through it).
- Contrast tokens are documented in styles.css (muted 7.4:1 dark, 6.7:1 light).
- Weather: "Crowd pick" and "Our pick" are two separate cards, ours marked as ours (the owner's rule holds).
