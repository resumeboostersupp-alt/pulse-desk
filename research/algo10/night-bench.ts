// algo10: the engine's nightly step before and after this round, on the same made-up store, in memory. No network, no live
// database, no real grade: the contracts, prices and results are drawn from a fixed seed (the games are the season file's).
//   node --experimental-strip-types research/algo10/night-bench.ts run <tree root> <out.json>
//   node --experimental-strip-types research/algo10/night-bench.ts diff <before.json> <after.json>
// "run" seeds the store, walks three nights and one repeat ask, and writes every stored row with its time and query count.
// "diff" lists every stored value that is not the same, apart from times.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [, , what, a, b] = process.argv;
const H = 3600_000, DAY = 86_400_000;
const NOW = Date.parse("2026-12-28T00:40:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
let seed = 20261228;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const day3 = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getUTCFullYear()).slice(2)}${["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"][d.getUTCMonth()]}${String(d.getUTCDate()).padStart(2, "0")}`;
};

if (what === "run") {
  const root = resolve(a);
  const load = (p: string) => import(pathToFileURL(`${root}/${p}`).href);
  const { PGlite } = await import(pathToFileURL(createRequire(`${root}/package.json`).resolve("@electric-sql/pglite")).href.replace(/\.cjs$/, ".js"));
  const pg = new PGlite();
  const mig = (f: string) => readFileSync(`${root}/migrations/${f}.sql`, "utf8");
  await pg.exec(`create table kv (key text primary key, value jsonb, at timestamptz default now());
    create table estimates (id bigserial primary key, kind text not null, subject text not null, slot text not null, made_at timestamptz not null default now(), due_at timestamptz not null,
      quoted double precision, detail jsonb not null, graded_at timestamptz, hit boolean, outcome jsonb, unique (kind, subject, slot));
    ${["0355_algo1_engine", "0356_algo2_rule", "0357_algo3_skeptic", "0118_climate_reports", "0358_e2e12_climate_acis"].map(mig).join("\n")}`);
  let queries = 0;
  const said: Record<string, number> = {};
  const run = async (text: string, params: unknown[]) => {
    queries++;
    const k = text.replace(/\s+/g, " ").trim().slice(0, 90);
    said[k] = (said[k] ?? 0) + 1;
    return (await pg.query(text, params)).rows;
  };
  const sql = Object.assign(async (s: TemplateStringsArray, ...v: unknown[]) => run(s.reduce((t, x, i) => `${t}$${i}${x}`), v), { query: (t: string, p: unknown[] = []) => run(t, p) });

  const rows: unknown[][] = [];
  const add = (subject: string, group: string, made: number, due: number, price: number, y: 0 | 1, d: Record<string, unknown>) =>
    rows.push([subject, iso(made), iso(due), Math.round(price * 1000) / 1000, JSON.stringify({ group, hoursLeft: (due - made) / H, ...d }), due < NOW - H ? iso(due + H) : null, due < NOW - H ? y === 1 : null]);
  const contract = (subject: string, group: string, due: number, writes: number[], label: string, extra: (o: number) => Record<string, unknown>) => {
    const truth = (rnd() - 0.55) * 4;
    const y = rnd() < sig(truth) ? 1 : 0;
    // Our chance is too sure of itself, so the night's search has something to propose.
    const l = truth * 1.7 + (rnd() - 0.5) * 2.4, p0 = truth + (rnd() - 0.5) * 0.9;
    writes.forEach((made, i) => add(subject, group, made, due, sig(p0 + i * (truth - p0) * 0.3), y, { ours: Math.round(sig(l) * 10000) / 10000, label, ...extra(sig(l)) }));
  };
  const cities = ["KXHIGHCHI", "KXHIGHMIA", "KXHIGHAUS", "KXHIGHLAX", "KXHIGHTBOS", "KXHIGHTDC", "KXLOWTNYC"];
  const today = Math.floor(NOW / DAY) * DAY;
  for (let k = 45; k >= -1; k--) for (const c of cities) {
    const d0 = today - k * DAY, mid = 35 + Math.round(rnd() * 20);
    for (let i = 0; i < 6; i++) {
      const label = i === 0 ? `${mid - 5}° or below` : i === 5 ? `${mid + 4}° or above` : `${mid - 5 + 2 * i - 1}° to ${mid - 5 + 2 * i}°`;
      const writes = [d0 - 24 * H + 480_000, d0 - 8 * H, d0 + 480_000].filter((t) => t <= NOW);
      if (writes.length) contract(`${c}-${day3(d0)}-T${mid - 5 + 2 * i}`, "Weather", d0 + 32 * H, writes, label, (o) => (k < 3 ? { oursNws: Math.min(1, o * 1.05), oursEns: Math.min(1, o * 0.95), oursWidth: o, oursModels: o, oursJoint: o, widthV: "wx-width-v1", modelsV: "wx-models-v1", jointV: "wx-joint-v1", centre: mid, centreModels: mid, centreJoint: mid } : { oursNws: o }));
    }
  }
  const { nflSeason } = await load("src/lib/nfl-season.ts");
  const late = nflSeason.games.filter((g: { kickoff?: string; date: string }) => Date.parse(g.kickoff ?? `${g.date}T18:00:00Z`) > NOW - 33 * DAY);
  for (const g of late) {
    const at = Date.parse(g.kickoff ?? `${g.date}T18:00:00Z`);
    const seg = `${day3(at - 5 * H)}${g.away}${g.home}`;
    for (const l of g.lines) for (const [series, col, word, steps] of [["KXNFLRSHYDS", "ry", "rushyds", [20, 40]], ["KXNFLRECYDS", "recy", "recyds", [20, 40]], ["KXNFLREC", "rec", "rec", [3, 5]]] as const) {
      if (!l[col]) continue;
      for (const n of steps) contract(`${series}-${seg}-${l.team}${l.name.replace(/[^A-Za-z]/g, "").toUpperCase()}-${n}`, "Props", at + 4 * H, [at - 90 * H, at - 40 * H, at - 14 * H], `${l.name} ${n}+ ${word}`, (o) => ({ oursInj: o, pastGames: 6, pastAverage: n * 1.1, ...(at > NOW - 10 * DAY ? { oursShape: o * 0.98, oursLine: o, shapeV: "props-shape-v1" } : {}) }));
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    const col = (k: number) => part.map((r) => r[k]);
    await pg.query(`insert into estimates (kind, subject, slot, made_at, due_at, quoted, detail, graded_at, hit)
      select 'crowd', s, m, m::timestamptz, d::timestamptz, q, j::jsonb, g::timestamptz, h from unnest($1::text[], $2::text[], $3::text[], $4::float8[], $5::text[], $6::text[], $7::boolean[]) as x(s, m, d, q, j, g, h) on conflict do nothing`, [0, 1, 2, 3, 4, 5, 6].map(col));
  }
  for (const st of ["KMDW", "KMIA", "KAUS", "KLAX", "KBOS", "KDCA", "KNYC"]) for (let k = 90; k > 0; k--)
    await pg.query("insert into climate_reports (station, day, source, high, low, precip, final) values ($1, $2::date, 'ncei', $3, $4, $5, true)", [st, iso(today - k * DAY).slice(0, 10), 40 + Math.round(rnd() * 20), 25 + Math.round(rnd() * 12), rnd() < 0.3 ? Math.round(rnd() * 100) / 100 : 0]);
  // Fourteen earlier proposals, as the live store holds, so their track record and the skeptic's verdicts are written too.
  const cells = [["Weather", "all", "all"], ["Props", "all", "all"], ...cities.slice(0, 6).map((c) => ["Weather", "sub", c]), ...["rushing yards", "receiving yards", "receptions"].map((c) => ["Props", "sub", c]), ...["36-48", "72-120"].map((c) => ["Props", "lead", c]), ["Weather", "lead", "24-36"]];
  for (const [i, [g, d, c]] of cells.entries())
    await pg.query(`insert into algo_proposals (key, family, grp, dim, cell, rule, params, evidence, expected, first_night, last_night) values ($1, 'shrink', $2, $3, $4, 'r', $5::jsonb, $6::jsonb, 'e', $7::date, $7::date)`,
      [`shrink|${g}|${d}|${c}`, g, d, c, JSON.stringify({ w: 0.6 + i * 0.02, base: 0.4 }), JSON.stringify({ splitDay: iso(today - 12 * DAY).slice(0, 10), testT: 2.1 + i * 0.05 }), iso(today - 5 * DAY).slice(0, 10)]);
  await pg.exec("analyze estimates");

  const { setAlgoEngine } = await load("src/lib/algo1/engine.server.ts");
  const { runAlgoNightly } = await load("src/lib/algo2/nightly.server.ts");
  await setAlgoEngine(sql, true, NOW);
  const nights: Array<{ at: string; ms: number; queries: number; note: string }> = [];
  for (const at of [NOW, NOW + H, NOW + DAY, NOW + 2 * DAY]) {
    const [q0, t0] = [queries, performance.now()];
    const note = await runAlgoNightly(sql, at);
    nights.push({ at: iso(at), ms: Math.round(performance.now() - t0), queries: queries - q0, note });
  }
  const dump = async (q: string) => (await pg.query(q)).rows;
  const out = {
    crowdRows: rows.length, contracts: new Set(rows.map((r) => r[0])).size, nights, said,
    tables: {
      algo_nightly: await dump("select night::text, version, tries, tries_p, summary from algo_nightly order by 1"),
      algo_track: await dump("select key, night::text, first_night::text, rows, days, gain, t, ci_lo, ci_hi, status, registered_as, verdict, judged_on::text from algo_track order by 1, 2"),
      algo_proposals: await dump("select key, family, grp, dim, cell, rule, params, evidence, expected, covered_by, status, registered_as, first_night::text, last_night::text, nights, skeptic, skeptic_night::text from algo_proposals order by 1"),
      algo_rule_weights: await dump("select to_jsonb(w) - 'written_at' - 'at' as w from algo_rule_weights w order by to_jsonb(w)->>'grp', to_jsonb(w)->>'night'"),
      algo_rule_blend: await dump("select to_jsonb(w) - 'written_at' - 'at' as w from algo_rule_blend w order by to_jsonb(w)->>'subject'"),
      estimates: await dump("select count(*)::int as n, md5(string_agg(subject || slot || detail::text || coalesce(hit::text, ''), '|' order by id)) as sum from estimates"),
      heartbeat: await dump("select key, value->>'note' as note from kv where key = 'feed:algo-engine'"),
    },
  };
  writeFileSync(b, JSON.stringify(out));
  console.log(JSON.stringify({ root: a, crowdRows: out.crowdRows, contracts: out.contracts, nights, proposals: out.tables.algo_proposals.length, track: out.tables.algo_track.length, blends: out.tables.algo_rule_blend.length }, null, 1));
  process.exit(0);
}

if (what === "diff") {
  const [x, y] = [a, b].map((f) => JSON.parse(readFileSync(f, "utf8")));
  const out: string[] = [];
  const walk = (p: string, u: unknown, v: unknown): void => {
    if (/\.ms(\.|$)/.test(p)) return; // run times
    if (u && v && typeof u === "object" && typeof v === "object") {
      for (const k of new Set([...Object.keys(u), ...Object.keys(v)])) walk(`${p}.${k}`, (u as Record<string, unknown>)[k], (v as Record<string, unknown>)[k]);
    } else if (JSON.stringify(u) !== JSON.stringify(v)) out.push(`${p}: ${JSON.stringify(u)?.slice(0, 60)} -> ${JSON.stringify(v)?.slice(0, 60)}`);
  };
  walk("", x.tables, y.tables);
  const kinds = new Map<string, number>();
  for (const l of out) {
    const k = l.split(": ")[0].replace(/\.\d+(?=\.|$)/g, "[]");
    kinds.set(k, (kinds.get(k) ?? 0) + 1);
  }
  const sum = (f: typeof x, k: "ms" | "queries") => f.nights.map((n: Record<string, number>) => n[k]).join(" / ");
  console.log(`rows ${x.crowdRows}, contracts ${x.contracts}\nqueries, night 1 / repeat ask / night 2 / night 3: before ${sum(x, "queries")}, after ${sum(y, "queries")}\nms: before ${sum(x, "ms")}, after ${sum(y, "ms")}\nstored values that differ (times left out): ${out.length}`);
  for (const [k, n] of kinds) console.log(`  ${k} (${n})`);
  console.log(out.filter((l) => !/\.history|\.censor|\.replay|\.self/.test(l)).slice(0, 40).join("\n") || "nothing outside history, censor, replay and the self notes");
}
