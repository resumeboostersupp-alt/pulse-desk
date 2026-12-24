// weak3 (owner 2026-12-24: "our pick needs to be unique"): the descriptive read registered as
// 2026-12-24-weak3-pick-gap-why-read. Reads saved copies of the estimates table (ndjson, one row a line; kept outside
// the repo) and writes src/lib/weak3/pick-gap-results.ts. No network, no database.
//   node scripts/weak3-pick-gap.mjs <estimates.ndjson> [<more.ndjson> ...]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const GROUPS = ["Props", "Weather"];
const LEADS = [["under 6 h", 0, 6], ["6 to 24 h", 6, 24], ["24 to 48 h", 24, 48], ["over 48 h", 48, Infinity]];

/** models8's eligibility, first made row per subject, Props and Weather only. */
export function eligibleRows(rows) {
  const first = new Map();
  for (const r of rows) {
    const d = r?.detail ?? {};
    if (r?.kind !== "crowd" || !GROUPS.includes(d.group)) continue;
    if (r.hit !== true && r.hit !== false) continue;
    const ours = Number(d.ours), price = Number(r.quoted);
    if (!(ours > 0 && ours < 1 && price > 0 && price < 1)) continue;
    const seen = first.get(r.subject);
    if (seen && seen.made_at <= r.made_at) continue;
    first.set(r.subject, { ...r, ours, price, y: r.hit ? 1 : 0, day: String(r.due_at).slice(0, 10), group: d.group, hoursLeft: Number(d.hoursLeft), title: String(d.title ?? ""), label: String(d.label ?? "") });
  }
  return [...first.values()];
}

function murphy(ps, ys) {
  const n = ps.length;
  if (!n) return null;
  const o = ys.reduce((a, b) => a + b, 0) / n;
  const bands = Array.from({ length: 10 }, () => ({ n: 0, f: 0, y: 0 }));
  for (let i = 0; i < n; i++) {
    const b = bands[Math.min(9, Math.floor(ps[i] * 10))];
    b.n++; b.f += ps[i]; b.y += ys[i];
  }
  let rel = 0, res = 0;
  for (const b of bands) if (b.n) { rel += b.n * (b.f / b.n - b.y / b.n) ** 2; res += b.n * (b.y / b.n - o) ** 2; }
  const r6 = (x) => Math.round(x * 1e6) / 1e6;
  return { brier: r6(ps.reduce((a, p, i) => a + (p - ys[i]) ** 2, 0) / n), reliability: r6(rel / n), resolution: r6(res / n), uncertainty: r6(o * (1 - o)), said: r6(ps.reduce((a, b) => a + b, 0) / n), happened: r6(o) };
}

/** Brier gap (ours minus price) with a t clustered by due day (CR1). */
function gap(rows) {
  const n = rows.length;
  const days = new Map();
  for (const r of rows) {
    const d = (r.ours - r.y) ** 2 - (r.price - r.y) ** 2;
    days.set(r.day, (days.get(r.day) ?? 0) + d);
  }
  const G = days.size;
  if (n < 50 || G < 3) return { n, days: G, gap: null, t: null, note: "too few" };
  const mean = [...days.values()].reduce((a, b) => a + b, 0) / n;
  // CR1 for a mean: SE^2 = G/(G-1) * sum_g (S_g - n_g mean)^2 / n^2
  const ng = new Map();
  for (const r of rows) ng.set(r.day, (ng.get(r.day) ?? 0) + 1);
  let v = 0;
  for (const [k, s] of days) v += (s - ng.get(k) * mean) ** 2;
  const se = Math.sqrt((G / (G - 1)) * v) / n;
  const r6 = (x) => Math.round(x * 1e6) / 1e6;
  return { n, days: G, gap: r6(mean), t: se > 0 ? Math.round((mean / se) * 100) / 100 : null };
}

/** The props row's label is "<player> <threshold>+ <stat>", stat one of props.ts PROP_STATS (rush, recyds, rec). */
export const statOf = (label) => ({ rush: "rushing yards", recyds: "receiving yards", rec: "receptions" })[String(label).trim().split(/\s+/).pop()] ?? "other";
const kindOf = (title) => (/\bhigh\b/i.test(title) ? "high" : /\blow\b/i.test(title) ? "low" : "other");
const stationOf = (title) => title.replace(/\s+(high|low),.*$/i, "").trim() || "?";

export function pickGap(rows) {
  const out = {};
  for (const g of GROUPS) {
    const rs = rows.filter((r) => r.group === g);
    const split = (keyOf) => {
      const m = new Map();
      for (const r of rs) { const k = keyOf(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
      return Object.fromEntries([...m.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, list]) => [k, gap(list)]));
    };
    const byLead = {};
    for (const [name, lo, hi] of LEADS) byLead[name] = gap(rs.filter((r) => Number.isFinite(r.hoursLeft) && r.hoursLeft >= lo && r.hoursLeft < hi));
    out[g] = {
      rows: rs.length,
      from: rs.map((r) => r.day).sort()[0] ?? null,
      to: rs.map((r) => r.day).sort().at(-1) ?? null,
      all: gap(rs),
      ours: murphy(rs.map((r) => r.ours), rs.map((r) => r.y)),
      price: murphy(rs.map((r) => r.price), rs.map((r) => r.y)),
      byLead,
      ...(g === "Props" ? { byStat: split((r) => statOf(r.label)) } : { byKind: split((r) => kindOf(r.title)), byStation: split((r) => stationOf(r.title)) }),
    };
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const files = process.argv.slice(2);
  if (!files.length) throw new Error("give the saved estimates reads (ndjson)");
  const all = [];
  let maxId = 0;
  for (const f of files) for (const line of readFileSync(f, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    if (typeof r.detail === "string") try { r.detail = JSON.parse(r.detail); } catch { r.detail = {}; }
    all.push(r);
    maxId = Math.max(maxId, Number(r.id) || 0);
  }
  const groups = pickGap(eligibleRows(all));
  const result = { registerId: "2026-12-24-weak3-pick-gap-why-read", verdict: "descriptive record", readAt: "2026-12-23T12:00:09Z", computedAt: new Date().toISOString(), rows: all.length, maxId, groups };
  const target = fileURLToPath(new URL("../src/lib/weak3/pick-gap-results.ts", import.meta.url));
  writeFileSync(target, `// Generated by scripts/weak3-pick-gap.mjs from saved reads of the estimates table (register 2026-12-24-weak3-pick-gap-why-read).\n// Descriptive only: decides nothing and changes no verdict, pick, weight or page. Not advice.\nexport const weak3PickGap = ${JSON.stringify(result, null, 1)};\n`);
  console.log(JSON.stringify(groups, null, 1).slice(0, 6000));
}
