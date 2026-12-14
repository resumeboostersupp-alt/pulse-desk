# nextlevel: how to take Pulse Desk to the next level (plan, 2026-12-14)

Owner, verbatim: "lets continue upgrading each tab and figure out how to take this platform to the next level".
Read-only strategy research. No code in this stage. Base: builder/integrator 0a9031da. Sources read: nextlevel brief,
RELAUNCH-COMMON, models5 binding rules, CONTINUE.md (to 12-14 09:28Z), tabs1/tabs2/tabs3/uiux7 reviews, dataaudit2 and
dataaudit5-7 findings, watch findings, models6 plan, models7 audit, catalysts5 study, sentiment4 hand-backs, filings plan,
register.json (333 entries), src/lib/test-ledger.ts, src/lib/m6-register-fdr-results.ts, src/lib/nav.ts, the alerts
poller, the PWA middleware. Nothing was loaded in a browser; no outside host was asked.

## 0. The honest starting point (read this first)

- **Buy-side proof is nearly empty, and will stay so for months.** The register-wide correction (models6) judged 138
  tests: 44 passed at least in part, about 7 expected by chance, ONE survives Benjamini-Hochberg (Under $10 arm B).
  models7 then showed that survivor is a bigger-swings result: against stocks of the same volatility its extra rises
  shrink from 7.3 to 2.2 points, its extra falls stay, and it has **no return edge after costs**. So no signal on this
  site has earned a "this goes up" label. Survivor-free re-tests wait on the free Tiingo fill (about 2027-05) and the
  Marketstack 15-year history (about 2027-01-02).
- **What does hold up is a different kind of claim: size, ranges, fair prices and calendars.** Of the 44 passes, most
  are not direction claims: range calibration and conformal ranges (stocks and assets), the volatility panel, swing
  size forecast, explosive4 (AUC 0.756 for big moves, either way), Bollinger-squeeze expansion (volatility reversion),
  earnings reports as exploders (catalysts4: about 11x the base rate of a 25% two-session move under $10), revenue
  next-quarter range, de-vig method for bet prices, weather bias correction. 33 of the 44 have "no readable p" yet
  (models6 F7, revisit 2026-12-21), so none can claim "survives the correction" until those parsers exist.
- **What this means for the product:** the site's real, defensible job is not "pick winners". It is "tell me what is
  scheduled, how big things are likely to move, what the bet markets imply, and keep an honest score of all of it".
  Every bet below is built on that. A "Proven" page that pretends otherwise would break "Rank all, label honestly".
- **Usage is not stored.** `ui/page-views` is a sub-view switcher, not analytics; `api_tally` counts outside hosts.
  Recents live in localStorage only. No tab can be hidden "by usage" today: bet 5 adds the counter first.
- **Already in place (do not rebuild):** browser notifications on watched symbols while a page is open
  (`alerts-poller.tsx`, 7 alert kinds, 5-minute poll); a Home Screen manifest and install page (`server/middleware/
  grok-pwa.ts`) but **no service worker** (no offline, no push); health alerts by GitHub email (health-alert.yml);
  live check with first-content timings (median 1.0 s, p95 1.9 s, run 1); Today digest; forward call scorecard on Track
  record (incl. `m5-range` range records); an MCP endpoint for the family (11 tools) behind OAuth; tab families (48
  pages, 34 menu entries).

## 1. Purpose in one sentence

**A private, honest market and bets desk for the owner's family that says what is scheduled, how big moves are likely
to be, and what the bet markets imply, and keeps a stored, reproducible record of which of its own readings have
held up.** Personal and non-commercial; never orders, sizing or advice.

Who it serves: the owner first (daily), family members on the gate list second (occasional look-ups).

The three daily jobs it should do best:
1. **Morning check ("my day")**: what changed overnight and what is scheduled in the next days for the things I watch,
   hold or have bet on (earnings and other catalysts, macro releases, big moves, bet price moves, settlement dates).
2. **Look one thing up and size it**: a stock, coin, future, currency or bet: its likely range, its next events, what
   history says about those events, the fair price across venues, outside view and coverage, each with its test label.
3. **Keep score**: which readings held up this week and over time, what is broken or stale, what changed on the site.

## 2. Per job: what a best-in-class free personal desk does that we don't, and what only we have

Features described generically (free retail screeners, charting sites, brokers' research tabs, bet-odds comparison
sites, prediction-market apps). No design or brand copied.

