// weak2 (W3, 2026-12-23): the descriptive read 2026-12-23-weak2-bet-input-age-read, from saved reads of the estimates
// table (the deployed read-only route /api/jobs?backup=page&table=estimates, read inside the database window; kept
// outside the repo). No network. Decides nothing.
//
//   node --experimental-strip-types scripts/weak2-input-age.mjs <estimates.ndjson> [<later-rows.ndjson> ...] --read-at <iso>
//
// Writes src/lib/weak2/input-age-results.ts. Each input file holds one estimates row per line (later files may hold rows
// already in an earlier one; the later copy of an id wins, as it was read later).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const OUT = `${ROOT}src/lib/weak2/input-age-results.ts`;
export const REGISTER_ID = "2026-12-23-weak2-bet-input-age-read";

/** The props model's missing finished weeks of box scores when a row was written (the registered buckets), or null. */
export function propsLag(madeAt) {
  const t = Date.parse(madeAt);
  if (!Number.isFinite(t) || t < Date.parse("2026-12-02T00:00:00Z")) return null;
  if (t < Date.parse("2026-12-08T00:00:00Z")) return "lag 0 (early)";
  if (t < Date.parse("2026-12-15T00:00:00Z")) return "lag 1";
  if (t < Date.parse("2026-12-20T21:01:00Z")) return "lag 2";
  return "lag 0 (late)";
}

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const dayOf = (iso) => new Date(iso).toISOString().slice(0, 10);
const r4 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);
const q = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
};

