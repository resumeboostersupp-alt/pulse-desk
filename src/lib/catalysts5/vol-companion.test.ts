// models9 (register 2026-12-14-m9-catalysts5-vol-companion): the catalysts5 study's volatility companion. Synthetic
// fixtures only (the study runs in GitHub Actions on the deployed stores).
import test from "node:test";
import assert from "node:assert/strict";
import { mulberry32, runStudy, setupLift, prepare, vol20, VOL_COMPANION_ID, type StudySymbol } from "./study.ts";

const DAYS = (() => {
  const out: string[] = [];
  let t = Date.parse("2022-01-03T00:00:00Z");
  while (out.length < 600) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
    t += 86_400_000;
  }
  return out;
})();

test("vol20: the sd of the 20 log returns ending at the close before t, never the session's own move", () => {
  const rnd = mulberry32(3);
  const c = Array.from({ length: 60 }, (_, i) => 10 * Math.exp(Math.sin(i) * 0.1 + rnd() * 0.05));
  const v = vol20(c);
  assert.ok(Number.isNaN(v[20]));
  for (const t of [21, 40, 59]) {
    const r = Array.from({ length: 20 }, (_, j) => Math.log(c[t - 20 + j] / c[t - 21 + j]));
    const m = r.reduce((a, b) => a + b, 0) / 20;
    const sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / 19);
    assert.ok(Math.abs(v[t] - sd) < 1e-12, `t ${t}`);
  }
  const c2 = c.slice();
  c2[40] = c2[40] * 3; // the session's own move does not enter vol[40]
  assert.equal(vol20(c2)[40], v[40]);
});

/** Half the stocks swing hard and have unexplained +60% runs; an 'offering' lands only on those, at random times. */
function volatileWorld(seed = 11): StudySymbol[] {
  const rnd = mulberry32(seed);
  const out: StudySymbol[] = [];
  for (let k = 0; k < 200; k++) {
    const wild = k % 2 === 0;
    const c: number[] = [];
    let px = 20;
    for (let i = 0; i < DAYS.length; i++) {
      px *= Math.exp((rnd() - 0.5) * (wild ? 0.12 : 0.02));
      c.push(px);
    }
    const ev: StudySymbol["ev"] = [];
    if (wild) {
      for (let r = 0; r < 4; r++) {
        const at = 70 + Math.floor(rnd() * 500);
        for (let j = at; j < c.length; j++) c[j] *= 1.6;
      }
      for (let e = 0; e < 3; e++) ev.push([DAYS[80 + Math.floor(rnd() * 440)], "offering"]);
    }
    out.push({ s: `V${k}`, src: "cd", ind: null, d: DAYS, c: c.map((x) => Math.max(x, 0.6)), v: null, ev });
  }
  return out;
}

test("an event that only lands on volatile stocks: the companion's lift is far below the parent's", () => {
  const r = runStudy({ symbols: volatileWorld(), spy: null, fomc: [] });
  const vc = r.volCompanion!;
  assert.equal(vc.registerId, VOL_COMPANION_ID);
  assert.equal(vc.types.length, r.types.length);
  const parent = r.types.find((t) => t.type === "offering")!;
  const comp = vc.types.find((t) => t.type === "offering")!;
  assert.equal(comp.n, parent.n);
  assert.equal(comp.hits, parent.hits);
  assert.ok((parent.lift ?? 0) > 1.5, `parent lift ${parent.lift}`);
  assert.ok((comp.lift ?? 9) < (parent.lift ?? 0) * 0.8, `companion ${comp.lift} vs parent ${parent.lift}`);
  const ev = vc.eventVol.find((x) => x.type === "offering")!;
  assert.ok(ev.topTercile / ev.events > 0.5, JSON.stringify(ev));
});

test("the parent's set-up lift is unchanged by the strata hook (default = price band)", () => {
  const all = volatileWorld(5).map(prepare);
  const a = setupLift(all, null, () => undefined);
  const b = setupLift(all, null, () => undefined, (p, d) => p.band[d]);
  assert.deepEqual(a, b);
});

test("the history line carries the companion in the entry's words", async () => {
  const { historyLine, volCompanionWords } = await import("./study-view.ts");
  const r = runStudy({ symbols: volatileWorld(), spy: null, fomc: [] });
  const stored = { ...r, ranAt: "2026-12-15T00:00:00Z", commit: null, registerHash: "x", dataHash: "y", parts: 1, congressMatched: 0 };
  const parent = r.types.find((t) => t.type === "offering")!;
  const comp = r.volCompanion!.types.find((t) => t.type === "offering")!;
  const words = volCompanionWords(stored, "offering");
  assert.match(words, /Against stocks equally volatile that day: \d+\.\dx/);
  if (parent.verdict === "passed" && comp.verdict !== "passed") assert.match(words, /mostly how volatile these stocks already were/);
  assert.ok(historyLine(stored, "offering", 3).long.includes(words.trim()));
  // a run without the companion (scored before it existed) shows nothing extra
  const { volCompanion: _drop, ...old } = stored;
  assert.equal(volCompanionWords(old, "offering"), "");
});