### Job 1: morning check
| Others do, we don't | We uniquely have |
|---|---|
| One personal page that merges watchlist + holdings + upcoming events (earnings dates on the watchlist row) | catalysts calendar with tested history per event kind (catalysts4/5), macro calendar, small-deals filings, bet settlement dates |
| Alerts that reach you when the app is closed (push to phone, email digest), price/percent/event triggers set per symbol | 7 alert kinds already computed server-side; health alerts already by GitHub email |
| A short emailed or pushed pre-market summary | Today digest already composes most of it, with sources and test status |
| Open-position view for bets (what I hold, settles when, current price vs my price) | cross-venue pairing, de-vig (passed), coverage/mood line per bet, played-games handling |

### Job 2: look up and size
| Others do, we don't | We uniquely have |
|---|---|
| Analyst consensus and price targets on the quote page | (hole: no lawful free source found; the filings round reads what companies themselves file) |
| Full options chains with implied move into earnings | (hole: api.nasdaq.com refused on 12-08; options view shows stored rows with a stale banner) |
| Fast page: the quote and chart in under a second, details lazily | ranges that passed calibration (conformal, vol panel), explosive4 size score, event-size base rates, honest labels on everything |
| Simple "expected move" line | the same, but tested and with a live record (`m5-range`) |

### Job 3: keep score
| Others do, we don't | We uniquely have |
|---|---|
| (Almost no free tool keeps an honest record of its own signals) | an append-only register of 333 tests, whole-register false-discovery correction, forward records, accuracy check (417k figures, 0 wrong), live check, health alerts |
| A weekly recap | (missing: nothing summarises a week; the parts exist) |

Conclusion: the gaps are **delivery** (alerts and a morning page that reach the owner), **focus** (34 menu entries, long
phone pages), **speed on the heavy tabs**, and **putting what holds up first**. Data holes are real but mostly blocked
by owner decisions already made (no paid sources) or refused hosts; plan around them, do not chase them.

## 3. Ranked next-level bets (12)

Effort in builder-days. "Evidence" says why we expect it to work. Every bet keeps the binding rules (stored runs, untested
badges, no advice, theme colours, additive migrations, refused hosts never asked, grade lane full: any new grader runs as
its own Actions job).

### 1. "What holds up" front: the Proof page's first view and a strip on Today
- **Benefit:** the owner sees in ten seconds what the site can honestly claim, with live records, instead of 34 menus
  of untested readings. Answers the integrator's gap 1.
- **What it shows (only passed results, with their live record):** three groups, each line = claim in plain words +
  register id + backtest result + live forward record (N, hit rate, last graded) + whole-register word:
  (a) **How big, not which way**: ranges (range-calibration, conformal stocks/assets, vol panel), explosive4 size,
  squeeze expansion, earnings-as-exploders base rate; (b) **Fair prices for bets**: de-vig method, weather bias
  correction, cross-venue match precision (after its 100-pair draw); (c) **Nothing passed for direction**: one line:
  "138 tests judged, 44 passed in part, about 7 by chance; the one that survives the correction is a bigger-swings
  result with no return edge after costs (models7)", linking the ledger. A "Retired" fold lists tests that failed
  and the pages that stopped showing them as leans.
- **Rule:** an entry appears only if its ledger verdict is passed/passed in part AND a forward record exists; an entry
  whose live record falls below its registered lower bound shows "live record below backtest" (models6 item 8 bar,
  when registered). Entries with "no readable p" say "correction not yet computed" until models6 F7 lands.
- **Evidence:** 44 passes exist, ~20 are size/range/price claims; `call-scorecard` already reads forward records incl.
  `m5-range`; works.tsx and best-plays.ts already hold most of the logic.
- **Effort:** 3-4. **Risk:** low; looks thin on direction (that is the truth). Mis-mapping a register id to a live
  record: unit tests over the ledger. **Dependencies:** live scorecard reads after deploy (G9); models6 F7 parsers
  (12-21) to replace "correction not yet computed". **Owner decision:** whether Today keeps its current lead or opens
  on this strip (recommend: a 3-line strip at the top of Today, full view on Proof).

