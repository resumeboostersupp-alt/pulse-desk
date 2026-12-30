// rise1 item c: the sheet the 200 rises of the hand check are read from. Closes, volumes and stored splits of our own
// history and Yahoo's cached closes, up to the listed day and never past it. The sheet stays outside the repository.
//   node --max-old-space-size=6000 --experimental-strip-types scripts/rise1-hand.mjs <closes dir> <hand-200.jsonl> <yahoo cache dir> <sheet.txt>
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { load } from "./rise1-list.mjs";
import { yahooDays } from "./rise1-check.mjs";

const [dir, hand, cache, out] = process.argv.slice(2);
const x = load(dir), by = new Map(x.stocks.map((s) => [s.s, s]));
const n = (v, k = 4) => (v == null ? "-" : Number(v.toPrecision(k)).toString());
const short = (v) => (v == null ? "-" : v >= 1e6 ? `${(v / 1e6).toPrecision(3)}M` : `${(v / 1e3).toPrecision(3)}k`);
const lines = [];
readFileSync(hand, "utf8").trim().split("\n").map((l) => JSON.parse(l)).forEach((r, k) => {
  const s = by.get(r.s), a = s.d.indexOf(r.from), t = s.d.indexOf(r.to), q = r.s.replace(/\./g, "-");
  const files = [`${cache}/entry-oc-yahoo-${q}.json`, `${cache}/cheap-stocks-yahoo-${q}.json`].filter(existsSync).map((f) => yahooDays(JSON.parse(readFileSync(f, "utf8"))));
  const y = files.find((m) => m.has(r.from) && m.has(r.to)) ?? null, part = y ?? files.find((m) => m.has(r.to)) ?? null;
  const yg = y ? y.get(r.to).c / y.get(r.from).c - 1 : null;
  const steps = [];
  for (let i = a + 1; i <= t; i++) steps.push([Math.abs(Math.log(s.c[i] / s.c[i - 1])), i]);
  const usual = (i) => { const v = s.vol.slice(Math.max(0, i - 20), i).filter((z) => z > 0).sort((p, z) => p - z); return v[v.length >> 1] ?? null; };
  const top = steps.sort((p, z) => z[0] - p[0]).slice(0, r.w === 1 ? 1 : 4).map(([, i]) => `${s.d[i]} ${n(s.c[i - 1])}>${n(s.c[i])} (${((s.c[i] / s.c[i - 1] - 1) * 100).toFixed(0)}%, ${short(s.vol[i])} sh, usual ${short(usual(i))}${part?.has(s.d[i]) && part.has(s.d[i - 1]) ? `, Y ${((part.get(s.d[i]).c / part.get(s.d[i - 1]).c - 1) * 100).toFixed(0)}%` : ""})`);
  const splits = [];
  for (let i = 1; i < s.d.length && i <= t; i++) { const f = s.traded[i - 1] / s.c[i - 1] / (s.traded[i] / s.c[i]); if (Math.abs(f - 1) > 0.02 && i >= a - 5) splits.push(`${s.d[i]} x${n(f, 3)}`); }
  const before = s.c.slice(Math.max(0, a - 4), a + 1).map((c) => n(c)).join(" "), last = s.c.slice(Math.max(a, t - 4), t + 1).map((c) => n(c)).join(" ");
  lines.push(`${k + 1}. ${r.s} w${r.w} ${r.from}>${r.to} gain ${(r.gain * 100).toFixed(0)}% Y ${yg == null ? "none" : `${(yg * 100).toFixed(0)}%`} | traded ${n(r.price)} | ${before} .. ${last} | ${top.join("; ")}${splits.length ? ` | SPLITS ${splits.join(", ")}` : ""}`);
});
writeFileSync(out, `${lines.join("\n")}\n`);
