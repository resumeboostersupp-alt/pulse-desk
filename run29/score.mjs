// audit29 data run (never merged): the weekly scorecard's calls under the registered reading and the stricter shown word.
const { SITE, CRON_SECRET } = process.env;
const need = { 5: 2.776, 6: 2.571, 7: 2.447 };
const into = Date.now() % 1_800_000;
if (into > 8 * 60_000) await new Promise((r) => setTimeout(r, 1_800_000 - into + 5_000));
let j = null;
for (let n = 0; n < 3 && !j; n++) {
  const r = await fetch(`${SITE}/api/jobs?mode=sig17-scorecard`, { headers: { Authorization: `Bearer ${CRON_SECRET}` }, signal: AbortSignal.timeout(120_000) }).catch((e) => ({ ok: false, status: e?.name }));
  if (r.ok) j = await r.json(); else { console.log("status", r.status); await new Promise((x) => setTimeout(x, 8_000)); }
}
if (!j?.ok) throw new Error("the scorecard could not be read");
let called = 0, few = 0, none = 0;
console.log("read at", j.readAt);
for (const g of j.groups) {
  console.log(`${g.group}: ${g.total.rows} graded over ${g.total.days} days, gap ${g.total.gap}, t ${g.total.t}`);
  for (const w of g.weeks.filter((x) => x.rows)) {
    const side = w.reads === "the price closer" || w.reads === "ours closer";
    const shown = w.rows < 30 || w.days < 5 || w.t == null ? "too few to read" : Math.abs(w.t) >= need[w.days] ? (w.t > 0 ? "the price closer" : "ours closer") : "no clear difference";
    if (side) { called++; if (shown === "too few to read") few++; else if (shown === "no clear difference") none++; }
    console.log(`  ${w.week}: ${w.rows} rows, ${w.days} days, gap ${w.gap}, t ${w.t}: ${w.reads}${shown === w.reads ? "" : ` -> ${shown}`}`);
  }
}
console.log(`one-sided calls ${called}; now too few ${few}; now no clear difference ${none}; kept ${called - few - none}`);