### 2. Owner alerts that reach a closed browser
- **Benefit:** the 7 alert kinds already computed stop depending on an open tab. Gap 4.
- **Channel options needing no new account** (owner picks one or more):
  (a) **Browser push** (service worker + Web Push; the keypair is generated by us and stored as a Vercel env value;
  the browser's own push service carries it, no account for the owner). On iPhone it needs the site added to the Home
  Screen (iOS 16.4+), which the existing install page already explains. Best reach; needs bet 7's service worker.
  (b) **A private Atom feed** `/api/alerts.atom?k=<per-person token>` read by any feed reader the owner already has.
  Cheap; the token is a secret in a URL, so it must be revocable and never logged.
  (c) **GitHub email via Actions**: works today, but **the repo is public**: run logs, issue titles and bodies are
  world-readable, so this channel may only carry content-free text ("3 alerts waiting, open the desk") or system
  health. Never a symbol, holding or bet.
- **Prerequisite:** the watchlist is browser-only (localStorage). Server-side alerts need a private per-person copy
  (kv or table behind the family gate, never in the repo). That is a data-handling choice for the owner.
- **Evidence:** alerts-poller already filters events by watched symbols from one kv row; health-alert.yml shows GitHub
  email reaches the owner.
- **Effort:** 4-5 (server watch store 1, Atom 1, push 2-3 incl. subscription store and quiet hours). **Risk:** medium:
  push quirks on iOS; secret handling; alert fatigue (default to daily digest + high-severity only). **Dependencies:**
  bet 7 for push. **Owner decisions:** channel(s); store the watchlist server-side (yes/no); which kinds push
  immediately vs go in the digest; quiet hours.

### 3. "My day": one personal morning page
- **Benefit:** job 1 in one screen: for every watched/held symbol and tracked bet: next event within 7 days (earnings,
  catalysts5 kinds, lock-ups, trial completions, ex-dividend), the passed range for the next 5 sessions, overnight move
  vs that range, macro releases today, bets settling within 72 h with price change since yesterday. Each line links
  to its page; every reading keeps its badge.
- **Evidence:** Today digest (`today-digest.tsx`) already composes catalysts, squeeze, explosive board, bets board and
  watch list; catalysts calendar and range records exist.
- **Effort:** 3. **Risk:** low; overlaps Today (make it Today's first section when the watchlist is not empty, not a
  new tab). **Dependencies:** none for the browser version; bet 2's server watch store for the alert digest.
  **Owner decision:** none (display only).

### 4. Weekly digest page
- **Benefit:** job 3 in one page each Saturday: ranges hit rate this week vs registered; biggest moves of the week and
  whether explosive4/squeeze/catalysts flagged them beforehand (either way); bet calibration of the week's settled
  questions; new tests registered and judged; data health (accuracy check, live check, refused hosts); what shipped
  (changelog). Stored as an append-only weekly snapshot (reproducible, dated), with an archive, plus an Atom item.
- **Evidence:** every number already exists in stored records (scorecard, register, accuracy kv, live-check kv,
  changelog); nothing new is scored.
- **Effort:** 3. **Risk:** low; must be its own Actions job (grade lane is 264/264 s), inside the DB window.
  **Dependencies:** bet 1's mapping of register id to forward record. **Owner decision:** day and time (default
  Saturday 14:00 UTC).

### 5. Focus: a usage counter, then fewer menu entries
- **Step 1 (now):** count tab and sub-tab opens per day (counts only: tab id, day, number; no person, no address
  beyond the tab id), one small additive table, written by the page shell at most once per tab per page load. Shown on
  Data status. Lawful, owned, behind the gate.
- **Step 2 (no usage needed, structural duplicates):** 34 → about 24 menu entries by families, nothing deleted (every
  id stays an address): Politics bets and Weather bets and Other sports become parts of Bets (they are filters of the
  same exchange rows); Volume spikes becomes a part of Live movers; Small-company deals becomes a part of Catalysts
  (both are dated company events); Options flow + Politicians' trades become one "Flows" family; Swing setups becomes a
  part of Explosive ("how big a move") or of Screener; Market page stays, price tabs become one "Prices" family
  (stocks, crypto, futures, currencies, commodities) with the part row.
- **Step 3 (after 14 days of counts):** parts opened under once a week leave the menu (still reachable by address,
  palette and links), with the list shown to the owner first.
- **Evidence:** tabs1 section 5 merges shipped (44 → 34) without broken links (families keep ids); tabs1 found 15
  tabs that end in themselves.
