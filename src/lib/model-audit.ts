/**
 * The model audit (owner 2026-12-08: "audit our models and upgrade them off the weaknesses"). One row per model the
 * site shows or records: its known weaknesses in plain words, how bad, the evidence, and the fix. This file is the one
 * place they are written: research/model-audit-2026-12-08.md is printed from it (scripts/model-audit-md.mjs), and the
 * "Model audit" fold and each card's "Known weaknesses" line read it. Pure data; no verdict lives here (a model's
 * verdict is its register entry's, shown beside the row).
 *
 * `checked` says where the evidence comes from: "2026-12-12" = looked at in this audit (live site, code or results
 * file, named in `evidence`); anything else names the earlier in-repo audit the row is carried from, unre-examined.
 */

export type Severity = "high" | "medium" | "low";
export type WeaknessKind = "look-ahead" | "survivorship" | "selection" | "overlap" | "costs" | "calibration" | "overfitting" | "instability" | "thin inputs" | "units" | "baseline" | "multiple testing" | "unused";
export type Weakness = { kind: WeaknessKind; severity: Severity; text: string; evidence: string; fix: string; checked: string };
export type AuditRow = {
  id: string;
  model: string;
  where: string;
  /** Register entries whose verdict is the model's (the first is linked beside the row). */
  registerIds: string[];
  weaknesses: Weakness[];
  /** A fixed version built in this audit, if any: its register entry and where it stands. */
  upgrade?: { registerId: string; status: string };
};

export const AUDIT_DATE = "2026-12-12";

