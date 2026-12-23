// models8 (2026-12-23): scores the three held-out challengers once and writes the descriptive live read, from one saved
// read of the estimates table (the deployed read-only route /api/jobs?backup=page&table=estimates, read inside the
// database window after the registrations were pushed). Register 2026-12-23-models8-*. No network.
//
//   node --experimental-strip-types scripts/models8-score.mjs <estimates.ndjson> [readAt]
//
// Writes src/lib/models8-results.ts. It refuses to run when that file already holds a scored answer: each held-out
// entry is scored once and never re-scored. The whole-register correction is that of 2026-12-22-ratings5-edge-family
// (src/lib/ratings5/edge.ts wholeRegisterFamily) over the edge ledger's cells and one p = 1 cell for every other entry
// tried (scripts/bets14-results.mjs m6Cells), with this round's three primary cells as own cells.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OUT = `${ROOT}src/lib/models8-results.ts`;

async function m6Cells(own) {
  const entries = JSON.parse(readFileSync(`${ROOT}research/register.json`, "utf8")).entries.filter((e) => e && typeof e.id === "string");
  const { verdictFor } = await import(`${ROOT}src/lib/test-ledger.ts`);
  const el = await import("./edge-ledger.mjs");
  const edgeCells = await el.family();
  const inEdge = new Set(edgeCells.map((c) => c.registerId));
  const NOT_TRIED = new Set(["withdrawn", "void", "descriptive record"]);
  const cells = edgeCells.map((c) => ({ registerId: c.registerId, p: c.p }));
  for (const e of entries) {
    if (own.has(e.id) || e.id === "2026-12-14-m6-register-wide-fdr" || inEdge.has(e.id)) continue;
    let v = "see results file";
    try {
      v = (await verdictFor(e.id, entries)).verdict;
    } catch {
      /* counted as tried */
    }
    if (NOT_TRIED.has(v)) continue;
    cells.push({ registerId: e.id, p: 1 });
  }
  return cells;
}

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const dayOf = (iso) => new Date(iso).toISOString().slice(0, 10);
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);
function round(o) {
  if (Array.isArray(o)) return o.map(round);
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v)]));
  return typeof o === "number" ? r6(o) : o;
}