- **Effort:** 1 (counter) + 3 (families) + 1 (step 3). **Risk:** a merge hides something the owner uses: step 3 only
  after counts and an owner yes. **Dependencies:** none. **Owner decisions:** yes/no per merge in step 2; the
  once-a-week bar in step 3.

### 6. Performance budget, enforced
- **Budget (integrator default 2026-12-14, the owner may change it):** first content p95 <= 2.5 s; a tab's data
  answer p95 <= 4 s; <= 15,000 words in the first render; <= 12,000 px phone height before the first fold. Enforced in
  the live check as amber, never red (built in stage 6a). Initial JS ceiling from the CI build: later.
- **Evidence:** live check run 1: first content median 1.0 s, p95 1.9 s, but Explosive's data answer about 10 s;
  Under $10 holds 64,635 words and Explosive 53,492 with every row drawer pre-built (tabs1); Options 33,405 px and
  Politicians' trades 17,297 px on a phone (tabs2); futures first content 4.6 s (charts review).
- **How:** live-check.yml and smoke-lib already time each load: add the budget as soft findings for one week, then
  hard; CI reads the build's chunk sizes; fix the top offenders (lazy drawers on Under $10 / Explosive, paginate
  Options and Congress on phones, warm cache on Explosive's board read).
- **Effort:** 3-4. **Risk:** low. **Dependencies:** none. **Owner decision:** the numbers.

### 7. Install and offline (service worker)
- **Benefit:** the desk opens instantly from the Home Screen and shows the last stored Today, My day, My desk and Proof
  with "as of" stamps when offline; it is also the base for push (bet 2).
- **Rules:** cache the app shell and hashed assets only; network-first for every server answer, with the last good
  answer shown only under a visible "offline, as of" stamp; never cache a 404 or an error (tabs1 section 7 found a
  year-long cache on a missing asset once); never cache bet prices as current; a version check that drops old caches
  on each deploy (x-fn-build).
- **Evidence:** manifest and install page exist; no service worker today.
- **Effort:** 2-3. **Risk:** medium: a stale service worker can pin an old build; mitigated by the version check and a
  "new version, reload" line. **Dependencies:** none. **Owner decision:** none.

### 8. Bet tracker: the owner's own open positions
- **Benefit:** job 1 and 3 for bets: positions entered by hand in this browser (like Holdings), each showing current
  price on both venues, fair price after de-vig (passed), coverage/mood line (untested badge), settlement date and rule,
  and the result once settled; feeds My day and alerts. No orders, no sizing.
- **Evidence:** bet pairing, de-vig, "How it settles", mood line and grading all exist (betsnext, sentiment4); Holdings
  shows the browser-only pattern.
- **Effort:** 3-4. **Risk:** low; keep it browser-only unless the owner chooses the server watch store (bet 2).
  **Dependencies:** betsnext2 one card line (shipping). **Owner decision:** browser-only or server copy.

### 9. Range-first market page
- **Benefit:** job 2: every market page leads with the passed claims: "likely range over 5 and 20 sessions (live hit
  rate N%)", next events with their tested size history, explosive4 size score; direction readings move below with
  their untested/no-edge badges.
- **Evidence:** conformal ranges passed (stocks and assets), `m5-range` forward record, catalysts timeline already on
  market pages (catalysts5).
- **Effort:** 2. **Risk:** low. **Dependencies:** bet 1's id-to-record mapping. **Owner decision:** none.

### 10. Data holes that need no money and no refused host
- **Small-cap news:** use the SEC filings already stored (sec_filings, catalyst_filings, small_deals) as a dated
  "what the company filed" stream on market pages and in My day; it is the primary source for small caps anyway.
- **Survivorship:** nothing to build; show the Tiingo fill progress and ETA on Proof so the owner sees when direction
  tests can be judged (about 2027-05) and the Marketstack 15-year ETA (2027-01-02).
- **Options chains and analyst consensus:** say so plainly where they would be ("not available: no free lawful source")
  rather than leave empty columns (tabs3 measured 10.3% empty cells overall). Any new source is a sources-round item
  with its terms read first; paid sources stay off (owner).
- **Effort:** 2-3. **Risk:** low. **Dependencies:** filings reader (switch on after the SEC pause lifts 12-15).
  **Owner decision:** none new.