export async function read(lines, readAt) {
  const S = await import(`${ROOT}src/lib/models8/score.ts`);
  const byId = new Map();
  for (const l of lines) {
    if (!l.trim()) continue;
    const r = JSON.parse(l);
    byId.set(r.id, r);
  }
  const crowd = [...byId.values()].filter((r) => r.kind === "crowd");
  // ---- per group: rows, graded first-day rows (models8's eligibility), whether any row stores a price read time
  const eligible = crowd.filter((r) => r.graded_at && typeof r.hit === "boolean" && num(r.detail?.ours) != null && r.detail.ours > 0 && r.detail.ours < 1 && num(r.quoted) != null && r.quoted > 0 && r.quoted < 1);
  const first = new Map();
  for (const r of eligible) {
    const prev = first.get(r.subject);
    if (!prev || Date.parse(r.made_at) < Date.parse(prev.made_at) || (r.made_at === prev.made_at && r.id < prev.id)) first.set(r.subject, r);
  }
  const PRICE_TIME = ["priceAt", "readAt", "quotedAt", "boardAt"];
  const groups = {};
  for (const r of crowd) {
    const g = String(r.detail?.group ?? "other");
    const s = (groups[g] ??= { rows: 0, days: new Set(), gradedFirstDay: 0, withPriceTime: 0, firstMade: null, lastMade: null });
    s.rows++;
    s.days.add(dayOf(r.made_at));
    if (PRICE_TIME.some((k) => r.detail?.[k] != null)) s.withPriceTime++;
    if (!s.firstMade || r.made_at < s.firstMade) s.firstMade = r.made_at;
    if (!s.lastMade || r.made_at > s.lastMade) s.lastMade = r.made_at;
  }
  for (const r of first.values()) groups[String(r.detail?.group ?? "other")].gradedFirstDay++;
  const groupOut = Object.fromEntries(Object.entries(groups).sort().map(([g, s]) => [g, { rows: s.rows, days: s.days.size, gradedFirstDay: s.gradedFirstDay, withPriceTime: s.withPriceTime, firstMade: s.firstMade, lastMade: s.lastMade }]));
  // ---- props by input lag
  const props = [...first.values()].filter((r) => r.detail?.group === "Props");
  const cell = (rows) => {
    const c = S.compare(rows.map((r) => ({ y: r.hit ? 1 : 0, current: r.detail.ours, challenger: r.detail.ours, baseline: r.quoted, day: dayOf(r.due_at) })), false);
    return { n: c.n, days: c.days, brierOurs: r4(c.brier?.current ?? null), brierPrice: r4(c.brier?.baseline ?? null), gap: r4(c.vsBaseline.mean == null ? null : -c.vsBaseline.mean), t: c.vsBaseline.t == null ? null : Math.round(-c.vsBaseline.t * 100) / 100 };
  };
  const buckets = ["lag 0 (early)", "lag 1", "lag 2", "lag 0 (late)"];
  const propsOut = { excludedBefore20261202: props.filter((r) => propsLag(r.made_at) == null).length, byLag: Object.fromEntries(buckets.map((b) => [b, cell(props.filter((r) => propsLag(r.made_at) === b))])) };
  propsOut.byLag["lag 1-2 pooled"] = cell(props.filter((r) => /lag [12]$/.test(propsLag(r.made_at) ?? "")));
  propsOut.byLag["lag 0 pooled"] = cell(props.filter((r) => /lag 0/.test(propsLag(r.made_at) ?? "")));
  // ---- weather input age (rows that store it; written since audit14's deploy)
  const weather = crowd.filter((r) => r.detail?.group === "Weather");
  const timed = weather.filter((r) => r.detail?.forecastAt != null || r.detail?.correctionAt != null);
  const ageMin = (r, k) => (r.detail?.[k] ? (Date.parse(r.made_at) - Date.parse(r.detail[k])) / 60_000 : null);
  const ages = (k) => {
    const xs = timed.map((r) => ageMin(r, k)).filter((x) => x != null && Number.isFinite(x));
    return { n: xs.length, medianMin: r4(q(xs, 0.5)), p90Min: r4(q(xs, 0.9)), maxMin: r4(xs.length ? xs.reduce((m, x) => (x > m ? x : m), -Infinity) : null), over1h: xs.filter((x) => x > 60).length, over6h: xs.filter((x) => x > 360).length };
  };
  const uncorrected = (rows) => ({ rows: rows.length, oursEqualsRaw: rows.filter((r) => num(r.detail?.oursRaw) != null && Math.abs(r.detail.ours - r.detail.oursRaw) < 1e-12).length, withRaw: rows.filter((r) => num(r.detail?.oursRaw) != null).length });
  const firstTimed = timed.length ? timed.map((r) => r.made_at).sort()[0] : null;
  const weatherOut = {
    rowsWithInputTimes: timed.length,
    firstWithInputTimes: firstTimed,
    forecastAge: ages("forecastAt"),
    correctionAge: ages("correctionAt"),
    uncorrectedBefore: uncorrected(weather.filter((r) => !firstTimed || r.made_at < firstTimed)),
    uncorrectedAfter: uncorrected(weather.filter((r) => firstTimed && r.made_at >= firstTimed)),
  };
  return { registerId: REGISTER_ID, verdict: "descriptive record", readAt, rows: byId.size, crowdRows: crowd.length, maxId: [...byId.keys()].reduce((m, k) => (k > m ? k : m), 0), groups: groupOut, props: propsOut, weather: weatherOut };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--read-at");
  const readAt = at >= 0 ? args[at + 1] : null;
  const files = args.filter((a, i) => a !== "--read-at" && i !== at + 1);
  if (!files.length || !readAt) {
    console.error("usage: weak2-input-age.mjs <estimates.ndjson> [...] --read-at <iso>");
    process.exit(2);
  }
  const lines = files.flatMap((f) => readFileSync(f, "utf8").split("\n"));
  const out = await read(lines, readAt);
  const body = `// Generated by scripts/weak2-input-age.mjs from saved reads of the estimates table (register ${REGISTER_ID}).\n// Descriptive only: decides nothing and changes no verdict, pick, weight or page. Not advice.\nexport const weak2InputAge = ${JSON.stringify(out, null, 1)} as const;\n`;
  writeFileSync(OUT, body);
  console.log(JSON.stringify(out, null, 1));
}
