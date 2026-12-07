// Eye-check helper for the freeze (build plan step 0): draws a seeded random sample of up to 200
// markets per category, computes each anchor with anchors.mjs, and writes one line per market with
// the title next to the anchor so a person can read them. It also marks lines that an automatic
// text check finds doubtful (marked '?'), to be read first. Non-result fields only.
//
// Usage:
//   node scripts/atlas/check-anchors.mjs kalshi <k_sample.json from build-tables.mjs> <out.txt> [perCat=200]
//   node scripts/atlas/check-anchors.mjs polymarket <out.txt> [perCat=200]
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { POLY, readColumns, ms, nyDate, fmtNY, rng, dayDiff, HOUR, DAY } from "./archive-io.mjs";
import { kalshiAnchor, polymarketAnchor, parseTextDate, parseTickerDate, slugDate, kalshiSeriesTable } from "./anchors.mjs";
import { classifyKalshiSeries, atlasCategory, SCHEDULED_CATS } from "./kalshi-classify.mjs";
import { classify } from "./polymarket-classify.mjs";

const [mode, a1, a2, a3] = process.argv.slice(2);
const R = rng(1202);
const shortT = (x, n = 96) => String(x ?? "").replace(/\*/g, "").replace(/\s+/g, " ").slice(0, n);

function drawWeighted(groups, per) {
  // groups: [{ w, rows }] ; draw `per` rows, picking a group with probability ∝ w, then a row without replacement
  const out = []; const pool = groups.map((g) => ({ w: g.w, rows: [...g.rows] })).filter((g) => g.rows.length);
  while (out.length < per && pool.length) {
    let tot = 0; for (const g of pool) tot += g.w; let x = R() * tot, i = 0;
    for (; i < pool.length - 1; i++) { x -= pool[i].w; if (x <= 0) break; }
    const g = pool[i]; const j = Math.floor(R() * g.rows.length); out.push(g.rows[j]); g.rows.splice(j, 1);
    if (!g.rows.length) pool.splice(i, 1);
  }
  return out;
}