### 11. Ask the desk from the owner's own Claude (MCP)
- **Benefit:** the family MCP endpoint (11 tools) already lets a signed-in Claude client query the desk. Adding
  `my_day`, `proof` and `alerts` tools lets the owner ask "what's on my list this week" in Claude, Claude Code or
  ChatGPT-with-MCP. This is the owner's own client reading our answers: no API cost to the site and no news text sent
  to a model by us, so it does not reopen the "no Claude-API news reading" decision.
- **Effort:** 2. **Risk:** low (tools are read-only and behind OAuth). **Dependencies:** bets 1, 3. **Owner decision:**
  whether this counts as within the earlier "no Claude" decision (I read it as outside it; ask).

### 12. Sunset rule for untested readings
- **Benefit:** focus by evidence: a reading whose registered test failed stops being shown as a lean anywhere and
  moves to Proof's "Retired" fold; a page whose every reading is retired leaves the menu (still an address).
- **Evidence:** tabs1 found four model lists and chart patterns whose conclusion is "none beat its base rate"; the
  ledger already carries verdicts.
- **Effort:** 2. **Risk:** low; wording reviewed against "Rank all, label honestly" (untested stays shown with its
  badge; only failed is retired from lean wording). **Owner decision:** yes/no to the rule.

## 4. Two-week build order (at most three builders at once)

Running now and must not be overlapped: dividends, smalldeals4, models8 (and the queue in CONTINUE line 99). Each
nextlevel item below claims its files through the integrator; bets 1/4/9 touch works.tsx, best-plays.ts and
call-scorecard (models8 territory): start bet 1 only after models8 hands back, or agree a file split.

| Days | Builder A (proof and score) | Builder B (focus and speed) | Builder C (delivery) |
|---|---|---|---|
| 1-2 | bet 1 Proof front: register-id to forward-record map + tests | bet 5 step 1 usage counter (migration = main's newest + 1) | bet 7 service worker (shell only, version check) |
| 3-4 | bet 1 views (Proof first view, Today strip) | bet 6 budget as soft findings in live check; CI chunk sizes | bet 3 My day (browser version, Today's first section) |
| 5 | bet 1 hand-back; integrator ships | bet 6 top offenders: lazy drawers Under $10 / Explosive | bet 8 bet tracker (browser) |
| 6-7 | bet 4 weekly digest (own Actions job) | bet 6 phone pagination Options / Congress; Explosive warm read | bet 2 alerts: on owner's channel answer (Atom first, then push) |
| 8-9 | bet 9 range-first market page | bet 5 step 2 families (only the merges the owner said yes to) | bet 2 push + quiet hours + digest |
| 10 | bet 12 sunset rule (if yes) | bet 6 budget turned hard | bet 11 MCP tools (if yes) |
| after | bet 5 step 3 (day 14+ of counts), bet 10 with the filings reader live | | |

If the owner answers no decision by day 6, Builder C does bet 10 instead of bet 2.

## 5. Owner decisions (one line each)

1. Today: keep its current lead, or put the 3-line "What holds up" strip at the top? (recommend strip)
2. Alert channel(s): browser push / private Atom feed / content-free GitHub email (recommend push + Atom; GitHub email
   only for "alerts waiting" and health, because the repo is public).
3. Keep a private copy of each person's watchlist (and tracked bets) on the server so alerts work with the browser
   closed? (needed for 2)
4. Alert kinds that push at once vs only in the daily digest; quiet hours (default 22:00-07:00 ET).
5. Per merge in bet 5 step 2: Politics/Weather/Other sports into Bets; Volume spikes into Live; Deals into Catalysts;
   Options + Politicians' trades into Flows; Swing into Explosive or Screener; one Prices family.
6. Performance numbers in bet 6 (2.0 s / 5 s / 15,000 words / 15,000 px).
7. Weekly digest day and time (default Saturday 14:00 UTC).
8. Sunset rule for failed readings (bet 12).
9. Whether MCP tools for the owner's own Claude client sit inside or outside the earlier "no Claude reading news"
   decision (bet 11).

## 6. Not proposed, and why

- Any paid source or key (GNews/Guardian/NYT, Marketstack Business, paid Tiingo): owner said no.
- A "Best picks" or "Proven winners" page: nothing has earned a direction claim; it would break the honest frame.
- New direction tests on the current five-year survivor cache: contaminated for mining (models6 section 2); wait for
  Marketstack 15-year (2027-01) and Tiingo (2027-05).
- Social media sentiment: refused/blocked sources; sentiment4 rules reader stays.