export const MODEL_AUDIT: readonly AuditRow[] = [
  {
    id: "swing2",
    model: "Swing ranking (combined model, top 20)",
    where: "Swing setups: Ranking",
    registerIds: ["2026-12-08-sw2-ensemble-forward", "2026-12-08-sw2-ensemble-history"],
    weaknesses: [
      {
        kind: "selection", severity: "high", checked: AUDIT_DATE,
        text: "Stocks pinned in a tiny range (usually under an agreed takeover) qualify and rise to the top, because the only range rule is \"a positive ATR\" and the model counts a quiet stock in its favour.",
        evidence: "List of 2026-12-11: the 7 highest-ranked stocks and 9 of the top 20 had an ATR under 1% of their price (MKTX: close 165.87, ATR 0.33, target line 0.6% away; it jumped 29.5% on 2026-07-30 and has moved 20 to 30 cents a day since). The stacking weight on ATR share is negative (-0.134 per standard deviation).",
        fix: "A second forward record on the same written sessions that leaves these stocks out (registered; same trade, cost and pass rule). On screen now: a \"narrow range\" mark and after-cost reward to risk on every such row.",
      },
      {
        kind: "costs", severity: "high", checked: AUDIT_DATE,
        text: "\"Reward to risk 1.5 to 1\" ignored the 0.5% round trip the test charges. For a narrow-range stock, reaching the target pays less than reaching the stop loses.",
        evidence: "MKTX: target +0.59% and stop -0.39% before costs; +0.09% and -0.89% after. The two are equal exactly when ATR is 1% of the price (3a - 0.5% = 2a + 0.5%).",
        fix: "Shown both ways in the drawer (fixed 2026-12-12).",
      },
      {
        kind: "calibration", severity: "medium", checked: AUDIT_DATE,
        text: "The expected 20-session return is close to one number for every stock: it is dominated by the fit's intercept, so a stock that moves 0.07% a day is shown about +3%.",
        evidence: "MKTX on 2026-12-11: expected +3.2% (range +2.4% to +4.0%); PNR, an ordinary stock: +3.4%. The return forecast did not beat the average return on history (its own row in the results).",
        fix: "Next version: shrink the expected return toward zero in proportion to the stock's own volatility, or drop the line until its test passes. Not built.",
      },
      {
        kind: "thin inputs", severity: "medium", checked: AUDIT_DATE,
        text: "About one otherwise-eligible stock in eleven is left out each day for a split-sized jump in its stored closes, whether or not it split.",
        evidence: "2026-12-11: 212 stocks left out for a one-session move of 30% or more, beside 2,100 ranked (2,463 scanned) (the stored closes are not split-adjusted). A real 30% move (an earnings gap, a takeover) keeps the stock out for as long as that session stays in the stored closes the check reads.",
        fix: "Next version: use the stored split events (the grader already reads them) to tell a split from a move. Not built: it changes the registered universe, so it needs its own entry.",
      },
      {
        kind: "survivorship", severity: "medium", checked: "swing2 report, 2026-12-08",
        text: "The history test used today's listings only, so companies that failed or were bought are missing.",
        evidence: "The entry's own data line; the forward record has no such gap.",
        fix: "The forward record decides. A survivor-free re-run needs the Tiingo research store to finish filling.",
      },
    ],
    upgrade: { registerId: "2026-12-12-sw2-ensemble-forward-v2", status: "registered 2026-12-12; counts sessions from 2026-12-14; judged at 60 graded sessions" },
  },
  {
    id: "swing-families",
    model: "Swing setups (five families)",
    where: "Swing setups: Setups firing",
    registerIds: ["2026-12-08-swing-setups-forward"],
    weaknesses: [
      {
        kind: "selection", severity: "low", checked: AUDIT_DATE,
        text: "The same narrow-range stocks can trigger the pullback family: any two down closes in a row meet its rule, however small.",
        evidence: "2026-12-11: 3 of 134 setups (VRNS, BRZE, TXNM) had an ATR under 1% of the price.",
        fix: "Marked \"narrow range\" in the table (2026-12-12). The registered rule is unchanged.",
      },
      {
        kind: "baseline", severity: "medium", checked: "swing report, 2026-12-08",
        text: "No family beat the average stock after costs on history.",
        evidence: "All five families: did not pass (src/lib/swing-results.ts).",
        fix: "None owed: shown as a watch list with its record, never as a call.",
      },
    ],
  },
  {
    id: "squeeze",
    model: "Short squeeze scores (v2, rebuilt, v3)",
    where: "Squeeze; Explosive stocks; stock pages",
    registerIds: ["2026-12-08-squeeze-v3-direction-history", "2026-12-07-squeeze-rebuilt-history"],
    weaknesses: [
      {
        kind: "baseline", severity: "high", checked: AUDIT_DATE,
        text: "The scores find stocks that move 25% either way; none says which way.",
        evidence: "v3 direction: AUC 0.531 (95% 0.502 to 0.564), Brier gain over the base rate t 0.1, and negative in the later half (src/lib/squeeze-v3-results.ts).",
        fix: "Kept labelled \"finds big moves both ways\". No direction wording until a direction test passes.",
      },
      {
        kind: "calibration", severity: "medium", checked: AUDIT_DATE,
        text: "v3's chance that a big move is up is too spread out: its lowest tenth said 49% and saw 60%, its highest said 76% and saw 69%.",
        evidence: "The 10-bin table in src/lib/squeeze-v3-results.ts (11,744 big moves out of sample).",
        fix: "Next version: isotonic calibration on the walk-forward predictions, as a new entry.",
      },
      {
        kind: "unused", severity: "medium", checked: AUDIT_DATE,
        text: "v3's chance of +25% beat v2's (t 4.05) but is not on screen, and cannot be yet: the test saved the direction fit's weights, not the +25% fit's.",
        evidence: "squeeze-v3-results.ts holds one `fit` (sixteen direction weights); the +25% model's vector (v2's eleven parts plus v3's) and weights are only inside scripts/backtest-squeeze-v3.mjs.",
        fix: "Owner decision (replace v2's chance with v3's). To prepare it: re-run the scorer printing the +25% fit as an added field, then show it behind a switch that starts off. Not built in this audit.",
      },
      {
        kind: "survivorship", severity: "medium", checked: "squeeze-v3 results caveats",
        text: "Today's listings only, so falls are understated; five years of history is one market cycle.",
        evidence: "The results file's own caveats.",
        fix: "The forward records (v2, v3) decide.",
      },
    ],
  },
  {
    id: "explosive4",
    model: "Big-move chance (Explosive)",
    where: "Explosive: stocks, coins and futures",
    registerIds: ["2026-12-08-explosive4-stocks-history"],
    weaknesses: [
      {
        kind: "baseline", severity: "medium", checked: "explode research, 2026-12-08",
        text: "About two thirds of the model's skill is recent volatility plus the earnings date: it says a jumpy stock will stay jumpy.",
        evidence: "research report explode-research-2026-12-08: contraction has a negative weight; the lore inputs add little.",
        fix: "Compare with what options already charge for the move (registered: swing-scores-vs-implied). Until then it is a size warning, not an edge.",
      },
      {
        kind: "survivorship", severity: "medium", checked: "explosive4 report, 2026-12-08",
        text: "Passed on a history of today's listings; the live check is still filling.",
        evidence: "Chip reads \"passed on history · live check pending\".",
        fix: "The forward record decides.",
      },
    ],
  },
  {
    id: "picks-engine",
    model: "Top-ranked stocks and the model portfolio",
    where: "Top-ranked stocks; Model picks score; $1K challenge",
    registerIds: ["2026-12-07-picks-engine-harness", "2026-12-01-derisking-matched-risk"],
    weaknesses: [
      {
        kind: "baseline", severity: "high", checked: "edge ledger, 2026-12-08",
        text: "The 20-stock list did not beat the average stock after costs; the fund rule swings less but earns less.",
        evidence: "Picks engine: -0.03% a month against the average stock over 250 months (t -0.12). Fund rule: 5.3% a year against 6.4%, worst fall -9% against -34%.",
        fix: "None that a test supports. Shown as a ranking with its record, not a pick.",
      },
      {
        kind: "unused", severity: "low", checked: AUDIT_DATE,
        text: "The stored sector momentum, country value-momentum and volatility-managed weight are read by no model.",
        evidence: "features_daily is read only by its writer, the store's coverage check and a test (grep of src/lib).",
        fix: "Next version of the model portfolio: try sector-top3, country-top5 and volman-weight as a registered test before any use.",
      },
    ],
  },
  {
    id: "bets-reference",
    model: "Bet reference chances and mismatch flags",
    where: "Kalshi and Polymarket: Mismatches; What to buy and bet on",
    registerIds: ["2026-12-08-bm-flags-sports-forward", "2026-12-02-outside-forward"],
    weaknesses: [
      {
        kind: "calibration", severity: "medium", checked: AUDIT_DATE,
        text: "Bookmaker lines for US games still have the margin removed by plain scaling, which shows long shots a little too likely. The method that passed the site's test (the power method) is used only for soccer lines and player props.",
        evidence: "the-odds-api.ts proportional(), bookmaker-lines.ts fairChances(), nfl-game-model.ts marketChance(), sources4 college football: each is named \"margin removed proportionally\" in a registered procedure (2026-12-02-outside-forward, 2026-12-05/06 NFL entries, 2026-12-08-s4-cfb-reference), so the scored paths were left as they are. On a -300 / +250 line the two methods differ by about 1.2 points.",
        fix: "Owner decision: the power method was tested on three-way soccer odds only. Either register a two-way test first, or show the power figure beside the scored one. Nothing rewired in this audit.",
      },
      {
        kind: "thin inputs", severity: "medium", checked: "betsmodel and graderfix reports, 2026-12-09",
        text: "Few questions have an outside reference at all, and a quote over 30 minutes old makes no flag.",
        evidence: "bet outside: 45 of 3,615 events with a same-question outside figure (2026-12-09 run).",
        fix: "More matched sources (betsmedia2 follow-ups); the forward tests decide.",
      },
      {
        kind: "baseline", severity: "high", checked: "edge ledger, 2026-12-08",
        text: "The exchange's own price has never been beaten after fees by any reference the site computes.",
        evidence: "Likelier-side test: did not pass; weather corrected forecast: did not beat the market's favourite range.",
        fix: "Flags stay \"Mismatch to watch (untested)\".",
      },
    ],
  },
  {
    id: "nfl-game",
    model: "NFL game model, role news and injuries",
    where: "NFL desk",
    registerIds: ["2026-12-05-nfl-game-model-history"],
    weaknesses: [
      {
        kind: "baseline", severity: "high", checked: "edge ledger, 2026-12-08",
        text: "The betting market's win chances were better than the model's.",
        evidence: "2,219 games 2018 to 2025: log loss 0.6089 for the market, 0.6335 for the model.",
        fix: "Shown as \"being tested\"; the market-anchored version has its own forward entry.",
      },
    ],
  },
  {
    id: "weather",
    model: "Weather correction",
    where: "Bets: weather",
    registerIds: ["2026-12-02-weather-corrected-pick-hit"],
    weaknesses: [
      {
        kind: "baseline", severity: "medium", checked: "edge ledger, 2026-12-08",
        text: "The corrected forecast ties the market's favourite range at best.",
        evidence: "Registered test: did not pass.",
        fix: "Airport running-maximum against intraday prices (sig-13) is the untested idea with a direct mechanism.",
      },
      {
        kind: "thin inputs", severity: "medium", checked: "weather switch, 2026-12-14",
        text: "The correction's live station misses now come from the Weather Service climate reports kept in the site's own store (with NOAA's daily summaries for older days), not the third-party copy it was first run on; the refused host is gated.",
        evidence: "Owner D7 2026-12-14 'yes switch the weather desk'. On stored history the GHCN daily high (what NOAA's daily summaries serve) matched Kalshi's settled range on 2,493 of 2,494 judged station-days at five stations (research/weather-cli-equivalence.json).",
        fix: "New forward entry 2026-12-14-weather-correction-cli-forward scores the corrected against the uncorrected chance on the new source; the old pass stands for the old source only.",
      },
    ],
  },
  {
    id: "catalyst-size",
    model: "Catalyst size (earnings-move size)",
    where: "Catalysts; stock pages",
    registerIds: ["2026-12-07-catalyst-size-history"],
    weaknesses: [
      {
        kind: "baseline", severity: "medium", checked: "edge ledger, 2026-12-08",
        text: "It ranks the size of the earnings move well, but has never been compared with what options already charge for that move.",
        evidence: "Passed against volatility and past moves (rank correlation 0.323 against 0.237 and 0.299); no implied-move comparison yet.",
        fix: "Registered: sig-07 earnings realised against implied. Until it runs, a description, not an edge.",
      },
    ],
  },
  {
    id: "revgrowth",
    model: "Revenue growth continuation",
    where: "Under $10 growth cards; every stock's page",
    registerIds: ["2026-12-08-revgrowth-a-keeps-growing-history", "2026-12-08-revgrowth-c-next-quarter-range-history"],
    weaknesses: [
      {
        kind: "calibration", severity: "medium", checked: "revgrowth results, 2026-12-09",
        text: "The chance that revenue keeps growing ranks companies well but its numbers are off by about 11 points in the worst tenth.",
        evidence: "AUC 0.85; decile miss 10.7 points against a bar of 3. The next-quarter range passed.",
        fix: "Isotonic recalibration on the walk-forward predictions, as a new entry (already listed as a follow-up).",
      },
    ],
  },
  {
    id: "crypto",
    model: "Coin drivers, flow and developer activity",
    where: "Coins",
    registerIds: ["2026-12-07-crypto-dev-history"],
    weaknesses: [
      {
        kind: "survivorship", severity: "medium", checked: "models4 report, 2026-12-08",
        text: "Coin history leaves out delisted coins.",
        evidence: "models4 owner decision 4 (Coinbase delisted coins missing).",
        fix: "A survivor-free list of coins before any coin ranking is called tested.",
      },
      {
        kind: "unused", severity: "low", checked: AUDIT_DATE,
        text: "Stored coin momentum, dollar volume and funding percentile are read by no model; coin momentum and the funding crash warning failed or were void on their own.",
        evidence: "features_daily readers (grep); advantage map's failed list.",
        fix: "Try funding-pct-365 as a size input of the Explosive coin rows (a big-move question, not direction); stop writing coin-top5 if nothing reads it by the next audit.",
      },
    ],
  },
  {
    id: "sentiment",
    model: "Sentiment gauges and news sentiment",
    where: "Sentiment; Model picks score",
    registerIds: ["2026-12-07-sentiment-gauges-history"],
    weaknesses: [
      {
        kind: "multiple testing", severity: "medium", checked: "edge ledger, 2026-12-08",
        text: "One gauge of 36 passed, on 14 separate episodes.",
        evidence: "1 of 36 cells passed where 0.36 would by chance; 357 extreme days are only 14 episodes since 2012.",
        fix: "Treat as context. A stress reading that updates daily (the stored fsi-z-260) is the candidate replacement input, untested.",
      },
    ],
  },
  {
    id: "congress",
    model: "Politicians' trades",
    where: "Politicians' trades",
    registerIds: ["2026-12-07-congress-trades-history"],
    weaknesses: [
      {
        kind: "baseline", severity: "low", checked: "edge ledger, 2026-12-08",
        text: "Copying disclosed buys lost to SPY after costs.",
        evidence: "6,418 House buys 2022 to 2026: -0.76% against SPY over 60 sessions (t -2.02).",
        fix: "None owed: the tab says no edge.",
      },
    ],
  },
  {
    id: "commodity-direction",
    model: "Direction after an unusual move (commodities)",
    where: "Explosive: assets list",
    registerIds: ["2026-12-07-explosive-direction-logit-history"],
    weaknesses: [
      {
        kind: "multiple testing", severity: "medium", checked: "math audit 3, 2026-12-08",
        text: "Its result does not survive the register-wide false-discovery check.",
        evidence: "+0.56% a month after 0.10% cost (t 2.595); adjusted p 0.1185.",
        fix: "The forward record decides. Next version: add the stored producers' hedging pressure (hedging-pressure-pct-156), as a new entry.",
      },
    ],
  },
];