export async function score(lines, readAt) {
  const S = await import(`${ROOT}src/lib/models8/score.ts`);
  const { stackYesNo } = await import(`${ROOT}src/lib/stack.ts`);
  const { M8 } = S;
  const all = lines.map((l) => JSON.parse(l));
  const graded = all.filter((r) => r.graded_at && typeof r.hit === "boolean");

  // ---------------------------------------------------------------- crowd: the bet cards' own chance
  const crowdAll = all.filter((r) => r.kind === "crowd");
  const voided = crowdAll.filter((r) => r.graded_at && r.hit == null).length;
  const eligible = crowdAll.filter((r) => r.graded_at && typeof r.hit === "boolean" && num(r.detail?.ours) != null && r.detail.ours > 0 && r.detail.ours < 1 && num(r.quoted) != null && r.quoted > 0 && r.quoted < 1);
  const first = new Map();
  for (const r of eligible) {
    const k = r.subject;
    const prev = first.get(k);
    if (!prev || Date.parse(r.made_at) < Date.parse(prev.made_at) || (r.made_at === prev.made_at && r.id < prev.id)) first.set(k, r);
  }
  const crowd = [...first.values()].map((r) => ({ y: r.hit ? 1 : 0, ours: r.detail.ours, price: r.quoted, group: String(r.detail.group ?? "other"), event: String(r.detail.title ?? r.subject), day: dayOf(r.due_at), period: S.periodOf(r.due_at), made: r.made_at, result: r.outcome?.result ?? null }));
  const resultMismatch = crowd.filter((r) => (r.result === "yes" && r.y !== 1) || (r.result === "no" && r.y !== 0)).length;
  const fit = crowd.filter((r) => r.period === "fit");
  const held = crowd.filter((r) => r.period === "held");
  const groups = [...new Set(crowd.map((r) => r.group))].sort();
  const enough = (rows) => rows.length >= M8.minFit.rows && new Set(rows.map((r) => r.event)).size >= M8.minFit.events && new Set(rows.map((r) => r.day)).size >= M8.minFit.days;
  const bAll = S.fitPoolWeight(fit);
  const pAll = S.fitPlatt(fit.map((r) => ({ p: r.ours, y: r.y })));
  const fits = {};
  for (const g of groups) {
    const rows = fit.filter((r) => r.group === g);
    const own = enough(rows);
    fits[g] = { fitRows: rows.length, fitEvents: new Set(rows.map((r) => r.event)).size, fitDays: new Set(rows.map((r) => r.day)).size, own, b: own ? S.fitPoolWeight(rows) : bAll, platt: own ? S.fitPlatt(rows.map((r) => ({ p: r.ours, y: r.y }))) : pAll };
  }
  const pooledRows = held.map((r) => ({ y: r.y, current: r.ours, challenger: stackYesNo(r.price, r.ours, fits[r.group].b), baseline: r.price, day: r.day, event: r.event }));
  const recalRows = held.map((r) => ({ y: r.y, current: r.ours, challenger: S.platt(r.ours, fits[r.group].platt), baseline: r.price, day: r.day, event: r.event }));
  const pooled = S.compare(pooledRows);
  const recal = S.compare(recalRows);
  const byGroup = (rows) => Object.fromEntries(groups.map((g) => {
    const h = rows.filter((_, i) => held[i].group === g);
    const c = S.compare(h, false);
    return [g, { n: c.n, days: c.days, brier: c.brier, logLoss: c.logLoss, vsCurrent: c.vsCurrent, vsBaseline: c.vsBaseline }];
  }));

  // ---------------------------------------------------------------- btc15
  const btcAll = all.filter((r) => r.kind === "btc15" && r.graded_at && typeof r.hit === "boolean" && num(r.detail?.pAbove) != null);
  const btc = btcAll.map((r) => {
    const y = (r.detail.side === "above" ? r.hit : !r.hit) ? 1 : 0;
    return { y, p: r.detail.pAbove, day: dayOf(r.due_at), due: r.due_at, period: S.periodOf(r.due_at), above: typeof r.outcome?.above === "boolean" ? r.outcome.above : null };
  });
  const btcMismatch = btc.filter((r) => r.above != null && (r.above ? 1 : 0) !== r.y).length;
  const bFit = btc.filter((r) => r.period === "fit");
  const bHeld = btc.filter((r) => r.period === "held");
  const bPlatt = S.fitPlatt(bFit.map((r) => ({ p: r.p, y: r.y })));
  const bRate = bFit.length ? bFit.reduce((s, r) => s + r.y, 0) / bFit.length : 0.5;
  const btcCmp = S.compare(bHeld.map((r) => ({ y: r.y, current: r.p, challenger: S.platt(r.p, bPlatt), baseline: bRate, day: r.day })));

  // ---------------------------------------------------------------- the bar and the whole-register correction
  const own = new Set([M8.ids.pooled, M8.ids.recalibrated, M8.ids.btc15]);
  const pOf = (c) => (c.n >= M8.pass.rows && c.days >= M8.pass.days && (c.vsCurrent.mean ?? 0) > 0 && c.vsCurrent.p != null ? c.vsCurrent.p : 1);
  const R = await import(`${ROOT}src/lib/ratings5/edge.ts`);
  const fam = R.wholeRegisterFamily(await m6Cells(own), [{ label: "pooled", p: pOf(pooled) }, { label: "recalibrated", p: pOf(recal) }, { label: "btc15", p: pOf(btcCmp) }]);
  const cell = (id, c, adj, params) => ({ registerId: id, status: "scored", ...S.verdictOf(c, adj), rawP: pOf(c), adjustedP: adj, family: { m: fam.m }, params, result: c });
  const results = {
    pooled: cell(M8.ids.pooled, pooled, fam.adjusted[0], { pooledB: bAll, groups: Object.fromEntries(groups.map((g) => [g, { b: fits[g].b, own: fits[g].own, fitRows: fits[g].fitRows }])) }),
    recalibrated: cell(M8.ids.recalibrated, recal, fam.adjusted[1], { pooled: pAll, groups: Object.fromEntries(groups.map((g) => [g, { a: fits[g].platt.a, c: fits[g].platt.c, own: fits[g].own }])) }),
    btc15: cell(M8.ids.btc15, btcCmp, fam.adjusted[2], { a: bPlatt.a, c: bPlatt.c, fitRows: bFit.length, fitRateAbove: bRate }),
  };
  results.pooled.byGroup = byGroup(pooledRows);
  results.recalibrated.byGroup = byGroup(recalRows);

  // ---------------------------------------------------------------- the descriptive live read (every period, all graded)
  const live = [];
  const desc = (kind, name, whose, baselineName, rows) => {
    const c = S.compare(rows.map((r) => ({ ...r, challenger: r.current })), false);
    live.push({ kind, name, whose, baseline: baselineName, n: c.n, days: c.days, from: rows.length ? rows.map((r) => r.day).sort()[0] : null, to: rows.length ? rows.map((r) => r.day).sort().at(-1) : null, said: rows.length ? rows.reduce((s, r) => s + r.current, 0) / rows.length : null, happened: rows.length ? rows.reduce((s, r) => s + r.y, 0) / rows.length : null, brier: c.brier ? { model: c.brier.current, baseline: c.brier.baseline } : null, logLoss: c.logLoss ? { model: c.logLoss.current, baseline: c.logLoss.baseline } : null, gainVsBaseline: c.vsBaseline.mean == null ? null : -c.vsBaseline.mean, tVsBaseline: c.vsBaseline.t == null ? null : -c.vsBaseline.t, bands: c.bands.current });
  };
  // the expanding base rate: the share of earlier-due rows of the same kind that happened (first 20 rows not scored)
  const expanding = (rows) => {
    const sorted = [...rows].sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
    let s = 0;
    return sorted.map((r, i) => {
      const base = i >= 20 ? s / i : null;
      s += r.y;
      return { ...r, baseline: base };
    }).filter((r) => r.baseline != null);
  };
  const crowdEvery = crowd.map((r) => ({ y: r.y, current: r.ours, baseline: r.price, day: r.day }));
  desc("crowd-ours", "Bet cards: the site's own chance (first-day rows)", "the site's model", "the exchange's price", crowdEvery);
  for (const g of groups) desc(`crowd-ours:${g}`, `Bet cards, ${g}: the site's own chance`, "the site's model", "the exchange's price", crowd.filter((r) => r.group === g).map((r) => ({ y: r.y, current: r.ours, baseline: r.price, day: r.day })));
  const priceRows = expanding(crowd.map((r) => ({ y: r.y, current: r.price, day: r.day, due: r.made })));
  desc("crowd-price", "Bet cards: the exchange's price (first-day rows)", "the exchange's price", "the earlier questions' rate", priceRows);
  desc("btc15", "Bitcoin 15-minute: chance the window closes above its open", "the site's model", "the earlier windows' rate", expanding(btc.map((r) => ({ y: r.y, current: r.p, day: r.day, due: r.due }))));
  const games = graded.filter((r) => r.kind === "game" && num(r.detail?.homeWin) != null).map((r) => {
    const hi = num(r.detail.homeImplied), ai = num(r.detail.awayImplied);
    const homeWon = r.detail.side === "home" ? r.hit : !r.hit;
    return { y: homeWon ? 1 : 0, current: r.detail.homeWin, baseline: hi != null && ai != null && hi + ai > 0 ? hi / (hi + ai) : 0.5, day: dayOf(r.due_at) };
  });
  desc("game", "NFL games: the home team's chance", "the site's model", "the betting line's chance (de-vigged by share)", games);
  const rev = graded.filter((r) => r.kind === "revgrowth-est" && num(r.detail?.pGrow) != null && typeof r.outcome?.grew === "boolean").map((r) => ({ y: r.outcome.grew ? 1 : 0, current: r.detail.pGrow, day: dayOf(r.due_at), due: r.due_at }));
  desc("revgrowth-est", "Revenue growth: chance next quarter beats a year ago", "the site's model", "the earlier rows' rate", expanding(rev));

  // ranges: share inside the stated 80% band, by model and horizon, with a day-clustered error
  const ranges = [];
  const rr = all.filter((r) => r.kind === "m5-range" && r.graded_at && r.outcome && typeof r.outcome.inside === "object" && r.outcome.inside);
  const keys = [...new Set(rr.map((r) => `${r.detail?.model}|${r.detail?.horizon}`))].sort();
  for (const k of keys) {
    const rows = rr.filter((r) => `${r.detail?.model}|${r.detail?.horizon}` === k);
    const ins = rows.map((r) => (r.outcome.inside["0.8"] ?? r.outcome.inside["80"] ?? null)).map((v) => (v === true ? 1 : v === false ? 0 : null));
    const ok = rows.map((r, i) => [r, ins[i]]).filter(([, v]) => v != null);
    const c = S.clustered(ok.map(([, v]) => v), ok.map(([r]) => dayOf(r.due_at)));
    const [model, horizon] = k.split("|");
    ranges.push({ model, horizon, stated: 0.8, n: ok.length, periods: c.clusters, held: c.mean, se: c.se });
  }
  const counts = {};
  for (const r of all) {
    const c = (counts[r.kind] ??= { written: 0, graded: 0 });
    c.written++;
    if (r.graded_at) c.graded++;
  }
  return round({
    readAt,
    rows: all.length,
    checks: { crowdVoided: voided, crowdEligible: eligible.length, crowdQuestions: crowd.length, crowdFit: fit.length, crowdHeld: held.length, crowdAfter: crowd.filter((r) => r.period === "after").length, crowdResultMismatch: resultMismatch, btcRows: btc.length, btcFit: bFit.length, btcHeld: bHeld.length, btcAboveMismatch: btcMismatch },
    held: results,
    live,
    ranges,
    counts,
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [file, readAt] = process.argv.slice(2);
  if (!file) throw new Error("usage: models8-score.mjs <estimates.ndjson> [readAt]");
  const prior = (await import(`${OUT}?t=${Date.now()}`)).models8Results;
  if (prior) throw new Error("models8-results.ts already holds a scored answer: each held-out entry is scored once and never re-scored");
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
  const out = await score(lines, readAt ?? null);
  const head = readFileSync(OUT, "utf8").split("\n").filter((l) => l.startsWith("//")).join("\n");
  writeFileSync(OUT, `${head}\nexport const models8Results: Record<string, any> | null = ${JSON.stringify(out)};\n`);
  for (const k of ["pooled", "recalibrated", "btc15"]) {
    const c = out.held[k];
    console.log(`${k}: ${c.verdict} n=${c.result.n} days=${c.result.days} gain=${c.result.vsCurrent.mean} t=${c.result.vsCurrent.t} placebo=${c.result.placebo} adjP=${c.adjustedP} (m=${c.family.m})${c.failed.length ? ` [${c.failed.join("; ")}]` : ""}`);
  }
}