if (mode === "kalshi") {
  const per = +(a3 ?? 200);
  const sample = JSON.parse(readFileSync(a1, "utf8")); const table = kalshiSeriesTable();
  const byCat = new Map();
  for (const [s, r] of Object.entries(sample)) {
    const info = table[s]; if (!info) continue;
    const c = classifyKalshiSeries(s, info.title0); const cat = atlasCategory(c);
    if (cat.includes("parlays")) continue;
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push({ w: r.seen, rows: r.rows.map((x) => ({ ...x, series: s })) });
  }
  const lines = []; const summary = {};
  for (const cat of [...byCat.keys()].sort()) {
    const rows = drawWeighted(byCat.get(cat), per);
    const S = (summary[cat] = { n: rows.length, anchored: 0, drops: {}, rules: {}, flagged: 0 });
    lines.push(`\n=== ${cat}  (${rows.length})`);
    for (const m of rows) {
      const a = kalshiAnchor({ ticker: m.ticker, event_ticker: m.event_ticker, title: m.title, open_time: m.open_time, close_time: m.close_time });
      if (a.drop) { S.drops[a.drop] = (S.drops[a.drop] ?? 0) + 1; lines.push(`  DROP ${a.drop} | ${m.event_ticker} | ${shortT(m.title)}`); continue; }
      S.anchored++; S.rules[a.rule] = (S.rules[a.rule] ?? 0) + 1;
      const flags = [];
      const td = parseTickerDate(m.event_ticker);
      const tx = parseTextDate(m.title, td ? td.date : nyDate(m.open_time));
      const ad = nyDate(a.anchor);
      const info = table[m.series];
      if (Number.isFinite(m.open_time) && a.anchor < m.open_time - DAY) flags.push("anchor before open");
      if (Number.isFinite(m.open_time) && a.anchor > m.open_time + 4 * 365 * DAY) flags.push("anchor > 4y after open");
      if (a.rule.startsWith("kalshi game")) {
        if (td && ad !== td.date && !a.rule.includes("kickoff")) flags.push("game date != ticker date");
        if (a.rule.includes("kickoff") && Math.abs(dayDiff(td.date, ad)) > 0) flags.push("kickoff date != ticker date");
      } else if (SCHEDULED_CATS.has(c(m.series)) && !a.rule.includes("deadline")) {
        // scheduled categories: the close is not outcome-driven, so it may be compared
        if (Number.isFinite(m.close_time) && Math.abs(a.anchor - m.close_time) > HOUR) flags.push(`anchor-close ${((a.anchor - m.close_time) / HOUR).toFixed(1)}h`);
        if (tx && tx.precision === "day" && ![0, info?.offset ?? 0].includes(dayDiff(tx.date, ad))) flags.push(`title date ${tx.date}`);
      } else {
        if (tx && a.rule.includes("ticker date")) flags.push("title date ignored");
        if (tx && !a.rule.includes("ticker date") && nyDate(a.anchor) !== tx.date) flags.push("anchor day != title date");
        if (!tx && a.rule.includes("ticker date")) flags.push("from ticker only");
      }
      if (flags.length) S.flagged++;
      lines.push(`  ${flags.length ? "?" : " "} ${fmtNY(a.anchor).padEnd(20)} ${a.rule.replace("kalshi ", "").padEnd(44).slice(0, 44)} | ${m.event_ticker.padEnd(30).slice(0, 30)} | ${shortT(m.title)}${flags.length ? "   <" + flags.join("; ") + ">" : ""}`);
    }
  }
  writeFileSync(a2, JSON.stringify(summary, null, 1) + "\n" + lines.join("\n"));
  console.log(JSON.stringify(summary, null, 1));
  function c(series) { return classifyKalshiSeries(series, table[series].title0).cat; }
} else if (mode === "polymarket") {
  const per = +(a2 ?? 200);
  const all = [];
  for (const f of readdirSync(POLY + "markets/").filter((x) => x.endsWith(".parquet")).sort()) {
    for (const r of await readColumns(POLY + "markets/" + f, ["question", "slug", "outcomes", "end_date", "created_at"])) {
      let outs = []; try { outs = JSON.parse(r.outcomes || "[]"); } catch { /* ignored */ }
      if (outs.length !== 2) continue; // entry 1 excludes the 3-7 outcome markets
      const [cat, sub] = classify(r.question, r.slug, outs);
      const key = cat === "crypto up/down" ? `${cat} ${sub}` : cat;
      all.push({ key, cat, sub, q: r.question, question: r.question, slug: r.slug, end: ms(r.end_date), created: ms(r.created_at) });
    }
  }
  const byCat = new Map(); for (const m of all) { if (!byCat.has(m.key)) byCat.set(m.key, []); byCat.get(m.key).push(m); }
  const lines = []; const summary = {};
  for (const key of [...byCat.keys()].sort()) {
    const rows = drawWeighted([{ w: 1, rows: byCat.get(key) }], per);
    const S = (summary[key] = { markets: byCat.get(key).length, n: rows.length, anchored: 0, drops: {}, rules: {}, flagged: 0 });
    lines.push(`\n=== ${key}  (${rows.length} of ${byCat.get(key).length})`);
    for (const m of rows) {
      const a = polymarketAnchor(m);
      if (a.drop) { S.drops[a.drop] = (S.drops[a.drop] ?? 0) + 1; lines.push(`  DROP ${a.drop} | end ${fmtNY(m.end)} | ${m.slug.slice(0, 50)} | ${shortT(m.q)}`); continue; }
      S.anchored++; S.rules[a.rule] = (S.rules[a.rule] ?? 0) + 1;
      const flags = []; const ad = nyDate(a.anchor);
      const sd = slugDate(m.slug);
      if (a.rule.startsWith("game")) { if (sd && ad !== sd) flags.push("kickoff date != slug date"); }
      else {
        const tx = parseTextDate(m.q, Number.isFinite(m.created) ? nyDate(m.created) : null, 0);
        if (tx && tx.precision === "day" && Math.abs(dayDiff(tx.date, ad)) > 1) flags.push(`question date ${tx.date}`);
        if (Number.isFinite(m.created) && a.anchor < m.created - DAY) flags.push("anchor before created");
        if (sd && Math.abs(dayDiff(sd, ad)) > 1) flags.push(`slug date ${sd}`);
      }
      if (a.qChanged) flags.push("question date used");
      if (flags.length) S.flagged++;
      const extra = a.sT ? ` S:${fmtNY(a.sT).slice(11)}` : a.gT ? ` G:${fmtNY(a.gT).slice(11)}` : "";
      lines.push(`  ${flags.length ? "?" : " "} ${fmtNY(a.anchor).padEnd(20)}${extra.padEnd(12)} ${a.rule.slice(0, 34).padEnd(34)} | end ${fmtNY(m.end).padEnd(20)} | ${m.slug.slice(0, 44).padEnd(44)} | ${shortT(m.q, 90)}${flags.length ? "   <" + flags.join("; ") + ">" : ""}`);
    }
  }
  writeFileSync(a1, JSON.stringify(summary, null, 1) + "\n" + lines.join("\n"));
  console.log(JSON.stringify(summary, null, 1));
} else {
  console.error("usage: check-anchors.mjs kalshi <sample.json> <out.txt> | polymarket <out.txt>");
  process.exit(2);
}