/** Where each stored feature that no model reads should be tried next (advantage map 2026-12-08, item 2). */
export const UNREAD_FEATURES: ReadonlyArray<{ features: string[]; signal: string; tryIn: string; note: string }> = [
  { features: ["sector-mom-12-1", "sector-top3"], signal: "sig-02", tryIn: "Model portfolio, next version (sector tilt)", note: "The swing ranking already reads sector strength from its own fund charts; do not add it twice." },
  { features: ["coin-mom-28", "coin-dvol-30", "coin-top5"], signal: "sig-03", tryIn: "Explosive coin rows, next version (size input only)", note: "Coin momentum failed as a direction rule." },
  { features: ["funding-8h", "funding-pct-365"], signal: "sig-04", tryIn: "Explosive coin rows, next version (BTC, ETH big-move chance)", note: "The crash-warning use was void." },
  { features: ["volman-rv", "volman-weight"], signal: "sig-15", tryIn: "Model portfolio, next version (how much to hold)", note: "Its own registered test (sig-15) reads cached files, not the store." },
  { features: ["fx-rate-gap", "fx-carry-side"], signal: "sig-17", tryIn: "None", note: "FX carry failed; stop writing these unless a page shows them as plain facts." },
  { features: ["hedging-pressure-pct-156"], signal: "sig-19", tryIn: "Commodity direction model, next version", note: "The one direction result that came close." },
  { features: ["fsi-z-260"], signal: "sig-21", tryIn: "Swing ranking and Explosive, next version (market backdrop beside the VIX)", note: "sig-21 not scored yet (models4 owner decision 3)." },
  { features: ["country-valmom", "country-top5"], signal: "sig-25", tryIn: "Model portfolio, next version (country funds)", note: "" },
];

const RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export const auditRow = (id: string): AuditRow | null => MODEL_AUDIT.find((r) => r.id === id) ?? null;

/** A card's one line: "Known weaknesses: a; b." (most severe first, at most `max`). Null for an unknown model. */
export function knownWeaknessesLine(id: string, max = 3): string | null {
  const row = auditRow(id);
  if (!row || !row.weaknesses.length) return null;
  const ws = [...row.weaknesses].sort((a, b) => RANK[a.severity] - RANK[b.severity]).slice(0, max);
  const more = row.weaknesses.length - ws.length;
  return `Known weaknesses: ${ws.map((w) => w.text.replace(/\.$/, "")).join("; ")}.${more > 0 ? ` (${more} more in the model audit.)` : ""}`;
}

export function auditCounts(): { models: number; weaknesses: number; high: number; checkedNow: number; upgrades: number } {
  const all = MODEL_AUDIT.flatMap((r) => r.weaknesses);
  return { models: MODEL_AUDIT.length, weaknesses: all.length, high: all.filter((w) => w.severity === "high").length, checkedNow: all.filter((w) => w.checked === AUDIT_DATE).length, upgrades: MODEL_AUDIT.filter((r) => r.upgrade).length };
}

/** research/model-audit-2026-12-08.md, printed from the rows above. */
export function auditMarkdown(): string {
  const c = auditCounts();
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
  const lines = [
    "# Model audit (brief of 2026-12-08, audited 2026-12-12)",
    "",
    "Printed from `src/lib/model-audit.ts` by `scripts/model-audit-md.mjs`; edit that file, not this one.",
    "",
    `${c.models} models, ${c.weaknesses} weaknesses (${c.high} high). ${c.checkedNow} were examined in this audit on the live site, the code or a results file; the rest are carried from the earlier audit named in the last column and were not re-examined. No registered entry, verdict or pass bar was changed. ${c.upgrades} fixed version was built and registered.`,
    "",
    "| Model | Where | Weakness | Kind | Severity | Evidence | Fix | Examined |",
    "|---|---|---|---|---|---|---|---|",
  ];
  for (const r of MODEL_AUDIT) for (const w of r.weaknesses) lines.push(`| ${cell(r.model)} | ${cell(r.where)} | ${cell(w.text)} | ${w.kind} | ${w.severity} | ${cell(w.evidence)} | ${cell(w.fix)} | ${cell(w.checked)} |`);
  lines.push("", "## Fixed versions", "");
  for (const r of MODEL_AUDIT) if (r.upgrade) lines.push(`- **${r.model}**: \`${r.upgrade.registerId}\` (${r.upgrade.status}).`);
  lines.push("", "## Stored features no model reads, and where to try each next", "", "| Features | Signal | Try in | Note |", "|---|---|---|---|");
  for (const f of UNREAD_FEATURES) lines.push(`| ${f.features.join(", ")} | ${f.signal} | ${cell(f.tryIn)} | ${cell(f.note)} |`);
  lines.push(
    "",
    "None of these has a new register entry yet: each needs a scorer and a stated bar before it is written down.",
    "",
    "## Not covered by this audit",
    "",
    "Props, after-hours continuation, Kalshi and Polymarket price corrections other than the reference families above, the injury model (inj-v1), role news and catalysts other than size were not examined; they have no row rather than an empty one.",
    "",
  );
  return lines.join("\n");
}
